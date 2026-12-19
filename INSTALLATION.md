# Installation

## Build the unpacked extension

1. Install Node.js and pnpm.
2. From the repository directory, install dependencies and build:

   ```sh
   pnpm install
   pnpm build
   ```

3. Confirm that the build completes and validates the manifest. The unpacked extension is in the repository's `dist/` directory.

## Load in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Select **Load unpacked**.
4. Choose this repository's `dist/` directory.
5. Pin **My Job Autofill** from the Extensions menu if desired.
6. Open the extension's Options page to create a profile.

After source changes, run `pnpm build`, then use **Reload** on the extension card in `chrome://extensions`.

The extension requests `activeTab`, `scripting`, and `storage`; it does not declare broad host permissions or automatically inject a content script on every site. Scanning is initiated by the user from the extension popup.

## Chromium-based browsers

Other Chromium browsers generally provide a similar extensions page and **Load unpacked** workflow. Exact menus and extension policies vary by browser.

## Limitations

Chrome does not allow extensions to inject into some restricted pages, including browser-internal pages and certain store pages. This project has not been tested through a real Chrome installation in this audit environment; automated validation checks the built manifest and files, not browser installation or live-site compatibility.
