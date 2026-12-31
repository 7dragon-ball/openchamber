import React from 'react';
import { useProjectPinnedStore } from '@/stores/useProjectPinnedStore';

export const usePinnedProjectOrder = <T extends { id: string }>(projects: readonly T[]): T[] => {
  const pinned = useProjectPinnedStore((state) => state.ids);
  return React.useMemo(
    () => [...projects].sort((left, right) => Number(pinned.has(right.id)) - Number(pinned.has(left.id))),
    [pinned, projects],
  );
};
