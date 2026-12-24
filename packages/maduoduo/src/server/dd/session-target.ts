import { z } from 'zod';

import type { DdRuntimeDeps } from './runtime.js';
import type { DdStore } from './store.js';

export interface DdResolvedSession {
  ok: true;
  sessionId: string;
  name?: string;
  workspace?: string;
}

export interface DdResolveError {
  ok: false;
  error: 'snapshot_missing' | 'no_default';
}

type GetSession = DdRuntimeDeps['getSession'];

const sessionLocationSchema = z.object({
  ok: z.boolean().optional(),
  data: z.object({
    location: z.object({ directory: z.string() }).optional(),
    directory: z.string().optional(),
  }).optional(),
  location: z.object({ directory: z.string() }).optional(),
  directory: z.string().optional(),
});

const snapshotWorkspaceOf = (store: DdStore, openId: string, chatId: string, sessionId: string): string => {
  const items = store.snapshots.get(openId, chatId)?.sessions ?? [];
  const match = items.find((item) => item.sessionId === sessionId);
  return match?.workspace ?? '';
};

const lookupSessionWorkspace = async (getSession: GetSession, sessionId: string): Promise<string> => {
  if (!getSession) return '';
  try {
    const parsed = sessionLocationSchema.safeParse(await getSession(sessionId));
    if (!parsed.success) return '';
    const { ok, data, location, directory } = parsed.data;
    if (ok === true && data) return data.location?.directory ?? data.directory ?? '';
    return location?.directory ?? directory ?? '';
  } catch {
    return '';
  }
};

export const resolveDdSession = async (
  store: DdStore,
  getSession: GetSession,
  index: number | null,
  openId: string,
  chatId: string,
): Promise<DdResolvedSession | DdResolveError> => {
  if (index !== null && index !== undefined) {
    const snapshot = store.snapshots.resolveIndex(openId, chatId, index);
    if (!snapshot?.sessionId) return { ok: false, error: 'snapshot_missing' };
    return { ok: true, sessionId: snapshot.sessionId, name: snapshot.name, workspace: snapshot.workspace };
  }
  const defaultId = store.getDefault(openId, chatId);
  if (!defaultId) return { ok: false, error: 'no_default' };
  const workspace = snapshotWorkspaceOf(store, openId, chatId, defaultId) || await lookupSessionWorkspace(getSession, defaultId);
  return workspace ? { ok: true, sessionId: defaultId, workspace } : { ok: true, sessionId: defaultId };
};
