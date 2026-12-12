import React from 'react';
import { Box, Link, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../components/design';
import { RelationRef } from '../../../components/workspace/RelationsTable';

export type CompanyRemovalCompany = { id: string; name: string };

/** What deleting an interface takes with it, counted by the server. */
export type InterfaceDeletionContents = Partial<Record<
  'legs' | 'bindings' | 'mappings' | 'dependencies' | 'links' | 'attachments' | 'specification' | 'document_links' | 'connection_links',
  number
>>;

export type CompanyRemovalItem = {
  type: 'interface';
  action: 'remove_companies' | 'delete';
  id: string;
  reference: string | null;
  name: string;
  /** The companies the item loses (for a deletion: the last ones of its restriction). */
  companies: CompanyRemovalCompany[];
  contents?: InterfaceDeletionContents;
};

/** What removing companies from an application takes with it ("the thread"), as the server answers. */
export type CompanyRemoval = {
  companies: CompanyRemovalCompany[];
  items: CompanyRemovalItem[];
  blockers: Array<{ code: string; resource: string; level: string; item_ids: string[] }>;
  fingerprint: string | null;
};

/**
 * The kinds of item a removal may take along, in the order the window lists them. A kind joins by
 * its entry: where its fiche is and the words of its sections (`it:workspace.application.removal.<kind>`).
 */
const ITEM_KINDS: Record<CompanyRemovalItem['type'], { href: (item: CompanyRemovalItem) => string }> = {
  interface: { href: (item) => `/it/interfaces/${item.reference || item.id}/overview` },
};

/**
 * The window of a company removed from an application that changes other records: it names what
 * the removal restricts and what it deletes with its content, and confirms with the fingerprint of
 * what it shows. A removal the person may not run (blockers) lists the same and offers no
 * confirmation. `changed`: the thread moved since it was shown.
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
        {blocked && <Typography role="alert" sx={{ fontSize: 13 }}>{t(`${base}.blocked`)}</Typography>}
        {(Object.keys(ITEM_KINDS) as Array<CompanyRemovalItem['type']>).flatMap((kind) => (
          (['remove_companies', 'delete'] as const).map((action) => {
            const items = removal.items.filter((item) => item.type === kind && item.action === action);
            if (items.length === 0) return null;
            return (
              <Box key={`${kind}-${action}`}>
                <Typography sx={{ fontSize: 13, fontWeight: 500, mb: 0.5 }}>{t(`${base}.${kind}.${action}`, { count: items.length })}</Typography>
                <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 13 }}>
                  {items.map((item) => (
                    <li key={item.id}>
                      {item.reference && <><RelationRef>{item.reference}</RelationRef>{' '}</>}
                      <Link component={RouterLink} to={ITEM_KINDS[kind].href(item)} underline="hover">{item.name}</Link>
                      <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>
                        {action === 'delete' ? (contentsText(item) ? ` · ${contentsText(item)}` : '') : ` · ${item.companies.map((company) => company.name).join(', ')}`}
                      </Box>
                    </li>
                  ))}
                </Box>
              </Box>
            );
          })
        ))}
      </Box>
    </KanapDialog>
  );
}
