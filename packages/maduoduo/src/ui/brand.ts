import {
  DEFAULT_MADUODUO_BRAND_PROFILE,
  maduoduoBrandNameForLocale,
  normalizeMaduoduoBrandProfile,
  type MaduoduoBrandProfile,
} from '@maduoduo/shared/brand';

// 构建时由 brand/<id>.json 注入（见 packages/web/vite.config.ts）；测试与未注入的
// 构建走品牌默认值，行为与码多多正式构建一致。
const readBuildBrandProfile = (): MaduoduoBrandProfile => {
  const raw = import.meta.env.VITE_MADUODUO_BRAND_PROFILE;
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_MADUODUO_BRAND_PROFILE;
  try {
    return normalizeMaduoduoBrandProfile(JSON.parse(raw));
  } catch {
    return DEFAULT_MADUODUO_BRAND_PROFILE;
  }
};

export const maduoduoBrand = readBuildBrandProfile();

export const maduoduoProductName = maduoduoBrand.productName;

export const maduoduoBrandName = (locale: string): string => maduoduoBrandNameForLocale(maduoduoBrand, locale);
