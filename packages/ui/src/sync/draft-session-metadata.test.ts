import { describe, expect, test } from 'bun:test';
import { getFeishuReminder, withFeishuReminder } from '@/lib/sessionReviewMetadata';
import { useFeishuReminderDraftStore } from '@maduoduo/ui/stores/useFeishuReminderDraftStore';
import { draftSessionMetadata } from './draft-session-metadata';

describe('feishu completion reminder metadata', () => {
  test('draft metadata carries the reminder flag only for the enabled draft', () => {
    useFeishuReminderDraftStore.getState().setForDraft(7, true);
    expect(draftSessionMetadata({ draftId: 7 })).toEqual({ openchamber: { feishuReminder: true } });
    expect(draftSessionMetadata({ draftId: 8 })).toBeUndefined();
    useFeishuReminderDraftStore.getState().setForDraft(7, false);
    expect(draftSessionMetadata({ draftId: 7 })).toBeUndefined();
  });

  test('session metadata toggles the flag without dropping other openchamber fields', () => {
    const enabled = withFeishuReminder({ openchamber: { goal: { id: 'g1' } } }, true);
    expect(getFeishuReminder({ metadata: enabled })).toBe(true);

    const disabled = withFeishuReminder(enabled, false);
    expect(getFeishuReminder({ metadata: disabled })).toBe(false);
    expect(disabled).toEqual({ openchamber: { goal: { id: 'g1' }, feishuReminder: false } });
  });
});
