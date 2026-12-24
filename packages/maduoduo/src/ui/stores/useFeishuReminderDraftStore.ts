import { create } from 'zustand';

interface FeishuReminderDraftState {
  draftId: number | null;
  enabled: boolean;
  setForDraft: (draftId: number, enabled: boolean) => void;
}

export const useFeishuReminderDraftStore = create<FeishuReminderDraftState>()((set) => ({
  draftId: null,
  enabled: false,
  setForDraft: (draftId, enabled) => set({ draftId, enabled }),
}));

export const isFeishuReminderDraftEnabled = (draftId: number): boolean => {
  const state = useFeishuReminderDraftStore.getState();
  return state.draftId === draftId && state.enabled;
};
