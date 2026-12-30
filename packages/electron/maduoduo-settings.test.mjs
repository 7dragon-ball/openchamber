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

test('persists the bundled binary when settings has no opencodeBinary', async () => {
  let mutated = null;
  const result = await persistMaduoduoOpenCodeBinary({
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readSettingsRoot: () => ({ lightThemeId: 'dark' }),
    mutateSettingsRoot: async (mutator) => {
      mutated = { lightThemeId: 'dark' };
      mutator(mutated);
    },
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  });
  assert.equal(result, true);
  assert.deepEqual(mutated, { lightThemeId: 'dark', opencodeBinary: '/app/resources/opencode-cli/opencode' });
});

test('replaces the legacy user-directory deployment path', async () => {
  const legacy = resolveLegacyMaduoduoDeploymentPaths({ platform: 'darwin', home: '/home/user', env: {} });
  let mutated = null;
  const result = await persistMaduoduoOpenCodeBinary({
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readSettingsRoot: () => ({ opencodeBinary: legacy.binary }),
    mutateSettingsRoot: async (mutator) => {
      mutated = { opencodeBinary: legacy.binary };
      mutator(mutated);
    },
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  });
  assert.equal(result, true);
  assert.equal(mutated.opencodeBinary, '/app/resources/opencode-cli/opencode');
});

test('preserves a user-configured custom binary and skips writes', async () => {
  let mutated = false;
  const result = await persistMaduoduoOpenCodeBinary({
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readSettingsRoot: () => ({ opencodeBinary: '/custom/bin/opencode' }),
    mutateSettingsRoot: async () => {
      mutated = true;
    },
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  });
  assert.equal(result, false);
  assert.equal(mutated, false);
});

test('does not rewrite when the bundled binary is already configured', async () => {
  let mutated = false;
  const result = await persistMaduoduoOpenCodeBinary({
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readSettingsRoot: () => ({ opencodeBinary: '/app/resources/opencode-cli/opencode' }),
    mutateSettingsRoot: async () => {
      mutated = true;
    },
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: noPolicy,
  });
  assert.equal(result, false);
  assert.equal(mutated, false);
});

test('skips settings writes when the machine policy pins opencodeBinary', async () => {
  let mutated = false;
  const result = await persistMaduoduoOpenCodeBinary({
    bundledBinary: '/app/resources/opencode-cli/opencode',
    readSettingsRoot: () => ({}),
    mutateSettingsRoot: async () => {
      mutated = true;
    },
    home: '/home/user',
    env: {},
    platform: 'darwin',
    readPolicy: pinnedPolicy,
  });
  assert.equal(result, false);
  assert.equal(mutated, false);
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
