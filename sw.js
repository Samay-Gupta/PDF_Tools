// Keeps a complete copy of the app on the device. VERSION is a hash of the files
// below, written by tools/stamp.js; a new value makes devices fetch the update.
'use strict';

const VERSION = 'bbde714b65ce';
const PREFIX = 'pdf-lock-';
const CACHE = PREFIX + VERSION;
const FILES = [
  'index.html',
  'style.css',
  'app.js',
  'qpdf-args.js',
  'worker.js',
  'vendor/qpdf/qpdf.js',
  'vendor/qpdf/qpdf.wasm',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
const url = (file) => new URL(file, self.registration.scope).href;

// Workers don't inherit the page's policy, so it is attached here.
const WORKER_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

async function store(cache, file) {
  const response = await fetch(url(file), { cache: 'reload' });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const headers = new Headers(response.headers);
  if (file === 'worker.js') headers.set('Content-Security-Policy', WORKER_POLICY);
  await cache.put(url(file), new Response(await response.blob(), { headers }));
}

// Adds whatever is missing, e.g. after iPadOS reclaimed storage.
async function complete() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (file) => (await cache.match(url(file))) || store(cache, file)));
}

self.addEventListener('install', (event) => event.waitUntil(complete()));

// Runs once no page uses the old version, so an update never interrupts a job.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', (event) => {
  const reply = (value) => event.ports[0].postMessage({ complete: value });
  event.waitUntil(complete().then(() => reply(true), () => reply(false)));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = request.mode === 'navigate' ? url('index.html') : request.url;
    return (await cache.match(key, { ignoreSearch: true })) || fetch(request);
  })());
});
