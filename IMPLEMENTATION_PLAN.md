# OCR First implementation plan for 6.2 Sol

Start from v0.3.0. Work through the steps in order, keeping the unpacked extension usable after each step. Preserve offline recognition, explicit user consent, editable drafts, and user-controlled sending. Keep images and recognized text in memory. Use synthetic fixtures throughout.

## 1. Establish a repeatable browser check

Add an npm test command and a Chromium extension test harness that loads the real manifest in a fresh profile. Route supported chat URLs to local fixture pages with textarea and contenteditable composers. Exercise paste, drop, Extract text, Add after draft, Replace draft, Undo and Use image. Include a check that runs the bundled OCR worker on a known English PNG with external network access blocked. Mock the worker only for deterministic error and timing cases.

**Pass when** a fresh checkout can run the suite with documented prerequisites, the known phrase reaches the draft, and cancel leaves the existing draft intact. Record baseline recognition errors, cold recognition time and ZIP size for comparison in step 4.

## 2. Queue OCR work and share image validation

In extension/offscreen.js replace the single active-request rejection with a bounded first-in, first-out queue and one active worker. Retain request IDs end to end through background.js. Bound both pending image bytes and job count, release image references on completion, and show a recoverable message when capacity is reached. Cancel queued jobs by ID. When cancelling active recognition, settle its reply and finish worker cleanup before starting the next job. Handle cancellation during initialization, recognition errors and a closed requesting tab. On extension restart, offer a fresh attempt.

Share validation between content.js and manual.js. Enforce PNG, JPEG and WebP types and the existing per-image 10 MiB and 20-megapixel caps in both flows. For larger supported images, offer a local resize with explicit consent when safe decoding is possible. Bound peak memory and reject inputs that cannot be safely resized. Report the affected file and let the user choose another image.

**Pass when** two tabs and Manual OCR can submit concurrently and receive their own results in order. Exercise cancel before start, cancel during recognition, corrupt images, oversized files and a failed first job followed by a successful one.

## 3. Support multi-image review and simplify original-image handling

Extend Manual OCR’s file picker and the paste/drop handler to accept batches. Establish a documented batch cap based on the memory measurements from step 2. Inspect the entire selection before suppressing the browser event. Let mixed or unsupported selections pass through intact. For a supported batch, process one file at a time, show per-file progress and editable results in input order, and allow failed files to be retried or skipped. Insert the reviewed batch in one operation with one Undo. Preserve the existing draft-change check.

Keep the second-paste fallback for an already intercepted browser event. Offer a user-initiated “Use next image upload” action before paste/drop so the next supported upload can use the native event on its first attempt. Scope it to the active tab and composer, expire it, and consume it once. Label the expiry and provide a cancel action.

**Pass when** a three-image batch with one unreadable file inserts the two reviewed results in order, Undo restores the previous draft, and a preselected native upload attaches exactly once. Confirm the upload path manually with a real clipboard and drag operation.

## 4. Improve recognition and expose uncertainty

Start with one additional bundled language as a pilot. Choose the language from user demand if available, otherwise use Spanish for a reproducible first fixture. Pin the trained-data source, verify its checksum and redistribution terms, and record package size. Add a language selector shared by the review dialog and Manual OCR. Capture the selection on each job and switch worker language between jobs. Keep English as the default for existing installs.

Create ground-truth fixtures for printed prose in both languages, small text, indented code, a two-column table, handwriting and an equation. Compare character error rate, indentation and cell ordering separately. Trial local upscaling or contrast adjustments against the same images. Ship preprocessing only where the fixtures demonstrate a gain. Use the worker’s confidence to flag uncertain output, calibrating the threshold on fixtures. Keep the original preview available at readable size alongside editable text. Offer to keep the image when layout carries meaning.

**Pass when** the offline suite recognizes both language fixtures, English accuracy meets its baseline, and a reviewer can inspect an ambiguous character against the source at full size. Record remaining errors and the size and timing changes. Treat handwriting, equations and table reconstruction as separate capabilities requiring their own benchmarks before advertising support.

## 5. Harden chat integrations and define browser coverage

Group composer detection and draft writing by site in content.js. Require a visible, editable target associated with the actual event. If the composer is ambiguous, leave the native event alone. If a site re-renders during review, retain the editable result and provide a Copy action. Add a Manual OCR regression check for use with unlisted sites. For broader automatic coverage, pilot an explicitly enabled additional origin using optional site access and a conservative generic editor matcher. Keep existing per-site switches working after upgrades.

Run fixture tests for all eight listed sites, including hidden editors, multiple text boxes, client-side navigation and a re-render during OCR. Then record browser version, date and results of signed-in smoke checks for each available site. Mark unavailable sessions as unverified. For browser expansion, test another Chromium browser first. A Firefox port needs a separate manifest/background-worker design and its own offline OCR and insertion checks. Keep the published support list tied to passing browser checks.

**Pass when** fixtures never insert into a decoy editor, failed insertion preserves the reviewed text, and adding or revoking optional site access affects only the selected origin.

## 6. Make token estimates interpretable and reversible

In content.js and popup.js describe the counter as an estimate for text inserted into drafts. Show estimated image tokens, estimated text tokens and the signed difference so a dense screenshot can show a potential increase. Use the final edited text and per-image dimensions. Identify the generic assumptions. Add a named model profile only with a documented image-token formula and verified examples. Chat-site identity alone cannot identify the active model.

Move counter updates to a single serialized writer in background.js. Give each insertion an ID, deduplicate retries, reverse its contribution after a successful Undo, and keep only bounded bookkeeping without content. Preserve existing totals in a separately labeled legacy estimate because past sends and undos cannot be reconstructed. Keep preview, cancellation and failed insertion out of the count.

**Pass when** editing the preview changes the estimate, a negative difference is visible, duplicate messages count once, concurrent tabs retain both updates, and Undo reverses only the corresponding insertion. Closing an unsent draft must still agree with the popup’s draft-based wording.

## 7. Verify the distributable

Run the full suite, build the ZIP with scripts/package-webstore.py, extract it to a fresh directory and repeat the offline recognition and draft-insertion smoke tests against that copy. Update README.md, PRIVACY.md and webstore/LISTING.md to match tested languages, limits, permissions, statistics and browser coverage. Refresh screenshots if the visible workflow changed. Report the commands, results, fixture accuracy, package-size change and any remaining live-site verification gaps.

## v0.4.0 verification record · 2 December 2026

1. The v0.3.0 baseline recognized “Launch checklist” exactly in 312 ms. The same cold-start check on the extracted v0.4.0 ZIP took 316 ms in Chrome for Testing 159.0.8154.6. These are single-run measurements.
2. Two chat tabs and Manual OCR returned the correct results for overlapping PNG, JPEG and WebP jobs. The deterministic queue test covered capacity, initialization cancellation, cancellation of active and waiting jobs, recognition failure and recovery. The browser test exercised a 20.24-megapixel image with resize consent.
3. A three-image batch with a corrupt middle file preserved the order of the two usable results. Editing, insertion and Undo passed. Browser-generated clipboard paste and file drag events exercised the one-time native upload. The five-file and 25 MiB limits are implementation budgets. Peak process memory has not been profiled.
4. Both printed English and Spanish fixtures matched exactly offline. On the small-text fixture, enhancement reduced character error from 4% to zero. Code lost indentation, the table retained cell order but lost spacing, and the equation had 75% character error. The cursive fixture uses a synthetic font. Real handwriting accuracy is unmeasured.
5. All eight site fixtures passed on Chrome for Testing and Brave 158.1.100.59. Optional-origin tests exercised registration and disabling one of two sites using pregranted fixture hosts. The native optional-permission prompt and signed-in sessions were outside that automated coverage.
6. The signed estimate, edited text, concurrent updates, duplicate delivery, Undo and legacy-total display passed. The estimate applies to draft insertions, including unsent drafts.
7. Built with `python3 scripts/package-webstore.py`, checked with `python3 -m zipfile -t`, and compared every extracted file to the extension directory. With `OCR_EXTENSION_DIR` pointing at that extraction, `OCR_LIVE=1 npm test` passed 20 checks and skipped the screenshot generator, which was run separately. Live site outcomes are reported individually below. The ZIP grew from 22,201,966 to 23,340,333 bytes.

In fresh signed-out profiles, Gemini and Perplexity passed live paste, OCR, draft insertion and Undo on the extracted release. Grok passed that sequence in earlier development runs but missed paste on the final packaged checks. ChatGPT and Claude showed challenge pages. Copilot showed sign-in, Poe redirected to login, and DeepSeek returned a request error. No chat messages were sent.
