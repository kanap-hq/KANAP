import React from 'react';
import { List, ListItemButton } from '@mui/material';
import { KanapDialog } from '../../../../components/design';

/** One choice in a short list: a click picks and closes. */
export default function PickDialog({ title, subtitle, items, onPick, onClose }: {
  title: string; subtitle?: string; items: { key: string; label: React.ReactNode }[];
  onPick: (key: string) => void; onClose: () => void;
}) {
  return (
    <KanapDialog open title={title} subtitle={subtitle} onClose={onClose} showSave={false} onSave={() => undefined}>
      <List dense disablePadding>
        {items.map((item) => (
          <ListItemButton key={item.key} onClick={() => onPick(item.key)} sx={{ fontSize: 13, borderRadius: '5px', px: 1 }}>
            {item.label}
          </ListItemButton>
        ))}
      </List>
    </KanapDialog>
  );
}
