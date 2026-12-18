const PLATFORM_ALIASES = new Map([
  ['darwin', 'darwin'],
  ['mac', 'darwin'],
  ['macos', 'darwin'],
  ['win32', 'win32'],
  ['win', 'win32'],
  ['windows', 'win32'],
  ['linux', 'linux'],
]);

const PLATFORM_FLAGS = new Map([
  ['--mac', 'darwin'],
  ['--win', 'win32'],
  ['--linux', 'linux'],
]);

export const normalizeTargetPlatform = (value, source = 'target platform') => {
  const normalized = PLATFORM_ALIASES.get(String(value || '').trim().toLowerCase());
  if (!normalized) {
    throw new Error(
      `Unsupported ${source} ${JSON.stringify(value)}. Supported platforms: darwin, win32, linux.`,
    );
  }
  return normalized;
};

export const readElectronBuilderPlatform = (args = []) => {
  const requested = new Set();
  for (const argument of args) {
    const platform = PLATFORM_FLAGS.get(argument);
    if (platform) requested.add(platform);
  }
  if (requested.size > 1) {
    throw new Error(`Exactly one Electron target platform is required, got: ${[...requested].join(', ')}.`);
  }
  return requested.size === 1 ? [...requested][0] : null;
};

export const resolveTargetPlatform = ({
  platform = process.platform,
  environment = process.env,
  builderArgs = [],
} = {}) => {
  const requestedValues = [
    environment.OPENCHAMBER_TARGET_PLATFORM,
    readElectronBuilderPlatform(builderArgs),
  ].filter(Boolean);
  const requestedPlatforms = new Set(
    requestedValues.map((value) => normalizeTargetPlatform(value, 'target platform')),
  );
  if (requestedPlatforms.size > 1) {
    throw new Error(`Conflicting target platforms: ${requestedValues.join(', ')}.`);
  }
  return normalizeTargetPlatform(requestedPlatforms.size === 1 ? [...requestedPlatforms][0] : platform);
};
