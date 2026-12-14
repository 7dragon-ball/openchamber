import { dict as enDict } from '../messages/en';
import { useI18nStore } from '../store';

export const pinEnglishLocale = (): void => {
  useI18nStore.setState({ locale: 'en', dictionary: enDict, loadingLocale: null });
};
