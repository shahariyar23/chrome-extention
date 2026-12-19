# Architecture

## Runtime overview

The project is a React and TypeScript Chrome Manifest V3 extension built with Vite. Its runtime consists of:

- **Popup** (`src/popup/`): identifies the active page, requests a scan, presents matching/review choices, and sends fill/undo requests.
- **Options page** (`src/options/`): edits the central profile, matching preferences, and backup operations.
- **Service worker** (`src/background/`): handles extension messages and injects the content script on demand for the active tab.
- **Content script** (`src/content/`): detects eligible page controls, observes relevant DOM changes, and performs user-approved fills and undo in the isolated extension world.

The manifest does not declare broad host permissions or automatically registered content scripts. See [INSTALLATION.md](./INSTALLATION.md) for unpacked loading.

## Profile and storage

`src/profile/schema.ts` defines the Zod-validated, versioned profile model. The personal profile is independent of website field names and contains personal/contact data, separate addresses, education, employment, and other qualifications.

`src/storage/` provides typed local stores for profile data, matching preferences, website mappings, and backup metadata. Website mappings are not stored inside the personal profile. Profile persistence uses `chrome.storage.local`; profile schema migrations are in `src/profile/migrations.ts`.

## Detection and matching

`src/detection/` scans visible and eligible standard controls and generates generic descriptors and normalized context. It handles standalone controls, groups/repeated sections, dynamic changes, and unsupported field reporting without embedding NDR-specific selectors in the generic detector.

`src/matching/` creates deterministic candidates from stable profile keys, aliases, labels, names, IDs, placeholders, field type, and context. High-confidence matches remain reviewable in the popup; ambiguous/contextual matches require review, and unknown fields are not filled. Explicitly approved mappings are reused only for matching form and field signatures.

## Filling and undo

`src/filling/form-filler.ts` resolves descriptor keys to eligible controls, applies native value setters and observable input/change events, handles supported select/radio/checkbox controls, waits for dependent select options within a timeout, and maintains a temporary snapshot for undo. Submission controls and protected fields are excluded. A site's own scripts may make side effects that cannot always be undone.

## Website adapters

`src/adapters/` defines adapter contracts, registry resolution, sanitized site context, and structural fingerprints. The NDR adapter adds its own field aliases, dependent dropdown relationships, optional sections, and bounded user-triggered employment-row preparation. A failed/mismatched adapter falls back to generic detection and does not silently trust old adapter mappings.

An unregistered website can use manually selected and explicitly approved mappings stored by host/path, form fingerprint, and field signature. URL query strings are excluded.

## Backup

`src/backup/` defines the local-file provider and encrypted backup/restore service. The service validates profiles and backup format/schema versions, derives keys with PBKDF2-SHA-256, encrypts with AES-GCM, and requires explicit confirmation before replacing an existing profile. Cloud providers are not implemented.

## Tests and build

Tests in `tests/*.test.mjs` use Node's test runner and jsdom fixtures for profile validation/storage, backup crypto and restore safety, detection, matching, filling/undo, adapter resolution, and mapping persistence. They do not constitute a real Chrome installation test or a live NDR portal integration test.

`pnpm build` creates the unpacked extension in `dist/` and runs `scripts/validate-extension.mjs` to verify manifest version, required entries, permissions, and on-demand content-script packaging. Use `pnpm typecheck` and `pnpm test` for static and automated checks.
