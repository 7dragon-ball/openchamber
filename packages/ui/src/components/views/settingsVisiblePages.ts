import {
  SETTINGS_PAGE_METADATA,
  isSettingsPageHidden,
  type SettingsPageMeta,
  type SettingsPageSlug,
  type SettingsRuntimeContext,
} from '@/lib/settings/metadata';

export const isSettingsPageAvailable = (page: SettingsPageMeta, ctx: SettingsRuntimeContext): boolean => (
  page.isAvailable?.(ctx) ?? true
);

interface VisibleSettingsPagesOptions {
  runtimeCtx: SettingsRuntimeContext;
  isMobile: boolean;
  visiblePageSlugs?: SettingsPageSlug[];
}

export const filterVisibleSettingsPages = ({ runtimeCtx, isMobile, visiblePageSlugs }: VisibleSettingsPagesOptions): SettingsPageMeta[] => {
  const allowedPages = visiblePageSlugs ? new Set<SettingsPageSlug>(visiblePageSlugs) : null;
  return SETTINGS_PAGE_METADATA
    .filter((page) => page.slug !== 'home')
    .filter((page) => !isSettingsPageHidden(page.slug))
    .filter((page) => !allowedPages || allowedPages.has(page.slug))
    .filter((page) => isSettingsPageAvailable(page, runtimeCtx))
    .filter((page) => !(runtimeCtx.isVSCode && page.slug === 'projects'))
    .filter((page) => !(isMobile && page.slug === 'shortcuts'));
};
