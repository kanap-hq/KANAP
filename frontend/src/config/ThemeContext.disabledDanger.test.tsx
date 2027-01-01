import { render, screen } from '@testing-library/react';
import { Button } from '@mui/material';
import { ThemeProvider, decomposeColor, getContrastRatio } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from './ThemeContext';

/** `color` seen at this opacity over `surface`. */
function over(color: string, surface: string, opacity: number): string {
  const [front, back] = [color, surface].map((value) => decomposeColor(value).values as unknown as number[]);
  return `rgb(${[0, 1, 2].map((i) => Math.round(front[i] * opacity + back[i] * (1 - opacity))).join(', ')})`;
}

describe('disabled action-danger button', () => {
  it.each(['light', 'dark'] as const)('stays red, paler than the active one and at least 3:1 on every surface (%s)', (mode) => {
    const theme = createAppTheme(mode);
    render(
      <ThemeProvider theme={theme}>
        <Button variant="action-danger" disabled>Delete</Button>
        <Button variant="action-danger">Remove</Button>
      </ThemeProvider>,
    );
    const disabled = getComputedStyle(screen.getByRole('button', { name: 'Delete' }));
    const active = getComputedStyle(screen.getByRole('button', { name: 'Remove' }));
    // No fill: the text is read on the surface itself.
    expect(decomposeColor(disabled.backgroundColor).values[3]).toBe(0);
    expect(decomposeColor(active.backgroundColor).values[3]).toBeGreaterThan(0);
    expect(disabled.color).toBe(active.color);
    const opacity = Number(disabled.opacity);
    expect(opacity).toBeLessThan(0.8);
    for (const surface of ['page', 'primary', 'drawer', 'composer'] as const) {
      const ground = theme.palette.kanap.bg[surface];
      expect(getContrastRatio(over(disabled.color, ground, opacity), ground), `on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });
});
