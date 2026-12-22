// Zenith problem helper, on problem pages:
//   - keeps the problem's tags and difficulty hidden until you choose to see them
//   - shows whether you've already solved or tried this problem
//   - times how long you've spent on it, across visits, with pause and reset
(() => {
  const Z = globalThis.Zenith;
  const m = location.pathname.match(/^\/(?:contest|gym)\/(\d+)\/problem\/(\w+)/) || location.pathname.match(/^\/problemset\/problem\/(\d+)\/(\w+)/);
  if (!Z || !Z.cfApi || !Z.timerCore || !m) return;
  const problemKey = `${m[1]}-${m[2].toUpperCase()}`;
  const el = Z.el;
  const TIMERS_KEY = "zenith-timers";
  const SOLVED_TTL = 10 * 60_000;

  let settings = Z.SETTINGS_DEFAULTS;
  const TC = Z.timerCore; // the timer's sums, src/timer-core.js
  let timer = TC.fresh();
  let showTimerPart = () => {};
  let autoStart = () => {};
  let tick = null;
  let box = null;
  let tagsShown = false;
  let currentProblemState = null; // "solved" | "tried" | "new" | null
  let timerDirty = false;
  let renderTimer = () => {};
  let onAccepted = () => {};

  Z.loadSettings().then(async (s) => { settings = s; start(); await loadApiRating(); applyTags(); });
  Z.onSettingsChange(async (s) => { settings = s; await loadApiRating(); applyTags(); if (box) { box.hidden = !s.problemHelper; const m = box.querySelector(".zenith-timer-mode"); if (m) m.textContent = s.timerAutoStart ? "⚡" : "✋"; showTimerPart(); autoStart(); } });

  // ---- tags and difficulty ----
  // Both stay hidden, each behind its own "click to reveal" row: Rating first, then Tags.
  // The rating is Codeforces' own difficulty tag (*1500) or, when that's missing, the API's rating.
  let ratingShown = false;
  let apiRating = undefined; // undefined: not looked up yet; null: unrated
  function tagBoxes() {
    return [...document.querySelectorAll("#sidebar .roundbox")].filter((b) => /problem tags/i.test(b.querySelector(".caption")?.textContent || ""));
  }
  function ourBox() {
    let box = document.querySelector(".zenith-tagsbox");
    if (!box) {
      box = el("div", "roundbox sidebox zenith-tagsbox");
      box.append(el("div", "caption titled", "→ Problem tags"));
      Z.collapsible?.(box, "zenith-fold-tags");
      const first = document.querySelector("#sidebar .roundbox");
      if (first) first.after(box); else document.querySelector("#sidebar")?.append(box);
    }
    return box;
  }
  function revealRow(label, shown, onClick) {
    const row = el("div", "zenith-reveal");
    row.append(el("span", "zenith-reveal-label", label));
    const btn = el("button", "zenith-reveal-btn", shown ? "Hide" : "Click to reveal");
    btn.type = "button";
    btn.addEventListener("click", onClick);
    row.append(btn);
    return row;
  }

  function applyTags() {
    document.querySelectorAll(".zenith-reveals").forEach((n) => n.remove());
    const boxes = tagBoxes();
    const cfDifficulty = [...document.querySelectorAll("#sidebar .tag-box")].find((t) => /^\*\d+$/.test(t.textContent.trim()));
    const rating = cfDifficulty ? Number(cfDifficulty.textContent.trim().slice(1)) : apiRating;
    const hide = settings.hideTags;
    for (const roundbox of boxes) {
      roundbox.querySelectorAll(".tag-box").forEach((t) => {
        const isDifficulty = t === cfDifficulty;
        t.closest("div")?.classList.toggle("zenith-hidden", hide && (isDifficulty || !tagsShown));
      });
    }
    // Leave the box alone when nothing is hidden and Codeforces already shows the difficulty.
    if (!hide && (cfDifficulty || !rating)) { document.querySelector(".zenith-tagsbox")?.remove(); return; }
    const host = boxes[0] || (rating || hide ? ourBox() : null);
    if (!host) return;
    const wrap = el("div", "zenith-reveals");
    if (rating !== undefined) {
      const row = revealRow("Rating", !hide || ratingShown, () => { ratingShown = !ratingShown; applyTags(); });
      if (!hide || ratingShown) {
        const value = el("span", "zenith-problem-rating", rating ? String(rating) : "Not rated yet");
        if (rating && Z.rankOf) value.classList.add(Z.rankOf(rating).cls);
        row.querySelector(".zenith-reveal-btn").replaceWith(value);
        if (hide) { const again = el("button", "zenith-reveal-btn", "Hide"); again.type = "button"; again.addEventListener("click", () => { ratingShown = false; applyTags(); }); row.append(again); }
      }
      wrap.append(row);
    }
    if (hide && boxes.length && boxes[0].querySelectorAll(".tag-box").length > (cfDifficulty ? 1 : 0)) {
      wrap.append(revealRow("Tags", tagsShown, () => { tagsShown = !tagsShown; applyTags(); }));
    }
    if (!wrap.childElementCount) return;
    const caption = host.querySelector(".caption");
    if (caption) caption.after(wrap); else host.prepend(wrap);
  }
  // The problem's difficulty: Codeforces' own *rating tag (in the page even while it's hidden), else the API's.
  let knownRating = null;
  function problemRating() {
    if (knownRating) return knownRating; // asked every second by the countdown; a rating doesn't change
    const cfDifficulty = [...document.querySelectorAll("#sidebar .tag-box")].find((t) => /^\*\d+$/.test(t.textContent.trim()));
    knownRating = cfDifficulty ? Number(cfDifficulty.textContent.trim().slice(1)) : apiRating || null;
    return knownRating;
  }

  async function loadApiRating() {
    if (!settings.problemRating || !Z.problemRatings) { apiRating = undefined; return; }
    try {
      const map = await Z.problemRatings();
      apiRating = map[problemKey] || null;
    } catch { apiRating = undefined; }
  }

  // ---- solved status ----
  async function solvedState(handle) {
    const cacheKey = `zenith-solved-${handle.toLowerCase()}`;
    let cache = await Z.loadStore(cacheKey);
    if (!cache || Date.now() - cache.at > SOLVED_TTL) {
      const subs = await Z.cfApi("user.status", { handle });
      const solved = new Set(), tried = new Set();
      for (const s of subs) {
        const k = `${s.problem.contestId}-${s.problem.index}`.toUpperCase();
        (s.verdict === "OK" ? solved : tried).add(k);
      }
      cache = { at: Date.now(), solved: [...solved], tried: [...tried].filter((k) => !solved.has(k)) };
      Z.saveStore(cacheKey, cache);
    }
    if (cache.solved.includes(problemKey)) return "solved";
    if (cache.tried.includes(problemKey)) return "tried";
    return "new";
  }

  // ---- timer ----
  const now = () => Date.now();
  const normalizeTimer = TC.normalize;
  const elapsed = () => timer.elapsed + (timer.startedAt ? Math.max(0, now() - timer.startedAt) : 0);
  const problemTitle = () => {
    const raw = document.querySelector(".problem-statement .header .title")?.textContent?.trim() || "";
    const clean = raw.replace(/^[A-Za-z0-9]+\.\s*/, "");
    return clean ? `${m[1]}${m[2].toUpperCase()} · ${clean}` : `${m[1]}${m[2].toUpperCase()}`;
  };
  const fmt = (ms) => {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return `${h ? `${h}:` : ""}${String(mm).padStart(h ? 2 : 1, "0")}:${String(ss).padStart(2, "0")}`;
  };
  const pauseRunningTimer = (at = now()) => TC.pause(timer, at);
  async function saveTimer() {
    timerDirty = true;
    const all = (await Z.loadStore(TIMERS_KEY)) || {};
    timer.title = problemTitle();
    timer.url = location.href;
    timer.updatedAt = Date.now();
    all[problemKey] = timer;
    Z.saveStore(TIMERS_KEY, all);
  }
  // Load saved timer immediately so popup requests work before submission checks finish.
  const timerReady = Z.loadStore(TIMERS_KEY).then((all) => {
    if (!timerDirty && all?.[problemKey]) {
      timer = normalizeTimer(all[problemKey]);
      renderTimer();
    }
  });
  try {
    chrome.storage.onChanged.addListener((changes) => {
      const hit = changes["zenith-accepted"]?.newValue;
      if (hit?.key === problemKey) onAccepted(hit.at);
      const timers = changes[TIMERS_KEY]?.newValue;
      if (timers?.[problemKey]) {
        timer = normalizeTimer(timers[problemKey]);
        renderTimer();
      }
    });
    chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
      if (!msg || typeof msg.type !== "string") return false;
      const getRatingInfo = () => {
        const cfDiff = [...document.querySelectorAll("#sidebar .tag-box")].find((t) => /^\*\d+$/.test(t.textContent.trim()));
        const currentRating = cfDiff ? Number(cfDiff.textContent.trim().slice(1)) : apiRating;
        const hasTags = tagBoxes().some((b) => b.querySelectorAll(".tag-box").length > (cfDiff ? 1 : 0));
        return { currentRating, hasTags };
      };
      if (msg.type === "zenith-popup-get-problem") {
        timerReady.then(() => {
          const { currentRating, hasTags } = getRatingInfo();
          const friendsRows = document.querySelectorAll('.zenith-friends-table tr[data-ok="1"]').length;
          reply({
            problemKey,
            title: problemTitle(),
            url: location.href,
            timer: normalizeTimer(timer),
            state: currentProblemState,
            rating: currentRating ?? null,
            ratingShown,
            tagsShown,
            hasTags,
            friendsSolvedCount: friendsRows,
            editorOpen: !!document.querySelector(".zenith-run:not(.zenith-run-min-on)")
          });
        });
        return true;
      }
      if (msg.type === "zenith-popup-timer-toggle") {
        timerReady.then(() => {
          if (timer.startedAt) pauseRunningTimer();
          else timer.startedAt = now();
          timer.autoPaused = false;
          saveTimer();
          renderTimer();
          reply({ timer: normalizeTimer(timer) });
        });
        return true;
      }
      if (msg.type === "zenith-popup-timer-logic") {
        timerReady.then(() => {
          TC.toggleLogic(timer, now());
          saveTimer();
          renderTimer();
          reply({ timer: normalizeTimer(timer) });
        });
        return true;
      }
      if (msg.type === "zenith-popup-reveal-rating") {
        const { currentRating } = getRatingInfo();
        ratingShown = !ratingShown;
        applyTags();
        reply({ rating: currentRating ?? null, ratingShown });
        return false;
      }
      return false;
    });
  } catch { /* not running as an extension (tests) */ }

  async function start() {
    applyTags();
    const sidebar = document.querySelector("#sidebar");
    if (!sidebar) return;
    box = el("div", "roundbox sidebox zenith-problem-box");
    box.hidden = !settings.problemHelper;
    const caption = el("div", "caption titled", "→ Your progress");
    // A small switch beside Pause and Reset: does the timer start by itself, or only when you press Start?
    const mode = el("button", "zenith-timer-mode");
    mode.type = "button";
    const showMode = () => {
      mode.textContent = settings.timerAutoStart ? "⚡" : "✋";
      mode.title = settings.timerAutoStart ? "Timer starts by itself. Click to start it yourself instead." : "You start the timer yourself. Click to have it start by itself.";
      mode.setAttribute("aria-label", mode.title);
    };
    showMode();
    mode.addEventListener("click", async () => {
      settings = { ...settings, timerAutoStart: !settings.timerAutoStart };
      const stored = (await Z.load(Z.SETTINGS_KEY)) || {};
      Z.save(Z.SETTINGS_KEY, { ...stored, timerAutoStart: settings.timerAutoStart });
      showMode();
      autoStart();
    });
    // The timer is hidden unless you want it: a labelled "⏱ Show timer" link shows or hides it, and the
    // choice is kept.
    const eye = el("button", "zenith-timer-toggle");
    eye.type = "button";
    eye.addEventListener("click", async () => {
      settings = { ...settings, showTimer: !settings.showTimer };
      const stored = (await Z.load(Z.SETTINGS_KEY)) || {};
      Z.save(Z.SETTINGS_KEY, { ...stored, showTimer: settings.showTimer });
      showTimerPart();
      autoStart();
    });

    const statusLine = el("div", "zenith-problem-status", "Checking your submissions…");
    const clock = el("div", "zenith-clock", "0:00");
    const pause = el("button", "zenith-pill", "Pause");
    const reset = el("button", "zenith-pill", "Reset");
    // Issue #8, with "Split logic and code time" on: one button moves the clock from thinking to coding.
    const logicBtn = el("button", "zenith-pill zenith-logic-btn", "Got the logic");
    pause.type = reset.type = logicBtn.type = "button";
    const controls = el("div", "zenith-clock-controls");
    controls.append(pause, reset, logicBtn, mode);
    const split = el("div", "zenith-grey small zenith-timer-split");
    const inner = el("div", "zenith-problem-inner");
    const timerPart = el("div", "zenith-timer-part");
    const label = el("div", "zenith-grey small", "Time on this problem");
    timerPart.append(label, clock, split, controls);
    inner.append(statusLine, timerPart, eye);
    box.append(caption, inner);
    showTimerPart = () => {
      timerPart.hidden = !settings.showTimer;
      mode.hidden = !settings.showTimer;
      logicBtn.hidden = split.hidden = !settings.timerLogicSplit;
      renderTimer();
      eye.textContent = settings.showTimer ? "Hide timer" : "⏱ Show timer";
      eye.title = settings.showTimer ? "Hide the timer" : "Time how long you spend on this problem";
      eye.setAttribute("aria-label", eye.title);
      eye.classList.toggle("zenith-off", !settings.showTimer);
    };
    showTimerPart();
    // Under Friends' submissions when that box is already there, else under the first sidebar box.
    const first = sidebar.querySelector(".zenith-friends-box") || sidebar.querySelector(".roundbox");
    if (first) first.after(box); else sidebar.prepend(box);

    await timerReady;
    // Countdown by difficulty (issue #12): the same clock, shown as time left. Off, or no rating: a stopwatch.
    const beep = () => {
      try {
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        for (const at of [0, 0.35, 0.7]) {
          const osc = ac.createOscillator(), gain = ac.createGain();
          osc.frequency.value = 880;
          gain.gain.setValueAtTime(0.15, ac.currentTime + at);
          gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + at + 0.25);
          osc.connect(gain).connect(ac.destination);
          osc.start(ac.currentTime + at);
          osc.stop(ac.currentTime + at + 0.3);
        }
        setTimeout(() => ac.close(), 1500);
      } catch { /* no sound available; the red clock still shows it */ }
    };
    const render = () => {
      const minutes = settings.timerCountdown ? TC.countdownMinutes(problemRating()) : null;
      if (minutes) {
        const cd = TC.countdown(timer, minutes, { solved: currentProblemState === "solved" });
        clock.textContent = cd.over ? `+${fmt(-cd.left)} over` : `${fmt(cd.left)} left`;
        clock.classList.toggle("zenith-over", cd.over);
        label.textContent = `Countdown: ${minutes} min`;
        if (cd.done) { timer.beeped = true; saveTimer(); if (cd.beep) beep(); }
      } else {
        clock.textContent = fmt(elapsed());
        clock.classList.remove("zenith-over");
        label.textContent = settings.timerCountdown && settings.showTimer ? "Time on this problem (no rating yet, so no countdown)" : "Time on this problem";
      }
      pause.textContent = timer.startedAt ? "Pause" : elapsed() ? "Resume" : "Start";
      if (settings.timerLogicSplit) {
        const solvedNow = currentProblemState === "solved";
        logicBtn.textContent = timer.phase === "code" ? "Back to logic" : "Got the logic";
        logicBtn.title = timer.phase === "code" ? "Count the time from now as thinking again" : "You have the idea: count the time from now as coding";
        logicBtn.disabled = solvedNow;
        split.textContent = TC.splitText(timer, { solved: solvedNow, fmt });
      }
    };
    renderTimer = render;
    pause.addEventListener("click", () => {
      if (timer.startedAt) pauseRunningTimer();
      else timer.startedAt = now();
      timer.autoPaused = false;
      saveTimer();
      render();
    });
    reset.addEventListener("click", () => { timer = normalizeTimer(null); saveTimer(); render(); });
    logicBtn.addEventListener("click", () => { TC.toggleLogic(timer, now()); saveTimer(); render(); });
    tick = setInterval(render, 1000);
    // The clock keeps running through reloads and other tabs; it stops at Pause or an accepted submission.

    const handle = Z.signedInHandle();
    let state = null; // unknown until the first check
    const showState = () => {
      currentProblemState = state;
      statusLine.textContent = state === "solved" ? "✓ You've solved this" : state === "tried" ? "You've tried this, not accepted yet" : "You haven't submitted this yet";
      statusLine.className = `zenith-problem-status zenith-state-${state}`;
    };
    // Start timing by itself on a problem you haven't solved, unless you paused it yourself.
    autoStart = () => {
      if (!settings.showTimer || !settings.timerAutoStart || !state || state === "solved") return;
      if (timer.startedAt || (elapsed() && !timer.autoPaused)) return;
      timer.startedAt = now();
      timer.autoPaused = false;
      saveTimer();
      render();
    };
    // Accepted: the timer stops at the moment you submitted.
    const solved = (at) => {
      if (state === "solved") return;
      state = "solved";
      showState();
      if (timer.startedAt) pauseRunningTimer(Math.min(at || now(), now()));
      timer.autoPaused = false;
      saveTimer();
      render();
    };
    onAccepted = solved;
    // Your latest submissions, so a verdict shows up without reloading the page.
    let checking = false, waited = 0, lastCheck = 0, followUp = null;
    const check = async () => {
      if (!handle || checking || state === "solved") return;
      checking = true;
      lastCheck = Date.now();
      try {
        const subs = await Z.cfApi("user.status", { handle, from: 1, count: 20 });
        const mine = subs.filter((x) => `${x.problem.contestId}-${x.problem.index}`.toUpperCase() === problemKey);
        const ok = mine.find((x) => x.verdict === "OK");
        if (ok) solved(ok.creationTimeSeconds * 1000);
        else {
          if (mine.length && state === "new") { state = "tried"; showState(); }
          // Still being judged: ask again shortly, for up to two minutes.
          if (mine.some((x) => !x.verdict || x.verdict === "TESTING") && waited++ < 24) setTimeout(check, 5000);
          else waited = 0;
        }
      } catch { /* the next check tries again */ } finally { checking = false; }
    };

    if (!handle) { statusLine.textContent = "Sign in to see whether you've solved this."; state = "new"; }
    else {
      try {
        state = await solvedState(handle);
        showState();
        // A timer paused by leaving may have been solved since: look before starting it again.
        if (state !== "solved") await check();
      } catch (error) {
        statusLine.textContent = `Couldn't check submissions: ${error.message}`;
        state = "new";
      }
    }
    if (timer.startedAt && state === "solved") { pauseRunningTimer(); saveTimer(); }
    autoStart();
    render();
    // The editor on this page and the submission pages (verdict-watch.js) report an accept at once.
    // For anything else, such as a phone, look when you come back to this tab, and once a minute while
    // the clock runs (below).
    document.addEventListener("zenith-solved", (e) => solved(e.detail));
    // You come back to this problem after submitting somewhere else: switching tabs, clicking into this
    // window while it sat beside another one, or Back from the submission page.
    const comeBack = () => {
      if (document.hidden || state === "solved" || Date.now() - lastCheck < 10_000) return;
      check();
      // A submission sent a moment ago can take a few seconds to reach the API: look twice more while
      // the clock runs, then stop.
      clearTimeout(followUp);
      if (timer.startedAt) followUp = setTimeout(() => { check(); followUp = setTimeout(check, 40_000); }, 20_000);
    };
    document.addEventListener("visibilitychange", comeBack);
    window.addEventListener("focus", comeBack);
    window.addEventListener("pageshow", (e) => { if (e.persisted) comeBack(); });

    // While the clock runs, ask the API once a minute too, so a solution sent from your phone or another
    // computer stops it even if you never touch this page. The clock still stops at the moment you
    // submitted. With the problem open in several tabs, only one of them asks: each tab claims the
    // problem in storage, and the others stay quiet while that claim is fresh. (The idea of asking the
    // API while the timer runs comes from CF Stopwatch; see the credits in the README.)
    const WATCH_EVERY = 60_000;
    const WATCH_KEY = "zenith-timer-watch";
    const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const watch = async () => {
      if (!handle || !timer.startedAt || state === "solved") return;
      if (Date.now() - lastCheck < WATCH_EVERY / 2) return; // a check just ran (you came back, or a follow-up)
      const claims = (await Z.loadStore(WATCH_KEY)) || {};
      const claim = claims[problemKey];
      if (claim && claim.tab !== tabId && Date.now() - claim.at < WATCH_EVERY * 1.5) return;
      for (const [k, c] of Object.entries(claims)) if (Date.now() - c.at > 10 * WATCH_EVERY) delete claims[k];
      claims[problemKey] = { tab: tabId, at: Date.now() };
      Z.saveStore(WATCH_KEY, claims);
      check();
    };
    setInterval(watch, WATCH_EVERY);
  }
})();
