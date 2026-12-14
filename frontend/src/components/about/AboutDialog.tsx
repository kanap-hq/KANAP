import React from 'react';
import { useTranslation } from 'react-i18next';
import KanapDialog from '../design/KanapDialog';
import AboutContent from './AboutContent';

export default function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common']);
  // The path question opened from the window outlives it: a picked path closes the window while
  // the question, or its confirmation, is still on screen.
  const [pathQuestion, setPathQuestion] = React.useState(false);

  return (
    <KanapDialog
      open={open && !pathQuestion}
      keepMounted={pathQuestion}
      title={t('settings:about.title')}
      onClose={onClose}
      onSave={() => undefined}
      showSave={false}
      showFooter={false}
    >
      <AboutContent onNavigate={onClose} onPathQuestion={setPathQuestion} />
    </KanapDialog>
  );
}
