import React, { useState } from 'react';
import { Button, Menu, MenuItem } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { drawerMenuItemSx } from '../../theme/formSx';
import TextTooltip from '../workspace/TextTooltip';
import { ExportFormat, readExportFormat, writeExportFormat } from './exportFormat';

/**
 * The export action of a page whose file the server builds (`…/export?format=csv|xlsx`): the page's
 * own button, which opens a compact menu, CSV or Excel, the format last chosen in this browser
 * highlighted (`exportFormat.ts`, shared with the export dialogs and the report menus). The page
 * sends the request with its own parameters in `onExport`. A `tooltip` is on the button alone, announced with it,
 * and hidden while the menu is open. `csvLabel` names the CSV choice of a page that sends another
 * file for it (the audit log's zipped CSV).
 */
export default function ExportFormatButton({
  label,
  onExport,
  disabled = false,
  size,
  tooltip,
  csvLabel,
}: {
  label: string;
  onExport: (format: ExportFormat) => void | Promise<void>;
  disabled?: boolean;
  size?: 'small' | 'medium';
  tooltip?: string;
  csvLabel?: string;
}) {
  const { t } = useTranslation(['ops']);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [remembered, setRemembered] = useState<ExportFormat>(readExportFormat);

  const open = (event: React.MouseEvent<HTMLElement>) => {
    setRemembered(readExportFormat());
    setAnchor(event.currentTarget);
  };

  const choose = (format: ExportFormat) => {
    setAnchor(null);
    writeExportFormat(format);
    setRemembered(format);
    void onExport(format);
  };

  // Enabled, the button itself carries the tooltip and its description; disabled, a wrapper does (`TextTooltip`).
  const button = (
    <Button variant="action" size={size} onClick={open} {...(disabled ? { disabled } : {})} aria-haspopup="menu" aria-expanded={!!anchor}>
      {label}
    </Button>
  );

  return (
    <>
      {tooltip ? <TextTooltip title={anchor ? null : tooltip} asChild>{button}</TextTooltip> : button}
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem sx={drawerMenuItemSx} selected={remembered === 'csv'} onClick={() => choose('csv')}>
          {csvLabel ?? t('ops:reports.shared.exportCsv')}
        </MenuItem>
        <MenuItem sx={drawerMenuItemSx} selected={remembered === 'xlsx'} onClick={() => choose('xlsx')}>
          {t('ops:reports.shared.exportXlsx')}
        </MenuItem>
      </Menu>
    </>
  );
}
