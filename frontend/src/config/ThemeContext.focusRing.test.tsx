import { Checkbox, Radio, RadioGroup, Switch } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from './ThemeContext';

/**
 * A checkbox, a radio and a switch take the keyboard focus on their hidden native
 * `input` (opacity 0), so the ring is painted by an element around it. jsdom reads
 * the rules of the emitted sheets but never matches `:focus-visible`, so these tests
 * read the rule the browser applies instead of a computed style. MUI repeats an
 * override on each styled layer of a component: the same ring comes several times.
 */

type Rule = { selector: string; outline: string; outlineOffset: string };

/** The rules of the emitted sheets that draw a ring for one class. ButtonBase resets
 *  `outline: 0` on every control of the three, which is no ring. */
function ringRules(componentClass: string): Rule[] {
  const rules: Rule[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue; // a sheet the window refuses to read
    }
    for (const rule of Array.from(list)) {
      if (rule.type !== 1) continue; // style rules only
      const style = rule as CSSStyleRule;
      const outline = style.style.getPropertyValue('outline');
      if (outline === '' || /^0(px)?$/.test(outline)) continue;
      if (!style.selectorText.includes(componentClass)) continue;
      rules.push({
        selector: style.selectorText,
        outline,
        outlineOffset: style.style.getPropertyValue('outline-offset'),
      });
    }
  }
  return rules;
}

const CONTROLS: [string, ReactElement, string][] = [
  ['checkbox', <Checkbox />, '.MuiCheckbox-root'],
  ['radio', <RadioGroup value=""><Radio value="a" /></RadioGroup>, '.MuiRadio-root'],
  ['switch', <Switch />, '.MuiSwitch-switchBase'],
];

describe('keyboard focus ring on the choice controls', () => {
  it('gives the focus to the hidden native input, not to the control root', async () => {
    const user = userEvent.setup();
    for (const [name, ui, rootClass] of CONTROLS) {
      const { unmount } = render(<ThemeProvider theme={createAppTheme('light')}>{ui}</ThemeProvider>);
      await user.tab();
      const focused = document.activeElement as HTMLInputElement;
      const root = focused.closest(rootClass);
      expect(focused.tagName, name).toBe('INPUT');
      expect(root, name).not.toBeNull();
      expect(root, name).not.toBe(focused);
      unmount();
    }
  });

  it('rings the checkbox on its round button base', () => {
    const theme = createAppTheme('light');
    render(<ThemeProvider theme={theme}><Checkbox /></ThemeProvider>);
    const rings = ringRules('MuiCheckbox-root');
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings) {
      expect(ring.selector.endsWith('MuiCheckbox-root:has(input:focus-visible)')).toBe(true);
      expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
      expect(ring.outlineOffset).toBe('2px');
    }
  });

  it('rings the radio the same way', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <RadioGroup value="">
          <Radio value="a" />
        </RadioGroup>
      </ThemeProvider>,
    );
    const rings = ringRules('MuiRadio-root');
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings) {
      expect(ring.selector.endsWith('MuiRadio-root:has(input:focus-visible)')).toBe(true);
      expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
      expect(ring.outlineOffset).toBe('2px');
    }
  });

  it('rings the switch on its track, which keeps the shape and stays put', () => {
    const theme = createAppTheme('light');
    render(<ThemeProvider theme={theme}><Switch /></ThemeProvider>);
    const rings = ringRules('MuiSwitch-track');
    expect(rings.length).toBeGreaterThan(0);
    // The ring names the track by its global class, which is on the element.
    expect(document.querySelector('.MuiSwitch-track')).not.toBeNull();
    for (const ring of rings) {
      // The switch root clips its overflow and follows the checked state.
      expect(ring.selector.endsWith('MuiSwitch-root:has(input:focus-visible) .MuiSwitch-track')).toBe(true);
      expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
      expect(ring.outlineOffset).toBe('2px');
    }
  });

  it('takes the primary colour of the mode, in dark as in light', () => {
    for (const mode of ['light', 'dark'] as const) {
      const theme = createAppTheme(mode);
      render(
        <ThemeProvider theme={theme}>
          <div>
            <Checkbox />
            <RadioGroup value="">
              <Radio value="a" />
            </RadioGroup>
            <Switch />
          </div>
        </ThemeProvider>,
      );
      for (const componentClass of ['MuiCheckbox-root', 'MuiRadio-root', 'MuiSwitch-track']) {
        const outlines = ringRules(componentClass).map((rule) => rule.outline);
        expect(outlines, `${mode} ${componentClass}`).toContain(`2px solid ${theme.palette.primary.main}`);
      }
    }
  });

  it('paints nothing on a mouse click', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider theme={createAppTheme('light')}><Checkbox /></ThemeProvider>);
    const input = screen.getByRole('checkbox');
    await user.click(input);
    // A click focuses the input as any focus does: no rule may read on that.
    expect(document.activeElement).toBe(input);
    expect(input.closest('.MuiCheckbox-root')!.className).not.toContain('Mui-focusVisible');
    const rings = ringRules('MuiCheckbox-root');
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings) {
      expect(ring.selector.endsWith(':has(input:focus-visible)')).toBe(true);
    }
  });
});