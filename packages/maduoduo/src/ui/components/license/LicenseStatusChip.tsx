import React from 'react';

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

const footerChipClassName = 'inline-flex h-6 shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-medium leading-[18px] tabular-nums';

export const LicenseStatusChip: React.FC = () => {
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
          onClick={() => {
            setSettingsPage('license');
            setSettingsDialogOpen(true);
          }}
          className="size-10 shrink-0 appearance-none rounded-full border-0 bg-transparent p-0 shadow-none outline-none transition-[box-shadow,transform] duration-150 ease-out hover:bg-transparent hover:shadow-[0_2px_8px_rgba(0,0,0,0.14)] active:scale-[0.96] active:bg-transparent active:shadow-[0_1px_4px_rgba(0,0,0,0.18)] focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-primary/50 dark:hover:shadow-[0_2px_8px_rgba(0,0,0,0.32)] dark:active:shadow-[0_1px_4px_rgba(0,0,0,0.38)]"
          aria-label={t('sessions.sidebar.footer.actions.settings')}
        >
          <img src="/maduoduo-logo-mark.svg" alt="" className="size-10 shrink-0 rounded-full border border-border/40 dark:hidden" />
          <img src="/maduoduo-logo-mark-transparent.svg" alt="" className="hidden size-10 shrink-0 rounded-full border border-border/40 bg-[#3E3E3E] dark:block" />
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
          className={`${footerChipClassName} transition-colors duration-150 ${isValid ? 'bg-[rgba(21,111,251,0.08)] text-[#156ffb] hover:bg-[rgba(21,111,251,0.14)] dark:bg-[rgba(21,111,251,0.16)] dark:text-[#6ea8ff] dark:hover:bg-[rgba(21,111,251,0.24)]' : isInvalid ? 'bg-[rgba(220,38,38,0.08)] text-[#dc2626] hover:bg-[rgba(220,38,38,0.14)] dark:bg-[rgba(220,38,38,0.16)] dark:text-[#f87171] dark:hover:bg-[rgba(220,38,38,0.24)]' : 'bg-[rgba(226,86,6,0.08)] text-[#e25606] hover:bg-[rgba(226,86,6,0.14)] dark:bg-[rgba(226,86,6,0.16)] dark:text-[#ff9a62] dark:hover:bg-[rgba(226,86,6,0.24)]'}`}
        >
          {label}
        </button>
        {!isValid ? (
          <span className="shrink-0 whitespace-nowrap text-[12px] font-normal leading-[18px] tabular-nums text-[#999] dark:text-muted-foreground">
            {t('sessions.sidebar.footer.license.todayUsage', { used: started, limit })}
          </span>
        ) : null}
      </div>
    </div>
  );
};
