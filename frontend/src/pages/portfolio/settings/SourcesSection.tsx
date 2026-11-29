import { Button, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '../../../components/settings';
import type { PortfolioSource } from './types';
import { ValueRow } from './ValueRow';

/** The sources of the classification tab. */
export function SourcesSection({
  sources,
  canEdit,
  onEditSource,
  onCreateSource,
  onDeleteSource,
  onToggleSource,
}: {
  sources: PortfolioSource[];
  canEdit: boolean;
  onEditSource: (source: PortfolioSource) => void;
  onCreateSource: () => void;
  /** Absent: no delete offered. */
  onDeleteSource?: (id: string) => void;
  onToggleSource: (source: PortfolioSource) => void | Promise<unknown>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);

  return (
    <SettingsSection
      title={t('settings.classification.sections.sources')}
      defaultExpanded
      actions={canEdit ? (
        <Button variant="action" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={onCreateSource}>
          {t('settings.actions.addSource')}
        </Button>
      ) : undefined}
    >
      <Stack spacing={1}>
        {sources.map((source) => (
          <ValueRow
            key={source.id}
            label={source.name}
            description={source.description}
            active={source.is_active}
            canEdit={canEdit}
            onToggle={() => onToggleSource(source)}
            onEdit={() => onEditSource(source)}
            onDelete={onDeleteSource ? () => onDeleteSource(source.id) : undefined}
          />
        ))}
        {sources.length === 0 && (
          <Typography className="kanap-empty-state" sx={{ fontSize: 13, color: 'kanap.text.tertiary', m: 0 }}>
            {t('settings.classification.empty.sources')}
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  );
}
