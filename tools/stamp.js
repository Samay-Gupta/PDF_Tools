// Writes a hash of the app's files into sw.js. Run after any change: npm run stamp
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.join(__dirname, '..');
const swPath = path.join(root, 'sw.js');
const LINE = /const VERSION = '.*';/;

function expected() {
  const sw = fs.readFileSync(swPath, 'utf8');
  const files = [...sw.match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'(.+?)'/g)].map((m) => m[1]);
  const hash = createHash('sha256').update(sw.replace(LINE, ''));
  for (const file of files) hash.update(file).update(fs.readFileSync(path.join(root, file)));
  return sw.replace(LINE, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`);
}

if (require.main === module) fs.writeFileSync(swPath, expected());
module.exports = { isCurrent: () => fs.readFileSync(swPath, 'utf8') === expected() };
