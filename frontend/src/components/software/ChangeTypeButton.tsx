import React from 'react';
import { Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import ChangeTypeDialog, { type ChangeTypeDialogProps } from './ChangeTypeDialog';

type Props = Pick<ChangeTypeDialogProps, 'items' | 'onChanged' | 'onUndone'> & {
  /** On a list: the button names how many records are ticked, and waits for one. */
  list?: boolean;
};

/**
 * "Change type" on a record or a list, with its window. Shown to whoever may change the type: the
 * infrastructure at member level, and the applications at admin level to turn one into something else.
 */
export default function ChangeTypeButton({ items, list = false, onChanged, onUndone }: Props) {
  const { t } = useTranslation('it');
  const { hasLevel } = useAuth();
  const [open, setOpen] = React.useState(false);
  // Mounted from the first opening on: a list costs nothing before, and the window closes with its transition.
  const [opened, setOpened] = React.useState(false);
  if (!hasLevel('infrastructure', 'member')) return null;
  if (items.some(({ kind }) => kind === 'application') && !hasLevel('applications', 'admin')) return null;
  return (
    <>
      <Button variant="action" size={list ? undefined : 'small'} disabled={items.length === 0} onClick={() => { setOpened(true); setOpen(true); }}>
        {list && items.length > 0 ? t('softwareType.actionSeveral', { count: items.length }) : t('softwareType.action')}
      </Button>
      {opened && <ChangeTypeDialog items={items} open={open} onClose={() => setOpen(false)} onChanged={onChanged} onUndone={onUndone} />}
    </>
  );
}
