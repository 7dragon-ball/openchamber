import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  persistMaduoduoOpenCodeBinary,
  resolveLegacyMaduoduoDeploymentPaths,
  shouldPersistMaduoduoOpenCodeBinary,
} from './maduoduo-settings.mjs';

const noPolicy = () => ({ opencodeBinary: '' });
const pinnedPolicy = () => ({ opencodeBinary: '/opt/admin/opencode' });

const persistWithRoot = async ({ settings, bundledBinary, platform = 'darwin', home = '/home/user', env = {}, readPolicy = noPolicy }) => {
  const root = { ...settings };
  const result = await persistMaduoduoOpenCodeBinary({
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

test('persists the bundled binary when settings has no opencodeBinary', async () => {
  const { result, root } = await persistWithRoot({ settings: { lightThemeId: 'dark' }, bundledBinary: '/app/resources/opencode-cli/opencode' });
  assert.equal(result, true);
  assert.deepEqual(root, { lightThemeId: 'dark', opencodeBinary: '/app/resources/opencode-cli/opencode' });
});

test('replaces the legacy user-directory deployment path', async () => {
  const legacy = resolveLegacyMaduoduoDeploymentPaths({ platform: 'darwin', home: '/home/user', env: {} });
  const { result, root } = await persistWithRoot({
    settings: { opencodeBinary: legacy.binary },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, '/app/resources/opencode-cli/opencode');
});

test('replaces a stale bundled app path after the app moved', async () => {
  const { result, root } = await persistWithRoot({
    settings: { opencodeBinary: '/Volumes/Maduoduo/Maduoduo.app/Contents/Resources/opencode-cli/opencode' },
    bundledBinary: '/Applications/Maduoduo.app/Contents/Resources/opencode-cli/opencode',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, '/Applications/Maduoduo.app/Contents/Resources/opencode-cli/opencode');
});

test('replaces a stale Windows bundled app path after the app moved', async () => {
  const { result, root } = await persistWithRoot({
    settings: { opencodeBinary: 'C:\\Temp\\Maduoduo\\resources\\opencode-cli\\opencode.exe' },
    bundledBinary: 'C:\\Program Files\\Maduoduo\\resources\\opencode-cli\\opencode.exe',
    platform: 'win32',
  });
  assert.equal(result, true);
  assert.equal(root.opencodeBinary, 'C:\\Program Files\\Maduoduo\\resources\\opencode-cli\\opencode.exe');
});

test('preserves a user-configured custom binary and skips writes', async () => {
  const { result, root } = await persistWithRoot({
    settings: { opencodeBinary: '/custom/bin/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, false);
  assert.equal(root.opencodeBinary, '/custom/bin/opencode');
});

test('does not rewrite when the bundled binary is already configured', async () => {
  const { result, root } = await persistWithRoot({
    settings: { opencodeBinary: '/app/resources/opencode-cli/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
  });
  assert.equal(result, false);
  assert.equal(root.opencodeBinary, '/app/resources/opencode-cli/opencode');
});

test('skips settings writes when the machine policy pins opencodeBinary', async () => {
  const { result, root } = await persistWithRoot({
    settings: {},
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readPolicy: pinnedPolicy,
  });
  assert.equal(result, false);
  assert.equal(root.opencodeBinary, undefined);
});

test('skips malformed settings instead of overwriting them', () => {
  assert.equal(shouldPersistMaduoduoOpenCodeBinary({
    settings: [],
    bundledBinary: '/app/resources/opencode-cli/opencode',
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  }), false);
  assert.equal(shouldPersistMaduoduoOpenCodeBinary({
    settings: { opencodeBinary: '/custom/opencode' },
    bundledBinary: '/app/resources/opencode-cli/opencode',
    home: os.homedir(),
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  }), false);
});
