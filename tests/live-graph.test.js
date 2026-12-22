// Issue #21: the live rating graph put a dot on every minute. Now a dot marks only the minutes where the
// contestant's own result changed (a solve, a hack, more penalty), plus the latest point.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadScripts } = require("./helpers/load-script");

const G = require(path.join(__dirname, "../src/live-graph.js"));

// One prediction a minute. score changes at the minutes listed in `solves`.
function record(minutes, solves, start = 1400) {
  let line = [];
  let points = 0;
  for (let m = 1; m <= minutes; m++) {
    if (solves.includes(m)) points += 500;
    const delta = Math.round(points / 20) - m; // drifts down a little every minute, like the issue's picture
    line = G.addPoint(line, m * 60, { effectiveRating: start, delta, rank: 100 - m }, G.scoreKey({ points, penalty: 0 }));
  }
  return line;
}

test("a point every minute, but dots only where your result changed and at the end", () => {
  const line = record(70, [10, 45]);
  assert.equal(line.length, 71); // the starting rating plus one point a minute
  const dots = G.dotIndexes(line).map((i) => line[i].elapsed / 60);
  assert.deepEqual(dots, [1, 10, 45, 70]); // entering the standings, two solves, now
});

test("the same minute again (a reload) replaces the point and keeps its dot", () => {
  let line = record(10, [10]);
  line = G.addPoint(line, 600, { effectiveRating: 1400, delta: 30, rank: 5 }, G.scoreKey({ points: 500, penalty: 0 }));
  assert.equal(line.length, 11);
  assert.equal(line.at(-1).delta, 30);
  assert.equal(line.at(-1).hit, true);
});

test("a line recorded before this change gets no extra dots", () => {
  const old = [{ elapsed: 0, rating: 1400 }, ...Array.from({ length: 30 }, (_, i) => ({ elapsed: (i + 1) * 60, rating: 1450 - i, rank: 10, delta: 50 - i }))];
  const line = G.addPoint(old, 31 * 60, { effectiveRating: 1400, delta: 19, rank: 10 }, "1000/0");
  assert.deepEqual(G.dotIndexes(line), [line.length - 1]);
});

test("when the line is full, points without a dot go first", () => {
  let line = record(450, [5, 100]);
  assert.equal(line.length, G.MAX_POINTS);
  const dots = G.dotIndexes(line).map((i) => line[i].elapsed / 60);
  assert.deepEqual(dots, [1, 5, 100, 450]);
  assert.equal(line[0].elapsed, 0); // the starting rating stays
});

test("no score (unknown) gives no dot", () => {
  const line = G.addPoint([], 60, { effectiveRating: 1400, delta: 5, rank: 1 });
  assert.equal(line.at(-1).hit, undefined);
});

// The chart: count the circles drawChart draws for a recorded line.
function drawn(series) {
  let arcs = 0;
  const ctx = new Proxy({}, {
    get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "arc" ? () => { arcs++; } : k in t ? t[k] : () => {}),
    set: (t, k, v) => { t[k] = v; return true; }
  });
  const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: 400, height: 220 }) };
  const sb = loadScripts("src/panel.js", { getComputedStyle: () => ({ color: "#333" }), devicePixelRatio: 1 });
  sb.Zenith.drawChart(canvas, { series, duration: 7200 });
  return arcs;
}

test("the chart draws a circle for each dot only, not for each minute", () => {
  // 40 minutes in, as in the issue's picture (before this fix, 41 circles: one a minute plus the start).
  const line = record(40, [10]);
  assert.equal(drawn([{ name: "me", color: "#e6a800", main: true, points: line }]), 3);
});
