"""Builds CF Infinity as one userscript: python scripts/build-userscript.py [output folder] [--with-editor]

Writes cf-infinity.user.js for Violentmonkey or Tampermonkey, for browsers that can't install the
extension, such as most Android browsers (issue #5). It runs the content scripts manifest.json lists,
on the same pages and in the same order, with userscript/shim.js standing in for chrome.storage and
chrome.runtime.

Left out, because they need the extension's background page or are heavy for a phone: the code editor
(CodeMirror, about 640 KB), Send to editor and cph submit. --with-editor keeps the code editor.
The toolbar popup, the Settings page and contest reminders aren't part of a userscript; the manager's
menu has "CF Infinity settings" instead.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]
with_editor = "--with-editor" in sys.argv
out = Path(args[0] if args else "dist")
out.mkdir(parents=True, exist_ok=True)

SKIP_FILES = {"src/cph-submit.js", "src/editor.js"} | (set() if with_editor else {"src/vendor/codemirror.js", "src/custom-run.js"})
SKIP_SETTINGS = {"cphSubmit", "sendToEditor", "contestReminders"} | (set() if with_editor else {"customRun", "editorFocus"})

manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
groups, files, main_world = [], [], {}
for g in manifest["content_scripts"]:
    keep = [f for f in g.get("js", []) if f not in SKIP_FILES]
    if not keep:
        continue
    groups.append({"matches": g["matches"], "exclude": g.get("exclude_matches", []), "runAt": g.get("run_at", "document_idle"),
                   "world": g.get("world", "ISOLATED"), "files": keep})
    for f in keep:
        if g.get("world") == "MAIN":
            main_world[f] = (ROOT / f).read_text(encoding="utf-8")
        elif f not in files:
            files.append(f)
all_matches = {m for g in groups for m in g["matches"]}
# Only the widest patterns: https://codeforces.com/* already covers https://codeforces.com/contest/*.
matches = sorted(m for m in all_matches if not any(w != m and w.endswith("/*") and m.startswith(w[:-1]) for w in all_matches))

# The switches, with the names the Settings page gives them.
defaults_src = (ROOT / "src/settings-defaults.js").read_text(encoding="utf-8")
defaults = {k: v == "true" for k, v in re.findall(r"^\s+(\w+):\s*(true|false)", defaults_src, re.M)}
html = (ROOT / "settings/settings.html").read_text(encoding="utf-8")
settings = []
for key, label in re.findall(r'data-key="(\w+)"><span><b>(.*?)</b>', html):
    if key in SKIP_SETTINGS or key not in defaults:
        continue
    label = re.sub(r"<em[^>]*>.*?</em>|<[^>]+>", "", label).strip()
    settings.append({"key": key, "label": label, "def": defaults[key]})

version = manifest["version"]
header = f"""// ==UserScript==
// @name         CF Infinity
// @namespace    https://github.com/Sukumarsawant/CF-Infinity
// @version      {version}
// @description  {manifest["description"]} (userscript build)
// @homepageURL  {manifest.get("homepage_url", "")}
{chr(10).join(f"// @match        {m}" for m in matches)}
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      codeforces.org
// @connect      codeforces.com
// ==/UserScript==
// Built by scripts/build-userscript.py from the extension's own files; don't edit this file by hand.
"""

parts = [header, "(function () {", (ROOT / "userscript/shim.js").read_text(encoding="utf-8")]
parts.append(f"const CSS = {json.dumps((ROOT / 'styles.css').read_text(encoding='utf-8'))};")
parts.append(f"const SETTINGS = {json.dumps(settings)};")
parts.append(f"const GROUPS = {json.dumps(groups)};")
parts.append(f"const MAIN_WORLD = {json.dumps(main_world)};")
parts.append("""// Managers hand the GM_ functions to the script by name, not always on window, so look them up by name.
const GM = {
  getValue: typeof GM_getValue === "function" ? GM_getValue : undefined,
  setValue: typeof GM_setValue === "function" ? GM_setValue : undefined,
  deleteValue: typeof GM_deleteValue === "function" ? GM_deleteValue : undefined,
  listValues: typeof GM_listValues === "function" ? GM_listValues : undefined,
  xmlHttpRequest: typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : undefined
};
const shim = cfInfinityShim({ CSS, SETTINGS, GM });
const chrome = shim.chrome; // what the extension's scripts below call
const FILES = {""")
for f in files:
    code = (ROOT / f).read_text(encoding="utf-8")
    parts.append(f"{json.dumps(f)}: function () {{\n{code}\n}},")
parts.append("""};
function run(runAt) {
  for (const { file, world } of shim.filesFor(location.href, GROUPS, runAt)) {
    try {
      if (world === "MAIN") {
        // Scripts that need the page's own objects (the rating graph) go into the page.
        const s = document.createElement("script");
        s.textContent = MAIN_WORLD[file];
        (document.head || document.documentElement).append(s);
        s.remove();
      } else FILES[file].call(globalThis);
    } catch (e) { console.warn("CF Infinity:", file, e); }
  }
}
if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand("CF Infinity settings", () => shim.openSettings(document));
run("document_start");
const idle = () => { shim.addStyles(document); run("document_end"); run("document_idle"); };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", idle, { once: true });
else idle();
})();
""")
target = out / "cf-infinity.user.js"
target.write_text("\n".join(parts), encoding="utf-8")
print(f"Wrote {target.resolve()} ({target.stat().st_size // 1024} KB, {len(files) + len(main_world)} scripts)")
