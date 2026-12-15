import { cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import InterfacePath, { type InterfacePathStop } from './InterfacePath';

const CROSS = 'Crosses an environment boundary';
const OUTSIDE = "Uses an environment other than the instance's";
const PRODUCTION = 'Production used outside production';

function text(environment: string | null, stops: InterfacePathStop[], mode: 'light' | 'dark' = 'light') {
  const { container } = render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <InterfacePath environment={environment} stops={stops} />
    </ThemeProvider>,
  );
  return container.textContent ?? '';
}

const stop = (application: string, environment: string | null): InterfacePathStop => ({ application, environment });

describe('InterfacePath', () => {
  afterEach(cleanup);

  it('shows a direct path with no gap', () => {
    const shown = text('prod', [stop('DPI', 'prod'), stop('Labo', 'prod')]);
    expect(shown).toBe('Prod instance · DPI Prod → Labo Prod');
  });

  it('shows a path through a relay in its real order', () => {
    const shown = text('qa', [stop('DPI', 'prod'), stop('EAI', 'prod'), stop('Labo', 'qa')], 'dark');
    expect(shown.startsWith('QA instance · DPI Prod → EAI Prod → Labo QA')).toBe(true);
    expect(shown).toContain(CROSS);
    expect(shown).toContain(OUTSIDE);
    expect(shown).toContain(PRODUCTION);
  });

  it('says a missing link and an unknown environment, and proves nothing with them', () => {
    const shown = text('qa', [stop('DPI', 'qa'), stop('EAI', 'qa'), null, stop('Labo', null)]);
    expect(shown).toBe('QA instance · DPI QA → EAI QA → Missing link → Labo unknown environment');
  });

  it('says a use outside the instance without a crossing, production included', () => {
    const shown = text('qa', [stop('DPI', 'prod'), stop('EAI', 'prod')]);
    expect(shown).toContain(OUTSIDE);
    expect(shown).toContain(PRODUCTION);
    expect(shown).not.toContain(CROSS);
  });

  it('says a use outside the instance that is not production', () => {
    const shown = text('prod', [stop('DPI', 'qa'), stop('Labo', 'qa')]);
    expect(shown).toContain(OUTSIDE);
    expect(shown).not.toContain(PRODUCTION);
    expect(shown).not.toContain(CROSS);
  });

  it('says a crossing alone for a binding outside any instance', () => {
    const shown = text(null, [stop('DPI', 'prod'), stop('Labo', 'qa')]);
    expect(shown.startsWith('DPI Prod → Labo QA')).toBe(true);
    expect(shown).toContain(CROSS);
    expect(shown).not.toContain(OUTSIDE);
    expect(shown).not.toContain(PRODUCTION);
  });
});
