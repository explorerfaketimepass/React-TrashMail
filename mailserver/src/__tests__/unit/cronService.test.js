const { ObjectId } = require("mongodb");
const { runRetentionCleanup, isRetentionRunning } = require("../../services/cronService");

function makeRows(count) {
  return Array.from({ length: count }, (_, i) => ({
    emailID: `user${i}@example.com`,
    emailId: new ObjectId(),
  }));
}

// Fake keyset-paginated source honouring { limit, afterId } like the real one.
function fakeSource(rows) {
  const calls = [];
  const getOldEmailsBatch = jest.fn(async (_days, { limit, afterId }) => {
    calls.push({ limit, afterId });
    const start = afterId ? rows.findIndex((row) => row.emailId.equals(afterId)) + 1 : 0;
    return rows.slice(start, start + limit);
  });
  return { getOldEmailsBatch, calls };
}

const baseDeps = (overrides = {}) => ({
  getRetentionDays: async () => 30,
  pruneExpiredTestMessages: async () => {},
  recordCleanup: jest.fn(async () => {}),
  ...overrides,
});

test("retention sweep batches by 500 with bounded concurrency", async () => {
  const rows = makeRows(1200);
  const { getOldEmailsBatch, calls } = fakeSource(rows);
  let active = 0;
  let maxActive = 0;
  const deleted = [];
  const deps = baseDeps({
    getOldEmailsBatch,
    deleteEmailAndAttachments: async (emailID) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      deleted.push(emailID);
    },
  });

  const result = await runRetentionCleanup(deps);

  expect(result).toEqual({ skipped: false, deleted: 1200, failed: 0, total: 1200, status: "ok" });
  expect(calls.map((call) => call.limit)).toEqual([500, 500, 500]);
  expect(calls[1].afterId).toEqual(rows[499].emailId);
  expect(calls[2].afterId).toEqual(rows[999].emailId);
  expect(new Set(deleted).size).toBe(1200);
  expect(maxActive).toBeGreaterThan(1);
  expect(maxActive).toBeLessThanOrEqual(5);
  expect(deps.recordCleanup).toHaveBeenCalledWith("ok");
  expect(isRetentionRunning()).toBe(false);
});

test("a failing delete neither aborts the sweep nor loops on its batch", async () => {
  const rows = makeRows(501);
  const { getOldEmailsBatch, calls } = fakeSource(rows);
  const deps = baseDeps({
    getOldEmailsBatch,
    deleteEmailAndAttachments: async (emailID) => {
      if (emailID === rows[0].emailID) throw new Error("disk gone");
    },
  });

  const result = await runRetentionCleanup(deps);

  expect(result).toMatchObject({ skipped: false, deleted: 500, failed: 1, total: 501, status: "partial" });
  expect(calls).toHaveLength(2);
  expect(deps.recordCleanup).toHaveBeenCalledWith("partial");
});

test("overlapping run is skipped while one is in progress", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const deps = baseDeps({
    getOldEmailsBatch: async () => {
      await gate;
      return [];
    },
    deleteEmailAndAttachments: async () => {},
  });

  const first = runRetentionCleanup(deps);
  expect(isRetentionRunning()).toBe(true);
  const second = await runRetentionCleanup(deps);
  expect(second).toMatchObject({ skipped: true, status: "skipped" });

  release();
  await expect(first).resolves.toMatchObject({ skipped: false, total: 0, status: "ok" });
  expect(isRetentionRunning()).toBe(false);
  // Only the run that actually swept records cleanup metrics.
  expect(deps.recordCleanup).toHaveBeenCalledTimes(1);
});
