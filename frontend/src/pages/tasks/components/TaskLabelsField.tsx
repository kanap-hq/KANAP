import React from 'react';
import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../components/design';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';

const NO_SUGGESTIONS: string[] = [];

/** Trim, drop blanks, and keep the first of each exact label. */
export function normalizeTaskLabels(values: readonly unknown[]): string[] {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const label = String(raw ?? '').trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    next.push(label);
  }
  return next;
}

function sameLabels(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((label, index) => label === right[index]);
}

/**
 * Labels row: the labels as text, and a list to untick them or add one by typing. There is no
 * suggestion list: the list holds the task's own labels. A reader sees the text only.
 */
export default function TaskLabelsField({
  labels,
  readOnly = false,
  onChange,
}: {
  labels: string[] | null | undefined;
  readOnly?: boolean;
  onChange: (labels: string[]) => void;
}) {
  const { t } = useTranslation('portfolio');
  const value = labels ?? [];
  const label = t('workspace.task.sidebar.fields.labels');
  const placeholder = t('workspace.task.sidebar.fields.labelsPlaceholder');

  return (
    <PropertyRow label={label}>
      {readOnly ? (
        <Typography sx={{ fontSize: 13 }}>{value.length === 0 ? '-' : value.join(', ')}</Typography>
      ) : (
        <MultiChoiceField<string>
          size="small"
          options={NO_SUGGESTIONS}
          value={value}
          onChange={(next) => {
            const normalized = normalizeTaskLabels(next);
            if (sameLabels(normalized, value)) return;
            onChange(normalized);
          }}
          getOptionLabel={(item) => item}
          createOption={(text) => text.trim() || null}
          placeholder={placeholder}
          searchPlaceholder={placeholder}
          ariaLabel={label}
        />
      )}
    </PropertyRow>
  );
}
