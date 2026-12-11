import React from 'react';
import { useAllSessionStatuses } from '@/sync/sync-context';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

type RunningIndicatorProps = {
  className?: string;
};

export const RunningIndicator: React.FC<RunningIndicatorProps> = ({ className }) => {
  const { t } = useI18n();
  const allStatuses = useAllSessionStatuses();

  const hasRunningSession = React.useMemo(() => {
    for (const sessionId of Object.keys(allStatuses)) {
      const status = allStatuses[sessionId];
      if (status?.type === 'busy' || status?.type === 'retry') {
        return true;
      }
    }
    return false;
  }, [allStatuses]);

  if (!hasRunningSession) {
    return null;
  }

  return (
    <div
      className={cn(
        'relative h-[3px] w-full overflow-hidden bg-[var(--primary-base)]/10',
        className,
      )}
      role="status"
      aria-label={t('chat.runningIndicator.aria')}
    >
      <div className="absolute inset-0 animate-running-indicator bg-gradient-to-r from-transparent via-[var(--primary-base)]/60 to-transparent" />
    </div>
  );
};
