// The Carrot port that drives the live graph and the standings columns.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { predictCodeforces } = require(path.join(__dirname, "../src/predict-cf.js"));

const field = (n) => Array.from({ length: n }, (_, i) => ({
  handle: `u${i}`,
  points: (n - i) * 100, // u0 first, u1 second, ...
  penalty: 0,
  rating: 1200 + ((i * 37) % 900)
}));

test("ranks follow points, and ties share the worst rank", () => {
  const out = predictCodeforces([
    { handle: "A", points: 300, penalty: 10, rating: 1500 },
    { handle: "B", points: 200, penalty: 10, rating: 1500 },
    { handle: "C", points: 200, penalty: 10, rating: 1500 },
    { handle: "D", points: 100, penalty: 10, rating: 1500 }
  ]);
  assert.deepEqual(["a", "b", "c", "d"].map((h) => out.get(h).rank), [1, 3, 3, 4]);
});

test("unrated accounts count as 1400, and keys are lower case", () => {
  const out = predictCodeforces([
    { handle: "Newbie", points: 100, penalty: 0, rating: null },
    { handle: "Old", points: 50, penalty: 0, rating: 1600 }
  ]);
  assert.equal(out.get("newbie").effectiveRating, 1400);
  assert.ok(!out.has("Newbie"));
});

test("a better place never gives a smaller change than a worse place at the same rating", () => {
  const list = field(60).map((c) => ({ ...c, rating: 1500 }));
  const out = predictCodeforces(list);
  for (let i = 1; i < list.length; i++) {
    assert.ok(out.get(`u${i - 1}`).delta >= out.get(`u${i}`).delta, `u${i - 1} vs u${i}`);
  }
});

test("the changes add up to about zero or below, as on Codeforces", () => {
  const list = field(200);
  const out = predictCodeforces(list);
  const sum = [...out.values()].reduce((s, p) => s + p.delta, 0);
  assert.ok(sum <= 0 && sum > -list.length * 10, `sum ${sum}`);
});

test("performance is asked for one handle only", () => {
  const out = predictCodeforces(field(30), "u5");
  assert.equal(typeof out.get("u5").performance, "number");
  assert.equal(out.get("u6").performance, null);
  assert.equal(out.get("u0").rank, 1);
});
