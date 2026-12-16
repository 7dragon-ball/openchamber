import fs from 'node:fs';
import path from 'node:path';

export const MADUODUO_BUILD_PROFILE_IDS = ['internal', 'customer', 'channel'];

export const DEFAULT_MADUODUO_BUILD_PROFILE_ID = 'internal';

export const isMaduoduoBuildProfileId = (value) => (
  MADUODUO_BUILD_PROFILE_IDS.includes(String(value || '').trim())
);

export const resolveMaduoduoBuildProfileId = (value) => (
  isMaduoduoBuildProfileId(value) ? String(value).trim() : DEFAULT_MADUODUO_BUILD_PROFILE_ID
);

export const readMaduoduoBuildProfileId = ({
  webDistDir,
  isPackaged = true,
  env = process.env,
  readFile = fs.readFileSync,
} = {}) => {
  const envProfile = String(env.MADUODUO_BUILD_PROFILE || '').trim();
  if (isMaduoduoBuildProfileId(envProfile)) return envProfile;
  if (!isPackaged || !webDistDir) return DEFAULT_MADUODUO_BUILD_PROFILE_ID;
  try {
    const profile = JSON.parse(readFile(path.join(webDistDir, 'build-profile.json'), 'utf8'));
    return resolveMaduoduoBuildProfileId(profile?.id);
  } catch {
    return DEFAULT_MADUODUO_BUILD_PROFILE_ID;
  }
};

export const readMaduoduoBuildProfileIdStrict = ({
  webDistDir,
  isPackaged = true,
  env = process.env,
  readFile = fs.readFileSync,
} = {}) => {
  const envProfile = String(env.MADUODUO_BUILD_PROFILE || '').trim();
  if (isMaduoduoBuildProfileId(envProfile)) return envProfile;
  if (!isPackaged || !webDistDir) return DEFAULT_MADUODUO_BUILD_PROFILE_ID;
  const profilePath = path.join(webDistDir, 'build-profile.json');
  let profile;
  try {
    profile = JSON.parse(readFile(profilePath, 'utf8'));
  } catch (error) {
    throw new Error(`Packaged app cannot read ${profilePath}; refusing to guess the update feed (${error.message})`);
  }
  const id = String(profile?.id || '').trim();
  if (!isMaduoduoBuildProfileId(id)) {
    throw new Error(`Invalid build profile id "${id}" in ${profilePath}; refusing to guess the update feed`);
  }
  return id;
};
