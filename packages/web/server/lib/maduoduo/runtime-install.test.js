import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  installBundledMaduoduoRuntime,
  resolveMaduoduoRuntimePaths,
} from './runtime-install.js';

const roots = [];
const quietLogger = { warn: () => {} };

const makeWorkspace = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-runtime-install-'));
  roots.push(root);
  const home = path.join(root, 'home');
  const resourcesPath = path.join(root, 'resources');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(resourcesPath, 'opencode-cli'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode'), 'bundled-cli', 'utf8');
  fs.writeFileSync(path.join(resourcesPath, 'opencode-cli', 'opencode.exe'), 'bundled-cli-win', 'utf8');
  fs.mkdirSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'maduoduo-runtime', 'skills', 'sample-skill', 'SKILL.md'), '# sample\n', 'utf8');
  return { root, home, resourcesPath, env: {} };
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('Maduoduo runtime install', () => {
  test('resolves settings and state paths', () => {
    const paths = resolveMaduoduoRuntimePaths({ home: '/tmp/home', env: {} });
    expect(paths.openchamberSettings).toBe('/tmp/home/.config/openchamber/settings.json');
    expect(paths.runtimeState).toBe('/tmp/home/.config/openchamber/maduoduo-runtime-state.json');

    const overridden = resolveMaduoduoRuntimePaths({
      home: '/tmp/home',
      env: { OPENCHAMBER_DATA_DIR: '/tmp/oc-data' },
    });
    expect(overridden.openchamberSettings).toBe('/tmp/oc-data/settings.json');
    expect(overridden.runtimeState).toBe('/tmp/oc-data/maduoduo-runtime-state.json');
  });

  test('runs the bundled macOS OpenCode in place and persists it in settings', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const settingsPath = path.join(home, '.config', 'openchamber', 'settings.json');
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify({ lightThemeId: 'keep-me' }), 'utf8');

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });

    const bundledBinary = path.join(resourcesPath, 'opencode-cli', 'opencode');
    expect(result.opencodeBinary).toBe(bundledBinary);
    expect(fs.readFileSync(bundledBinary, 'utf8')).toBe('bundled-cli');
    expect(fs.existsSync(path.join(home, '.local', 'bin', 'opencode'))).toBe(false);
    expect(fs.existsSync(path.join(home, '.local', 'bin', 'maduoduo'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(result.paths.openchamberSettings, 'utf8'))).toMatchObject({
      lightThemeId: 'keep-me',
      opencodeBinary: bundledBinary,
    });
    const state = JSON.parse(fs.readFileSync(path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json'), 'utf8'));
    expect(state.opencodeRuntimeVersion).toBeUndefined();
    expect(result.skills).toMatchObject({ status: 'installed', installed: ['sample-skill'], complete: true });
    expect(state.installedSkillsSignature).toBe(result.skills.signature);
    expect(fs.existsSync(path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md'))).toBe(true);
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
    expect(fs.readdirSync(path.join(resourcesPath, 'opencode-cli')).sort()).toEqual(['opencode', 'opencode.exe']);
    for (const [command] of commands) {
      expect(command).toBe('schtasks.exe');
    }
    expect(JSON.parse(fs.readFileSync(result.paths.openchamberSettings, 'utf8'))).toMatchObject({
      opencodeBinary: bundledBinary,
    });
  });

  test('throws when the bundled OpenCode binary is missing', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    fs.rmSync(path.join(resourcesPath, 'opencode-cli', 'opencode'));

    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger }))
      .toThrow('Bundled OpenCode CLI not found');
  });

  test('keeps the previous skills signature when a bundled skill conflicts', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const targetSkill = path.join(home, '.agents', 'skills', 'sample-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(targetSkill), { recursive: true });
    fs.writeFileSync(targetSkill, '# user-modified\n', 'utf8');
    const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ installedSkillsSignature: 'previous-signature' }), 'utf8');

    const result = installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, logger: quietLogger });

    expect(result.skills).toMatchObject({ status: 'partial', installed: [], conflicts: ['sample-skill'], complete: false });
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state).toMatchObject({ installedSkillsSignature: 'previous-signature' });
    expect(fs.readFileSync(targetSkill, 'utf8')).toBe('# user-modified\n');
  });

  test('aborts before configuring anything when a legacy service cannot be stopped', () => {
    const { home, resourcesPath, env } = makeWorkspace();
    const launchDir = path.join(home, 'Library', 'LaunchAgents');
    fs.mkdirSync(launchDir, { recursive: true });
    fs.writeFileSync(path.join(launchDir, 'com.maduoduo.opencode-server.plist'), '<plist/>', 'utf8');
    const runCommand = (command, args) => ({ status: args[0] === 'print' ? 0 : 1 });

    expect(() => installBundledMaduoduoRuntime({ resourcesPath, platform: 'darwin', home, env, runCommand, logger: quietLogger }))
      .toThrow('Legacy Maduoduo LaunchAgent is still loaded: com.maduoduo.opencode-server');
    expect(fs.existsSync(path.join(home, '.config', 'openchamber', 'settings.json'))).toBe(false);
  });

  test('skips Windows service cleanup once the marker is recorded', () => {
    const { home, resourcesPath } = makeWorkspace();
    const statePath = path.join(home, '.config', 'openchamber', 'maduoduo-runtime-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({ windowsServiceMigrationVersion: 1 }), 'utf8');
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
