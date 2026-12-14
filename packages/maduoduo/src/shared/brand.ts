export interface MaduoduoBrandProfile {
  productName: string;
  displayNames: Record<string, string>;
}

// 打包标识与原生外壳用 productName（ASCII），界面文案按语言用 displayNames。
export const DEFAULT_MADUODUO_BRAND_PROFILE: MaduoduoBrandProfile = {
  productName: 'Maduoduo',
  displayNames: {
    'zh-CN': '码多多',
    'zh-TW': '碼多多',
  },
};

export const normalizeMaduoduoBrandProfile = (value: unknown): MaduoduoBrandProfile => {
  if (!value || typeof value !== 'object') return DEFAULT_MADUODUO_BRAND_PROFILE;
  const source = value as Record<string, unknown>;
  const productName = typeof source.productName === 'string' ? source.productName.trim() : '';
  if (!productName) return DEFAULT_MADUODUO_BRAND_PROFILE;
  const displayNames: Record<string, string> = {};
  if (source.displayNames && typeof source.displayNames === 'object') {
    for (const [locale, name] of Object.entries(source.displayNames as Record<string, unknown>)) {
      if (typeof name === 'string' && name.trim()) displayNames[locale] = name.trim();
    }
  }
  return { productName, displayNames };
};

export const maduoduoBrandNameForLocale = (brand: MaduoduoBrandProfile, locale: string): string => (
  brand.displayNames[locale] || brand.productName
);
