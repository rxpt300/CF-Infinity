// Points for the live rating graph on a contest page (src/codeforces.js draws them through src/panel.js).
// The prediction is redone every minute, so the line gets a point every minute. Only the minutes where
// the contestant's own result changed (a solve, a hack, more penalty) get a dot; in between, the line
// moves because other people's results move, and that needs no dot (issue #21).
(() => {
  const Z = (globalThis.Zenith = globalThis.Zenith || {});
  const MAX_POINTS = 400;

  // The contestant's own result as one short key: points and penalty from the standings row.
  const scoreKey = (c) => (c ? `${c.points}/${c.penalty}` : null);

  // points: the line so far, [{ elapsed, rating, rank, delta, s?, hit? }]
  // elapsed: seconds since the start; p: { effectiveRating, delta, rank } from the predictor;
  // score: scoreKey(...) for this minute, or null when unknown.
  function addPoint(points, elapsed, p, score = null) {
    const out = points.slice();
    const rating = p.effectiveRating + p.delta;
    if (!out.length) out.push({ elapsed: 0, rating: p.effectiveRating });
    const replacing = out.length > 1 && out.at(-1).elapsed === elapsed; // the same minute again, e.g. a reload
    const prevIndex = replacing ? out.length - 2 : out.length - 1;
    const prev = out[prevIndex];
    const point = { elapsed, rating, rank: p.rank, delta: p.delta };
    if (score != null) {
      point.s = score;
      // Index 0 is the starting rating, so this is where you enter the standings: your first result.
      // A line recorded before this change has no scores, and its old points get no dots.
      if (prevIndex === 0 || (prev.s != null && prev.s !== score)) point.hit = true;
    }
    if (replacing) {
      if (out.at(-1).hit) point.hit = true; // keep a dot that minute already earned
      out[out.length - 1] = point;
    } else out.push(point);
    if (out.length > MAX_POINTS) {
      // Drop the oldest point that has no dot, so dots stay where they were.
      const i = out.findIndex((q, k) => k > 0 && k < out.length - 1 && !q.hit);
      out.splice(i > 0 ? i : 1, 1);
    }
    return out;
  }

  // Which points get a dot: the ones marked as a change of result, and always the last one.
  function dotIndexes(points) {
    const out = [];
    points.forEach((q, i) => { if (q.hit || i === points.length - 1) out.push(i); });
    return out;
  }

  Z.liveGraph = { addPoint, dotIndexes, scoreKey, MAX_POINTS };
  if (typeof module !== "undefined") module.exports = Z.liveGraph;
})();
