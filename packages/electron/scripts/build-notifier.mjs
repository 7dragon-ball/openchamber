import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTargetArchitecture } from './target-architecture.mjs';
import { resolveTargetPlatform } from './target-platform.mjs';
import { readBinaryArchitecture } from './binary-architecture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'native', 'notifier');
const staged = path.join(root, 'resources', 'notifier');

const RUST_TARGETS = {
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  linux: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' },
};

const CROSS_RUST_TARGETS = {
  win32: { x64: 'x86_64-pc-windows-gnu' },
  linux: { x64: 'x86_64-unknown-linux-musl', arm64: 'aarch64-unknown-linux-musl' },
};

const CROSS_LINKERS = {
  'x86_64-pc-windows-gnu': { binary: 'x86_64-w64-mingw32-gcc', hint: 'brew install mingw-w64' },
};

const findRustLld = () => {
  const sysroot = spawnSync('rustc', ['--print', 'sysroot'], { encoding: 'utf8' });
  const version = spawnSync('rustc', ['-vV'], { encoding: 'utf8' });
  if (sysroot.status !== 0 || version.status !== 0) return null;
  const host = /^host: (.+)$/m.exec(version.stdout)?.[1];
  if (!host) return null;
  const candidate = path.join(sysroot.stdout.trim(), 'lib', 'rustlib', host, 'bin', 'rust-lld');
  return fs.existsSync(candidate) ? candidate : null;
};

const targetPlatform = resolveTargetPlatform();
const targetArch = resolveTargetArchitecture().node;

const macSources = path.join(root, 'native', 'notifier-macos', 'Sources', 'main.swift');
const macStaged = path.join(root, 'resources', 'notifier-macos');
export const MAC_NOTIFIER_APP = 'OpenChamber Notifications.app';
const MAC_SWIFT_TARGETS = { x64: 'x86_64-apple-macos12.0', arm64: 'arm64-apple-macos12.0' };

fs.rmSync(staged, { recursive: true, force: true });
fs.mkdirSync(staged, { recursive: true });

const buildMacNotifier = () => {
  const target = MAC_SWIFT_TARGETS[targetArch];
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const contents = path.join(macStaged, MAC_NOTIFIER_APP, 'Contents');
  fs.rmSync(macStaged, { recursive: true, force: true });
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  const executable = path.join(contents, 'MacOS', 'OpenChamber Notifications');
  const build = spawnSync('xcrun', ['swiftc', '-O', '-target', target, '-framework', 'AppKit', '-framework', 'UserNotifications', '-o', executable, macSources], { stdio: 'inherit' });
  if (build.error || build.status !== 0) {
    console.error(`[notifier] swiftc for ${target} failed${build.error ? `: ${build.error.message}` : ''}; install the Xcode command line tools to package the desktop app`);
    process.exit(1);
  }
  const icons = process.env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary' ? 'icons-canary' : 'icons';
  fs.copyFileSync(path.join(root, 'resources', icons, 'icon.icns'), path.join(contents, 'Resources', 'icon.icns'));
  const plist = {
    CFBundleIdentifier: `${packageJson.build.appId}.notifications`,
    CFBundleName: 'OpenChamber Notifications',
    CFBundleDisplayName: 'OpenChamber',
    CFBundleExecutable: 'OpenChamber Notifications',
    CFBundleIconFile: 'icon.icns',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: packageJson.version,
    CFBundleVersion: packageJson.version,
    LSMinimumSystemVersion: '12.0',
    LSUIElement: true,
  };
  const plistPath = path.join(contents, 'Info.plist');
  fs.writeFileSync(plistPath, JSON.stringify(plist));
  const convert = spawnSync('plutil', ['-convert', 'xml1', plistPath], { stdio: 'inherit' });
  if (convert.status !== 0) process.exit(1);
  console.log(`[notifier] staged resources/notifier-macos/${MAC_NOTIFIER_APP} for ${target}`);
};

if (targetPlatform === 'darwin') {
  if (process.platform !== 'darwin') {
    console.error('[notifier] the macOS notifier can only be built on macOS');
    process.exit(1);
  }
  buildMacNotifier();
  process.exit(0);
}

const isCross = targetPlatform !== process.platform;
const target = (isCross ? CROSS_RUST_TARGETS : RUST_TARGETS)[targetPlatform]?.[targetArch];
if (!target) {
  console.error(`[notifier] no Rust target for ${isCross ? 'cross ' : ''}${targetPlatform}-${targetArch}`);
  process.exit(1);
}
const binary = targetPlatform === 'win32' ? 'openchamber-notifier.exe' : 'openchamber-notifier';
const cargoEnv = { ...process.env };

if (isCross) {
  const targetKey = target.toUpperCase().replace(/-/g, '_');
  if (targetPlatform === 'linux') {
    const rustLld = findRustLld();
    if (!rustLld) {
      console.error('[notifier] cross-building the Linux notifier requires rust-lld from the Rust toolchain');
      process.exit(1);
    }
    cargoEnv[`CARGO_TARGET_${targetKey}_LINKER`] = rustLld;
    cargoEnv.RUSTFLAGS = [cargoEnv.RUSTFLAGS, '-C', 'link-self-contained=yes'].filter(Boolean).join(' ');
  } else {
    const linker = CROSS_LINKERS[target];
    if (!linker) {
      console.error(`[notifier] no cross linker configured for ${target}`);
      process.exit(1);
    }
    const linkerCheck = spawnSync('which', [linker.binary], { encoding: 'utf8' });
    if (linkerCheck.status !== 0) {
      console.error(`[notifier] cross-building the notifier requires ${linker.binary} (${linker.hint})`);
      process.exit(1);
    }
    cargoEnv[`CARGO_TARGET_${targetKey}_LINKER`] = linker.binary;
  }
}

const rustupAdd = spawnSync('rustup', ['target', 'add', target], { stdio: 'inherit' });
if (rustupAdd.error || rustupAdd.status !== 0) {
  console.error(`[notifier] rustup target add ${target} failed${rustupAdd.error ? `: ${rustupAdd.error.message}` : ''}; install Rust (https://rustup.rs) to package the desktop app`);
  process.exit(1);
}
const build = spawnSync('cargo', ['build', '--release', '--locked', '--target', target, '--manifest-path', path.join(crate, 'Cargo.toml')], { stdio: 'inherit', env: cargoEnv });
if (build.error || build.status !== 0) {
  console.error(`[notifier] cargo build for ${target} failed${build.error ? `: ${build.error.message}` : ''}; install Rust (https://rustup.rs) to package the desktop app`);
  process.exit(1);
}
const source = path.join(crate, 'target', target, 'release', binary);
if (!fs.existsSync(source)) {
  console.error(`[notifier] cargo build produced no ${binary} for ${target}: ${source}`);
  process.exit(1);
}
if (targetPlatform !== 'darwin') {
  const actual = readBinaryArchitecture(source, targetPlatform);
  if (actual !== targetArch) {
    console.error(`[notifier] built ${targetPlatform} notifier is ${actual}, expected ${targetArch}: ${source}`);
    process.exit(1);
  }
}
fs.copyFileSync(source, path.join(staged, binary));
console.log(`[notifier] staged resources/notifier/${binary} for ${target}`);
