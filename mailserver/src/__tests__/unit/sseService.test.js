const EventEmitter = require("node:events");
const { ObjectId } = require("mongodb");
const { getDB } = require("../../db");
const sseService = require("../../services/sseService");

jest.mock("../../db", () => ({ getDB: jest.fn() }));

const inbox = "test@example.com";
const userId = new ObjectId();
const clientOptions = { userId: userId.toString(), claims: {} };

function connection() {
  const response = new EventEmitter();
  response.writeHead = jest.fn();
  response.write = jest.fn();
  response.end = jest.fn();
  return response;
}

test("batches account checks for multiple connections and reads fresh state before each event", async () => {
  const first = connection();
  const second = connection();
  const find = jest.fn().mockReturnValue({ toArray: async () => [{ _id: userId, allowedDomains: ["example.com"] }] });
  getDB.mockReturnValue({ collection: () => ({ find }) });
  try {
    expect(sseService.addClient(inbox, first, clientOptions)).toBe(true);
    expect(sseService.addClient(inbox, second, clientOptions)).toBe(true);
    const allowed = { subject: "Allowed email" };
    await sseService.sendUpdate(inbox, allowed);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0][0]).toEqual({ _id: { $in: [userId] } });
    for (const response of [first, second]) {
      expect(response.write).toHaveBeenCalledWith(`data: ${JSON.stringify(allowed)}\n\n`);
    }

    find.mockReturnValue({ toArray: async () => [] });
    await sseService.sendUpdate(inbox, { subject: "Revoked" });
    expect(find).toHaveBeenCalledTimes(2);
    expect(sseService.getClientCount()).toBe(0);
    for (const response of [first, second]) {
      expect(response.write).toHaveBeenCalledTimes(2); // greeting and allowed payload
      expect(response.end).toHaveBeenCalledTimes(1);
    }
  } finally {
    first.emit("close");
    second.emit("close");
  }
});

test("closes before writing when database authorization fails", async () => {
  const response = connection();
  const find = jest.fn().mockReturnValue({ toArray: async () => { throw Error("temporary database failure"); } });
  getDB.mockReturnValue({ collection: () => ({ find }) });
  try {
    expect(sseService.addClient(inbox, response, clientOptions)).toBe(true);
    await sseService.sendUpdate(inbox, { subject: "Must stay private" });
    expect(response.write).toHaveBeenCalledTimes(1);
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(sseService.getClientCount()).toBe(0);
  } finally {
    response.emit("close");
  }
});

test("rejects admission without a session and releases a closed connection", () => {
  const response = connection();
  expect(sseService.addClient(inbox, response)).toBe(false);
  expect(sseService.addClient(inbox, response, clientOptions)).toBe(true);
  response.emit("close");
  expect(sseService.getClientCount()).toBe(0);
});

test("drops a slow client whose buffered backlog exceeds the cap", async () => {
  const response = connection();
  const find = jest.fn().mockReturnValue({
    toArray: async () => [{ _id: userId, allowedDomains: ["example.com"] }],
  });
  getDB.mockReturnValue({ collection: () => ({ find }) });
  try {
    expect(sseService.addClient(inbox, response, clientOptions)).toBe(true);
    response.writableLength = sseService.MAX_BUFFERED_BYTES + 1;
    await sseService.sendUpdate(inbox, { subject: "Undeliverable" });
    expect(response.write).toHaveBeenCalledTimes(1); // greeting only
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(sseService.getClientCount()).toBe(0);
  } finally {
    response.emit("close");
  }
});

test("truncates subject/from in payloads without mutating the caller's object", async () => {
  const response = connection();
  const find = jest.fn().mockReturnValue({
    toArray: async () => [{ _id: userId, allowedDomains: ["example.com"] }],
  });
  getDB.mockReturnValue({ collection: () => ({ find }) });
  const payload = {
    subject: "s".repeat(1000),
    from: { text: "f".repeat(1000), value: [{ address: "a".repeat(1000), name: "n".repeat(1000) }] },
  };
  try {
    expect(sseService.addClient(inbox, response, clientOptions)).toBe(true);
    await sseService.sendUpdate(inbox, payload);
    const written = response.write.mock.calls[1][0];
    const sent = JSON.parse(written.replace(/^data: /, ""));
    expect(sent.subject).toHaveLength(sseService.MAX_PAYLOAD_FIELD_LENGTH);
    expect(sent.from.text).toHaveLength(sseService.MAX_PAYLOAD_FIELD_LENGTH);
    expect(sent.from.value[0].address).toHaveLength(sseService.MAX_PAYLOAD_FIELD_LENGTH);
    expect(sent.from.value[0].name).toHaveLength(sseService.MAX_PAYLOAD_FIELD_LENGTH);
    expect(payload.subject).toHaveLength(1000);
    expect(payload.from.text).toHaveLength(1000);
  } finally {
    response.emit("close");
  }
});

test("heartbeat closes the stream when the token has expired", async () => {
  const response = connection();
  const originalHeartbeat = sseService.heartbeatMs;
  sseService.heartbeatMs = 5;
  try {
    const expired = { userId: userId.toString(), claims: { exp: Math.floor(Date.now() / 1000) - 10 } };
    expect(sseService.addClient(inbox, response, expired)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(sseService.getClientCount()).toBe(0);
  } finally {
    sseService.heartbeatMs = originalHeartbeat;
    response.emit("close");
  }
});

test("heartbeat closes the stream at the max stream lifetime", async () => {
  const response = connection();
  const originalHeartbeat = sseService.heartbeatMs;
  const originalLifetime = sseService.maxStreamLifetimeMs;
  sseService.heartbeatMs = 5;
  sseService.maxStreamLifetimeMs = 1;
  try {
    expect(sseService.addClient(inbox, response, clientOptions)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(sseService.getClientCount()).toBe(0);
  } finally {
    sseService.heartbeatMs = originalHeartbeat;
    sseService.maxStreamLifetimeMs = originalLifetime;
    response.emit("close");
  }
});
