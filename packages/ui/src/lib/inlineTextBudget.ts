// Ported from the Maduoduo 1.x document pipeline
// (8ba0509d9 packages/ui/src/lib/opencode/document-extraction.ts): the inline
// text budget keeps one message's document text well below the model context
// window so a compaction pass can still fit, tightening with the context
// already in use.
export const TEXT_TOTAL_MAX_CHARS = 240_000
// Hard floor for the inline text budget: when a message's shared budget is
// exhausted, a text attachment still inlines a short prefix plus the
// truncation note instead of silently vanishing.
export const TEXT_BUDGET_FLOOR_CHARS = 4_000
// Fraction of the model context window that the inline text of a single
// message may occupy, and the chars-per-token estimate used to convert the
// token limit. The OpenCode server persists inline text verbatim and
// compaction cannot strip text, so a message whose inline text alone exceeds
// the model context can never be compacted — the budget must stay well below
// the model limit.
export const INLINE_TEXT_CONTEXT_FRACTION = 0.4
// History + new inline text together must stay under this fraction of the
// context window so a compaction pass (which reads the whole history) still
// fits below the usable limit.
export const INLINE_TEXT_HEADROOM_FRACTION = 0.8
export const CHARS_PER_TOKEN_ESTIMATE = 4
// Fallback budget when the model's context limit is unknown (custom providers
// without limit metadata): deliberately small so a single message cannot
// overflow an unknown, possibly small context window.
export const INLINE_TEXT_DEFAULT_CHARS = 120_000

export const resolveInlineTextBudgetChars = (contextLimit: number | undefined, usedContextTokens?: number): number | undefined => {
  if (typeof contextLimit !== 'number' || contextLimit <= 0) return undefined
  let budgetChars = Math.floor(contextLimit * CHARS_PER_TOKEN_ESTIMATE * INLINE_TEXT_CONTEXT_FRACTION)
  if (typeof usedContextTokens === 'number' && usedContextTokens > 0) {
    // Compaction reads the whole history to summarize it, so existing history
    // and new inline text must fit together below the headroom fraction.
    const headroomTokens = Math.floor(contextLimit * INLINE_TEXT_HEADROOM_FRACTION) - usedContextTokens
    budgetChars = Math.min(budgetChars, Math.floor(headroomTokens * CHARS_PER_TOKEN_ESTIMATE))
  }
  return Math.max(0, Math.min(budgetChars, TEXT_TOTAL_MAX_CHARS))
}

// CJK text tokenizes at roughly 1.5 chars/token versus ~4 for Latin text.
// Budgets are derived from the Latin ratio, so shrink the char allowance for
// CJK-heavy content to keep the real token count inside the model window.
const CJK_RANGE_RE = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g
export const cjkAwareCharLimit = (limit: number, content: string): number => {
  const matches = content.match(CJK_RANGE_RE)
  if (!matches || content.length === 0) return limit
  const ratio = matches.length / content.length
  return ratio > 0.1 ? Math.floor(limit * 0.375) : limit
}

// —— 当前会话上下文统计的窄发布通道（纯内存，不依赖任何 store）——
// 由挂载在聊天容器的 useAutoCompact 随 records 更新发布（与统计栏共用
// deriveContextStats 单一数据源），会话切换时发布 null 作废。附件预算等
// 非 hook 场景同步读取；读取方按 sessionId 匹配，避免跨会话串数据。
import type { ContextUsageStats } from '@/lib/contextUsageStats'

let publishedSessionContextStats: { sessionId: string; stats: ContextUsageStats | null } | null = null

export const publishSessionContextStats = (sessionId: string | null, stats: ContextUsageStats | null): void => {
  publishedSessionContextStats = sessionId ? { sessionId, stats } : null
}

export const readPublishedSessionContext = (): { sessionId: string; stats: ContextUsageStats | null } | null => (
  publishedSessionContextStats ? { ...publishedSessionContextStats } : null
)
