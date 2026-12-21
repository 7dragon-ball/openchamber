import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canaryBuildConfig } from './canary-build-config.mjs';
import { resolveBuildFlavor } from './build-flavor.mjs';
import { readBrandProfile } from '../brand.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';
import { resolveTargetPlatform } from './target-platform.mjs';

const env = { ...process.env };
const builderArgs = process.argv.slice(2);
const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(scriptsDir, '..');
const targetPlatform = resolveTargetPlatform({ environment: env, builderArgs });

env.MADUODUO_BUILD_FLAVOR = resolveBuildFlavor({ env, packageDir });
const brand = readBrandProfile(env);
console.log(`[electron] Packaging ${brand.productName} (${env.MADUODUO_BUILD_FLAVOR} build).`);

{
  const releaseConfig = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8')).build;
  const config = env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary' ? canaryBuildConfig(releaseConfig) : releaseConfig;
  console.log(env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary'
    ? '[electron] building Canary: the release app with the Canary icons'
    : '[electron] building the stable app');
  config.appId = brand.appId;
  config.productName = brand.productName;
  config.artifactName = `${brand.productName}-\${version}-${env.MADUODUO_BUILD_FLAVOR}-\${arch}.\${ext}`;
  for (const platform of ['mac', 'win', 'linux']) {
    config[platform].artifactName = `${brand.productName}-\${version}-${env.MADUODUO_BUILD_FLAVOR}-${platform}-\${arch}.\${ext}`;
  }
  config.dmg.title = `${brand.productName} \${version}`;
  config.linux.vendor = brand.productName;
  config.linux.synopsis = `Desktop runtime for ${brand.productName}`;
  config.linux.desktop.entry.Name = brand.productName;
  config.linux.desktop.entry.Comment = `Desktop runtime for ${brand.productName}`;
  const brandResource = path.relative(packageDir, brand.file).split(path.sep).join('/');
  config.extraResources.push({ from: brandResource, to: 'brand.json' });
  const speechPlatform = { darwin: 'darwin', win32: 'win', linux: 'linux' }[targetPlatform];
  if (speechPlatform) {
    for (const prefix of ['sherpa-onnx', 'piper-phonemize']) {
      for (const platformName of ['darwin', 'linux', 'win'].filter((name) => name !== speechPlatform)) {
        config.files.push(`!**/node_modules/${prefix}-${platformName}-*{,/**}`);
      }
    }
  }
  config.files = config.files.map((pattern) => pattern.replaceAll('${platform}', targetPlatform));
  const configPath = path.join(packageDir, '.cache', 'maduoduo-builder-config.json');
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  builderArgs.unshift('--config', configPath);
}

// afterPack copies the compiled macOS icon catalog from resources; it only
// exists when this runs on a machine with Xcode, so compile it here instead of
// leaving the step to whoever packages by hand.
if (targetPlatform === 'darwin' && env.OPENCHAMBER_DESKTOP_CHANNEL !== 'canary') {
  execFileSync(process.execPath, [path.join(scriptsDir, 'generate-macos-icon-assets.cjs')], { env, stdio: 'inherit' });
}
const targetArchitecture = resolveTargetArchitecture({ environment: env, builderArgs });

if (targetPlatform === 'win32' && !env.CSC_LINK && !env.WINDOWS_CSC_LINK) {
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  console.log('[electron] Windows code signing disabled; building unsigned installer.');
}

const bunBinaryCandidates = [
  process.env.npm_execpath,
  process.env.BUN_INSTALL ? path.join(process.env.BUN_INSTALL, 'bin', process.platform === 'win32' ? 'bun.exe' : 'bun') : null,
  process.platform === 'win32' ? 'bun.exe' : 'bun',
].filter(Boolean);

const bunBinary = bunBinaryCandidates.find((candidate) => {
  if (path.basename(candidate).toLowerCase().startsWith('bun')) {
    return candidate === 'bun' || candidate === 'bun.exe' || fs.existsSync(candidate);
  }
  return false;
}) || (process.platform === 'win32' ? 'bun.exe' : 'bun');

if (targetPlatform !== process.platform && !builderArgs.some((argument) => (
  argument === '--mac' || argument === '--win' || argument === '--linux'
))) {
  builderArgs.push({ darwin: '--mac', win32: '--win', linux: '--linux' }[targetPlatform]);
}

const hasArchArgument = builderArgs.some((argument) => (
  argument === '--x64' || argument === '--arm64' || argument === '--arch' || argument.startsWith('--arch=')
));
if (!hasArchArgument && (
  process.platform === 'linux'
  || targetPlatform !== process.platform
  || targetArchitecture.electronBuilder !== process.arch
  || env.OPENCHAMBER_TARGET_ARCH
  || env.ELECTRON_BUILDER_ARCH
)) {
  builderArgs.push(`--${targetArchitecture.electronBuilder}`);
}

const child = spawn(bunBinary, ['x', 'electron-builder', ...builderArgs], {
  env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

child.on('error', (error) => {
  console.error('[electron] failed to start electron-builder:', error);
  process.exit(1);
});
