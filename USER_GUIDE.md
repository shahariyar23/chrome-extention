# User guide

## Create and edit your profile

1. Open the extension's Options page using **Open Profile** in the popup or the extension's menu.
2. Use the section navigation to edit Personal Profile, Education, Address, Experience, or Other Qualifications.
3. Add, edit, or remove records in the repeatable sections. Leave unknown or inapplicable values empty; the extension does not supply personal details for you.
4. Save changes. Review validation feedback if a value is invalid. Use the discard action if you want to abandon unsaved edits.

The present and permanent addresses are stored separately. **Same as Present Address** is a relationship setting; it does not erase the permanent address you entered.

## Scan and review an application form

1. Open the application page in a normal browser tab and ensure the profile is saved.
2. Open My Job Autofill and select **Scan Form**.
3. Review the detected form fields, matching candidates, unknown fields, and any reported errors.
4. Review the proposed profile keys and dropdown choices. Contextual, ambiguous, and otherwise uncertain matches require review.
5. For an unknown field, choose a profile field yourself. Save a website mapping only if you explicitly approve it; saved mappings are reused only when the form context and field signature still match.
6. Select **Fill Matched Fields** to fill the approved fields. Check the page and correct any values before continuing.
7. Use **Undo Last Fill** if the last fill changed fields incorrectly and the undo action is available.

Unknown fields are not guessed or filled automatically. Dropdown choices are not selected automatically when the available options are ambiguous. A page may react to changes, and undo cannot guarantee reversal of every site-side effect.

## NDR Teletalk and other sites

The first adapter targets the NDR Teletalk application path and recognizes a specific form structure. If the hostname, path, or form fingerprint does not match, adapter-specific rules are not trusted; the extension falls back to generic detection and asks you to review uncertain mappings.

For an unregistered site, universal detection can offer manually reviewed mappings. The adapter has only been tested against a synthetic NDR-like fixture; actual portal markup may differ.

## Manual actions and safety

- CAPTCHA, OTP, passwords, authentication fields, payment credentials, and final submission controls must be handled manually.
- The extension never clicks a final application submit button.
- Always verify names, identification numbers, addresses, education, and other details on the website before submitting an application.
- Do not use the extension on a page if you do not trust the site.

## Troubleshooting

- If scanning is unavailable, check that the active tab is a regular website page and reload the extension from `chrome://extensions`.
- If no fields are found or the adapter reports a mismatch, use the generic scan results and review any mappings; do not assume the website structure is supported.
- If an operation reports an error, stop and inspect the page before retrying. Do not submit a partially completed form without reviewing it.
