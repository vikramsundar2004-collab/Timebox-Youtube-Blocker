const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const manifestPath = path.join(root, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function fileExists(file) {
  return fs.existsSync(path.join(root, file));
}

assert(manifest.manifest_version === 3, "manifest_version must be 3.");
assert(manifest.background?.service_worker, "A Manifest V3 service worker is required.");
assert(fileExists(manifest.background.service_worker), `Missing ${manifest.background.service_worker}.`);
assert(fileExists(manifest.action?.default_popup), `Missing ${manifest.action?.default_popup}.`);
assert(fileExists(manifest.options_page), `Missing ${manifest.options_page}.`);
assert(fileExists("content-blocker.js"), "Missing content-blocker.js.");

for (const permission of ["alarms", "declarativeNetRequest", "storage", "tabs"]) {
  assert(manifest.permissions.includes(permission), `Missing ${permission} permission.`);
}

for (const host of ["*://*.youtube.com/*", "*://*.youtu.be/*", "*://*.youtube-nocookie.com/*"]) {
  assert(manifest.host_permissions.includes(host), `Missing host permission ${host}.`);
}

console.log("Extension manifest looks good.");
