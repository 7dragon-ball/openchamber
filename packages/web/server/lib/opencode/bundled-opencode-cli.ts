import fs from 'node:fs';
import path from 'node:path';

const canonicalPath = (candidate: string): string => {
  try {
    return fs.realpathSync.native(candidate.trim());
  } catch {
    return path.resolve(candidate.trim());
  }
};

export const isBundledOpenCodeCliPath = (
  candidate: string | null | undefined,
  resourcesPath: string | undefined,
  platform: NodeJS.Platform = process.platform,
): boolean => {
  if (!candidate?.trim()) return false;
  const executable = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const directory = process.env.OPENCHAMBER_BUNDLED_OPENCODE_CLI_DIR?.trim()
    || (resourcesPath ? path.join(resourcesPath, 'opencode-cli') : '');
  if (!directory) return false;
  return canonicalPath(candidate) === canonicalPath(path.join(directory, executable));
};
