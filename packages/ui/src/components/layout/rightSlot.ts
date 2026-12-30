import { create } from 'zustand';
import type { ContextZone } from '@/lib/workspace/zones';

type RightSlotState = {
  chatCovered: boolean;
};

export const useRightSlotStore = create<RightSlotState>(() => ({
  chatCovered: false,
}));

export const setChatCovered = (covered: boolean): void => {
  if (useRightSlotStore.getState().chatCovered !== covered) useRightSlotStore.setState({ chatCovered: covered });
};

export const isZoneCoveredByPage = (zone: ContextZone, chatCovered: boolean): boolean =>
  zone === 'bottom' && chatCovered;
