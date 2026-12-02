# OCR First

OCR First is a Chrome extension that turns screenshots into editable text for AI chats. It reads English and Spanish on your device.

## Install in Chrome

1. On this GitHub page, choose **Code → Download ZIP**, then unzip it.
2. In Chrome 116 or later, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder inside the unzipped project.
4. Refresh any chat tabs you already have open.

The extension is ready to use. Text OCR runs offline as soon as you load the folder.

## Use it

1. Paste or drop a PNG, JPEG or WebP into your chat draft. You can include up to five images.
2. Choose **Extract text**, then review and edit the result.
3. Choose **Replace draft** or **Add after draft**. **Undo** is available briefly after insertion.

To keep the original, choose **Use image** and paste or drop it again. To extract text outside a chat, open **Manual OCR** from the extension’s toolbar menu.

## Use Equation mode offline

1. While online, paste an image of printed math into a chat draft or choose a file in **Manual OCR**.
2. Turn on **Equation mode**, click **Extract text**, and wait for the result. The first run downloads about **320 MB** of public Texify 2 model files from Hugging Face. The image stays on your device.
3. After the first extraction finishes, repeat these steps in the same Chrome profile while offline. Chrome reuses the cached model and shows editable LaTeX for you to review.

If Chrome’s cached model files are cleared, go online for another download. If Equation mode fails on an image, choose **Use Text OCR** or keep the original.

## Chat sites

Built-in integrations cover ChatGPT, Claude, Gemini, Grok, Perplexity, Microsoft Copilot, DeepSeek, and Poe. Use the toolbar menu to toggle an integration or enable OCR on another HTTPS site. If a site’s editor changes, use **Copy text** or **Manual OCR**. The [verification record](IMPLEMENTATION_PLAN.md#v040-verification-record--2-december-2026) has the live test results.

The token counter estimates image versus text tokens for draft insertions. Actual usage depends on the model. See the [privacy policy](PRIVACY.md).

## Update or develop

To update, download and unzip the new code. Replace the files in the folder Chrome loaded, click **Reload** on the OCR First card at `chrome://extensions`, and refresh your chat tabs.

For local development, run `npm ci`, `npx playwright install chromium`, and `npm test`. To refresh the vendored runtime, run `npm run vendor:transformers`. To build a ZIP from the extension folder, run `python3 scripts/package-webstore.py`. The output goes into `dist/`. See the [Chrome Web Store guide](webstore/LISTING.md).
