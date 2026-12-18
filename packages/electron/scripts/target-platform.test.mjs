import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeTargetPlatform,
  readElectronBuilderPlatform,
  resolveTargetPlatform,
} from './target-platform.mjs';

test('normalizes platform aliases', () => {
  assert.equal(normalizeTargetPlatform('mac'), 'darwin');
  assert.equal(normalizeTargetPlatform('windows'), 'win32');
  assert.equal(normalizeTargetPlatform('linux'), 'linux');
});

test('reads a single electron-builder platform flag', () => {
  assert.equal(readElectronBuilderPlatform(['--win', '--x64']), 'win32');
  assert.equal(readElectronBuilderPlatform(['--mac', '--arm64']), 'darwin');
  assert.throws(() => readElectronBuilderPlatform(['--win', '--linux']), /Exactly one Electron target platform/);
});

test('resolves the target platform from the environment before the host', () => {
  assert.equal(resolveTargetPlatform({
    platform: 'darwin',
    environment: { OPENCHAMBER_TARGET_PLATFORM: 'win32' },
  }), 'win32');
  assert.equal(resolveTargetPlatform({
    platform: 'darwin',
    environment: {},
    builderArgs: ['--win', '--x64'],
  }), 'win32');
  assert.throws(
    () => resolveTargetPlatform({
      platform: 'darwin',
      environment: { OPENCHAMBER_TARGET_PLATFORM: 'win32' },
      builderArgs: ['--linux'],
    }),
    /Conflicting target platforms/,
  );
});
