import fs from 'node:fs';
import path from 'node:path';

export const BUILD_FLAVORS = ['internal', 'customer', 'channel'];
export const DEFAULT_BUILD_FLAVOR = 'internal';

// The flavor comes from the build profile, not from the environment: a release
// is always packaged from one of the profiles under `build-profiles/`, and the
// profile id is what the artifact name, the update feed and the license tier
// all key off.
export const resolveBuildFlavor = ({ env = process.env, packageDir }) => {
  const profilePath = env.MADUODUO_BUILD_CONFIG
    ? path.resolve(packageDir, '..', '..', env.MADUODUO_BUILD_CONFIG)
    : path.join(packageDir, 'build-profiles', `${DEFAULT_BUILD_FLAVOR}.json`);

  let profile;
  try {
    profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read build profile ${profilePath}: ${error.message}`);
  }

  const id = String(profile?.id || '').trim();
  if (!BUILD_FLAVORS.includes(id)) {
    throw new Error(`Invalid build profile ${profilePath}: id "${id}" is not one of ${BUILD_FLAVORS.join('/')}`);
  }
  return id;
};
