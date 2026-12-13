import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Alert, Box, Checkbox,
  FormControlLabel, Slider, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography, Divider,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { longFormSurfaceFieldSx } from '../../../theme/formSx';
import api from '../../../api';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { getScoreColor } from '../../tasks/theme/taskDetailTokens';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { criteriaFromApi } from '../settings/types';
import { formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import OriginalRequestScoring from './OriginalRequestScoring';
import { previewPriority, type ScoringCriterion } from './previewPriority';

interface Props {
  family: 'projects' | 'requests';
  recordId: string;
  criteriaValues: Record<string, string>;
  priorityOverride: boolean;
  overrideValue: number | null;
  overrideJustification: string | null;
  sourceRequestId?: string | null;
  sourceRequestName?: string | null;
  mandatoryBypassEnabled?: boolean;
  readOnly?: boolean;
  onScoreChange?: (newScore: number | null) => void;
  onDirtyChange?: (isDirty: boolean) => void;
}

export type ScoringEditorHandle = {
  isDirty: () => boolean;
  getSnapshot: () => ScoringSnapshot;
  save: (current?: () => boolean) => Promise<number | null>;
  reset: () => void;
};

type ScoringSnapshot = {
  criteria_values: Record<string, string>;
  priority_score: number | null;
  priority_override: boolean;
  override_value: number | null;
  override_justification: string | null;
};

const ScoringEditor = forwardRef<ScoringEditorHandle, Props>(
  function ScoringEditor(
    {
      family,
      recordId,
      criteriaValues: initialValues,
      priorityOverride: initialOverride,
      overrideValue: initialOverrideValue,
      overrideJustification: initialJustification,
      sourceRequestId,
      sourceRequestName,
      mandatoryBypassEnabled = false,
      readOnly,
      onScoreChange,
      onDirtyChange,
    },
    ref,
  ) {
    const { t } = useTranslation(['portfolio', 'errors']);
    const locale = useLocale();
    const theme = useTheme();
    const [criteria, setCriteria] = useState<ScoringCriterion[]>([]);
    const [values, setValues] = useState<Record<string, string>>(initialValues || {});
    const [override, setOverride] = useState(initialOverride);
    const [overrideVal, setOverrideVal] = useState(initialOverrideValue ?? 50);
    const [justification, setJustification] = useState(initialJustification || '');
    const [dirty, setDirty] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const skipNextPropSync = useRef(false);
    const overrideToggled = useRef(false);

    // Load criteria once on mount
    useEffect(() => {
      const load = async () => {
        try {
          const res = await api.get('/portfolio/criteria');
          const enabledCriteria = criteriaFromApi<ScoringCriterion>(res.data).filter((c) => c.enabled);
          setCriteria(enabledCriteria);
        } catch (e: any) {
          setError(getApiErrorMessage(e, t, t('editors.scoring.messages.loadCriteriaFailed')));
        }
      };
      load();
    }, [t]);

    // Only sync from props on INITIAL load (not when dirty)
    useEffect(() => {
      if (skipNextPropSync.current) {
        skipNextPropSync.current = false;
        return;
      }
      if (!dirty) {
        setValues(initialValues || {});
        setOverride(initialOverride);
        setOverrideVal(initialOverrideValue ?? 50);
        setJustification(initialJustification || '');
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialValues, initialOverride, initialOverrideValue, initialJustification]);

    const handleValueChange = (criterionId: string, valueId: string | null) => {
      const next = { ...values };
      if (valueId) {
        next[criterionId] = valueId;
      } else {
        delete next[criterionId];
      }

      setValues(next);
      setDirty(true);
      onDirtyChange?.(true);
    };

    const handleOverrideChange = (enabled: boolean) => {
      overrideToggled.current = true;
      setOverride(enabled);
      setDirty(true);
      onDirtyChange?.(true);
    };

    const handleOverrideValChange = (val: number) => {
      setOverrideVal(val);
      setDirty(true);
      onDirtyChange?.(true);
    };

    const handleJustificationChange = (val: string) => {
      setJustification(val);
      setDirty(true);
      onDirtyChange?.(true);
    };

    const { score: liveScore, mandatory: bypassActive } = previewPriority(criteria, values, mandatoryBypassEnabled);
    const displayScore = override && !bypassActive ? overrideVal : liveScore;
    const roundedDisplayScore = displayScore != null && !isNaN(displayScore) ? Math.round(displayScore) : null;
    const scoreDotColor = roundedDisplayScore == null
      ? theme.palette.kanap.text.tertiary
      : getScoreColor(roundedDisplayScore, theme.palette.mode);
    const buildSnapshot = useCallback((): ScoringSnapshot => {
      const effectiveOverride = override && !bypassActive;
      return {
        criteria_values: { ...values },
        priority_score: displayScore,
        priority_override: effectiveOverride,
        override_value: effectiveOverride ? overrideVal : null,
        override_justification: effectiveOverride ? justification : null,
      };
    }, [bypassActive, displayScore, justification, override, overrideVal, values]);

    useImperativeHandle(ref, () => ({
      isDirty: () => dirty,
      getSnapshot: buildSnapshot,
      save: async (current = () => true): Promise<number | null> => {
        if (readOnly || !current()) return null;
        setError(null);
        try {
          const path = `/portfolio/criteria/${family}/${recordId}`;
          let result = await api.post(`${path}/score`, { criteria_values: values });
          if (!current()) return null;
          // A mandatory answer already clears the override when the API saves the criteria.
          if (override && !bypassActive) {
            result = await api.post(`${path}/override`, {
              enabled: true,
              value: overrideVal,
              justification,
            });
          } else if (!bypassActive && overrideToggled.current && (result.data.priority_override ?? initialOverride)) {
            // An earlier click may have enabled the override before its reply reached the form.
            result = await api.post(`${path}/override`, { enabled: false });
          }
          if (!current()) return null;
          const rawScore = result.data.priority_score;
          const finalScore = rawScore == null ? null : Number(rawScore);
          if (bypassActive) {
            setOverride(false);
            setOverrideVal(50);
            setJustification('');
          }
          onScoreChange?.(finalScore);
          overrideToggled.current = false;
          skipNextPropSync.current = true;
          setDirty(false);
          onDirtyChange?.(false);

          return finalScore;
        } catch (e: any) {
          if (!current()) return null;
          setError(getApiErrorMessage(e, t, t('editors.scoring.messages.saveFailed')));
          throw e;
        }
      },
      reset: () => {
        overrideToggled.current = false;
        setError(null);
        setValues(initialValues || {});
        setOverride(initialOverride);
        setOverrideVal(initialOverrideValue ?? 50);
        setJustification(initialJustification || '');
        setDirty(false);
        onDirtyChange?.(false);
      },
    }), [buildSnapshot, readOnly, dirty, values, override, overrideVal, justification, family, recordId, bypassActive, initialOverride, initialValues, initialOverrideValue, initialJustification, onScoreChange, onDirtyChange, t]);

    return (
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}

        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            pb: '20px',
            borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
          }}
        >
          <Box
            component="span"
            sx={{ fontSize: 12, fontWeight: 500, lineHeight: 1, color: theme.palette.kanap.text.tertiary }}
          >
            {t('editors.scoring.labels.priorityScore')}
          </Box>
          <Box
            component="span"
            sx={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              flexShrink: 0,
              alignSelf: 'center',
              bgcolor: scoreDotColor,
            }}
          />
          <Box
            component="span"
            sx={{
              fontFamily: MONO_FONT_FAMILY,
              fontSize: 36,
              fontWeight: 500,
              color: theme.palette.kanap.text.primary,
              lineHeight: 1,
            }}
          >
            {roundedDisplayScore ?? '-'}
          </Box>
        </Box>

        {/* Criteria Evaluation */}
        <Typography variant="h6">{t('editors.scoring.sections.evaluationCriteria')}</Typography>

        {criteria.length === 0 && (
          <Alert severity="info">{t('editors.scoring.states.noCriteria')}</Alert>
        )}

        {criteria.map((criterion) => (
          <Box key={criterion.id}>
            <Typography variant="subtitle2" gutterBottom>
              {criterion.name}
              {criterion.weight !== 1 && (
                <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                  {t('editors.scoring.values.weight', { weight: formatDecimal(criterion.weight, locale, 2) })}
                </Typography>
              )}
              {criterion.inverted && (
                <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                  {t('editors.scoring.values.inverted')}
                </Typography>
              )}
            </Typography>
            <ToggleButtonGroup
              value={values[criterion.id] || null}
              exclusive
              onChange={(_, val) => handleValueChange(criterion.id, val)}
              disabled={readOnly}
              size="small"
              sx={{
                flexWrap: 'wrap',
                rowGap: '8px',
                '& .MuiToggleButtonGroup-grouped': {
                  m: 0,
                  mr: '-1px',
                  px: '14px',
                  py: '6px',
                  minWidth: 0,
                  border: `1px solid ${theme.palette.kanap.border.default}`,
                  borderRadius: '0 !important',
                  bgcolor: 'transparent',
                  color: theme.palette.kanap.text.secondary,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 12,
                  fontWeight: 400,
                  lineHeight: 1.4,
                  textTransform: 'none',
                  '&:first-of-type': {
                    borderRadius: '5px 0 0 5px !important',
                  },
                  '&:not(:first-of-type)': {
                    ml: 0,
                    borderLeft: `1px solid ${theme.palette.kanap.border.default}`,
                  },
                  '&:last-of-type': {
                    mr: 0,
                    borderRadius: '0 5px 5px 0 !important',
                  },
                  '&:hover': {
                    bgcolor: theme.palette.kanap.pill.hoverBg,
                  },
                  '&.Mui-selected': {
                    position: 'relative',
                    zIndex: 1,
                    bgcolor: theme.palette.kanap.text.primary,
                    borderColor: theme.palette.kanap.text.primary,
                    color: theme.palette.kanap.bg.primary,
                    fontWeight: 500,
                    '&:hover': {
                      bgcolor: theme.palette.kanap.text.primary,
                    },
                  },
                  '&.Mui-disabled': {
                    cursor: 'default',
                    color: theme.palette.kanap.text.tertiary,
                  },
                },
              }}
            >
              {criterion.values.map((v) => {
                const marksBypass = mandatoryBypassEnabled && v.triggers_mandatory_bypass;
                return (
                <ToggleButton
                  key={v.id}
                  value={v.id}
                  sx={marksBypass ? {
                    '&&': {
                      borderColor: theme.palette.kanap.pillDanger.border,
                      color: theme.palette.kanap.danger,
                    },
                    '&&:not(:first-of-type)': {
                      borderLeft: `1px solid ${theme.palette.kanap.pillDanger.border}`,
                    },
                    '&&:hover': {
                      bgcolor: theme.palette.kanap.pillDanger.hoverBg,
                    },
                    '&&.Mui-selected': {
                      position: 'relative',
                      zIndex: 1,
                      bgcolor: theme.palette.kanap.pillDanger.bg,
                      borderColor: theme.palette.kanap.danger,
                      color: theme.palette.kanap.danger,
                      fontWeight: 500,
                    },
                    '&&.Mui-selected:not(:first-of-type)': {
                      borderLeft: `1px solid ${theme.palette.kanap.danger}`,
                    },
                  } : undefined}
                >
                  {v.label}
                  {marksBypass && ' *'}
                </ToggleButton>
                );
              })}
            </ToggleButtonGroup>
          </Box>
        ))}

        <Divider />

        {/* Manual Override */}
        <Box>
          <FormControlLabel
            control={
              <Checkbox
                checked={override && !bypassActive}
                onChange={(e) => handleOverrideChange(e.target.checked)}
                disabled={readOnly || bypassActive}
              />
            }
            label={t('editors.scoring.fields.enablePriorityOverride')}
          />
          {bypassActive && (
            <Typography variant="caption" color="text.secondary" display="block">
              {t('editors.scoring.messages.overrideDisabled')}
            </Typography>
          )}
        </Box>

        {override && !bypassActive && (
          <Stack spacing={2}>
            <Box>
              <Typography gutterBottom>
                {t('editors.scoring.fields.overrideValue', { value: overrideVal })}
              </Typography>
              <Slider
                value={overrideVal}
                onChange={(_, val) => handleOverrideValChange(val as number)}
                min={0}
                max={100}
                disabled={readOnly}
              />
            </Box>
            <TextField
              label={t('editors.scoring.fields.justification')}
              value={justification}
              onChange={(e) => handleJustificationChange(e.target.value)}
              multiline
              rows={2}
              required
              disabled={readOnly}
              fullWidth
              helperText={t('editors.scoring.helper.justification')}
              sx={[longFormSurfaceFieldSx, { '& .MuiInputBase-root': { minHeight: 0 } }]}
            />
          </Stack>
        )}

        {sourceRequestId && (
          <OriginalRequestScoring
            key={sourceRequestId}
            sourceRequestId={sourceRequestId}
            sourceRequestName={sourceRequestName}
            criteria={criteria}
            values={values}
          />
        )}
      </Stack>
    );
  },
);

export default ScoringEditor;
