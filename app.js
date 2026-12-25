'use strict';

const $ = (id) => document.getElementById(id);
const views = ['pick-view', 'job-view', 'busy-view', 'done-view'];

const MESSAGES = {
  'wrong-password': "That password didn't open the PDF. Check it and try again.",
  'empty-password': 'Enter a password.',
  'password-too-long': 'That password is too long. Use a shorter one.',
  'emoji-password': "Emoji and some rare characters can't be used: Files and Preview wouldn't open the PDF.",
  mismatch: "The passwords don't match.",
  damaged: "This file isn't a PDF, or it is too damaged to read.",
  unsupported: "This PDF uses a type of protection that isn't password-based, so it can't be changed here.",
  'too-large': "This PDF is too large for the iPad's available memory.",
  'not-protected': "This PDF doesn't have a password.",
  'already-protected': 'This PDF is already protected. Remove its password first.',
  unreadable: "The file couldn't be read. If it is in iCloud, download it in Files first.",
  offline: "The app isn't fully downloaded. Connect to the internet, then reopen it.",
  failed: 'Something went wrong, and no file was created. Try again.',
};

const KINDS = {
  locked: { note: 'Locked with a password', action: 'unlock', button: 'Remove password', busy: 'Removing password…', done: 'Password removed', suffix: 'unlocked' },
  restricted: { note: 'Opens without a password, but limits editing, printing or copying', action: 'unlock', button: 'Remove restrictions', busy: 'Removing restrictions…', done: 'Restrictions removed', suffix: 'unlocked' },
  open: { note: 'Not protected', action: 'protect', button: 'Add password', busy: 'Adding password…', done: 'Password added', suffix: 'protected' },
};

let source = null; // the chosen File
let state = null; // a key of KINDS
let output = null; // the finished File
let latestPick = 0;

function show(view) {
  for (const id of views) $(id).hidden = id !== view;
}

function showError(code) {
  $('error').textContent = code ? MESSAGES[code] || MESSAGES.failed : '';
  $('error').hidden = !code;
}

function clearPasswords() {
  $('password').value = '';
  $('confirm').value = '';
  $('show').checked = false;
  updateVisibility();
}

function updateVisibility() {
  const type = $('show').checked ? 'text' : 'password';
  $('password').type = type;
  $('confirm').type = type;
}

function runJob(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('worker.js');
    const finish = (settle, value) => {
      worker.terminate();
      settle(value);
    };
    worker.onmessage = ({ data }) => (data.error ? finish(reject, data.error) : finish(resolve, data.result));
    // Fires if a script can't load, or the worker runs out of memory.
    worker.onerror = (event) => {
      event.preventDefault();
      finish(reject, event.message ? 'failed' : 'offline');
    };
    worker.postMessage(job);
  });
}

function reset() {
  latestPick += 1;
  source = state = output = null;
  $('file').value = '';
  clearPasswords();
  showError(null);
  show('pick-view');
}

async function pick(file) {
  if (!file) return;
  reset();
  const thisPick = latestPick;
  $('busy-text').textContent = 'Checking the PDF…';
  show('busy-view');
  try {
    const result = await runJob({ action: 'inspect', file });
    if (thisPick !== latestPick) return;
    source = file;
    state = result.state;
  } catch (code) {
    if (thisPick !== latestPick) return;
    show('pick-view');
    showError(code);
    return;
  }
  const kind = KINDS[state];
  $('file-name').textContent = file.name;
  $('file-state').textContent = kind.note;
  $('submit').textContent = kind.button;
  $('password-fields').hidden = state === 'restricted';
  $('confirm-field').hidden = $('protect-note').hidden = state !== 'open';
  $('password-label').textContent = state === 'open' ? 'New password' : 'Password';
  show('job-view');
}

function invalidInput() {
  if (state === 'restricted') return null;
  const password = $('password').value;
  if (state === 'locked') return password ? null : 'empty-password';
  return PdfJobs.newPasswordProblem(password) || (password === $('confirm').value ? null : 'mismatch');
}

async function submit(event) {
  event.preventDefault();
  const problem = invalidInput();
  showError(problem);
  if (problem) return $(problem === 'mismatch' ? 'confirm' : 'password').focus();

  const kind = KINDS[state];
  document.activeElement?.blur(); // closes the on-screen keyboard
  $('busy-text').textContent = kind.busy;
  show('busy-view');
  try {
    const { bytes, repaired } = await runJob({ action: kind.action, file: source, password: $('password').value });
    const base = source.name.replace(/\.pdf$/i, '').replace(/-(un)?(locked|protected)$/i, '');
    output = new File([bytes], `${base}-${kind.suffix}.pdf`, { type: 'application/pdf' });
    source = null;
    clearPasswords();
    $('done-title').textContent = kind.done;
    $('done-name').textContent = output.name;
    $('repaired').hidden = !repaired;
    show('done-view');
  } catch (code) {
    show('job-view');
    showError(typeof code === 'string' ? code : 'failed');
    if (code === 'wrong-password') $('password').select();
  }
}

function download(file) {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function save() {
  // The share sheet is how iPadOS saves to Files; on a computer, just download.
  const touch = matchMedia('(any-pointer: coarse)').matches;
  if (!touch || !navigator.canShare?.({ files: [output] })) return download(output);
  try {
    await navigator.share({ files: [output] });
  } catch (error) {
    if (error.name !== 'AbortError') download(output); // AbortError: the user closed the sheet
  }
}

$('file').addEventListener('change', (event) => pick(event.target.files[0]));
$('job-view').addEventListener('submit', submit);
$('show').addEventListener('change', updateVisibility);
$('change').addEventListener('click', reset);
$('again').addEventListener('click', reset);
$('save').addEventListener('click', save);

// Dropping outside the target must not make the browser navigate to the file.
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  $('drop').classList.add('over');
});
document.addEventListener('dragleave', () => $('drop').classList.remove('over'));
document.addEventListener('drop', (event) => {
  event.preventDefault();
  $('drop').classList.remove('over');
  if (!$('pick-view').hidden) pick(event.dataTransfer.files[0]);
});

async function prepareOffline() {
  const status = (value, text) => {
    $('offline').dataset.state = value;
    $('offline').textContent = text;
  };
  if (!('serviceWorker' in navigator)) return status('unavailable', "This browser can't keep the app for offline use.");
  try {
    const registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    registration.installing?.addEventListener('statechange', (event) => {
      if (event.target.state === 'redundant' && !registration.active) status('failed', 'Offline setup failed. Reload while online to try again.');
    });
  } catch {
    // Expected when offline: an already installed copy keeps working.
  }
  if (!(await navigator.serviceWorker.getRegistration())) return status('failed', 'Offline setup failed. Reload while online to try again.');
  navigator.storage?.persist?.().catch(() => {});
  const { active } = await navigator.serviceWorker.ready;
  const channel = new MessageChannel();
  channel.port1.onmessage = ({ data }) => (data.complete
    ? status('ready', 'Ready offline')
    : status('failed', 'Some app files are missing. Reload while online.'));
  active.postMessage('check', [channel.port2]);
}
prepareOffline();
