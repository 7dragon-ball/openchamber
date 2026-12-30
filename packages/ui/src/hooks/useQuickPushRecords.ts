import React from 'react';

import { useGitQuickPushStore } from '@maduoduo/ui/stores/useGitQuickPushStore';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

export const useQuickPushRecords = (sessionId: string | null) => {
  React.useEffect(() => {
    if (!sessionId) return;
    const load = () => {
      void useGitQuickPushStore.getState().loadRecords(sessionId);
    };
    load();
    const onVisibilityChange = () => {
      if (!document.hidden) load();
    };
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'quick-push-records-changed' && event.sessionId === sessionId) load();
    });
    return () => {
      unsubscribe();
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [sessionId]);
};
