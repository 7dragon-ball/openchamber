import type { Message } from '@/lib/opencode/model';

type TokenMetric = 'total' | 'input' | 'output' | 'cache';
export type TokenCounts = Record<TokenMetric, number> & { read: number; write: number };
export type UsageModel = { key: string; name: string };
export type UsageRecord = TokenCounts & { id: string; model: string; time: number; duration?: number };
export type UsageHistoryPoint = TokenCounts & { day: number; model: string; name: string };
export type UsageGrain = 'hour' | 'day' | 'month';
const emptyTokens = (): TokenCounts => ({ total: 0, input: 0, output: 0, cache: 0, read: 0, write: 0 });
export const modelKey = (provider: string, model: string) => JSON.stringify([provider, model]);

export function historyToRecords(points: UsageHistoryPoint[]): UsageRecord[] {
  return points.map((point) => ({ id: `history/${point.day}/${point.model}`, model: point.model, time: point.day,
    total: point.input + point.output + point.read, input: point.input, output: point.output, cache: point.read, read: point.read, write: point.write }));
}

export function mergeUsageHistory(existing: UsageHistoryPoint[], records: UsageRecord[]): UsageHistoryPoint[] {
  const touchedDays = new Set(records.map((record) => bucketTime(record.time, 'day')));
  const next = existing.filter((point) => !touchedDays.has(point.day));
  const byKey = new Map<string, UsageHistoryPoint>();
  for (const record of records) {
    const day = bucketTime(record.time, 'day');
    const key = `${day}:${record.model}`;
    const current = byKey.get(key) ?? { day, model: record.model, name: record.model, ...emptyTokens() };
    for (const metric of Object.keys(current) as (keyof UsageHistoryPoint)[]) {
      if (metric === 'day' || metric === 'model' || metric === 'name') continue;
      current[metric] += record[metric];
    }
    byKey.set(key, current);
  }
  return [...next, ...byKey.values()].sort((a, b) => a.day - b.day || a.model.localeCompare(b.model)).slice(-50_000);
}

export function usageRecord(message: Message): UsageRecord | null {
  if (message.role !== 'assistant') return null;
  const tokens = message.tokens;
  if (!tokens || typeof tokens !== 'object') return null;
  const input = tokens.input;
  const output = tokens.output;
  const read = tokens.cache?.read;
  const write = tokens.cache?.write;
  const created = message.time?.created;
  const completed = message.time?.completed;
  // Skip messages with missing/partial token metadata (e.g. aborted or failed
  // requests) instead of failing the whole aggregation.
  if (![input, output, read, write, created].every((n) => Number.isFinite(n) && n >= 0)) {
    return null;
  }
  // These are disjoint OpenCode counters. Reasoning is already part of output;
  // cache writes are retained as source metadata but are not usage counted.
  return { id: `${message.sessionID}/${message.id}`, model: modelKey(message.providerID, message.modelID),
    time: created, duration: typeof completed === 'number' && Number.isFinite(completed) && completed >= created ? completed - created : undefined,
    input, output, read, write, cache: read, total: input + output + read };
}

export function bucketTime(time: number, grain: UsageGrain): number {
  const date = new Date(time);
  date.setMinutes(0, 0, 0);
  if (grain !== 'hour') date.setHours(0);
  if (grain === 'month') date.setDate(1);
  return date.getTime();
}

export function aggregateUsage(records: UsageRecord[], models: UsageModel[], start: number, end: number, grain: UsageGrain) {
  const rows = new Map(models.map((model) => [model.key, { ...model, ...emptyTokens() }]));
  const buckets = new Map<number, Map<string, TokenCounts>>();
  const cursor = new Date(bucketTime(start, grain));
  while (cursor.getTime() < end) {
    if (buckets.size >= 1500) throw new Error('Too many chart buckets');
    buckets.set(cursor.getTime(), new Map());
    if (grain === 'hour') cursor.setTime(cursor.getTime() + 3_600_000);
    else if (grain === 'day') cursor.setDate(cursor.getDate() + 1);
    else cursor.setMonth(cursor.getMonth() + 1);
  }
  const seen = new Set<string>();
  const total = emptyTokens();
  for (const record of records) {
    const row = rows.get(record.model);
    if (!row || record.time < start || record.time >= end || seen.has(record.id)) continue;
    seen.add(record.id);
    const bucket = buckets.get(bucketTime(record.time, grain));
    if (!bucket) continue;
    const value = bucket.get(record.model) ?? emptyTokens();
    for (const key of Object.keys(total) as (keyof TokenCounts)[]) {
      total[key] += record[key];
      row[key] += record[key];
      value[key] += record[key];
    }
    bucket.set(record.model, value);
  }
  return { total, rows: [...rows.values()], buckets: [...buckets].map(([time, models]) => ({ time, models })) };
}
