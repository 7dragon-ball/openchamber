import React from 'react';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { FusionIcon } from '@/components/icons/FusionIcon';
import { canUseElectronDesktopIPC, getMiniChatRuntimeArgs, invokeDesktop } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { getMultiRunIdentity } from '@/lib/multirun/identity';
import { requestRunFusion } from '@/lib/multirun/fusionRequest';
import { setSessionPinList } from '@/sync/session-pins';
import { summarizeSessionToNewSession } from '@/sync/session-summary';
import { useUIStore } from '@/stores/useUIStore';
import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import type { StartSessionWorktreeMenuLoadArgs, StartSessionWorktreeMenuLoadResult } from '../sessionWorktreeMenu';
import { SessionMenuItemHint } from '../../SessionMenuItemHint';
import type { SessionMenuSlots } from './sessionMenuSlots';

type SessionMenuWork = {
  inWork: boolean;
  toggle: () => void;
} | 'blocked-by-pin';

type SessionMenuFolders = {
  ownerKey: string | null;
  projectId: string | null;
  createInline?: (scope: string) => { id: string } | null;
};

type SessionActionsMenuItemsProps = {
  session: Session;
  directory: string | null;
  open: boolean;
  slots: SessionMenuSlots;
  archived: boolean;
  pinned: boolean;
  work: SessionMenuWork | null;
  projectId: string | null;
  currentWorktree: WorktreeMetadata | null;
  descendants: readonly Session[];
  startWorktreeLoad: ((args: StartSessionWorktreeMenuLoadArgs) => StartSessionWorktreeMenuLoadResult) | null;
  folders: SessionMenuFolders | null;
  touch?: boolean;
  onRename: () => void;
  onExport: () => void;
  onMoveSession: () => void;
  onArchive: () => void;
  onRestore: (() => void) | null;
  onDelete: () => void;
};

export function SessionActionsMenuItems({
  session,
  directory,
  slots,
  archived,
  pinned,
  onRename,
  onExport,
  onArchive,
  onDelete,
}: SessionActionsMenuItemsProps): React.ReactNode {
  const { Item } = slots;
  const { t } = useI18n();
  const isElectron = React.useMemo(() => canUseElectronDesktopIPC(), []);
  const [isSummarizing, setIsSummarizing] = React.useState(false);
  const multiRunKey = React.useMemo(() => getMultiRunIdentity(session)?.key ?? null, [session]);

  const openMiniChatWindow = () => {
    if (!directory) return;
    void invokeDesktop('desktop_open_session_mini_chat_window', {
      sessionId: session.id,
      directory,
      ...getMiniChatRuntimeArgs(),
    }).catch((error) => {
      console.warn('[session-menu] failed to open mini chat window', error);
    });
  };

  const handleSummarize = () => {
    if (isSummarizing) return;
    setIsSummarizing(true);
    void summarizeSessionToNewSession(session.id)
      .catch(() => toast.error(t('sessions.sidebar.session.menu.summarizeToNewSessionFailed')))
      .finally(() => setIsSummarizing(false));
  };

  const handleFusion = () => {
    if (!multiRunKey) return;
    requestRunFusion(multiRunKey);
    useUIStore.getState().setRunOverviewKey(multiRunKey);
  };

  return (
    <>
      <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.rename')}>
        <Item onClick={onRename} className="[&>svg]:me-1">
          <Icon name="pencil-ai" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.session.menu.rename')}
        </Item>
      </SessionMenuItemHint>
      {isElectron ? (
        <Item disabled={!directory} onClick={openMiniChatWindow} className="[&>svg]:me-1">
          <Icon name="picture-in-picture-2" className="me-1 h-4 w-4" />
          <span className="truncate">{t('sessions.sidebar.session.menu.openMiniChatWindow')}</span>
        </Item>
      ) : null}
      <Item
        onClick={() => {
          if (!directory) return;
          void setSessionPinList({ directory, sessionId: session.id }, !pinned, null)
            .catch(() => toast.error(t(pinned ? 'sessions.sidebar.session.pin.unpinFailed' : 'sessions.sidebar.session.pin.pinFailed')));
        }}
        className="[&>svg]:me-1"
      >
        <Icon name={pinned ? 'unpin' : 'pushpin'} className="me-1 h-4 w-4" />
        {pinned ? t('sessions.sidebar.session.menu.unpin') : t('sessions.sidebar.session.menu.pin')}
      </Item>
      {!archived ? (
        <Item onClick={onArchive} className="[&>svg]:me-1">
          <Icon name="inbox-archive" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.bulkActions.archive')}
        </Item>
      ) : null}
      <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.exportMarkdown')}>
        <Item onClick={onExport} className="[&>svg]:me-1">
          <Icon name="download" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.session.menu.exportMarkdown')}
        </Item>
      </SessionMenuItemHint>
      <Item disabled={isSummarizing} onClick={handleSummarize} className="[&>svg]:me-1">
        <Icon name="file-list-2" className="me-1 h-4 w-4" />
        {t('sessions.sidebar.session.menu.summarizeToNewSession')}
      </Item>
      {multiRunKey ? (
        <Item onClick={handleFusion} className="[&>svg]:me-1">
          <FusionIcon className="me-1 h-4 w-4" />
          {t('sessions.sidebar.session.menu.runFusion')}
        </Item>
      ) : null}
      <Item className="text-destructive focus:text-destructive [&>svg]:me-1" onClick={onDelete}>
        <Icon name="delete-bin" className="me-1 h-4 w-4" />
        {t('sessions.sidebar.bulkActions.delete')}
      </Item>
    </>
  );
}
