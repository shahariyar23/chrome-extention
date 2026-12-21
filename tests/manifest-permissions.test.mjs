import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("requests only click-to-scan and local-storage permissions", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"),
  );

  assert.deepEqual([...manifest.permissions].sort(), [
    "activeTab",
    "scripting",
    "storage",
  ]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});
