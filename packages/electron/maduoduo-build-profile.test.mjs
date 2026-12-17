import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_MADUODUO_BUILD_PROFILE_ID,
  isMaduoduoBuildProfileId,
  readMaduoduoBuildProfileId,
  readMaduoduoPackagedProfile,
  resolveMaduoduoBuildProfileId,
} from './maduoduo-build-profile.mjs';

test('build profile defaults to internal', () => {
  assert.equal(DEFAULT_MADUODUO_BUILD_PROFILE_ID, 'internal');
  assert.equal(resolveMaduoduoBuildProfileId(undefined), 'internal');
  assert.equal(resolveMaduoduoBuildProfileId('unknown'), 'internal');
});

test('build profile accepts the three published ids', () => {
  for (const id of ['internal', 'customer', 'channel']) {
    assert.equal(isMaduoduoBuildProfileId(id), true);
    assert.equal(resolveMaduoduoBuildProfileId(id), id);
  }
});

test('environment profile wins over the bundled file', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: { MADUODUO_BUILD_PROFILE: 'channel' },
    readFile,
  }), 'channel');
});

test('bundled profile is used when the environment has no valid value', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile,
  }), 'customer');
});

test('development ignores a stale bundled profile', () => {
  const readFile = () => JSON.stringify({ id: 'customer' });
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    isPackaged: false,
    env: {},
    readFile,
  }), 'internal');
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    isPackaged: false,
    env: { MADUODUO_BUILD_PROFILE: 'channel' },
    readFile,
  }), 'channel');
});

test('missing or malformed bundled profile falls back to internal', () => {
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile: () => { throw new Error('ENOENT'); },
  }), 'internal');
  assert.equal(readMaduoduoBuildProfileId({
    webDistDir: '/resources/web-dist',
    env: {},
    readFile: () => '{not json',
  }), 'internal');
});

test('the packaged update feed reads only the bundled profile, never the environment', () => {
  assert.deepEqual(readMaduoduoPackagedProfile({
    webDistDir: '/resources/web-dist',
    readFile: () => JSON.stringify({ id: 'customer', updateFeedBase: 'https://updates.example.com/maduoduo/desktop/stable/' }),
  }), { id: 'customer', updateFeedBase: 'https://updates.example.com/maduoduo/desktop/stable/' });
  assert.deepEqual(readMaduoduoPackagedProfile({
    webDistDir: '/resources/web-dist',
    readFile: () => JSON.stringify({ id: 'customer' }),
    env: { MADUODUO_BUILD_PROFILE: 'channel' },
  }), { id: 'customer', updateFeedBase: '' });
});

test('missing, malformed, or mislabeled packaged profiles fail closed', () => {
  for (const readFile of [() => { throw new Error('ENOENT'); }, () => '{not json', () => JSON.stringify({ id: 'beta' })]) {
    assert.throws(() => readMaduoduoPackagedProfile({
      webDistDir: '/resources/web-dist',
      readFile,
    }), /refusing to guess the update feed/);
  }
});
