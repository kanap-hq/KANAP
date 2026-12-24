import React from 'react';
import { Button, Menu, MenuItem } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { exportDocument, DocumentExportFormat } from '../api/endpoints/export';
import { downloadBlob } from '../utils/downloadBlob';
import { useKanapDialogs, WorkingLabel } from './design';

interface DocumentExportOptions {
  content: string;
  title?: string;
  getContent?: () => string;
}

interface ExportButtonProps extends DocumentExportOptions {
  disabled?: boolean;
  size?: 'small' | 'medium' | 'large';
  buttonVariant?: string;
}

const FORMATS: Array<{ value: DocumentExportFormat; label: string }> = [
  { value: 'pdf', label: 'PDF' },
  { value: 'docx', label: 'DOCX' },
  { value: 'odt', label: 'ODT' },
];

function sanitizeFilename(value: string): string {
  const cleaned = String(value || 'document')
    .trim()
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+/, '')
    .replace(/_+$/, '');
  return cleaned || 'document';
}

/**
 * The export of a document: `openFormats` opens the menu of formats under a control, and
 * `formatMenu` is that menu, drawn by the caller. `ExportButton` is its button; a page's "..." menu
 * opens the formats from its own.
 */
export function useDocumentExport({ content, title, getContent }: DocumentExportOptions) {
  const { t } = useTranslation('common');
  const dialogs = useKanapDialogs();
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
  const [exporting, setExporting] = React.useState<DocumentExportFormat | null>(null);

  const handleExport = async (format: DocumentExportFormat) => {
    setAnchorEl(null);
    setExporting(format);
    try {
      const resolvedContent = getContent ? getContent() : content;
      if (!String(resolvedContent || '').trim()) {
        return;
      }
      const result = await exportDocument({
        content: resolvedContent,
        format,
        title,
      });
      const fallbackName = `${sanitizeFilename(title || 'document')}.${format}`;
      downloadBlob(result.blob, result.filename || fallbackName);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Document export failed', error);
      // Extract error message from blob response (axios returns blob even for errors when responseType is 'blob')
      const blobData = (error as any)?.response?.data;
      if (blobData instanceof Blob) {
        try {
          const text = await blobData.text();
          // eslint-disable-next-line no-console
          console.error('[ExportButton] server error body:', text);
          try {
            const parsed = JSON.parse(text);
            await dialogs.alert({ message: t('export.exportFailed', { message: parsed?.message || text }), intent: 'danger' });
          } catch {
            await dialogs.alert({ message: t('export.exportFailed', { message: text }), intent: 'danger' });
          }
        } catch {
          await dialogs.alert({ message: t('export.exportFailedGeneric'), intent: 'danger' });
        }
      } else {
        await dialogs.alert({ message: t('export.exportFailedGeneric'), intent: 'danger' });
      }
    } finally {
      setExporting(null);
    }
  };

  const openFormats = (anchor: HTMLElement) => {
    if (getContent && !String(getContent() || '').trim()) return;
    setAnchorEl(anchor);
  };

  const formatMenu = (
    <Menu
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={() => setAnchorEl(null)}
    >
      {FORMATS.map((format) => (
        <MenuItem
          key={format.value}
          onClick={() => void handleExport(format.value)}
        >
          {format.label}
        </MenuItem>
      ))}
    </Menu>
  );

  return { exporting: exporting !== null, openFormats, formatMenu };
}

export default function ExportButton({
  content,
  title,
  disabled = false,
  size = 'small',
  getContent,
  buttonVariant = 'outlined',
}: ExportButtonProps) {
  const { t } = useTranslation('common');
  const { exporting, openFormats, formatMenu } = useDocumentExport({ content, title, getContent });
  const canExport = !disabled && (getContent ? true : String(content || '').trim().length > 0);

  return (
    <>
      <Button
        size={size}
        variant={buttonVariant as any}
        disabled={!canExport || exporting}
        aria-busy={exporting || undefined}
        onClick={(event) => openFormats(event.currentTarget)}
      >
        <WorkingLabel working={exporting}>{t('export.button')}</WorkingLabel>
      </Button>
      {formatMenu}
    </>
  );
}
