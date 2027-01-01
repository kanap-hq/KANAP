import React from 'react';
import { Box, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyGroup, PropertyRow } from '../../components/design';
import StatusLifecycleField from '../../components/fields/StatusLifecycleField';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { drawerFieldValueSx } from '../../theme/formSx';
import type { WorkingDayProfileDetail } from '../../services/workingDayProfiles';
import { calendarSourceLabel, type WorkingDayCalendarField } from './workingDayCalendarFields';

type Props = {
  calendar: WorkingDayProfileDetail;
  disabled: boolean;
  errors: Partial<Record<WorkingDayCalendarField, string>>;
  /** The required fields Create found missing: their label turns red. */
  missing?: ReadonlySet<string>;
  onCodeCommit: (code: string) => void;
  onDisabledAtChange: (disabledAt: string | null) => void;
  /** Switched off: disable now, on the server's clock (the status alone). */
  onDisableNow: () => void;
  /** A new calendar: its country and region, chosen here once (`CalendarSourceFields`). */
  sourceFields?: React.ReactNode;
};

export default function WorkingDayCalendarPropertiesDrawer({
  calendar,
  disabled,
  errors,
  missing,
  onCodeCommit,
  onDisabledAtChange,
  onDisableNow,
  sourceFields,
}: Props) {
  const { t } = useTranslation(['master-data', 'common']);
  const source = calendarSourceLabel(calendar);

  // A refused code stays in the field so it can be corrected; a stored change replaces it,
  // except while the user is typing in the field.
  const { draft: code, setDraft: setCode, onFocus: onCodeFocus, onBlur: onCodeBlur } = useFieldDraft(calendar.code, undefined, !!errors.code);

  const commitCode = () => {
    onCodeBlur();
    const trimmed = code.trim();
    if (!trimmed) {
      setCode(calendar.code);
      return;
    }
    if (trimmed !== calendar.code) onCodeCommit(trimmed);
  };

  return (
    <>
      <PropertyGroup>
        <PropertyRow label={t('workingDayCalendars.fields.code')} required missing={!!missing?.has('code')} hint={t('workingDayCalendars.hints.code')}>
          <TextField
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onFocus={onCodeFocus}
            onBlur={commitCode}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            }}
            variant="standard"
            sx={drawerFieldValueSx}
            placeholder={t('workingDayCalendars.placeholders.code')}
            disabled={disabled}
            error={!!errors.code}
            helperText={errors.code}
            inputProps={{ 'aria-label': t('workingDayCalendars.fields.code'), autoComplete: 'off', spellCheck: false }}
          />
        </PropertyRow>
        {sourceFields}
        {!sourceFields && source && (
          // Set at creation and never changed: plain text, not a field.
          <PropertyRow label={t('workingDayCalendars.fields.source')} hint={t('workingDayCalendars.hints.source')}>
            <Typography data-testid="working-day-calendar-source" sx={{ fontSize: 13, lineHeight: 1.4, color: 'kanap.text.primary' }}>
              {source}
            </Typography>
          </PropertyRow>
        )}
      </PropertyGroup>

      <PropertyGroup>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, py: '5px' }}>
          <Typography sx={{ fontSize: 12, lineHeight: 1.3, color: 'kanap.text.tertiary' }}>
            {t('workingDayCalendars.fields.lifecycle')}
          </Typography>
          <StatusLifecycleField
            status={calendar.status}
            // The date carries the change (the switch sets it too); the server derives the status from it.
            onStatusChange={() => undefined}
            disabledAt={calendar.disabled_at}
            onDisabledAtChange={onDisabledAtChange}
            onDisableNow={onDisableNow}
            disabled={disabled}
            disabledAtError={!!errors.disabled_at}
            disabledAtHelperText={errors.disabled_at}
          />
        </Box>
      </PropertyGroup>
    </>
  );
}
