import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Script } from "node:vm";

const outputDirectory = resolve("dist");
const manifest = JSON.parse(
  await readFile(resolve(outputDirectory, "manifest.json"), "utf8"),
);
const outputFiles = new Set(await readdir(outputDirectory));
const serviceWorker = await readFile(resolve(outputDirectory, "service-worker.js"), "utf8");
const contentScript = await readFile(resolve(outputDirectory, "content.js"), "utf8");

assert.equal(manifest.manifest_version, 3, "The extension must use Manifest V3.");
assert.equal(manifest.background?.service_worker, "service-worker.js");
assert.equal(manifest.action?.default_popup, "popup.html");
assert.equal(manifest.options_page, "options.html");
assert.equal(manifest.content_scripts, undefined, "Content scripts should be injected on demand.");
assert.deepEqual(
  [...(manifest.permissions ?? [])].sort(),
  ["activeTab", "scripting", "storage"],
  "Only the required active-tab scanning and local profile storage permissions should be requested.",
);
assert.equal(manifest.host_permissions, undefined, "Broad host permissions are not expected.");
assert.ok(outputFiles.has("service-worker.js"), "The background worker must be built.");
assert.ok(outputFiles.has("content.js"), "The on-demand content script must be built.");
assert.ok(
  /files:\[`content\.js`\]/.test(serviceWorker),
  "The service worker must inject the content script only after a scan request.",
);
assert.doesNotThrow(
  () => new Script(contentScript, { filename: "dist/content.js" }),
  "The injected content script must be valid classic JavaScript with no module imports or exports.",
);
assert.doesNotMatch(
  contentScript,
  /\bimport\s*\(/,
  "The injected content script must not rely on dynamic module imports.",
);
assert.ok(outputFiles.has("popup.html"), "The popup page must be built.");
assert.ok(outputFiles.has("options.html"), "The options page must be built.");

console.log("Extension manifest and unpacked build validated.");
