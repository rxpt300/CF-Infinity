// Runs one of the extension's scripts the way the browser does (a plain script, not a module) in a fresh
// sandbox, and returns the sandbox so a test can read what the script put on it, such as Zenith.
// Pass stand-ins for the browser bits the script touches, e.g. { document, chrome, location }.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..", "..");

function loadScripts(files, globals = {}) {
  const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, URL, ...globals };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox.window || sandbox;
  vm.createContext(sandbox);
  for (const file of [].concat(files)) {
    const full = path.join(ROOT, file);
    vm.runInContext(fs.readFileSync(full, "utf8"), sandbox, { filename: full });
  }
  return sandbox;
}

module.exports = { loadScripts, ROOT };
