import React from 'react';
import { Box, Button, MenuItem, Select, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../../components/design';
import { drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { legTypeLabel } from '../../../../utils/interfaceLegType';

/** The choice that removes a rule rather than moving it to a leg of the new route. */
export const REMOVE_RULE = 'remove';
/** Above this many rules, one choice may be given to every rule still without one. */
const ONE_CHOICE_FOR_ALL_ABOVE = 3;
const base = 'workspace.interface.routeChange';
const textSx = { fontSize: 13 } as const;

export type RouteRuleChoicesProps = {
  /** The rules to place, in the order of the first preview. */
  rules: ReadonlyArray<{ id: string; name: string }>;
  /** The legs of the new route a rule may move to. */
  legTypes: readonly string[];
  choices: Readonly<Record<string, string>>;
  onChange: (next: Record<string, string>) => void;
  disabled: boolean;
  /** A note under the title: a read in progress, or rules whose title cannot be read. */
  note?: React.ReactNode;
};

/**
 * The mapping rules limited to a removed leg, each with its choice: a leg of the new route, or its
 * removal. Nothing is chosen for the person; with many rules, one choice applies to every rule still
 * without one, on its button only.
 */
export default function RouteRuleChoices({ rules, legTypes, choices, onChange, disabled, note }: RouteRuleChoicesProps) {
  const { t } = useTranslation(['it', 'common']);
  const [forAll, setForAll] = React.useState('');
  const options = [
    ...legTypes.map((type) => <MenuItem key={type} value={type} sx={drawerMenuItemSx}>{legTypeLabel(t, type)}</MenuItem>),
    <MenuItem key={REMOVE_RULE} value={REMOVE_RULE} sx={drawerMenuItemSx}>{t(`${base}.ruleRemove`)}</MenuItem>,
  ];
  const open = rules.filter((rule) => !choices[rule.id]);
  const applyToAll = () => onChange({ ...choices, ...Object.fromEntries(open.map((rule) => [rule.id, forAll])) });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography sx={{ ...textSx, fontWeight: 500 }}>{t(`${base}.rulesHeading`)}</Typography>
      {note}
      {rules.length > ONE_CHOICE_FOR_ALL_ABOVE && (
        <PropertyRow label={t(`${base}.forAllRules`)}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Select value={forAll} variant="standard" sx={drawerSelectSx} disabled={disabled}
              inputProps={{ 'aria-label': t(`${base}.forAllRules`) }} onChange={(event) => setForAll(String(event.target.value))}>
              {options}
            </Select>
            <Button variant="action" size="small" disabled={disabled || !forAll || open.length === 0} onClick={applyToAll}>
              {t(`${base}.forAllApply`)}
            </Button>
          </Stack>
        </PropertyRow>
      )}
      {rules.map((rule) => (
        <PropertyRow key={rule.id} label={rule.name} required>
          <Select value={choices[rule.id] ?? ''} variant="standard" sx={drawerSelectSx} disabled={disabled}
            inputProps={{ 'aria-label': rule.name }} onChange={(event) => onChange({ ...choices, [rule.id]: String(event.target.value) })}>
            {options}
          </Select>
        </PropertyRow>
      ))}
    </Box>
  );
}
