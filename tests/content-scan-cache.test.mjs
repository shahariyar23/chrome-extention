import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("reuses the current document scan unless a forced rescan is requested", async () => {
  const dom = new JSDOM(
    '<form><label for="name">Full name</label><input id="name" name="fullName"></form>',
    { url: "https://ndr.teletalk.com.bd/application.php" },
  );
  const listeners = [];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.chrome = {
    runtime: {
      onMessage: {
        addListener(listener) {
          listeners.push(listener);
        },
      },
      sendMessage: () => Promise.resolve(),
    },
  };
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: "custom",
  });

  try {
    await vite.ssrLoadModule("/src/content/index.ts");
    assert.equal(listeners.length, 1);
    const handleMessage = listeners[0];
    const scan = (message) =>
      new Promise((resolve) => handleMessage(message, {}, resolve));

    const initial = await scan({ type: "SCAN_FORM" });
    const reused = await scan({ type: "SCAN_FORM" });
    const forced = await scan({ type: "SCAN_FORM", force: true });

    assert.strictEqual(reused.result, initial.result);
    assert.notStrictEqual(forced.result, initial.result);
    assert.equal(initial.result.totalDetectedFields, 1);
    assert.equal(dom.window.document.querySelector("#name").value, "");
  } finally {
    await vite.close();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.chrome;
  }
});
