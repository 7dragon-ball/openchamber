import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  cleanupLegacyMaduoduoWrapper,
  installBundledMaduoduoRuntime,
  resolveMaduoduoRuntimePaths,
} from './runtime-install.js';

const roots = [];
const quietLogger = { warn: () => {} };

const makeWorkspace = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-runtime-install-'));
  roots.push(root);
  const home = path.join(root, 'home');
  const dataHome = path.join(root, 'data');
  const resourcesPath = path.join(root, 'resources');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'opencode-cli'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode'), 'bundled-cli', 'utf8');
  fs.chmodSync(path.join(resourcesPath, 'opencode-cli', 'opencode'), 0o755);
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode.exe'), 'bundled-cli-win', 'utf8');
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'manifest.json'), JSON.stringify({ version: '2.4.3' }), 'utf8');
  fs.mkdirSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill', 'SKILL.md'), '# sample\n', 'utf8');
  return { root, home, dataHome, resourcesPath, env: { XDG_DATA_HOME: dataHome } };
};

const writeDatabase = (dataHome) => {
  const dataDir = path.join(dataHome, 'opencode');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'opencode.db'), 'db', 'utf8');
  fs.writeFileSync(path.join(dataDir, 'opencode.db-wal'), 'wal', 'utf8');
  fs.writeFileSync(path.join(dataDir, 'opencode.db-shm'), 'shm', 'utf8');
};

const writeState = (home, state) => {
  const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state), 'utf8');
  return statePath;
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('Maduoduo runtime install', () => {
  test('resolves data and state paths', () => {
    const paths = resolveMaduoduoRuntimePaths({ home: '/tmp/home', env: {} });
    expect(paths.opencodeDataPath).toBe('/tmp/home/.local/share/opencode/opencode.db');
    expect(paths.runtimeState).toBe('/tmp/home/.config/openchamber/maduoduo-runtime-state.json');

    const overridden = resolveMaduoduoRuntimePaths({
      home: '/tmp/home',
      env: { OPENCHAMBER_DATA_DIR: '/tmp/oc-data', XDG_DATA_HOME: '/tmp/data' },
    });
    expect(overridden.opencodeDataPath).toBe('/tmp/data/opencode/opencode.db');
    expect(overridden.runtimeState).toBe('/tmp/oc-data/maduoduo-runtime-state.json');
  });

  test('runs the bundled macOS OpenCode in place without touching malformed settings or user files', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const settingsPath = path.join(home, '.config', 'openchamber', 'settings.json');
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, '{broken', 'utf8');
    const userBinary = path.join(home, '.local', 'bin', 'opencode');
    fs.mkdirSync(path.dirname(userBinary), { recursive: true });
    fs.writeFileSync(userBinary, 'user-cli', 'utf8');

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });
    cleanupLegacyMaduoduoWrapper({ platform: 'darwin', home, env, logger: quietLogger });

    const bundledBinary = path.join(resourcesPath, 'opencode-cli', 'opencode');
    expect(result.opencodeBinary).toBe(bundledBinary);
    expect(result).toMatchObject({ bundledVersion: '2.4.3', previousVersion: null, databaseBackupDir: null });
    expect(fs.readFileSync(bundledBinary, 'utf8')).toBe('bundled-cli');
    expect(fs.readFileSync(userBinary, 'utf8')).toBe('user-cli');
    expect(fs.existsSync(path.join(home, '.local', 'bin', 'maduoduo'))).toBe(false);
    expect(fs.readFileSync(settingsPath, 'utf8')).toBe('{broken');
    const state = JSON.parse(fs.readFileSync(path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json'), 'utf8'));
    expect(state).toMatchObject({ opencodeRuntimeVersion: '2.4.3', legacyUserDeploymentCleaned: true });
    expect(result.skills).toMatchObject({ status: 'installed', installed: ['sample-skill'], complete: true });
    expect(state.installedSkillsSignature).toBe(result.skills.signature);
    expect(fs.existsSync(path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md'))).toBe(true);
  });

  test('backups the database and removes legacy user deployment when the bundled version changes', () => {
    const { home, dataHome, resourcesPath, env } = makeWorkspace();
    writeDatabase(dataHome);
    writeState(home, { opencodeRuntimeVersion: '1.17.20' });
    const legacyBinary = path.join(home, '.local', 'bin', 'opencode');
    const legacyWrapper = path.join(home, '.local', 'bin', 'maduoduo');
    fs.mkdirSync(path.dirname(legacyBinary), { recursive: true });
    fs.writeFileSync(legacyBinary, 'legacy-cli', 'utf8');
    fs.writeFileSync(legacyWrapper, '#!/usr/bin/env bash\nexec "$(dirname "$0")/opencode" "$@"\n', 'utf8');

    const result = installBundledMaduoduoRuntime({
      resourcesPath,
      platform: 'darwin',
      home,
      env,
      now: () => Date.UTC(2026, 11, 9, 12, 0, 0),
      logger: quietLogger,
    });

    cleanupLegacyMaduoduoWrapper({ platform: 'darwin', home, env, logger: quietLogger });
    expect(result).toMatchObject({ bundledVersion: '2.4.3', previousVersion: '1.17.20' });
    expect(result.databaseBackupDir).toBe(path.join(dataHome, 'opencode', 'backups', 'maduoduo-before-2.4.3-2026-12-09T12-00-00-000Z'));
    expect(fs.readdirSync(result.databaseBackupDir).sort()).toEqual(['opencode.db', 'opencode.db-shm', 'opencode.db-wal']);
    expect(fs.existsSync(legacyBinary)).toBe(true);
    expect(fs.existsSync(legacyWrapper)).toBe(false);
    const state = JSON.parse(fs.readFileSync(result.paths.runtimeState, 'utf8'));
    expect(state).toMatchObject({ opencodeRuntimeVersion: '2.4.3', legacyUserDeploymentCleaned: true });
  });

  test('keeps a user-modified legacy wrapper and marks cleanup complete', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    writeState(home, { opencodeRuntimeVersion: '1.17.20' });
    const legacyWrapper = path.join(home, '.local', 'bin', 'maduoduo');
    fs.mkdirSync(path.dirname(legacyWrapper), { recursive: true });
    fs.writeFileSync(legacyWrapper, '#!/bin/sh\necho custom\n', 'utf8');

    installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });
    cleanupLegacyMaduoduoWrapper({ platform: 'darwin', home, env, logger: quietLogger });

    expect(fs.readFileSync(legacyWrapper, 'utf8')).toBe('#!/bin/sh\necho custom\n');
    const state = JSON.parse(fs.readFileSync(path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json'), 'utf8'));
    expect(state.legacyUserDeploymentCleaned).toBe(true);
  });

  test('does not mark legacy cleanup complete when wrapper removal fails', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    writeState(home, { opencodeRuntimeVersion: '1.17.20' });
    const legacyWrapper = path.join(home, '.local', 'bin', 'maduoduo');
    fs.mkdirSync(legacyWrapper, { recursive: true });

    installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });
    const cleaned = cleanupLegacyMaduoduoWrapper({ platform: 'darwin', home, env, logger: quietLogger });

    expect(cleaned).toBe(false);
    const state = JSON.parse(fs.readFileSync(path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json'), 'utf8'));
    expect(state.legacyUserDeploymentCleaned).not.toBe(true);
  });

  test('does not delete a user binary on later launches after legacy cleanup ran', () => {
    const { home, dataHome, resourcesPath, env } = makeWorkspace();
    writeDatabase(dataHome);
    writeState(home, { opencodeRuntimeVersion: '2.4.3', legacyUserDeploymentCleaned: true });
    const userBinary = path.join(home, '.local', 'bin', 'opencode');
    fs.mkdirSync(path.dirname(userBinary), { recursive: true });
    fs.writeFileSync(userBinary, 'user-cli', 'utf8');

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });

    expect(result.databaseBackupDir).toBe(null);
    expect(fs.readFileSync(userBinary, 'utf8')).toBe('user-cli');
  });

  test('runs the bundled Windows OpenCode in place without user-directory deployment', () => {
    const { root, home, resourcesPath, env } = makeWorkspace();
    const localAppData = path.join(root, 'local-app-data');
    const commands = [];
    const runCommand = (command, args) => {
      commands.push([command, args]);
      return { status: 1, stdout: '', stderr: '' };
    };

    const result = installBundledMaduoduoRuntime({
      resourcesPath,
      platform: 'win32',
      home,
      env: { ...env, LOCALAPPDATA: localAppData },
      runCommand,
      logger: quietLogger,
    });

    const bundledBinary = path.join(resourcesPath, 'opencode-cli', 'opencode.exe');
    expect(result.opencodeBinary).toBe(bundledBinary);
    expect(fs.existsSync(path.join(localAppData, 'Programs', 'opencode'))).toBe(false);
    expect(fs.readdirSync(path.join(resourcesPath, 'opencode-cli')).sort()).toEqual(['manifest.json', 'opencode', 'opencode.exe']);
    for (const [command] of commands) {
      expect(command).toBe('schtasks.exe');
    }
  });

  test('throws when the bundled OpenCode binary is not executable', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    fs.chmodSync(path.join(resourcesPath, 'opencode-cli', 'opencode'), 0o644);
    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger }))
      .toThrow('Bundled OpenCode CLI is not executable');
  });

  test('throws when the bundled OpenCode binary or manifest is missing', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    fs.rmSync(path.join(resourcesPath, 'opencode-cli', 'opencode'));
    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger }))
      .toThrow('Bundled OpenCode CLI not found');

    const second = makeWorkspace();
    fs.rmSync(path.join(second.resourcesPath, 'opencode-cli', 'manifest.json'));
    expect(() => installBundledMaduoduoRuntime({
      resourcesPath: second.resourcesPath,
      platform: 'darwin',
      home: second.home,
      env: second.env,
      logger: quietLogger,
    })).toThrow('Bundled OpenCode CLI manifest not found');
  });

  test('keeps the previous skills signature when a bundled skill conflicts', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const targetSkill = path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(targetSkill), { recursive: true });
    fs.writeFileSync(targetSkill, '# user-modified\n', 'utf8');
    const statePath = writeState(home, { installedSkillsSignature: 'previous-signature' });

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });

    expect(result.skills).toMatchObject({ status: 'partial', installed: [], conflicts: ['sample-skill'], complete: false });
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state).toMatchObject({ installedSkillsSignature: 'previous-signature' });
    expect(fs.readFileSync(targetSkill, 'utf8')).toBe('# user-modified\n');
  });

  test('aborts before configuring anything when a legacy service cannot be stopped', () => {
    const { home, dataHome, resourcesPath, env } = makeWorkspace();
    writeDatabase(dataHome);
    writeState(home, { opencodeRuntimeVersion: '1.17.20' });
    const launchDir = path.join(home, 'Library', 'LaunchAgents');
    fs.mkdirSync(launchDir, { recursive: true });
    fs.writeFileSync(path.join(launchDir, 'com.maduoduo.opencode-server.plist'), '<plist/>', 'utf8');
    const runCommand = (command, args) => ({ status: args[0] === 'print' ? 0 : 1 });

    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, runCommand, logger: quietLogger }))
      .toThrow('Legacy Maduoduo LaunchAgent is still loaded: com.maduoduo.opencode-server');
    expect(fs.existsSync(path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md'))).toBe(false);
    expect(fs.existsSync(path.join(dataHome, 'opencode', 'backups'))).toBe(false);
  });

  test('skips Windows service cleanup once the marker is recorded', () => {
    const { home, resourcesPath } = makeWorkspace();
    writeState(home, { windowsServiceMigrationVersion: 1 });
    const runCommand = () => {
      throw new Error('schtasks must not run after the Windows migration marker is written');
    };

    const result = installBundledMaduoduoRuntime({
      resourcesPath,
      platform: 'win32',
      home,
      env: {},
      runCommand,
      logger: quietLogger,
    });

    expect(result.legacyServices).toEqual({ platform: 'win32', migrated: false, entries: [] });
    expect(result.opencodeBinary).toBe(path.join(resourcesPath, 'opencode-cli', 'opencode.exe'));
    expect(fs.readFileSync(result.opencodeBinary, 'utf8')).toBe('bundled-cli-win');
  });
});
