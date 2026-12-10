import type { Message, Part } from '@/lib/opencode/model';
import { useConfigStore } from '@/stores/useConfigStore';

/** 同步层消息记录：info + parts 是兄弟字段（评审 R1） */
export type ComposerStatsMessageRecord = { info: Message; parts: Part[] };

// 松散读取运行时对象（避免对 SDK 联合类型硬断言）
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;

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

// —— 当前会话上下文统计的窄发布通道 ——
// 附件内联文本预算等非 hook 场景需要在动作回调里同步读取；由挂载在聊天
// 容器的 useAutoCompact（与统计栏共用 deriveContextStats 单一数据源）随
// records 更新发布，会话切换时发布 null 作废。读取方按 sessionId 匹配，
// 避免跨会话串数据。
let publishedSessionContextStats: { sessionId: string; stats: ContextUsageStats | null } | null = null;

export const publishSessionContextStats = (sessionId: string | null, stats: ContextUsageStats | null): void => {
    publishedSessionContextStats = sessionId ? { sessionId, stats } : null;
};

export const readSessionContextStats = (sessionId: string): ContextUsageStats | null | undefined => (
    publishedSessionContextStats?.sessionId === sessionId ? publishedSessionContextStats.stats : undefined
);
