// Issue #8: one timer, with a "Got the logic" button that splits the time into the idea and the code.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const T = require(path.join(__dirname, "../src/timer-core.js"));
const MIN = 60_000;
const fmt = (ms) => `${Math.floor(ms / MIN)}m`;
const T0 = Date.UTC(2026, 11, 22, 10); // a real clock time; at(m) is m minutes after it
const at = (m) => T0 + m * MIN;

test("time before Got the logic is logic, time after it is code", () => {
  const t = T.fresh();
  t.startedAt = at(0); // started at minute 0
  T.toggleLogic(t, at(12)); // the idea took 12 minutes
  const v = T.values(t, at(31));
  assert.deepEqual([v.total, v.logic, v.code], [31 * MIN, 12 * MIN, 19 * MIN]);
  assert.equal(T.splitText(t, { now: at(31), fmt }), "Logic 12m · Code 19m");
});

test("an accepted submission stops the clock at the moment you submitted, in the code part", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  T.toggleLogic(t, at(5));
  T.pause(t, at(20)); // accepted at minute 20, seen later
  const v = T.values(t, at(99));
  assert.deepEqual([v.running, v.logic, v.code], [false, 5 * MIN, 15 * MIN]);
});

test("pausing keeps the part you were in, and resuming continues it", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  T.toggleLogic(t, at(2));
  T.pause(t, at(4));
  t.startedAt = at(10); // Resume
  const v = T.values(t, at(13));
  assert.deepEqual([v.total, v.logic, v.code, v.phase], [7 * MIN, 2 * MIN, 5 * MIN, "code"]);
});

test("edge case: solved without pressing Got the logic shows no made-up split", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  T.pause(t, at(25));
  assert.equal(T.splitText(t, { solved: true, fmt }), "No split: Got the logic wasn't pressed");
  assert.equal(T.values(t).total, 25 * MIN);
});

test("while still thinking, the line says so", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  assert.equal(T.splitText(t, { now: at(3), fmt }), "Logic so far. Press Got the logic when you have the idea.");
  assert.equal(T.splitText(T.fresh(), { now: at(3), fmt }), "");
});

test("Got the logic on a clock that never ran starts it", () => {
  const t = T.fresh();
  T.toggleLogic(t, at(7));
  assert.equal(t.startedAt, at(7));
  assert.equal(t.phase, "code");
});

test("Back to logic: later time is logic again; code already counted stays code", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  T.toggleLogic(t, at(4));
  T.toggleLogic(t, at(6)); // back to logic
  const v = T.values(t, at(10));
  assert.deepEqual([v.logic, v.code, v.phase, v.marked], [8 * MIN, 2 * MIN, "logic", true]);
});

test("Back to logic straight away undoes the press", () => {
  const t = T.fresh();
  t.startedAt = at(0);
  T.toggleLogic(t, at(4));
  T.toggleLogic(t, at(4));
  assert.equal(T.values(t, at(5)).marked, false);
});

test("timers saved by older versions still read correctly", () => {
  // Before the split: only elapsed. All of it counts as logic, and nothing claims a split.
  const old = T.normalize({ elapsed: 9 * MIN, startedAt: null });
  assert.deepEqual([old.logicElapsed, old.codeElapsed, old.logicMarked], [9 * MIN, 0, false]);
  // Saved in the code part by the popup's button before logicMarked existed: the button was pressed.
  assert.equal(T.normalize({ elapsed: 9 * MIN, phase: "code", logicElapsed: 4 * MIN, codeElapsed: 5 * MIN }).logicMarked, true);
  assert.deepEqual(T.normalize(null), T.fresh());
});
