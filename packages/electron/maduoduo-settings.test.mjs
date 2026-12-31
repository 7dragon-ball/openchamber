import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  clearLegacyMaduoduoOpenCodeBinary,
  resolveLegacyMaduoduoDeploymentPaths,
  shouldClearLegacyMaduoduoOpenCodeBinary,
} from './maduoduo-settings.mjs';

const noPolicy = () => ({ opencodeBinary: '' });
const pinnedPolicy = () => ({ opencodeBinary: '/opt/admin/opencode' });

const clearWithRoot = async ({ settings, bundledBinary, platform = 'darwin', home = '/home/user', env = {}, readPolicy = noPolicy }) => {
  const root = { ...settings };
  const result = await clearLegacyMaduoduoOpenCodeBinary({
    bundledBinary,
    mutateSettingsRoot: async (mutator) => {
      mutator(root);
    },
    home,
    env,
    platform,
    readPolicy,
  });
  return { result, root };
};

test('clears the bundled binary when an older build persisted it in settings', async () => {
  const { result, root } = await clearWithRoot({
    settings: { lightThemeId: 'dark', opencodeBinary: '/app/resources/opencode-cli/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, true);
  assert.deepEqual(root, { lightThemeId: 'dark' });
});

test('clears the legacy user-directory deployment path', async () => {
  const legacy = resolveLegacyMaduoduoDeploymentPaths({ platform: 'darwin', home: '/home/user', env: {} });
  const { result, root } = await clearWithRoot({
    settings: { opencodeBinary: legacy.binary },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, undefined);
});

test('clears a stale bundled app path after the app moved', async () => {
  const { result, root } = await clearWithRoot({
    settings: { opencodeBinary: '/Volumes/Maduoduo/Maduoduo.app/Contents/Resources/opencode-cli/opencode' },
    bundledBinary: '/Applications/Maduoduo.app/Contents/Resources/opencode-cli/opencode',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, undefined);
});

test('clears a stale Windows bundled app path after the app moved', async () => {
  const { result, root } = await clearWithRoot({
    settings: { opencodeBinary: 'C:\\Temp\\Maduoduo\\resources\\opencode-cli\\opencode.exe' },
    bundledBinary: 'C:\\Program Files\\Maduoduo\\resources\\opencode-cli\\opencode.exe',
    platform: 'win32',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, undefined);
});

test('preserves a user-configured custom binary and skips writes', async () => {
  const { result, root } = await clearWithRoot({
    settings: { opencodeBinary: '/custom/bin/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, false);
  assert.equal(root.opencodeBinary, '/custom/bin/opencode');
});

test('skips writes when settings has no opencodeBinary', async () => {
  const { result, root } = await clearWithRoot({
    settings: { lightThemeId: 'dark' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, false);
  assert.deepEqual(root, { lightThemeId: 'dark' });
});

test('skips settings writes when the machine policy pins opencodeBinary', async () => {
  const { result, root } = await clearWithRoot({
    settings: { opencodeBinary: '/app/resources/opencode-cli/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readPolicy: pinnedPolicy,
  });
  assert.equal(result, false);
  assert.equal(root.opencodeBinary, '/app/resources/opencode-cli/opencode');
});

test('skips malformed settings instead of overwriting them', () => {
  assert.equal(shouldClearLegacyMaduoduoOpenCodeBinary({
    settings: [],
    bundledBinary: '/app/resources/opencode-cli/opencode',
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  }), false);
  assert.equal(shouldClearLegacyMaduoduoOpenCodeBinary({
    settings: { opencodeBinary: '/custom/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
    home: os.homedir(),
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  }), false);
});
