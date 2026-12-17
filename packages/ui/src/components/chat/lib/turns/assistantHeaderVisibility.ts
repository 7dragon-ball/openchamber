import type { MessageSlice } from './timelineRows';

type AssistantHeaderVisibilityInput = {
    messageId: string;
    assistantHeaderMessageId?: string;
    turnHeaderMessageId?: string;
    slice?: MessageSlice | null;
};

export function shouldShowAssistantHeader({
    messageId,
    assistantHeaderMessageId,
    turnHeaderMessageId,
    slice,
}: AssistantHeaderVisibilityInput): boolean {
    if (slice && slice.index !== 0) return false;
    const headerMessageId = assistantHeaderMessageId ?? turnHeaderMessageId;
    if (!headerMessageId) return true;
    return messageId === headerMessageId;
}
