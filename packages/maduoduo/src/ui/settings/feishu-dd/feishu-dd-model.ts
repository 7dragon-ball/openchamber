export type FeishuErrorKey =
  | 'settings.feishu.credentials.missingCredentials'
  | 'settings.feishu.bind.errorNotConfigured'
  | 'settings.feishu.bind.errorConnection'
  | 'settings.feishu.bind.timeout'
  | 'settings.feishu.actionFailed';

const CONNECTION_ERROR_CODES = new Set([
  'network_error',
  'connection_disabled',
  'long_connection_start_failed',
  'long_connection_error',
  'feishu_sdk_unavailable',
  'superseded',
  'not_started',
]);

export const credentialsFingerprint = (appId: string, appSecret: string): string =>
  JSON.stringify([appId.trim(), appSecret.trim()]);

export const canSaveCredentials = (appId: string, fingerprint: string, testedFingerprint: string | null): boolean =>
  Boolean(appId.trim()) && testedFingerprint === fingerprint;

export const bindingErrorKey = (error: string | null | undefined): FeishuErrorKey | null => {
  if (!error) return null;
  if (error === 'bind_timeout') return 'settings.feishu.bind.timeout';
  if (error === 'not_configured') return 'settings.feishu.bind.errorNotConfigured';
  return 'settings.feishu.bind.errorConnection';
};

export const actionErrorDescription = (error: string, t: (key: FeishuErrorKey) => string): string => {
  if (!error) return '';
  if (error === 'missing_credentials') return t('settings.feishu.credentials.missingCredentials');
  if (error === 'not_configured') return t('settings.feishu.bind.errorNotConfigured');
  if (error === 'bind_timeout') return t('settings.feishu.bind.timeout');
  if (CONNECTION_ERROR_CODES.has(error)) return t('settings.feishu.bind.errorConnection');
  return t('settings.feishu.actionFailed');
};

export interface DdAutoAcceptOutcome {
  ok: boolean;
  value: boolean;
  error: string;
}

export const persistDdAutoAccept = async (
  desired: boolean,
  previous: boolean,
  save: (value: boolean) => Promise<void>,
): Promise<DdAutoAcceptOutcome> => {
  try {
    await save(desired);
    return { ok: true, value: desired, error: '' };
  } catch (error) {
    return { ok: false, value: previous, error: error instanceof Error ? error.message : '' };
  }
};
