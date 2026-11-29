import { useCallback, useState } from 'react';
import {
  Box, Button, Card, CardContent, Collapse, IconButton, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '../../../components/settings';
import type { PortfolioCategory, PortfolioStream } from './types';
import { usePendingSwitch } from './usePendingSwitch';
import { ValueRow } from './ValueRow';

const emptySx = { fontSize: 13, color: 'kanap.text.tertiary', m: 0 } as const;

/** A category's switch: inactive while its save runs (`usePendingSwitch`). */
function CategorySwitch({ category, canEdit, onToggle }: {
  category: PortfolioCategory;
  canEdit: boolean;
  onToggle: (category: PortfolioCategory) => void | Promise<unknown>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const [busy, toggle] = usePendingSwitch(useCallback(() => onToggle(category), [onToggle, category]));
  return (
    <Switch
      checked={category.is_active}
      onChange={(e) => {
        e.stopPropagation();
        toggle();
      }}
      size="small"
      disabled={!canEdit || busy}
      onClick={(e) => e.stopPropagation()}
      inputProps={{ 'aria-label': t('settings.labels.offer', { name: category.name }) }}
    />
  );
}

/** The categories of the classification tab, each with its streams, folding. */
export function CategoriesSection({
  categories,
  canEdit,
  onEditCategory,
  onCreateCategory,
  onDeleteCategory,
  onToggleCategory,
  onEditStream,
  onCreateStream,
  onDeleteStream,
  onToggleStream,
}: {
  categories: PortfolioCategory[];
  canEdit: boolean;
  onEditCategory: (category: PortfolioCategory) => void;
  onCreateCategory: () => void;
  /** Absent: no delete offered. */
  onDeleteCategory?: (id: string) => void;
  onToggleCategory: (category: PortfolioCategory) => void | Promise<unknown>;
  onEditStream: (stream: PortfolioStream) => void;
  onCreateStream: (categoryId: string) => void;
  /** Absent: no delete offered. */
  onDeleteStream?: (id: string) => void;
  onToggleStream: (stream: PortfolioStream) => void | Promise<unknown>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  const toggleCategory = (id: string) => {
    setExpandedCategories((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  return (
    <SettingsSection
      title={t('settings.classification.sections.categoriesAndStreams')}
      defaultExpanded
      actions={canEdit ? (
        <Button variant="action" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={onCreateCategory}>
          {t('settings.actions.addCategory')}
        </Button>
      ) : undefined}
    >
      <Stack spacing={2}>
        {categories.map((category) => {
          const isExpanded = expandedCategories[category.id] ?? true;
          const activeStreams = category.streams.filter((s) => s.is_active).length;

          return (
            <Card key={category.id} sx={{ opacity: category.is_active ? 1 : 0.7 }}>
              <CardContent sx={{ pb: isExpanded ? 2 : '16px !important' }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  spacing={1}
                  sx={{ cursor: 'pointer' }}
                  onClick={() => toggleCategory(category.id)}
                >
                  <Tooltip title={t(isExpanded ? 'common:settingsSection.collapse' : 'common:settingsSection.expand')}>
                    <IconButton
                      size="small"
                      aria-label={`${t(isExpanded ? 'common:settingsSection.collapse' : 'common:settingsSection.expand')} ${category.name}`}
                      aria-expanded={isExpanded}
                      onClick={(e) => { e.stopPropagation(); toggleCategory(category.id); }}
                    >
                      {isExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    </IconButton>
                  </Tooltip>
                  <CategorySwitch category={category} canEdit={canEdit} onToggle={onToggleCategory} />
                  <Typography variant="subtitle1" sx={{ flex: 1 }}>
                    {category.name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem' }}>
                    {t('settings.classification.chips.streamsCount', {
                      active: activeStreams,
                      total: category.streams.length,
                    })}
                  </Typography>
                  {canEdit && (
                    <>
                      <Tooltip title={t('common:buttons.edit')}>
                        <IconButton
                          size="small"
                          aria-label={`${t('common:buttons.edit')} ${category.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditCategory(category);
                          }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {onDeleteCategory && (
                        <Tooltip title={t('common:buttons.delete')}>
                          <IconButton
                            size="small"
                            color="error"
                            aria-label={`${t('common:buttons.delete')} ${category.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteCategory(category.id);
                            }}
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </>
                  )}
                </Stack>

                <Collapse in={isExpanded}>
                  <Box sx={{ mt: 2, pl: 5 }}>
                    <Stack spacing={1}>
                      {category.streams.map((stream) => (
                        <ValueRow
                          key={stream.id}
                          label={stream.name}
                          description={stream.description}
                          active={stream.is_active}
                          canEdit={canEdit}
                          onToggle={() => onToggleStream(stream)}
                          onEdit={() => onEditStream(stream)}
                          onDelete={onDeleteStream ? () => onDeleteStream(stream.id) : undefined}
                        />
                      ))}
                      {category.streams.length === 0 && (
                        <Typography className="kanap-empty-state" sx={emptySx}>
                          {t('settings.classification.empty.streams')}
                        </Typography>
                      )}
                      {canEdit && (
                        <Button
                          variant="action"
                          startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />}
                          onClick={() => onCreateStream(category.id)}
                          sx={{ alignSelf: 'flex-start' }}
                        >
                          {t('settings.actions.addStream')}
                        </Button>
                      )}
                    </Stack>
                  </Box>
                </Collapse>
              </CardContent>
            </Card>
          );
        })}
        {categories.length === 0 && (
          <Typography className="kanap-empty-state" sx={emptySx}>{t('settings.classification.empty.categories')}</Typography>
        )}
      </Stack>
    </SettingsSection>
  );
}
