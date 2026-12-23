import React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import {
  SETTINGS_FIELDS_STACK_CLASS,
  SettingsCheckboxRow,
  SettingsSection,
  SettingsStackedField,
} from '@/components/sections/shared/SettingsSection';
import {
  actionErrorDescription,
  bindingErrorKey,
  canSaveCredentials,
  credentialsFingerprint,
  persistDdAutoAccept,
} from './feishu-dd-model';

interface FeishuConfigSnapshot {
  appId?: string;
  configured?: boolean;
  error?: string;
}

interface FeishuStatusSnapshot {
  configured?: boolean;
  bound?: boolean;
  persistent?: boolean;
  deepLinkAvailable?: boolean;
  receive?: { name?: string } | null;
  longConnection?: { state?: string } | null;
  binding?: { active?: boolean; error?: string | null } | null;
  error?: string;
}

interface DdConfigSnapshot {
  autoAcceptPermissions?: boolean;
  error?: string;
}

const CONNECTION_STATES = ['connected', 'connecting', 'reconnecting', 'error', 'disconnected'] as const;

type ConnectionState = (typeof CONNECTION_STATES)[number];

const CONNECTION_STATE_CLASS = {
  connected: 'text-[var(--status-success)]',
  connecting: 'text-[var(--status-warning)]',
  reconnecting: 'text-[var(--status-warning)]',
  error: 'text-[var(--status-error)]',
  disconnected: 'text-muted-foreground',
} satisfies Record<ConnectionState, string>;

const connectionStateOf = (state: string | undefined): ConnectionState => (
  CONNECTION_STATES.find((value) => value === state) ?? 'disconnected'
);

const BIND_POLL_INTERVAL_MS = 2000;

interface FeishuActionBody {
  appId?: string;
  appSecret?: string;
}

const postJson = async (path: string, body: FeishuActionBody = {}): Promise<Response> => runtimeFetch(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const readActionError = async (response: Response): Promise<string> => {
  const payload = await response.json().catch(() => null);
  return payload?.error || '';
};

export const FeishuDdSettingsPage: React.FC = () => {
  const { t } = useI18n();
  const seededRef = React.useRef(false);
  const refreshSeqRef = React.useRef(0);
  const [status, setStatus] = React.useState<FeishuStatusSnapshot | null>(null);
  const [ddConfig, setDdConfig] = React.useState<DdConfigSnapshot | null>(null);
  const [configError, setConfigError] = React.useState('');
  const [statusError, setStatusError] = React.useState('');
  const [ddError, setDdError] = React.useState('');
  const [busy, setBusy] = React.useState<'test' | 'save' | 'bind' | 'unbind' | 'reconnect' | null>(null);
  const [ddBusy, setDdBusy] = React.useState(false);
  const [appIdInput, setAppIdInput] = React.useState('');
  const [secretInput, setSecretInput] = React.useState('');
  const [savedAppId, setSavedAppId] = React.useState('');
  const [savedConfigured, setSavedConfigured] = React.useState(false);
  const [secretVisible, setSecretVisible] = React.useState(false);
  const [testedFingerprint, setTestedFingerprint] = React.useState<string | null>(null);
  const [failedFingerprint, setFailedFingerprint] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const [configResponse, statusResponse, ddResponse] = await Promise.all([
      runtimeFetch('/api/feishu/config').catch(() => null),
      runtimeFetch('/api/feishu/status').catch(() => null),
      runtimeFetch('/api/dd/config').catch(() => null),
    ]);
    const configPayload: FeishuConfigSnapshot | null = configResponse ? await configResponse.json().catch(() => null) : null;
    const statusPayload: FeishuStatusSnapshot | null = statusResponse ? await statusResponse.json().catch(() => null) : null;
    const ddPayload: DdConfigSnapshot | null = ddResponse ? await ddResponse.json().catch(() => null) : null;
    if (seq !== refreshSeqRef.current) return;

    if (configResponse?.ok && configPayload) {
      setConfigError('');
      setSavedAppId(configPayload.appId ?? '');
      setSavedConfigured(configPayload.configured === true);
      if (!seededRef.current) {
        seededRef.current = true;
        setAppIdInput((current) => (current ? current : (configPayload.appId ?? '')));
      }
    } else {
      setConfigError(configPayload?.error || t('settings.feishu.loadFailed'));
    }

    if (statusResponse?.ok && statusPayload) {
      setStatus(statusPayload);
      setStatusError('');
    } else {
      setStatusError(statusPayload?.error || t('settings.feishu.status.loadFailed'));
    }

    if (ddResponse?.ok && ddPayload) {
      setDdConfig(ddPayload);
      setDdError('');
    } else {
      setDdError(ddPayload?.error || t('settings.feishu.dd.loadFailed'));
    }
  }, [t]);

  React.useEffect(() => {
    void refresh();
    const refreshQuietly = () => void refresh();
    window.addEventListener('focus', refreshQuietly);
    return () => {
      window.removeEventListener('focus', refreshQuietly);
    };
  }, [refresh]);

  const fingerprint = credentialsFingerprint(appIdInput, secretInput);
  const canSave = canSaveCredentials(appIdInput, fingerprint, testedFingerprint);
  const connectionState = connectionStateOf(status?.longConnection?.state);
  const isReconnecting = busy === 'reconnect';
  const bindingActive = status?.binding?.active === true;

  React.useEffect(() => {
    if (!bindingActive || status?.bound) return;
    const timer = window.setInterval(() => void refresh(), BIND_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [bindingActive, status?.bound, refresh]);

  const showActionError = (title: string, error: string) => {
    const description = actionErrorDescription(error, t);
    if (description) {
      toast.error(title, { description });
    } else {
      toast.error(title);
    }
  };

  const testCredentials = async () => {
    if (busy || !appIdInput.trim()) return;
    setBusy('test');
    try {
      const body: FeishuActionBody = { appId: appIdInput.trim() };
      if (secretInput.trim()) body.appSecret = secretInput.trim();
      const response = await postJson('/api/feishu/test', body);
      if (!response.ok) {
        setTestedFingerprint(null);
        setFailedFingerprint(fingerprint);
        showActionError(t('settings.feishu.credentials.testFailed'), await readActionError(response));
        return;
      }
      setTestedFingerprint(fingerprint);
      setFailedFingerprint(null);
      toast.success(t('settings.feishu.credentials.testPassed'));
    } catch {
      setTestedFingerprint(null);
      setFailedFingerprint(fingerprint);
      showActionError(t('settings.feishu.credentials.testFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const saveCredentials = async () => {
    if (busy || !canSave) return;
    setBusy('save');
    try {
      const body: FeishuActionBody = { appId: appIdInput.trim() };
      if (secretInput.trim()) body.appSecret = secretInput.trim();
      const response = await runtimeFetch('/api/feishu/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        showActionError(t('settings.feishu.credentials.saveFailed'), await readActionError(response));
        return;
      }
      setSecretInput('');
      setSecretVisible(false);
      setTestedFingerprint(null);
      setFailedFingerprint(null);
      toast.success(t('settings.feishu.credentials.saved'));
      await refresh();
    } catch {
      showActionError(t('settings.feishu.credentials.saveFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const startBinding = async () => {
    if (busy) return;
    setBusy('bind');
    try {
      const response = await postJson('/api/feishu/bind');
      if (!response.ok) {
        showActionError(t('settings.feishu.bind.startFailed'), await readActionError(response));
        return;
      }
      await refresh();
    } catch {
      showActionError(t('settings.feishu.bind.startFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const unbind = async () => {
    if (busy) return;
    setBusy('unbind');
    try {
      const response = await postJson('/api/feishu/unbind');
      if (!response.ok) {
        showActionError(t('settings.feishu.bind.unbindFailed'), await readActionError(response));
        return;
      }
      await refresh();
    } catch {
      showActionError(t('settings.feishu.bind.unbindFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const rebind = async () => {
    if (busy) return;
    setBusy('bind');
    try {
      const unbindResponse = await postJson('/api/feishu/unbind');
      if (!unbindResponse.ok) {
        showActionError(t('settings.feishu.bind.rebindFailed'), await readActionError(unbindResponse));
        return;
      }
      const bindResponse = await postJson('/api/feishu/bind');
      if (!bindResponse.ok) {
        showActionError(t('settings.feishu.bind.rebindFailed'), await readActionError(bindResponse));
        return;
      }
      await refresh();
    } catch {
      showActionError(t('settings.feishu.bind.rebindFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const reconnect = async () => {
    if (busy || !status?.configured) return;
    setBusy('reconnect');
    try {
      const response = await postJson('/api/feishu/reconnect');
      if (!response.ok) {
        showActionError(t('settings.feishu.status.reconnectFailed'), await readActionError(response));
        return;
      }
      toast.success(t('settings.feishu.status.reconnected'));
      await refresh();
    } catch {
      showActionError(t('settings.feishu.status.reconnectFailed'), 'network_error');
    } finally {
      setBusy(null);
    }
  };

  const setDdAutoAccept = async (checked: boolean) => {
    if (ddBusy || ddConfig === null) return;
    const previous = ddConfig.autoAcceptPermissions === true;
    setDdConfig((current) => (current ? { ...current, autoAcceptPermissions: checked } : current));
    setDdBusy(true);
    const outcome = await persistDdAutoAccept(checked, previous, async (value) => {
      const response = await runtimeFetch('/api/dd/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoAcceptPermissions: value }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || '');
      }
    });
    setDdBusy(false);
    if (!outcome.ok) {
      setDdConfig((current) => (current ? { ...current, autoAcceptPermissions: outcome.value } : current));
      if (outcome.error) {
        showActionError(t('settings.feishu.dd.saveFailed'), outcome.error);
      } else {
        toast.error(t('settings.feishu.dd.saveFailed'));
      }
    }
  };

  const connectionLabel = t(`settings.feishu.status.${connectionState}`);
  const credentialsDirty = appIdInput.trim() !== savedAppId || secretInput.trim() !== '';
  const hasSavedCredentials = savedConfigured && !credentialsDirty;
  const credentialsStatus = failedFingerprint === fingerprint
    ? { text: t('settings.feishu.credentials.testFailed'), className: 'text-[var(--status-error)]' }
    : testedFingerprint === fingerprint
      ? { text: t('settings.feishu.credentials.testPassed'), className: 'text-[var(--status-success)]' }
      : hasSavedCredentials
        ? { text: t('settings.feishu.credentials.savedHint'), className: 'text-muted-foreground' }
        : appIdInput.trim()
          ? { text: t('settings.feishu.credentials.testRequired'), className: 'text-muted-foreground' }
          : { text: '', className: 'text-muted-foreground' };
  const bindingError = bindingErrorKey(status?.binding?.error);
  const bindingErrorText = bindingError ? t(bindingError) : '';
  const isBusy = busy !== null;
  const statusFailure = statusError ? (
    <p className="flex items-center gap-2 typography-meta text-[var(--status-error)]">
      <Icon name="error-warning" className="size-4 shrink-0" />
      {statusError}
    </p>
  ) : null;

  return (
    <SettingsPageLayout title={t('settings.page.feishuDd.title')}>
      <SettingsSection title={t('settings.feishu.status.title')}>
        {statusFailure ?? (!status ? (
          <p className="typography-meta text-muted-foreground">{t('settings.feishu.loading')}</p>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Icon
                name={status.configured ? 'checkbox-circle' : 'error-warning'}
                className={cn('size-4', status.configured ? 'text-[var(--status-success)]' : 'text-muted-foreground')}
              />
              <span className="typography-ui-label text-foreground">
                {status.configured ? t('settings.feishu.status.configured') : t('settings.feishu.status.notConfigured')}
              </span>
            </div>
            {status.configured && status.persistent ? (
              <div className="flex flex-wrap items-center gap-2">
                {connectionState === 'connecting' || connectionState === 'reconnecting' ? (
                  <Spinner className={cn('size-4', CONNECTION_STATE_CLASS[connectionState])} />
                ) : (
                  <Icon
                    name={connectionState === 'connected' ? 'checkbox-circle' : connectionState === 'error' ? 'error-warning' : 'checkbox-blank-circle-fill'}
                    className={cn('size-4', CONNECTION_STATE_CLASS[connectionState])}
                  />
                )}
                <span className="typography-ui-label text-foreground">{connectionLabel}</span>
                <Button variant="outline" size="xs" disabled={isBusy} onClick={() => void reconnect()}>
                  {isReconnecting ? <Icon name="loader-4" className="size-3.5 animate-spin" /> : null}
                  {isReconnecting ? t('settings.feishu.status.reconnectingAction') : t('settings.feishu.status.reconnectAction')}
                </Button>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Icon
                name={status.bound ? 'checkbox-circle' : 'checkbox-blank-circle-fill'}
                className={cn('size-4', status.bound ? 'text-[var(--status-success)]' : 'text-muted-foreground')}
              />
              <span className="typography-ui-label text-foreground">
                {status.bound
                  ? `${t('settings.feishu.status.bound')}${status.receive?.name ? ` · ${status.receive.name}` : ''}`
                  : t('settings.feishu.status.notBound')}
              </span>
            </div>
          </div>
        ))}
      </SettingsSection>

      <SettingsSection title={t('settings.feishu.credentials.title')}>
        <div className={SETTINGS_FIELDS_STACK_CLASS}>
          {configError ? (
            <p className="flex items-center gap-2 typography-meta text-[var(--status-error)]">
              <Icon name="error-warning" className="size-4 shrink-0" />
              {configError}
            </p>
          ) : null}
          <SettingsStackedField label={t('settings.feishu.credentials.appIdLabel')}>
            <Input
              value={appIdInput}
              onChange={(event) => setAppIdInput(event.target.value)}
              placeholder={t('settings.feishu.credentials.appIdPlaceholder')}
              className="h-8 rounded-md px-3"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </SettingsStackedField>
          <SettingsStackedField label={t('settings.feishu.credentials.appSecretLabel')}>
            <div className="relative w-full">
              <Input
                type={secretVisible ? 'text' : 'password'}
                value={secretInput}
                onChange={(event) => setSecretInput(event.target.value)}
                placeholder={t(savedConfigured && !secretInput.trim()
                  ? 'settings.feishu.credentials.appSecretSavedPlaceholder'
                  : 'settings.feishu.credentials.appSecretPlaceholder')}
                className="h-8 rounded-md px-3 pe-10"
                autoComplete="new-password"
                autoCorrect="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="absolute end-1 top-1 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-[var(--interactive-hover)] hover:text-foreground"
                aria-label={t(secretVisible ? 'settings.feishu.credentials.hideSecret' : 'settings.feishu.credentials.showSecret')}
                onClick={() => setSecretVisible((visible) => !visible)}
              >
                <Icon name={secretVisible ? 'eye-off' : 'eye'} className="size-4" />
              </button>
            </div>
          </SettingsStackedField>
          <p className={cn('min-h-5 typography-meta', credentialsStatus.className)}>{credentialsStatus.text}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={isBusy || !appIdInput.trim()} onClick={() => void testCredentials()}>
              {busy === 'test' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
              {busy === 'test' ? t('settings.feishu.credentials.testing') : t('settings.feishu.credentials.testAction')}
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={isBusy || !canSave}
              title={canSave || hasSavedCredentials ? undefined : t('settings.feishu.credentials.testRequired')}
              onClick={() => void saveCredentials()}
            >
              {busy === 'save' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
              {busy === 'save' ? t('settings.feishu.credentials.saving') : t('settings.feishu.credentials.saveAction')}
            </Button>
          </div>
        </div>
      </SettingsSection>

      {statusError ? null : (
        <SettingsSection
          title={t('settings.feishu.bind.title')}
          description={status && !status.bound ? t('settings.feishu.bind.instructions') : undefined}
        >
          {!status ? (
            <p className="typography-meta text-muted-foreground">{t('settings.feishu.loading')}</p>
          ) : status.bound ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="typography-ui-label text-foreground">{status.receive?.name || t('settings.feishu.status.bound')}</span>
                <Button variant="outline" size="sm" disabled={isBusy} onClick={() => void rebind()}>
                  {busy === 'bind' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
                  {t('settings.feishu.bind.rebindAction')}
                </Button>
                <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => void unbind()}>
                  {busy === 'unbind' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
                  {t('settings.feishu.bind.unbindAction')}
                </Button>
              </div>
              {status.deepLinkAvailable === false ? (
                <p className="typography-meta text-muted-foreground">{t('settings.feishu.bind.noLinkHint')}</p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <Button variant="default" size="sm" disabled={isBusy || !status.configured} onClick={() => void startBinding()}>
                {busy === 'bind' ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
                {t('settings.feishu.bind.startAction')}
              </Button>
              <p className={cn('min-h-5 typography-meta', bindingActive || !bindingErrorText ? 'text-muted-foreground' : 'text-[var(--status-error)]')}>
                {bindingActive ? t('settings.feishu.bind.waiting') : bindingErrorText}
              </p>
            </div>
          )}
        </SettingsSection>
      )}

      <SettingsSection title={t('settings.feishu.guide.title')}>
        <ol className="list-decimal space-y-1 ps-4 typography-meta text-muted-foreground marker:text-muted-foreground/70">
          <li>{t('settings.feishu.guide.step1')}</li>
          <li>{t('settings.feishu.guide.step2')}</li>
          <li>{t('settings.feishu.guide.step3')}</li>
          <li>{t('settings.feishu.guide.step4')}</li>
        </ol>
        <p className="typography-meta text-muted-foreground">{t('settings.feishu.guide.permissions')}</p>
        <p className="typography-meta text-muted-foreground">{t('settings.feishu.guide.security')}</p>
      </SettingsSection>

      <SettingsSection title={t('settings.feishu.dd.title')}>
        <div className="space-y-1">
          <SettingsCheckboxRow
            checked={ddConfig?.autoAcceptPermissions === true}
            onChange={(checked) => void setDdAutoAccept(checked)}
            label={t('settings.feishu.dd.autoAcceptLabel')}
            description={ddConfig === null && !ddError ? t('settings.feishu.loading') : t('settings.feishu.dd.autoAcceptDescription')}
            ariaLabel={t('settings.feishu.dd.autoAcceptLabel')}
            disabled={ddConfig === null || ddBusy || Boolean(ddError)}
          />
          {ddError ? (
            <p className="flex items-center gap-2 typography-meta text-[var(--status-error)]">
              <Icon name="error-warning" className="size-4 shrink-0" />
              {ddError}
            </p>
          ) : null}
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};
