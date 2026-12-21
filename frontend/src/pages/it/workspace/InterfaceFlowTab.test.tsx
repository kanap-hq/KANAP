import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import InterfaceFlowTab from './InterfaceFlowTab';
import api from '../../../api';

vi.mock('../../../api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { items: [] } })) } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {}, labelFor: (_field: string, code?: string | null) => code || '' }) }));
vi.mock('../../../components/fields/ApplicationSelect', () => ({ default: ({ label }: { label: string }) => <input aria-label={label} /> }));

const leg = (id: string, leg_type: string) => ({
  id, leg_type, from_role: 'source', to_role: 'target', trigger_type: '', integration_pattern: '', data_format: '', job_name: '', order_index: 0,
});

describe('InterfaceFlowTab steps', () => {
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('names each step in the reader\'s language, never as an upper-case code', async () => {
    await i18n.changeLanguage('fr');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ legs: [leg('l-1', 'extract'), leg('l-2', 'load')] } as never}
            onPatch={async () => undefined}
            onReplaceLegs={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Extraction')).toBeInTheDocument();
    expect(screen.getByText('Chargement')).toBeInTheDocument();
    expect(screen.queryByText('EXTRACT')).toBeNull();
  });

  it('opens the stored flow after a transfer with more than one destination', async () => {
    const legs = ['Access', 'Training'].map(name => ({
      ...leg(name, 'direct'), source_name: 'Directory', target_name: name,
    }));
    vi.mocked(api.get).mockResolvedValueOnce({ data: {
      legs, middleware: [], contributions: [], complex_edits: false, singlePath: false,
      deliveries: legs.map(l => ({ output_leg_id: l.id, input_leg_ids: [l.id], step_leg_ids: [], sources_confirmed: true })),
    } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ id: 'i-1', source_application_id: 'directory', target_application_id: null } as never}
            onPatch={async () => undefined}
            onReplaceLegs={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Access')).toBeInTheDocument();
    expect(screen.getByText('Training')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says legs appear once the source and target applications are set', async () => {
    const empty = (
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfaceFlowTab
            canManage={false}
            data={{ legs: [] } as never}
            onPatch={async () => undefined}
            onReplaceLegs={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>
    );
    const texts: Record<string, string> = {
      en: 'No legs yet. They appear once the source and target applications are set.',
      fr: 'Aucun tronçon pour le moment. Ils apparaissent une fois les applications source et cible définies.',
      de: 'Noch keine Abschnitte. Sie erscheinen, sobald die Quellanwendung und die Zielanwendung festgelegt sind.',
      es: 'Aún no hay tramos. Aparecen en cuanto se definen las aplicaciones de origen y destino.',
    };
    for (const [language, text] of Object.entries(texts)) {
      await i18n.changeLanguage(language);
      const view = render(empty);
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText(/save the interface route|enregistrez la route|Route der Schnittstelle|ruta de la interfaz/i)).toBeNull();
      view.unmount();
    }
  });
});
