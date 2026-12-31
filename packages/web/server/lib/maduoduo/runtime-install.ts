import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { backupOpenCodeDatabase, resolveOpenCodeDatabasePath } from './database-backup.js';
import { stopLegacyMaduoduoServices } from './legacy-services.js';
import {
  installMaduoduoSkills,
  resolveBundledSkillsRoot,
  resolveSkillsInstallRoot,
} from './skills-install.js';
import type { LegacyServiceMigrationResult, RunCommand } from './legacy-services.js';
import type { SkillsInstallResult } from './skills-install.js';

export const WINDOWS_SERVICE_MIGRATION_VERSION = 1;

export interface MaduoduoRuntimePaths {
  opencodeDataDir: string;
  opencodeDataPath: string;
  runtimeState: string;
}

export interface ResolveMaduoduoRuntimePathsOptions {
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export const resolveMaduoduoRuntimePaths = ({
  home = os.homedir(),
  env = process.env,
}: ResolveMaduoduoRuntimePathsOptions = {}): MaduoduoRuntimePaths => {
  const openchamberDir = env.OPENCHAMBER_DATA_DIR?.trim()
    ? path.resolve(env.OPENCHAMBER_DATA_DIR.trim())
    : path.join(home, '.config', 'openchamber');
  const opencodeDataDir = path.join(env.XDG_DATA_HOME?.trim() || path.join(home, '.local', 'share'), 'opencode');

  return {
    opencodeDataDir,
    opencodeDataPath: resolveOpenCodeDatabasePath(env, opencodeDataDir),
    runtimeState: path.join(openchamberDir, 'maduoduo-runtime-state.json'),
  };
};

export interface InstallMaduoduoRuntimeOptions {
  resourcesPath?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  runCommand?: RunCommand;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
}

export interface InstallMaduoduoRuntimeResult {
  paths: MaduoduoRuntimePaths;
  opencodeBinary: string;
  bundledVersion: string;
  previousVersion: string | null;
  databaseBackupDir: string | null;
  legacyServices: LegacyServiceMigrationResult;
  skills: SkillsInstallResult;
}

const recordSchema = z.record(z.string(), z.json());
type JsonRecord = z.infer<typeof recordSchema>;

const manifestSchema = z.object({ version: z.string().min(1) });

const readJsonRecord = (filePath: string): JsonRecord => {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = recordSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const writeJsonAtomic = (filePath: string, value: JsonRecord) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
};

const statFile = (filePath: string) => {
  try {
    const info = fs.statSync(filePath);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
};

const readBundledVersion = (resourcesPath: string): string => {
  const manifestPath = path.join(resourcesPath, 'opencode-cli', 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Bundled OpenCode CLI manifest not found: ${manifestPath}`);
  }
  const parsed = manifestSchema.safeParse(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  if (!parsed.success) {
    throw new Error(`Invalid bundled OpenCode CLI manifest: ${manifestPath}`);
  }
  return parsed.data.version;
};

const legacyDeploymentPaths = ({
  platform,
  home,
  env,
}: {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
}) => {
  const installDir = platform === 'win32'
    ? path.join(env.LOCALAPPDATA?.trim() || path.join(home, 'AppData', 'Local'), 'Programs', 'opencode')
    : path.join(home, '.local', 'bin');
  return {
    binary: path.join(installDir, platform === 'win32' ? 'opencode.exe' : 'opencode'),
    wrapper: path.join(installDir, platform === 'win32' ? 'maduoduo.cmd' : 'maduoduo'),
  };
};

export const cleanupLegacyMaduoduoWrapper = ({
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  logger = console,
}: Pick<InstallMaduoduoRuntimeOptions, 'platform' | 'home' | 'env' | 'logger'> = {}): boolean => {
  const paths = resolveMaduoduoRuntimePaths({ home, env });
  const runtimeState = readJsonRecord(paths.runtimeState);
  const versionResult = z.string().min(1).safeParse(runtimeState.opencodeRuntimeVersion);
  if (!versionResult.success || runtimeState.legacyUserDeploymentCleaned === true) return false;

  const legacy = legacyDeploymentPaths({ platform, home, env });
  const expectedWrapper = platform === 'win32'
    ? '@echo off\r\n"%~dp0opencode.exe" %*\r\n'
    : '#!/usr/bin/env bash\nexec "$(dirname "$0")/opencode" "$@"\n';
  let completed = true;
  if (fs.existsSync(legacy.wrapper)) {
    try {
      const content = fs.readFileSync(legacy.wrapper, 'utf8');
      if (content === expectedWrapper) fs.rmSync(legacy.wrapper, { force: true });
    } catch (error) {
      completed = false;
      logger.warn('[maduoduo] could not clean legacy wrapper:', error instanceof Error ? error.message : String(error));
    }
  }
  if (!completed) return false;

  const nextState = { ...runtimeState, legacyUserDeploymentCleaned: true };
  if (JSON.stringify(nextState) !== JSON.stringify(runtimeState)) {
    try {
      writeJsonAtomic(paths.runtimeState, nextState);
    } catch (error) {
      logger.warn('[maduoduo] could not record legacy wrapper cleanup:', error instanceof Error ? error.message : String(error));
      return false;
    }
  }
  return true;
};

export const installBundledMaduoduoRuntime = ({
  resourcesPath,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  runCommand,
  now = Date.now,
  logger = console,
}: InstallMaduoduoRuntimeOptions = {}): InstallMaduoduoRuntimeResult => {
  if (!resourcesPath) {
    throw new Error('Missing Electron resources path');
  }

  const paths = resolveMaduoduoRuntimePaths({ home, env });
  const runtimeState = readJsonRecord(paths.runtimeState);
  const windowsServicesMigrated = platform === 'win32'
    && runtimeState.windowsServiceMigrationVersion === WINDOWS_SERVICE_MIGRATION_VERSION;
  const legacyServices: LegacyServiceMigrationResult = windowsServicesMigrated
    ? { platform, migrated: false, entries: [] }
    : stopLegacyMaduoduoServices({ platform, home, runCommand, logger });

  const binaryName = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const opencodeBinary = path.join(resourcesPath, 'opencode-cli', binaryName);
  if (statFile(opencodeBinary) === null) {
    throw new Error(`Bundled OpenCode CLI not found: ${opencodeBinary}`);
  }
  if (platform !== 'win32') {
    try {
      fs.accessSync(opencodeBinary, fs.constants.X_OK);
    } catch {
      throw new Error(`Bundled OpenCode CLI is not executable: ${opencodeBinary}`);
    }
  }
  const bundledVersion = readBundledVersion(resourcesPath);
  const previousVersionResult = z.string().min(1).safeParse(runtimeState.opencodeRuntimeVersion);
  const previousVersion = previousVersionResult.success ? previousVersionResult.data : null;

  let databaseBackupDir: string | null = null;
  if (previousVersion !== null && previousVersion !== bundledVersion) {
    databaseBackupDir = backupOpenCodeDatabase({
      dataDir: paths.opencodeDataDir,
      dbPath: paths.opencodeDataPath,
      version: bundledVersion,
      now,
    }).backupDir;
  }

  const skills = installMaduoduoSkills({
    sourceRoot: resolveBundledSkillsRoot(resourcesPath),
    targetRoot: resolveSkillsInstallRoot(home),
    installedSignature: runtimeState.installedSkillsSignature,
    logger,
  });

  const nextRuntimeState: JsonRecord = {
    ...runtimeState,
    opencodeRuntimeVersion: bundledVersion,
  };
  if (skills.complete) nextRuntimeState.installedSkillsSignature = skills.signature;
  const windowsState = platform === 'win32' && !windowsServicesMigrated
    ? { ...nextRuntimeState, windowsServiceMigrationVersion: WINDOWS_SERVICE_MIGRATION_VERSION }
    : nextRuntimeState;
  if (JSON.stringify(windowsState) !== JSON.stringify(runtimeState)) {
    writeJsonAtomic(paths.runtimeState, windowsState);
  }

  return {
    paths,
    opencodeBinary,
    bundledVersion,
    previousVersion,
    databaseBackupDir,
    legacyServices,
    skills,
  };
};
