import React from 'react';
import { Box, Link, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../components/design';
import { RelationRef } from '../../../components/workspace/RelationsTable';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../utils/interfaceLegType';

export type CompanyRemovalCompany = { id: string; name: string };

/** What deleting an item takes with it, counted by the server (an interface, a deployment or a binding). */
export type InterfaceDeletionContents = Partial<Record<
  'legs' | 'bindings' | 'mappings' | 'dependencies' | 'links' | 'attachments' | 'specification' | 'document_links' | 'connection_links'
  | 'server_assignments',
  number
>>;

/** A deployment as the thread names it: its id, application and the pieces of its label. */
export type CompanyRemovalDeployment = DeploymentLabelPieces & { id: string; application_id: string };

export type CompanyRemovalItem = {
  type: 'interface' | 'deployment' | 'binding' | 'interface_instance';
  action: 'remove_companies' | 'delete';
  id: string;
  /** An interface's reference; a binding's or an interface instance's, that of its interface; null for a deployment. */
  reference: string | null;
  /** An interface's name; a binding's or an interface instance's, that of its interface; a deployment's label in English (the screen writes its own). */
  name: string;
  /** The companies the item loses (for a deletion: the last ones of its restriction or set). */
  companies: CompanyRemovalCompany[];
  contents?: InterfaceDeletionContents;
  /** A deployment item's deployment; a binding item's, the deployment that would break the rule. */
  deployment?: CompanyRemovalDeployment;
  binding?: { interface_id: string; environment: string; leg_type: string; order_index: number; side: 'source' | 'target' };
  /**
   * An interface instance item: its interface, its attachment, its name and the companies its restriction keeps; one
   * without a name among several of its attachment, the deployments at the ends of its route.
   */
  interface_instance?: { interface_id: string; environment: string; name: string | null; kept: CompanyRemovalCompany[]; path?: InstancePath };
};

/** The deployments at the ends of an instance's route. */
export type InstancePath = { source: CompanyRemovalDeployment; target: CompanyRemovalDeployment };

/** What the removal changes without taking it along: steps left without a binding, flows that lose their interface. */
export type CompanyRemovalEffects = {
  unbound_steps: Array<{
    interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number;
    interface_instance_id?: string | null;
    /** Sent only when the interface has several instances in the attachment. */
    interface_instance_name?: string | null;
    /** Sent only for an instance without a name among several of the attachment. */
    interface_instance_path?: InstancePath;
  }>;
  unlinked_connections: Array<{ id: string; reference: string | null; name: string }>;
};

/** What removing companies takes with it ("the thread"), as the server answers. */
export type CompanyRemoval = {
  companies: CompanyRemovalCompany[];
  items: CompanyRemovalItem[];
  blockers: Array<{ code: string; resource: string | null; level: string | null; item_ids: string[] }>;
  effects?: CompanyRemovalEffects;
  fingerprint: string | null;
};

/** The codes of a write that did not run because of its thread, from any of its three entry points. */
const REMOVAL_CODE = /^(APPLICATION|DEPLOYMENT|INTERFACE)_COMPANY_REMOVAL_(HAS_EFFECTS|CHANGED|FORBIDDEN|BLOCKED)$/;

/**
 * The thread a refused write answers with (409, or 403 for a person who may not run it), with
 * whether it moved since it was shown (`…_CHANGED`); null for any other failure.
 */
export function companyRemovalOf(error: unknown): { removal: CompanyRemoval; changed: boolean } | null {
  const data = (error as { response?: { data?: { code?: string; removal?: CompanyRemoval } } })?.response?.data;
  const match = REMOVAL_CODE.exec(data?.code ?? '');
  if (!match || !data?.removal) return null;
  return { removal: data.removal, changed: match[2] === 'CHANGED' };
}

const interfaceHref = (reference: string | null, id: string, tab?: 'environments') => `/it/interfaces/${reference || id}${tab ? `/${tab}` : ''}`;

/**
 * The kinds of item a removal may take along, in the order the window lists them. A kind joins by
 * its entry: where its fiche is and the words of its sections (`it:workspace.application.removal.<kind>`).
 */
const ITEM_KINDS: Record<CompanyRemovalItem['type'], { href: (item: CompanyRemovalItem) => string }> = {
  interface: { href: (item) => interfaceHref(item.reference, item.id) },
  interface_instance: { href: (item) => interfaceHref(item.reference, item.interface_instance?.interface_id ?? '', 'environments') },
  deployment: { href: (item) => `/it/applications/${item.deployment?.application_id ?? ''}/deployments` },
  binding: { href: (item) => interfaceHref(item.reference, item.binding?.interface_id ?? item.id, 'environments') },
};

/** The sentence of each blocker, by its code; an unknown code reads through the common refusal fallback. */
const BLOCKER_KEYS: Record<string, string> = {
  INTERFACE_DELETE_ADMIN_REQUIRED: 'blocked',
  DEPLOYMENT_SERVERS_MEMBER_REQUIRED: 'blockedServers',
  DEPLOYMENT_SET_TAKEN: 'blockedSetTaken',
  INTERFACE_INSTANCE_RESTRICTION_EMPTIED: 'blockedInstanceEmptied',
  INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE: 'blockedInstanceScope',
};

const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const tertiarySx = { color: 'kanap.text.tertiary' } as const;

/**
 * The window of a company removed (from an application, a deployment or an interface's restriction)
 * that changes other records: it names what the removal restricts and what it deletes with its
 * content, what it leaves without a binding, and confirms with the fingerprint of what it shows. A
 * removal the person may not run (blockers) lists the same and offers no confirmation. `changed`:
 * the thread moved since it was shown.
 */
export default function ApplicationCompanyRemovalDialog({
  removal,
  changed,
  working,
  onConfirm,
  onCancel,
}: {
  removal: CompanyRemoval;
  changed: boolean;
  working: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const blocked = removal.blockers.length > 0;
  const hasDeletion = removal.items.some((item) => item.action === 'delete');
  const base = 'workspace.application.removal';
  const contentsText = (item: CompanyRemovalItem) => Object.entries(item.contents ?? {})
    .filter(([, total]) => Number(total) > 0)
    .map(([kind, total]) => t(`${base}.contents.${kind}`, { count: Number(total) }))
    .join(', ');
  const companiesText = (item: CompanyRemovalItem) => item.companies.map((company) => company.name).join(', ');
  const stepText = (step: { environment: string; leg_type: string }) => `${environmentLabel(t, step.environment)} · ${legTypeLabel(t, step.leg_type)}`;
  // An instance by its name, else by the deployments at the ends of its route (empty when neither is sent).
  const instanceText = (name: string | null | undefined, path: InstancePath | undefined) => name
    || (path ? `${deploymentLabelFull(t, path.source)} → ${deploymentLabelFull(t, path.target)}` : '');
  // What follows an item's name: the companies it loses, or what goes with its deletion; a binding names its step and deployment,
  // an interface instance its attachment and name before, and what its restriction keeps after.
  const detail = (item: CompanyRemovalItem) => {
    const pieces: string[] = [];
    const instance = item.type === 'interface_instance' ? item.interface_instance : undefined;
    if (instance) pieces.push(environmentLabel(t, instance.environment), instanceText(instance.name, instance.path));
    if (item.type === 'binding' && item.binding) pieces.push(stepText(item.binding));
    if (item.type === 'binding' && item.deployment) pieces.push(deploymentLabelFull(t, item.deployment));
    if (item.action === 'delete') pieces.push(contentsText(item));
    else pieces.push(companiesText(item));
    if (instance?.kept.length) pieces.push(t(`${base}.interface_instance.kept`, { companies: instance.kept.map((company) => company.name).join(', ') }));
    return pieces.filter(Boolean).map((piece) => ` · ${piece}`).join('');
  };
  const itemName = (item: CompanyRemovalItem) => (item.type === 'deployment' && item.deployment ? deploymentLabelFull(t, item.deployment) : item.name);
  const blockerTexts = Array.from(new Set(removal.blockers.map((blocker) => (BLOCKER_KEYS[blocker.code]
    ? t(`${base}.${BLOCKER_KEYS[blocker.code]}`)
    : getApiErrorMessage({ response: { data: { code: blocker.code } } }, t, t(`${base}.blockedOther`))))));
  const unboundSteps = removal.effects?.unbound_steps ?? [];
  const unlinkedConnections = removal.effects?.unlinked_connections ?? [];

  return (
    <KanapDialog
      open
      title={t(`${base}.title`, { companies: removal.companies.map((company) => company.name).join(', ') })}
      onClose={onCancel}
      onSave={onConfirm}
      saveLabel={t('common:buttons.remove')}
      saveVariant={hasDeletion ? 'action-danger' : 'action-primary'}
      saveLoading={working}
      showSave={!blocked}
      cancelLabel={blocked ? t('common:buttons.close') : undefined}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {changed && <Typography role="status" sx={{ fontSize: 13 }}>{t(`${base}.changed`)}</Typography>}
        {blockerTexts.map((text) => <Typography key={text} role="alert" sx={{ fontSize: 13 }}>{text}</Typography>)}
        {(Object.keys(ITEM_KINDS) as Array<CompanyRemovalItem['type']>).flatMap((kind) => (
          (['remove_companies', 'delete'] as const).map((action) => {
            const items = removal.items.filter((item) => item.type === kind && item.action === action);
            if (items.length === 0) return null;
            return (
              <Box key={`${kind}-${action}`}>
                <Typography sx={{ fontSize: 13, fontWeight: 500, mb: 0.5 }}>{t(`${base}.${kind}.${action}`, { count: items.length })}</Typography>
                <Box component="ul" sx={listSx}>
                  {items.map((item) => (
                    <li key={item.id}>
                      {item.reference && <><RelationRef>{item.reference}</RelationRef>{' '}</>}
                      <Link component={RouterLink} to={ITEM_KINDS[kind].href(item)} underline="hover">{itemName(item)}</Link>
                      <Box component="span" sx={tertiarySx}>{detail(item)}</Box>
                    </li>
                  ))}
                </Box>
              </Box>
            );
          })
        ))}
        {unboundSteps.length > 0 && (
          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 500, mb: 0.5 }}>{t(`${base}.effects.unboundSteps`, { count: unboundSteps.length })}</Typography>
            <Box component="ul" sx={listSx}>
              {unboundSteps.map((step) => (
                <li key={`${step.interface_id}-${step.interface_instance_id ?? ''}-${step.environment}-${step.order_index}`}>
                  {step.reference && <><RelationRef>{step.reference}</RelationRef>{' '}</>}
                  <Link component={RouterLink} to={interfaceHref(step.reference, step.interface_id, 'environments')} underline="hover">{step.name}</Link>
                  <Box component="span" sx={tertiarySx}>{[stepText(step), instanceText(step.interface_instance_name, step.interface_instance_path)].filter(Boolean).map((piece) => ` · ${piece}`).join('')}</Box>
                </li>
              ))}
            </Box>
          </Box>
        )}
        {unlinkedConnections.length > 0 && (
          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 500, mb: 0.5 }}>{t(`${base}.effects.unlinkedConnections`, { count: unlinkedConnections.length })}</Typography>
            <Box component="ul" sx={listSx}>
              {unlinkedConnections.map((connection) => (
                <li key={connection.id}>
                  {connection.reference && <><RelationRef>{connection.reference}</RelationRef>{' '}</>}
                  <Link component={RouterLink} to={`/it/connections/${connection.reference || connection.id}`} underline="hover">{connection.name}</Link>
                </li>
              ))}
            </Box>
          </Box>
        )}
      </Box>
    </KanapDialog>
  );
}
