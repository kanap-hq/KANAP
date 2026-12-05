import React from 'react';
import { useTranslation } from 'react-i18next';
import KanapDialog from '../design/KanapDialog';
import DataAccessNodePicker from './DataAccessNodePicker';
import type { AccessNode } from './dataAccess';

type Props = {
  open: boolean;
  onClose: () => void;
  onPick: (node: AccessNode) => void;
};

/** "Who has access to ...": a company or a cost center, picked like the dialog's Add picker. */
export default function DataAccessNodeFilterDialog({ open, onClose, onPick }: Props) {
  const { t } = useTranslation(['admin', 'common']);
  return (
    <KanapDialog
      open={open}
      title={t('admin:dataAccess.filters.node')}
      onClose={onClose}
      onSave={() => undefined}
      showSave={false}
    >
      <DataAccessNodePicker
        onPick={(node) => {
          onPick(node);
          onClose();
        }}
      />
    </KanapDialog>
  );
}
