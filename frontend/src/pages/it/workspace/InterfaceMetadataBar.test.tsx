import type React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import InterfaceMetadataBar from './InterfaceMetadataBar';

vi.mock('../../../hooks/useApplicationClassificationCatalog', () => ({ default: () => ({ data: { dataClasses: [], businessCriticalityLevels: [] } }) }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {}, labelFor: (_field: string, code?: string | null) => code || '' }) }));

function renderBar(containsPii: boolean) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <InterfaceMetadataBar
        lifecycle="active"
        criticality=""
        routeType="direct"
        dataClass=""
        containsPii={containsPii}
        onLifecycleChange={() => {}}
        onCriticalityChange={() => {}}
        onDataClassChange={() => {}}
      />
    </ThemeProvider>,
  );
}

describe('InterfaceMetadataBar personal data', () => {
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('says whether the interface carries personal data in the reader\'s language', async () => {
    await i18n.changeLanguage('fr');
    renderBar(false);
    expect(screen.getByText('Pas de PII')).toBeInTheDocument();
    expect(screen.getByText('Données')).toBeInTheDocument();
    cleanup();
    renderBar(true);
    expect(screen.getByText('PII')).toBeInTheDocument();
  });
});

describe('InterfaceMetadataBar flow', () => {
  afterEach(() => cleanup());

  function renderFlow(names: { sourceName?: string; targetName?: string; legs?: React.ComponentProps<typeof InterfaceMetadataBar>['legs'] }) {
    return render(
      <MemoryRouter>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceMetadataBar
            lifecycle="active"
            criticality=""
            {...names}
            sourceApplicationId="app-s"
            targetApplicationId="app-t"
            routeType="direct"
            dataClass=""
            containsPii={false}
            onLifecycleChange={() => {}}
            onCriticalityChange={() => {}}
            onDataClassChange={() => {}}
            onFlowClick={() => {}}
          />
        </ThemeProvider>
      </MemoryRouter>,
    );
  }

  it('links the source and the target to their application pages, the arrow staying text', () => {
    renderFlow({ sourceName: 'Adobe Acrobat Pro', targetName: 'Figma' });
    expect(screen.getByRole('link', { name: 'Adobe Acrobat Pro' })).toHaveAttribute('href', '/it/applications/app-s/overview');
    expect(screen.getByRole('link', { name: 'Figma' })).toHaveAttribute('href', '/it/applications/app-t/overview');
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByText('Adobe Acrobat Pro').parentElement).toHaveTextContent('Adobe Acrobat Pro -> Figma');
  });

  it('summarises several transfers without presenting the first pair as the only route', () => {
    renderFlow({ sourceName: 'First', targetName: 'Last', legs: ['direct','extract','load'].map(leg_type => ({ leg_type })) });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Inputs (2) → Outputs (2)')).toBeInTheDocument();
    expect(screen.getByText(/Direct · Via middleware/i)).toBeInTheDocument();
  });

  it.each([
    ['one source to three targets', [['sap', 'a'], ['sap', 'b'], ['sap', 'c']], 'Inputs (1) → Outputs (3)'],
    ['three sources to one target', [['sap', 'a'], ['hr', 'a'], ['crm', 'a']], 'Inputs (3) → Outputs (1)'],
    ['two labels to one target of two', [['sap', 'a', 'Orders'], ['sap', 'a', 'Clients'], ['sap', 'b']], 'Inputs (1) → Outputs (2)'],
  ])('counts the cards of the Flow tab: %s', (_, legs, text) => {
    renderFlow({ legs: legs.map(([source_application_id, target_application_id, flow_label = null]) =>
      ({ leg_type: 'direct', source_application_id, target_application_id, flow_label })) });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('counts a direct leg without applications once', () => {
    renderFlow({ sourceName: 'Shop', targetName: 'ERP', legs: [{ leg_type: 'direct', source_application_id: null, target_application_id: null }] });
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('keeps the missing applications as text', () => {
    renderFlow({});
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Applications missing')).toBeInTheDocument();
  });
});
