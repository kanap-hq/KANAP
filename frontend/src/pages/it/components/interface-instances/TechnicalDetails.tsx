import React from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { form } from './model';

const storage = 'kanap.interfaces.technicalDetails';

// The connection shortcut opens the panel once, without changing the saved preference.
export default function TechnicalDetails({ network, children }: { network: boolean; children: React.ReactNode }) {
  const { t } = useTranslation('it');
  const [expanded, setExpanded] = React.useState(() => {
    try { return network || localStorage.getItem(storage) === 'open'; }
    catch { return network; }
  });
  return (
    <Box component="details" open={expanded}>
      <Box component="summary" sx={{ cursor: 'pointer', color: 'kanap.teal', fontSize: 13 }}
        onClick={(event) => {
          // A native toggle is queued and can arrive after the dialog has been closed.
          event.preventDefault();
          setExpanded(!expanded);
          try { localStorage.setItem(storage, expanded ? 'closed' : 'open'); } catch { /* Storage disabled. */ }
        }}>
        {t(form + 'details')}
      </Box>
      {children}
    </Box>
  );
}
