import React from 'react';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useAllSessionStatuses, useSessionMessageRecords } from '@/sync/sync-context';
import { opencodeClient } from '@/lib/opencode/client';
import {
    deriveContextStats,
    type ComposerStatsMessageRecord,
    type ContextUsageStats,
} from '@/components/chat/composerStats/composerStatsUtils';
import { publishSessionContextStats } from '@/lib/contextUsageStats';

const THRESHOLD = 90;
const MIN_INTERVAL_MS = 5 * 60 * 1000;
const IDLE_COOLDOWN_MS = 30 * 1000;
// Aggregating over the whole session is O(messages); throttle re-computation so
// 60/s streaming deltas do not rescan every message here (same pattern as
// ComposerTokenStats, which shares deriveContextStats as the single source).
const AGGREGATE_THROTTLE_MS = 500;

/**
 * Monitors context usage for the current session and triggers session.compact
 * when it exceeds 90%. Only compacts when the agent is idle and respects
 * cooldowns. Uses the session's own directory; upstream v2.9.1 dropped the
 * contextStore usage map, so the percentage is derived from message records
 * with the same formula the stats bar renders.
 */
export function useAutoCompact() {
    const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
    const allStatuses = useAllSessionStatuses();
    const messages = useSessionMessageRecords(currentSessionId ?? '', undefined);
    const lastCompactRef = React.useRef<Map<string, number>>(new Map());
    const compactingRef = React.useRef<Set<string>>(new Set());
    const idleSinceRef = React.useRef<Map<string, number>>(new Map());
    const latestMessagesRef = React.useRef<ComposerStatsMessageRecord[]>(messages);
    latestMessagesRef.current = messages;
    const currentSessionIdRef = React.useRef(currentSessionId);
    currentSessionIdRef.current = currentSessionId;

    const [context, setContext] = React.useState<ContextUsageStats | null>(null);
    const aggregateTimerRef = React.useRef<number | null>(null);
    const lastAggregateAtRef = React.useRef(0);

    const isBusy = React.useMemo(() => {
        if (!currentSessionId) return false;
        const status = allStatuses[currentSessionId];
        return status?.type === 'busy' || status?.type === 'retry';
    }, [allStatuses, currentSessionId]);

    React.useEffect(() => {
        if (!currentSessionId) return;
        const map = idleSinceRef.current;
        if (!isBusy && !map.has(currentSessionId)) {
            map.set(currentSessionId, Date.now());
        } else if (isBusy) {
            map.delete(currentSessionId);
        }
    }, [isBusy, currentSessionId]);

    React.useEffect(() => {
        const timer = setInterval(() => {
            const cutoff = Date.now() - MIN_INTERVAL_MS * 2;
            for (const [id, ts] of lastCompactRef.current) {
                if (ts < cutoff) lastCompactRef.current.delete(id);
            }
            for (const [id, ts] of idleSinceRef.current) {
                if (ts < cutoff) idleSinceRef.current.delete(id);
            }
        }, 60_000);
        return () => clearInterval(timer);
    }, []);

    React.useEffect(() => {
        lastAggregateAtRef.current = 0;
        if (aggregateTimerRef.current !== null) {
            window.clearTimeout(aggregateTimerRef.current);
            aggregateTimerRef.current = null;
        }
        setContext(null);
        publishSessionContextStats(currentSessionId, null);
    }, [currentSessionId]);

    React.useEffect(() => () => {
        if (aggregateTimerRef.current !== null) window.clearTimeout(aggregateTimerRef.current);
    }, []);

    React.useEffect(() => {
        const applyStats = (records: ComposerStatsMessageRecord[]) => {
            const nextContext = deriveContextStats(records);
            publishSessionContextStats(currentSessionIdRef.current, nextContext);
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
        };

        const now = Date.now();
        const sinceAggregate = now - lastAggregateAtRef.current;
        if (sinceAggregate >= AGGREGATE_THROTTLE_MS) {
            lastAggregateAtRef.current = now;
            applyStats(messages);
        } else if (aggregateTimerRef.current === null) {
            aggregateTimerRef.current = window.setTimeout(() => {
                aggregateTimerRef.current = null;
                lastAggregateAtRef.current = Date.now();
                applyStats(latestMessagesRef.current);
            }, AGGREGATE_THROTTLE_MS - sinceAggregate);
        }
    }, [messages]);

    React.useEffect(() => {
        if (!currentSessionId || !context) return;
        if (isBusy) return;
        if (compactingRef.current.has(currentSessionId)) return;

        if (context.percent < THRESHOLD) return;

        const idleSince = idleSinceRef.current.get(currentSessionId);
        if (idleSince && Date.now() - idleSince < IDLE_COOLDOWN_MS) return;

        const lastCompact = lastCompactRef.current.get(currentSessionId);
        if (lastCompact && Date.now() - lastCompact < MIN_INTERVAL_MS) return;

        const sid = currentSessionId;
        compactingRef.current.add(sid);

        const directory = useSessionUIStore.getState().getDirectoryForSession(sid) ?? undefined;

        opencodeClient.compactSession(sid, directory)
            .then(() => {
                lastCompactRef.current.set(sid, Date.now());
                idleSinceRef.current.delete(sid);
            })
            .catch((err) => {
                console.warn('[auto-compact] failed:', err);
            })
            .finally(() => {
                compactingRef.current.delete(sid);
            });
    }, [currentSessionId, context, isBusy]);
}
