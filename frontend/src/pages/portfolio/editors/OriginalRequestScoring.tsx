import { useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, CircularProgress, Divider, Stack, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import type { ScoringCriterion } from './previewPriority';

type OriginalScoring = {
  priority_score: number | null;
  priority_override: boolean;
  override_justification: string | null;
  criteria_values: Record<string, string> | null;
};

type Props = {
  sourceRequestId: string;
  sourceRequestName?: string | null;
  criteria: ScoringCriterion[];
  values: Record<string, string>;
};

export default function OriginalRequestScoring({ sourceRequestId, sourceRequestName, criteria, values }: Props) {
  const { t } = useTranslation(['portfolio', 'errors']);
  const [originalExpanded, setOriginalExpanded] = useState(false);
  const request = useQuery({
    queryKey: ['portfolio-request', sourceRequestId],
    queryFn: async () => (await api.get<OriginalScoring>(`/portfolio/requests/${sourceRequestId}`)).data,
    enabled: originalExpanded && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceRequestId),
    retry: false,
  });
  const originalRequest = request.data;
  const valueLabel = (criterion: ScoringCriterion, answers: Record<string, string> | null) =>
    criterion.values.find((value) => value.id === answers?.[criterion.id])?.label || t('editors.scoring.values.none');

  return (
    <>
      {request.error && <Alert severity="error">{getApiErrorMessage(request.error, t, t('editors.scoring.messages.loadOriginalFailed'))}</Alert>}
      <Divider />
      <Accordion
        expanded={originalExpanded}
        onChange={(_, expanded) => setOriginalExpanded(expanded)}
        disableGutters
        elevation={0}
        square
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          '&:before': { display: 'none' },
        }}
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Stack spacing={0.25}>
            <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
              {t('editors.scoring.sections.originalRequestScoring')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t('editors.scoring.values.frozenScoringFrom', {
                name: sourceRequestName || t('editors.scoring.values.sourceRequest'),
              })}
            </Typography>
          </Stack>
        </AccordionSummary>
        <AccordionDetails sx={{ bgcolor: 'action.hover' }}>
          {request.isLoading ? (
            <Stack direction="row" alignItems="center" spacing={1}>
              <CircularProgress size={16} />
              <Typography variant="body2">{t('editors.scoring.states.loadingOriginal')}</Typography>
            </Stack>
          ) : originalRequest ? (
            <Stack spacing={2}>
              {/* Original Score Display */}
              <Box sx={{ textAlign: 'center', p: 1.5, bgcolor: 'background.paper', borderRadius: 1 }}>
                <Typography variant="h4" fontWeight={500} color="text.secondary">
                  {originalRequest.priority_score != null
                    ? Math.round(originalRequest.priority_score)
                    : '-'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('editors.scoring.labels.originalScore')}
                  {originalRequest.priority_override && ` ${t('editors.scoring.labels.overrideSuffix')}`}
                </Typography>
              </Box>

              {/* Comparison Table */}
              <Box sx={{ overflowX: 'auto' }}>
                <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                  <Box component="thead">
                    <Box component="tr" sx={{ bgcolor: 'background.paper' }}>
                      <Box component="th" sx={{ p: 1, textAlign: 'left', borderBottom: 1, borderColor: 'divider' }}>
                        <Typography variant="caption" fontWeight={500}>
                          {t('editors.scoring.columns.criterion')}
                        </Typography>
                      </Box>
                      <Box component="th" sx={{ p: 1, textAlign: 'left', borderBottom: 1, borderColor: 'divider' }}>
                        <Typography variant="caption" fontWeight={500}>
                          {t('editors.scoring.columns.original')}
                        </Typography>
                      </Box>
                      <Box component="th" sx={{ p: 1, textAlign: 'left', borderBottom: 1, borderColor: 'divider' }}>
                        <Typography variant="caption" fontWeight={500}>
                          {t('editors.scoring.columns.current')}
                        </Typography>
                      </Box>
                    </Box>
                  </Box>
                  <Box component="tbody">
                    {criteria.map((criterion) => {
                      const originalVal = valueLabel(criterion, originalRequest.criteria_values);
                      const currentVal = valueLabel(criterion, values);
                      const changed = originalVal !== currentVal;
                      return (
                        <Box
                          component="tr"
                          key={criterion.id}
                          sx={{ bgcolor: changed ? 'warning.50' : 'transparent' }}
                        >
                          <Box component="td" sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
                            <Typography variant="body2">{criterion.name}</Typography>
                          </Box>
                          <Box component="td" sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
                            <Typography variant="body2" color="text.secondary">{originalVal}</Typography>
                          </Box>
                          <Box component="td" sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
                            <Typography
                              variant="body2"
                              sx={{ fontWeight: changed ? 500 : 400, color: changed ? 'warning.dark' : 'inherit' }}
                            >
                              {currentVal}
                            </Typography>
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              </Box>

              {originalRequest.priority_override && originalRequest.override_justification && (
                <Box sx={{ p: 1, bgcolor: 'background.paper', borderRadius: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    {t('editors.scoring.labels.overrideJustification')}
                  </Typography>
                  <Typography variant="body2">{originalRequest.override_justification}</Typography>
                </Box>
              )}
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">
              {t('editors.scoring.states.unableToLoadOriginal')}
            </Typography>
          )}
        </AccordionDetails>
      </Accordion>
    </>
  );
}
