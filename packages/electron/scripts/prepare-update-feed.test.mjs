import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prepare-update-feed.mjs');

const macManifest = (version, flavor) => [
  `version: ${version}`,
  'files:',
  `  - url: Maduoduo-${version}-${flavor}-mac-arm64.zip`,
  '    sha512: AAAA',
  `  - url: Maduoduo-${version}-${flavor}-mac-arm64.dmg`,
  '    sha512: BBBB',
  `path: Maduoduo-${version}-${flavor}-mac-arm64.zip`,
  'sha512: AAAA',
  'releaseDate: 2026-12-16T00:00:00.000Z',
  '',
].join('\n');

const winManifest = (version, flavor) => [
  `version: ${version}`,
  'files:',
  `  - url: Maduoduo-${version}-${flavor}-win-x64.exe`,
  '    sha512: CCCC',
  `path: Maduoduo-${version}-${flavor}-win-x64.exe`,
  'sha512: CCCC',
  'releaseDate: 2026-12-16T00:00:00.000Z',
  '',
].join('\n');

const runStage = ({ mac, win, notes, env: extraEnv, touch = true } = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'prepare-update-feed-'));
  const distMac = path.join(root, 'dist-mac');
  const distWin = path.join(root, 'dist-win');
  const feedDir = path.join(root, 'feed');
  mkdirSync(distMac, { recursive: true });
  mkdirSync(distWin, { recursive: true });
  const touchArtifacts = (dir, manifest) => {
    if (!manifest || !touch) return;
    for (const match of manifest.matchAll(/- url: (\S+)/g)) {
      writeFileSync(path.join(dir, match[1]), 'artifact');
      writeFileSync(path.join(dir, `${match[1]}.blockmap`), '{}');
    }
  };
  touchArtifacts(distMac, mac);
  touchArtifacts(distWin, win);
  if (mac) writeFileSync(path.join(distMac, 'latest-mac.yml'), mac);
  if (win) writeFileSync(path.join(distWin, 'latest.yml'), win);
  const env = {
    ...process.env,
    MADUODUO_DIST_DIR_MAC: distMac,
    MADUODUO_DIST_DIR_WIN: distWin,
    MADUODUO_FEED_DIR: feedDir,
    MADUODUO_UPDATE_FEED_BASE: 'https://updates.example.com/maduoduo/desktop/stable',
    MADUODUO_OSS_PREFIX: 'oss://bucket.example/maduoduo/desktop/stable',
    ...extraEnv,
  };
  if (notes !== undefined) env.MADUODUO_RELEASE_NOTES = notes;
  let status = 0;
  let stderr = '';
  try {
    execFileSync(process.execPath, [scriptPath], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    status = error.status ?? 1;
    stderr = String(error.stderr ?? '');
  }
  return { root, feedDir, status, stderr };
};

test('missing injected OSS endpoints refuse to stage', () => {
  const run = runStage({
    mac: macManifest('2.0.0', 'customer'),
    env: { MADUODUO_OSS_PREFIX: '', MADUODUO_UPDATE_FEED_BASE: '' },
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /MADUODUO_OSS_PREFIX|MADUODUO_UPDATE_FEED_BASE/);
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('release notes containing $1 stay literal in the staged feed yaml', () => {
  const run = runStage({
    mac: macManifest('2.0.0', 'customer'),
    notes: '说明里带 sed 示例 s/foo/$1/ 与 $2 占位',
  });
  try {
    assert.equal(run.status, 0);
    const yml = readFileSync(path.join(run.feedDir, 'customer', 'latest-mac.yml'), 'utf8');
    assert.match(yml, /^version: 2\.0\.0\nreleaseNotes: \|/m);
    assert.ok(yml.includes('s/foo/$1/'), 'literal $1 must survive the yaml injection');
    assert.ok(yml.includes('$2'), 'literal $2 must survive the yaml injection');
    assert.ok(!existsSync(path.join(run.feedDir, 'customer', 'latest.yml')), 'no win manifest staged for a mac-only dist');
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('artifact names without a flavor token refuse to stage', () => {
  const run = runStage({ mac: [
    'version: 2.0.0',
    'files:',
    '  - url: Maduoduo-2.0.0-mac-arm64.zip',
    '    sha512: AAAA',
    'path: Maduoduo-2.0.0-mac-arm64.zip',
    'sha512: AAAA',
    '',
  ].join('\n'), notes: 'x' });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Could not infer the build flavor/);
    assert.equal(existsSync(path.join(run.feedDir, 'customer', 'latest-mac.yml')), false);
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('a platform manifest with multiple update artifacts refuses to guess the target', () => {
  const run = runStage({ win: [
    'version: 2.0.0',
    'files:',
    '  - url: Maduoduo-2.0.0-customer-win-x64.exe',
    '    sha512: CCCC',
    '  - url: Maduoduo-2.0.0-customer-win-arm64.exe',
    '    sha512: DDDD',
    'path: Maduoduo-2.0.0-customer-win-x64.exe',
    'sha512: CCCC',
    '',
  ].join('\n') });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Multiple update artifacts/);
    assert.equal(existsSync(path.join(run.feedDir, 'customer', 'latest.yml')), false);
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('a staged artifact missing from disk refuses to stage', () => {
  const run = runStage({
    mac: macManifest('2.0.0', 'customer'),
    notes: 'x',
    touch: false,
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Staged artifact is missing/);
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('mixed versions across platform manifests fail closed', () => {
  const run = runStage({
    mac: macManifest('2.0.0', 'customer'),
    win: winManifest('1.9.9', 'customer'),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Mixed versions/);
    assert.equal(existsSync(path.join(run.feedDir, 'customer', 'latest.yml')), false);
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('a win-only dist stages only the win manifest for its own version', () => {
  const run = runStage({ win: winManifest('2.0.0', 'channel') });
  try {
    assert.equal(run.status, 0);
    const yml = readFileSync(path.join(run.feedDir, 'channel', 'latest.yml'), 'utf8');
    assert.match(yml, /^version: 2\.0\.0$/m);
    assert.ok(!existsSync(path.join(run.feedDir, 'channel', 'latest-mac.yml')), 'no mac manifest staged for a win-only dist');
    assert.ok(yml.includes('-channel-'), 'flavor inferred from artifact names');
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});
