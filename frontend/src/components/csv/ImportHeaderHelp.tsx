import { Box, Button, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { handFileToAgent } from '../../ai/fileHandoff';
import { chatAwaitsIncludedModelConfirmation } from '../../ai/includedModel';
import { useAiCapabilities } from '../../ai/useAiCapabilities';

/** The refusals about the column titles: a title missing, a title the import does not know. */
const HEADER_CODES = new Set(['CSV_HEADER_MISSING_COLUMNS', 'CSV_HEADER_MISMATCH', 'CSV_HEADER_UNKNOWN_COLUMNS']);

/** The lists the assistant imports (`AI_IMPORT_KEYS` of the server), by the entity key of their endpoint. */
const AGENT_IMPORTS = new Set([
  'applications', 'assets', 'portfolio_projects', 'portfolio_requests', 'tasks', 'incidents', 'contracts',
  'suppliers', 'contacts', 'companies', 'departments', 'cost-centers', 'accounts', 'analytics-categories',
  'business-processes', 'working-day-profiles', 'technologies_asset-links', 'technologies_application-links',
]);

/** True when the file was refused for its column titles. */
export function refusedForHeader(errors: ReadonlyArray<{ code?: string }> | null | undefined): boolean {
  return (errors ?? []).some((error) => !!error.code && HEADER_CODES.has(error.code));
}

/**
 * Under the refusal of a file whose column titles are not the template's: the template, and the
 * assistant when the person may use it and it imports this list. It opens with the file attached.
 */
export default function ImportHeaderHelp({
  entity,
  file,
  request,
  onDownloadTemplate,
  onLeave,
}: {
  /** The list the file belongs to (`csvEntityOf`). */
  entity: string;
  file: File | null;
  /** What the person asks with the file: the title of the dialog. */
  request: string;
  onDownloadTemplate: () => void;
  /** Closes the dialog, before the assistant's page opens. */
  onLeave: () => void;
}) {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const capabilities = useAiCapabilities();
  const agentTakesIt = !!file && AGENT_IMPORTS.has(entity)
    // Its page opens too while the included model waits for its acceptance, and keeps the file.
    && (capabilities.data?.surfaces.chat.available === true || chatAwaitsIncludedModelConfirmation(capabilities.data));

  const giveToAgent = () => {
    if (!file) return;
    handFileToAgent({ file, text: request });
    onLeave();
    navigate('/ai');
  };

  return (
    <Box sx={{ mt: 1, mb: 1 }}>
      <Typography variant="body2">{t(agentTakesIt ? 'csv.headerHelpAgent' : 'csv.headerHelp')}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
        <Button variant="action" size="small" startIcon={<DownloadIcon />} onClick={onDownloadTemplate}>
          {t('csv.downloadTemplate')}
        </Button>
        {agentTakesIt && (
          <Button variant="action" size="small" onClick={giveToAgent}>{t('csv.giveFileToAgent')}</Button>
        )}
      </Box>
    </Box>
  );
}
