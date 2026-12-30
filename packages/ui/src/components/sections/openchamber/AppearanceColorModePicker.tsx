import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { isDesktopShell, isVSCodeRuntime, isWebRuntime } from '@/lib/desktop';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { getStoredMobileLayoutPreference, setStoredMobileLayoutPreference, type MobileLayoutPreference } from '@/lib/mobileLayoutPreference';
import { cn } from '@/lib/utils';
import type { ThemeMode } from '@/types/theme';

const THEME_MODE_OPTIONS: Array<{ value: ThemeMode; labelKey: 'settings.openchamber.visual.option.themeMode.system' | 'settings.openchamber.visual.option.themeMode.light' | 'settings.openchamber.visual.option.themeMode.dark' }> = [
  { value: 'system', labelKey: 'settings.openchamber.visual.option.themeMode.system' },
  { value: 'light', labelKey: 'settings.openchamber.visual.option.themeMode.light' },
  { value: 'dark', labelKey: 'settings.openchamber.visual.option.themeMode.dark' },
];

const MOBILE_LAYOUT_OPTIONS: Array<{ value: MobileLayoutPreference; labelKey: 'settings.openchamber.visual.option.mobileLayout.default' | 'settings.openchamber.visual.option.mobileLayout.new' }> = [
  { value: 'default', labelKey: 'settings.openchamber.visual.option.mobileLayout.default' },
  { value: 'new', labelKey: 'settings.openchamber.visual.option.mobileLayout.new' },
];

const ThemeModeThumbnail: React.FC<{ mode: ThemeMode }> = ({ mode }) => {
  const renderPane = (variant: 'light' | 'dark', split = false) => {
    const isLight = variant === 'light';
    return (
      <div
        className={cn(
          'flex h-full flex-col overflow-hidden rounded-lg',
          split && isLight && 'rounded-e-none',
          split && !isLight && 'rounded-s-none',
        )}
        style={{ background: isLight ? '#f0f0f0' : '#626262' }}
      >
        <div className="h-[28%] shrink-0 pt-2" style={{ background: isLight ? '#e2e2e2' : '#555555' }}>
          <div className="mx-auto h-[5px] w-2/5 rounded-[3px]" style={{ background: isLight ? '#cccccc' : '#797979' }} />
          <div className="mx-auto mt-1 h-1 w-[28%] rounded-[3px]" style={{ background: isLight ? '#d8d8d8' : '#6f6f6f' }} />
        </div>
        <div
          className={cn('flex flex-1 flex-col gap-1 p-2', !split && 'm-1.5 rounded-md')}
          style={{ background: isLight ? '#ffffff' : '#595959' }}
        >
          <div className="h-[5px] w-[70%] rounded" style={{ background: isLight ? '#dddddd' : '#757575' }} />
          <div className="h-1 w-[90%] rounded" style={{ background: isLight ? '#e8e8e8' : '#696969' }} />
          <div className="h-1 w-[55%] rounded" style={{ background: isLight ? '#e8e8e8' : '#696969' }} />
          <div className="mt-0.5 h-1 w-3/4 rounded" style={{ background: isLight ? '#e8e8e8' : '#696969' }} />
        </div>
      </div>
    );
  };

  if (mode === 'system') {
    return (
      <div className="relative flex h-full w-full overflow-hidden rounded-lg">
        <div className="h-full w-1/2 overflow-hidden">{renderPane('light', true)}</div>
        <div className="h-full w-1/2 overflow-hidden">{renderPane('dark', true)}</div>
        <div className="absolute inset-y-0 inset-s-1/2 w-px bg-black/30" />
      </div>
    );
  }

  return renderPane(mode);
};

export const AppearanceColorModePicker: React.FC = () => {
  const { t } = useI18n();
  const { themeMode, setThemeMode } = useThemeSystem();
  const { isMobile } = useDeviceInfo();
  const [mobileLayoutPreference, setMobileLayoutPreference] = React.useState<MobileLayoutPreference>(() => getStoredMobileLayoutPreference());
  const showMobileLayoutSetting = isMobile && isWebRuntime() && !isDesktopShell() && !isVSCodeRuntime();
  const handleMobileLayoutPreferenceChange = (value: MobileLayoutPreference) => {
    if (value === mobileLayoutPreference) {
      return;
    }
    setMobileLayoutPreference(value);
    setStoredMobileLayoutPreference(value);
    window.location.reload();
  };

  return (
    <section className="px-2 pb-2 pt-0 space-y-2">
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="typography-ui-header font-medium text-foreground">{t('settings.openchamber.visual.section.colorMode')}</span>
        <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3 sm:gap-5">
          {THEME_MODE_OPTIONS.map((option) => {
            const selected = themeMode === option.value;
            const label = t(option.labelKey);
            return (
              <button
                key={option.value}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                className="group flex min-w-0 flex-col items-center gap-2 rounded-xl bg-transparent p-0 text-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                onClick={() => setThemeMode(option.value)}
              >
                <span
                  className={cn(
                    'relative block h-[140px] w-full overflow-hidden rounded-xl outline-solid transition-[outline-color,outline-width,outline-offset,box-shadow,transform] duration-150 ease-out group-active:scale-[0.99]',
                    selected
                      ? 'outline-[2.5px] outline-offset-2 outline-foreground shadow-[0_0_0_4px_rgba(0,0,0,0.06)] dark:shadow-[0_0_0_4px_rgba(255,255,255,0.08)]'
                      : 'outline-[1.5px] outline-offset-0 outline-border shadow-[0_1px_4px_rgba(0,0,0,0.07)] group-hover:outline-foreground/40 dark:shadow-[0_1px_4px_rgba(0,0,0,0.28)]',
                  )}
                >
                  <ThemeModeThumbnail mode={option.value} />
                  {selected && (
                    <span className="absolute bottom-2 end-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#111111] text-white shadow-sm dark:bg-white dark:text-[#111111]">
                      <Icon name="check" className="h-3 w-3" />
                    </span>
                  )}
                </span>
                <span className={cn('typography-ui-label transition-colors', selected ? 'font-medium text-foreground' : 'font-normal text-muted-foreground group-hover:text-foreground')}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {showMobileLayoutSetting && (
        <div className="flex min-w-0 flex-col gap-1.5 py-1.5">
          <span className="typography-ui-header font-medium text-foreground">{t('settings.openchamber.visual.section.mobileLayout')}</span>
          <div className="flex flex-wrap items-center gap-1">
            {MOBILE_LAYOUT_OPTIONS.map((option) => (
              <Button
                key={option.value}
                variant="chip"
                size="xs"
                aria-pressed={mobileLayoutPreference === option.value}
                className="!font-normal"
                onClick={() => handleMobileLayoutPreferenceChange(option.value)}
              >
                {t(option.labelKey)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
