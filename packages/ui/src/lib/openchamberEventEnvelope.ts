import { z } from 'zod';
import type { JsonValue } from '@openchamber/sdk';

const envelopeSchema = z.object({
  type: z.string().min(1),
  properties: z.json().optional(),
});

export const parseEnvelope = (raw: string): { type: string; properties: JsonValue | undefined } | null => {
  if (!raw || raw.trim().length === 0) return null;
  try {
    const parsed = envelopeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    return { type: parsed.data.type, properties: parsed.data.properties };
  } catch {
    return null;
  }
};
