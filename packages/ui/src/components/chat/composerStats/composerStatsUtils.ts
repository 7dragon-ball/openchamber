import type { Part } from '@/lib/opencode/model';
import { usageRecord } from '@/lib/usage-analytics';

import type { ComposerStatsMessageRecord } from '@/lib/contextUsageStats';

export {
    deriveContextStats,
    type ComposerStatsMessageRecord,
    type ContextUsageStats,
} from '@/lib/contextUsageStats';

export type TokenBuckets = {
    uncachedInput: number;
    cacheRead: number;
    cacheWrite: number;
    output: number;
};

export type SessionActivityStats = {
    /** 模型调用过的轮次数（按 parentID 去重） */
    turns: number;
    /** 模型调用（Assistant 消息）总数 */
    steps: number;
    /** 各步骤 开始→生成结束 的累计时长 */
    modelMs: number;
    /** 工具调用耗时累计 */
    toolMs: number;
    /** 输出 token 累计（usage-analytics 口径，reasoning 已含在 output） */
    decodeTokens: number;
};

export type SessionUsageStats = {
    buckets: TokenBuckets;
    /** 未缓存输入 + 缓存读取 + 缓存写入 */
    totalInput: number;
    /** usage-analytics 口径：input + output + cacheRead */
    totalTokens: number;
    /** cacheRead / totalInput，0-100（接近满时带小数位） */
    cachePercent: number;
    /** 是否有缓存读数（总输入 > 0） */
    hasCache: boolean;
};

const readToolDurationMs = (part: Part): number => {
    if (part.type !== 'tool') return 0;
    const time = (part.state as { time?: { start?: unknown; end?: unknown } } | undefined)?.time;
    if (!time || typeof time.start !== 'number' || typeof time.end !== 'number') return 0;
    const duration = time.end - time.start;
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
};

/**
 * 控件 ① 数据：整条会话的活动累计。
 * - 模型耗时 = Σ (time.completed - time.created)；无 completed 的步骤不计入。
 * - 工具耗时来自 assistant 消息的 tool parts（注意 parts 在消息记录 record 上，
 *   不在 info 上——评审 R1）。
 * - OpenCode 不暴露首 token 时间戳，TTFT 无样本（面板按规格省略该行）。
 */
export const deriveActivityStats = (messages: ComposerStatsMessageRecord[]): SessionActivityStats | null => {
    let steps = 0;
    let modelMs = 0;
    let toolMs = 0;
    let decodeTokens = 0;
    const turnParents = new Set<string>();

    for (const record of messages) {
        const info = record.info;
        if (info.role !== 'assistant') continue;
        steps += 1;
        const parentID = (info as { parentID?: unknown }).parentID;
        if (typeof parentID === 'string') turnParents.add(parentID);
        const time = info.time;
        const completedAt = time?.completed;
        const completed = typeof completedAt === 'number';
        if (completed && typeof time.created === 'number') {
            const duration = completedAt - time.created;
            if (Number.isFinite(duration) && duration > 0) modelMs += duration;
        }
        // 只统计已完成步骤（规格 §1.5：步骤结束后增量更新）。流式中的部分
        // token 若计入分子、而其时长又不在分母里，tok/s 会虚高（评审 C2）。
        if (completed) {
            const usage = usageRecord(info);
            if (usage) decodeTokens += usage.output;
        }
        // 工具调用耗时挂在 assistant 消息的 tool parts 上；工具执行发生在
        // 消息间隙（parts 的 time 在消息完成后推进），不计入 modelMs。
        for (const part of record.parts ?? []) {
            toolMs += readToolDurationMs(part);
        }
    }

    if (steps === 0) return null;
    return { turns: turnParents.size, steps, modelMs, toolMs, decodeTokens };
};

/**
 * 控件 ② 数据：整条会话的用量账本（累计，分页加载不回退）。
 * 口径复用 lib/usage-analytics 的 usageRecord（权威实现，评审 R3）：
 * reasoning 已含在 output，不重复计数；cache.write 作为元数据桶展示但
 * 不计入 totalTokens。
 */
const usageStatsFromBuckets = (buckets: TokenBuckets): SessionUsageStats | null => {
    const totalInput = buckets.uncachedInput + buckets.cacheRead + buckets.cacheWrite;
    const totalTokens = buckets.uncachedInput + buckets.output + buckets.cacheRead;
    if (totalInput === 0 && buckets.output === 0) return null;

    // 诚实取整：四舍五入会得到 100 而实际未满 100 时，加小数位显示 99.9%。
    const rawPercent = totalInput > 0 ? (buckets.cacheRead / totalInput) * 100 : null;
    let cachePercent = 0;
    let hasCache = false;
    if (rawPercent !== null) {
        hasCache = true;
        const rounded = Math.round(rawPercent);
        if (rounded >= 100 && rawPercent < 100) {
            const scaled = Math.round(rawPercent * 10) / 10;
            cachePercent = scaled >= 100 ? 99.99 : scaled;
        } else {
            cachePercent = rounded;
        }
    }

    return { buckets, totalInput, totalTokens, cachePercent, hasCache };
};

export const deriveUsageStats = (messages: ComposerStatsMessageRecord[]): SessionUsageStats | null => {
    const buckets: TokenBuckets = { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
    let seen = false;

    for (const record of messages) {
        if (record.info.role !== 'assistant') continue;
        const usage = usageRecord(record.info);
        if (!usage) continue;
        seen = true;
        buckets.uncachedInput += usage.input;
        buckets.cacheRead += usage.read;
        buckets.cacheWrite += usage.write;
        buckets.output += usage.output;
    }

    return seen ? usageStatsFromBuckets(buckets) : null;
};

type SessionTokenSnapshot = {
    input?: number;
    output?: number;
    cache?: { read?: number; write?: number };
};

const tokenCount = (value: number | undefined): number => (
    value !== undefined && Number.isFinite(value) && value > 0 ? value : 0
);

export const deriveUsageStatsFromTokens = (tokens: SessionTokenSnapshot | null | undefined): SessionUsageStats | null => {
    if (!tokens) return null;
    return usageStatsFromBuckets({
        uncachedInput: tokenCount(tokens.input),
        cacheRead: tokenCount(tokens.cache?.read),
        cacheWrite: tokenCount(tokens.cache?.write),
        output: tokenCount(tokens.output),
    });
};

/** {总token} tok：紧凑 K/M（缩放后 ≥100 取整，<100 一位小数） */
export const formatCompactTokens = (value: number): string => {
    if (!Number.isFinite(value)) return '0';
    if (value < 1000) return String(Math.round(value));
    if (value < 1_000_000) {
        const scaled = value / 1000;
        return scaled >= 100 ? `${Math.round(scaled)}K` : `${scaled.toFixed(1)}K`;
    }
    const scaled = value / 1_000_000;
    return scaled >= 100 ? `${Math.round(scaled)}M` : `${scaled.toFixed(1)}M`;
};

/** {tps} tok/s：≥10 取整，<10 一位小数 */
export const formatSpeed = (tokens: number, decodeMs: number): number | null => {
    if (decodeMs <= 0) return null;
    const tps = (tokens / (decodeMs / 1000));
    if (!Number.isFinite(tps) || tps < 0) return null;
    return tps;
};

/** 千分位 */
export const formatThousands = (value: number): string =>
    Math.round(value).toLocaleString('en-US');

type DurationParts = { kind: 'seconds'; value: number } | { kind: 'minutes'; minutes: number; seconds: number };

/** 耗时：<60 秒一位小数秒；≥60 秒 分+秒。先取整到 0.1s 再分流，避免
 * 59.95–60s 显示 "60.0秒"、119.5–120s 显示 "1分0秒" 的边界错值（评审 R2）。 */
export const formatDurationParts = (ms: number): DurationParts | null => {
    if (!Number.isFinite(ms) || ms <= 0) return null;
    const totalTenths = Math.round((ms / 1000) * 10);
    if (totalTenths < 600) {
        return { kind: 'seconds', value: totalTenths / 10 };
    }
    const totalWholeSeconds = Math.round(totalTenths / 10);
    const minutes = Math.floor(totalWholeSeconds / 60);
    const seconds = totalWholeSeconds % 60;
    return { kind: 'minutes', minutes, seconds };
};
