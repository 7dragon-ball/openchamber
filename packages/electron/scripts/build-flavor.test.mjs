import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { BUILD_FLAVORS, resolveBuildFlavor } from './build-flavor.mjs';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8')).build;

const writeProfile = (profile) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-build-profile-'));
  const file = path.join(dir, 'profile.json');
  fs.writeFileSync(file, JSON.stringify(profile));
  return file;
};

test('the flavor comes from the build profile and defaults to internal', () => {
  assert.equal(resolveBuildFlavor({ env: {}, packageDir }), 'internal');

  for (const flavor of BUILD_FLAVORS) {
    const profileFile = writeProfile({ id: flavor });
    try {
      assert.equal(resolveBuildFlavor({ env: { MADUODUO_BUILD_CONFIG: profileFile }, packageDir }), flavor);
    } finally {
      fs.rmSync(path.dirname(profileFile), { recursive: true, force: true });
    }
  }
});

test('an unknown or unreadable profile fails before packaging starts', () => {
  const unknown = writeProfile({ id: 'beta' });
  try {
    assert.throws(
      () => resolveBuildFlavor({ env: { MADUODUO_BUILD_CONFIG: unknown }, packageDir }),
      /Invalid build profile/,
    );
  } finally {
    fs.rmSync(path.dirname(unknown), { recursive: true, force: true });
  }

  assert.throws(
    () => resolveBuildFlavor({ env: { MADUODUO_BUILD_CONFIG: '/nonexistent/profile.json' }, packageDir }),
    /Could not read build profile/,
  );
});

test('every platform artifact name carries the flavor', () => {
  for (const name of [build.artifactName, build.mac.artifactName, build.win.artifactName, build.linux.artifactName]) {
    assert.match(name, /^\${productName}-\${version}-\${env\.MADUODUO_BUILD_FLAVOR}-/);
  }
});
