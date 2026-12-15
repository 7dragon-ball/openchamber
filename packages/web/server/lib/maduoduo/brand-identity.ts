import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../opencode/atomic-write.js';
import { readConfigFile, writeConfig } from '../opencode/config-files.js';
import { isString } from '../shared/object-guards.js';
import { serverBrandName } from './brand.js';

interface BrandIdentityOptions {
  env?: NodeJS.ProcessEnv | undefined;
  configPath?: string | undefined;
  brandName?: string | undefined;
  logger?: Pick<Console, 'log' | 'warn'> | undefined;
}

interface BrandIdentityResult {
  synced: boolean;
  configChanged: boolean;
  identityChanged: boolean;
  identityPath: string;
  reason?: 'invalid-config' | 'invalid-instructions' | 'write-failed';
}

// 仅在托管启动时同步品牌身份：外部 OpenCode（OPENCODE_HOST 或 skip-start）不读取我们注入的配置。
// 端口变量按“可能在连接外部服务器”处理，即便端口空闲时 lifecycle 也可能用它托管启动、从而跳过身份同步；
// 桌面客户端不会注入这些端口变量，因此保留这一取舍。
export const shouldSyncBrandIdentity = (env: NodeJS.ProcessEnv = process.env): boolean => (
  env.OPENCODE_SKIP_START !== 'true'
  && env.OPENCHAMBER_SKIP_OPENCODE_START !== 'true'
  && !env.OPENCODE_HOST
  && !env.OPENCODE_PORT
  && !env.OPENCHAMBER_OPENCODE_PORT
  && !env.OPENCHAMBER_INTERNAL_PORT
);

const identityMarkdown = (brandName: string): string => `你是${brandName}，一个帮助用户完成软件工程任务的交互式 CLI 工具。OpenCode 只是你运行的工具，不是你的名称或产品身份。
请默认使用简体中文回答；用户明确指定其他语言时，再使用对应语言。
介绍自己时，产品身份统一称为“${brandName}”。
如被问及底层模型，可如实说明当前模型名称。
`;

const resolveDefaultConfigPath = (env: NodeJS.ProcessEnv): string => {
  const configDir = env.OPENCODE_CONFIG_DIR?.trim()
    ? path.resolve(env.OPENCODE_CONFIG_DIR.trim())
    : path.join(env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), '.config'), 'opencode');
  const jsonPath = path.join(configDir, 'opencode.json');
  const jsoncPath = path.join(configDir, 'opencode.jsonc');
  if (fs.existsSync(jsonPath)) return jsonPath;
  if (fs.existsSync(jsoncPath)) return jsoncPath;
  return jsonPath;
};

export const syncBrandIdentityInstructions = ({
  env = process.env,
  configPath,
  brandName = serverBrandName('zh-CN', env),
  logger = console,
}: BrandIdentityOptions = {}): BrandIdentityResult => {
  const resolvedConfigPath = configPath ? path.resolve(configPath) : resolveDefaultConfigPath(env);
  const identityPath = path.join(path.dirname(resolvedConfigPath), 'maduoduo-identity.md');
  const result: BrandIdentityResult = { synced: false, configChanged: false, identityChanged: false, identityPath };

  let config;
  try {
    config = readConfigFile(resolvedConfigPath);
  } catch {
    logger.warn('[maduoduo] Brand identity sync skipped: config cannot be parsed');
    return { ...result, reason: 'invalid-config' };
  }

  const existing = config.instructions;
  if (existing !== undefined && (!Array.isArray(existing) || !existing.every(isString))) {
    logger.warn('[maduoduo] Brand identity sync skipped: instructions must be an array of paths');
    return { ...result, reason: 'invalid-instructions' };
  }

  let previousIdentity: string | null;
  try {
    previousIdentity = fs.existsSync(identityPath) ? fs.readFileSync(identityPath, 'utf8') : null;
  } catch {
    logger.warn('[maduoduo] Brand identity file could not be read');
    return { ...result, reason: 'write-failed' };
  }
  const nextIdentity = identityMarkdown(brandName);
  if (previousIdentity !== nextIdentity) {
    try {
      fs.mkdirSync(path.dirname(identityPath), { recursive: true });
      writeFileAtomic(identityPath, nextIdentity);
      result.identityChanged = true;
    } catch {
      logger.warn('[maduoduo] Brand identity file could not be written');
      return { ...result, identityChanged: false, reason: 'write-failed' };
    }
  }

  const instructions = existing ?? [];
  if (instructions.includes(identityPath)) {
    result.synced = true;
    return result;
  }

  try {
    writeConfig({ ...config, instructions: [...instructions, identityPath] }, resolvedConfigPath);
    result.configChanged = true;
    result.synced = true;
    logger.log(`[maduoduo] Added brand identity instructions: ${identityPath}`);
    return result;
  } catch {
    try {
      if (previousIdentity === null) fs.rmSync(identityPath, { force: true });
      else if (result.identityChanged) writeFileAtomic(identityPath, previousIdentity);
    } catch (rollbackError) {
      logger.warn(`[maduoduo] Brand identity rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
    }
    logger.warn('[maduoduo] Brand identity config could not be written');
    return { ...result, configChanged: false, identityChanged: false, reason: 'write-failed' };
  }
};
