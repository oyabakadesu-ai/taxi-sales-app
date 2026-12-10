#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync("android/app/src/main/assets/www/meitetsu-last-arrivals.js", "utf8");
assert(!source.includes("window.localStorage"), "timetable data must not be persisted");
assert(!source.includes("tsubame_meitetsu_timetable_cache_v1"), "persistent timetable cache key must not exist");

const requests = [];
const sandbox = {
  console: { warn() {}, log() {} },
  localStorage: {
    getItem() { throw new Error("persistent timetable reads are forbidden"); },
    setItem() { throw new Error("persistent timetable writes are forbidden"); }
  },
  TSUBAME_STATION_DATA: {
    stations: [{ name: "名鉄一宮駅", operator: "名古屋鉄道" }]
  },
  AndroidMeitetsuTimetableBridge: {
    fetchMeitetsuTimetables(names) { requests.push(JSON.parse(names)); }
  }
};
sandbox.window = sandbox;
vm.runInNewContext(source, sandbox, { filename: "meitetsu-last-arrivals.js" });

assert.strictEqual(requests.length, 1, "app startup should request official timetable data online");
assert.deepStrictEqual(requests[0], ["名鉄一宮"], "only the supported Meitetsu station name should be requested");
assert.strictEqual(sandbox.TSUBAME_MEITETSU_GENERATED, undefined, "no timetable should be restored from persistent storage");

const station = { name: "名鉄一宮駅", operator: "名古屋鉄道" };
assert.strictEqual(sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 5, 43)), null,
  "without a successful online response, no stale/offline timetable should be shown");

const fresh = {
  ok: true,
  retrievedAt: 1796871600000,
  _departures: {
    "名鉄一宮": {
      weekday: [{ direction: "豊橋方面", times: ["05:42", "05:47", "23:55"] }],
      holiday: [{ direction: "豊橋方面", times: ["06:03", "06:09", "23:45"] }]
    }
  }
};
sandbox.receiveMeitetsuTimetableData(JSON.stringify(fresh));
assert.strictEqual(sandbox.TSUBAME_MEITETSU_FETCH_ERROR, null, "successful online refresh should clear the fetch error");
assert.strictEqual(sandbox.TSUBAME_MEITETSU_GENERATED.retrievedAt, fresh.retrievedAt,
  "successful online response should be held in memory");
const freshNext = sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 5, 43));
assert.strictEqual(freshNext[0].next, "05:47", "fresh online timetable should be used immediately");
assert.strictEqual(freshNext[0].stale, false, "online data should not be marked as cached");
assert.strictEqual(freshNext[0].retrievedAt, fresh.retrievedAt, "online retrieval timestamp should be retained in memory");

const finalTrain = sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 23, 54));
assert.strictEqual(finalTrain[0].next, "23:55");
assert.strictEqual(finalTrain[0].isLast, true, "the final remaining train should be marked as the last train");

sandbox.receiveMeitetsuTimetableData(JSON.stringify({ ok: false, error: "network unavailable" }));
assert.strictEqual(sandbox.TSUBAME_MEITETSU_FETCH_ERROR, "network unavailable", "network failures should be surfaced");
assert.strictEqual(sandbox.TSUBAME_MEITETSU_GENERATED.retrievedAt, fresh.retrievedAt,
  "failed refresh should not silently replace current in-memory data");

console.log("Meitetsu online-only, in-memory timetable, next-departure and last-train tests passed.");
