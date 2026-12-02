# OCR First privacy policy

OCR First turns images containing text into editable drafts. This policy covers the OCR First Chrome extension.

## On-device processing

The bundled Text OCR engine reads images locally. Equation mode downloads public model files from Hugging Face on first use and caches them in Chrome. Hugging Face receives standard download request information such as your IP address. The downloaded model runs locally. It processes both the image and the extracted text on your device. The extension has no OCR server, analytics, or user accounts. It does not send the image or the recognized text to its developer or an OCR service.

The extension holds the image and extracted text in memory while it processes the image and lets you review the result. It does not save either to extension storage. On a supported AI chat site, it reads your current draft to insert text when requested and briefly keeps the previous draft in memory to support Undo. OCR First also supports optional site access for HTTPS sites you explicitly enable.

## Sharing with a chat service

When you insert extracted text into a chat draft, the chat service may access it. If you choose **Use image** and paste or drop the image again, the chat service handles the image. The chat service's own privacy policy applies to the content you provide to it. OCR First never sends your chat message on your behalf.

## Settings and local counters

OCR First stores your extension preferences, enabled site origins, and a running difference between estimated image and text tokens for draft insertions in Chrome’s local extension storage. Recent insertion IDs, timestamps, and numerical estimates let the extension handle retries and Undo. Draft contents and images stay in memory during review. These values remain on your device and can be removed by uninstalling the extension. OCR First does not sell or transfer this data.

OCR First's use of user data adheres to the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Contact

For privacy questions, use the contact details in the Chrome Web Store listing or open an issue on GitHub. Use a sample image if a report needs one. [OCR First issues](https://github.com/Coderboy80/ocr-first/issues)
