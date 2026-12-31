import { opencodeClient } from '@/lib/opencode/client';
import { flattenAssistantTextParts, flattenUserTextParts } from '@/lib/messages/messageText';
import { deleteSession as deleteSessionAction } from './session-actions';
import { useSelectionStore } from './selection-store';
import { useSessionUIStore } from './session-ui-store';

export async function summarizeSessionToNewSession(sessionId: string): Promise<void> {
  const store = useSessionUIStore.getState();
  const directory = store.getDirectoryForSession(sessionId) ?? opencodeClient.getDirectory();
  const page = await opencodeClient.getSessionMessages(sessionId, { limit: 10000 }, directory ?? undefined);
  const transcript = page.items
    .map(({ info, parts }) => {
      const text = info.role === 'user'
        ? flattenUserTextParts(parts)
        : info.role === 'assistant'
          ? flattenAssistantTextParts(parts)
          : '';
      if (!text) return '';
      return `${info.role === 'user' ? 'User' : 'Assistant'}:\n${text}`;
    })
    .filter(Boolean)
    .join('\n\n')
    .trim();

  if (!transcript) throw new Error('Session has no text to summarize');

  const recorded = store.getLastUserChoice(sessionId);
  const fallback = useSelectionStore.getState().lastUsedProvider;
  const providerID = recorded?.providerID ?? fallback?.providerID;
  const modelID = recorded?.modelID ?? fallback?.modelID;
  if (!providerID || !modelID) throw new Error('No model configured');

  const newSession = await store.createSession(undefined, directory);
  if (!newSession) throw new Error('Failed to create summary session');

  const prompt = [
    'Create a concise handoff summary of the complete session transcript below.',
    "Include: the user's goals, key decisions, completed work, unresolved issues, important files or constraints, and concrete next steps.",
    'Write the result as actionable context for continuing the work in this new session. Do not omit unresolved items.',
    'Write the summary in the same primary language as the original user conversation. If the conversation is primarily Chinese, write the summary in Simplified Chinese.',
    'Preserve code, file paths, commands, identifiers, and proper nouns exactly as they appear in the transcript.',
    '\n--- Session transcript ---\n',
    transcript,
  ].join('\n');

  try {
    await store.sendMessage(
      prompt,
      providerID,
      modelID,
      recorded?.agent ?? store.getCurrentAgent(sessionId),
      undefined,
      undefined,
      undefined,
      recorded?.variant,
      undefined,
      { sessionId: newSession.id },
    );
  } catch (error) {
    await deleteSessionAction(newSession.id).catch(() => undefined);
    throw error;
  }
}
