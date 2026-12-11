import { beforeEach, describe, expect, test } from 'bun:test';

import {
  createChatDraftIdentity,
  readChatDraft,
  writeChatDraft,
} from './chatDraftPersistence';
import { migrateLegacyChatInputDrafts } from './legacyChatDraftMigration';
import { getDeferredSafeStorage, getSafeStorage } from '@/stores/utils/safeStorage';

const storage = getSafeStorage();
const envelopeStorage = getDeferredSafeStorage();

const LEGACY_DRAFT_PREFIX = 'openchamber_chat_input_draft_';
const LEGACY_MENTIONS_PREFIX = 'openchamber_chat_confirmed_mentions_';

const resolvers = {
  getRuntimeKey: () => 'runtime-test',
  getCurrentDirectory: () => '/current-dir',
  getSessionDirectory: (sessionId: string) => (sessionId === 'session-known' ? '/repo-known' : null),
};

describe('legacyChatDraftMigration', () => {
  beforeEach(() => {
    envelopeStorage.removeItem('openchamber.chatDrafts.v2');
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && (key.startsWith(LEGACY_DRAFT_PREFIX) || key.startsWith(LEGACY_MENTIONS_PREFIX))) {
        storage.removeItem(key);
      }
    }
  });

  test('migrates a session draft with confirmed mentions and removes legacy keys', () => {
    storage.setItem(`${LEGACY_DRAFT_PREFIX}session-known`, 'hello world');
    storage.setItem(`${LEGACY_MENTIONS_PREFIX}session-known`, JSON.stringify(['a.ts', 'b.ts']));

    const result = migrateLegacyChatInputDrafts(resolvers);

    expect(result).toEqual({ migratedCount: 1, keptCount: 0 });
    const identity = createChatDraftIdentity('runtime-test', '/repo-known', 'session-known')!;
    expect(readChatDraft(identity)).toEqual({ text: 'hello world', confirmedMentions: new Set(['a.ts', 'b.ts']) });
    expect(storage.getItem(`${LEGACY_DRAFT_PREFIX}session-known`)).toBeNull();
    expect(storage.getItem(`${LEGACY_MENTIONS_PREFIX}session-known`)).toBeNull();
  });

  test('migrates the new-session draft into the current directory slot', () => {
    storage.setItem(`${LEGACY_DRAFT_PREFIX}new`, 'fresh prompt');

    const result = migrateLegacyChatInputDrafts(resolvers);

    expect(result).toEqual({ migratedCount: 1, keptCount: 0 });
    const identity = createChatDraftIdentity('runtime-test', '/current-dir', null)!;
    expect(readChatDraft(identity).text).toBe('fresh prompt');
    expect(storage.getItem(`${LEGACY_DRAFT_PREFIX}new`)).toBeNull();
  });

  test('keeps the legacy key when the session directory cannot be resolved', () => {
    storage.setItem(`${LEGACY_DRAFT_PREFIX}session-unknown`, 'unresolved');

    const result = migrateLegacyChatInputDrafts(resolvers);

    expect(result).toEqual({ migratedCount: 0, keptCount: 1 });
    expect(storage.getItem(`${LEGACY_DRAFT_PREFIX}session-unknown`)).toBe('unresolved');
    expect(readChatDraft(createChatDraftIdentity('runtime-test', '/current-dir', null)!).text).toBe('');
  });

  test('keeps an existing newer draft and only drops the stale legacy key', () => {
    const identity = createChatDraftIdentity('runtime-test', '/repo-known', 'session-known')!;
    writeChatDraft(identity, 'newer draft', []);
    storage.setItem(`${LEGACY_DRAFT_PREFIX}session-known`, 'older draft');

    const result = migrateLegacyChatInputDrafts(resolvers);

    expect(result).toEqual({ migratedCount: 1, keptCount: 0 });
    expect(readChatDraft(identity).text).toBe('newer draft');
    expect(storage.getItem(`${LEGACY_DRAFT_PREFIX}session-known`)).toBeNull();
  });
});
