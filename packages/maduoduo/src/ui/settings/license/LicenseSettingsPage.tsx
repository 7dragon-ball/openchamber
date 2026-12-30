import React from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { requestFileAccess } from '@/lib/desktop';
import { isChannelBuild } from '@maduoduo/ui/build-profile';

type LicenseState = 'valid' | 'invalid' | 'expired' | 'missing' | 'unavailable';

type LicenseSnapshot = {
  license?: { state?: LicenseState; code?: string | null; expiresAt?: string | null };
  quota?: { started?: number };
  limit?: number;
};

type SelectedLicense = { name: string; path?: string; content?: string };
type Operation = 'fingerprint' | 'verify' | 'refresh' | null;

const SUPPORTED_LICENSE_FILE = /\.(license|lic|txt)$/i;
const MAX_LICENSE_BYTES = 2 * 1024 * 1024;
const LICENSE_REQUEST_TIMEOUT_MS = 60_000;

const fetchWithLicenseTimeout = async (url: string, init: RequestInit | undefined, timeoutMessage: string): Promise<Response> => {
  try {
    return await runtimeFetch(url, { ...init, signal: AbortSignal.timeout(LICENSE_REQUEST_TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new Error(timeoutMessage);
    throw error;
  }
};

const readResponseError = async (response: Response, fallback: string): Promise<string> => {
  try {
    const payload: { error?: unknown } = await response.json();
    return typeof payload.error === 'string' && payload.error.trim() ? payload.error : fallback;
  } catch {
    return fallback;
  }
};

const downloadFingerprint = (fingerprint: string) => {
  const blob = new Blob([`${fingerprint}\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'fingerprint_info.txt';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

export const LicenseSettingsPage: React.FC = () => {
  const { t, locale } = useI18n();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [snapshot, setSnapshot] = React.useState<LicenseSnapshot | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [operation, setOperation] = React.useState<Operation>(null);
  const [selectedLicense, setSelectedLicense] = React.useState<SelectedLicense | null>(null);
  const [verificationError, setVerificationError] = React.useState('');
  const [isDragging, setIsDragging] = React.useState(false);
  const [fingerprintGenerated, setFingerprintGenerated] = React.useState(false);
  const [isExtending, setIsExtending] = React.useState(false);
  const refreshRequestRef = React.useRef<Promise<void> | null>(null);

  const refresh = React.useCallback(async (showError = true) => {
    if (refreshRequestRef.current) return refreshRequestRef.current;
    const request = (async () => {
      setOperation((current) => current ?? 'refresh');
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetchWithLicenseTimeout('/api/license/status', undefined, t('settings.license.loadFailed'));
          if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.loadFailed')));
          setSnapshot(await response.json());
          setLoadError('');
          return;
        } catch (error) {
          lastError = error;
          if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 250));
        }
      }
      if (showError) setLoadError(lastError instanceof Error ? lastError.message : t('settings.license.loadFailed'));
    })().finally(() => {
      refreshRequestRef.current = null;
      setOperation((current) => (current === 'refresh' ? null : current));
    });
    refreshRequestRef.current = request;
    return request;
  }, [t]);

  React.useEffect(() => {
    void refresh();
    const refreshQuietly = () => void refresh(false);
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'license-updated') refreshQuietly();
    });
    window.addEventListener('focus', refreshQuietly);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refreshQuietly);
    };
  }, [refresh]);

  const resetImport = () => {
    setSelectedLicense(null);
    setVerificationError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const generateFingerprint = async () => {
    setOperation('fingerprint');
    try {
      const response = await fetchWithLicenseTimeout('/api/license/fingerprint', undefined, t('settings.license.fingerprintFailed'));
      if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.fingerprintFailed')));
      const payload: { fingerprint?: unknown } = await response.json();
      const fingerprint = typeof payload.fingerprint === 'string' ? payload.fingerprint.trim() : '';
      if (!fingerprint) throw new Error(t('settings.license.fingerprintFailed'));
      downloadFingerprint(fingerprint);
      setFingerprintGenerated(true);
      toast.success(t('settings.license.fingerprintSuccess'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.license.fingerprintFailed'));
    } finally {
      setOperation(null);
    }
  };

  const validateFileName = (name: string) => {
    if (!SUPPORTED_LICENSE_FILE.test(name)) {
      setVerificationError(t('settings.license.unsupportedFile'));
      toast.error(t('settings.license.unsupportedFile'));
      return false;
    }
    return true;
  };

  const selectBrowserFile = async (file: File) => {
    if (!validateFileName(file.name)) return;
    if (file.size > MAX_LICENSE_BYTES) {
      setVerificationError(t('settings.license.fileTooLarge'));
      toast.error(t('settings.license.fileTooLarge'));
      return;
    }
    setSelectedLicense({ name: file.name, content: await file.text() });
    setVerificationError('');
  };

  const selectLicense = async () => {
    if (operation) return;
    const picked = await requestFileAccess({
      filters: [{ name: 'License', extensions: ['license', 'lic', 'txt'] }],
    });
    if (picked.success && picked.path) {
      if (!validateFileName(picked.path)) return;
      setSelectedLicense({ name: picked.path.split(/[\\/]/).pop() || picked.path, path: picked.path });
      setVerificationError('');
      return;
    }
    fileInputRef.current?.click();
  };

  const dropLicense = async (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (operation) return;
    const file = event.dataTransfer.files[0];
    if (!file) return;
    await selectBrowserFile(file);
  };

  const importLicense = async () => {
    if (!selectedLicense || operation) return;
    setOperation('verify');
    setVerificationError('');
    try {
      const body = selectedLicense.path
        ? { path: selectedLicense.path }
        : { name: selectedLicense.name, content: selectedLicense.content };
      const response = await fetchWithLicenseTimeout('/api/license/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }, t('settings.license.verifyFailed'));
      if (!response.ok) throw new Error(await readResponseError(response, t('settings.license.verifyFailed')));
      await refresh(false);
      toast.success(isExtending ? t('settings.license.extendSuccess') : t('settings.license.importSuccess'));
      resetImport();
      setIsExtending(false);
    } catch (error) {
      setVerificationError(error instanceof Error ? error.message : t('settings.license.verifyFailed'));
    } finally {
      setOperation(null);
    }
  };

  const state = snapshot?.license?.state || 'missing';
  const isValid = state === 'valid';
  const isExpired = state === 'expired';
  const isInvalid = state === 'invalid' || isExpired;
  const editionKey = isChannelBuild
    ? 'sessions.sidebar.footer.license.channelEdition'
    : 'sessions.sidebar.footer.license.commercialEdition';
  const badgeKey = verificationError
    ? 'settings.license.badgeInvalid'
    : isExpired
      ? 'settings.license.badgeExpired'
      : isValid
        ? editionKey
        : isInvalid
          ? 'settings.license.badgeInvalid'
          : 'settings.license.badgeTrial';
  const expiresAt = snapshot?.license?.expiresAt ? new Date(snapshot.license.expiresAt) : null;
  const hasExpiry = Boolean(expiresAt && !Number.isNaN(expiresAt.getTime()));
  const formattedExpiry = hasExpiry && expiresAt
    ? new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(expiresAt)
    : t('settings.license.expiryUnknown');
  const remainingDays = hasExpiry && expiresAt
    ? Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000))
    : null;
  const usedToday = Math.max(0, snapshot?.quota?.started || 0);
  const dailyLimit = Math.max(0, snapshot?.limit || 20);
  const remainingToday = Math.max(0, dailyLimit - usedToday);
  const isWorking = operation !== null;

  const fingerprintPanel = (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--interactive-border)] bg-transparent px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h3 className="typography-ui-header font-semibold text-foreground">{t('settings.license.deviceCode')}</h3>
        <p className="typography-ui-label mt-1 text-muted-foreground">
          {fingerprintGenerated ? t('settings.license.deviceCodeGenerated') : t('settings.license.deviceCodeDescription')}
        </p>
      </div>
      <Button
        className="border-[#2563eb] bg-[#2563eb] font-normal text-white hover:border-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white active:bg-[#1e40af] focus-visible:ring-[#2563eb]/25 dark:border-[#3b82f6] dark:bg-[#3b82f6] dark:hover:border-[#2563eb] dark:hover:bg-[#2563eb]"
        disabled={isWorking}
        onClick={() => void generateFingerprint()}
      >
        {operation === 'fingerprint' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
        {fingerprintGenerated ? t('settings.license.deviceCodeGeneratedAction') : t('settings.license.generateDeviceCode')}
      </Button>
    </div>
  );

  const importPanel = (
    <div className="flex flex-col gap-3">
      <input
        ref={fileInputRef}
        className="hidden"
        type="file"
        accept=".license,.lic,.txt"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void selectBrowserFile(file);
        }}
      />
      <button
        type="button"
        disabled={isWorking}
        onClick={() => void selectLicense()}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!isWorking) setIsDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
        }}
        onDrop={(event) => void dropLicense(event)}
        className={`group flex min-h-40 w-full flex-col items-center justify-center rounded-lg border-[1.5px] border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:focus-visible:ring-[#60a5fa] disabled:cursor-not-allowed disabled:opacity-50 ${verificationError ? 'border-[var(--status-error-border)] bg-[var(--status-error-background)]' : selectedLicense ? 'border-[var(--status-success-border)] bg-[var(--status-success-background)]' : isDragging ? 'border-[#2563eb] bg-[#2563eb]/5 dark:border-[#60a5fa] dark:bg-[#60a5fa]/10' : 'border-[#c7c7c7] bg-[#fcfcfc] hover:border-[#2563eb] hover:bg-[#2563eb]/5 dark:border-[#525252] dark:bg-white/[0.04] dark:hover:border-[#60a5fa] dark:hover:bg-[#60a5fa]/10'}`}
      >
        <span className={`flex size-12 items-center justify-center rounded-lg bg-[var(--surface-elevated)] shadow-sm transition-colors ${selectedLicense ? 'text-[#2563eb] dark:text-[#60a5fa]' : isDragging ? 'text-[#2563eb] dark:text-[#60a5fa]' : 'text-[var(--primary-base)]'}`}>
          {selectedLicense
            ? <Icon name="timer" className="size-6" />
            : <Icon name="upload-2" className="size-6" />}
        </span>
        <span className="typography-ui-header mt-3 max-w-full truncate font-semibold text-foreground">
          {selectedLicense?.name || t('settings.license.chooseFile')}
        </span>
        <span className="typography-ui-label mt-1 text-muted-foreground">
          {selectedLicense ? t('settings.license.fileReady') : t('settings.license.fileHint')}
        </span>
      </button>

      <Button
        variant="outline"
        className="h-11 w-full border-[#2563eb] bg-[#2563eb]/5 font-normal text-[#2563eb] hover:border-[#2563eb] hover:bg-[#2563eb]/10 hover:text-[#2563eb] active:bg-[#2563eb]/15 focus-visible:border-[#2563eb] focus-visible:ring-[#2563eb]/20 disabled:border-[#d4d4d4] disabled:bg-[#f5f5f5] disabled:text-[#a3a3a3] dark:border-[#60a5fa] dark:bg-[#60a5fa]/10 dark:text-[#60a5fa] dark:hover:border-[#60a5fa] dark:hover:bg-[#60a5fa]/15 dark:hover:text-[#60a5fa] dark:active:bg-[#60a5fa]/20 dark:focus-visible:border-[#60a5fa] dark:focus-visible:ring-[#60a5fa]/25 dark:disabled:border-[#525252] dark:disabled:bg-white/[0.04] dark:disabled:text-[#737373]"
        disabled={isWorking || !selectedLicense}
        onClick={() => void importLicense()}
      >
        {operation === 'verify'
          ? <Icon name="loader-4" className="size-4 animate-spin" />
          : <Icon name="shield-check" className="size-4" />}
        {operation === 'verify'
          ? t('settings.license.verifying')
          : verificationError
            ? t('settings.license.retryVerify')
            : isExtending
              ? t('settings.license.verifyExtend')
              : t('settings.license.verify')}
      </Button>
    </div>
  );

  const verificationFailurePanel = verificationError ? (
    <div className="flex flex-col justify-center rounded-lg border border-[rgba(220,38,38,0.20)] bg-[rgba(220,38,38,0.06)] px-5 py-3.5 dark:border-[rgba(248,113,113,0.24)] dark:bg-[rgba(248,113,113,0.10)]">
      <h3 className="typography-ui-header font-medium text-foreground">
        {t('settings.license.invalidTitle')}
      </h3>
      <div className="border-b border-[var(--interactive-border)]">
        <p className="typography-ui-label mt-1.5 text-muted-foreground">
          {t('settings.license.invalidDescription')}
        </p>
      </div>
    </div>
  ) : null;

  if (!snapshot && !loadError) {
    return (
      <section className="flex h-full min-h-0 items-center justify-center" data-settings-item="license.management">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon name="loader-4" className="size-5 animate-spin" />
          <span className="typography-ui-label">{t('settings.license.loading')}</span>
        </div>
      </section>
    );
  }

  if (!snapshot && loadError) {
    return (
      <section className="flex h-full min-h-0 items-center justify-center px-6" data-settings-item="license.management">
        <div className="flex max-w-md flex-col items-center text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-[var(--status-error-background)]">
            <Icon name="alert" className="size-5 text-[var(--status-error)]" />
          </span>
          <h2 className="typography-ui-header mt-4 font-semibold text-foreground">{t('settings.license.loadFailed')}</h2>
          <p className="typography-ui-label mt-2 text-muted-foreground">{loadError}</p>
          <Button className="mt-5" disabled={operation === 'refresh'} onClick={() => void refresh()}>
            {operation === 'refresh' ? <Icon name="loader-4" className="size-4 animate-spin" /> : <Icon name="refresh" className="size-4" />}
            {t('settings.license.refresh')}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col overflow-auto" data-settings-item="license.management">
      <div className="border-b border-[var(--interactive-border)]">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-start gap-2.5 px-3 pb-4 pt-3 sm:px-6 sm:pb-5 sm:pt-8">
          <h2 className="typography-ui-header font-semibold text-foreground">
            {t('settings.license.title')}
          </h2>
          <span className={`typography-ui-label inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[13px] font-normal leading-5 ${verificationError ? 'bg-[rgba(220,38,38,0.08)] text-[#dc2626] dark:bg-[rgba(220,38,38,0.16)] dark:text-[#f87171]' : isExpired ? 'bg-[rgba(245,158,11,0.12)] text-[#b45309] dark:bg-[rgba(251,191,36,0.16)] dark:text-[#fbbf24]' : isInvalid ? 'bg-[rgba(220,38,38,0.08)] text-[#dc2626] dark:bg-[rgba(220,38,38,0.16)] dark:text-[#f87171]' : isValid ? 'bg-[rgba(21,111,251,0.08)] text-[#156ffb] dark:bg-[rgba(21,111,251,0.16)] dark:text-[#6ea8ff]' : 'bg-[rgba(226,86,6,0.08)] text-[#e25606] dark:bg-[rgba(226,86,6,0.16)] dark:text-[#ff9a62]'}`}>
            {t(badgeKey)}
          </span>
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-3 py-6 sm:px-6">
        {!isValid && !isInvalid && !verificationError ? (
          <div className="flex flex-col justify-center gap-4 rounded-lg border border-[rgba(226,86,6,0.20)] bg-[rgba(226,86,6,0.06)] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-[rgba(251,146,60,0.24)] dark:bg-[rgba(251,146,60,0.10)]">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-foreground">
                {t(remainingToday === 0 ? 'settings.license.trialExpiredTitle' : 'settings.license.trialTitle')}
              </p>
              <p className="mt-1.5 text-[14px] text-muted-foreground">{t('settings.license.trialDescription')}</p>
            </div>
            <div className="flex shrink-0 items-baseline gap-1.5 sm:flex-col sm:items-end sm:gap-1">
              <span className="text-[12px] text-muted-foreground">{t('settings.license.remainingTodayLabel')}</span>
              <span className="text-[14px] font-medium tabular-nums text-[#e25606] dark:text-[#fb923c]">{t('settings.license.remainingTodayValue', { count: remainingToday })}</span>
            </div>
          </div>
        ) : null}

        {isValid ? (
          <>
            {verificationFailurePanel || (
              <div className="flex flex-col gap-4 rounded-lg border border-[rgba(21,111,251,0.20)] bg-[rgba(21,111,251,0.06)] px-5 py-[18px] sm:flex-row sm:items-center sm:justify-between dark:border-[rgba(96,165,250,0.24)] dark:bg-[rgba(96,165,250,0.10)]">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-normal text-muted-foreground">{t('settings.license.currentTerm')}</h3>
                  <p className="mt-1.5 text-[14px] font-medium text-foreground">
                    {t('settings.license.validUntil', { date: formattedExpiry })}
                  </p>
                  <p className="mt-0.5 text-[13px] font-normal text-muted-foreground">
                    {remainingDays === null ? t('settings.license.statusValid') : t('settings.license.daysRemaining', { count: remainingDays })}
                  </p>
                </div>
                {!isExtending ? (
                  <Button
                    variant="outline"
                    className="border-[#156ffb]/35 bg-[#156ffb]/[0.07] font-normal text-[#156ffb] hover:border-[#156ffb]/55 hover:bg-[#156ffb]/[0.12] hover:text-[#156ffb] focus-visible:border-[#156ffb] focus-visible:ring-[#156ffb]/20 dark:border-[#60a5fa]/40 dark:bg-[#60a5fa]/10 dark:text-[#60a5fa] dark:hover:border-[#60a5fa]/60 dark:hover:bg-[#60a5fa]/15 dark:hover:text-[#60a5fa] dark:focus-visible:border-[#60a5fa] dark:focus-visible:ring-[#60a5fa]/25"
                    disabled={isWorking}
                    onClick={() => { resetImport(); setIsExtending(true); }}
                  >
                    {t('settings.license.extend')}
                  </Button>
                ) : null}
              </div>
            )}
            {isExtending ? (
              <div className="rounded-lg border border-[var(--interactive-border)] p-5">
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <h3 className="typography-ui-header font-semibold text-foreground">{t('settings.license.extend')}</h3>
                    <p className="typography-ui-label mt-1 text-muted-foreground">{t('settings.license.extendDescription')}</p>
                  </div>
                  <Button variant="ghost" size="sm" disabled={isWorking} onClick={() => { resetImport(); setIsExtending(false); }}>{t('settings.license.cancel')}</Button>
                </div>
                <div className="flex flex-col gap-3">{fingerprintPanel}{importPanel}</div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            {verificationFailurePanel || (isInvalid ? (
              <div className={`flex flex-col justify-center gap-4 rounded-lg border px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between ${isExpired ? 'border-[rgba(180,83,9,0.22)] bg-[rgba(245,158,11,0.07)] dark:border-[rgba(251,191,36,0.26)] dark:bg-[rgba(251,191,36,0.10)]' : 'border-[rgba(220,38,38,0.20)] bg-[rgba(220,38,38,0.06)] dark:border-[rgba(248,113,113,0.24)] dark:bg-[rgba(248,113,113,0.10)]'}`}>
                <div className="min-w-0">
                  <h3 className="typography-ui-header font-medium text-foreground">
                    {isExpired ? t('settings.license.expiredTitle') : t('settings.license.invalidTitle')}
                  </h3>
                  <p className="typography-ui-label mt-1.5 break-words text-muted-foreground">
                    {isExpired ? t('settings.license.expiredDescription') : t('settings.license.invalidDescription')}
                  </p>
                </div>
                {hasExpiry && isExpired ? (
                  <div className="shrink-0 sm:text-right">
                    <p className="typography-meta text-muted-foreground">{t('settings.license.readableTerm')}</p>
                    <p className="typography-ui-label mt-1 font-medium text-[#b45309] dark:text-[#fbbf24]">{formattedExpiry}</p>
                  </div>
                ) : null}
              </div>
            ) : null)}
            {fingerprintPanel}
            {importPanel}
          </>
        )}
      </div>
    </section>
  );
};
