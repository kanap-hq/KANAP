import React from 'react';
import { Box, IconButton, MenuItem, Select, TextField, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import KanapDialog from '../../../components/design/KanapDialog';
import { PropertyRow } from '../../../components/design/PropertyRow';
import { RelationsEmpty, RelationsSection } from '../../../components/workspace/RelationsTable';
import { DASH } from '../../../components/workspace/relations/helpers';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { parseAmount } from '../../contracts/contractForm';
import { COSTS_QUERY_KEY, type CostItem, type RecordCosts } from './costsTypes';

type Props = {
  kind: 'projects' | 'requests';
  id: string;
  data: RecordCosts;
  year: number;
  canWrite: boolean;
  /** The name of a value of the cost nature dimension, "Unclassified" without one. */
  natureName: (categoryId: string | null) => string;
  onError: (message: string | null) => void;
};

export function useCostItemsActions({ kind, id, data, onError }: Pick<Props, 'kind' | 'id' | 'data' | 'onError'>) {
  const { t } = useTranslation(['portfolio', 'common']);
  const queryClient = useQueryClient();
  const [editing, setEditing] = React.useState<CostItem | 'new' | null>(null);
  const base = `/portfolio/${kind}/${id}/costs/items`;
  // The dimension under its own name: an organisation may rename it.
  const natureLabel = data.nature_dimension?.name || t('portfolio:workspace.costs.items.columns.nature');

  const remove = async (item: CostItem) => {
    onError(null);
    try {
      await api.delete(`${base}/${item.id}`);
    } catch (error) {
      onError(getApiErrorMessage(error, t, t('portfolio:workspace.costs.writeFailed')));
    }
    await queryClient.invalidateQueries({ queryKey: COSTS_QUERY_KEY });
  };

  const dialogs = (
    <>
      {editing && (
        <CostItemDialog
          base={base}
          item={editing === 'new' ? null : editing}
          data={data}
          natureLabel={natureLabel}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await queryClient.invalidateQueries({ queryKey: COSTS_QUERY_KEY });
          }}
        />
      )}
    </>
  );
  return { editing, setEditing, remove, natureLabel, dialogs };
}

/**
 * The costs entered by hand, for the year shown: label, cost nature (when the organisation has the
 * dimension) and amount. A member of the costs adds, changes and deletes them; a delete needs no
 * question (a row inside the record, which affects nothing else).
 */
export default function CostItemsSection({ kind, id, data, year, canWrite, natureName, onError }: Props) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const { setEditing, remove, natureLabel, dialogs } = useCostItemsActions({ kind, id, data, onError });
  const withNature = !!data.nature_dimension;
  return (
    <RelationsSection
      title={t('portfolio:workspace.costs.items.title')}
      onAdd={canWrite ? () => setEditing('new') : undefined}
      addLabel={t('portfolio:workspace.costs.items.add')}
    >
      {data.items.length === 0 ? (
        <RelationsEmpty>{t('portfolio:workspace.costs.items.empty')}</RelationsEmpty>
      ) : (
        <table className="kanap-table">
          <thead>
            <tr>
              <th>{t('portfolio:workspace.costs.items.columns.label')}</th>
              {withNature && <th>{natureLabel}</th>}
              <th className="r">{t('portfolio:workspace.costs.items.columns.amount', { year })}</th>
              {canWrite && <th aria-hidden />}
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => {
              const entry = item.years.find((candidate) => candidate.year === year);
              return (
                <tr key={item.id}>
                  <td>{item.label}</td>
                  {withNature && <td>{natureName(item.category_id)}</td>}
                  <td className="r">{entry ? formatAmount(entry.amount, locale) : DASH}</td>
                  {canWrite && (
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      <IconButton size="small" aria-label={t('portfolio:workspace.costs.items.edit', { name: item.label })} onClick={() => setEditing(item)} sx={{ p: '2px', color: 'kanap.text.tertiary' }}>
                        <EditOutlinedIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton size="small" aria-label={t('portfolio:workspace.costs.items.delete', { name: item.label })} onClick={() => remove(item)} sx={{ p: '2px', color: 'kanap.text.tertiary' }}>
                        <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {dialogs}
    </RelationsSection>
  );
}

/**
 * A cost entered by hand: its label, its cost nature (a value of the dimension, or none) and its
 * amount per year: the years of the record, those it already holds, and the next ones added here
 * (E3-9). An emptied amount leaves the year out.
 */
function CostItemDialog({ base, item, data, natureLabel, onClose, onSaved }: {
  base: string;
  item: CostItem | null;
  data: RecordCosts;
  natureLabel: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const [label, setLabel] = React.useState(item?.label ?? '');
  const [categoryId, setCategoryId] = React.useState<string>(item?.category_id ?? '');
  const [amounts, setAmounts] = React.useState<Record<number, string>>(() => {
    const own = Object.fromEntries((item?.years ?? []).map((entry) => [entry.year, formatDecimal(entry.amount, locale, 2)]));
    return Object.fromEntries([...new Set([...data.years, ...Object.keys(own).map(Number)])].sort((a, b) => a - b).map((year) => [year, own[year] ?? '']));
  });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const years = Object.keys(amounts).map(Number).sort((a, b) => a - b);
  const nextYear = (years[years.length - 1] ?? new Date().getFullYear()) + 1;
  // The active values, and the item's own value when it was disabled since.
  const values = (data.nature_dimension?.values ?? []).filter((value) => value.status !== 'disabled' || value.id === item?.category_id);

  const save = async () => {
    setError(null);
    const body: Record<string, number> = {};
    for (const year of years) {
      const text = amounts[year].trim();
      if (!text) continue;
      const value = parseAmount(text, locale);
      if (value == null) {
        setError(t('errors:COST_AMOUNTS_INVALID'));
        return;
      }
      body[String(year)] = value;
    }
    const payload = { label: label.trim(), category_id: categoryId || null, amounts: body };
    setSaving(true);
    try {
      if (item) await api.patch(`${base}/${item.id}`, payload);
      else await api.post(base, payload);
      await onSaved();
    } catch (failure) {
      setError(getApiErrorMessage(failure, t, t('portfolio:workspace.costs.itemDialog.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KanapDialog
      open
      title={t(item ? 'portfolio:workspace.costs.itemDialog.titleEdit' : 'portfolio:workspace.costs.itemDialog.titleNew')}
      onClose={onClose}
      onSave={save}
      saveLoading={saving}
    >
      <PropertyRow label={t('portfolio:workspace.costs.itemDialog.label')} required>
        <TextField
          variant="standard"
          fullWidth
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder={t('portfolio:workspace.costs.itemDialog.labelPlaceholder')}
          inputProps={{ 'aria-label': t('portfolio:workspace.costs.itemDialog.label'), maxLength: 200 }}
        />
      </PropertyRow>
      {data.nature_dimension && (
        <PropertyRow label={natureLabel}>
          <Select
            variant="standard"
            fullWidth
            displayEmpty
            value={categoryId}
            onChange={(event) => setCategoryId(String(event.target.value))}
            SelectDisplayProps={{ 'aria-label': natureLabel } as React.HTMLAttributes<HTMLDivElement>}
          >
            <MenuItem value="">{t('portfolio:workspace.costs.rows.unclassified')}</MenuItem>
            {values.map((value) => <MenuItem key={value.id} value={value.id}>{value.name}</MenuItem>)}
          </Select>
        </PropertyRow>
      )}
      <PropertyRow label={t('portfolio:workspace.costs.itemDialog.amounts', { currency: data.currency })}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          {years.map((year) => (
            <Box key={year} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Typography sx={{ fontSize: 13, width: 48, fontVariantNumeric: 'tabular-nums' }}>{year}</Typography>
              <TextField
                variant="standard"
                value={amounts[year]}
                onChange={(event) => setAmounts((current) => ({ ...current, [year]: event.target.value }))}
                placeholder={t('portfolio:workspace.costs.itemDialog.amountPlaceholder')}
                inputProps={{ 'aria-label': t('portfolio:workspace.costs.itemDialog.amountOf', { year }), inputMode: 'decimal' }}
                sx={{ width: 160, '& input': { textAlign: 'right' } }}
              />
            </Box>
          ))}
          <Box>
            <Box
              component="button"
              type="button"
              onClick={() => setAmounts((current) => ({ ...current, [nextYear]: '' }))}
              sx={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: 'kanap.teal', '&:hover': { textDecoration: 'underline' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}
            >
              {t('portfolio:workspace.costs.itemDialog.addYear', { year: nextYear })}
            </Box>
          </Box>
        </Box>
      </PropertyRow>
      {error && <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger', mt: 1.5 }}>{error}</Typography>}
    </KanapDialog>
  );
}
