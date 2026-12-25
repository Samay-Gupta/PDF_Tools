'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const createModule = require('../vendor/qpdf/qpdf.js');
const { runJob, newPasswordProblem } = require('../qpdf-args.js');
const { makePdf } = require('./fixtures.js');

const wasm = path.join(__dirname, '../vendor/qpdf/qpdf.wasm');
// Each job takes ownership of its input, so always pass a copy.
async function job(action, bytes, password) {
  try {
    return await runJob(createModule, wasm, { action, bytes: bytes.slice(), password });
  } finally {
    process.exitCode = undefined; // the engine sets this in Node when qpdf reports a problem
  }
}
const fails = (promise, code) => assert.rejects(promise, (error) => error.code === code);

async function qpdf(bytes, args) {
  const module = await createModule({ locateFile: () => wasm });
  module.FS.writeFile('/in.pdf', bytes);
  return { code: module.callMain(args), module };
}

// Page contents, uncompressed, so text can be compared.
async function plainText(bytes) {
  const { code, module } = await qpdf(bytes, ['--qdf', '--stream-data=uncompress', '/in.pdf', '/out.pdf']);
  assert.equal(code, 0);
  return [...Buffer.from(module.FS.readFile('/out.pdf')).toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
}

const pages = ['Page one', 'Page two', 'Page three'];
const passwords = ['simple', 'with some spaces', '-starts-with-dash', '--', '@file', 'é ü ñ', '日本語', '한국어', '"quotes" \'and\' \\slash', 'ﬁ ligature'];

for (const password of passwords) {
  test(`protect then unlock: ${password}`, async () => {
    const locked = (await job('protect', makePdf(pages), password)).bytes;
    assert.equal((await job('inspect', locked)).state, 'locked');
    await fails(job('unlock', locked, `${password}x`), 'wrong-password');
    await fails(job('unlock', locked, ''), 'wrong-password');

    const unlocked = (await job('unlock', locked, password)).bytes;
    assert.equal((await job('inspect', unlocked)).state, 'open');
    assert.deepEqual(await plainText(unlocked), pages);
  });
}

test('accents open in readers that compose them and in PDFKit, which decomposes them', async () => {
  const locked = (await job('protect', makePdf(), 'caf\u00e9')).bytes;
  for (const form of ['caf\u00e9', 'cafe\u0301']) {
    const { code } = await qpdf(locked, ['--suppress-password-recovery', `--password=${form}`, '--decrypt', '/in.pdf', '/out.pdf']);
    assert.equal(code, 0);
    assert.ok((await job('unlock', locked, form)).bytes.length);
  }
});

test('older encryption types unlock', async () => {
  for (const args of [['--bits=40'], ['--bits=128', '--use-aes=n'], ['--bits=128', '--use-aes=y']]) {
    const { code, module } = await qpdf(makePdf(pages), ['--allow-weak-crypto', '/in.pdf', '--encrypt', '--user-password=u', '--owner-password=o', ...args, '--', '/out.pdf']);
    assert.ok(code === 0 || code === 3);
    const locked = module.FS.readFile('/out.pdf');
    for (const password of ['u', 'o']) {
      assert.deepEqual(await plainText((await job('unlock', locked, password)).bytes), pages);
    }
  }
});

test('editing restrictions are detected and removed without a password', async () => {
  const { module } = await qpdf(makePdf(pages), ['/in.pdf', '--encrypt', '--user-password=', '--owner-password=o', '--bits=256', '--modify=none', '--', '/out.pdf']);
  const restricted = module.FS.readFile('/out.pdf');
  assert.equal((await job('inspect', restricted)).state, 'restricted');
  const free = (await job('unlock', restricted)).bytes;
  assert.equal((await job('inspect', free)).state, 'open');
  assert.deepEqual(await plainText(free), pages);
});

test('jobs that do not apply are refused', async () => {
  const locked = (await job('protect', makePdf(), 'a')).bytes;
  await fails(job('unlock', makePdf(), 'a'), 'not-protected');
  await fails(job('protect', locked, 'b'), 'already-protected');
  await fails(job('protect', makePdf(), ''), 'empty-password');
  await fails(job('protect', makePdf(), 'a🔑'), 'emoji-password');
  await fails(job('protect', makePdf(), 'a'.repeat(128)), 'password-too-long');
  assert.equal(newPasswordProblem('a'.repeat(127)), null);
  assert.equal(newPasswordProblem('é'.repeat(50)), 'password-too-long'); // 150 bytes decomposed
});

test('files that are not usable PDFs are reported as damaged', async () => {
  for (const bytes of [new Uint8Array(0), new Uint8Array(Buffer.from('not a pdf')), makePdf().slice(0, 40)]) {
    await fails(job('inspect', bytes), 'damaged');
  }
});

test('a PDF with a broken index is repaired, not rejected', async () => {
  const text = Buffer.from(makePdf(pages)).toString('latin1').replace(/startxref\n\d+/, 'startxref\n7');
  const bytes = new Uint8Array(Buffer.from(text, 'latin1'));
  assert.equal((await job('inspect', bytes)).state, 'open');
  const { bytes: locked, repaired } = await job('protect', bytes, 'a');
  assert.equal(repaired, true);
  assert.equal((await job('protect', makePdf(pages), 'a')).repaired, false);
  assert.deepEqual(await plainText((await job('unlock', locked, 'a')).bytes), pages);
});

test('passwords are not written to the console', async () => {
  const seen = [];
  const real = { log: console.log, error: console.error };
  console.log = console.error = (...parts) => seen.push(parts.join(' '));
  try {
    const locked = (await job('protect', makePdf(), 'topsecret')).bytes;
    await job('unlock', locked, 'topsecret');
    await job('unlock', locked, 'topsecret-wrong').catch(() => {});
  } finally {
    Object.assign(console, real);
  }
  assert.deepEqual(seen, []);
});
