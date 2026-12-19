# My Job Autofill

My Job Autofill is a local-first Chrome Manifest V3 extension for reusing a personal profile on job application forms. Profile data is stored in the browser's extension storage. The extension has no required backend or external API.

## Current capabilities

- Edit personal details, contact information, separate present/permanent addresses, education, employment, and other qualifications.
- Validate and persist a versioned profile locally.
- Detect eligible form fields when the user requests a scan of the active tab.
- Match profile fields deterministically using labels, names, IDs, placeholders, aliases, and context. Unknown or uncertain fields require review.
- Preview filling, handle supported text/select/radio/checkbox controls, and undo the last fill where possible.
- Use a website adapter for the NDR Teletalk application page, with universal detection as fallback.
- Export and restore password-protected encrypted JSON backups.

The NDR adapter is validated against a synthetic fixture. Live application markup and live Chrome behavior have not been verified. CAPTCHA, OTP, authentication, payment, and final submission actions are not automated.

## Requirements

- Node.js compatible with the installed Vite version.
- pnpm.
- Chrome or a Chromium-based browser for installing and using the extension.

## Development

```sh
pnpm install
pnpm dev
```

`pnpm dev` rebuilds the extension in watch mode. To load or refresh it in Chrome, use the unpacked-build instructions in [INSTALLATION.md](./INSTALLATION.md).

## Validation and production build

```sh
pnpm typecheck
pnpm test
pnpm build
```

The test suite uses Node's test runner and jsdom fixtures; it does not launch Chrome or access a live recruitment portal. `pnpm build` produces `dist/` and runs the extension manifest/output validator.

## Documentation

- [Installation](./INSTALLATION.md)
- [User guide](./USER_GUIDE.md)
- [Backup and restore](./BACKUP_GUIDE.md)
- [Security](./SECURITY.md)
- [Architecture](./ARCHITECTURE.md)
