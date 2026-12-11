import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Button } from '@mui/material';
import { WorkingLabel } from './WorkingLabel';

const renderButton = (working: boolean) => render(
  <Button aria-busy={working || undefined} disabled={working}>
    <WorkingLabel working={working}>Export</WorkingLabel>
  </Button>,
);

describe('WorkingLabel', () => {
  it('shows the label alone at rest', () => {
    renderButton(false);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Export')).not.toHaveStyle({ color: 'rgba(0, 0, 0, 0)' });
  });

  it('puts a spinner over the label while it works, the label keeping its place and the button its name', () => {
    renderButton(true);
    expect(screen.getByRole('progressbar')).toHaveStyle({ position: 'absolute' });
    expect(screen.getByText('Export')).toHaveStyle({ color: 'rgba(0, 0, 0, 0)' });
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAttribute('aria-busy', 'true');
  });
});
