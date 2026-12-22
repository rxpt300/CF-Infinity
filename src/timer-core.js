// The problem timer's sums, shared by the problem page (src/problem.js) and the toolbar popup, and kept
// apart from the page so they can be tested. A timer is a plain object kept in storage:
//   { elapsed, startedAt, autoPaused, phase, logicElapsed, codeElapsed, logicMarked }
// elapsed counts finished stretches in ms; startedAt is set while the clock runs. With "Split logic and
// code time" on (issue #8), phase says which part the running stretch belongs to, and logicMarked says
// that "Got the logic" was pressed, so the split means something.
(() => {
  const Z = (globalThis.Zenith = globalThis.Zenith || {});

  const fresh = () => ({ elapsed: 0, startedAt: null, autoPaused: false, phase: "logic", logicElapsed: 0, codeElapsed: 0, logicMarked: false });

  function normalize(raw) {
    const base = fresh();
    if (!raw || typeof raw !== "object") return base;
    const elapsed = Number(raw.elapsed) || 0;
    const phase = raw.phase === "code" ? "code" : "logic";
    return {
      ...base,
      ...raw,
      elapsed,
      phase,
      logicElapsed: raw.logicElapsed != null ? Number(raw.logicElapsed) || 0 : elapsed,
      codeElapsed: raw.codeElapsed != null ? Number(raw.codeElapsed) || 0 : 0,
      // Timers saved before this flag existed: being in the code part means the button was pressed.
      logicMarked: raw.logicMarked != null ? !!raw.logicMarked : phase === "code"
    };
  }

  // What the clock shows at a moment.
  function values(timer, now = Date.now()) {
    const t = normalize(timer);
    const running = t.startedAt ? Math.max(0, now - t.startedAt) : 0;
    return {
      total: t.elapsed + running,
      logic: t.logicElapsed + (t.phase === "logic" ? running : 0),
      code: t.codeElapsed + (t.phase === "code" ? running : 0),
      phase: t.phase,
      running: !!t.startedAt,
      marked: t.logicMarked
    };
  }

  // Stop the clock at `at` (an accepted submission stops it at the moment you submitted).
  function pause(timer, at = Date.now()) {
    if (!timer.startedAt) return timer;
    const delta = Math.max(0, at - timer.startedAt);
    timer.elapsed = (Number(timer.elapsed) || 0) + delta;
    if (timer.phase === "code") timer.codeElapsed = (Number(timer.codeElapsed) || 0) + delta;
    else timer.logicElapsed = (Number(timer.logicElapsed) || 0) + delta;
    timer.startedAt = null;
    return timer;
  }

  // Move the running stretch to the other part without stopping the clock.
  function setPhase(timer, phase, at = Date.now()) {
    const running = !!timer.startedAt;
    if (running) { pause(timer, at); timer.startedAt = at; }
    timer.phase = phase === "code" ? "code" : "logic";
    return timer;
  }

  // "Got the logic": the rest is code. Pressed on a clock that never ran, it starts the clock.
  // "Back to logic" undoes it; the time already counted as code stays code.
  function toggleLogic(timer, at = Date.now()) {
    if (timer.phase === "code") {
      setPhase(timer, "logic", at);
      timer.logicMarked = (Number(timer.codeElapsed) || 0) > 0;
    } else {
      setPhase(timer, "code", at);
      timer.logicMarked = true;
      if (!timer.startedAt && !timer.elapsed) timer.startedAt = at;
    }
    timer.autoPaused = false;
    return timer;
  }

  // The line under the clock. Without a press of "Got the logic" there is no split to show, not even
  // after an accepted submission: all of it would be called logic, which isn't true (the owner's edge
  // case on issue #8).
  function splitText(timer, { solved = false, now = Date.now(), fmt } = {}) {
    const v = values(timer, now);
    if (v.marked) return `Logic ${fmt(v.logic)} · Code ${fmt(v.code)}`;
    if (solved && v.total) return "No split: Got the logic wasn't pressed";
    if (!v.total) return "";
    return "Logic so far. Press Got the logic when you have the idea.";
  }

  // Countdown by difficulty (issue #12): how long a problem of this rating gets, in minutes. A guide for
  // practice, not a rule; the steps are in one table so they are easy to change. No rating, no countdown.
  const COUNTDOWN_STEPS = [[800, 15], [1000, 20], [1200, 25], [1400, 30], [1600, 40], [1800, 50], [2000, 60], [2200, 75]];
  const COUNTDOWN_MAX = 90;
  function countdownMinutes(rating) {
    const r = Number(rating);
    if (!r || r < 0) return null;
    for (const [upTo, minutes] of COUNTDOWN_STEPS) if (r <= upTo) return minutes;
    return COUNTDOWN_MAX;
  }

  // What the countdown shows at a moment: time left (negative once it's over), and whether to beep now.
  // It beeps once per problem, when the running clock passes zero. done: zero has been passed, so the
  // caller sets timer.beeped and saves it (a reload doesn't beep again; Reset clears it). Zero passed
  // long ago, e.g. the countdown was switched on for an old timer, or the clock was paused, gives no beep.
  const BEEP_LATE = 2 * 60_000; // a tab in the background may only tick once a minute
  function countdown(timer, minutes, { now = Date.now(), solved = false } = {}) {
    const v = values(timer, now);
    const left = minutes * 60_000 - v.total;
    const done = left <= 0 && !timer.beeped;
    return { left, over: left < 0, done, beep: done && v.running && !solved && left > -BEEP_LATE };
  }

  Z.timerCore = { fresh, normalize, values, pause, setPhase, toggleLogic, splitText, countdownMinutes, countdown, COUNTDOWN_STEPS, COUNTDOWN_MAX };
  if (typeof module !== "undefined") module.exports = Z.timerCore;
})();
