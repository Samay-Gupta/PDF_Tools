// Runs qpdf jobs. Loaded by worker.js in the browser and by the Node tests.
(function (root) {
  'use strict';

  const IN = '/in.pdf';
  const OUT = '/out.pdf';
  const MAX_PASSWORD_BYTES = 127; // PDF AES-256 ignores anything beyond this

  const buildArgs = {
    inspect: (path = IN) => ['--requires-password', path],
    unlock: (password) => [`--password=${password}`, '--decrypt', IN, OUT],
    protect: ({ standard, apple }) => [
      IN, '--encrypt', `--user-password=${standard}`, `--owner-password=${apple}`,
      '--bits=256', '--', OUT,
    ],
  };

  class PdfError extends Error {
    constructor(code) {
      super(code);
      this.code = code;
    }
  }

  function classifyFailure(log) {
    if (/invalid password/i.test(log)) return 'wrong-password';
    if (/unsupported (encryption|security)|encryption (dictionary|filter|handler)|Unsupported \/R/i.test(log)) return 'unsupported';
    if (/bad_alloc|out of memory|memory access|Cannot enlarge|allocation failed|RangeError/i.test(log)) return 'too-large';
    return 'damaged';
  }

  // The same typed password reaches the PDF as different bytes depending on the
  // reader: the standard composes accents (é), Apple's PDFKit decomposes them (e + ´).
  // Either of a PDF's two passwords opens it, so each slot holds one form.
  function newPasswordForms(password) {
    return { standard: password.normalize('NFKC'), apple: password.normalize('NFD') };
  }

  function unlockCandidates(password) {
    return [...new Set([password, ...['NFKC', 'NFC', 'NFD'].map((form) => password.normalize(form))])];
  }

  // Returns an error code, or null if the password is fine for protecting a PDF.
  function newPasswordProblem(password) {
    if (!password) return 'empty-password';
    if (/[\u{10000}-\u{10FFFF}]/u.test(password)) return 'emoji-password'; // PDFKit can't open these
    const bytes = (form) => new TextEncoder().encode(form).length;
    const tooLong = Object.values(newPasswordForms(password)).some((form) => bytes(form) > MAX_PASSWORD_BYTES);
    return tooLong ? 'password-too-long' : null;
  }

  async function open(createModule, wasmUrl, bytes) {
    let log = '';
    const capture = (line) => { log += line + '\n'; };
    const module = await createModule({ locateFile: () => wasmUrl, print: capture, printErr: capture });
    module.FS.writeFile(IN, bytes, { canOwn: true });

    return {
      read: (path) => module.FS.readFile(path),
      run(args) {
        log = '';
        let code;
        try {
          code = module.callMain([...args]); // callMain modifies its argument
        } catch (error) {
          code = -1;
          log += String(error);
        }
        return { code, log };
      },
    };
  }

  // 'locked'     needs a password to open
  // 'restricted' opens freely but limits editing, printing or copying
  // 'open'       not encrypted
  function inspect(session, path) {
    const { code, log } = session.run(buildArgs.inspect(path));
    if (code === 0 || /invalid password/i.test(log)) return 'locked';
    if (code === 3) return 'restricted';
    // Exit code 2 means both "not encrypted" and "failed"; only failures say why.
    const failed = log.split('\n').some((line) => line.trim() && !line.startsWith('WARNING'));
    if (code !== 2 || failed) throw new PdfError(classifyFailure(log));
    return 'open';
  }

  function finish(session, { code, log }) {
    if (code !== 0 && code !== 3) throw new PdfError(classifyFailure(log));
    // 3 = success with warnings: qpdf worked around damage. One warning is harmless.
    const repaired = code === 3 && log.split('\n').some((line) => line.startsWith('WARNING') && !line.includes('a common error handled correctly'));
    return { bytes: session.read(OUT), repaired };
  }

  async function runJob(createModule, wasmUrl, { action, bytes, password = '' }) {
    try {
      const session = await open(createModule, wasmUrl, bytes);
      const state = inspect(session, IN);
      if (action === 'inspect') return { state };

      if (action === 'unlock') {
        if (state === 'open') throw new PdfError('not-protected');
        if (state === 'restricted') return finish(session, session.run(buildArgs.unlock('')));
        let result;
        for (const candidate of unlockCandidates(password)) {
          result = session.run(buildArgs.unlock(candidate));
          if (!/invalid password/i.test(result.log)) break;
        }
        return finish(session, result);
      }

      if (action === 'protect') {
        if (state !== 'open') throw new PdfError('already-protected');
        const problem = newPasswordProblem(password);
        if (problem) throw new PdfError(problem);
        const output = finish(session, session.run(buildArgs.protect(newPasswordForms(password))));
        // Never hand back a "protected" file that opens without a password.
        if (inspect(session, OUT) !== 'locked') throw new PdfError('failed');
        return output;
      }
      throw new PdfError('failed');
    } catch (error) {
      if (error instanceof PdfError) throw error;
      const code = classifyFailure(String(error));
      throw new PdfError(code === 'damaged' ? 'failed' : code);
    }
  }

  const api = { runJob, newPasswordProblem };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PdfJobs = api;
})(typeof self === 'undefined' ? globalThis : self);
