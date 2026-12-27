import React from 'react';

import { useSubagentCostRollup } from '@/components/chat/work-status/useSubagentCostRollup';
import { formatCost } from '@/components/chat/work-status/subagentCost';
import { useI18n } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { useCurrentContextReading } from './useCurrentContextReading';

const formatTokens = (tokens: number): string => {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return String(tokens);
};

export const ContextRailTooltipDetails: React.FC<{ showCostBreakdown?: boolean }> = ({ showCostBreakdown = false }) => {
  const { t } = useI18n();
  const { sessionId, fill, limit } = useCurrentContextReading();
  const { totalCost, ownCost, subagentCost } = useSubagentCostRollup(sessionId);
  if (!sessionId || !fill) return null;

  const lines = [
    fill.state === 'measured'
      ? t('contextUsage.tooltip.usedTokens', { tokens: formatTokens(fill.totalTokens) })
      : t('contextUsage.compacted.description'),
    t('contextUsage.tooltip.contextLimit', { tokens: formatTokens(limit) }),
    ...(totalCost !== null && totalCost > 0 ? [t('contextUsage.tooltip.cost', { cost: showCostBreakdown ? formatCost(totalCost) : formatMoney(totalCost) })] : []),
  ];

  return (
    <div className="mt-1 flex flex-col gap-0.5 border-t border-edge pt-1 tabular-nums">
      {lines.map((line) => (
        <span key={line} className="typography-micro text-muted-foreground">{line}</span>
      ))}
      {showCostBreakdown && totalCost !== null && Number.isFinite(totalCost) && totalCost > 0 ? (
        <>
          <span className="typography-micro text-muted-foreground">
            {t('chat.workStatus.section.session')}: <bdi>{formatCost(ownCost)}</bdi>
          </span>
          <span className="typography-micro text-muted-foreground">
            {t('chat.workStatus.section.subagents')}: <bdi>{formatCost(subagentCost)}</bdi>
          </span>
        </>
      ) : null}
    </div>
  );
};
