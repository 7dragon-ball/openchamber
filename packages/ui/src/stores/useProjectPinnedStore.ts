import { create } from 'zustand';
import { getDeferredSafeStorage } from './utils/safeStorage';

const PROJECT_PINNED_STORAGE_KEY = 'oc.projects.pinned';
const safeStorage = getDeferredSafeStorage();

const readPinned = (): Set<string> => {
  try {
    const parsed: unknown = JSON.parse(safeStorage.getItem(PROJECT_PINNED_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((item) => String(item ?? '')).filter(Boolean));
  } catch {
    return new Set();
  }
};

const persistPinned = (ids: Set<string>): void => {
  try {
    safeStorage.setItem(PROJECT_PINNED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    void undefined;
  }
};

type ProjectPinnedStore = {
  ids: Set<string>;
  toggle: (projectId: string) => void;
};

export const useProjectPinnedStore = create<ProjectPinnedStore>((set, get) => ({
  ids: readPinned(),
  toggle: (projectId) => {
    const next = new Set(get().ids);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    set({ ids: next });
    persistPinned(next);
  },
}));
