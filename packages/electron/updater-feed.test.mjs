import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isCanaryVersion,
  isUpdateChannel,
  maduoduoUpdaterFeed,
  normalizeUpdateChannel,
  parseLoopbackUpdaterUrl,
  resolveUpdaterFeed,
} from './updater-feed.mjs';

const overrideEnvironment = {
  OPENCHAMBER_E2E: '1',
  OPENCHAMBER_UPDATER_E2E_URL: 'http://127.0.0.1:49152/updates/',
};

const FEED_BASE = 'https://updates.example.com/maduoduo/desktop/stable/';
const profileFor = (flavor) => ({ id: flavor, updateFeedBase: FEED_BASE });

test('the client feed is built from the packaged profile, never a hard-coded base', () => {
  for (const flavor of ['internal', 'customer', 'channel']) {
    assert.deepEqual(maduoduoUpdaterFeed(flavor, FEED_BASE), {
      provider: 'generic',
      url: `${FEED_BASE}${flavor}/`,
    });
    assert.deepEqual(resolveUpdaterFeed({ profile: profileFor(flavor) }), maduoduoUpdaterFeed(flavor, FEED_BASE));
  }
});

test('the feed base is normalized to one trailing slash', () => {
  assert.deepEqual(
    maduoduoUpdaterFeed('customer', 'https://updates.example.com/maduoduo/desktop/stable'),
    maduoduoUpdaterFeed('customer', 'https://updates.example.com/maduoduo/desktop/stable///'),
  );
});

test('unknown flavors and unusable feed bases refuse to guess', () => {
  for (const flavor of ['beta', 'stable', 'canary', '', null, undefined, 1]) {
    assert.throws(() => maduoduoUpdaterFeed(flavor, FEED_BASE), /flavor/i);
  }
  for (const feedBase of [
    'http://updates.example.com/feed',
    'https://user:secret@updates.example.com/feed',
    'https://updates.example.com/feed?token=secret',
    'https://updates.example.com/feed#fragment',
    'not-a-url',
    '',
    null,
    undefined,
  ]) {
    assert.throws(() => maduoduoUpdaterFeed('customer', feedBase), /feed base/i);
  }
});

test('a profile without a usable feed base refuses to guess', () => {
  for (const profile of [
    undefined,
    {},
    { id: 'customer' },
    { id: 'beta', updateFeedBase: FEED_BASE },
    { id: 'customer', updateFeedBase: 'not-a-url' },
  ]) {
    assert.throws(() => resolveUpdaterFeed({ profile }), /refusing to guess|feed base/i);
  }
});

test('the loopback E2E feed wins over the production profile', () => {
  assert.deepEqual(resolveUpdaterFeed({ environment: overrideEnvironment, testBuild: true, profile: profileFor('customer') }), {
    provider: 'generic',
    url: 'http://127.0.0.1:49152/updates/',
  });
  assert.deepEqual(resolveUpdaterFeed({ environment: overrideEnvironment, testBuild: true, profile: { id: 'customer' } }), {
    provider: 'generic',
    url: 'http://127.0.0.1:49152/updates/',
  });
});

test('requires the complete E2E environment and embedded build-marker conjunction', () => {
  const cases = [
    { profile: profileFor('customer') },
    { environment: overrideEnvironment, profile: profileFor('customer') },
    { environment: { OPENCHAMBER_E2E: '1' }, testBuild: true, profile: profileFor('customer') },
    {
      environment: { OPENCHAMBER_UPDATER_E2E_URL: overrideEnvironment.OPENCHAMBER_UPDATER_E2E_URL },
      testBuild: true,
      profile: profileFor('customer'),
    },
    { environment: overrideEnvironment, testBuild: false, profile: profileFor('customer') },
  ];
  for (const input of cases) assert.deepEqual(resolveUpdaterFeed(input), maduoduoUpdaterFeed('customer', FEED_BASE));
});

test('invalid E2E URLs fall back to the packaged profile feed', () => {
  const expected = maduoduoUpdaterFeed('channel', FEED_BASE);
  for (const url of ['https://example.com/feed', 'http://localhost/feed', '']) {
    assert.deepEqual(resolveUpdaterFeed({
      environment: { ...overrideEnvironment, OPENCHAMBER_UPDATER_E2E_URL: url },
      testBuild: true,
      profile: profileFor('channel'),
    }), expected);
  }
});

test('accepts only credential-free loopback HTTP(S) URLs', () => {
  assert.equal(parseLoopbackUpdaterUrl('http://127.0.0.1:8080/feed'), 'http://127.0.0.1:8080/feed');
  assert.equal(parseLoopbackUpdaterUrl('https://127.255.0.1/feed/'), 'https://127.255.0.1/feed/');
  assert.equal(parseLoopbackUpdaterUrl('http://[::1]:8080/feed'), 'http://[::1]:8080/feed');

  for (const value of [
    'http://localhost:8080/feed',
    'http://0.0.0.0:8080/feed',
    'http://192.168.1.5:8080/feed',
    'https://example.com/feed',
    'file:///tmp/feed',
    'ftp://127.0.0.1/feed',
    'http://user:secret@127.0.0.1/feed',
    'http://127.0.0.1/feed?token=secret',
    'http://127.0.0.1/feed#fragment',
    'not-a-url',
  ]) assert.equal(parseLoopbackUpdaterUrl(value), null, value);
});

test('the stored channel pick normalizes to Canary only for canary-versioned builds; everything else is Stable', () => {
  assert.equal(normalizeUpdateChannel('canary', '2.6.1'), 'canary');
  for (const value of ['stable', undefined, null, 'beta', 'Canary', 1]) assert.equal(normalizeUpdateChannel(value, '2.6.1'), 'stable');
  assert.deepEqual(['stable', 'canary', 'beta', undefined].map(isUpdateChannel), [true, true, false, false]);
});

test('a Canary build nobody picked a channel for stays on Canary; a stored pick wins', () => {
  const canaryBuild = '2.6.2-canary.20261105.7';
  for (const value of [undefined, null, 'beta']) assert.equal(normalizeUpdateChannel(value, canaryBuild), 'canary');
  assert.equal(normalizeUpdateChannel('stable', canaryBuild), 'stable');
});

test('a Canary build is told by the canary pre-release part of its version', () => {
  assert.equal(isCanaryVersion('2.5.4-canary.20261030.123'), true);
  for (const version of ['2.5.4', '2.5.4-beta.1', 'canary', undefined]) assert.equal(isCanaryVersion(version), false);
});
