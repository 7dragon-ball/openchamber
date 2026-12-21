import React from 'react';

import { cn } from '@/lib/utils';
import { isChannelBuild } from '@maduoduo/ui/build-profile';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { useUIStore } from '@/stores/useUIStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import { appVersion } from '@/lib/appVersion';

type LicenseSnapshot = {
  license?: { state?: string };
  quota?: { started?: number };
  limit?: number;
};

type Props = {
  onOpenSettings: () => void;
};

const footerChipClassName = 'inline-flex h-6 shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-medium leading-[18px] tabular-nums';

export const LicenseStatusChip = ({ onOpenSettings }: Props): React.ReactNode => {
  const { t } = useI18n();
  const setSettingsPage = useUIStore((state) => state.setSettingsPage);
  const setSettingsDialogOpen = useUIStore((state) => state.setSettingsDialogOpen);
  const checkedVersion = useUpdateStore((state) => state.info?.currentVersion);
  const currentVersion = checkedVersion || appVersion();
  const [snapshot, setSnapshot] = React.useState<LicenseSnapshot | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const response = await runtimeFetch('/api/license/status');
      if (!response.ok) return;
      setSnapshot(await response.json());
    } catch {
      setSnapshot(null);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'license-updated') void refresh();
    });
    window.addEventListener('focus', refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const state = snapshot?.license?.state;
  const isValid = state === 'valid';
  const isInvalid = state === 'invalid' || state === 'expired';
  const label = isValid
    ? t(isChannelBuild ? 'sessions.sidebar.footer.license.channelEdition' : 'sessions.sidebar.footer.license.commercialEdition')
    : t('sessions.sidebar.footer.license.trial');
  const started = Math.max(0, snapshot?.quota?.started ?? 0);
  const limit = Math.max(0, snapshot?.limit ?? 20);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          className="size-10 shrink-0 appearance-none rounded-full border-0 bg-transparent p-0 shadow-none outline-none transition-transform duration-150 ease-out hover:shadow-md active:scale-[0.96] active:shadow-sm focus-visible:ring-2 focus-visible:ring-primary/50"
          aria-label={t('sessions.sidebar.footer.actions.settings')}
        >
          <img src="/maduoduo-logo-mark.svg" alt="" className="size-10 shrink-0 rounded-full border border-border/40 dark:hidden" />
          <img src="/maduoduo-logo-mark-transparent.svg" alt="" className="hidden size-10 shrink-0 rounded-full border border-border/40 bg-muted dark:block" />
        </button>
        {currentVersion && currentVersion !== 'unknown' ? (
          <span title={`v${currentVersion}`} className={`${footerChipClassName} max-w-full overflow-hidden text-ellipsis whitespace-nowrap border border-[color:color-mix(in_srgb,var(--primary-base)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--primary-base)_10%,transparent)] text-[var(--primary-base)]`}>
            v{currentVersion}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setSettingsPage('license');
            setSettingsDialogOpen(true);
          }}
          className={cn(
            footerChipClassName,
            'border transition-colors duration-150',
            isValid
              ? 'border-[var(--primary-base)] bg-[color-mix(in_srgb,var(--primary-base)_10%,transparent)] text-[var(--primary-base)]'
              : isInvalid
                ? 'border-[var(--status-error-border)] bg-[var(--status-error-background)] text-[var(--status-error)]'
                : 'border-[var(--status-warning-border)] bg-[var(--status-warning-background)] text-[var(--status-warning)]',
          )}
        >
          {label}
        </button>
        {!isValid ? (
          <span className="shrink-0 whitespace-nowrap text-[12px] font-normal leading-[18px] tabular-nums text-muted-foreground">
            {t('sessions.sidebar.footer.license.todayUsage', { used: started, limit })}
          </span>
        ) : null}
      </div>
    </div>
  );
};
