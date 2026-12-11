import React from 'react';

import { useI18n } from '@/lib/i18n';
import { useSessionMessageRecords } from '@/sync/sync-context';
import { useConfigStore } from '@/stores/useConfigStore';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useComposerStatsPrefs } from './composerStats/composerStatsPrefsStore';
import { StatsPopover } from './composerStats/StatsPopover';
import {
    deriveActivityStats,
    deriveContextStats,
    deriveUsageStats,
    formatCompactTokens,
    formatDurationParts,
    formatSpeed,
    formatThousands,
    type ComposerStatsMessageRecord,
    type ContextUsageStats,
    type SessionActivityStats,
    type SessionUsageStats,
} from './composerStats/composerStatsUtils';

type ComposerTokenStatsProps = {
    sessionId: string | null;
    directory?: string | null;
};

// Aggregating over the whole session is O(messages); throttle it so a 60/s
// streaming delta does not re-scan every message on every event.
const AGGREGATE_THROTTLE_MS = 500;

const RING_SIZE = 14;
const RING_STROKE = 2;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** {tps} tok/s 文案：≥10 取整，<10 一位小数 */
const formatSpeedText = (tps: number): string => {
    const rounded = tps >= 10 ? Math.round(tps) : Math.round(tps * 10) / 10;
    return String(rounded);
};

/** 截断时才显示的 tooltip（悬停 200ms，未截断不出现） */
const TruncatableLabel: React.FC<{
    text: string;
    children: React.ReactNode;
    className?: string;
}> = ({ text, children, className }) => {
    const ref = React.useRef<HTMLSpanElement | null>(null);
    const [truncated, setTruncated] = React.useState(false);

    // 只有文本真的溢出时才挂 Tooltip；未截断不显示。
    return (
        <Tooltip open={truncated ? undefined : false} delayDuration={200}>
            <TooltipTrigger asChild>
                <span
                    ref={ref}
                    className={className}
                    onPointerEnter={() => {
                        const el = ref.current;
                        setTruncated(Boolean(el && el.scrollWidth > el.clientWidth + 1));
                    }}
                >
                    {children}
                </span>
            </TooltipTrigger>
            <TooltipContent>{text}</TooltipContent>
        </Tooltip>
    );
};

/** 控件 ③：14px 圆环（2px 描边，12 点方向顺时针前景弧）+ {p}% */
const ContextRing: React.FC<{ percent: number }> = ({ percent }) => {
    const clamped = Math.min(100, Math.max(0, percent));
    const arc = (clamped / 100) * RING_CIRCUMFERENCE;
    return (
        <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            aria-hidden="true"
            className="shrink-0"
        >
            <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="var(--interactive-border)"
                strokeWidth={RING_STROKE}
            />
            <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth={RING_STROKE}
                strokeDasharray={`${arc} ${RING_CIRCUMFERENCE - arc}`}
                transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
            />
        </svg>
    );
};

const ComposerTokenStatsInner: React.FC<ComposerTokenStatsProps> = ({ sessionId, directory }) => {
    const { t } = useI18n();
    const mode = useComposerStatsPrefs((state) => state.mode);
    const messages = useSessionMessageRecords(sessionId ?? '', directory ?? undefined);
    // 叶子订阅：模型切换会改分母（currentModel 优先规则），需要触发重算（评审 R2）
    const currentProviderId = useConfigStore((state) => state.currentProviderId);
    const currentModelId = useConfigStore((state) => state.currentModelId);

    const [activity, setActivity] = React.useState<SessionActivityStats | null>(null);
    const [usage, setUsage] = React.useState<SessionUsageStats | null>(null);
    const [context, setContext] = React.useState<ContextUsageStats | null>(null);
    const [openPanel, setOpenPanel] = React.useState<'activity' | 'usage' | 'context' | null>(null);

    const activityTriggerRef = React.useRef<HTMLButtonElement | null>(null);
    const usageTriggerRef = React.useRef<HTMLButtonElement | null>(null);
    const contextTriggerRef = React.useRef<HTMLButtonElement | null>(null);

    const lastAggregateAtRef = React.useRef(0);
    const aggregateTimerRef = React.useRef<number | null>(null);
    const latestMessagesRef = React.useRef(messages);
    latestMessagesRef.current = messages;

    const applyStats = React.useCallback((records: ComposerStatsMessageRecord[]) => {
        const nextActivity = deriveActivityStats(records);
        setActivity((prev) => {
            if (!prev && !nextActivity) return prev;
            if (
                prev &&
                nextActivity &&
                prev.turns === nextActivity.turns &&
                prev.steps === nextActivity.steps &&
                prev.modelMs === nextActivity.modelMs &&
                prev.toolMs === nextActivity.toolMs &&
                prev.decodeTokens === nextActivity.decodeTokens
            ) {
                return prev;
            }
            return nextActivity;
        });

        const nextUsage = deriveUsageStats(records);
        setUsage((prev) => {
            if (!prev && !nextUsage) return prev;
            if (
                prev &&
                nextUsage &&
                prev.totalTokens === nextUsage.totalTokens &&
                prev.cachePercent === nextUsage.cachePercent &&
                prev.buckets.uncachedInput === nextUsage.buckets.uncachedInput &&
                prev.buckets.cacheRead === nextUsage.buckets.cacheRead &&
                prev.buckets.cacheWrite === nextUsage.buckets.cacheWrite &&
                prev.buckets.output === nextUsage.buckets.output
            ) {
                return prev;
            }
            return nextUsage;
        });

        const nextContext = deriveContextStats(records);
        setContext((prev) => {
            if (!prev && !nextContext) return prev;
            if (
                prev &&
                nextContext &&
                prev.used === nextContext.used &&
                prev.percent === nextContext.percent &&
                prev.contextWindow === nextContext.contextWindow
            ) {
                return prev;
            }
            return nextContext;
        });
    }, []);

    // 会话切换：重置本地读数
    React.useEffect(() => {
        lastAggregateAtRef.current = 0;
        if (aggregateTimerRef.current !== null) {
            window.clearTimeout(aggregateTimerRef.current);
            aggregateTimerRef.current = null;
        }
        setActivity(null);
        setUsage(null);
        setContext(null);
        setOpenPanel(null);
    }, [sessionId]);

    React.useEffect(() => () => {
        if (aggregateTimerRef.current !== null) window.clearTimeout(aggregateTimerRef.current);
    }, []);

    React.useEffect(() => {
        const now = Date.now();
        const sinceAggregate = now - lastAggregateAtRef.current;
        if (sinceAggregate >= AGGREGATE_THROTTLE_MS) {
            lastAggregateAtRef.current = now;
            applyStats(messages);
        } else if (aggregateTimerRef.current === null) {
            // Trailing catch-up: a throttle tick that is skipped must still run
            // once the window closes, otherwise the final tokens of a stream are
            // dropped until some unrelated event forces another render.
            aggregateTimerRef.current = window.setTimeout(() => {
                aggregateTimerRef.current = null;
                lastAggregateAtRef.current = Date.now();
                applyStats(latestMessagesRef.current);
            }, AGGREGATE_THROTTLE_MS - sinceAggregate);
        }
    }, [messages, applyStats, currentProviderId, currentModelId]);

    if (!sessionId) return null;

    const speed = activity && activity.modelMs > 0
        ? formatSpeed(activity.decodeTokens, activity.modelMs)
        : null;
    const compact = mode === 'compact';

    // —— 控件 ①：输出速度（红框范围仅 tok/s，不含轮/步）——
    // 无已完成步骤或 decodeMs<=0 → 整块隐藏（不显示 0 冒充未知）
    const activitySpeedText = speed !== null ? t('chat.composerStats.speed', { rate: formatSpeedText(speed) }) : null;
    const activityClickable = Boolean(
        activity && activitySpeedText && (activity.modelMs > 0 || activity.toolMs > 0),
    );
    const showActivity = Boolean(activitySpeedText);

    // —— 控件 ②：用量与缓存命中 ——
    const usageTokensText = usage ? `${formatCompactTokens(usage.totalTokens)} tok` : null;
    const usageCacheText = usage?.hasCache ? t('chat.composerStats.cacheHit', { percent: usage.cachePercent }) : null;
    const usageDetailText = usage
        ? [usageTokensText, usageCacheText].filter(Boolean).join(' · ')
        : null;
    const usageClickable = Boolean(usage);
    const showUsage = Boolean(usage && (compact ? usageCacheText : true));

    // —— 控件 ③：上下文占用（detailed / compact 相同）——
    const contextLabel = context
        ? t('chat.composerStats.context', { percent: context.percent })
        : null;

    const hasAnyWidget = Boolean(showActivity || showUsage || contextLabel);
    if (!hasAnyWidget) return null;

    const durationText = (ms: number): string | null => {
        const parts = formatDurationParts(ms);
        if (!parts) return null;
        return parts.kind === 'seconds'
            ? t('chat.composerStats.duration.seconds', { value: parts.value })
            : t('chat.composerStats.duration.minutes', { minutes: parts.minutes, seconds: parts.seconds });
    };

    const separator = (
        <span aria-hidden="true" className="text-muted-foreground/50">·</span>
    );

    const widgets: React.ReactNode[] = [];
    if (showActivity) {
        const triggerLabel = activitySpeedText ?? '';
        widgets.push(
            activityClickable ? (
                <button
                    key="activity"
                    ref={activityTriggerRef}
                    type="button"
                    aria-label={triggerLabel}
                    aria-haspopup="dialog"
                    aria-expanded={openPanel === 'activity'}
                    onClick={() => setOpenPanel((prev) => (prev === 'activity' ? null : 'activity'))}
                    className={cnStatTrigger(openPanel === 'activity')}
                >
                    <TruncatableLabel text={triggerLabel} className="max-w-[240px] truncate">
                        <span>{activitySpeedText}</span>
                    </TruncatableLabel>
                </button>
            ) : (
                <span key="activity" className={cnStatText()}>
                    <TruncatableLabel text={triggerLabel} className="max-w-[240px] truncate">
                        <span>{activitySpeedText}</span>
                    </TruncatableLabel>
                </span>
            ),
        );
    }
    if (showUsage && usage) {
        const triggerLabel = usageDetailText ?? '';
        widgets.push(
            usageClickable && !compact ? (
                <button
                    key="usage"
                    ref={usageTriggerRef}
                    type="button"
                    aria-label={triggerLabel}
                    aria-haspopup="dialog"
                    aria-expanded={openPanel === 'usage'}
                    onClick={() => setOpenPanel((prev) => (prev === 'usage' ? null : 'usage'))}
                    className={cnStatTrigger(openPanel === 'usage')}
                >
                    <TruncatableLabel text={triggerLabel} className="max-w-[240px] truncate">
                        <span className="inline-flex items-center gap-x-1">
                            <Icon name="database-2" className="size-3 shrink-0" />
                            {usageTokensText}
                        </span>
                        {usageCacheText ? <span aria-hidden="true" className="text-muted-foreground/50">·</span> : null}
                        {usageCacheText ? <span>{usageCacheText}</span> : null}
                    </TruncatableLabel>
                </button>
            ) : (
                <span key="usage" className={cnStatText()}>
                    {compact && usageCacheText ? usageCacheText : (
                        <span className="inline-flex items-center gap-x-1">
                            <Icon name="database-2" className="size-3 shrink-0" />
                            {usageTokensText}
                        </span>
                    )}
                </span>
            ),
        );
    }
    if (context && contextLabel) {
        widgets.push(
            <button
                key="context"
                ref={contextTriggerRef}
                type="button"
                aria-label={contextLabel}
                aria-haspopup="dialog"
                aria-expanded={openPanel === 'context'}
                onClick={() => setOpenPanel((prev) => (prev === 'context' ? null : 'context'))}
                className={cnStatTrigger(openPanel === 'context')}
            >
                <span className="inline-flex items-center gap-x-1">
                    <ContextRing percent={context.percent} />
                    {t('chat.composerStats.context', { percent: context.percent })}
                </span>
            </button>,
        );
    }

    return (
        <div className="hidden md:flex w-full items-center justify-center gap-x-3 shrink-0 whitespace-nowrap tabular-nums select-none typography-micro leading-5 text-muted-foreground mt-1.5">
            {widgets.map((widget, index) => (
                <React.Fragment key={index}>
                    {index > 0 ? separator : null}
                    {widget}
                </React.Fragment>
            ))}

            {/* —— 控件 ① 详情面板：会话统计 —— */}
            <StatsPopover
                anchorRef={activityTriggerRef}
                open={openPanel === 'activity'}
                onClose={() => setOpenPanel(null)}
                label={t('chat.composerStats.panel.activity')}
            >
                {activity ? (
                    <div className="p-3">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="typography-ui-label text-foreground">{t('chat.composerStats.panel.activity')}</span>
                            {activitySpeedText ? (
                                <span className="typography-meta text-muted-foreground tabular-nums">{activitySpeedText}</span>
                            ) : null}
                        </div>
                        <div className="my-2 h-px bg-[var(--surface-subtle)]" />
                        <div className="space-y-1.5">
                            {(() => {
                                const modelTimeText = durationText(activity.modelMs);
                                return modelTimeText ? (
                                    <StatRow label={t('chat.composerStats.panel.modelTime')} value={modelTimeText} />
                                ) : null;
                            })()}
                            {(() => {
                                const toolTimeText = durationText(activity.toolMs);
                                return toolTimeText ? (
                                    <StatRow label={t('chat.composerStats.panel.toolTime')} value={toolTimeText} />
                                ) : null;
                            })()}
                            {speed !== null ? (
                                <StatRow label={t('chat.composerStats.panel.outputSpeed')} value={t('chat.composerStats.speed', { rate: formatSpeedText(speed) })} />
                            ) : null}
                            {activity.modelMs <= 0 && activity.toolMs <= 0 && speed === null ? (
                                <div className="typography-meta text-muted-foreground">{activitySpeedText}</div>
                            ) : null}
                        </div>
                    </div>
                ) : null}
            </StatsPopover>

            {/* —— 控件 ② 详情面板：会话用量 —— */}
            <StatsPopover
                anchorRef={usageTriggerRef}
                open={openPanel === 'usage'}
                onClose={() => setOpenPanel(null)}
                label={t('chat.composerStats.panel.usage')}
            >
                {usage ? (
                    <div className="p-3">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="typography-ui-label text-foreground">{t('chat.composerStats.panel.usage')}</span>
                            <span className="typography-meta text-muted-foreground tabular-nums">
                                {t('chat.composerStats.tokens', { count: formatThousands(usage.totalTokens) })}
                            </span>
                        </div>
                        <div className="my-2 h-px bg-[var(--surface-subtle)]" />
                        <div className="space-y-1.5">
                            {usage.hasCache ? (
                                <StatRow label={t('chat.composerStats.panel.cacheHitLabel')} value={t('chat.composerStats.cacheHit', { percent: usage.cachePercent })} />
                            ) : null}
                            {usage.buckets.uncachedInput > 0 ? (
                                <StatRow label={t('chat.composerStats.panel.uncachedInput')} value={formatThousands(usage.buckets.uncachedInput)} />
                            ) : null}
                            {usage.buckets.cacheRead > 0 ? (
                                <StatRow label={t('chat.composerStats.panel.cacheRead')} value={formatThousands(usage.buckets.cacheRead)} />
                            ) : null}
                            {usage.buckets.cacheWrite > 0 ? (
                                <StatRow label={t('chat.composerStats.panel.cacheWrite')} value={formatThousands(usage.buckets.cacheWrite)} />
                            ) : null}
                            {usage.buckets.output > 0 ? (
                                <StatRow label={t('chat.composerStats.panel.output')} value={formatThousands(usage.buckets.output)} />
                            ) : null}
                        </div>
                    </div>
                ) : null}
            </StatsPopover>

            {/* —— 控件 ③ 详情面板：上下文占用 —— */}
            <StatsPopover
                anchorRef={contextTriggerRef}
                open={openPanel === 'context'}
                onClose={() => setOpenPanel(null)}
                label={contextLabel ?? ''}
            >
                {context ? (
                    <div className="p-3">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="typography-ui-label text-foreground">
                                {t('chat.composerStats.panel.contextTitle', { percent: context.percent })}
                            </span>
                            <span className="typography-meta text-muted-foreground tabular-nums">
                                {context.contextWindow
                                    ? t('chat.composerStats.panel.ofTokens', {
                                        used: formatCompactTokens(context.used),
                                        window: formatCompactTokens(context.contextWindow),
                                    })
                                    : `~${formatCompactTokens(context.used)}`}
                            </span>
                        </div>
                        {/* 构成（系统提示/工具定义/对话消息）后端不下发——退化为单段整体占比，图例隐藏 */}
                        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[var(--interactive-border)]">
                            <div
                                className="h-full rounded-full bg-[var(--primary-base)]"
                                style={{ width: `${Math.min(100, Math.max(0, context.percent))}%` }}
                            />
                        </div>
                    </div>
                ) : null}
            </StatsPopover>
        </div>
    );
};

const cnStatTrigger = (open: boolean): string =>
    cn('inline-flex max-w-[280px] cursor-pointer items-center rounded-md px-2 py-px transition-colors',
        open ? 'bg-[var(--interactive-hover)]' : 'hover:bg-[var(--interactive-hover)]');

const cnStatText = (): string => cn('inline-flex max-w-[280px] items-center px-2 py-px');

const StatRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="flex items-baseline justify-between gap-3">
        <span className="typography-meta text-muted-foreground">{label}</span>
        <span className="typography-meta text-foreground tabular-nums">{value}</span>
    </div>
);

const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

/** Tracks the `md` breakpoint; false when `matchMedia` is unavailable. */
const useIsDesktop = (): boolean => {
    const [isDesktop, setIsDesktop] = React.useState(() => (
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia(DESKTOP_MEDIA_QUERY).matches
            : false
    ));

    React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return;
        }
        const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
        const handleChange = () => setIsDesktop(mediaQuery.matches);
        handleChange();
        mediaQuery.addEventListener('change', handleChange);
        return () => mediaQuery.removeEventListener('change', handleChange);
    }, []);

    return isDesktop;
};

/**
 * Below `md` this row is hidden with CSS but stays mounted, leaving its
 * session-message subscription, throttle timers and O(messages) aggregation
 * running for nothing. Skip the worker entirely off-desktop by not mounting it
 * rather than only hiding it; the `hidden md:flex` classes on the worker remain
 * as a redundant safety net.
 * memo 边界：ChatInput 每键重渲染，props（sessionId/directory）不变时整栏跳过，
 * 与同区域的 MemoModelControls 约定一致（评审 R1）。
 */
export const ComposerTokenStats = React.memo(function ComposerTokenStats({ sessionId, directory }: ComposerTokenStatsProps) {
    const isDesktop = useIsDesktop();
    if (!isDesktop) {
        return null;
    }
    return <ComposerTokenStatsInner sessionId={sessionId} directory={directory} />;
});
