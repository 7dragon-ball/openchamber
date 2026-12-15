import { z } from 'zod';

export interface ServerBrandProfile {
  productName: string;
  displayNames: Record<string, string>;
}

const DEFAULT_SERVER_BRAND_PROFILE: ServerBrandProfile = {
  productName: 'Maduoduo',
  displayNames: {
    'zh-CN': '码多多',
    'zh-TW': '碼多多',
  },
};

const brandProfileSchema = z.object({
  productName: z.string().trim().min(1),
  displayNames: z.record(z.string(), z.string()).default({}),
});

const parseJson = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const readServerBrandProfile = (env: NodeJS.ProcessEnv = process.env): ServerBrandProfile => {
  const raw = env.MADUODUO_BRAND_PROFILE;
  if (!raw?.trim()) return DEFAULT_SERVER_BRAND_PROFILE;
  const parsed = brandProfileSchema.safeParse(parseJson(raw));
  if (!parsed.success) return DEFAULT_SERVER_BRAND_PROFILE;
  return { productName: parsed.data.productName, displayNames: parsed.data.displayNames };
};

export const serverBrandName = (locale = 'en', env: NodeJS.ProcessEnv = process.env): string => {
  const profile = readServerBrandProfile(env);
  return profile.displayNames[locale] || profile.productName;
};
