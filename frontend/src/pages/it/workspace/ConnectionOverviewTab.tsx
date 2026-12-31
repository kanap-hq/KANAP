import useApplicationClassificationCatalog from '../../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import api from '../../../api';
import EntityKnowledgePanel from '../../../components/EntityKnowledgePanel';
// Lazy like the eight other call sites: a static import here pulls the MDX editor and its
// whole Lexical dependency tree into the entry chunk for every user. The Suspense boundary
// below was already in place.
const MarkdownEditor = React.lazy(() => import('../../../components/MarkdownEditor'));
import ConnectionEndpointPicker from './ConnectionEndpointPicker';
import { FieldLabel, MissingFieldBox, MissingIcon } from '../../../components/design';
import { CreationPreview } from '../../../components/workspace/creation';
import ConnectionLinkInterfacesDialog from './ConnectionLinkInterfacesDialog';
import ConnectionProtocolsTable, { type ConnectionProtocol } from './ConnectionProtocolsTable';
import ConnectionServersPicker from './ConnectionServersPicker';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import type { ServerOption } from '../../../components/fields/serverOptionRender';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { useUnloadGuard } from '../../../hooks/useUnloadGuard';
import { classificationText } from '../../../utils/applicationClassification';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../utils/catalogOffered';
import ConnectionInterfaceLinksTable from '../components/connection-interface-links/ConnectionInterfaceLinksTable';
import { usagesOf, type InterfaceLinksReading } from '../components/connection-interface-links/connectionInterfaceLinks';

const NOTES_DEBOUNCE_MS = 900;

const writeDescription = (connectionId: string, next: string) =>
  api.patch(`/connections/${connectionId}`, { description: next.trim().length > 0 ? next : null });

type ConnectionTypeOption = { code: string; label: string; typicalPorts: string };

export type { ConnectionProtocol };

/** What a risk derivation line reads of a link: the interface, its risk fields and the environment. */
type DerivationSource = {
  interface_id: string;
  interface_reference?: string | null;
  interface_code?: string | null;
  interface_name: string;
  environment: string | null;
  interface_criticality?: string | null;
  interface_data_class?: string | null;
  interface_contains_pii?: boolean | null;
};

type Props = {
  connectionId: string;
  /**
   * A new connection's draft: its ends and protocols are open, the rest (description, interfaces,
   * knowledge) is dimmed and out of reach until the connection is written.
   */
  creating?: boolean;
  topology: 'server_to_server' | 'multi_server';
  initialDescription: string;
  canManage: boolean;
  canUnlink: boolean;
  source: { asset_id: string | null; entity_code: string | null };
  destination: { asset_id: string | null; entity_code: string | null };
  multiServerIds: string[];
  assetMap: Record<string, ServerOption>;
  protocols: ConnectionProtocol[];
  riskMode: 'manual' | 'derived';
  interfaceLinks: InterfaceLinksReading;
  derivedInterfaceCount: number;
  /** Fields Create found missing (`protocols`, `source`, `destination`, `servers`): their labels turn red. */
  missingFields?: ReadonlySet<string>;
  /** A refusal of the server about a field (`source`, `destination`, `servers`, `protocols`), said under it. */
  refusals?: Partial<Record<string, string>>;
  /** The text just saved, with the connection it was saved on (it may no longer be the one shown). */
  onDescriptionSaved?: (next: string, connectionId: string) => void;
  /** Set to a function that saves a description still waiting for its debounce ("Create", "Cancel"). */
  descriptionFlushRef?: React.MutableRefObject<(() => Promise<void>) | null>;
  /** Set to a function that gives at once a port still waiting for its delay (`ConnectionProtocolsTable`). */
  protocolsFlushRef?: React.MutableRefObject<(() => void) | null>;
  onEndpointChange: (
    side: 'source' | 'destination',
    next: { asset_id: string | null; entity_code: string | null },
    asset?: ServerOption,
  ) => void;
  onMultiServerChange: (next: ServerOption[]) => void;
  onProtocolsChange: (next: ConnectionProtocol[]) => void;
  onLinkedInterfacesChanged: () => void;
};

/** What the server said about a field it refused, under the field. */
function FieldRefusal({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Typography role="alert" sx={(theme) => ({ mt: 0.5, fontSize: 12, lineHeight: 1.35, color: theme.palette.kanap.danger })}>
      {message}
    </Typography>
  );
}

function SectionHeader({ children, action, missing = false }: { children: React.ReactNode; action?: React.ReactNode; missing?: boolean }) {
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
      <Typography
        component="h2"
        data-missing={missing ? '' : undefined}
        sx={(theme) => ({
          m: 0,
          fontSize: 14,
          fontWeight: 500,
          lineHeight: 1.4,
          color: missing ? theme.palette.kanap.danger : theme.palette.kanap.text.primary,
        })}
      >
        {children}
        {missing && <MissingIcon />}
      </Typography>
      {action}
    </Stack>
  );
}

export default function ConnectionOverviewTab({
  connectionId,
  creating = false,
  topology,
  initialDescription,
  canManage,
  canUnlink,
  source,
  destination,
  multiServerIds,
  assetMap,
  protocols,
  riskMode,
  interfaceLinks,
  derivedInterfaceCount,
  missingFields,
  refusals,
  onDescriptionSaved,
  descriptionFlushRef,
  protocolsFlushRef,
  onEndpointChange,
  onMultiServerChange,
  onProtocolsChange,
  onLinkedInterfacesChanged,
}: Props) {
  const missing = (field: string) => !!missingFields?.has(field);
  // Out of reach on a draft: the parts that need the connection written.
  const later = (node: React.ReactNode) => (creating ? <CreationPreview>{node}</CreationPreview> : node);
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const CRITICALITIES = [{ code: '', label: classificationText('Not set') }, ...(classificationCatalog?.businessCriticalityLevels || [])];
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const { settings } = useItOpsEnumOptions();
  // Rule P7: the protocols still offered, plus those the connection holds.
  const connectionTypes: ConnectionTypeOption[] = offeredCatalogOptions(settings?.connectionTypes, protocols.map((p) => p.code)).map((ct: any) => ({
    code: ct.code,
    label: catalogOptionLabel(ct, t),
    typicalPorts: ct.typicalPorts || ct.typical_ports || '',
  }));

  const [description, setDescription] = React.useState(initialDescription);
  const [status, setStatus] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const baselineRef = React.useRef(initialDescription);

  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false);
  const [unlinkingLinkId, setUnlinkingLinkId] = React.useState<string | null>(null);
  const [unlinkError, setUnlinkError] = React.useState<string | null>(null);

  const handleUnlink = React.useCallback(
    async (linkId: string, bindingId: string) => {
      if (!canUnlink) return;
      setUnlinkingLinkId(linkId);
      setUnlinkError(null);
      try {
        await api.delete(`/interface-bindings/${bindingId}/connection-links/${linkId}`);
        onLinkedInterfacesChanged();
      } catch (e: any) {
        setUnlinkError(getApiErrorMessage(e, t, t('workspace.connection.overview.unlinkFailed')));
      } finally {
        setUnlinkingLinkId(null);
      }
    },
    [canUnlink, onLinkedInterfacesChanged, t],
  );

  // The description shown starts again from the page's text when the connection changes, or when that
  // text is not what this tab saved last (the page handing the saved text back changes nothing: a
  // newer text being typed stays).
  const shownIdRef = React.useRef(connectionId);
  React.useEffect(() => {
    const sameConnection = shownIdRef.current === connectionId;
    shownIdRef.current = connectionId;
    if (sameConnection && initialDescription === baselineRef.current) return;
    setDescription(initialDescription);
    baselineRef.current = initialDescription;
  }, [initialDescription, connectionId]);

  const persistDescription = React.useCallback(
    async (next: string) => {
      if (next === baselineRef.current) return;
      setStatus('saving');
      setError(null);
      try {
        await writeDescription(connectionId, next);
        baselineRef.current = next;
        setStatus('saved');
        onDescriptionSaved?.(next, connectionId);
        setTimeout(() => {
          setStatus((current) => (current === 'saved' ? 'idle' : current));
        }, 1500);
      } catch (e: any) {
        setStatus('error');
        setError(getApiErrorMessage(e, t, t('messages.saveConnectionFailed')));
      }
    },
    [connectionId, onDescriptionSaved, t],
  );

  const handleDescriptionChange = (value: string) => {
    setDescription(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void persistDescription(value);
    }, NOTES_DEBOUNCE_MS);
  };

  const descriptionRef = React.useRef(description);
  descriptionRef.current = description;
  const persistRef = React.useRef(persistDescription);
  persistRef.current = persistDescription;
  const connectionIdRef = React.useRef(connectionId);
  connectionIdRef.current = connectionId;

  // A description still waiting for its delay is written when the tab goes (the connection closes,
  // Create, another tab or page) or shows another connection: once, with the last text, to the
  // connection it was typed on.
  React.useEffect(() => () => {
    if (!debounceRef.current) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = null;
    // A connection still without its record has nothing to write to.
    if (!connectionId) return;
    const typed = descriptionRef.current;
    if (connectionIdRef.current === connectionId) {
      void persistRef.current(typed);
    } else if (typed !== baselineRef.current) {
      void writeDescription(connectionId, typed).catch(() => undefined);
    }
  }, [connectionId]);

  const flushDescription = React.useCallback(async () => {
    if (!debounceRef.current) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = null;
    await persistRef.current(descriptionRef.current);
  }, []);
  React.useEffect(() => {
    if (!descriptionFlushRef) return undefined;
    descriptionFlushRef.current = flushDescription;
    return () => { descriptionFlushRef.current = null; };
  }, [descriptionFlushRef, flushDescription]);
  // Waiting, on its way or refused: the description on screen is not the one stored.
  useUnloadGuard(() => !!connectionId && description !== baselineRef.current, () => { void flushDescription(); });

  const multiServerOptions = React.useMemo(
    () => multiServerIds.map((id) => assetMap[id] ?? {
      id,
      name: id.slice(0, 8),
      environment: '',
      kind: '',
      provider: '',
    }),
    [multiServerIds, assetMap],
  );

  const selectedProtocols = React.useMemo(
    () =>
      protocols.map((p) => {
        const ct = connectionTypes.find((c) => c.code === p.code);
        return {
          code: p.code,
          label: ct?.label || p.code,
          typicalPorts: ct?.typicalPorts || '',
          port_override: p.port_override,
        };
      }),
    [protocols, connectionTypes],
  );

  const handleProtocolsSelected = (codes: string[]) => {
    if (codes.length === 0) return;
    const existing = new Map(protocols.map((p) => [p.code, p.port_override]));
    onProtocolsChange(codes.map((code) => ({ code, port_override: existing.get(code) ?? null })));
  };

  // One line per interface (its risk fields are the interface's), with the environments it is bound in.
  const derivationRows = React.useMemo(() => {
    if (riskMode !== 'derived') return [];
    const rows: DerivationSource[] = usagesOf(interfaceLinks.data);
    const byInterface = new Map<string, DerivationSource & { environments: string[] }>();
    for (const row of rows) {
      const existing = byInterface.get(row.interface_id);
      const environments = row.environment ? [row.environment] : [];
      if (!existing) byInterface.set(row.interface_id, { ...row, environments });
      else if (row.environment && !existing.environments.includes(row.environment)) existing.environments.push(row.environment);
    }
    return Array.from(byInterface.values());
  }, [riskMode, interfaceLinks.data]);
  const targetLinks = interfaceLinks.data;
  const targetWithheld = !!targetLinks?.withheld;
  const canLink = canManage && !!targetLinks && !targetWithheld;
  React.useEffect(() => { if (!canLink) setLinkDialogOpen(false); }, [canLink]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {later(<Box data-creation-description={canManage ? '' : undefined}>
        <SectionHeader
          action={
            status === 'saving' ? (
              <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{t('common:status.saving')}</Typography>
            ) : status === 'saved' ? (
              <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{t('common:status.saved')}</Typography>
            ) : status === 'error' && error ? (
              <Typography sx={{ fontSize: 11, color: 'error.main' }}>{error}</Typography>
            ) : null
          }
        >
          {t('workspace.connection.create.description')}
        </SectionHeader>
        <React.Suspense
          fallback={
            <Box
              sx={(theme) => ({
                minHeight: 154,
                maxWidth: 900,
                border: `1px solid ${theme.palette.kanap.border.default}`,
                borderRadius: '8px',
                bgcolor: theme.palette.kanap.bg.composer,
              })}
            />
          }
        >
          <MarkdownEditor
            value={description}
            onChange={handleDescriptionChange}
            placeholder={t('workspace.connection.overview.descriptionPlaceholder')}
            minRows={4}
            maxRows={14}
            disabled={!canManage}
            hideToolbarUntilFocus
            surface
          />
        </React.Suspense>
      </Box>)}

      <Box>
        <SectionHeader>{t('workspace.connection.create.endpoints')}</SectionHeader>
        {topology === 'server_to_server' ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2.5, maxWidth: 760 }}>
            <MissingFieldBox missing={missing('source')} data-creation-field="source">
            <ConnectionEndpointPicker
              label={t('workspace.connection.layers.source')}
              missing={missing('source')}
              value={source}
              disabled={!canManage}
              initialAsset={source.asset_id ? assetMap[source.asset_id] : null}
              onChange={(next, asset) => onEndpointChange('source', next, asset)}
            />
            <FieldRefusal message={refusals?.source} />
            </MissingFieldBox>
            <MissingFieldBox missing={missing('destination')} data-creation-field="destination">
            <ConnectionEndpointPicker
              label={t('workspace.connection.layers.destination')}
              missing={missing('destination')}
              value={destination}
              disabled={!canManage}
              initialAsset={destination.asset_id ? assetMap[destination.asset_id] : null}
              onChange={(next, asset) => onEndpointChange('destination', next, asset)}
            />
            <FieldRefusal message={refusals?.destination} />
            </MissingFieldBox>
          </Box>
        ) : (
          <MissingFieldBox missing={missing('servers')} data-creation-field="servers" style={{ maxWidth: 760 }}>
            <FieldLabel missing={missing('servers')} sx={{ mb: 0.25 }}>{t('workspace.connection.overview.serversMin')}</FieldLabel>
            <ConnectionServersPicker
              value={multiServerOptions}
              onChange={onMultiServerChange}
              disabled={!canManage}
              placeholder={t('workspace.connection.overview.addServer')}
            />
            {refusals?.servers ? <FieldRefusal message={refusals.servers} /> : multiServerIds.length < 2 && (
              <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary', mt: 0.5 }}>
                {t('workspace.connection.overview.needTwoServers')}
              </Typography>
            )}
          </MissingFieldBox>
        )}
      </Box>

      <Box data-creation-field="protocols">
        <SectionHeader missing={missing('protocols')}>{t('workspace.connection.overview.protocols')}</SectionHeader>
        <Box sx={{ maxWidth: 760 }}>
          <MissingFieldBox missing={missing('protocols')}>
            <MultiChoiceField<(typeof connectionTypes)[number]>
              size="small"
              disabled={!canManage}
              options={connectionTypes}
              getOptionLabel={(opt) => opt.label}
              getOptionKey={(opt) => opt.code}
              isOptionEqualToValue={(opt, val) => opt.code === val.code}
              value={selectedProtocols}
              onChange={(val) => handleProtocolsSelected(val.map((v) => v.code))}
              placeholder={t('workspace.connection.overview.addProtocol')}
              ariaLabel={t('workspace.connection.overview.protocols')}
            />
          </MissingFieldBox>
          <FieldRefusal message={refusals?.protocols} />
          <Box sx={{ mt: 1.5 }}>
            <ConnectionProtocolsTable
              protocols={protocols}
              connectionKey={connectionId}
              editable
              disabled={!canManage}
              onProtocolsChange={onProtocolsChange}
              flushRef={protocolsFlushRef}
            />
          </Box>
        </Box>
      </Box>

      {riskMode === 'derived' && derivationRows.length > 0 && (
        <Box>
          <SectionHeader>
            {t('workspace.connection.overview.riskDerivation', { count: derivedInterfaceCount })}
          </SectionHeader>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' }}>{t('workspace.connection.interfaces.interface')}</TableCell>
                <TableCell sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' }}>{t('workspace.connection.compliance.criticality')}</TableCell>
                <TableCell sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' }}>{t('workspace.connection.compliance.dataClass')}</TableCell>
                <TableCell sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' }}>{t('workspace.connection.compliance.effectivePii')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {derivationRows.map((row) => (
                <TableRow key={row.interface_id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/it/interfaces/${row.interface_reference || row.interface_id}`)}>
                  <TableCell sx={{ fontSize: 13 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography component="span" sx={{ fontSize: 12, fontFamily: "'JetBrains Mono Variable', monospace", color: 'kanap.text.secondary' }}>
                        {row.interface_reference || row.interface_code}
                      </Typography>
                      <Typography component="span" sx={{ fontSize: 13 }}>{row.interface_name}</Typography>
                      <Typography component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                        {row.environments.map((env) => environmentLabel((key) => t(`it:${key}`), env)).join(', ')}
                      </Typography>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ fontSize: 13 }}>
                    {CRITICALITIES.find((c) => c.code === row.interface_criticality)?.label || row.interface_criticality || '—'}
                  </TableCell>
                  <TableCell sx={{ fontSize: 13 }}>
                    {classificationCatalog?.dataClasses.find((item) => item.code === row.interface_data_class)?.label || row.interface_data_class || '—'}
                  </TableCell>
                  <TableCell sx={{ fontSize: 13 }}>{row.interface_contains_pii ? t('it:enums.yesNo.yes') : t('it:enums.yesNo.no')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      {later(<Box>
        <SectionHeader
          action={
            canLink ? (
              <Typography
                component="button"
                onClick={() => setLinkDialogOpen(true)}
                sx={{
                  fontSize: 12,
                  color: 'kanap.teal',
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.5,
                  px: 0,
                }}
              >
                <LinkIcon sx={{ fontSize: 14 }} />
                {t('workspace.connection.overview.linkExisting')}
              </Typography>
            ) : null
          }
        >
          {targetLinks && targetLinks.withheld === null && !interfaceLinks.failed
            ? t('workspace.connection.overview.linkedInterfaces', { count: targetLinks.interface_count })
            : t('pages.connections.columns.linkedInterfaces')}
        </SectionHeader>
        <ConnectionInterfaceLinksTable
          {...interfaceLinks}
          canManage={canManage}
          canUnlink={canUnlink}
          unlinkingLinkId={unlinkingLinkId}
          onUnlink={(linkId, bindingId) => { void handleUnlink(linkId, bindingId); }}
          onLink={() => setLinkDialogOpen(true)}
        />
        {unlinkError && (
          <Typography sx={{ fontSize: 12, color: 'error.main', mb: 0.5 }}>{unlinkError}</Typography>
        )}
      </Box>)}

      {later(<Box>
        <EntityKnowledgePanel entityType="connections" entityId={connectionId} canCreate={canManage} />
      </Box>)}

      <ConnectionLinkInterfacesDialog
        open={canLink && linkDialogOpen}
        connectionId={connectionId}
        onClose={() => setLinkDialogOpen(false)}
        onLinked={() => onLinkedInterfacesChanged()}
      />
    </Box>
  );
}
