#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync("android/app/src/main/assets/www/meitetsu-last-arrivals.js", "utf8");
const cache = {
  ok: true,
  retrievedAt: 1796868000000,
  _departures: {
    "名鉄一宮": {
      weekday: [{ direction: "豊橋方面", times: ["05:42", "05:46", "23:50"] }],
      holiday: [{ direction: "豊橋方面", times: ["06:02", "06:08", "23:40"] }]
    }
  }
};
const store = new Map([["tsubame_meitetsu_timetable_cache_v1", JSON.stringify(cache)]]);
const requests = [];
const sandbox = {
  console: { warn() {}, log() {} },
  localStorage: {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); }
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

assert.strictEqual(sandbox.TSUBAME_MEITETSU_CACHE_STALE, true, "saved timetable should be restored as stale cache");
assert.strictEqual(requests.length, 1, "app startup should request an online refresh");
assert.deepStrictEqual(requests[0], ["名鉄一宮"], "only the supported Meitetsu station name should be requested");

const station = { name: "名鉄一宮駅", operator: "名古屋鉄道" };
const cachedNext = sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 5, 43));
assert.strictEqual(cachedNext[0].next, "05:46", "arrival time 05:42 must not be reused as the next departure when it is already past");
assert.strictEqual(cachedNext[0].stale, true, "cached timetable should be marked as stale");
assert.strictEqual(cachedNext[0].retrievedAt, cache.retrievedAt, "cache retrieval timestamp should be preserved");

const finalTrain = sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 23, 49));
assert.strictEqual(finalTrain[0].next, "23:50");
assert.strictEqual(finalTrain[0].isLast, true, "the final remaining train should be marked as the last train");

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
assert.strictEqual(sandbox.TSUBAME_MEITETSU_CACHE_STALE, false, "successful online refresh should clear stale status");
assert.strictEqual(JSON.parse(store.get("tsubame_meitetsu_timetable_cache_v1")).retrievedAt, fresh.retrievedAt, "successful refresh should replace the local cache");
const freshNext = sandbox.TSUBAME_MEITETSU_ARRIVALS.getNextDepartures(station, new Date(2026, 11, 10, 5, 43));
assert.strictEqual(freshNext[0].next, "05:47", "fresh online timetable should be used immediately");
assert.strictEqual(freshNext[0].stale, false);

console.log("Meitetsu timetable cache, refresh, next-departure and last-train tests passed.");
