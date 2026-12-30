import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { readEnterprisePolicy } from '@openchamber/web/server/lib/enterprise-mode.js';

const settingsSchema = z.object({ opencodeBinary: z.string().optional() });

export const resolveLegacyMaduoduoDeploymentPaths = ({
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
} = {}) => {
  const installDir = platform === 'win32'
    ? path.join(env.LOCALAPPDATA?.trim() || path.join(home, 'AppData', 'Local'), 'Programs', 'opencode')
    : path.join(home, '.local', 'bin');
  return {
    binary: path.join(installDir, platform === 'win32' ? 'opencode.exe' : 'opencode'),
    wrapper: path.join(installDir, platform === 'win32' ? 'maduoduo.cmd' : 'maduoduo'),
  };
};

const samePath = (left, right, platform) => {
  const normalize = (value) => (platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value));
  return normalize(left) === normalize(right);
};

const isBundledCliDeploymentPath = (value) => /(?:^|[\\/])resources[\\/]opencode-cli[\\/]opencode(?:\.exe)?$/i.test(value.trim().replace(/^(["'])(.*)\1$/, '$2'));

export const shouldPersistMaduoduoOpenCodeBinary = ({
  settings,
  bundledBinary,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  readPolicy = readEnterprisePolicy,
}) => {
  if (readPolicy().opencodeBinary) return false;
  const parsed = settingsSchema.safeParse(settings);
  if (!parsed.success) return false;
  const current = (parsed.data.opencodeBinary ?? '').trim();
  if (!current) return true;
  if (samePath(current, bundledBinary, platform)) return false;
  const legacy = resolveLegacyMaduoduoDeploymentPaths({ platform, home, env });
  if (samePath(current, legacy.binary, platform)) return true;
  return isBundledCliDeploymentPath(current) && !samePath(current, bundledBinary, platform);
};

export const persistMaduoduoOpenCodeBinary = async ({
  bundledBinary,
  mutateSettingsRoot,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  readPolicy = readEnterprisePolicy,
}) => {
  let persisted = false;
  await mutateSettingsRoot((root) => {
    const shouldPersist = shouldPersistMaduoduoOpenCodeBinary({
      settings: root,
      bundledBinary,
      platform,
      home,
      env,
      readPolicy,
    });
    if (!shouldPersist) return root;
    root.opencodeBinary = bundledBinary;
    persisted = true;
    return root;
  });
  return persisted;
};
