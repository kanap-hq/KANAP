import { FormControlLabel, Switch } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from './ThemeContext';

/** The charter's switch: one compact drawing, whatever the MUI size a page asks for. */
describe('switch', () => {
  const part = (input: HTMLElement, name: string) => getComputedStyle(input.closest('.MuiSwitch-root')!.querySelector(`.MuiSwitch-${name}`)!);

  it.each(['light', 'dark'] as const)('is an outlined track when off and a teal one when on, in %s', (mode) => {
    const theme = createAppTheme(mode);
    const { teal, tealForeground, text } = theme.palette.kanap;
    render(
      <ThemeProvider theme={theme}>
        {(['small', 'medium'] as const).map((size) => (
          <div key={size}>
            <Switch size={size} inputProps={{ 'aria-label': `${size} off` }} />
            <Switch size={size} checked onChange={() => {}} inputProps={{ 'aria-label': `${size} on` }} />
          </div>
        ))}
      </ThemeProvider>,
    );
    const probe = document.createElement('span');
    const css = (color: string) => { probe.style.color = color; return probe.style.color; };
    for (const size of ['small', 'medium']) {
      const off = screen.getByLabelText(`${size} off`);
      const on = screen.getByLabelText(`${size} on`);
      const root = getComputedStyle(off.closest('.MuiSwitch-root')!);
      expect([root.width, root.height]).toEqual(['28px', '24px']);
      expect([part(off, 'thumb').width, part(on, 'thumb').width]).toEqual(['10px', '10px']);
      expect(css(part(off, 'thumb').backgroundColor)).toBe(css(text.tertiary));
      expect(css(part(on, 'thumb').backgroundColor)).toBe(css(tealForeground));
      expect(css(part(on, 'track').backgroundColor)).toBe(css(teal));
      expect(part(on, 'track').opacity).toBe('1');
    }
  });

  it('lines up with the left edge of its row, 8px before its label', () => {
    const { container } = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <FormControlLabel control={<Switch />} label="Alerts" />
      </ThemeProvider>,
    );
    const row = getComputedStyle(container.querySelector('.MuiFormControlLabel-root')!);
    expect(row.marginLeft).toBe('0px');
    expect(row.gap).toBe('8px');
  });
});
