import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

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
  openchamberSettings: string;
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

  return {
    openchamberSettings: path.join(openchamberDir, 'settings.json'),
    runtimeState: path.join(openchamberDir, 'maduoduo-runtime-state.json'),
  };
};

export interface InstallMaduoduoRuntimeOptions {
  resourcesPath?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  runCommand?: RunCommand;
  logger?: Pick<Console, 'warn'>;
}

export interface InstallMaduoduoRuntimeResult {
  paths: MaduoduoRuntimePaths;
  opencodeBinary: string;
  legacyServices: LegacyServiceMigrationResult;
  skills: SkillsInstallResult;
}

const recordSchema = z.record(z.string(), z.json());
type JsonRecord = z.infer<typeof recordSchema>;

const readJsonRecord = (filePath: string, strict = false): JsonRecord => {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = recordSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    if (parsed.success) return parsed.data;
    if (strict) throw new Error(`Expected a JSON object: ${filePath}`);
    return {};
  } catch (error) {
    if (strict) throw error;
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

export const installBundledMaduoduoRuntime = ({
  resourcesPath,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  runCommand,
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

  const settings = readJsonRecord(paths.openchamberSettings, true);
  settings.opencodeBinary = opencodeBinary;
  writeJsonAtomic(paths.openchamberSettings, settings);

  const skills = installMaduoduoSkills({
    sourceRoot: resolveBundledSkillsRoot(resourcesPath),
    targetRoot: resolveSkillsInstallRoot(home),
    installedSignature: runtimeState.installedSkillsSignature,
    logger,
  });

  const nextRuntimeState = skills.complete
    ? { ...runtimeState, installedSkillsSignature: skills.signature }
    : runtimeState;
  const windowsState = platform === 'win32' && !windowsServicesMigrated
    ? { ...nextRuntimeState, windowsServiceMigrationVersion: WINDOWS_SERVICE_MIGRATION_VERSION }
    : nextRuntimeState;
  if (JSON.stringify(windowsState) !== JSON.stringify(runtimeState)) {
    writeJsonAtomic(paths.runtimeState, windowsState);
  }

  return {
    paths,
    opencodeBinary,
    legacyServices,
    skills,
  };
};
