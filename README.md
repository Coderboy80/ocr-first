# OCR First

A Chrome Manifest V3 extension that offers local OCR when an image is pasted or dropped into the ChatGPT, Claude, or Grok composer. The OCR engine, WebAssembly runtime, and English model are bundled under `extension/vendor`; recognition does not call an API.

## Install

1. Open `chrome://extensions` in Chrome.
2. Enable Developer mode.
3. Choose **Load unpacked** and select the `extension` directory.
4. Reload any open ChatGPT, Claude, or Grok tabs.

The extension asks before conversion. **Yes** opens an editable OCR preview. **Replace draft** inserts the reviewed result. **No** asks you to repeat the paste/drop once; Chrome cannot replay the original trusted event after interception. The next image operation is passed through to the site. Turn the feature off in the extension's toolbar popup. The popup also has per-site controls, an approximate cumulative savings estimate, and a manual OCR page.

## Development

The packaged extension is plain JavaScript and needs no build step. OCR assets are copied from pinned npm dependencies in `package-lock.json`. `npm install` is needed only to update vendor assets. Current site selectors are in `extension/content.js`.

## Known limitations

- Printed English text is the target. Handwriting, equations, tables, and diagrams require manual review and may be unsuitable for OCR.
- The extension supports one image per paste/drop. Mixed content and multiple files pass through to the site.
- Website editors change often. The selectors and text insertion path need live testing against authenticated ChatGPT, Claude, and Grok tabs.
- If insertion fails, the OCR preview remains available for copying.

## Token estimate

The estimate is an illustrative heuristic, not a billable token count. It treats image processing as roughly one token per 750 pixels, up to 1.8 million pixels, and extracted text as roughly one token per four characters. The displayed “avoided” amount is the positive difference. Actual ChatGPT, Claude, and Grok token usage varies by model, image detail, resizing, and subscription rules. The counter stores only totals and conversion count; it does not store image or text content.

## Release status

This is an unpacked beta. It has not been tested against authenticated live ChatGPT, Claude, and Grok editors in Chrome. Validate the paste and drop dialog, OCR, draft replacement, Undo, No path, and per-site toggle on each service before distributing publicly. Chrome Web Store release also needs icons, screenshots, a privacy policy, and review of bundled third-party license notices.

## After reloading the extension

Reload any ChatGPT, Claude, or Grok tab that was already open. Chrome leaves the old content script in that tab after an unpacked extension update; it cannot send messages to the new extension context. The extension now detects this condition and offers **Reload tab**. If an image was already intercepted, copy it again after reloading.
