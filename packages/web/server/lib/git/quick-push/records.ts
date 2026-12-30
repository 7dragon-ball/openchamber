import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const QUICK_PUSH_SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{4,128}$/;
const MAX_RECORDS = 20;
const missingFileSchema = z.object({ code: z.literal('ENOENT') });

const i18nParamsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
).optional();

const stepSchema = z.object({
  key: z.enum(['check', 'commit', 'sync', 'push']),
  status: z.enum(['pending', 'running', 'done', 'failed', 'skipped']),
});

export const quickPushStoredRecordSchema = z.object({
  id: z.string().min(1).max(256),
  stage: z.enum(['success', 'noop', 'failed', 'cancelled']),
  directory: z.string().max(4096),
  repoUrl: z.string().max(4096),
  branch: z.string().max(1024),
  statusKey: z.string().min(1).max(256),
  statusParams: i18nParamsSchema,
  steps: z.array(stepSchema).max(8).optional(),
  error: z.string().max(16_384).nullable(),
  errorKey: z.string().max(256).optional(),
  errorParams: i18nParamsSchema,
  createdAt: z.number().finite(),
  contextSharedAt: z.number().finite().optional(),
});

export type QuickPushStoredRecord = z.infer<typeof quickPushStoredRecordSchema>;

const parseRecords = (raw: string) => {
  try {
    const parsedArray = z.array(z.unknown()).safeParse(JSON.parse(raw));
    if (!parsedArray.success) return [];
    const records: QuickPushStoredRecord[] = [];
    for (const item of parsedArray.data) {
      const parsed = quickPushStoredRecordSchema.safeParse(item);
      if (parsed.success) records.push(parsed.data);
    }
    return records;
  } catch {
    return [];
  }
};

export const createQuickPushRecordsStore = ({ dataDir }: { dataDir: string }) => {
  const directory = path.join(dataDir, 'quick-push-records');
  const chains = new Map<string, Promise<unknown>>();

  const fileOf = (sessionId: string) => {
    if (!QUICK_PUSH_SESSION_ID_PATTERN.test(sessionId)) throw new TypeError(`Not a session id: ${sessionId}`);
    return path.join(directory, `${sessionId}.json`);
  };

  const read = async (sessionId: string) => {
    const file = fileOf(sessionId);
    try {
      return parseRecords(await fs.readFile(file, 'utf8'));
    } catch (error) {
      if (missingFileSchema.safeParse(error).success) return [];
      throw error;
    }
  };

  const write = async (file: string, records: QuickPushStoredRecord[]) => {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(records), { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.rename(temporary, file);
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  };

  const queue = <Result>(sessionId: string, task: () => Promise<Result>): Promise<Result> => {
    const previous = chains.get(sessionId) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.catch(() => undefined);
    chains.set(sessionId, settled);
    void settled.then(() => {
      if (chains.get(sessionId) === settled) chains.delete(sessionId);
    });
    return run;
  };

  const list = (sessionId: string) => queue(sessionId, () => read(sessionId));

  const save = (sessionId: string, record: QuickPushStoredRecord) => queue(sessionId, async () => {
    const parsed = quickPushStoredRecordSchema.parse(record);
    const existing = await read(sessionId);
    const index = existing.findIndex((candidate) => candidate.id === parsed.id);
    const merged = index >= 0
      ? existing.map((candidate, position) => (
        position === index
          ? { ...parsed, contextSharedAt: parsed.contextSharedAt ?? candidate.contextSharedAt }
          : candidate
      ))
      : [...existing, parsed];
    const next = merged
      .sort((left, right) => left.createdAt - right.createdAt)
      .slice(-MAX_RECORDS);
    await write(fileOf(sessionId), next);
    return next.find((candidate) => candidate.id === parsed.id) ?? parsed;
  });

  return { list, save };
};

export type QuickPushRecordsStore = ReturnType<typeof createQuickPushRecordsStore>;
