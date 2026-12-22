import { describe, expect, test } from 'bun:test';

import {
  actionErrorDescription,
  bindingErrorKey,
  canSaveCredentials,
  credentialsFingerprint,
  persistDdAutoAccept,
  type FeishuErrorKey,
} from './feishu-dd-model';

const translate = (key: FeishuErrorKey): string => `t(${key})`;

describe('feishu dd credentials', () => {
  test('fingerprints the trimmed app id with the secret', () => {
    expect(credentialsFingerprint(' cli_abc ', 'secret')).toBe('["cli_abc","secret"]');
    expect(credentialsFingerprint('cli_abc', 'other')).not.toBe(credentialsFingerprint('cli_abc', 'secret'));
  });

  test('saving requires a non-empty app id and a test for the same input', () => {
    const fingerprint = credentialsFingerprint('cli_abc', 'secret');
    expect(canSaveCredentials('cli_abc', fingerprint, fingerprint)).toBe(true);
    expect(canSaveCredentials('  ', fingerprint, fingerprint)).toBe(false);
    expect(canSaveCredentials('cli_abc', fingerprint, null)).toBe(false);
    expect(canSaveCredentials('cli_abc', fingerprint, credentialsFingerprint('cli_abc', 'changed'))).toBe(false);
  });
});

describe('feishu dd errors', () => {
  test('names the known binding failure causes', () => {
    expect(bindingErrorKey(null)).toBeNull();
    expect(bindingErrorKey('bind_timeout')).toBe('settings.feishu.bind.timeout');
    expect(bindingErrorKey('not_configured')).toBe('settings.feishu.bind.errorNotConfigured');
    expect(bindingErrorKey('long_connection_error')).toBe('settings.feishu.bind.errorConnection');
  });

  test('maps known action error codes and falls back to a generic message', () => {
    expect(actionErrorDescription('', translate)).toBe('');
    expect(actionErrorDescription('missing_credentials', translate)).toBe('t(settings.feishu.credentials.missingCredentials)');
    expect(actionErrorDescription('not_configured', translate)).toBe('t(settings.feishu.bind.errorNotConfigured)');
    expect(actionErrorDescription('network_error', translate)).toBe('t(settings.feishu.bind.errorConnection)');
    expect(actionErrorDescription('invalid app_id', translate)).toBe('t(settings.feishu.actionFailed)');
    expect(actionErrorDescription('status_502', translate)).toBe('t(settings.feishu.actionFailed)');
  });
});

describe('feishu dd auto accept toggle', () => {
  test('keeps the desired value when the save succeeds', async () => {
    const outcome = await persistDdAutoAccept(true, false, async () => {});
    expect(outcome).toEqual({ ok: true, value: true, error: '' });
  });

  test('rolls back to the previous value and keeps the failure reason', async () => {
    const outcome = await persistDdAutoAccept(true, false, async () => {
      throw new Error('permission denied');
    });
    expect(outcome).toEqual({ ok: false, value: false, error: 'permission denied' });
  });
});
