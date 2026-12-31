let pendingRunFusionKey: string | null = null;
const listeners = new Set<() => void>();

export const requestRunFusion = (runKey: string): void => {
  pendingRunFusionKey = runKey;
  for (const listener of listeners) listener();
};

export const consumeRunFusionRequest = (runKey: string): boolean => {
  if (pendingRunFusionKey !== runKey) return false;
  pendingRunFusionKey = null;
  return true;
};

export const subscribeRunFusionRequest = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
