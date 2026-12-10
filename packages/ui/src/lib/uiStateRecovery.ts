import { hasDesktopInvoke, invokeDesktop, isElectronShell } from '@/lib/desktop';

// localStorage keys that hold transient UI / view state and per-directory
// metadata caches. This is an explicit allowlist of what a self-heal clears —
// NOT a "clear everything except X" list — so user data and preferences are
// never touched by accident. Preserved on purpose:
//   - project list (`projects-store`, `projects`, `oc.projects.pinned`, `pinnedDirectories`)
//   - pinned sessions (`oc.sessions.pinned`)
//   - session folders/grouping (`session-folders-store`, `oc.sessions.folders`,
//     `oc.sessions.folderCollapse`, `oc.sessions.groupOrder`)
//   - chat drafts (`openchamber_chat_input_draft_*`, `openchamber_chat_confirmed_mentions_*`,
//     `openchamber.chatDrafts.v2`)
//   - provider/model/agent config (`config-store`) and all user preferences/API keys
const UI_STATE_LOCAL_STORAGE_KEYS = [
  'ui-store',
  'files-view-tabs-store',
  'model-picker-collapsed-sections',
  'session-display-mode',
  'mobile-session-tree',
  'mobile-worktree-order',
  'multirun-store',
  'file-search-store',
  'oc.sessions.expandedParents',
  'oc.sessions.expandedParents.v2',
  'oc.sessions.groupCollapse',
  'oc.sessions.projectCollapse',
  'oc.sessions.activeSessionByProject',
  'oc.git.actionTab',
  'oc.worktreeMap',
];

// Per-directory metadata caches written by sync/persist-cache.ts
// (`oc.dir.<head>.<hash>.{vcs,projectMeta,icon,sessions}`).
const UI_STATE_LOCAL_STORAGE_PREFIXES = ['oc.dir.'];

let selfHealRequested = false;

/**
 * Remove only the known transient UI state from localStorage and clear
 * sessionStorage entirely. Returns the removed localStorage keys so the caller
 * can log exactly what was dropped.
 */
export const clearRecoverableUiState = (): string[] => {
  const removed: string[] = [];
  if (typeof window === 'undefined') {
    return removed;
  }

  try {
    const storage = window.localStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (!key) continue;
      if (
        UI_STATE_LOCAL_STORAGE_KEYS.includes(key)
        || UI_STATE_LOCAL_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        storage.removeItem(key);
        removed.push(key);
      }
    }
  } catch (error) {
    console.warn('[recovery] failed to clear UI state storage', error);
  }

  try {
    window.sessionStorage.clear();
  } catch {
    // sessionStorage may be unavailable; nothing else to do.
  }

  return removed;
};

/**
 * Last-resort recovery for a renderer stuck on stale persisted state. Clears
 * the Chromium runtime caches (main process) and the transient UI state
 * (renderer), then reloads. Runs at most once per window per app launch: the
 * main process holds the guard and will refuse a second attempt, so a page that
 * is still broken after the reload falls through to the normal failure UI
 * instead of looping.
 */
export const runUiStateSelfHeal = async (reason: string): Promise<boolean> => {
  if (typeof window === 'undefined' || !isElectronShell() || !hasDesktopInvoke()) {
    return false;
  }
  if (selfHealRequested) {
    return false;
  }
  selfHealRequested = true;

  try {
    const result = await invokeDesktop<{ cleared?: boolean; alreadyAttempted?: boolean }>(
      'desktop_clear_runtime_caches',
    );
    if (!result?.cleared) {
      console.warn(`[recovery] self-heal not applied (${reason})`, result);
      return false;
    }

    const removed = clearRecoverableUiState();
    console.warn(
      `[recovery] UI state self-heal (${reason}): cleared ${removed.length} localStorage key(s) + sessionStorage`,
    );
    window.location.reload();
    return true;
  } catch (error) {
    console.warn(`[recovery] self-heal failed (${reason})`, error);
    return false;
  }
};
