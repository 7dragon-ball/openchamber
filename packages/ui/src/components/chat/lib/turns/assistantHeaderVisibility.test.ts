import { describe, expect, test } from 'bun:test';

import { shouldShowAssistantHeader } from './assistantHeaderVisibility';

describe('shouldShowAssistantHeader', () => {
    test('shows the header only on the first slice of a split assistant message', () => {
        expect(shouldShowAssistantHeader({
            messageId: 'm1',
            slice: { index: 0, count: 2, to: { partId: 'text', offset: 1 } },
        })).toBe(true);
        expect(shouldShowAssistantHeader({
            messageId: 'm1',
            slice: { index: 1, count: 2, from: { partId: 'text', offset: 1 } },
        })).toBe(false);
    });

    test('shows the header only on the first assistant message of a turn', () => {
        expect(shouldShowAssistantHeader({
            messageId: 'm1',
            assistantHeaderMessageId: 'm1',
        })).toBe(true);
        expect(shouldShowAssistantHeader({
            messageId: 'm2',
            assistantHeaderMessageId: 'm1',
        })).toBe(false);
    });

    test('falls back to the turn header id when assistantHeaderMessageId is absent', () => {
        expect(shouldShowAssistantHeader({
            messageId: 'm1',
            turnHeaderMessageId: 'm1',
        })).toBe(true);
        expect(shouldShowAssistantHeader({
            messageId: 'm2',
            turnHeaderMessageId: 'm1',
        })).toBe(false);
    });

    test('omits later slices even when no header id is supplied', () => {
        expect(shouldShowAssistantHeader({
            messageId: 'm1',
            slice: { index: 1, count: 2, from: { partId: 'text', offset: 1 } },
        })).toBe(false);
    });
});
