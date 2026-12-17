import React from 'react';

import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { maduoduoBrandName } from '@maduoduo/ui/brand';

type AssistantMessageHeaderProps = {
    className?: string;
};

export const AssistantMessageHeader = React.memo(function AssistantMessageHeader({ className }: AssistantMessageHeaderProps) {
    const { locale } = useI18n();

    return (
        <div className={cn('flex items-center gap-2', className)}>
            <img
                src="/maduoduo-logo-mark.svg"
                alt=""
                aria-hidden="true"
                className="size-6 shrink-0 rounded-full border border-[var(--interactive-border)]"
            />
            <span className="typography-ui-header font-semibold text-foreground">
                {maduoduoBrandName(locale)}
            </span>
        </div>
    );
});
