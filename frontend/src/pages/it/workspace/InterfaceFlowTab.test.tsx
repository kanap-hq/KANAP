import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import InterfaceFlowTab from './InterfaceFlowTab';
import api from '../../../api';

vi.mock('../../../api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { items: [] } })), post: vi.fn() } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: {
  interfaceTriggerType: [{ code: 'scheduled' }], interfacePattern: [{ code: 'file' }], interfaceFormat: [{ code: 'csv' }],
}, labelFor: (_field: string, code?: string | null) => code || '' }) }));
vi.mock('../../../components/fields/ApplicationSelect', () => ({
  default: ({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string) => void }) =>
    <input aria-label={label} value={value ?? ''} onChange={event => onChange(event.target.value)} />,
}));

const leg = (id: string, leg_type: string) => ({
  id, leg_type, from_role: 'source', to_role: 'target', trigger_type: '', integration_pattern: '', data_format: '', job_name: '', order_index: 0,
});

describe('InterfaceFlowTab steps', () => {
  afterEach(async () => {
    cleanup();
    vi.clearAllMocks();
    vi.mocked(api.get).mockReset();
    await i18n.changeLanguage('en');
  });

  async function openEditor(button: string, via = true) {
    const legs = via
      ? [{ ...leg('in', 'extract'), source_name: 'Shop', source_application_id: 'shop' }, { ...leg('out', 'load'), target_name: 'ERP' }]
      : [{ ...leg('out', 'direct'), source_name: 'Shop', target_name: 'ERP' }];
    const graph = {
      legs, middleware: via ? [{ id: 'hub', name: 'Hub' }] : [], contributions: [], complex_edits: true, singlePath: true,
      deliveries: [{ output_leg_id: 'out', input_leg_ids: [via ? 'in' : 'out'], step_leg_ids: [], sources_confirmed: true }],
    };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url.endsWith('/flow') ? graph : { items: [] } }));
    vi.mocked(api.post).mockResolvedValue({ data: { checks: [], removed: [], rules: [], fingerprint: 'fp' } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <InterfaceFlowTab canManage data={{ id: 'i-1' } as never} onPatch={vi.fn()} onReplaceLegs={vi.fn()} />
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: button }));
    return within(await screen.findByRole('dialog'));
  }

  it.each(['Input', 'Output'])('creates one direct transfer from %s and keeps the draft across route changes', async button => {
    const form = await openEditor(button);
    const via = form.getByRole('button', { name: 'Via middleware' });
    const direct = form.getByRole('button', { name: 'Direct' });
    expect(via).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(direct);
    fireEvent.change(form.getByLabelText('Source application'), { target: { value: 'src' } });
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(form.getByLabelText('Target application'), { target: { value: 'dst' } });
    fireEvent.click(via);
    expect(form.getByDisplayValue(button === 'Input' ? 'src' : 'dst')).toBeInTheDocument();
    expect(form.queryByDisplayValue(button === 'Input' ? 'dst' : 'src')).toBeNull();
    fireEvent.click(direct);
    expect(form.queryByText('Middleware')).toBeNull();
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining({ leg_id: null, leg_type: 'direct', source_application_id: 'src',
        target_application_id: 'dst', from_relay_id: null, to_relay_id: null, input_ids: [] }), fingerprint: 'fp',
    }));
  });

  it.each(['Input', 'Output'])('defaults to Direct on a direct flow and adds the correct middleware leg from %s', async button => {
    const form = await openEditor(button, false);
    expect(form.getByRole('button', { name: 'Direct' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(form.getByLabelText('Source application'), { target: { value: 'src' } });
    fireEvent.change(form.getByLabelText('Target application'), { target: { value: 'dst' } });
    fireEvent.click(form.getByRole('button', { name: 'Via middleware' }));
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/interfaces/changes/apply', {
      command: expect.objectContaining(button === 'Input'
        ? { leg_type: 'extract', source_application_id: 'src', target_application_id: null }
        : { leg_type: 'load', source_application_id: null, target_application_id: 'dst' }), fingerprint: 'fp',
    }));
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
