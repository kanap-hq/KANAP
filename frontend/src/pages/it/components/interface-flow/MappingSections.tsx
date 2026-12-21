import React from 'react';
import { Box, ButtonBase, IconButton, Stack } from '@mui/material';
import Add from '@mui/icons-material/Add';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { useTranslation } from 'react-i18next';
import type { InterfaceMappingRule as Rule, InterfaceMappingGroup as Group } from '../../../../api/endpoints/interfaces';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { editor, legName, relayName, type Flow } from './flow';
import { groupName, mapping, operationName, path, type Side } from './mapping';

type Props = {
  graph: Flow; rules: Rule[]; groups: Group[]; hidden: string[]; canManage: boolean;
  onOpen: (rule: Rule) => void; onAdd: (target: string, group: string | null) => void;
};

const pageSize = 5;
const quiet = { fontSize: 12, color: 'kanap.text.secondary' };
const row = { display: 'grid', alignItems: 'center', textAlign: 'left', px: 1.5, py: 0.75, gap: 1,
  width: '100%', minHeight: 36, borderBottom: '1px solid', borderColor: 'kanap.border.soft',
  overflowWrap: 'anywhere', '&:last-child': { borderBottom: 0 } } as const;

export default function MappingSections({ graph, rules, groups, hidden, canManage, onAdd, onOpen }: Props) {
  const { t } = useTranslation(['it','common']);
  const [closed, fold] = React.useState<Record<string, boolean>>({});
  const [pages, turn] = React.useState<Record<string, number>>({});
  const show = (name: string) => !hidden.includes(name + '_label');
  const template = show('operation') ? '1.2fr 1.6fr 0.85fr 16px 1.6fr 16px' : '1.2fr 1.6fr 16px 1.6fr 16px';
  const columns = { gridTemplateColumns: template };
  const lookup = new Map(graph.legs.map(l => [l.id, l]));
  const destinations = graph.legs.filter(l => ['direct','load'].includes(l.leg_type));
  const targets = new Map<string, Map<string, Rule[]>>();
  for (const r of rules) {
    const id = r.field_legs?.target[0] ?? (destinations.length === 1 ? destinations[0].id : '');
    if (!targets.has(id)) targets.set(id, new Map());
    const sections = targets.get(id)!;
    const group = r.group_id || '';
    if (!sections.has(group)) sections.set(group, []);
    sections.get(group)!.push(r);
  }
  const header = (side: Side) => {
    const candidates = graph.legs.filter(l => l.leg_type === 'direct' || l.leg_type === (side === 'source' ? 'extract' : 'load'));
    return (candidates.length === 1 && candidates[0][`${side}_name`]) || t('it:workspace.interface.flow.' + side);
  };
  function fields(rule: Rule, side: Side) {
    return <Box sx={{ fontFamily: '"JetBrains Mono Variable",monospace', fontSize: 12 }}>
      {rule[`${side}_bindings`].map((f,i) => {
        const source = lookup.get(rule.field_legs?.[side][i] || '');
        const split = path(f).lastIndexOf('.') + 1;
        return <Box key={i}>
          {side === 'source' && graph.legs.filter(l => l.from_role === 'source').length > 1 &&
            <Box sx={{ ...quiet, fontFamily: 'typography.fontFamily' }}>{legName(t, source, side)}</Box>}
          <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{path(f).slice(0,split)}</Box>
          {path(f).slice(split) || t(editor + 'unknown')}
        </Box>;
      })}
    </Box>;
  }
  function section(output: string, group: Group | undefined, items: Rule[]) {
    const key = output + '/' + (group?.id || '');
    const page = Math.min(pages[key] || 0, Math.ceil(items.length / pageSize) - 1);
    const start = page * pageSize;
    const name = groupName(t, group);
    return <React.Fragment key={key}>
      <Stack direction="row" alignItems="center" sx={{ bgcolor: 'kanap.bg.drawer', pr: 1, minHeight: 36 }}>
        <ButtonBase aria-expanded={!closed[key]} onClick={() => fold({ ...closed, [key]: !closed[key] })}
          sx={{ flex: 1, justifyContent: 'flex-start', minHeight: 36, gap: 1, pl: 1.5, fontSize: 13, textAlign: 'left' }}>
          {closed[key] ? <ChevronRight sx={{ fontSize: 15 }} /> : <ExpandMore sx={{ fontSize: 15 }} />}
          {name}
          {group?.description && <Box sx={quiet}>{group.description}</Box>}
        </ButtonBase>
        {canManage && <IconButton size="small" aria-label={t(mapping + 'addRule') + ' · ' + name} onClick={() => onAdd(output, group?.id ?? null)}><Add sx={{ fontSize: 16 }} /></IconButton>}
        <Box sx={{ ...quiet, mx: 1 }}>{items.length > pageSize && !closed[key]
          ? t(editor + 'range', { start: start+1, end: Math.min(start+pageSize, items.length), total: items.length })
          : t(mapping + 'ruleCount', { count: items.length })}</Box>
        {items.length > pageSize && !closed[key] && <>
          <IconButton size="small" aria-label={t(editor + 'previous') + ' · ' + name} disabled={!page}
            onClick={() => turn({ ...pages, [key]: page-1 })}><ChevronLeft sx={{ fontSize: 16 }} /></IconButton>
          <IconButton size="small" aria-label={t(editor + 'next') + ' · ' + name} disabled={start+pageSize >= items.length}
            onClick={() => turn({ ...pages, [key]: page+1 })}><ChevronRight sx={{ fontSize: 16 }} /></IconButton>
        </>}
      </Stack>
      {!closed[key] && items.slice(start, start + pageSize).map(rule => {
        const meta = [
          show('lifecycle') && t('common:statuses.' + rule.lifecycle),
          show('environment_scope') && (rule.environment_scope?.map(e => environmentLabel(t, e)).join(', ') || t(mapping + 'allEnvironments')),
          show('leg') && (rule.applies_to_leg_id ? legName(t, lookup.get(rule.applies_to_leg_id)) : t(mapping + 'allLegs')),
          rule.origin === 'unresolved' && t(editor + 'unknown'),
        ].filter(Boolean);
        return <ButtonBase key={rule.id} onClick={() => onOpen(rule)}
          sx={{ ...row, ...columns, fontSize: 13, '&:hover, &:focus-visible': { bgcolor: 'kanap.bg.hover' } }}>
          <Box>{rule.title}{meta.length > 0 && <Box sx={quiet}>{meta.join(' · ')}</Box>}</Box>
          {fields(rule,'source')}
          {show('operation') && <Box sx={quiet}>{operationName(t, rule.operation_kind)}</Box>}
          <ArrowForward sx={{ ...quiet, fontSize: 15 }} />
          {fields(rule,'target')}
          <ChevronRight sx={{ ...quiet, fontSize: 15 }} />
        </ButtonBase>;
      })}
    </React.Fragment>;
  }
  if (!rules.length) return <Box sx={quiet}>{t(mapping + 'noRules')}</Box>;
  return <Stack spacing={2}>
    {[...targets].map(([id, sections]) => {
      const out = lookup.get(id);
      return <Box key={id}>
        {(destinations.length > 1 || out?.leg_type === 'load') && <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
          <Box component="h3" sx={{ m: 0, fontSize: 14, fontWeight: 500 }}>{legName(t, out)}</Box>
          {out && <Box sx={quiet}>{relayName(t, graph, out)}</Box>}
          {out && canManage && <IconButton aria-label={t(mapping + 'addRule') + ' · ' + legName(t,out)}
            onClick={() => onAdd(id, null)} size="small"><Add sx={{ fontSize: 16 }} /></IconButton>}
        </Stack>}
        <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px',
          '& button:focus-visible': { outline: '2px solid', outlineColor: 'kanap.teal', outlineOffset: '-2px' } }}>
          <Box sx={{ minWidth: 550 }}>
            <Box sx={{ ...row, ...columns, ...quiet, fontWeight: 500 }}>
              <span>{t(editor + 'rule')}</span><span>{header('source')}</span>
              {show('operation') && <span>{t(mapping + 'columns.operation')}</span>}<span /><span>{header('target')}</span>
            </Box>
            {[...groups, undefined].map(g => {
              const items = sections.get(g?.id || '');
              return items && section(id, g, items);
            })}
          </Box>
        </Box>
      </Box>;
    })}
  </Stack>;
}
