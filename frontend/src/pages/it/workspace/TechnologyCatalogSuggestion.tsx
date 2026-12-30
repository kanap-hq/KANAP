import { useRef, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import api from '../../../api';
import { useNotify } from '../../../components/notify/NotifyProvider';
import InfoHint from '../../../components/workspace/InfoHint';
import RelationAddPicker, { type RelationOption } from '../../../components/workspace/RelationAddPicker';
import { useFeatures } from '../../../config/FeaturesContext';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { softwarePath } from '../../../utils/softwareKind';
import { editorBeside, searchKnownProducts, type CloseProduct, type KnownProduct, type KnownProductChoice, type ProductRecord } from '../components/knownProducts';
import { invalidateTechnologyLinks } from '../components/technologyLinkQueries';
import CloseProducts from './CloseProducts';

const NONE: ReadonlySet<string> = new Set();

/** The known products, searched by name or publisher. One the workspace has on another record opens it: one software is one record. */
function ProductPicker({ anchorEl, recordId, onPick, onClose }: { anchorEl: HTMLElement; recordId: string; onPick: (product: KnownProduct) => void; onClose: () => void }) {
  const { t } = useTranslation('it');
  const navigate = useNavigate();
  const choices = useRef(new Map<string, KnownProductChoice>());
  const search = async (q: string, signal?: AbortSignal): Promise<RelationOption[]> => (await searchKnownProducts({ q, record: recordId }, signal)).map((choice) => {
    const id = JSON.stringify(choice.target);
    choices.current.set(id, choice);
    return { id, label: choice.name, ref: choice.record?.reference, hint: editorBeside(choice.name, choice.editor) };
  });
  return (
    <RelationAddPicker
      anchorEl={anchorEl}
      searchKey={`technology-known-products-${recordId}`}
      search={search}
      excludeIds={NONE}
      emptyList={<Typography sx={{ px: 1, py: 1.25, fontSize: 13, color: 'kanap.text.secondary' }}>{t('applicationSoftware.pickerHint')}</Typography>}
      placeholder={t('applicationSoftware.search')}
      ariaLabel={t('applicationSoftware.search')}
      onPick={({ id }) => {
        const choice = choices.current.get(id);
        if (choice?.record) navigate(softwarePath(choice.record.kind, choice.record.reference));
        else if (choice) onPick(choice);
      }}
      onClose={onClose}
    />
  );
}

/**
 * The product a hand-typed technology or utility is: asked when the server recognises it, chosen among the closest
 * ones or by a search otherwise. Until it has one, no vulnerability is looked for, and a quiet line says so. Linking
 * completes the record, which keeps its name. Nothing for a reader, on a retired technology, and beyond the entry
 * proposed, on one that has its identifiers. An entry of the catalog under whose name nothing is published says so.
 */
export default function TechnologyCatalogSuggestion({ technology, canManage, onAttached, onError, base = '/technologies', quiet = false }: {
  technology: {
    id: string; name: string; editor?: string | null; catalog_key?: string | null; lifecycle?: string;
    cpe_products?: readonly unknown[] | null; cve_names?: readonly unknown[] | null;
  };
  canManage: boolean;
  onAttached: () => Promise<void>;
  onError: (message: string) => void;
  /** Where the record is written. */
  base?: '/technologies' | '/utilities';
  /** Away from its vulnerabilities: what is clear is asked, and the closest products are left to the search. */
  quiet?: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { config } = useFeatures();
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const named = !!technology.cpe_products?.length || !!technology.cve_names?.length;
  const identified = !!technology.catalog_key || named;
  const looksFor = config.features.vulnerabilityFeed === true;
  const enabled = canManage && !technology.catalog_key && technology.lifecycle !== 'retired';
  // An entry of the catalog without identifiers: nothing is published under its name, or a person took them off.
  const checked = !quiet && !!technology.catalog_key && !named && looksFor && technology.lifecycle !== 'retired';
  const query = useQuery({
    // A rename, a new publisher or an identifier given or removed asks again.
    queryKey: ['technology-catalog-suggestion', technology.id, technology.name, technology.editor ?? null, identified, named],
    queryFn: async () => (await api.get<{ suggestion: (KnownProduct & { vulnerabilities?: number; by_package?: boolean }) | null; close?: CloseProduct[]; nothing_published?: boolean }>(`/technologies/${technology.id}/catalog-suggestion`)).data,
    enabled: enabled || checked,
  });
  const suggestion = enabled ? query.data?.suggestion ?? null : null;
  const unlinked = (enabled && !identified || canManage && checked) && query.isSuccess && looksFor;
  if (checked && query.data?.nothing_published) {
    return <Typography data-testid="technology-nothing-published" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('workspace.technology.suggestion.nothingPublished')}</Typography>;
  }
  if (!suggestion && !unlinked) return null;
  const close = suggestion || quiet ? [] : query.data?.close ?? [];

  const run = async (write: () => Promise<void>) => {
    setBusy(true);
    try {
      await write();
      await onAttached();
      await invalidateTechnologyLinks(queryClient);
    } catch (err) {
      onError(getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
    } finally {
      setBusy(false);
    }
  };
  const link = ({ target, name }: KnownProduct) => run(async () => {
    const { data } = await api.post<{ technology: ProductRecord }>(`/technologies/${technology.id}/catalog-link`, { target, language: locale });
    notify({
      message: t('workspace.technology.suggestion.linked', { name }),
      // A published name is taken back whole; an entry of the catalog brought its versions and its dates.
      ...(target.kind === 'cve_name' ? {
        undo: () => run(async () => { await api.patch(`${data.technology.kind === 'utility' ? '/utilities' : '/technologies'}/${technology.id}`, { cve_names: [], ...(technology.editor ? {} : { editor: null }) }); }),
      } : {}),
    });
  });

  /** One of the closest: an entry of the catalog is linked, with its versions; another brings its identifiers, taken back whole, as does any on a record that has its entry. */
  const choose = (product: CloseProduct) => (product.catalog_key && !technology.catalog_key ? link({ target: { kind: 'catalog', key: product.catalog_key }, name: product.name, editor: product.editor }) : run(async () => {
    const editor = !technology.editor && product.editor ? product.editor : null;
    await api.patch(`${base}/${technology.id}`, { cpe_products: product.cpe_products, cve_names: product.cve_names, ...(editor ? { editor } : {}) });
    notify({
      message: t('workspace.technology.suggestion.linked', { name: product.name }),
      undo: () => run(async () => { await api.patch(`${base}/${technology.id}`, { cpe_products: [], cve_names: [], ...(editor ? { editor: null } : {}) }); }),
    });
  }));
  // The search links a record to its entry: one that has it chooses among the closest, or types its identifiers.
  const another = technology.catalog_key ? null : (
    <Button variant="action" size="small" onClick={(event) => setPicker(event.currentTarget)} disabled={busy}>
      {t('workspace.technology.suggestion.other')}
    </Button>
  );

  return (
    <>
      {suggestion ? (
        <Box
          data-testid="technology-catalog-suggestion"
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1.5,
            px: 1.5,
            py: 1.25,
            border: 1,
            borderColor: 'kanap.border.default',
            borderRadius: '8px',
            bgcolor: 'kanap.bg.drawer',
          }}
        >
          <AutoAwesomeOutlinedIcon aria-hidden sx={{ fontSize: 18, color: 'kanap.text.secondary', flexShrink: 0 }} />
          <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Typography sx={{ minWidth: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.4, color: 'kanap.text.primary', overflowWrap: 'anywhere' }}>
                {editorBeside(suggestion.name, suggestion.editor)
                  ? t('applicationSoftware.question', { name: suggestion.name, editor: suggestion.editor })
                  : t('applicationSoftware.questionNameOnly', { name: suggestion.name })}
              </Typography>
              <InfoHint text={t('workspace.technology.suggestion.hint')} />
            </Box>
            {!identified && looksFor && suggestion.vulnerabilities !== undefined && (
              <Typography data-testid="technology-suggestion-published" sx={{ fontSize: 12, lineHeight: 1.4, color: 'kanap.text.tertiary' }}>
                {suggestion.vulnerabilities > 0 ? t('workspace.technology.suggestion.published', { count: suggestion.vulnerabilities }) : t('workspace.technology.suggestion.publishedNone')}
                {suggestion.by_package && ` · ${t('workspace.technology.suggestion.byPackage')}`}
              </Typography>
            )}
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button variant="action-primary" size="small" onClick={() => void link(suggestion)} disabled={busy}>
              {t('workspace.technology.suggestion.yes')}
            </Button>
            {!identified && another}
          </Box>
        </Box>
      ) : close.length > 0 ? (
        <CloseProducts products={close} busy={busy} onChoose={(product) => void choose(product)}>{another}</CloseProducts>
      ) : technology.catalog_key ? null : (
        <Box data-testid="technology-no-product" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 0.75 }}>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(quiet ? 'workspace.technology.suggestion.none' : 'workspace.technology.suggestion.noneClose')}</Typography>
          <Button variant="text" size="small" onClick={(event) => setPicker(event.currentTarget)} disabled={busy} sx={{ fontSize: 13, minWidth: 0, px: 1 }}>
            {t('workspace.technology.suggestion.choose')}
          </Button>
        </Box>
      )}
      {picker && (
        <ProductPicker anchorEl={picker} recordId={technology.id} onClose={() => setPicker(null)} onPick={(product) => { setPicker(null); void link(product); }} />
      )}
    </>
  );
}
