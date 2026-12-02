import { copyFile, mkdir, readdir } from 'node:fs/promises';

const packageDir = new URL('../node_modules/@huggingface/transformers/', import.meta.url);
const dist = new URL('dist/', packageDir);
const output = new URL('../extension/vendor/transformers/', import.meta.url);
await mkdir(output, { recursive: true });
const runtime = (await readdir(dist)).filter(name => /^ort-wasm-.*\.(wasm|mjs)$/.test(name));
if (!runtime.some(name => name.endsWith('.wasm')) || !runtime.some(name => name.endsWith('.mjs'))) {
  throw new Error('The installed Transformers.js distribution is missing its ONNX runtime.');
}
for (const file of ['transformers.min.js', ...runtime]) {
  await copyFile(new URL(file, dist), new URL(file, output));
}
await copyFile(new URL('LICENSE', packageDir), new URL('TRANSFORMERS-LICENSE.txt', output));
const jinja = new URL('../node_modules/@huggingface/jinja/LICENSE', import.meta.url);
await copyFile(jinja, new URL('JINJA-LICENSE.txt', output));
