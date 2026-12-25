import { Button, Checkbox, Radio, RadioGroup, Switch, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from './ThemeContext';

/**
 * A checkbox, a radio and a switch take the keyboard focus on their hidden native
 * `input` (opacity 0), which draws nothing: the ring goes on the element the input
 * is followed by, or on the root when the input is a descendant of it. jsdom reads
 * the rules of the emitted sheets but never matches `:focus-visible`, so these tests
 * read the rule the browser applies instead of a computed style. MUI repeats an
 * override on each styled layer of a component: the same ring comes several times.
 */

type Rule = { selector: string; outline: string; outlineOffset: string; borderRadius: string };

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
        borderRadius: style.style.getPropertyValue('border-radius'),
      });
    }
  }
  return rules;
}

/** The ring rules of one selector, all carrying the same declarations. Emotion drops
 *  the spaces around a combinator, so the selector is matched as a pattern. */
function oneRing(componentClass: string, selector: RegExp) {
  const rings = ringRules(componentClass).filter((rule) => selector.test(rule.selector));
  expect(rings.length, String(selector)).toBeGreaterThan(0);
  for (const ring of rings) {
    expect(ring.outlineOffset, String(selector)).toBe(rings[0].outlineOffset);
    expect(ring.borderRadius, String(selector)).toBe(rings[0].borderRadius);
  }
  return rings[0];
}

const CONTROLS: [string, ReactElement, string][] = [
  ['checkbox', <Checkbox />, '.MuiCheckbox-root'],
  ['radio', <RadioGroup value=""><Radio value="a" /></RadioGroup>, '.MuiRadio-root'],
  ['switch', <Switch />, '.MuiSwitch-root'],
];

describe('keyboard focus ring on the choice controls', () => {
  it('gives the focus to the hidden native input, right before the drawing', async () => {
    const user = userEvent.setup();
    const drawn: [string, string][] = [
      ['checkbox', 'svg'],
      ['radio', 'span'],
    ];
    for (const [name, ui, rootClass] of CONTROLS) {
      const { unmount } = render(<ThemeProvider theme={createAppTheme('light')}>{ui}</ThemeProvider>);
      await user.tab();
      const focused = document.activeElement as HTMLInputElement;
      const root = focused.closest(rootClass);
      expect(focused.tagName, name).toBe('INPUT');
      expect(root, name).not.toBeNull();
      expect(root, name).not.toBe(focused);
      const after = drawn.find(([candidate]) => candidate === name);
      if (after) {
        // The ring hangs on the element that follows the input.
        expect(focused.nextElementSibling?.tagName.toLowerCase(), name).toBe(after[1]);
      }
      unmount();
    }
  });

  it('rings the checkbox icon in a rounded square', () => {
    const theme = createAppTheme('light');
    render(<ThemeProvider theme={theme}><Checkbox /></ThemeProvider>);
    const ring = oneRing('MuiCheckbox-root', /MuiCheckbox-root input:focus-visible\s*~\s*svg$/);
    expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
    expect(ring.outlineOffset).toBe('2px');
    expect(ring.borderRadius).toBe('4px');
  });

  it('rings the radio icon in a circle', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <RadioGroup value="">
          <Radio value="a" />
        </RadioGroup>
      </ThemeProvider>,
    );
    const ring = oneRing('MuiRadio-root', /MuiRadio-root input:focus-visible\s*~\s*span$/);
    expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
    expect(ring.outlineOffset).toBe('2px');
    expect(ring.borderRadius).toBe('50%');
  });

  it('rings the switch inside its own root, at full opacity', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <div>
          <Switch />
          <Switch size="small" />
        </div>
      </ThemeProvider>,
    );
    const medium = oneRing('MuiSwitch-root', /MuiSwitch-root:has\(input:focus-visible\)$/);
    expect(medium.outline).toBe(`2px solid ${theme.palette.primary.main}`);
    expect(medium.outlineOffset).toBe('-6px');
    expect(medium.borderRadius).toBe('13px');
    // The track is painted at 38% (30% in dark): no ring may hang on it.
    expect(ringRules('MuiSwitch-track')).toEqual([]);

    const small = oneRing('MuiSwitch-sizeSmall', /MuiSwitch-root\.MuiSwitch-sizeSmall:has\(input:focus-visible\)$/);
    expect(small.outline).toBe(`2px solid ${theme.palette.primary.main}`);
    expect(small.outlineOffset).toBe('-2px');
    expect(small.borderRadius).toBe('10px');
  });

  it('rings a toggle button inside itself, over its neighbours in the group', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <ToggleButtonGroup exclusive value="a">
          <ToggleButton value="a">A</ToggleButton>
          <ToggleButton value="b">B</ToggleButton>
        </ToggleButtonGroup>
      </ThemeProvider>,
    );
    const ring = oneRing('MuiToggleButton-root', /MuiToggleButton-root:focus-visible$/);
    expect(ring.outline).toBe(`2px solid ${theme.palette.primary.main}`);
    expect(ring.outlineOffset).toBe('-2px');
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
      for (const componentClass of ['MuiCheckbox-root', 'MuiRadio-root', 'MuiSwitch-root']) {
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
      expect(/input:focus-visible\s*~\s*svg$/.test(ring.selector)).toBe(true);
    }
  });
});

describe('keyboard focus on a button', () => {
  /** The backgrounds the focus rules of the sheets give to one button. */
  const focusFills = (button: HTMLElement) => Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules) as CSSStyleRule[])
    .filter((rule) => rule.type === 1 && /focus-?visible/i.test(rule.selectorText)
      && Array.from(button.classList).some((name) => rule.selectorText.includes(`.${name}`)))
    .map((rule) => rule.style.getPropertyValue('background-color'))
    .filter(Boolean);

  it.each(['contained', 'action-primary', 'action', 'action-danger'] as const)('keeps the fill of a %s button', (variant) => {
    const { unmount } = render(<ThemeProvider theme={createAppTheme('light')}><Button variant={variant}>Save</Button></ThemeProvider>);
    expect(focusFills(screen.getByRole('button'))).toEqual([]);
    unmount();
  });

  it('clears the background of a button without a fill', () => {
    render(<ThemeProvider theme={createAppTheme('light')}><Button variant="text">Close</Button></ThemeProvider>);
    expect(new Set(focusFills(screen.getByRole('button')))).toEqual(new Set(['transparent']));
  });
});
