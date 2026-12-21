import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from "@/components/icon/Icon";
import { useI18n } from '@/lib/i18n';
import { useDesktopRemoteHostActive } from '@/hooks/useDesktopRemoteHostActive';
import { DesktopInstanceMenu } from '@/components/desktop/DesktopInstanceMenu';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';
import { LicenseStatusChip } from '@maduoduo/ui/components/license/LicenseStatusChip';
import { isCustomerModeBuild } from '@maduoduo/ui/build-profile';

type Props = {
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  showRuntimeButtons?: boolean;
  showUpdateButton?: boolean;
};

const footerButtonClassName = 'inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';

const footerChipClassName = 'inline-flex h-6 shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-medium leading-[18px] tabular-nums';

export function SidebarFooter({
  onOpenSettings,
  onOpenUpdate,
  showRuntimeButtons = true,
  showUpdateButton = true,
}: Props): React.ReactNode {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const isDesktopRemote = useDesktopRemoteHostActive();

  if (!showRuntimeButtons && !showUpdateButton) {
    return null;
  }

  const updateLabel = isDesktopRemote ? t('sessions.sidebar.footer.actions.updateApp') : t('sessions.sidebar.footer.actions.update');

  return (
    <div className="flex shrink-0 items-center justify-start gap-1 border-t border-border/60 px-2.5 py-2">
      {showRuntimeButtons && !isCustomerModeBuild ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" onClick={onOpenSettings} className={`${footerButtonClassName} w-auto gap-2 px-1.5`} aria-label={t('sessions.sidebar.footer.actions.settings')}>
              <Icon name="settings-3" className="h-4.5 w-4.5" />
              <span className="typography-ui-label">{t('sessions.sidebar.footer.actions.settings')}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}><TooltipLabelWithShortcut label={t('sessions.sidebar.footer.actions.settings')} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('open_settings', shortcutOverrides), '')} /></TooltipContent>
        </Tooltip>
      ) : null}
      {isCustomerModeBuild ? <LicenseStatusChip onOpenSettings={onOpenSettings} /> : null}
      {showUpdateButton || showRuntimeButtons ? (
        <div className="ms-auto flex min-w-0 items-center gap-1.5">
          {showUpdateButton ? (
            <button
              type="button"
              onClick={onOpenUpdate}
              className={`${footerChipClassName} border border-[var(--status-info-border)] bg-[var(--status-info-background)] text-[var(--status-info)] transition-colors duration-150 hover:bg-[var(--status-info-background)]/80 hover:text-[var(--status-info)] dark:border-[var(--status-info-border)] dark:bg-[var(--status-info-background)] dark:hover:bg-[var(--status-info-background)]/80`}
              aria-label={updateLabel}
            >
              {updateLabel}
            </button>
          ) : null}
          {showRuntimeButtons ? (
            <DesktopInstanceMenu className="inline-flex h-8 min-w-0 max-w-[12rem] items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
