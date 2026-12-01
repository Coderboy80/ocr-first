const fileInput = document.getElementById('file');
const status = document.getElementById('status');
const container = document.getElementById('review');
const copy = document.getElementById('copy');
const fallback = document.getElementById('copy-text');
let review;
let result = '';

const style = document.createElement('style');
style.textContent = OcrReview.styles;
document.head.append(style);

fileInput.addEventListener('change', () => {
  review?.close();
  container.replaceChildren();
  fallback.hidden = true;
  copy.disabled = true;
  status.textContent = '';
  const files = [...fileInput.files];
  if (!files.length) return;
  status.textContent = OcrImages.batchError(files);
  if (status.textContent) return;
  review = OcrReview.create(files, container, ({ text }, processing) => {
    result = text;
    fallback.hidden = true;
    copy.disabled = processing || !text;
  });
});

copy.addEventListener('click', async () => {
  fallback.value = result;
  status.textContent = await OcrReview.copy(result, fallback)
    ? 'Text copied.' : 'Select and copy the text manually.';
});

window.addEventListener('pagehide', () => review?.close());
