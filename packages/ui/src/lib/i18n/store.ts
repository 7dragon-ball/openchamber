import { create } from 'zustand';

import { maduoduoBrandName } from '@maduoduo/ui/brand';
import { captureRuntimeInstance } from '../runtime-switch';
import { dict as enDict, type I18nKey } from './messages/en';
import { dict as zhCNDict } from './messages/zh-CN';
import { DEFAULT_LOCALE, PRODUCT_DEFAULT_LOCALE, detectInitialLocale, type Locale, writeStoredLocale } from './runtime';
import { formatTemplate, type I18nParams } from './format';

export type I18nDictionary = Record<I18nKey, string>;

type I18nState = {
  locale: Locale;
  dictionary: I18nDictionary;
  loadingLocale: Locale | null;
  setLocale: (locale: Locale) => Promise<boolean>;
  restoreLocale: () => void;
  applyProfileLocale: (locale: Locale) => Promise<boolean>;
};

// 中文与英文一样静态预置：码多多默认中文，首帧不能先闪英文（1.0 两个字典都是静态导入）。
const dictionaries = new Map<Locale, I18nDictionary>([
  [DEFAULT_LOCALE, enDict],
  [PRODUCT_DEFAULT_LOCALE, zhCNDict],
]);

// 浏览器入口导入时已有 window，按已存选择/产品默认中文初始化；无 window 的运行环境（测试、SSR）
// 保持上游的英文兜底，避免被产品默认语言影响。
const initialLocale = typeof window === 'undefined' ? DEFAULT_LOCALE : detectInitialLocale();

type DictionaryImporter = (locale: Locale) => Promise<I18nDictionary>;

let dictionaryImporterOverride: DictionaryImporter | undefined;

export function resetI18nDictionaryCacheForTests(): void {
  dictionaries.clear();
  dictionaries.set(DEFAULT_LOCALE, enDict);
  dictionaries.set(PRODUCT_DEFAULT_LOCALE, zhCNDict);
}

export function setI18nDictionaryImporterForTests(importer?: DictionaryImporter): void {
  dictionaryImporterOverride = importer;
}

async function loadDictionary(locale: Locale): Promise<I18nDictionary> {
  const cached = dictionaries.get(locale);
  if (cached) {
    return cached;
  }

  const dict = await (dictionaryImporterOverride ?? importDictionary)(locale);
  dictionaries.set(locale, dict);
  return dict;
}

async function importDictionary(locale: Locale): Promise<I18nDictionary> {
  const mod = locale === 'zh-CN'
    ? await import('./messages/zh-CN') as { dict: I18nDictionary }
    : locale === 'fr'
      ? await import('./messages/fr') as { dict: I18nDictionary }
      : locale === 'nl'
        ? await import('./messages/nl') as { dict: I18nDictionary }
    : locale === 'zh-TW'
      ? await import('./messages/zh-TW') as { dict: I18nDictionary }
      : locale === 'es'
        ? await import('./messages/es') as { dict: I18nDictionary }
        : locale === 'pt-BR'
          ? await import('./messages/pt-BR') as { dict: I18nDictionary }
          : locale === 'uk'
            ? await import('./messages/uk') as { dict: I18nDictionary }
            : locale === 'ko'
              ? await import('./messages/ko') as { dict: I18nDictionary }
              : locale === 'pl'
                ? await import('./messages/pl') as { dict: I18nDictionary }
                : locale === 'de'
                  ? await import('./messages/de') as { dict: I18nDictionary }
                  : locale === 'ja'
                    ? await import('./messages/ja') as { dict: I18nDictionary }
                    : locale === 'tr'
                      ? await import('./messages/tr') as { dict: I18nDictionary }
                      : locale === 'ar'
                        ? await import('./messages/ar')
                        : locale === 'he'
                          ? await import('./messages/he')
                          : locale === 'it'
                            ? await import('./messages/it')
                            : locale === 'gl'
                              ? await import('./messages/gl')
                              : { dict: enDict };
  return mod.dict;
}

export const useI18nStore = create<I18nState>()((set, get) => {
  let latestProfileRequest = 0;
  let latestSelection = 0;
  let selectionRevision = 0;
  let profileRevision = 0;
  type PendingLocale = { result: Promise<boolean>; isCurrent: () => boolean };
  let pendingSelection: PendingLocale | undefined;
  let pendingLoad: symbol | undefined;
  let wakeSelectionWaiters = () => {};
  let selectionChanged = new Promise<void>((resolve) => { wakeSelectionWaiters = resolve; });
  const notifySelectionChanged = () => {
    const wake = wakeSelectionWaiters;
    selectionChanged = new Promise<void>((resolve) => { wakeSelectionWaiters = resolve; });
    wake();
  };

  const applyLocale = async (
    locale: Locale,
    kind: 'startup' | 'profile' | 'selection',
    canCommit: () => boolean,
  ): Promise<boolean> => {
    const request = Symbol();
    let dictionary = dictionaries.get(locale);
    const persist = kind !== 'startup' || get().locale !== locale || !dictionary;
    try {
      if (!dictionary) {
        pendingLoad = request;
        set({ loadingLocale: locale });
        dictionary = await loadDictionary(locale);
      }
      while (kind !== 'selection' && canCommit() && pendingSelection?.isCurrent()) {
        await Promise.race([pendingSelection.result, selectionChanged]);
      }
      if (!canCommit()) return false;
      if (kind === 'selection') selectionRevision++;
      if (kind === 'profile') profileRevision++;
      if (persist) writeStoredLocale(locale);
      if (pendingLoad === request) {
        pendingLoad = undefined;
        set({ locale, dictionary, loadingLocale: null });
      } else if (get().locale !== locale) {
        set({ locale, dictionary });
      }
      return true;
    } catch (error) {
      console.error(`[i18n] failed to load locale ${locale}`, error);
      return false;
    } finally {
      if (pendingLoad === request) {
        pendingLoad = undefined;
        set({ loadingLocale: null });
      }
    }
  };

  return {
    locale: initialLocale,
    dictionary: dictionaries.get(initialLocale) ?? enDict,
    loadingLocale: null,
    setLocale: async (locale) => {
      const isCurrent = captureRuntimeInstance();
      const request = ++latestSelection;
      const selection = {
        isCurrent,
        result: applyLocale(locale, 'selection', () => request === latestSelection && isCurrent()),
      };
      pendingSelection = selection;
      notifySelectionChanged();
      try {
        return await selection.result;
      } finally {
        if (pendingSelection === selection) {
          pendingSelection = undefined;
          notifySelectionChanged();
        }
      }
    },
    restoreLocale: () => {
      const selection = selectionRevision;
      const profile = profileRevision;
      void applyLocale(detectInitialLocale(), 'startup', () => selection === selectionRevision && profile === profileRevision);
    },
    applyProfileLocale: (locale) => {
      const isCurrent = captureRuntimeInstance();
      const request = ++latestProfileRequest;
      const revision = selectionRevision;
      return applyLocale(locale, 'profile', () => isCurrent() && request === latestProfileRequest && revision === selectionRevision);
    },
  };
});

export function initializeLocale(): void {
  useI18nStore.getState().restoreLocale();
}

export function formatMessage(dictionary: I18nDictionary, key: I18nKey, params?: I18nParams): string {
  // 语言包里的品牌词统一写成 {brand}，按当前语言注入展示名（简体中文为“码多多”，其余为 productName）。
  const brand = maduoduoBrandName(useI18nStore.getState().locale);
  return formatTemplate(dictionary[key] ?? enDict[key] ?? key, { ...params, brand });
}

export type { I18nKey, I18nParams, Locale };
