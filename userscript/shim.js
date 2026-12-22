// CF Infinity as a userscript (issue #5): the extension's content scripts, run by a userscript manager
// such as Violentmonkey or Tampermonkey, for browsers that can't install the extension (Android browsers
// without Chrome 128+ extensions). scripts/build-userscript.py puts this file in front of those scripts.
//
// The scripts call chrome.storage and chrome.runtime. This file stands in for the parts they use:
//   chrome.storage.local get / set / remove and chrome.storage.onChanged: kept in the manager's storage
//   (GM_getValue), or in localStorage when the manager gives none
//   chrome.runtime.sendMessage: only "zenith-fetch-css" (dark mode reads Codeforces' stylesheets) is
//   answered; the rest needs the extension's background page and answers nothing
// Without the Settings page, "CF Infinity settings" in the manager's menu opens a small switch list.
function cfInfinityShim(env) {
  const { CSS, SETTINGS, GM = {} } = env;
  const PREFIX = "cf-infinity:";
  const hasGM = typeof GM.getValue === "function" && typeof GM.setValue === "function";
  const decode = (raw) => { if (raw == null) return undefined; try { return JSON.parse(raw); } catch { return undefined; } };
  const read = (k) => decode(hasGM ? GM.getValue(PREFIX + k) : localStorage.getItem(PREFIX + k));
  const write = (k, v) => { const raw = JSON.stringify(v); if (hasGM) GM.setValue(PREFIX + k, raw); else localStorage.setItem(PREFIX + k, raw); };
  const drop = (k) => { if (hasGM) GM.deleteValue?.(PREFIX + k); else localStorage.removeItem(PREFIX + k); };
  const allKeys = () => {
    const names = hasGM ? (GM.listValues?.() || []) : Object.keys(localStorage);
    return names.filter((n) => n.startsWith(PREFIX)).map((n) => n.slice(PREFIX.length));
  };
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const later = (fn) => setTimeout(fn, 0); // chrome answers asynchronously, and the scripts expect that

  const listeners = [];
  const emit = (changes) => {
    if (!Object.keys(changes).length) return;
    for (const fn of listeners.slice()) { try { fn(changes, "local"); } catch (e) { console.warn("CF Infinity:", e); } }
  };
  // Another tab changed a value: tell this tab's scripts, as chrome.storage.onChanged would.
  if (!hasGM) {
    globalThis.addEventListener?.("storage", (e) => {
      if (!e.key || !e.key.startsWith(PREFIX)) return;
      emit({ [e.key.slice(PREFIX.length)]: { oldValue: decode(e.oldValue), newValue: decode(e.newValue) } });
    });
  }

  const local = {
    get(keys, callback) {
      const defaults = keys && typeof keys === "object" && !Array.isArray(keys) ? keys : null;
      const list = keys == null ? allKeys() : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) {
        const v = read(k);
        if (v !== undefined) out[k] = v;
        else if (defaults && defaults[k] !== undefined) out[k] = defaults[k];
      }
      if (callback) { later(() => callback(out)); return undefined; }
      return Promise.resolve(out);
    },
    set(items, callback) {
      const changes = {};
      for (const [k, v] of Object.entries(items || {})) {
        changes[k] = { oldValue: read(k), newValue: copy(v) };
        write(k, v);
      }
      later(() => { emit(changes); callback?.(); });
      return Promise.resolve();
    },
    remove(keys, callback) {
      const changes = {};
      for (const k of [].concat(keys)) {
        const old = read(k);
        if (old !== undefined) changes[k] = { oldValue: old };
        drop(k);
      }
      later(() => { emit(changes); callback?.(); });
      return Promise.resolve();
    }
  };

  const fetchText = (url) => new Promise((resolve) => {
    let u = null;
    try { u = new URL(url); } catch { u = null; }
    if (!u || u.protocol !== "https:" || !/(^|\.)codeforces\.(com|org)$/.test(u.hostname)) { resolve(""); return; }
    if (typeof GM.xmlHttpRequest === "function") {
      GM.xmlHttpRequest({ method: "GET", url: u.href, anonymous: true, onload: (r) => resolve(r.status === 200 ? r.responseText : ""), onerror: () => resolve(""), ontimeout: () => resolve("") });
    } else {
      fetch(u.href, { credentials: "omit" }).then((r) => (r.ok ? r.text() : "")).then(resolve, () => resolve(""));
    }
  });

  const runtime = {
    id: "cf-infinity-userscript",
    lastError: undefined,
    getURL: (path) => (path === "styles.css" ? `data:text/css;charset=utf-8,${encodeURIComponent(CSS)}` : ""),
    sendMessage(message, callback) {
      const answer = message?.type === "zenith-fetch-css" ? fetchText(message.url).then((text) => ({ text })) : Promise.resolve(undefined);
      answer.then((r) => callback?.(r));
    },
    onMessage: { addListener() {}, removeListener() {} } // the toolbar popup isn't there to send any
  };

  const chrome = { storage: { local, onChanged: { addListener: (fn) => listeners.push(fn), removeListener: (fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); } } }, runtime };

  // The extension's styles as an ordinary <style id="zenith-style">, where src/cf-api.js would put them.
  function addStyles(doc) {
    if (doc.getElementById("zenith-style")) return;
    const style = doc.createElement("style");
    style.id = "zenith-style";
    style.textContent = CSS;
    (doc.head || doc.documentElement).append(style);
  }

  // A small list of switches, saved where the extension's Settings page saves them.
  function openSettings(doc) {
    doc.getElementById("cf-infinity-settings")?.remove();
    const saved = read("zenith-settings") || {};
    const box = doc.createElement("div");
    box.id = "cf-infinity-settings";
    box.style.cssText = "position:fixed;inset:5% 5% auto 5%;max-height:85vh;overflow:auto;z-index:2147483647;background:#fff;color:#222;border:1px solid #888;border-radius:8px;padding:12px 14px;font:14px/1.4 sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3)";
    const title = doc.createElement("b");
    title.textContent = "CF Infinity settings";
    const close = doc.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.style.cssText = "float:right";
    close.addEventListener("click", () => box.remove());
    box.append(close, title);
    for (const { key, label, def } of SETTINGS) {
      const row = doc.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:8px";
      const input = doc.createElement("input");
      input.type = "checkbox";
      input.dataset.key = key;
      input.checked = saved[key] ?? def;
      input.addEventListener("change", () => {
        const next = { ...(read("zenith-settings") || {}), [key]: input.checked };
        local.set({ "zenith-settings": next });
      });
      const text = doc.createElement("span");
      text.textContent = label;
      row.append(input, text);
      box.append(row);
    }
    doc.body.append(box);
    return box;
  }

  // Chrome's match patterns (https://codeforces.com/contest/*/standings*) as tests on the page address.
  const pattern = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
  function filesFor(url, groups, runAt) {
    const bare = url.split("#")[0];
    const seen = new Set();
    const out = [];
    for (const g of groups) {
      if ((g.runAt || "document_idle") !== runAt) continue;
      if (!g.matches.some((m) => pattern(m).test(bare))) continue;
      if ((g.exclude || []).some((m) => pattern(m).test(bare))) continue;
      for (const f of g.files) if (!seen.has(f)) { seen.add(f); out.push({ file: f, world: g.world || "ISOLATED" }); }
    }
    return out;
  }

  return { chrome, addStyles, openSettings, filesFor, pattern };
}
if (typeof module !== "undefined") module.exports = { cfInfinityShim };
