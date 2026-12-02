# OCR First Chrome Web Store submission

## Store listing

**Name** — OCR First

**Category** — Productivity · Tools

**Language** — English

**Website** — https://github.com/Coderboy80/ocr-first

**Support** — https://github.com/Coderboy80/ocr-first/issues

**Detailed description**

Turn screenshots into editable text before sending them to an AI chat. When you paste or drop an image in a supported chat composer, OCR First opens and gives you a choice. Extract the text or use the original image.

Choose **Extract text** to recognize clear, printed English or Spanish on your device. Check the result, make edits, and choose **Replace draft** or **Add after draft**. You decide when to send the message. Choose **Use next image upload** from the toolbar before pasting or dropping to attach the original image directly.

OCR First includes integrations for ChatGPT, Claude, Gemini, Grok, Perplexity, Microsoft Copilot, DeepSeek, and Poe. The toolbar menu lets you switch OCR off for individual sites, opt in to additional HTTPS sites, or open **Manual OCR**. Review up to five images in a batch.

Text OCR is bundled and runs on your device. Equation mode downloads public Texify 2 model files from Hugging Face on first use, then runs them locally and reuses the cached files. There is no extension account or OCR API key. Sending text instead of an image can use fewer tokens. The extension estimates the token difference for draft insertions. Actual usage depends on the image and chat model. Review the output before using it, especially if the image contains code, tables, or diagrams.

**Images**

- [128×128 icon](../extension/icons/icon-128.png)
- [Paste prompt](01-paste.png), [OCR review](02-review.png), and [Editable draft](03-draft.png), each 1280×800
- [Small promotional tile](small-promo.png), 440×280

## Privacy practices

**Single purpose** — Convert text in pasted, dropped, or user-selected images into editable text with on-device OCR, so users can review it before adding it to a chat draft.

**Offscreen permission** — The extension starts a document that runs its bundled OCR engine in a worker. The document receives the selected image and returns the recognized text within the extension.

**Storage permission** — Store extension preferences, per-site switches, enabled origins, and draft insertion estimates locally. Images, recognized text, and drafts are held in memory for processing, editing, and Undo.

**Site access** — A content script runs on the chat domains listed in the manifest and on additional HTTPS sites the user explicitly enables. It detects image paste or drop in a supported composer, displays the review dialog, and writes text to the draft when requested.

**Active tab and scripting permissions** — The toolbar checks the active tab so users can enable OCR for that origin. The extension registers and injects its OCR content scripts there after the user grants access.

**Remote code** — No. The package contains its JavaScript, WebAssembly, OCR worker, and English and Spanish language data. Equation mode connects to Hugging Face and its CDN for static model files. Images and inference results stay on the device.

**Data handling** — The extension handles image contents and accesses the current draft on device to provide OCR and draft insertion. The developer receives no images, OCR text, drafts, settings, counters, or analytics. The chat service may see drafts after insertion and images the user attaches via the site's usual controls.

**Privacy policy** — Publish [PRIVACY.md](../PRIVACY.md) to a public location controlled by the publisher. For this public repository, the intended URL is `https://github.com/Coderboy80/ocr-first/blob/main/PRIVACY.md`. Verify it opens in a signed-out browser before entering it in the dashboard. Review the dashboard's disclosure and certification fields against the data handling above before submitting.

## Reviewer instructions

1. For an account-free test, open the OCR First toolbar popup and select **Open manual OCR**. Choose a PNG with the printed English text `Launch checklist`, click **Extract text**, and verify that the result appears in the editable text area.
2. For the chat integration, open ChatGPT and focus its composer. Paste a single PNG screenshot with printed English text. Verify that **OCR first?** appears before the site's attachment UI.
3. Choose **Extract text**, edit the result, and choose **Replace draft**. Verify that the edited text appears in the composer. Press **Undo** to restore the previous draft.
4. Paste the screenshot again, choose **Use image**, then paste it a second time. Verify that the site's attachment UI handles this second paste. Do not send the message.

## Upload and review

Run `python3 scripts/package-webstore.py` and upload its ZIP as a new item in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). Complete Store Listing, Privacy, Distribution, and Test Instructions. Choose a free public listing and submit for Google's review. [Google’s publishing instructions](https://developer.chrome.com/docs/webstore/publish)
