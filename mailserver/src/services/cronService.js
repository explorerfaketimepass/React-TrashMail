const cron = require("node-cron");
const { getOldEmailsBatch, deleteEmailAndAttachments } = require("../controllers/emailController");
const config = require("../config");
const { pruneExpiredTestMessages } = require("./testInboxService");
const { recordCleanup } = require("./operatorMetrics");
const settingsService = require("./settingsService");

// Retention deletes in bounded batches with bounded concurrency: a backlog
// (e.g. after downtime or a retention-days reduction) must not load every
// expired row into memory or fan out unbounded filesystem/DB deletes.
const RETENTION_BATCH_SIZE = 500;
const RETENTION_CONCURRENCY = 5;

// Skip-if-running guard: a run that outlasts its schedule interval (or a
// manual trigger racing the schedule) must not start a second overlapping
// sweep deleting the same rows.
let retentionRunning = false;

// Run `fn` over items with at most `concurrency` in flight. One item
// rejecting is reported via onError and never aborts the rest.
async function mapWithConcurrency(items, concurrency, fn, onError) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (err) {
        onError(item, err);
      }
    }
  });
  await Promise.all(workers);
}

// Dependencies are injectable for tests; production uses the real ones.
async function runRetentionCleanup(deps = {}) {
  if (retentionRunning) {
    console.log("Cleanup skipped: a previous retention run is still in progress.");
    return { skipped: true, deleted: 0, failed: 0, total: 0, status: "skipped" };
  }
  retentionRunning = true;

  const batchSize = Math.min(Math.max(parseInt(deps.batchSize) || RETENTION_BATCH_SIZE, 1), RETENTION_BATCH_SIZE);
  const concurrency = Math.min(Math.max(parseInt(deps.concurrency) || RETENTION_CONCURRENCY, 1), 50);
  const fetchBatch = deps.getOldEmailsBatch || getOldEmailsBatch;
  const deleteEmail = deps.deleteEmailAndAttachments || deleteEmailAndAttachments;
  const pruneTest = deps.pruneExpiredTestMessages || pruneExpiredTestMessages;
  const record = deps.recordCleanup || recordCleanup;
  const getRetentionDays = deps.getRetentionDays || (() => settingsService.getEffectiveRetentionDays());

  let status = "ok";
  let deleted = 0;
  let failed = 0;
  let total = 0;
  try {
    console.log("Running a daily check for old emails and attachments...");
    await pruneTest().catch((error) => {
      status = "partial";
      console.error("Test inbox cleanup failed:", error);
    });
    try {
      const days = await getRetentionDays();
      // Keyset-paginate by _id: advancing past each batch even when some
      // deletes fail guarantees termination; failures retry next run.
      let afterId = null;
      for (;;) {
        const batch = (await fetchBatch(days, { limit: batchSize, afterId })) || [];
        if (batch.length === 0) break;
        total += batch.length;
        await mapWithConcurrency(
          batch,
          concurrency,
          async (email) => {
            await deleteEmail(email.emailID, email.emailId.toHexString());
            deleted++;
          },
          (email, err) => {
            failed++;
            console.error(`Cleanup: failed to delete email ${email?.emailID}:`, err);
          }
        );
        afterId = batch[batch.length - 1].emailId;
        if (batch.length < batchSize) break;
      }
      if (failed) status = "partial";
      console.log(`Cleanup complete: ${deleted} deleted, ${failed} failed, ${total} total.`);
    } catch (err) {
      status = "failed";
      console.error("Cleanup cron run failed:", err);
    }
    await record(status).catch(() => console.warn("Could not record cleanup metrics"));
    return { skipped: false, deleted, failed, total, status };
  } finally {
    retentionRunning = false;
  }
}

function setupCronJobs() {
  cron.schedule("0 2 * * *", () => runRetentionCleanup(), { timezone: config.cronTimezone });
}

module.exports = {
  setupCronJobs,
  runRetentionCleanup,
  mapWithConcurrency,
  RETENTION_BATCH_SIZE,
  RETENTION_CONCURRENCY,
  isRetentionRunning: () => retentionRunning,
};
