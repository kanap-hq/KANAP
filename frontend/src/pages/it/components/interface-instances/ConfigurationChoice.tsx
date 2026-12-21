import React from 'react';
import { Box, FormControlLabel, Radio, RadioGroup, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../../components/design';
import { form, ownerKey } from './model';
import { TreatmentDetails } from './TreatmentFields';
import type { DiagramData, Treatment } from './types';

export type Suggestion = { key: number; title: string; options: Treatment[] };

/** A single decision for each reusable result, together in one dialog. No owner is preselected. */
export default function ConfigurationChoice({
  suggestions,
  data,
  onBack,
  onChoose,
  saving,
  replace,
}: {
  suggestions: Suggestion[];
  data: DiagramData;
  onBack: () => void;
  onChoose: (answers: Map<number, Treatment>) => void;
  saving: boolean;
  replace?: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [picked, set] = React.useState<Record<number, string>>({});
  const ready = suggestions.every((s) => picked[s.key]);
  const choose = () => {
    const answers = new Map<number, Treatment>();
    for (const s of suggestions) {
      const o = s.options.find((item) => ownerKey(item) === picked[s.key]);
      if (o) answers.set(s.key, o);
    }
    if (replace && !answers.size) onBack();
    else onChoose(answers);
  };
  return (
    <KanapDialog
      open
      title={t(form + 'reuse')}
      onClose={() => !saving && onBack()}
      cancelLabel={t('common:buttons.back')}
      saveLabel={t(replace ? 'common:buttons.continue' : 'common:buttons.add')}
      saveDisabled={!ready}
      saveLoading={saving}
      onSave={choose}
    >
      <Stack spacing={2}>
        {suggestions.map((s) => (
          <Box key={s.key}>
            <Box sx={{ fontSize: 13, mb: 1 }}>{s.title}</Box>
            <RadioGroup aria-label={s.title} value={picked[s.key] ?? ''} onChange={(_, v) => set({ ...picked, [s.key]: v })}>
              {s.options.map((o) => (
                <FormControlLabel
                  key={ownerKey(o)}
                  value={ownerKey(o)}
                  control={<Radio size="small" />}
                  sx={{ mx: 0, py: 0.75, bgcolor: 'kanap.bg.drawer', borderRadius: 1, mb: 0.5 }}
                  disableTypography
                  label={<TreatmentDetails owner={o} data={data} />}
                />
              ))}
              <FormControlLabel value="private" control={<Radio size="small" />} label={t(form + 'independent')} sx={{ mx: 0 }} />
            </RadioGroup>
          </Box>
        ))}
      </Stack>
    </KanapDialog>
  );
}
