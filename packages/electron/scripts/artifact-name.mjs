#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readBrandProfile } from '../brand.mjs';
import { resolveBuildFlavor } from './build-flavor.mjs';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const readPackageVersion = () => JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8')).version;

// electron-builder artifact names all follow <productName>-<version>-<flavor>-<platform>-<arch>.<ext>;
// release tooling derives the same name instead of assuming upstream's OpenChamber-* pattern.
export const buildArtifactName = ({ platform, arch, ext, version = process.env.MADUODUO_ARTIFACT_VERSION || readPackageVersion(), env = process.env }) => {
  const brand = readBrandProfile(env);
  const flavor = resolveBuildFlavor({ env, packageDir });
  return `${brand.productName}-${version}-${flavor}-${platform}-${arch}.${ext}`;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [platform, arch, ext, version] = process.argv.slice(2);
  if (!platform || !arch || !ext) {
    console.error('Usage: node ./scripts/artifact-name.mjs <platform> <arch> <ext> [version]');
    process.exit(1);
  }
  console.log(buildArtifactName({ platform, arch, ext, ...(version ? { version } : {}) }));
}
