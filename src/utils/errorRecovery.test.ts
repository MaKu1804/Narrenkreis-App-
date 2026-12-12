import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError, shouldAutoReload } from './errorRecovery';

test('isChunkLoadError recognises missing code chunks from Chrome, Firefox and Safari', () => {
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/ProfileView-abc.js')),
    true
  );
  assert.equal(isChunkLoadError(new TypeError('error loading dynamically imported module')), true);
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(Object.assign(new Error('x'), { name: 'ChunkLoadError' })), true);
  assert.equal(isChunkLoadError('Unable to preload CSS for /assets/index.css'), true);
});

test('isChunkLoadError ignores ordinary errors', () => {
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'name')")), false);
  assert.equal(isChunkLoadError(null), false);
  assert.equal(isChunkLoadError(undefined), false);
  assert.equal(isChunkLoadError({}), false);
});

test('shouldAutoReload allows one reload, then waits for the cooldown', () => {
  const now = 1_000_000;
  assert.equal(shouldAutoReload(null, now), true);
  assert.equal(shouldAutoReload(now - 5_000, now), false);
  assert.equal(shouldAutoReload(now - 61_000, now), true);
  assert.equal(shouldAutoReload(Number.NaN, now), true);
});
