# Security and privacy

## Data handling

- Personal profile data is stored locally using `chrome.storage.local`.
- Website mappings and matching preferences are stored separately from profile records.
- The extension does not require an account, backend, or external API.
- The extension does not intentionally send profile data to analytics or remote services.
- Downloaded backups contain encrypted profile data. The live profile in extension storage is not encrypted by this application.

## Permissions and execution

The Manifest V3 build requests only:

- `activeTab` to interact with a user-selected active tab.
- `scripting` to inject the bundled content script for a requested scan.
- `storage` for profile, mapping, preference, and backup metadata storage.

There are no broad `host_permissions` or manifest-wide automatic content-script registrations. The content script runs in Chrome's isolated extension world and communicates through extension messaging. It does not execute in the page's JavaScript world.

## Form and website safety

- The detector excludes hidden, password, authentication, and CAPTCHA fields; it does not need to read their values.
- Matching is deterministic and local. Unknown fields remain unfilled until the user chooses a mapping.
- Saved website mappings are tied to sanitized host/path, form context, and field signatures and contain profile keys rather than profile values.
- The extension does not bypass anti-bot controls or automatically submit applications.
- Website scripts can react to input events and may alter the page. Review values and use undo where available; undo cannot guarantee reversal of remote or irreversible page-side effects.

## Backup cryptography

Encrypted JSON exports use AES-GCM authenticated encryption and PBKDF2-SHA-256 key derivation through Web Crypto. The implementation uses a random salt and IV for each export and 600,000 PBKDF2 iterations. Passwords and encryption keys are not hardcoded or persisted by the backup feature. A forgotten password cannot be recovered.

## User practices and limitations

- Use the extension only on sites you trust and verify every filled field before submitting.
- Protect your operating-system account and Chrome profile; local extension storage is not an encrypted vault.
- Keep backup passwords and files secure and separate.
- This project has not undergone independent penetration testing or live malicious-site testing. Automated tests and static review do not prove the absence of vulnerabilities.

Report suspected security issues privately to the repository maintainer rather than including personal profile data in a public issue.
