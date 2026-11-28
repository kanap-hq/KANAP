import React from 'react';
import { Grid, Card, CardContent, CardActionArea, Typography, Box } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessLimited } from '../../auth/dataAccess';
import { canUseOperation } from './operationAccess';

type OperationCard = {
  title: string;
  description: string;
  to: string;
};

type OperationSection = {
  key: string;
  title: string;
  cards: OperationCard[];
};

export default function BudgetOperationsLandingPage() {
  const { t } = useTranslation(['ops']);
  const { hasLevel } = useAuth();
  const dataAccessLimited = useDataAccessLimited();

  const sections: OperationSection[] = [
    {
      key: 'settings',
      title: t('operations.sections.settings'),
      cards: [
        { title: t('operations.cards.currencyTitle'), description: t('operations.cards.currencyDesc'), to: '/ops/operations/currency' },
        { title: t('operations.cards.budgetColumnsTitle'), description: t('operations.cards.budgetColumnsDesc'), to: '/ops/operations/columns' },
        { title: t('operations.cards.allocationDefaultTitle'), description: t('operations.cards.allocationDefaultDesc'), to: '/ops/operations/allocation-default' },
        { title: t('operations.cards.freezeTitle'), description: t('operations.cards.freezeDesc'), to: '/ops/operations/freeze' },
      ],
    },
    {
      key: 'operations',
      title: t('operations.sections.operations'),
      cards: [
        { title: t('operations.cards.copyBudgetTitle'), description: t('operations.cards.copyBudgetDesc'), to: '/ops/operations/copy-budget' },
        { title: t('operations.cards.resetColumnTitle'), description: t('operations.cards.resetColumnDesc'), to: '/ops/operations/column-reset' },
        { title: t('operations.cards.masterDataFreezeTitle'), description: t('operations.cards.masterDataFreezeDesc'), to: '/ops/operations/master-data-freeze' },
        { title: t('operations.cards.metricsCopyTitle'), description: t('operations.cards.metricsCopyDesc'), to: '/ops/operations/metrics-copy' },
      ],
    },
  ];

  // A tile shows only when the user can use its page; a section left without a tile is not shown.
  const visibleSections = sections
    .map((section) => ({
      ...section,
      cards: section.cards.filter((card) => canUseOperation(card.to.split('/').pop() ?? '', hasLevel, dataAccessLimited)),
    }))
    .filter((section) => section.cards.length > 0);

  const tiles = (cards: OperationCard[]) => (
    <Grid container spacing={2}>
      {cards.map((c) => (
        <Grid key={c.to} item xs={12} sm={6} md={4}>
          <Card variant="outlined" sx={{ height: '100%' }}>
            <CardActionArea component={RouterLink} to={c.to} sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>{c.title}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {c.description}
                </Typography>
              </CardContent>
            </CardActionArea>
          </Card>
        </Grid>
      ))}
    </Grid>
  );

  return (
    <SettingsPage title={t('operations.title')}>
      {visibleSections.map((section) => (section.key === 'settings'
        // The settings come first, under the page title alone: their section names itself to screen readers only.
        ? <Box key={section.key} component="section" aria-label={section.title} sx={{ mt: 1 }}>{tiles(section.cards)}</Box>
        : <SettingsSection key={section.key} variant="flat" title={section.title}>{tiles(section.cards)}</SettingsSection>
      ))}
    </SettingsPage>
  );
}
