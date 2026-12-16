import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MADUODUO_UPDATER_FEED_BASE,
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

test('the feed base is the fixed release OSS location', () => {
  assert.equal(MADUODUO_UPDATER_FEED_BASE, 'https://tgdataxai-pkg.oss-cn-beijing.aliyuncs.com/maduoduo/desktop/stable/');
});

test('every build flavor reads only its own feed directory', () => {
  for (const flavor of ['internal', 'customer', 'channel']) {
    assert.deepEqual(maduoduoUpdaterFeed(flavor), {
      provider: 'generic',
      url: `${MADUODUO_UPDATER_FEED_BASE}${flavor}/`,
    });
    assert.deepEqual(resolveUpdaterFeed({ flavor }), maduoduoUpdaterFeed(flavor));
  }
});

test('an unknown flavor never silently reads another feed directory', () => {
  for (const flavor of ['beta', 'stable', 'canary', '', null, undefined, 1]) {
    assert.throws(() => maduoduoUpdaterFeed(flavor), /flavor/i);
  }
});

test('the feed defaults to the internal flavor', () => {
  assert.deepEqual(resolveUpdaterFeed(), maduoduoUpdaterFeed('internal'));
});

test('the resolved channel pick never changes the feed target', () => {
  for (const channel of ['stable', 'canary']) {
    assert.deepEqual(resolveUpdaterFeed({ flavor: 'channel', channel }), maduoduoUpdaterFeed('channel'));
  }
});

test('requires the complete E2E environment and embedded build-marker conjunction', () => {
  const expected = maduoduoUpdaterFeed('customer');
  const cases = [
    { flavor: 'customer' },
    { environment: overrideEnvironment, flavor: 'customer' },
    { environment: { OPENCHAMBER_E2E: '1' }, testBuild: true, flavor: 'customer' },
    {
      environment: { OPENCHAMBER_UPDATER_E2E_URL: overrideEnvironment.OPENCHAMBER_UPDATER_E2E_URL },
      testBuild: true,
      flavor: 'customer',
    },
    { environment: overrideEnvironment, testBuild: false, flavor: 'customer' },
  ];
  for (const input of cases) assert.deepEqual(resolveUpdaterFeed(input), expected);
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

test('uses a generic E2E feed only when every test-only gate is valid', () => {
  assert.deepEqual(resolveUpdaterFeed({
    environment: overrideEnvironment,
    testBuild: true,
    flavor: 'customer',
  }), {
    provider: 'generic',
    url: 'http://127.0.0.1:49152/updates/',
  });
});

test('invalid E2E URLs fall back to the flavor feed even with both test gates', () => {
  const expected = maduoduoUpdaterFeed('channel');
  for (const url of ['https://example.com/feed', 'http://localhost/feed', '']) {
    assert.deepEqual(resolveUpdaterFeed({
      environment: { ...overrideEnvironment, OPENCHAMBER_UPDATER_E2E_URL: url },
      testBuild: true,
      flavor: 'channel',
    }), expected);
  }
});

test('the Canary channel reads the canary pre-release; on a release build every other stored value is Stable', () => {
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
