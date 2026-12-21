# Phase 07B — Content Script Module Loading Fix

**Date:** 2026-12-20

**Branch:** `phase-07a-chrome-integration`

## Root Cause

The original Vite build included the popup, Options page, Manifest V3 service worker, and content script as multiple Rollup inputs. Rollup extracted code shared by those entries into `dist/assets/` chunks. The generated `dist/content.js` therefore began with static ES module imports from the shared `messages` and `registry` chunks.

The service worker injects `content.js` using `chrome.scripting.executeScript({ files: ["content.js"] })`. That injects a classic script, which cannot contain static ES module imports or exports. Chrome consequently reported `Cannot use import statement outside a module`. The service worker itself is a module and can continue using ES module imports.

## Files Changed for This Fix

- `vite.config.ts` — removed the content script from the multi-entry application build. Development builds no longer clear `dist` on each watcher startup.
- `vite.content.config.ts` — added a dedicated single-entry IIFE build for `src/content/index.ts`, outputting a self-contained `dist/content.js`.
- `tsconfig.node.json` — includes the new Vite config in Node-side type checking.
- `package.json` — builds the application and content targets separately; routes `pnpm dev` through the dual-watcher script.
- `scripts/dev.mjs` — clears generated `dist` once, then starts application and content-script watchers without racing to clear each other's output.
- `scripts/validate-extension.mjs` — parses the generated content script as a classic script using `node:vm` and rejects dynamic `import()`.
- `docs/PHASE_07B_CONTENT_SCRIPT_FIX.md` — this report.

Existing uncommitted Phase 07A changes to matching and fixture tests remain in the worktree and were not changed as part of this fix.

## Build and Manifest Verification

- The main build still emits the service worker as a module. `public/manifest.json` retains `background.type: "module"`.
- The existing on-demand injection remains in place: the manifest does not declare `content_scripts`, and the service worker injects `content.js` only after a scan request.
- Permissions and host permissions were not changed.
- The generated manifest validator confirms the expected popup, Options page, service worker, and `content.js` output files.

### Generated Output

Before the fix, `dist/content.js` started with imports from shared output chunks, for example:

```js
import{...}from"./assets/messages-DgBdNarq.js";import{...}from"./assets/registry-COOC97aw.js";
```

After the fix, the production `dist/content.js` is 35,442 bytes and starts with an IIFE:

```js
(function(){var e=...
```

Direct output inspection confirmed:

- `node:vm.Script` accepts `dist/content.js` as classic JavaScript.
- No static top-level `import`/`export` statements are present.
- No dynamic `import()` remains.
- `dist/service-worker.js` still contains module imports, and the generated manifest marks it as `type: "module"`.

The build validation script performs the classic-script parse and dynamic-import assertion on every production build; a Vite build alone is not treated as sufficient validation.

## Regression Results

| Command | Result |
|---|---|
| `pnpm typecheck` | **PASS** |
| `pnpm test` | **PASS** — 51 tests, 0 failures |
| `pnpm build` | **PASS** — application build, IIFE content build, manifest validation, and classic-script validation |
| `git diff --check` | **PASS** |
| `pnpm dev` | **PASS** — both application and content-script watchers produced their respective outputs; the development content script passed the classic-script parser check |

## Real Chrome Verification Still Required

The user reported the original Chrome error, but this build has not yet been reloaded and verified in the user's active Chrome session. The source/build fix is verified; the real Chrome issue must not be marked fixed until confirmed there.

1. In `chrome://extensions`, click **Reload** for My Job Autofill. Do not remove or reinstall it.
2. Before refreshing the NDR page, ensure there is no unsaved application data. Refresh the page only if safe.
3. Check the extension's **Errors** section and confirm the import SyntaxError does not return.
4. On the NDR application page, use an empty or synthetic profile and click **Scan Form** only. Confirm a detection result appears and no content-script/message error is shown. Do not fill fields, submit, interact with CAPTCHA, or make a payment.
5. Report whether the content script starts and the popup receives the scan result. If an error remains, share only the error text with URLs/query parameters and personal data removed.

Until that check is complete, real Chrome runtime status is **NOT TESTED** and production readiness is not established.
