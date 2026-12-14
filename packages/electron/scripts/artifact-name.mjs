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

export const readAppIdentity = (env = process.env) => {
  const brand = readBrandProfile(env);
  return {
    productName: brand.productName,
    appId: brand.appId,
    appBundle: `${brand.productName}.app`,
    windowsExecutable: `${brand.productName}.exe`,
  };
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [first, second, third, fourth] = process.argv.slice(2);
  if (first === 'identity') {
    console.log(JSON.stringify(readAppIdentity()));
    process.exit(0);
  }
  if (first === 'product-name' || first === 'app-id' || first === 'app-bundle' || first === 'windows-executable' || first === 'build-flavor') {
    const identity = readAppIdentity();
    const values = {
      'product-name': identity.productName,
      'app-id': identity.appId,
      'app-bundle': identity.appBundle,
      'windows-executable': identity.windowsExecutable,
      'build-flavor': resolveBuildFlavor({ env: process.env, packageDir }),
    };
    console.log(values[first]);
    process.exit(0);
  }
  const [platform, arch, ext, version] = [first, second, third, fourth];
  if (!platform || !arch || !ext) {
    console.error('Usage: node ./scripts/artifact-name.mjs <platform> <arch> <ext> [version] | identity | product-name | app-id | app-bundle | windows-executable');
    process.exit(1);
  }
  console.log(buildArtifactName({ platform, arch, ext, ...(version ? { version } : {}) }));
}
