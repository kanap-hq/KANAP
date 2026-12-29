import React from 'react';
import { MenuItem, Select } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryDeploymentChoice, InventoryDeploymentOffer } from '../../../api/endpoints/inventory';
import { drawerMenuItemSx, inlineControlSx, rowFieldSx } from '../../../theme/formSx';
import { choiceValue, deploymentOptions, deploymentText } from './differenceText';
import { K } from './inventoryText';

const OTHER = 'other';

/** The deployment a server goes to, in a question or, `inline`, on the line of what will change. The last choice opens the window of a new one. */
export default function DeploymentSelect({ name, offer, chosen, inline = false, disabled = false, onChoose, onOther }: {
  /** The application. */
  name: string;
  offer: InventoryDeploymentOffer;
  chosen: InventoryDeploymentChoice | null;
  inline?: boolean;
  disabled?: boolean;
  onChoose: (choice: InventoryDeploymentChoice) => void;
  onOther: () => void;
}) {
  const { t } = useTranslation('it');
  const options = deploymentOptions(t, offer, chosen);
  const picked = options.find(({ value }) => value === choiceValue(chosen));
  return (
    <Select
      variant="standard"
      displayEmpty
      value={picked?.value ?? ''}
      disabled={disabled}
      onChange={(event) => {
        if (event.target.value === OTHER) onOther();
        else onChoose(options.find(({ value }) => value === event.target.value)!.choice);
      }}
      renderValue={() => (inline ? deploymentText(t, offer, chosen) : picked?.label) ?? t(`${K}differences.chooseDeployment`)}
      SelectDisplayProps={{ 'aria-label': `${t(`${K}differences.deployment`)}: ${name}` } as React.HTMLAttributes<HTMLDivElement>}
      sx={inline
        ? { ...inlineControlSx, maxWidth: '100%', '& .MuiSelect-select': { fontSize: '12px !important', color: 'kanap.text.secondary' } }
        : { ...rowFieldSx, mr: 0.75, maxWidth: 300 }}
    >
      {options.map(({ value, label }) => <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{label}</MenuItem>)}
      <MenuItem value={OTHER} sx={drawerMenuItemSx}>{t(`${K}differences.otherDeployment`)}</MenuItem>
    </Select>
  );
}
