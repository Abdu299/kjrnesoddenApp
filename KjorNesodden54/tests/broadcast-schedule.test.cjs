const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

process.env.TZ = "Europe/Oslo";
class TestDate extends Date {
  static now() { return new Date("2026-12-01T12:00:00Z").getTime(); }
}
const { parseBroadcastTime } = load("../src/services/broadcastSchedule.ts", {}, { Date: TestDate });

test("scheduled notification converts the local date and time to a send instant", () => {
  assert.equal(parseBroadcastTime("02.12.2026", "15:30").toISOString(), "2026-12-02T14:30:00.000Z");
  assert.equal(parseBroadcastTime("02.07.2027", "15:30").toISOString(), "2027-07-02T13:30:00.000Z");
});

test("scheduling rejects past, invalid and skipped DST times", () => {
  assert.throws(() => parseBroadcastTime("01.12.2026", "11:00"), /frem i tid/);
  assert.throws(() => parseBroadcastTime("31.02.2027", "15:30"), /gyldig dato/);
  assert.throws(() => parseBroadcastTime("28.03.2027", "02:30"), /gyldig dato/);
  assert.throws(() => parseBroadcastTime("02.12.2026", "24:15"), /gyldig dato/);
  assert.throws(() => parseBroadcastTime("02.12.2026", "7:55"), /datoformat/);
});
