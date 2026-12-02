// Texify wraps formula regions in math delimiters and can also return prose.
// Preserve mixed text and keep already-delimited math intact.
export function formatEquation(value) {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .replace(/^\x60{3}(?:latex|tex|math)?[ \t]*\n([\s\S]*?)\n\x60{3}$/i, '$1')
    .trim();
  if (!text) return '';
  if (/^\\\[[\s\S]*\\\]$/.test(text)) return '$$\n' + text.slice(2, -2).trim() + '\n$$';
  if (/^\\\([\s\S]*\\\)$/.test(text)) return '$' + text.slice(2, -2).trim() + '$';
  if (/^[$\s]+$/.test(text)) return '';

  if (text.includes('$') || /\b[A-Za-z]{3,}(?:\s+[A-Za-z]{3,}){2}\b/.test(text)) return text;
  if (/[=^_]|\\(?:frac|sqrt|sum|int|begin|prod|lim|left)\b/.test(text)) return '$$\n' + text + '\n$$';
  return text;
}
