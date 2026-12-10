import { describe, expect, test } from "bun:test";
import type { Message } from "@/lib/opencode/model";
import { aggregateUsage, bucketTime, historyToRecords, mergeUsageHistory, modelKey, usageRecord, type UsageHistoryPoint, type UsageModel, type UsageRecord } from "./usage-analytics";

const assistant = (overrides: Record<string, unknown> = {}): Message =>
  ({
    id: "msg_1",
    sessionID: "sess_1",
    role: "assistant",
    time: { created: 1_700_000_000_000 },
    providerID: "p",
    modelID: "m",
    tokens: { input: 100, output: 50, reasoning: 30, cache: { read: 10, write: 5 } },
    ...overrides,
  }) as unknown as Message;

describe("usageRecord", () => {
  test("returns null for non-assistant messages", () => {
    expect(usageRecord({ ...assistant(), role: "user" } as unknown as Message)).toBeNull();
  });

  test("returns null when tokens are missing", () => {
    expect(usageRecord(assistant({ tokens: undefined }))).toBeNull();
  });

  test("returns null when cache tokens are missing", () => {
    expect(usageRecord(assistant({ tokens: { input: 1, output: 1, reasoning: 0 } }))).toBeNull();
  });

  test("computes total as input+output+cache-read without double-counting reasoning", () => {
    const result = usageRecord(assistant())!;
    expect(result.input).toBe(100);
    expect(result.output).toBe(50);
    expect(result.read).toBe(10);
    expect(result.write).toBe(5);
    expect(result.cache).toBe(10);
    expect(result.total).toBe(160);
  });

  test("builds a stable id and model key", () => {
    const result = usageRecord(assistant())!;
    expect(result.id).toBe("sess_1/msg_1");
    expect(result.model).toBe(modelKey("p", "m"));
  });
});

describe("bucketTime", () => {
  test("hour grain truncates to the hour", () => {
    expect(bucketTime(new Date(2024, 0, 15, 13, 45, 30).getTime(), "hour")).toBe(new Date(2024, 0, 15, 13).getTime());
  });

  test("day grain truncates to local midnight", () => {
    expect(bucketTime(new Date(2024, 0, 15, 13, 45, 30).getTime(), "day")).toBe(new Date(2024, 0, 15).getTime());
  });

  test("month grain truncates to the first of the month", () => {
    expect(bucketTime(new Date(2024, 3, 15, 13, 45, 30).getTime(), "month")).toBe(new Date(2024, 3, 1).getTime());
  });
});

const model = (key: string, name: string): UsageModel => ({ key, name });

const record = (id: string, key: string, time: number, tokens: Partial<Omit<UsageRecord, "id" | "model" | "time">> = {}): UsageRecord => ({
  id,
  model: key,
  time,
  total: 0,
  input: 0,
  output: 0,
  cache: 0,
  read: 0,
  write: 0,
  ...tokens,
});

describe("aggregateUsage", () => {
  const start = new Date(2024, 0, 1).getTime();
  const end = new Date(2024, 0, 3).getTime();

  test("creates buckets for the full range", () => {
    const result = aggregateUsage([], [model("k", "n")], start, end, "day");
    expect(result.buckets).toHaveLength(2);
    expect(result.buckets[0].time).toBe(new Date(2024, 0, 1).getTime());
    expect(result.buckets[1].time).toBe(new Date(2024, 0, 2).getTime());
  });

  test("deduplicates records by id", () => {
    const item = record("dup", "k", new Date(2024, 0, 1, 5).getTime(), { total: 10, input: 10 });
    const result = aggregateUsage([item, item], [model("k", "n")], start, end, "day");
    expect(result.total.total).toBe(10);
  });

  test("excludes records outside the time range", () => {
    const inRange = record("a", "k", new Date(2024, 0, 1, 5).getTime(), { total: 10, input: 10 });
    const before = record("b", "k", new Date(2023, 11, 31, 23).getTime(), { total: 100, input: 100 });
    const atEnd = record("c", "k", new Date(2024, 0, 3).getTime(), { total: 100, input: 100 });
    const result = aggregateUsage([inRange, before, atEnd], [model("k", "n")], start, end, "day");
    expect(result.total.total).toBe(10);
  });

  test("excludes records for models outside the configured set", () => {
    const known = record("a", "k", new Date(2024, 0, 1, 5).getTime(), { total: 10, input: 10 });
    const unknown = record("b", "other", new Date(2024, 0, 1, 5).getTime(), { total: 100, input: 100 });
    const result = aggregateUsage([known, unknown], [model("k", "n")], start, end, "day");
    expect(result.total.total).toBe(10);
  });

  test("keeps zero-usage rows for configured models", () => {
    const result = aggregateUsage([], [model("a", "A"), model("b", "B")], start, end, "day");
    expect(result.rows).toHaveLength(2);
    expect(result.rows.every((row) => row.total === 0)).toBe(true);
  });
});

describe("usage history", () => {
  test("replaces rescanned days and preserves older cumulative totals", () => {
    const oldDay = new Date(2023, 11, 31).getTime();
    const rescannedDay = new Date(2024, 0, 1).getTime();
    const existing: UsageHistoryPoint[] = [
      { day: oldDay, model: "old", name: "Old", total: 20, input: 20, output: 0, cache: 0, read: 0, write: 0 },
      { day: rescannedDay, model: "k", name: "K", total: 99, input: 99, output: 0, cache: 0, read: 0, write: 0 },
    ];
    const current = [record("a", "k", rescannedDay + 1, { total: 10, input: 10 })];
    const result = mergeUsageHistory(existing, current);
    expect(result).toHaveLength(2);
    expect(result.find((point) => point.day === oldDay)?.total).toBe(20);
    expect(result.find((point) => point.day === rescannedDay)?.total).toBe(10);
  });

  test("turns daily history into aggregate records", () => {
    const day = new Date(2024, 0, 1).getTime();
    const points: UsageHistoryPoint[] = [
      { day, model: "k", name: "K", total: 12, input: 7, output: 5, cache: 0, read: 0, write: 0 },
    ];
    const result = historyToRecords(points)[0];
    expect(result.id).toBe(`history/${day}/k`);
    expect(result.model).toBe("k");
    expect(result.time).toBe(day);
    expect(result.total).toBe(12);
  });
});
