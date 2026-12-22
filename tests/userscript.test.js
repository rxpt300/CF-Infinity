// Issue #5: the userscript build. The shim must behave like the bits of chrome.storage and chrome.runtime
// the content scripts use, run the right scripts on each page, and the build must produce a script that
// parses and lists every content script.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const { cfInfinityShim } = require(path.join(ROOT, "userscript/shim.js"));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const wait = () => new Promise((r) => setTimeout(r, 5));

function fakeGM() {
  const store = new Map();
  return {
    store,
    getValue: (k) => store.get(k),
    setValue: (k, v) => store.set(k, v),
    deleteValue: (k) => store.delete(k),
    listValues: () => [...store.keys()]
  };
}

test("storage: set, get with a callback or a promise, defaults, remove", async () => {
  const GM = fakeGM();
  const { chrome } = cfInfinityShim({ CSS: "", SETTINGS: [], GM });
  await chrome.storage.local.set({ "zenith-timers": { "1-A": { elapsed: 5 } }, n: 3 });
  assert.deepEqual(await chrome.storage.local.get(["zenith-timers", "missing"]), { "zenith-timers": { "1-A": { elapsed: 5 } } });
  const viaCallback = await new Promise((r) => chrome.storage.local.get(["n"], r));
  assert.deepEqual(viaCallback, { n: 3 });
  assert.deepEqual(await chrome.storage.local.get({ n: 0, other: 7 }), { n: 3, other: 7 });
  assert.deepEqual(Object.keys(await chrome.storage.local.get(null)).sort(), ["n", "zenith-timers"]);
  await chrome.storage.local.remove("n");
  assert.deepEqual(await chrome.storage.local.get("n"), {});
  assert.ok([...GM.store.keys()].every((k) => k.startsWith("cf-infinity:"))); // its own names in the manager
});

test("storage: values are copies, as with chrome.storage", async () => {
  const { chrome } = cfInfinityShim({ CSS: "", SETTINGS: [], GM: fakeGM() });
  const obj = { a: 1 };
  await chrome.storage.local.set({ k: obj });
  obj.a = 2;
  const got = (await chrome.storage.local.get("k")).k;
  got.a = 3;
  assert.equal((await chrome.storage.local.get("k")).k.a, 1);
});

test("storage: onChanged tells listeners what changed, after the call returns", async () => {
  const { chrome } = cfInfinityShim({ CSS: "", SETTINGS: [], GM: fakeGM() });
  const seen = [];
  chrome.storage.onChanged.addListener((changes, area) => seen.push([area, changes]));
  chrome.storage.local.set({ "zenith-settings": { darkMode: true } });
  assert.equal(seen.length, 0); // not yet: chrome answers later too
  await wait();
  assert.deepEqual(seen, [["local", { "zenith-settings": { oldValue: undefined, newValue: { darkMode: true } } }]]);
  chrome.storage.local.remove("zenith-settings");
  await wait();
  assert.deepEqual(seen[1], ["local", { "zenith-settings": { oldValue: { darkMode: true } } }]);
});

test("storage: without a manager's storage it falls back to localStorage", async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  Object.defineProperty(globalThis.localStorage, "keys", { value: () => [...mem.keys()] });
  try {
    const { chrome } = cfInfinityShim({ CSS: "", SETTINGS: [], GM: {} });
    await chrome.storage.local.set({ x: [1, 2] });
    assert.equal(mem.get("cf-infinity:x"), "[1,2]");
    assert.deepEqual(await chrome.storage.local.get("x"), { x: [1, 2] });
  } finally { delete globalThis.localStorage; }
});

test("runtime: only the stylesheet fetch is answered, and only for Codeforces addresses", async () => {
  const asked = [];
  const GM = { xmlHttpRequest: (o) => { asked.push(o.url); o.onload({ status: 200, responseText: "body{}" }); } };
  const { chrome } = cfInfinityShim({ CSS: "a{}", SETTINGS: [], GM });
  const ask = (msg) => new Promise((r) => chrome.runtime.sendMessage(msg, r));
  assert.deepEqual(await ask({ type: "zenith-fetch-css", url: "https://codeforces.org/s/1/css/x.css" }), { text: "body{}" });
  assert.deepEqual(await ask({ type: "zenith-fetch-css", url: "https://evil.example/x.css" }), { text: "" });
  assert.equal(await ask({ type: "zenith-send-to-editor" }), undefined);
  assert.deepEqual(asked, ["https://codeforces.org/s/1/css/x.css"]);
  assert.match(chrome.runtime.getURL("styles.css"), /^data:text\/css/);
});

// The manifest's own groups, as the build passes them.
const groups = manifest.content_scripts.map((g) => ({ matches: g.matches, exclude: g.exclude_matches || [], runAt: g.run_at, world: g.world || "ISOLATED", files: g.js }));
const filesOn = (url, runAt = "document_idle") => cfInfinityShim({ CSS: "", SETTINGS: [], GM: {} }).filesFor(url, groups, runAt).map((f) => f.file);

test("pages: the contest page gets the live graph, the standings page doesn't", () => {
  assert.ok(filesOn("https://codeforces.com/contest/1267").includes("src/codeforces.js"));
  const standings = filesOn("https://codeforces.com/contest/1267/standings");
  assert.ok(!standings.includes("src/codeforces.js"));
  assert.ok(standings.includes("src/standings.js"));
  assert.deepEqual(filesOn("https://codeforces.com/blog/entry/1", "document_start"), ["src/theme.js"]);
});

test("pages: a script that two groups list runs once, in the first group's order", () => {
  const files = filesOn("https://codeforces.com/contest/1267/problem/A");
  assert.equal(new Set(files).size, files.length);
  assert.ok(files.indexOf("src/settings-defaults.js") < files.indexOf("src/panel.js"));
  assert.ok(files.indexOf("src/cf-api.js") < files.indexOf("src/problem.js"));
});

test("pages: the profile graph script runs in the page itself", () => {
  const shim = cfInfinityShim({ CSS: "", SETTINGS: [], GM: {} });
  const compare = shim.filesFor("https://codeforces.com/profile/tourist", groups, "document_idle").find((f) => f.file === "src/rating-compare.js");
  assert.equal(compare.world, "MAIN");
});

test("the build writes one userscript that parses and holds every content script but the editor", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cfi-us-"));
  execFileSync("python3", [path.join(ROOT, "scripts/build-userscript.py"), dir], { stdio: "pipe" });
  const file = path.join(dir, "cf-infinity.user.js");
  const text = fs.readFileSync(file, "utf8");
  execFileSync(process.execPath, ["--check", file]);
  assert.match(text, /^\/\/ ==UserScript==/);
  assert.match(text, new RegExp(`// @version\\s+${manifest.version.replace(/\./g, "\\.")}`));
  assert.deepEqual([...text.matchAll(/^\/\/ @match\s+(\S+)/gm)].map((m) => m[1]), ["https://codeforces.com/*", "https://www.codeforces.com/*"]);
  const skipped = ["src/vendor/codemirror.js", "src/custom-run.js", "src/editor.js", "src/cph-submit.js"];
  for (const f of new Set(manifest.content_scripts.flatMap((g) => g.js))) {
    assert.equal(text.includes(`${JSON.stringify(f)}:`), !skipped.includes(f), f);
  }
  assert.ok(fs.statSync(file).size < 400 * 1024, "small enough for a phone");
});
