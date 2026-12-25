// One worker per job: the page terminates it afterwards, which frees all its memory.
'use strict';
importScripts('vendor/qpdf/qpdf.js', 'qpdf-args.js');

self.onmessage = async ({ data }) => {
  try {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    const wasmUrl = new URL('vendor/qpdf/qpdf.wasm', self.location.href).href;
    const result = await PdfJobs.runJob(createQpdf, wasmUrl, { ...data, bytes });
    self.postMessage({ result }, result.bytes ? [result.bytes.buffer] : []);
  } catch (error) {
    // Without a code, the file itself could not be read (e.g. not downloaded from iCloud).
    self.postMessage({ error: error.code && typeof error.code === 'string' ? error.code : 'unreadable' });
  }
};
