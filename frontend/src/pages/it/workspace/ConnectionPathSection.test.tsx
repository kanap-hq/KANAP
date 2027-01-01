import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import ConnectionPathSection, { type ConnectionPathHop } from './ConnectionPathSection';
import type { ServerOption } from '../../../components/fields/serverOptionRender';
import { reloadAsks } from '../../../test/reloadPage';

const apiGet = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get: apiGet, post: apiPost, patch: apiPatch, delete: vi.fn() } }));
const enumOptions = vi.hoisted(() => ({
  settings: {
    connectionTypes: [] as Array<{ code: string; label: string; deprecated?: boolean }>,
    pathHopFunctions: [] as Array<{ code: string; label: string; deprecated?: boolean }>,
  },
}));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => enumOptions }));

const CLUSTER: ServerOption = {
  id: 'cl-1',
  name: 'PAR-SQL-CL01',
  asset_reference: 'AST-10',
  environment: 'prod',
  kind: 'vm',
  provider: 'vmware',
  is_cluster: true,
  member_names: ['PAR-SQL-01', 'PAR-SQL-02'],
};

const HOP: ConnectionPathHop = {
  id: 'hop-1',
  order_index: 1,
  function_code: null,
  equipment_asset_id: CLUSTER.id,
  equipment_entity_code: null,
  equipment_asset: CLUSTER,
  protocol_codes: [],
  port_override: null,
  notes: null,
};

describe('ConnectionPathSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    enumOptions.settings.pathHopFunctions = [];
    enumOptions.settings.connectionTypes = [];
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { items: [] } });
    apiPatch.mockReset();
    apiPatch.mockResolvedValue({ data: {} });
  });

  it('shows the cluster of the endpoints and of a hop, without reading the hop asset again', async () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ConnectionPathSection
          connectionId="c-1"
          hops={[HOP]}
          canManage={false}
          sourceLabel="PAR-SRC-CL01"
          destinationLabel="PAR-DST-CL01"
          sourceIsCluster
          destinationIsCluster
          onChange={vi.fn()}
        />
      </ThemeProvider>,
    );
    expect(await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Cluster' })).toHaveLength(3);
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(apiGet.mock.calls.some(([url]) => url === `/assets/${CLUSTER.id}`)).toBe(false);
  });

  it('shows the translated suffix on a deprecated hop function', async () => {
    await i18n.changeLanguage('fr');
    enumOptions.settings.pathHopFunctions = [
      { code: 'firewall', label: 'Firewall' },
      { code: 'proxy', label: 'Proxy', deprecated: true },
    ];
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ConnectionPathSection
          connectionId="c-1"
          hops={[{ ...HOP, function_code: 'proxy' }]}
          canManage
          sourceLabel="PAR-SRC-CL01"
          destinationLabel="PAR-DST-CL01"
          onChange={vi.fn()}
        />
      </ThemeProvider>,
    );

    const hopFunction = screen.getAllByRole('combobox').find((node) => node.textContent?.includes('Proxy'));
    expect(hopFunction).toBeTruthy();
    fireEvent.mouseDown(hopFunction!);
    expect(await screen.findByRole('option', { name: 'Proxy (plus proposé)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Firewall' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: / \(deprecated\)$/ })).toBeNull();
  });

  describe('rule P7: a retired value only on the hop that holds it', () => {
    const renderHops = (hops: ConnectionPathHop[], defaultProtocolCodes: string[] = []) => render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ConnectionPathSection
          connectionId="c-1"
          hops={hops}
          canManage
          defaultProtocolCodes={defaultProtocolCodes}
          sourceLabel="SRC"
          destinationLabel="DST"
          onChange={vi.fn()}
        />
      </ThemeProvider>,
    );
    beforeEach(() => {
      enumOptions.settings.pathHopFunctions = [
        { code: 'firewall', label: 'Firewall' },
        { code: 'proxy', label: 'Proxy', deprecated: true },
      ];
      enumOptions.settings.connectionTypes = [
        { code: 'https', label: 'HTTPS' },
        { code: 'ftp', label: 'FTP', deprecated: true },
      ];
    });

    it('does not offer a retired function to a hop that does not hold it', async () => {
      renderHops([{ ...HOP, function_code: 'firewall' }]);
      const hopFunction = screen.getAllByRole('combobox').find((node) => node.textContent?.includes('Firewall'));
      fireEvent.mouseDown(hopFunction!);
      expect(await screen.findByRole('option', { name: 'Firewall' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /Proxy/ })).toBeNull();
    });

    it('offers a retired protocol only to the hop that holds it', async () => {
      renderHops([
        { ...HOP, protocol_codes: ['ftp'] },
        { ...HOP, id: 'hop-2', order_index: 2, protocol_codes: ['https'] },
      ]);
      const [first, second] = screen.getAllByRole('button', { name: /FTP|HTTPS/ }).filter((node) => node.tagName === 'BUTTON' && !node.getAttribute('aria-label'));
      fireEvent.click(first);
      expect(await screen.findByRole('menuitem', { name: 'FTP (no longer offered)' })).toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole('menuitem', { name: 'FTP (no longer offered)' }), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('menuitem', { name: /FTP/ })).toBeNull());
      fireEvent.click(second);
      expect(await screen.findByRole('menuitem', { name: 'HTTPS' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /FTP/ })).toBeNull();
    });

    it('gives a new hop the connection protocols still offered', async () => {
      apiPost.mockReset();
      apiPost.mockResolvedValue({ data: { ...HOP, id: 'hop-new', order_index: 2 } });
      renderHops([HOP], ['ftp', 'https']);
      fireEvent.click(screen.getByText(i18n.t('it:workspace.connection.path.addHop')));
      await waitFor(() => expect(apiPost).toHaveBeenCalled());
      expect(apiPost.mock.calls[0][1].protocol_codes).toEqual(['https']);
    });
  });

  describe('port and notes waiting to be saved', () => {
    const onChange = vi.fn();
    const pause = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    // The page keeps the hops: what is typed comes back as the value shown.
    function Harness({ connectionId }: { connectionId: string }) {
      const [hops, setHops] = React.useState([HOP]);
      return (
        <ConnectionPathSection
          connectionId={connectionId}
          hops={hops}
          canManage
          sourceLabel="SRC"
          destinationLabel="DST"
          onChange={(next) => { onChange(next); setHops(next); }}
        />
      );
    }
    const section = (connectionId = 'c-1') => (
      <ThemeProvider theme={createAppTheme('light')}>
        <Harness connectionId={connectionId} />
      </ThemeProvider>
    );
    const portInput = () => screen.getByPlaceholderText('e.g., 8443');
    const notesInput = () => screen.getByPlaceholderText(i18n.t('it:workspace.connection.path.notesPlaceholder'));

    beforeEach(() => {
      onChange.mockReset();
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    afterEach(() => vi.useRealTimers());

    it('asks before a reload, and writes what was typed at once, while it waits for its delay', async () => {
      render(section());
      await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01');
      expect(reloadAsks()).toBe(false);
      fireEvent.change(portInput(), { target: { value: '8443' } });
      expect(reloadAsks()).toBe(true);
      await pause(900);
      expect(apiPatch).toHaveBeenCalledTimes(1);
      expect(apiPatch).toHaveBeenCalledWith('/connections/c-1/legs/hop-1', { port_override: '8443' });
      expect(reloadAsks()).toBe(false);
    });

    it('writes what was typed in one request, with the last values, when the section goes before the delay', async () => {
      const view = render(section());
      await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01');
      fireEvent.change(portInput(), { target: { value: '84' } });
      fireEvent.change(portInput(), { target: { value: '8443' } });
      fireEvent.change(notesInput(), { target: { value: 'DMZ' } });
      expect(apiPatch).not.toHaveBeenCalled();
      view.unmount();
      expect(apiPatch).toHaveBeenCalledTimes(1);
      expect(apiPatch).toHaveBeenCalledWith('/connections/c-1/legs/hop-1', { port_override: '8443', notes: 'DMZ' });
      await pause(900);
      expect(apiPatch).toHaveBeenCalledTimes(1);
    });

    it('writes nothing when the field is back to its saved value, or was never typed', async () => {
      const view = render(section());
      await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01');
      fireEvent.change(portInput(), { target: { value: '8443' } });
      fireEvent.change(portInput(), { target: { value: '' } });
      view.unmount();
      render(section()).unmount();
      await pause(900);
      expect(apiPatch).not.toHaveBeenCalled();
    });

    it('does not write a second time when the delay already ran', async () => {
      const view = render(section());
      await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01');
      fireEvent.change(portInput(), { target: { value: '8443' } });
      await pause(900);
      expect(apiPatch).toHaveBeenCalledTimes(1);
      view.unmount();
      await pause(50);
      expect(apiPatch).toHaveBeenCalledTimes(1);
    });

    it('writes to the connection it was typed on, and does not put the answer back in a list that left', async () => {
      const view = render(section('c-1'));
      await screen.findByDisplayValue('AST-10 · PAR-SQL-CL01');
      fireEvent.change(notesInput(), { target: { value: 'DMZ' } });
      onChange.mockClear();
      view.rerender(section('c-2'));
      await pause(50);
      expect(apiPatch).toHaveBeenCalledTimes(1);
      expect(apiPatch).toHaveBeenCalledWith('/connections/c-1/legs/hop-1', { notes: 'DMZ' });
      expect(onChange).not.toHaveBeenCalled();
      await pause(900);
      expect(apiPatch).toHaveBeenCalledTimes(1);
    });
  });
});
