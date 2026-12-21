# Profile-First Autofill UX

## Summary

The popup now uses reliable matches automatically and presents all review-required and unknown
fields in one consolidated review list. Selecting a profile field (and, where necessary, an exact
form option) is the mapping confirmation. The user then uses one **Fill Form** action. Confirmed
review mappings are stored locally for that site and form when the user clicks Fill Form.

The Options page and local profile workflow are unchanged. Profile values are still saved only
when the user explicitly saves the profile.

## Permissions

No manifest permissions needed to be removed. The existing permission set is already limited to:

- `activeTab`: temporary access to the active tab when the user invokes the extension.
- `scripting`: inject the content script on demand after that action.
- `storage`: store the profile and confirmed mappings in local Chrome storage.

There are no `host_permissions` or always-on `content_scripts`. The extension does not request
access to every site, and scanning does not require an additional per-field permission prompt.
The permission list is covered by `tests/manifest-permissions.test.mjs` and the production build
validator.

## Matching and Review Workflow

Matching precedence is:

1. A matching website adapter rule.
2. A previously confirmed mapping for the exact site, normalized path, form fingerprint, and
   field signature.
3. Exact English/Bengali semantic aliases.
4. Generic aliases and contextual matches, which remain review-only.

High-confidence matches are included in the Fill Form action without per-field confirmation.
Needs-review and unknown fields appear together in **Review suggestions**. Selecting a profile
field confirms that mapping; select/radio fields may also require selecting an exact available
form option. Unselected fields are not included in fill instructions. The popup no longer shows
individual approval and remember checkboxes or a separate save-mappings action.

Only confirmed review/unknown mappings are persisted. Mapping records contain the site context,
form/field signatures, profile property keys, and an option signature when relevant; they do not
contain profile values. The existing storage store continues to validate and merge mappings
without clearing unrelated profile data.

## Fill Safety

- Filling remains user-initiated. The extension does not submit forms.
- CAPTCHA, OTP, passwords, payment credentials, hidden tokens, declarations, and other protected
  controls remain excluded or unsupported.
- A non-empty value that differs from the profile value is left unchanged. This check is repeated
  after waiting for a dependent dropdown, so a value entered while the page is updating is not
  overwritten. A value already equal to the intended value is left as-is.
- There is no overwrite control in this workflow. To use the profile value instead, the user must
  clear the page field themselves before clicking Fill Form.
- Profile data remains local. This change adds no backend, external API, or logging of field
  values.
- Chrome local storage is not encrypted at rest. The local password-protected vault remains future
  work; users should protect their browser profile and device.

## NDR Unknown-Field Analysis

Validation used the repository's synthetic [NDR application fixture](../tests/fixtures/ndr-application.html)
and synthetic profile values only. It was not a live Chrome or NDR application run.

| Fixture profile state | Detected | High | Review | Unknown | Unsupported |
|---|---:|---:|---:|---:|---:|
| Empty profile | 57 | 1 | 0 | 55 | 1 |
| Synthetic profile populated across the supported sections | 57 | 48 | 8 | 0 | 1 |

The user's reported 54 detected / 39 unknown fields could not be reproduced from the checked-in
fixture, which yields 57 proposals. No active browser scan or the reported field list was
available, so that exact breakdown remains unverified.

The empty-profile unknowns are primarily fields with no corresponding saved profile values, not
missing aliases. With synthetic profile data, the fixture's single remaining unknown was
`same_as_present`: the profile exposed that boolean candidate only when true. The candidate is now
available for either boolean value and the existing NDR adapter rule maps it to
`addresses.permanentSameAsPresent`.

The eight review fields in the populated fixture are the present/permanent Upazila, SSC/HSC Group,
and Masters Examination, University, Subject, and Result Type controls. These are dynamic or
option-dependent selects whose fixture options do not establish an unambiguous exact choice, so
they remain review-only. The declaration control is intentionally unsupported. CAPTCHA is
excluded from eligible detection; neither it nor the final submission control is filled.

## Files Changed for This UX

- [src/popup/main.tsx](../src/popup/main.tsx): consolidated review UI, single Fill Form action, and
  save confirmed mappings locally.
- [src/matching/match-fields.ts](../src/matching/match-fields.ts): adapter-first precedence and
  helper for serializing confirmed review mappings.
- [src/matching/profile-fields.ts](../src/matching/profile-fields.ts): provide both boolean states
  for the permanent-address-equality mapping.
- [src/filling/form-filler.ts](../src/filling/form-filler.ts): protect existing field values,
  including values entered while awaiting dynamic options.
- [tests/matching.test.mjs](../tests/matching.test.mjs): persisted mapping reuse and adapter
  precedence.
- [tests/adapters.test.mjs](../tests/adapters.test.mjs): NDR same-as-present mapping.
- [tests/form-filler.test.mjs](../tests/form-filler.test.mjs): existing-value protection and
  dynamic dropdown race.
- [tests/manifest-permissions.test.mjs](../tests/manifest-permissions.test.mjs): least-permission
  assertion.

The worktree already contained uncommitted Phase 07A/07B build, content-script, and repeated
education changes before this UX work began. Those changes were preserved and are not attributed
to this report.

## Verification

- `pnpm typecheck` - passed.
- `pnpm test` - passed, 56 tests and 0 failures.
- `pnpm build` - passed; the unpacked Manifest V3 output and classic content-script bundle were
  validated.
- `git diff --check` - passed.
- Focused UX, matcher, adapter, filler, permission, and mapping-store tests - passed, 29 tests and
  0 failures.

## Remaining Limitations

- No real Chrome popup, Options, storage, or content-script interaction was verified in this task.
  The build and fixture tests are not evidence of live-browser behavior.
- The reported live 54/39 NDR breakdown was not available for field-by-field classification.
- Dynamic NDR options require review when the page has not loaded a unique matching option.
- Existing user-entered values are always protected; an in-extension overwrite choice is not
  provided.
- Live Chrome storage remains local but is not encrypted at rest.

This phase is implemented and ready for review, but it does not claim live Chrome verification or
production readiness.
