'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('sw.js version matches the app files (otherwise run: npm run stamp)', () => {
  assert.ok(require('../tools/stamp.js').isCurrent());
});
