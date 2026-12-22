// Every switch on the Settings page needs a default, and every default needs a switch.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const DEFAULTS = require(path.join(ROOT, "src/settings-defaults.js"));
const html = fs.readFileSync(path.join(ROOT, "settings/settings.html"), "utf8");
const keys = [...new Set([...html.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]))];
const NOT_A_CHECKBOX = ["toolbarIcon"]; // chosen with the radio buttons at the top of the page

test("every Settings switch has a default", () => {
  assert.deepEqual(keys.filter((k) => !(k in DEFAULTS)), []);
});

test("every default has a Settings switch", () => {
  const missing = Object.keys(DEFAULTS).filter((k) => !keys.includes(k) && !NOT_A_CHECKBOX.includes(k));
  assert.deepEqual(missing, []);
});

test("defaults are true or false, except the toolbar choice", () => {
  for (const [k, v] of Object.entries(DEFAULTS)) {
    if (NOT_A_CHECKBOX.includes(k)) continue;
    assert.equal(typeof v, "boolean", k);
  }
});
