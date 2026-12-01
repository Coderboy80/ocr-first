import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../extension/offscreen.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('worker queues across clients and cleans up after queued and active cancellations', async () => {
  let listener;
  let initialize;
  let pending;
  const startOrder = [];
  const languages = [];
  const finish = text => pending.resolve({ data: { text, confidence: 98 } });
  let terminations = 0;
  runInNewContext(source, {
    setTimeout, clearTimeout,
    chrome: { runtime: { getURL: path => path, onMessage: { addListener: fn => { listener = fn; } } } },
    Tesseract: {
      createWorker: language => {
        languages.push(language);
        const worker = {
          recognize: data => new Promise((resolve, reject) => {
            startOrder.push(data);
            pending = { resolve, reject };
          }),
          terminate: async () => { terminations++; },
        };
        if (languages.length > 1) return Promise.resolve(worker);
        return new Promise(resolve => { initialize = () => resolve(worker); });
      },
    },
  });
  const send = (type, id, language = 'eng') => new Promise(resolve =>
    listener({ target: 'offscreen', type, id, language, dataUrl: id }, {}, resolve));
  const start = (id, language) => send('OCR_REQUEST', id, language);
  const cancel = id => send('OCR_CANCEL', id);

  const initializing = start('first');
  const second = start('second');
  const queued = start('queued-cancel');
  const fourth = start('fourth', 'spa');
  const fifth = start('fifth', 'spa');
  assert.match((await start('over-cap')).error, /queue is full/);
  await cancel('queued-cancel');
  assert.equal((await queued).error, 'Cancelled');
  await cancel('first');
  assert.equal((await initializing).error, 'Cancelled');
  assert.deepEqual(startOrder, []);
  initialize();
  await tick();
  assert.deepEqual(startOrder, ['second']);
  await cancel('second');
  assert.equal((await second).error, 'Cancelled');
  await tick();
  assert.deepEqual(startOrder, ['second', 'fourth']);
  pending.reject(new Error('bad image'));
  assert.equal((await fourth).error, 'bad image');
  await tick();
  assert.deepEqual(startOrder, ['second', 'fourth', 'fifth']);
  finish('texto');
  assert.equal((await fifth).text, 'texto');
  assert.deepEqual(languages, ['eng', 'eng', 'spa', 'spa']);
  assert.equal(terminations, 3);
});
