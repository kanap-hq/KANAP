import { useRef } from 'react';
import { Box } from '@mui/material';
import ChipToggleBar from '../ChipToggleBar';

/** An effect of the operation on the lines ("To copy"), and how many lines it has. */
export type OperationEffect = { id: string; label: string; count: number };

/**
 * The effects the filters show: those of the answer on screen (`shown`), or, while the lines are
 * calculated again (`waiting`), those shown just before, inactive, so the filters keep their place and
 * the grid under them does not move.
 */
export function useHeldEffects(effects: OperationEffect[], shown: boolean, waiting: boolean): { effects: OperationEffect[]; disabled: boolean } | null {
  const last = useRef<OperationEffect[] | null>(null);
  if (shown) {
    last.current = effects;
    return { effects, disabled: false };
  }
  // Only the filters drawn just before: once gone (a failure, options refused), none comes back.
  if (!waiting) last.current = null;
  return waiting && last.current ? { effects: last.current, disabled: true } : null;
}

/** The filter that keeps every line. */
export const ALL_EFFECTS = 'all';

/**
 * The effect whose lines the grid shows: the chosen one while the filters offer it (`offered`, and at
 * least two effects with lines), else every line. A chosen effect left without lines, after the
 * operation or a new preview, brings every line back.
 */
export function shownEffect(value: string, effects: readonly OperationEffect[], offered = true): string {
  const present = effects.filter((effect) => effect.count > 0);
  return offered && present.length >= 2 && present.some((effect) => effect.id === value) ? value : ALL_EFFECTS;
}

/**
 * The filters by effect above an operation's grid: every line, then each effect the lines have, with
 * their counts. A click keeps the lines of one effect. An effect without lines is left out, and lines
 * with a single effect need no filter.
 */
export default function OperationEffectFilters({ effects, value, onChange, ariaLabel, allLabel, disabled }: {
  effects: OperationEffect[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  allLabel: string;
  /** In place and inactive: the lines are calculated again (`useHeldEffects`). */
  disabled?: boolean;
}) {
  const present = effects.filter((effect) => effect.count > 0);
  if (present.length < 2) return null;
  const total = present.reduce((sum, effect) => sum + effect.count, 0);
  // The count apart from its label and in the regular weight, as on the other count toggles: a space
  // between them would vanish in the toggle's flex box. The name reads them apart too.
  const item = (id: string, label: string, count: number) => ({
    id,
    ariaLabel: `${label} ${count}`,
    label: (
      <>
        {label}
        <Box component="span" sx={{ ml: 0.75, fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>{count}</Box>
      </>
    ),
  });
  return (
    <ChipToggleBar
      ariaLabel={ariaLabel}
      items={[item(ALL_EFFECTS, allLabel, total), ...present.map((effect) => item(effect.id, effect.label, effect.count))]}
      selectedId={shownEffect(value, effects)}
      onSelect={onChange}
      disabled={disabled}
    />
  );
}
