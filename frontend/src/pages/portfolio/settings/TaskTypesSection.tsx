import { Button, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '../../../components/settings';
import { localizeTaskType } from '../../../utils/taskTypeLocalization';
import { useCatalogLocale } from '../../../hooks/useLocalizedTaskTypes';
import type { PortfolioTaskType } from './types';
import { ValueRow } from './ValueRow';

/** The task types of the classification tab. */
export function TaskTypesSection({
  taskTypes,
  canEdit,
  onEditTaskType,
  onCreateTaskType,
  onDeleteTaskType,
  onToggleTaskType,
}: {
  taskTypes: PortfolioTaskType[];
  canEdit: boolean;
  onEditTaskType: (taskType: PortfolioTaskType) => void;
  onCreateTaskType: () => void;
  /** Absent: no delete offered. */
  onDeleteTaskType?: (id: string) => void;
  onToggleTaskType: (taskType: PortfolioTaskType) => void | Promise<unknown>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const catalogLocale = useCatalogLocale();

  return (
    <SettingsSection
      title={t('settings.classification.sections.taskTypes')}
      defaultExpanded
      actions={canEdit ? (
        <Button variant="action" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={onCreateTaskType}>
          {t('settings.actions.addTaskType')}
        </Button>
      ) : undefined}
    >
      <Stack spacing={1}>
        {taskTypes.map((taskType) => {
          const shown = localizeTaskType(taskType, catalogLocale);
          return (
            <ValueRow
              key={taskType.id}
              label={shown.name}
              description={shown.description}
              active={taskType.is_active}
              canEdit={canEdit}
              onToggle={() => onToggleTaskType(taskType)}
              onEdit={() => onEditTaskType(taskType)}
              onDelete={onDeleteTaskType ? () => onDeleteTaskType(taskType.id) : undefined}
            />
          );
        })}
        {taskTypes.length === 0 && (
          <Typography className="kanap-empty-state" sx={{ fontSize: 13, color: 'kanap.text.tertiary', m: 0 }}>
            {t('settings.classification.empty.taskTypes')}
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  );
}
