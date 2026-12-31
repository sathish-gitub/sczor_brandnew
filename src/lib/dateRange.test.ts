import assert from "node:assert/strict";
import { test } from "node:test";

import { checkCustomRange, getISTPresetRange } from "./dateRange";

test("presets for a week that crosses a month boundary", () => {
  assert.deepEqual(getISTPresetRange("today", "2026-12-02"), { fromStr: "2026-12-02", toStr: "2026-12-02" });
  assert.deepEqual(getISTPresetRange("week", "2026-12-02"), { fromStr: "2026-11-30", toStr: "2026-12-02" });
  assert.deepEqual(getISTPresetRange("month", "2026-12-02"), { fromStr: "2026-12-01", toStr: "2026-12-02" });
  assert.deepEqual(getISTPresetRange("lastMonth", "2026-12-02"), { fromStr: "2026-11-01", toStr: "2026-11-30" });
  assert.deepEqual(getISTPresetRange("year", "2026-12-02"), { fromStr: "2026-01-01", toStr: "2026-12-02" });
});

test("presets across a year boundary", () => {
  assert.deepEqual(getISTPresetRange("week", "2027-01-01"), { fromStr: "2026-12-28", toStr: "2027-01-01" });
  assert.deepEqual(getISTPresetRange("lastMonth", "2027-01-01"), { fromStr: "2026-12-01", toStr: "2026-12-31" });
  assert.deepEqual(getISTPresetRange("year", "2027-01-01"), { fromStr: "2027-01-01", toStr: "2027-01-01" });
});

test("a week starting on Monday and ending on Sunday", () => {
  assert.equal(getISTPresetRange("week", "2026-11-30").fromStr, "2026-11-30");
  assert.equal(getISTPresetRange("week", "2026-12-06").fromStr, "2026-11-30");
});

test("custom ranges must be complete and in order", () => {
  assert.equal(checkCustomRange("2026-11-01", "2026-11-30").ok, true);
  assert.equal(checkCustomRange("2026-11-01", "2026-11-01").ok, true);
  assert.equal(checkCustomRange("", "2026-11-30").ok, false);
  assert.equal(checkCustomRange("2026-11-01", "").ok, false);
  assert.equal(checkCustomRange("2026-11-31", "2026-12-01").ok, false);
  assert.equal(checkCustomRange("2026-11-30", "2026-11-01").ok, false);
});
