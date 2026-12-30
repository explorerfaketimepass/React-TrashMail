const { ObjectId } = require("mongodb");
const { getDB } = require("../../db");
const { emailController, getOldEmailsBatch, QUERY_MAX_TIME_MS } = require("../../controllers/emailController");
const adminController = require("../../controllers/adminController");

jest.mock("../../db", () => ({ getDB: jest.fn() }));
jest.mock("../../services/settingsService", () => ({
  getEffectiveRetentionDays: jest.fn(async () => 30),
  getRetentionSetting: jest.fn(async () => ({ emailRetentionDays: 30, source: "env-default" })),
  setRetentionDays: jest.fn(),
}));
jest.mock("../../services/operatorMetrics", () => ({
  operatorOverview: jest.fn(async () => null),
  recordCleanup: jest.fn(async () => {}),
}));

const LONG_SEARCH = "a".repeat(1000);

function fakeCollection(rows = []) {
  const cursor = {
    sort: jest.fn(() => cursor),
    skip: jest.fn(() => cursor),
    limit: jest.fn(() => cursor),
    project: jest.fn(() => cursor),
    toArray: jest.fn(async () => rows),
  };
  return {
    cursor,
    find: jest.fn(() => cursor),
    countDocuments: jest.fn(async () => rows.length),
    aggregate: jest.fn(() => cursor),
    findOne: jest.fn(async () => null),
  };
}

function fakeRes() {
  const res = { setHeader: jest.fn(), set: jest.fn(() => res), json: jest.fn(() => res), status: jest.fn(() => res) };
  return res;
}

function useCollections(collections) {
  getDB.mockReturnValue({ collection: (name) => collections[name] || fakeCollection() });
}

function expectBounded(collection) {
  for (const call of collection.find.mock.calls) {
    expect(call[1]).toMatchObject({ maxTimeMS: QUERY_MAX_TIME_MS });
  }
  for (const call of collection.countDocuments.mock.calls) {
    expect(call[1]).toEqual({ maxTimeMS: QUERY_MAX_TIME_MS });
  }
}

function searchRegexLengths(filter) {
  const lengths = [];
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (typeof value.$regex === "string") lengths.push(value.$regex.length);
    Object.values(value).forEach(walk);
  };
  walk(filter);
  return lengths;
}

test("email list/search/count queries carry maxTimeMS and cap the search term", async () => {
  const emails = fakeCollection();
  useCollections({ emails });

  await emailController.getEmailsList({ params: { emailId: "Test@Example.com" }, query: { search: LONG_SEARCH }, user: null }, fakeRes());
  await emailController.getAllEmails({ query: { search: LONG_SEARCH } }, fakeRes());
  await emailController.getUnreadCount({ params: { emailId: "test@example.com" }, query: {} }, fakeRes());

  expect(emails.find).toHaveBeenCalledTimes(2);
  expect(emails.countDocuments).toHaveBeenCalledTimes(3);
  expectBounded(emails);
  for (const [filter] of [...emails.find.mock.calls, ...emails.countDocuments.mock.calls]) {
    for (const length of searchRegexLengths(filter)) expect(length).toBeLessThanOrEqual(256);
  }
});

test("admin search paths cap the term at 256 and bound find/count/aggregate", async () => {
  const emails = fakeCollection();
  const auditLogs = fakeCollection();
  const invites = fakeCollection();
  const users = fakeCollection();
  useCollections({ emails, audit_logs: auditLogs, invites, users });

  await adminController.getLogs({ query: { search: LONG_SEARCH } }, fakeRes());
  await adminController.getInvites({ query: { search: LONG_SEARCH } }, fakeRes());
  await adminController.getSystemEmails({ query: { search: LONG_SEARCH } }, fakeRes());
  await adminController.getReceivedEmails({ query: { search: LONG_SEARCH } }, fakeRes());
  await adminController.getEmailsWithAttachments({ query: { search: LONG_SEARCH } }, fakeRes());
  await adminController.getTopEmails({ query: {} }, fakeRes());
  await adminController.getStats({ query: {} }, fakeRes());

  for (const collection of [emails, auditLogs, invites, users]) {
    expectBounded(collection);
    for (const [filter] of [...collection.find.mock.calls, ...collection.countDocuments.mock.calls]) {
      for (const length of searchRegexLengths(filter)) expect(length).toBeLessThanOrEqual(256);
    }
  }
  expect(emails.aggregate).toHaveBeenCalledTimes(1);
  expect(emails.aggregate.mock.calls[0][1]).toEqual({ maxTimeMS: QUERY_MAX_TIME_MS });
});

test("getOldEmailsBatch is keyset-paginated and clamped to 500", async () => {
  const afterId = new ObjectId();
  const row = { _id: new ObjectId(), emailId: "old@example.com" };
  const emails = fakeCollection([row]);
  useCollections({ emails });

  const batch = await getOldEmailsBatch(30, { limit: 9999, afterId });

  expect(batch).toEqual([{ emailID: "old@example.com", emailId: row._id }]);
  const [query, options] = emails.find.mock.calls[0];
  expect(query._id).toEqual({ $gt: afterId });
  expect(query.$or).toHaveLength(2);
  expect(options).toMatchObject({ batchSize: 500, maxTimeMS: 30000 });
  expect(emails.cursor.sort).toHaveBeenCalledWith({ _id: 1 });
  expect(emails.cursor.limit).toHaveBeenCalledWith(500);
});
