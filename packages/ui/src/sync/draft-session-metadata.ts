import { isFeishuReminderDraftEnabled } from "@maduoduo/ui/stores/useFeishuReminderDraftStore"
import type { Metadata } from "@/lib/opencode/model"
import { newLeadMarker } from "@/lib/sessionLead"
import type { NewSessionDraftState } from "./session-ui-store"

export const draftSessionMetadata = (draft: Pick<NewSessionDraftState, "projectContextPins" | "lead" | "draftId">): Metadata | undefined => {
  const draftPins = draft.projectContextPins ?? { notes: [], plans: [] }
  const pins = draftPins.notes.length > 0 || draftPins.plans.length > 0 ? { project_context_pins: draftPins } : null
  const lead = draft.lead ? { lead: newLeadMarker(Date.now()) } : null
  const feishuReminder = isFeishuReminderDraftEnabled(draft.draftId) ? { feishuReminder: true } : null
  return pins || lead || feishuReminder ? { openchamber: { ...pins, ...lead, ...feishuReminder } } : undefined
}
