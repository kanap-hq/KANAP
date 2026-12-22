import React from 'react';
import { Box, IconButton, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import Close from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { directJobs, legCards } from '../interface-flow/directGroups';
import ConfigurationChoice, { type Suggestion } from './ConfigurationChoice';
import { CompanyScope } from './InstanceEditDialog';
import { candidates, ends, form, initialDraft, outside, suggest, ui, type Draft } from './model';
import { Choice, Deployment, StatusField, TextValue } from './TreatmentFields';
import type { DiagramData, Submit, Treatment } from './types';
import { deploymentText, stepLabel } from './labels';

export default function AddInstanceDialog({
  data,
  onSave,
  onClose,
  saving,
}: {
  data: DiagramData;
  onSave: Submit;
  onClose: () => void;
  saving: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const statuses = offeredCatalogOptions(byField.lifecycleStatus ?? []);
  const [environment, setEnvironment] = React.useState('prod');
  const [initial, setStatus] = React.useState('');
  const status = initial || (statuses.find((s) => s.code === 'active') ?? statuses[0])?.code || '';
  const [expanded, expand] = React.useState(false);
  const [name, setName] = React.useState('');
  const [companies, setCompanies] = React.useState<string[]>([]);
  const [draft, setDraft] = React.useState(() => initialDraft(data, environment, []));
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [upstream, setUpstream] = React.useState<Record<string, string>>({});
  const scope = draft.filter((r) => r.excluded).map((r) => ({ leg_id: r.leg.id, excluded: true }));
  const available = draft.filter((r) => {
    if (r.excluded) return false;
    if (r.leg.leg_type !== 'transform') return true;
    const owners = data.deliveries.filter((d) => d.step_leg_ids.includes(r.leg.id));
    return !owners.length || owners.some((d) => !scope.some((x) => x.leg_id === d.output_leg_id));
  });
  const applied = available.filter((r) => r.source && r.target);
  const update = (row: Draft, change: Partial<Draft>) => setDraft(draft.map((r) => (r === row ? { ...r, ...change } : r)));
  const labels = (r: Draft, side?: 'source' | 'target') =>
    side === 'source' && r.leg.leg_type === 'direct' ? r.leg.source_name ?? '' : [
      stepLabel(r.leg) || legTypeLabel(t, r.leg.leg_type),
      side === 'source' || r.leg.leg_type === 'extract' ? r.leg.source_name : r.leg.target_name,
    ]
      .filter(Boolean)
      .join(' · ');
  const nameOf = (id: string) => {
    const d = data.deployments.find((d) => d.id === id);
    return d ? deploymentText(t, d.application_name, d) : '';
  };
  const repeats = (r: Draft) => draft.filter((d) => d.leg.id === r.leg.id);
  // Direct transfers share one field per source application and one per destination card.
  const cardOf = (r: Draft, side: 'source' | 'target') => legCards(r.leg)[side] + (side === 'target' ? '\n' + (r.twin ?? '') : '');
  const sharing = (r: Draft, side: 'source' | 'target') => r.leg.leg_type !== 'direct' ? [r]
    : draft.filter((d) => d.leg.leg_type === 'direct' && cardOf(d, side) === cardOf(r, side));
  const clusters = (rows: Draft[]) => {
    const byKey = new Map(rows.filter((r) => r.leg.leg_type === 'direct').map((r) => [String(r.key), r]));
    return directJobs([...byKey].map(([id, r]) => ({ id, source: cardOf(r, 'source'), target: cardOf(r, 'target'), job: '', runner: '' })))
      .map((job) => {
        const first = (card: { ids: string[] }) => byKey.get(card.ids[0])!;
        return { rows: job.ids.map((id) => byKey.get(id)!), sources: job.inputs.map(first), targets: job.boxes.flatMap((b) => b.outputs).map(first) };
      });
  };
  const change = (r: Draft, side: 'source' | 'target', v: string) => {
    const rows = sharing(r, side);
    if (v === outside) return setDraft(draft.map((d) => (rows.includes(d) ? { ...d, excluded: true } : d)));
    const restored = rows.every((d) => d.excluded);
    let next = draft.map((d) => (rows.includes(d) ? { ...d, [side]: v, excluded: restored ? false : d.excluded } : d));
    // The other end of a direct transfer follows: suggested with the first choice, emptied when nothing uses it any more.
    // A destination left to complete stays so when only the shared source changes.
    if (r.leg.leg_type === 'direct' && multiple && (!v || !r[side] || rows.length === 1)) {
      const peer = side === 'source' ? 'target' : 'source';
      for (const row of rows) {
        const keys = new Set(sharing(row, peer).map((d) => d.key));
        const card = next.filter((d) => keys.has(d.key));
        if (v ? card[0][peer] : card.some((d) => !d.excluded && d[side])) continue;
        const value = v ? suggest(ends(data, row.leg, peer, environment, companies), environment) : '';
        next = next.map((d) => (keys.has(d.key) ? { ...d, [peer]: value } : d));
      }
    }
    setDraft(next);
  };
  const dependencies = (r: Draft) => {
    const delivery = data.deliveries.find((d) => d.output_leg_id === r.leg.id && d.route !== 'direct');
    return delivery ? [...delivery.input_leg_ids, ...delivery.step_leg_ids] : [];
  };
  const save = (picked: Map<number, Treatment>) => {
    const sources = applied.flatMap((r, i) =>
      dependencies(r).flatMap((id) => {
        const j = applied.findIndex((a) => a.leg.id === id && String(a.key) === upstream[r.key + id]);
        return j < 0 ? [] : [{ output_binding_id: 'new:' + i, upstream_binding_id: 'new:' + j }];
      }),
    );
    onSave(
      {
        operation: 'create_instance',
        interface_id: data.id,
        environment,
        name: name.trim() || null,
        company_ids: companies,
        lifecycle: status,
        bindings: applied.map((r) => {
          const owner = picked.get(r.key);
          const initial = { interface_leg_id: r.leg.id, status: r.status || status };
          if (owner)
            return {
              ...initial,
              ...(owner.shared_config_id
                ? { shared_config_id: owner.shared_config_id }
                : { source_binding_id: owner.source_binding_id }),
            };
          return {
            ...initial,
            source_instance_id: r.source,
            target_instance_id: r.target,
            ...(r.job.trim() && { env_job_name: r.job.trim() }),
          };
        }),
      },
      sources,
      undefined,
      scope.length ? scope : undefined,
    );
  };
  const proceed = () => {
    const choices = applied
      .map((r) => ({ key: r.key, title: labels(r), options: candidates(data, r.leg, r.source, r.target) }))
      .filter((s) => s.options.length);
    if (choices.length) setSuggestions(choices);
    else save(new Map());
  };
  // Common relay positions share one control. The exception controls below can split them.
  const relays = new Map<string, { row: Draft; side: 'source' | 'target' }[]>();
  for (const row of available)
    for (const side of ['source', 'target'] as const) {
      if (row.leg[side === 'source' ? 'from_role' : 'to_role'] !== 'middleware') continue;
      const key = row.leg[side].join(',');
      const group = relays.get(key) ?? [];
      group.push({ row, side });
      relays.set(key, group);
    }
  const multiple = data.deliveries.length > 1;
  // A side that shows several transfers names each of them: three sources to one destination too.
  const several = (side: 'source' | 'target') => multiple
    || new Set(available.filter((r) => r.leg[side === 'source' ? 'from_role' : 'to_role'] !== 'middleware').map((r) => r.leg.id)).size > 1;
  const field = (r: Draft, side: 'source' | 'target') => {
    const rows = sharing(r, side);
    const excluded = rows.every((d) => d.excluded);
    const single = rows.every((d) => repeats(d).length === 1);
    const append =
      !excluded && rows.includes(repeats(r).slice(-1)[0]) && (side === 'target' || r.leg.leg_type === 'extract');
    const label = several(side) ? [t(form + side), labels(r, side)].join(' · ') : t(form + side);
    const appendLabel = t(form + (side === 'target' ? 'addTarget' : 'addSource'));
    return (
      <Stack key={r.key + side} spacing={0.5}>
        <Stack direction="row" alignItems="end" gap={0.5}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Deployment
              label={label}
              options={ends(data, r.leg, side, environment, companies)}
              value={excluded ? outside : r[side]}
              allowExclusion={single && (multiple || r.leg.leg_type !== 'direct')}
              onChange={(v) => change(r, side, v)}
              optional={r.leg.leg_type !== 'direct' || multiple}
            />
          </Box>
          {!single && (side === 'target' || r.leg.leg_type !== 'direct') && (
            <IconButton aria-label={t('common:buttons.remove')} onClick={() => setDraft(draft.filter((d) => !rows.includes(d)))}>
              <Close fontSize="small" />
            </IconButton>
          )}
          {append && (
            <TextTooltip asChild title={appendLabel}>
              <IconButton
                size="small"
                aria-label={appendLabel}
                onClick={() => {
                  const at = draft.indexOf(rows[rows.length - 1]) + 1;
                  const key = Math.max(...draft.map((d) => d.key)) + 1;
                  const twins = rows.filter((d) => !d.excluded)
                    .map((d, i) => ({ ...d, key: key + i, twin: key, [side]: '', job: '', status: '' }));
                  setDraft([...draft.slice(0, at), ...twins, ...draft.slice(at)]);
                }}
              >
                <Add fontSize="small" />
              </IconButton>
            </TextTooltip>
          )}
        </Stack>
        {!r.excluded &&
          side === 'target' &&
          dependencies(r).map((id) => {
            const items = applied.filter((d) => d.leg.id === id);
            return items.length < 2 ? null : (
              <Choice
                key={id}
                label={t(form + 'fedBy')}
                value={upstream[r.key + id] ?? ''}
                empty={t(form + 'later')}
                options={items.map((a, i) => ({ id: String(a.key), name: a.job || nameOf(a.source) + ' · ' + (i + 1) }))}
                onChange={(v) => setUpstream({ ...upstream, [r.key + id]: v })}
              />
            );
          })}
      </Stack>
    );
  };
  const jobs = clusters(available).filter(({ rows }) => rows.length > 1);
  // A deployment chosen must serve a complete transfer; the other transfers of its card may wait.
  const incompleteDirect = available.some((r) => r.leg.leg_type === 'direct' && (['source', 'target'] as const).some((side) =>
    r[side] && !sharing(r, side).some((d) => applied.includes(d))));
  return (
    <>
      <KanapDialog
        open={!suggestions.length}
        title={t(ui + 'add')}
        onClose={() => !saving && onClose()}
        onSave={proceed}
        saveLabel={t(relays.size ? 'common:buttons.continue' : 'common:buttons.add')}
        saveLoading={saving}
        saveDisabled={!applied.length || !status || incompleteDirect}
      >
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1.5} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
            <Choice
              label={t(ui + 'attachment')}
              value={environment}
              options={APPLICATION_ENVIRONMENTS.map((e) => ({ id: e.value, name: t(e.labelKey) }))}
              onChange={(v) => {
                setEnvironment(v);
                setDraft(
                  initialDraft(data, v, companies).map((r) => ({
                    ...r,
                    excluded: scope.some((x) => x.leg_id === r.leg.id),
                  })),
                );
                setUpstream({});
              }}
            />
            <StatusField label={t(form + 'initial')} value={status} onChange={setStatus} />
          </Stack>
          {clusters(draft).map(({ rows, sources, targets }) => (
            <Stack key={rows[0].key} spacing={1}>
              {sources.map((r) => field(r, 'source'))}
              {targets.map((r) => field(r, 'target'))}
            </Stack>
          ))}
          {draft.filter((r) => r.leg.leg_type === 'extract').map((r) => field(r, 'source'))}
          {[...relays].map(([key, group]) => {
            const { row, side } = group[0];
            const same = group.every((g) => g.row[g.side] === row[side]);
            return (
              <Deployment
                key={key}
                label={t(form + 'relay')}
                options={ends(data, row.leg, side, environment)}
                value={same ? row[side] : ''}
                onChange={(v) =>
                  setDraft(
                    draft.map((r) => ({
                      ...r,
                      ...Object.fromEntries(group.filter((g) => g.row === r).map((g) => [g.side, v])),
                    })),
                  )
                }
              />
            );
          })}
          {draft.filter((r) => r.leg.leg_type === 'load').map((r) => field(r, 'target'))}
          <Box component="details" open={expanded} onToggle={(e) => expand((e.target as HTMLDetailsElement).open)}>
            <Box component="summary" sx={{ cursor: 'pointer', color: 'kanap.teal', fontSize: 13 }}>
              {t(form + 'exceptions')}
            </Box>
            <Stack spacing={1.5} sx={{ pt: 1 }}>
              <TextValue label={t('common.name')} value={name} onChange={setName} placeholder={t(ui + 'namePlaceholder')} />
              {!!data.effective_companies?.length && (
                <CompanyScope
                  companies={data.effective_companies}
                  ids={companies}
                  onChange={(v) => {
                    setCompanies(v);
                    setDraft(
                      draft.map((r) => {
                        const reset = (side: 'source' | 'target') => {
                          const opts = ends(data, r.leg, side, environment, v);
                          return opts.some((o) => o.id === r[side])
                            ? r[side]
                            : opts.length === 1 && opts[0].environment === environment
                              ? opts[0].id
                              : '';
                        };
                        return { ...r, source: reset('source'), target: reset('target') };
                      }),
                    );
                  }}
                />
              )}
              {jobs.map(({ rows }) => (
                <Stack key={rows[0].key} spacing={0.75}>
                  <TextValue
                    label={t(form + 'jobShared', { count: rows.length })}
                    value={rows.find((r) => r.job)?.job ?? ''}
                    onChange={(job) => setDraft(draft.map((r) => (rows.includes(r) ? { ...r, job } : r)))}
                    placeholder={rows.every((r) => r.leg.job_name === rows[0].leg.job_name) ? rows[0].leg.job_name ?? '' : ''}
                  />
                  {rows.map((r) => (
                    <StatusField
                      key={r.key}
                      label={[[r.leg.source_name, r.leg.target_name].filter(Boolean).join(' → '), r.leg.flow_label, r.twin && nameOf(r.target)].filter(Boolean).join(' · ')}
                      value={r.status || status}
                      onChange={(v) => update(r, { status: v })}
                    />
                  ))}
                </Stack>
              ))}
              {available.filter((r) => !jobs.some(({ rows }) => rows.includes(r))).map((r) => (
                <Stack key={r.key} spacing={0.75}>
                  <Box sx={{ fontSize: 13 }}>
                    {repeats(r).length > 1 ? nameOf(r.source) + ' → ' + nameOf(r.target) : labels(r)}
                  </Box>
                  <Stack direction="row" spacing={1.5} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
                    <TextValue
                      label={t(form + 'job')}
                      value={r.job}
                      onChange={(job) => update(r, { job })}
                      placeholder={r.leg.job_name ?? ''}
                    />
                    <StatusField
                      label={t('workspace.interface.bindings.status')}
                      value={r.status || status}
                      onChange={(v) => update(r, { status: v })}
                    />
                  </Stack>
                  {(['source', 'target'] as const).map(
                    (s) =>
                      r.leg[s === 'source' ? 'from_role' : 'to_role'] === 'middleware' && (
                        <Deployment
                          key={s}
                          label={t(form + 'relay') + ' · ' + t(form + s)}
                          options={ends(data, r.leg, s, environment)}
                          value={r[s]}
                          onChange={(v) => update(r, { [s]: v })}
                          optional
                        />
                      ),
                  )}
                </Stack>
              ))}
            </Stack>
          </Box>
        </Stack>
      </KanapDialog>
      {!!suggestions.length && (
        <ConfigurationChoice
          data={data}
          suggestions={suggestions}
          saving={saving}
          onBack={() => setSuggestions([])}
          onChoose={save}
        />
      )}
    </>
  );
}
