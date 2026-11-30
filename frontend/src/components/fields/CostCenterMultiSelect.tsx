import React from 'react';
import { Box } from '@mui/material';
import type { FilterOptionsState } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useCostCenterTree } from '../../hooks/useCostCenterTree';
import { costCenterLabel, type CostCenterNode } from '../../services/costCenters';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { foldText } from '../../utils/foldText';
import MultiChoiceField from './MultiChoiceField';
import { useHeldChoices } from './useHeldChoices';

/** Past this many nodes, the list draws only the rows in view. */
const WINDOWED_FROM = 100;

/** A node's indent by depth, in pixels: drawn before its row, counted in a windowed list's width. */
function depthInset(node: CostCenterNode): number {
  return node.code ? node.depth * 16 : 0;
}

/** A row for an identifier the tree does not name (loading, gone, not loaded): its text only. */
function heldNode(id: string, label: string): CostCenterNode {
  return {
    id,
    code: '',
    name: label,
    kind: 'cost_center',
    parent_id: null,
    company_id: null,
    company_name: null,
    owner_user_id: null,
    owner_name: null,
    status: 'enabled',
    disabled_at: null,
    sort_order: 0,
    depth: 0,
    path: label,
    path_ids: [id],
  };
}

const nodeLabel = (node: CostCenterNode): string => (node.code ? costCenterLabel(node) : node.name);

function matches(node: CostCenterNode, needle: string): boolean {
  return [node.code, node.name, node.path, costCenterLabel(node)].some((text) => foldText(text).includes(needle));
}

export type CostCenterMultiSelectProps = {
  /** The chosen nodes (groups or cost centers); an identifier from a link the tree does not hold stays chosen. */
  value: string[];
  /** The chosen nodes, none of them below another chosen one. */
  onChange: (ids: string[]) => void;
  /** The field's accessible name (the filter's label). */
  ariaLabel: string;
  /** Nothing chosen means every node (a filter). */
  allLabel?: string;
  sx?: SxProps<Theme>;
};

/**
 * The choice of several nodes of the cost center tree (report filters): every node, groups and
 * disabled ones included, indented by depth with its code, its path in a delayed tooltip. A chosen
 * group stands for every node below it: they show ticked and inactive. Choosing a group drops the
 * chosen nodes below it. A search keeps each match's ancestors, so the result still reads as a tree.
 * The tree loads when the list opens, or when a value must be named.
 */
export default function CostCenterMultiSelect({ value, onChange, ariaLabel, allLabel, sx }: CostCenterMultiSelectProps) {
  const { t } = useTranslation('common');
  const [opened, setOpened] = React.useState(false);
  const tree = useCostCenterTree({ enabled: opened || value.length > 0 });
  const nodes = tree.ready && !tree.isError ? tree.nodes : undefined;
  const chosen = React.useMemo(() => new Set(value), [value]);

  // A node below a chosen group adds nothing: it leaves the value.
  const covered = React.useCallback(
    (id: string, ids: ReadonlySet<string>) => (tree.byId.get(id)?.path_ids ?? []).some((ancestor) => ancestor !== id && ids.has(ancestor)),
    [tree.byId],
  );
  const held = useHeldChoices<CostCenterNode>({
    options: nodes,
    value,
    make: heldNode,
    onChange: (ids) => {
      const next = new Set(ids);
      onChange(ids.filter((id) => !covered(id, next)));
    },
    failed: tree.isError,
  });

  const filterOptions = React.useCallback((list: CostCenterNode[], state: FilterOptionsState<CostCenterNode>) => {
    const needle = foldText(state.inputValue.trim());
    if (!needle) return list;
    const keep = new Set<string>();
    for (const node of list) {
      if (!matches(node, needle)) continue;
      for (const id of node.path_ids) keep.add(id);
      keep.add(node.id);
    }
    return list.filter((node) => keep.has(node.id));
  }, []);

  return (
    <MultiChoiceField<CostCenterNode>
      size="small"
      {...held}
      getOptionLabel={nodeLabel}
      getOptionKey={(node) => node.id}
      // A tree: a chosen node stays under its own group.
      keepOrder
      getOptionImplied={(node) => !chosen.has(node.id) && covered(node.id, chosen)}
      getOptionNote={(node) => (node.code && node.status === 'disabled' ? t('statuses.disabled') : null)}
      getOptionHint={(node) => (node.code && node.depth > 0 ? node.path : null)}
      getOptionInset={depthInset}
      filterOptions={filterOptions}
      renderOption={(node) => (
        <Box
          component="span"
          data-testid={`cost-center-option-${node.id}`}
          sx={{ display: 'block', pl: `${depthInset(node)}px`, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {node.code ? (
            <>
              <Box component="span" sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 12, fontVariantNumeric: 'tabular-nums', color: 'kanap.text.secondary' }}>
                {node.code}
              </Box>
              {` · ${node.name}`}
            </>
          ) : node.name}
        </Box>
      )}
      onOpen={() => setOpened(true)}
      noOptionsText={tree.isError ? t('selects.costCentersLoadFailed') : t('selects.noCostCentersFound')}
      windowed={(nodes?.length ?? 0) > WINDOWED_FROM}
      allLabel={allLabel}
      ariaLabel={ariaLabel}
      sx={sx}
    />
  );
}
