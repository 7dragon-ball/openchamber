import {
  createChatDraftIdentity,
  readChatDraft,
  writeChatDraft,
  type ChatDraftIdentity,
} from '@/lib/chatDraftPersistence';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const LEGACY_DRAFT_KEY_PREFIX = 'openchamber_chat_input_draft_';
const LEGACY_MENTIONS_KEY_PREFIX = 'openchamber_chat_confirmed_mentions_';
const LEGACY_NEW_SESSION_ID = 'new';

export type LegacyDraftMigrationResolvers = {
  getRuntimeKey: () => string;
  getCurrentDirectory: () => string | null;
  getSessionDirectory: (sessionId: string) => string | null;
};

export type LegacyDraftMigrationResult = {
  migratedCount: number;
  keptCount: number;
};

type LegacyDraftEntry = {
  sessionId: string;
  text: string;
  confirmedMentions: string[];
  legacyKeys: string[];
};

const collectLegacyDraftEntries = (): LegacyDraftEntry[] => {
  const storage = getSafeStorage();
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key) continue;
    if (key.startsWith(LEGACY_DRAFT_KEY_PREFIX) || key.startsWith(LEGACY_MENTIONS_KEY_PREFIX)) {
      keys.push(key);
    }
  }

  const entries = new Map<string, LegacyDraftEntry>();
  for (const key of keys) {
    const prefix = key.startsWith(LEGACY_DRAFT_KEY_PREFIX)
      ? LEGACY_DRAFT_KEY_PREFIX
      : LEGACY_MENTIONS_KEY_PREFIX;
    const sessionId = key.slice(prefix.length);
    if (!sessionId) continue;
    const entry = entries.get(sessionId) ?? { sessionId, text: '', confirmedMentions: [], legacyKeys: [] };
    if (prefix === LEGACY_DRAFT_KEY_PREFIX) {
      const raw = storage.getItem(key);
      if (typeof raw === 'string') entry.text = raw;
    } else {
      try {
        const parsed: unknown = JSON.parse(storage.getItem(key) ?? '');
        if (Array.isArray(parsed)) {
          entry.confirmedMentions = parsed.filter((mention): mention is string => typeof mention === 'string');
        }
      } catch {
        // Malformed mention payloads are treated as absent.
      }
    }
    entry.legacyKeys.push(key);
    entries.set(sessionId, entry);
  }
  return [...entries.values()];
};

const removeLegacyKeys = (keys: string[]): void => {
  const storage = getSafeStorage();
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // Leave the key in place; a later run retries the migration.
    }
  }
};

const resolveLegacyDraftIdentity = (
  resolvers: LegacyDraftMigrationResolvers,
  entry: LegacyDraftEntry,
): ChatDraftIdentity | null => {
  if (entry.sessionId === LEGACY_NEW_SESSION_ID) {
    return createChatDraftIdentity(resolvers.getRuntimeKey(), resolvers.getCurrentDirectory(), null);
  }
  return createChatDraftIdentity(
    resolvers.getRuntimeKey(),
    resolvers.getSessionDirectory(entry.sessionId),
    entry.sessionId,
  );
};

/**
 * One-shot upgrade path from the 1.x draft storage (per-session
 * `openchamber_chat_input_draft_*` keys) into the v2 per-directory envelope.
 * Resolvable drafts are folded into `openchamber.chatDrafts.v2` and their
 * legacy keys removed; keys whose session/directory cannot be resolved yet are
 * kept so a later run can retry — nothing is dropped silently. An existing
 * newer draft always wins over the stale legacy content.
 */
export const migrateLegacyChatInputDrafts = (
  resolvers: LegacyDraftMigrationResolvers,
): LegacyDraftMigrationResult => {
  let migratedCount = 0;
  let keptCount = 0;
  for (const entry of collectLegacyDraftEntries()) {
    if (!entry.text && entry.confirmedMentions.length === 0) {
      removeLegacyKeys(entry.legacyKeys);
      continue;
    }
    const identity = resolveLegacyDraftIdentity(resolvers, entry);
    if (!identity) {
      keptCount += 1;
      continue;
    }
    if (!readChatDraft(identity).text) {
      writeChatDraft(identity, entry.text, entry.confirmedMentions);
    }
    removeLegacyKeys(entry.legacyKeys);
    migratedCount += 1;
  }
  if (migratedCount > 0 || keptCount > 0) {
    console.info(`[draft-migration] migrated ${migratedCount} legacy chat draft(s), kept ${keptCount} for a later run`);
  }
  return { migratedCount, keptCount };
};
