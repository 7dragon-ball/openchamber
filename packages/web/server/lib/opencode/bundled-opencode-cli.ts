import fs from 'node:fs';
import path from 'node:path';

const canonicalPath = (candidate: string): string => {
  try {
    return fs.realpathSync.native(candidate.trim());
  } catch {
    return path.resolve(candidate.trim());
  }
};

export const resolveBundledOpenCodeCliPath = (
  resourcesPath: string | undefined,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string | null => {
  const executable = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const directory = env.OPENCHAMBER_BUNDLED_OPENCODE_CLI_DIR?.trim()
    || (resourcesPath ? path.join(resourcesPath, 'opencode-cli') : '');
  return directory ? path.join(directory, executable) : null;
};

export const isBundledOpenCodeCliPath = (
  candidate: string | null | undefined,
  resourcesPath: string | undefined,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean => {
  if (!candidate?.trim()) return false;
  const bundled = resolveBundledOpenCodeCliPath(resourcesPath, platform, env);
  return bundled !== null && canonicalPath(candidate) === canonicalPath(bundled);
};
