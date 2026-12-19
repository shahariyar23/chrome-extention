# Backup and restore guide

## Create an encrypted backup

1. Open Options and select **Backup**.
2. Enter a password of at least 12 characters and confirm it. Use a unique password that you can retain safely.
3. Select **Export encrypted backup** and check your browser's download location for `my-job-autofill-backup-YYYY-MM-DD.json`.

The extension encrypts the validated profile using Web Crypto AES-GCM with PBKDF2-SHA-256 key derivation, a fresh random salt and IV per export, and 600,000 PBKDF2 iterations. The backup includes format/schema metadata and encrypted profile data. The password is not saved by the extension.

## Restore a backup

1. In Options > **Backup**, choose the backup JSON file.
2. Enter the password used to create it and decrypt it to see a profile summary.
3. Review the preview. If a local profile already exists, confirm the explicit overwrite prompt before restoration.

Malformed files, unsupported versions, incorrect passwords, and corrupted ciphertext are rejected with errors. Older supported profile schemas are migrated during validation/restoration.

## Recovery and data safety

- A forgotten backup password cannot be recovered by this extension. Keep it separately from the backup file.
- Keep backups in a location you control, and consider a second secure copy. The extension does not upload them.
- Importing replaces the existing profile only after confirmation; export does not overwrite your profile.
- The profile in Chrome's local extension storage is not encrypted by this application. A downloaded encrypted backup does not encrypt the live profile storage.
- Removing the extension or browser profile may remove local profile data. Retain a current backup before uninstalling or moving browsers.
- Backup creation is local; the extension does not provide cloud backup.
