import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

type PinToMenuSlots = {
  Item: React.ElementType;
};

export const PinToMenu: React.FC<{
  slots: PinToMenuSlots;
  pinned: boolean;
  onPin: () => void;
  onUnpin: () => void;
  itemClassName?: string;
}> = ({ slots: { Item }, pinned, onPin, onUnpin, itemClassName }) => {
  const { t } = useI18n();
  return (
    <Item className={itemClassName} onClick={pinned ? onUnpin : onPin}>
      <Icon name={pinned ? 'unpin' : 'pushpin'} className="h-4 w-4" />
      <span>{pinned ? t('sessions.sidebar.session.menu.unpin') : t('sessions.sidebar.session.menu.pin')}</span>
    </Item>
  );
};
