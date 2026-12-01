# OCR First

**Turn images containing text into editable AI prompts.** OCR First is a free, open-source Chrome extension that asks before an image is pasted or dropped into a supported AI chat. Choose **Extract text** and it reads the image on your device, so you can send the text instead of the image when that makes sense.

It works for screenshots of articles, slides, documents, code, receipts, forms, error messages, textbook pages, and more. The idea is simple: sending the words from an image can use fewer image tokens. Savings vary by model and image. OCR may leave out visual details, so always review the text before sending.

## Supported chat sites

- ChatGPT — `chatgpt.com`, `chat.openai.com`
- Claude — `claude.ai`
- Gemini — `gemini.google.com`
- Grok — `grok.com`
- Perplexity — `perplexity.ai`
- Microsoft Copilot — `copilot.com`, `copilot.microsoft.com`
- DeepSeek — `chat.deepseek.com`
- Poe — `poe.com`

These eight integrations are enabled by default. Each can be switched off in the extension popup. Other HTTPS sites require an explicit grant. All eight editor fixtures passed. See the verification record in IMPLEMENTATION_PLAN.md for live-site results and session coverage.

## Install in Chrome

1. Download this repository with **Code → Download ZIP** on GitHub, then unzip it. If you use Git, you can clone the repository instead.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** in the top right.
4. Click **Load unpacked**.
5. Select the **`extension` folder inside this repository**. Do not select the outer project folder.
6. Reload any AI chat tabs that were already open.

No API key, account, server, or `npm install` is needed to use the unpacked extension. The OCR engine and English and Spanish language data are included. Updates are manual: download the new files, replace the old project files, click **Reload** on the extension card, and reload your chat tabs.

## Use it

1. Open a supported AI chat and place the cursor in its message box.
2. Paste an image with **Ctrl+V** or **Cmd+V**, or drag an image into the message box.
3. At **OCR first?**, choose **Extract text**.
4. Review and edit the extracted text, then choose **Replace draft** or **Add after draft**.
5. Send the prompt yourself when it is correct. The extension never presses Send.

Choose **Use image** if the picture itself matters. You will need to paste or drop it a second time: browsers do not allow an extension to resume the original paste event after the dialog appears. To paste or drop an image in one action, focus the composer, open the toolbar popup, and choose **Use next image upload**. It applies once in that composer and expires after 15 seconds. **Cancel** leaves the draft alone. **Undo** appears briefly after insertion.

For other HTTPS sites, choose **Enable OCR on this site** from the toolbar popup and grant access to that site. OCR First looks for a visible, labeled chat editor on the active site. You can turn site access off from the same menu.

If the editor changes during review, choose **Copy text** in the review dialog. You can also open **Manual OCR** from the toolbar popup, choose images, and copy the reviewed text for use in any app.

## Privacy and cost

OCR happens locally using bundled Tesseract.js, WebAssembly, and English and Spanish recognition data. The extension does not send images or extracted text to an OCR server, and there is no OCR API fee. Once you place extracted text in an AI chat's message box, that chat site can access the text.

The review shows estimated image tokens, estimated text tokens, and the difference. It uses roughly one image token per 750 pixels (up to 1.8 million pixels per image) and one text token per four characters. The popup totals the difference for draft insertions, including drafts you never send. Successful Undo reverses the insertion’s contribution. The previous version’s total appears separately as a legacy estimate. Actual token use varies by provider, model, and image detail.

See the [OCR First privacy policy](PRIVACY.md).

## What OCR handles well

Clear, printed English and Spanish work best. Choose the OCR language in the review dialog or Manual OCR. Check all output, especially numbers, code, tables, equations, handwriting, charts, and diagrams. OCR cannot preserve every visual relationship. Keep the image when those details are needed.

For a printed formula, crop the image tightly and turn on **Equation mode** before extracting in chat or Manual OCR. The editable result is LaTeX source. Numeric powers and subscripts use `x^{2}` and `x_{1}`. Stacked fractions use `\frac{1}{2}` and square- or round-bracketed matrices use `bmatrix` or `pmatrix`.

For matrices, include both brackets and leave visible gaps between rows and columns. The mode handles grids with up to eight rows or columns and 36 populated cells. Compare cell values, operators, and letter case with the original image. Keep the image for handwriting, missing cells, or complex layouts such as fractions inside matrix cells.

Review up to five PNG, JPEG or WebP images in a batch, with a combined limit of 25 MiB. OCR runs in order. You can retry a failed image, skip it, or edit any result before inserting the batch. Mixed or unsupported selections use the chat site’s normal upload behavior.

Each image has a 10 MiB and 20-megapixel OCR limit. For images up to 20 MiB and 32 megapixels with sides of at most 16,384 pixels, you can opt in to resize locally. For small images you can retry OCR with upscale and contrast enhancement. Review both the source and text, particularly if the extension flags low confidence.

## Troubleshooting

- **Nothing happens:** Check that the extension is enabled, the site is enabled in the popup, and the cursor is in the chat composer. Reload the chat tab after installing or updating the extension.
- **“Extension context invalidated”:** Reload the chat tab. A tab opened before an extension update still has the old script. The current version offers a **Reload tab** action when it detects this.
- **Text does not appear in the chat box:** Copy it from the OCR preview or use **Open manual OCR**. Please report the site and browser version so its editor integration can be updated.
- **OCR is wrong or empty:** Try a sharper image with larger text. Use the original image if layout or visual content matters.
- **No API key prompt:** This is expected. Recognition runs on your device.

## Testing

Run `npm ci`, `npx playwright install chromium`, and `npm test`. The browser suite uses a temporary profile and intercepts the eight site origins with fixture pages. Its OCR checks run the bundled engine offline. To test an installed Chromium browser, set `OCR_CHROMIUM` to its executable. Use `OCR_LIVE=1 node --test --test-name-pattern='live chat smoke check' tests/browser.test.mjs` for live checks in a fresh profile.

## Development and release status

The shipped extension lives in `extension/` and needs no build step for unpacked installation. Its OCR files are bundled in `extension/vendor/`, and `package-lock.json` pins the source dependencies. Use npm for the browser test harness or to update the bundled OCR assets. Site selectors and image interception live in `extension/content.js`.

To prepare a Chrome Web Store upload, run `python3 scripts/package-webstore.py` from the repository root. It writes the versioned ZIP into `dist/`. See [the submission guide](webstore/LISTING.md) for the listing assets, privacy fields, and reviewer steps. The store listing becomes available after Google approves and publishes it.
