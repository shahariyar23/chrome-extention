# Phase 07D — Automatic Profile Learning

## Architecture

Learning is activated only after the user clicks **Scan Form**. The content script then attaches
capture listeners to the scanned eligible controls for the active page session. It does not poll
the page or observe values in the background. Re-scans refresh the eligible control descriptors;
the existing bounded DOM observer continues to handle dynamic form changes.

The content script groups changed fields, debounces one in-page review notification, and sends
field metadata to the service worker for matching. The first matching pass is metadata-only.
Ordinary values are read only after that pass identifies an exact, supported profile mapping.
Sensitive values are not read until the user individually opts in from the review UI. The service
worker applies the registered adapter and saved local mapping rules, then uses the existing profile
store for a validated serialized update.

## Detection and Consent

- Captures only trusted user interactions followed by the corresponding input/change event.
- Supports visible, enabled, editable input, textarea, select, checkbox, and radio controls.
- Excludes hidden, read-only, disabled, unsupported, file, password, authentication, payment,
  CAPTCHA, declaration, token, and other restricted controls.
- Empty values, placeholder text, and values longer than 5,000 characters are ignored.
- An initial metadata-only match identifies eligible properties before reading ordinary values.
  Unknown fields are not read or sent to the service worker. Ordinary mapped values are processed
  locally and represented by short-lived in-memory hashes for dismissal/repeat control; they are
  not persisted or logged. Pending sensitive changes retain field metadata only until opted in.
- One notification groups the pending field changes. **Review changes** opens the single summary;
  **No, Thanks** dismisses and discards the pending changes.
- Saving requires **Yes, Save**. Sensitive values additionally require their field-level opt-in.
- Conflicting existing values are masked in the review and require a separate explicit
  **Replace saved value** choice. A changed value is never silently written over a different
  saved value.

No values are transmitted to an external server. No profile data is written to storage merely by
scanning, typing, reviewing, dismissing, or closing the page.

## Matching and Profile Updates

Learning uses the existing matching engine in this order: website adapter rules, exact previously
approved site/form mappings, and exact English/Bengali semantic aliases. Only unique matches with
confidence of at least 0.9 and an exact adapter, alias, or approved-mapping reason are eligible.
Contextual-only, ambiguous, unsupported, and unknown fields are ignored.

Personal, contact, and address fields update the existing scalar profile property. Education,
employment, and qualification fields are mapped into explicit records; indexed repeated rows are
handled only when the detector or field name provides an index. Duplicate repeated records are
collapsed when their anchor values match, and existing records are reused where a complete
matching record can be identified. Date, year, email, and boolean values are validated before
storage. The serialized store update recomputes conflicts against the latest profile.

The store refuses to create a profile implicitly: the user must already have saved one. Existing
backup and restore formats are unchanged, and the extension continues to use the original local
profile storage key.

## Security Exclusions and Limitations

- Sensitive identifiers (NID, birth registration, passport, and date of birth) require explicit
  field-level review consent before their values are read or sent to the service worker.
- Passwords, OTP, CAPTCHA, authentication challenges, hidden tokens, payment data, and restricted
  controls are excluded from learning.
- Unknown fields are not read by the learning flow after the input/change event; the first
  metadata-only match filters them before value extraction.
- Repeated-record matching remains conservative and depends on semantic labels, adapter rules, or
  detected/name-derived row indices. It does not use visual position.
- Learning begins after an explicit scan and ends when the content script is removed or the page
  session ends. It does not passively monitor sites before the user invokes Scan Form.
- No live Chrome or NDR portal verification was available. Synthetic fixtures validate behavior,
  but browser UI rendering, actual event behavior, and live adapter coverage remain unverified.

## Tests

Focused synthetic tests cover trusted/recent interaction gating, grouped/debounced notifications,
dismissal/repeat suppression, sensitive metadata-only tracking, exact and previously approved
mapping, unknown and empty-field exclusion, sensitive-field consent, conflicts, email and boolean
validation, education/employment record insertion and deduplication, and persistence through the
existing local profile store.

Final regression results:

- `pnpm typecheck` — PASS.
- `pnpm test` — PASS (70 tests).
- `pnpm build` — PASS; Vite created the popup, options, background, and self-contained content
  bundles, and the extension manifest/build validator passed.
- `git diff --check` — PASS.

The test results are automated and fixture-based. They do not verify Chrome runtime behavior.
