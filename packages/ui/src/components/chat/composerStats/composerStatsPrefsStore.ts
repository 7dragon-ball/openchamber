import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createDeferredSafeJSONStorage } from '@/stores/utils/safeStorage';

export type ComposerStatsMode = 'detailed' | 'compact';

type ComposerStatsPrefsState = {
    /** 状态栏展示模式：detailed（默认）/ compact（仅速度与命中率） */
    mode: ComposerStatsMode;
    setMode: (mode: ComposerStatsMode) => void;
};

/**
 * 输入框下方状态栏的展示偏好（仅影响展示，统计与记账保持完整）。
 * 本机偏好，走 localStorage，不进服务端 settings 契约。
 */
export const useComposerStatsPrefs = create<ComposerStatsPrefsState>()(
    persist(
        (set) => ({
            mode: 'detailed',
            setMode: (mode) => set({ mode }),
        }),
        {
            name: 'composer-stats-prefs',
            storage: createDeferredSafeJSONStorage(),
            partialize: (state) => ({ mode: state.mode }),
        },
    ),
);
