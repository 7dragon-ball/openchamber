import React from 'react';

import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getFeishuReminder, withFeishuReminder } from '@/lib/sessionReviewMetadata';
import { cn } from '@/lib/utils';
import { patchSessionMetadata } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSession } from '@/sync/sync-context';
import { useFeishuReminderDraftStore } from '@maduoduo/ui/stores/useFeishuReminderDraftStore';

interface FeishuStatusSnapshot {
  configured?: boolean;
  bound?: boolean;
  notifyOnCompletion?: boolean;
}

type FeishuReminderButtonProps = {
  sessionId: string | null;
  directory?: string;
  footerIconButtonClass: string;
  iconSizeClass: string;
  withTooltip?: boolean;
};

export const FeishuReminderButton = React.memo(function FeishuReminderButton({
  sessionId,
  directory,
  footerIconButtonClass,
  iconSizeClass,
  withTooltip = false,
}: FeishuReminderButtonProps) {
  const { t } = useI18n();
  const session = useSession(sessionId ?? '', directory);
  const draftOpen = useSessionUIStore((state) => state.newSessionDraft.open);
  const draftId = useSessionUIStore((state) => state.newSessionDraft.draftId);
  const draftReminder = useFeishuReminderDraftStore((state) => state.draftId === draftId && state.enabled);
  const setDraftReminder = useFeishuReminderDraftStore((state) => state.setForDraft);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [completionEnabled, setCompletionEnabled] = React.useState<boolean | null>(null);
  const [pending, setPending] = React.useState(false);
  const statusRequestRef = React.useRef(0);
  const supported = !isVSCodeRuntime();
  const enabled = sessionId ? getFeishuReminder(session) : draftOpen && draftReminder;

  const loadStatus = React.useCallback(async () => {
    const requestId = statusRequestRef.current + 1;
    statusRequestRef.current = requestId;
    setConfigured(null);
    setCompletionEnabled(null);
    if (!supported) {
      setConfigured(false);
      setCompletionEnabled(false);
      return null;
    }
    try {
      const response = await runtimeFetch('/api/feishu/status');
      const status: FeishuStatusSnapshot | null = response.ok
        ? await response.json().catch(() => null)
        : null;
      if (statusRequestRef.current !== requestId) return null;
      setConfigured(status?.configured === true && status?.bound === true);
      setCompletionEnabled(status?.notifyOnCompletion === true);
      return status;
    } catch {
      if (statusRequestRef.current === requestId) {
        setConfigured(false);
        setCompletionEnabled(false);
      }
      return null;
    }
  }, [supported]);

  React.useEffect(() => {
    const refresh = () => { void loadStatus(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    void loadStatus();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      statusRequestRef.current += 1;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [loadStatus]);

  const canSend = supported && configured === true && completionEnabled === true;
  const show = supported && (enabled || canSend);

  const ariaLabel = enabled
    ? t('chat.chatInput.feishuReminder.disable')
    : canSend
      ? t('chat.chatInput.feishuReminder.enable')
      : t('chat.chatInput.feishuReminder.completionDisabled');
  const tooltipLabel = enabled
    ? t('chat.chatInput.feishuReminder.on')
    : t('chat.chatInput.feishuReminder.off');

  const handleToggle = async () => {
    if (pending) return;
    const next = !enabled;
    if (!sessionId) {
      if (next && !canSend) {
        toast.error(t('chat.chatInput.feishuReminder.completionDisabled'));
        return;
      }
      setDraftReminder(draftId, next);
      return;
    }
    setPending(true);
    try {
      const status = await loadStatus();
      const allowed = status?.configured === true
        && status?.bound === true
        && status?.notifyOnCompletion === true;
      if (next && !allowed) {
        toast.error(t('chat.chatInput.feishuReminder.completionDisabled'));
        return;
      }
      const targetDirectory = useSessionUIStore.getState().getDirectoryForSession(sessionId) || directory;
      await patchSessionMetadata(sessionId, targetDirectory, (metadata) => withFeishuReminder(metadata, next));
    } catch (error) {
      console.warn('Failed to save Feishu reminder setting:', error);
      toast.error(t('settings.feishu.credentials.saveFailed'));
    } finally {
      setPending(false);
    }
  };

  if (!show) return null;

  const button = (
    <button
      type="button"
      className={cn(
        footerIconButtonClass,
        'rounded-md hover:bg-interactive-hover',
        !enabled && (!sessionId ? 'text-foreground' : 'text-muted-foreground'),
      )}
      onMouseDown={(event) => { event.preventDefault(); }}
      onPointerDownCapture={(event) => {
        if (event.pointerType === 'touch') event.preventDefault();
      }}
      onClick={() => void handleToggle()}
      disabled={pending}
      aria-label={ariaLabel}
      aria-pressed={enabled}
      {...(withTooltip ? {} : { title: tooltipLabel })}
    >
      <Icon
        name={enabled ? 'feishu-reminder-on' : 'feishu-reminder-off'}
        className={cn(
          iconSizeClass,
          !enabled && 'dark:text-foreground',
          !sessionId && 'dark:opacity-30',
          !enabled && !sessionId && 'opacity-30',
        )}
        style={enabled ? { color: 'var(--status-info)' } : undefined}
      />
    </button>
  );

  if (!withTooltip) return button;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{tooltipLabel}</TooltipContent>
    </Tooltip>
  );
});
