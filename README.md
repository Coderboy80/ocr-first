# OCR First

**Turn images containing text into editable AI prompts.** OCR First is a free, open-source Chrome extension that asks before an image is pasted or dropped into a supported AI chat. Choose **Extract text** and it reads the image on your device, so you can send the text instead of the image when that makes sense.

It works for screenshots of articles, slides, documents, code, receipts, forms, error messages, textbook pages, and more. The idea is simple: sending the words from an image can use fewer image tokens. Savings vary by model and image. OCR may leave out visual details, so always review the text before sending.

## Supported chat sites

- ChatGPT — `chatgpt.com`, `chat.openai.com`
- Claude — `claude.ai`
- Gemini — `gemini.google.com`
- Grok — `grok.com`
- Perplexity — `perplexity.ai`
- Microsoft Copilot — `copilot.microsoft.com`
- DeepSeek — `chat.deepseek.com`
- Poe — `poe.com`

The extension runs only on these sites. Each site can be switched off in the extension popup. Site layouts change, so a selector may need an update. The new integrations have not yet been verified in authenticated browser sessions; please report issues with the site name and what happened.

## Install in Chrome

1. Download this repository with **Code → Download ZIP** on GitHub, then unzip it. If you use Git, you can clone the repository instead.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** in the top right.
4. Click **Load unpacked**.
5. Select the **`extension` folder inside this repository**. Do not select the outer project folder.
6. Reload any AI chat tabs that were already open.

No API key, account, server, or `npm install` is needed to use the unpacked extension. The OCR engine and English language data are included. Updates are manual: download the new files, replace the old project files, click **Reload** on the extension card, and reload your chat tabs.

## Use it

1. Open a supported AI chat and place the cursor in its message box.
2. Paste an image with **Ctrl+V** or **Cmd+V**, or drag an image into the message box.
3. At **OCR first?**, choose **Extract text**.
4. Review and edit the extracted text, then choose **Replace draft** or **Add after draft**.
5. Send the prompt yourself when it is correct. The extension never presses Send.

Choose **Use image** if the picture itself matters. You will need to paste or drop it a second time: browsers do not allow an extension to resume the original paste event after the dialog appears. **Cancel** leaves the draft alone. An **Undo** button appears briefly after text insertion.

If a chat site's editor stops working, open the extension's toolbar popup and choose **Open manual OCR**. Select an image, copy the result, and paste it into any chat yourself.

## Privacy and cost

OCR happens locally using bundled Tesseract.js, WebAssembly, and English recognition data. The extension does not send images or extracted text to an OCR server, and there is no OCR API fee. Once you place extracted text in an AI chat's message box, that chat site can access the text.

The popup shows an **illustrative** token-savings estimate. It compares roughly one image token per 750 pixels (capped at 1.8 million pixels) with roughly one text token per four characters. Actual usage varies by provider, model, image detail, resizing, and plan. Some images will not save tokens. Only the estimated total and conversion count are stored locally; images and extracted text are not stored.

## What OCR handles well

Clear, printed English text works best. Check all output, especially numbers, code, tables, equations, handwriting, charts, and diagrams. OCR cannot preserve every visual relationship. Keep the image when those details are needed.

The extension currently handles one PNG, JPEG, or WebP image per paste or drop, up to 10 MB and 20 megapixels. Multiple files pass through to the chat site unchanged.

## Troubleshooting

- **Nothing happens:** Check that the extension is enabled, the site is enabled in the popup, and the cursor is in the chat composer. Reload the chat tab after installing or updating the extension.
- **“Extension context invalidated”:** Reload the chat tab. A tab opened before an extension update still has the old script. The current version offers a **Reload tab** action when it detects this.
- **Text does not appear in the chat box:** Copy it from the OCR preview or use **Open manual OCR**. Please report the site and browser version so its editor integration can be updated.
- **OCR is wrong or empty:** Try a sharper image with larger text. Use the original image if layout or visual content matters.
- **No API key prompt:** This is expected. Recognition runs on your device.

## Development and release status

This is an unpacked beta, not a Chrome Web Store release. The shipped extension lives in `extension/` and needs no build step. Its OCR files are bundled in `extension/vendor/`; `package-lock.json` pins the source dependencies. Run `npm install` only when updating those assets. Site selectors and image interception live in `extension/content.js`.

The JavaScript and manifest can be checked locally, but every supported site's paste, drop, text insertion, and **Use image** flow should be tested in an authenticated Chrome session before calling the extension fully compatible. A Chrome Web Store release also needs icons, screenshots, a privacy policy, and store review. Third-party license notices are included in `extension/vendor/`.
