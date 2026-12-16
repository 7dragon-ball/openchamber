import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import { shouldSyncBrandIdentity, syncBrandIdentityInstructions } from './brand-identity.js';

const roots = [];
const quietLogger = { log: () => {}, warn: () => {} };

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-brand-identity-'));
  roots.push(root);
  return root;
};

const makeConfig = (value) => {
  const root = makeRoot();
  const configPath = path.join(root, 'opencode.json');
  fs.writeFileSync(configPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return { root, configPath, identityPath: path.join(root, 'maduoduo-identity.md') };
};

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('brand identity instructions', () => {
  test('skips only a valid external target but not pinned managed ports or an invalid host', () => {
    expect(shouldSyncBrandIdentity({})).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_HOST: 'http://localhost:4096' })).toBe(false);
    expect(shouldSyncBrandIdentity({ OPENCODE_HOST: '   ' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_HOST: 'not-a-url' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_HOST: 'http://localhost' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_HOST: 'http://localhost:4096/api' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_PORT: '4096' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCHAMBER_OPENCODE_PORT: '4096' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCHAMBER_INTERNAL_PORT: '4096' })).toBe(true);
    expect(shouldSyncBrandIdentity({ OPENCODE_SKIP_START: 'true' })).toBe(false);
    expect(shouldSyncBrandIdentity({ OPENCHAMBER_SKIP_OPENCODE_START: 'true' })).toBe(false);
  });

  test('creates a new config and Chinese identity using the default brand', () => {
    const root = makeRoot();
    const configPath = path.join(root, 'opencode.json');
    const identityPath = path.join(root, 'maduoduo-identity.md');

    const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });

    expect(result).toMatchObject({ synced: true, configChanged: true, identityChanged: true, identityPath });
    expect(readJson(configPath).instructions).toEqual([identityPath]);
    const identity = fs.readFileSync(identityPath, 'utf8');
    expect(identity).toContain('你是码多多');
    expect(identity).toContain('一个帮助用户完成软件工程任务的交互式 CLI 工具');
    expect(identity).toContain('默认使用简体中文');
    expect(identity).toContain('OpenCode 只是你运行的工具');
  });

  test('reads a custom brand from MADUODUO_BRAND_PROFILE', () => {
    const root = makeRoot();
    const configPath = path.join(root, 'opencode.json');
    const identityPath = path.join(root, 'maduoduo-identity.md');
    const previous = process.env.MADUODUO_BRAND_PROFILE;
    process.env.MADUODUO_BRAND_PROFILE = JSON.stringify({ productName: 'Custom', displayNames: { 'zh-CN': '小瑞' } });

    try {
      const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });
      expect(result).toMatchObject({ synced: true, configChanged: true, identityChanged: true });
      expect(fs.readFileSync(identityPath, 'utf8')).toContain('你是小瑞');
    } finally {
      if (previous === undefined) delete process.env.MADUODUO_BRAND_PROFILE;
      else process.env.MADUODUO_BRAND_PROFILE = previous;
    }
  });

  test('writes into an existing opencode.jsonc without creating opencode.json', () => {
    const root = makeRoot();
    const configPath = path.join(root, 'opencode.jsonc');
    const identityPath = path.join(root, 'maduoduo-identity.md');
    fs.writeFileSync(configPath, `{
  // Keep this comment and the existing provider.
  "providers": { "custom": { "name": "custom" } },
  "instructions": ["/tmp/user.md"]
}\n`, 'utf8');

    const result = syncBrandIdentityInstructions({ env: { OPENCODE_CONFIG_DIR: root }, logger: quietLogger });

    expect(result).toMatchObject({ synced: true, configChanged: true, identityChanged: true, identityPath });
    expect(fs.existsSync(path.join(root, 'opencode.json'))).toBe(false);
    const written = fs.readFileSync(configPath, 'utf8');
    expect(written).toContain('Keep this comment and the existing provider.');
    expect(written).toContain('/tmp/user.md');
    expect(written).toContain(identityPath);
    expect(written).toContain('"custom": { "name": "custom" }');
  });

  test('uses the injected env for gate evaluation, brand and config path', () => {
    const root = makeRoot();
    const configPath = path.join(root, 'opencode.json');
    const identityPath = path.join(root, 'maduoduo-identity.md');
    const env = {
      OPENCODE_CONFIG_DIR: root,
      MADUODUO_BRAND_PROFILE: JSON.stringify({ productName: 'Custom', displayNames: { 'zh-CN': '小瑞' } }),
    };

    expect(shouldSyncBrandIdentity(env)).toBe(true);
    const result = syncBrandIdentityInstructions({ env, logger: quietLogger });

    expect(result).toMatchObject({ synced: true, configChanged: true, identityChanged: true, identityPath });
    expect(readJson(configPath).instructions).toEqual([identityPath]);
    expect(fs.readFileSync(identityPath, 'utf8')).toContain('你是小瑞');
  });

  test('preserves providers, user instructions and unknown fields across repeats and brand changes', () => {
    const { configPath, identityPath } = makeConfig({
      model: 'custom/model',
      provider: { legacy: { name: 'legacy' } },
      providers: { custom: { name: 'custom' } },
      instructions: ['/tmp/first.md', '/tmp/second.md'],
      unknown: { keep: true },
    });

    const first = syncBrandIdentityInstructions({ configPath, brandName: '小瑞', logger: quietLogger });
    expect(first).toMatchObject({ synced: true, configChanged: true, identityChanged: true });
    let config = readJson(configPath);
    expect(config.instructions).toEqual(['/tmp/first.md', '/tmp/second.md', identityPath]);
    expect(config.model).toBe('custom/model');
    expect(config.provider).toEqual({ legacy: { name: 'legacy' } });
    expect(config.providers).toEqual({ custom: { name: 'custom' } });
    expect(config.unknown).toEqual({ keep: true });
    expect(fs.readFileSync(identityPath, 'utf8')).toContain('你是小瑞');

    const second = syncBrandIdentityInstructions({ configPath, brandName: '小瑞', logger: quietLogger });
    expect(second).toMatchObject({ synced: true, configChanged: false, identityChanged: false });
    expect(readJson(configPath).instructions).toHaveLength(3);

    const third = syncBrandIdentityInstructions({ configPath, brandName: '新品牌', logger: quietLogger });
    expect(third).toMatchObject({ synced: true, configChanged: false, identityChanged: true });
    expect(readJson(configPath).instructions).toHaveLength(3);
    expect(fs.readFileSync(identityPath, 'utf8')).toContain('你是新品牌');
    config = readJson(configPath);
    expect(config.providers).toEqual({ custom: { name: 'custom' } });
    expect(config.instructions.slice(0, 2)).toEqual(['/tmp/first.md', '/tmp/second.md']);
  });

  test('does not create files for an unreadable config', () => {
    const { configPath, identityPath } = makeConfig({});
    fs.writeFileSync(configPath, '{ "providers": ', 'utf8');
    const before = fs.readFileSync(configPath, 'utf8');

    const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });

    expect(result).toMatchObject({ synced: false, reason: 'invalid-config' });
    expect(fs.readFileSync(configPath, 'utf8')).toBe(before);
    expect(fs.existsSync(identityPath)).toBe(false);
  });

  test('rejects a non-array instructions value without overwriting it', () => {
    const { configPath, identityPath } = makeConfig({ instructions: 'not-an-array' });
    const before = fs.readFileSync(configPath, 'utf8');

    const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });

    expect(result).toMatchObject({ synced: false, reason: 'invalid-instructions' });
    expect(fs.readFileSync(configPath, 'utf8')).toBe(before);
    expect(fs.existsSync(identityPath)).toBe(false);
  });

  test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('does not throw or alter the config when the identity file is unreadable', () => {
    const { configPath, identityPath } = makeConfig({ providers: { custom: { name: 'custom' } } });
    fs.writeFileSync(identityPath, 'unreadable identity\n', 'utf8');
    fs.chmodSync(identityPath, 0);

    const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });

    expect(result).toMatchObject({ synced: false, reason: 'write-failed' });
    expect(readJson(configPath).instructions).toBeUndefined();
    fs.chmodSync(identityPath, 0o600);
    expect(fs.readFileSync(identityPath, 'utf8')).toBe('unreadable identity\n');
  });

  test('rolls back the identity file when the config write fails', () => {
    const { configPath, identityPath } = makeConfig({ providers: { custom: { name: 'custom' } } });
    fs.writeFileSync(identityPath, 'previous identity\n', 'utf8');
    fs.chmodSync(configPath, 0o444);

    const result = syncBrandIdentityInstructions({ configPath, logger: quietLogger });

    expect(result).toMatchObject({ synced: false, reason: 'write-failed' });
    expect(readJson(configPath).instructions).toBeUndefined();
    expect(fs.readFileSync(identityPath, 'utf8')).toBe('previous identity\n');
  });
});
