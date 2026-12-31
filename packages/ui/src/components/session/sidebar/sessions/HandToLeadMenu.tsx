import type React from 'react';
import { openLeadAppearance } from '@/components/session/leadAppearanceRequest';
import { LeadAvatarIcon } from '@/components/session/LeadAvatarIcon';
import { useI18n } from '@/lib/i18n';
import type { LeadAvatar } from '@/lib/leadAvatar';
import type { Session } from '@/lib/opencode/model';
import { SessionMenuItemHint } from '../../SessionMenuItemHint';
import type { SessionMenuSlots } from './sessionMenuSlots';

export function LeadAppearanceMenuItem({ session, avatar, Item }: { session: Session; avatar: LeadAvatar; Item: SessionMenuSlots['Item'] }) {
  const { t } = useI18n();
  return (
    <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.leadAppearance')}>
      <Item onClick={(event: React.MouseEvent<HTMLElement>) => openLeadAppearance(session, event)} className="[&>svg]:me-1" data-session-lead-appearance={session.id}>
        <LeadAvatarIcon sessionId={session.id} avatar={avatar} className="me-1 h-4 w-4" />
        {t('sessions.sidebar.session.menu.leadAppearance')}
      </Item>
    </SessionMenuItemHint>
  );
}
