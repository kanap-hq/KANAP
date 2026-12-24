import React from 'react';
import { Button, Menu, MenuItem } from '@mui/material';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useTranslation } from 'react-i18next';
import { WorkingLabel } from '../../../components/design';
import { useDocumentExport } from '../../../components/ExportButton';
import { useDocumentImport } from '../../../components/ImportButton';
import ShareDialog from '../../../components/ShareDialog';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { drawerMenuItemSx } from '../../../theme/formSx';

type Props = {
  /** A version may be created; absent, the item is too. */
  onCreateVersion?: () => void;
  creatingVersion: boolean;
  /** The import of a Word file; absent, the item is too. */
  importOptions: Parameters<typeof useDocumentImport>[0] & { available: boolean };
  exportOptions: Parameters<typeof useDocumentExport>[0] & { disabled: boolean };
  /** The document to share, once it exists. */
  share?: { id: string; name: string; number: number | null; ref: string | null };
  /** A review may be asked for; absent, the item is too. */
  onRequestReview?: () => void;
};

/** The "..." of a document being written: the actions its header shows as buttons while it is read. */
export default function KnowledgeMoreMenu({ onCreateVersion, creatingVersion, importOptions, exportOptions, share, onRequestReview }: Props) {
  const { t } = useTranslation(['knowledge', 'common']);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const { importing, openPicker, importDialog } = useDocumentImport(importOptions);
  const { exporting, openFormats, formatMenu } = useDocumentExport(exportOptions);
  const working = importing || exporting || creatingVersion;

  const item = (label: string, action: () => void, disabled = false) => (
    <MenuItem sx={drawerMenuItemSx} disabled={disabled} onClick={() => { setOpen(false); action(); }}>{label}</MenuItem>
  );

  return (
    <>
      <TextTooltip asChild title={t('common:buttons.moreActions')}>
        <Button
          ref={buttonRef}
          variant="action"
          size="small"
          aria-label={t('common:buttons.moreActions')}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-busy={working || undefined}
          onClick={() => setOpen(true)}
          sx={{ minWidth: 0 }}
        >
          <WorkingLabel working={working}><MoreHorizIcon sx={{ fontSize: 16, display: 'block' }} /></WorkingLabel>
        </Button>
      </TextTooltip>
      <Menu anchorEl={buttonRef.current} open={open} onClose={() => setOpen(false)}>
        {onCreateVersion && item(t('workspace.actions.createVersion'), onCreateVersion, creatingVersion)}
        {importOptions.available && item(t('common:import.button'), openPicker, importing)}
        {item(t('common:export.button'), () => { if (buttonRef.current) openFormats(buttonRef.current); }, exportOptions.disabled || exporting)}
        {share && item(t('common:share.share'), () => setShareOpen(true))}
        {onRequestReview && item(t('workspace.actions.requestReview'), onRequestReview)}
      </Menu>
      {importDialog}
      {formatMenu}
      {share && (
        <ShareDialog
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          itemType="document"
          itemId={share.id}
          itemName={share.name}
          itemNumber={share.number}
          itemRef={share.ref}
        />
      )}
    </>
  );
}
