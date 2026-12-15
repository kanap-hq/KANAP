import { cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import InterfacePath, { type InterfacePathProps, type InterfacePathStop } from './InterfacePath';

const CROSS = 'Joins two different environments';
const OUTSIDE = "Uses an environment other than the instance's";
const PRODUCTION = 'Production used outside production';

function text(props: Partial<InterfacePathProps> & Pick<InterfacePathProps, 'environment' | 'stops'>, mode: 'light' | 'dark' = 'light') {
  const { container } = render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <InterfacePath crossEnvironment={false} outsideInstance={false} {...props} />
    </ThemeProvider>,
  );
  return container.textContent ?? '';
}

const stop = (application: string, environment: string | null): InterfacePathStop => ({ application, environment });

describe('InterfacePath', () => {
  afterEach(cleanup);

  it('shows a direct path with no gap', () => {
    expect(text({ environment: 'prod', stops: [stop('DPI', 'prod'), stop('Labo', 'prod')] })).toBe('Prod instance · DPI Prod → Labo Prod');
  });

  it('shows a path through a relay in its real order, with the two gaps it is given', () => {
    const shown = text({
      environment: 'qa', stops: [stop('DPI', 'prod'), stop('EAI', 'prod'), stop('Labo', 'qa')], crossEnvironment: true, outsideInstance: true,
    }, 'dark');
    expect(shown.startsWith('QA instance · DPI Prod → EAI Prod → Labo QA')).toBe(true);
    expect(shown).toContain(CROSS);
    expect(shown).toContain(OUTSIDE);
    expect(shown).toContain(PRODUCTION);
  });

  it('says each gap it is given alone', () => {
    const crossing = text({ environment: null, stops: [stop('DPI', 'prod'), stop('Labo', 'qa')], crossEnvironment: true });
    expect(crossing.startsWith('DPI Prod → Labo QA')).toBe(true);
    expect(crossing).toContain(CROSS);
    expect(crossing).not.toContain(OUTSIDE);
    cleanup();
    const outside = text({ environment: 'prod', stops: [stop('DPI', 'qa'), stop('Labo', 'qa')], outsideInstance: true });
    expect(outside).toContain(OUTSIDE);
    expect(outside).not.toContain(CROSS);
    expect(outside).not.toContain(PRODUCTION);
  });

  it('says production used outside production on codes written in another case', () => {
    const shown = text({ environment: ' QA ', stops: [stop('DPI', 'PROD'), stop('EAI', 'Prod')], outsideInstance: true });
    expect(shown).toContain('DPI Prod → EAI Prod');
    expect(shown).toContain(PRODUCTION);
  });

  it('says a missing relay between two stops and an unknown environment', () => {
    const shown = text({ environment: 'qa', stops: [stop('DPI', 'qa'), stop('EAI A', 'qa'), null, stop('EAI B', 'qa'), stop('Labo', null)] });
    expect(shown).toBe('QA instance · DPI QA → EAI A QA → Missing link → EAI B QA → Labo unknown environment');
  });
});
