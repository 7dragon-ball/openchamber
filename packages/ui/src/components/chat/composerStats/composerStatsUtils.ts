import type { Message } from '@/lib/opencode/model';
import type { Part } from '@/lib/opencode/model';
import { usageRecord } from '@/lib/usage-analytics';
import { useConfigStore } from '@/stores/useConfigStore';

/** 同步层消息记录：info + parts 是兄弟字段（评审 R1） */
export type ComposerStatsMessageRecord = { info: Message; parts: Part[] };

// 松散读取运行时对象（避免对 SDK 联合类型硬断言）
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;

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

export type ContextUsageStats = {
    /** 末条 assistant 消息的窗口占用（沿用既有控件口径，见下） */
    used: number;
    /** used / contextWindow，不封顶——与 Header/侧边栏一致保留超额信号 */
    percent: number;
    /** 模型未上报窗口时为 null，此时 percent 为 0（沿用既有控件的 0% 兜底） */
    contextWindow: number | null;
};

/** 估算一段纯文本的 token 数（启发式：≈4 字符/token） */
export const estimateTextTokens = (text: unknown): number => {
    if (typeof text !== 'string' || text.length === 0) return 0;
    return Math.max(1, Math.round(text.length / 4));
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

    if (!seen) return null;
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

/** 松散 tokens 记录的窗口占用合计（沿用既有控件口径：含 reasoning 与 cache.write） */
const sumLooseContextTokens = (tokens: Record<string, unknown> | undefined): number => {
    if (!tokens) return 0;
    const cache = asRecord(tokens.cache) as Record<string, number> | undefined;
    return (typeof tokens.input === 'number' ? tokens.input : 0)
        + (typeof tokens.output === 'number' ? tokens.output : 0)
        + (typeof tokens.reasoning === 'number' ? tokens.reasoning : 0)
        + (cache && typeof cache.read === 'number' ? cache.read : 0)
        + (cache && typeof cache.write === 'number' ? cache.write : 0);
};

/**
 * 控件 ③ 数据：上下文占用。
 * 口径沿用既有控件（Header/侧边栏/会话选择器同款）：末条 assistant 的
 * input+output+reasoning+cache.read+cache.write，百分比不封顶（保留超额
 * 信号），模型未上报窗口时 percent 兜底 0%。
 * - projected = 该值 + 之后新增用户消息的启发式重估；压缩后末条上报值
 *   本身已变小，占用自然下降。
 * - 后端从未报 usage → 返回 null，控件不渲染（绝不显示 0% 冒充未知）。
 */
export const deriveContextStats = (messages: ComposerStatsMessageRecord[]): ContextUsageStats | null => {
    let trailing: { index: number; info: Message & { role: 'assistant' } } | null = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const info = messages[i].info;
        if (info.role !== 'assistant') continue;
        if (sumLooseContextTokens(asRecord(info.tokens)) > 0) {
            trailing = { index: i, info };
            break;
        }
    }
    if (!trailing) return null;

    // 分母：与 Header 同一选择规则——当前选中模型优先，回退末条消息模型
    const cfg = useConfigStore.getState();
    const info = trailing.info;
    const currentModel = cfg.getCurrentModel();
    const trailingModelMeta = cfg.getModelMetadata(info.providerID, info.modelID);
    const modelForLimits = currentModel?.limit ? currentModel : trailingModelMeta;
    const contextWindow = typeof modelForLimits?.limit?.context === 'number' && (modelForLimits?.limit?.context ?? 0) > 0
        ? (modelForLimits?.limit?.context as number)
        : null;

    // 投影：之后新增用户消息的启发式重估
    let used = sumLooseContextTokens(asRecord(info.tokens));
    for (let i = trailing.index + 1; i < messages.length; i += 1) {
        const record = messages[i];
        if (record.info.role !== 'user') continue;
        for (const part of record.parts ?? []) {
            if (part.type === 'text') {
                used += estimateTextTokens(part.text);
            }
        }
    }

    const percent = contextWindow ? Math.round((used / contextWindow) * 100) : 0;
    return { used, percent, contextWindow };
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

export type DurationParts = { kind: 'seconds'; value: number } | { kind: 'minutes'; minutes: number; seconds: number };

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
