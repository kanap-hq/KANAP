import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

/** A mark of a project row, in pixels: work, waiting for a place, or a pause. */
export interface RowMark {
  kind: 'wait' | 'work' | 'pause';
  left: number;
  width: number;
  /** Index of the part, for a project worked each on their own. */
  part: number | null;
  /** Lane of the part in the row's height, when the parts are drawn one under the other. */
  top?: number;
  height?: number;
}

export interface ProjectRowView {
  key: string;
  rank: number;
  /** Reference and address of the project page; null for a project the person cannot read. */
  ref: string | null;
  href: string | null;
  name: string;
  hidden: boolean;
  requestLabel: string | null;
  tags: string[];
  /** The priority score, rounded; empty without one or for a hidden project. */
  score: string;
  gapText: string;
  gapAlert: boolean;
  /** Work bars hatched: an end that does not hold, on opening. */
  late: boolean;
  servedFirst: boolean;
  /** Pale band from the first to the last part of a project worked each on their own. */
  span: { left: number; width: number } | null;
  marks: RowMark[];
  inForce: { left: number; width: number } | null;
  target: number | null;
  deadline: { left: number; missed: boolean } | null;
  /** A short label drawn on the timeline (served first, not scheduled), at `left`. */
  note: { left: number; text: string } | null;
  label: string;
}

export const ProjectRow = React.memo(function ProjectRow({
  row,
  width,
  selected,
  dimmed,
  moveHint,
  removeHint,
  tabbable,
}: {
  row: ProjectRowView;
  width: number;
  selected: boolean;
  /** The selected person does not work on it. */
  dimmed: boolean;
  moveHint?: string;
  removeHint?: string;
  tabbable: boolean;
}) {
  const barClass = row.late ? 'rb-bar rb-late' : row.servedFirst ? 'rb-bar rb-first' : 'rb-bar';
  const dragHint = moveHint ?? removeHint;
  return (
    <div
      className={dimmed ? 'rb-row rb-dim' : 'rb-row'}
      role="option"
      data-row={row.key}
      draggable={!!dragHint}
      aria-keyshortcuts={moveHint ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      aria-selected={selected}
      aria-label={row.label}
      tabIndex={tabbable ? 0 : -1}
    >
      <div className={row.requestLabel ? 'rb-left rb-request' : 'rb-left'}>
        <span className="rb-rank" data-tip-text={dragHint}>
          {dragHint && <DragIndicatorIcon sx={{ fontSize: 14 }} />}{row.rank}
        </span>
        <span className="rb-ref">
          {row.ref && row.href ? <RouterLink to={row.href} tabIndex={-1} data-tip-text={row.requestLabel ?? undefined}>{row.ref}</RouterLink> : null}
        </span>
        <span className="rb-namecell">
          <span className={row.hidden ? 'rb-name rb-muted' : 'rb-name'} data-tip-text={row.requestLabel ? `${row.name} · ${row.requestLabel}` : row.name}>{row.name}</span>
          {row.tags.map((tag) => <span key={tag} className="rb-tag">{tag}</span>)}
        </span>
        <span className="rb-score">{row.score}</span>
        <span className={row.gapAlert ? 'rb-end rb-alert' : 'rb-end'}>{row.gapText}</span>
      </div>
      <div className="rb-time" style={{ width }}>
        {row.span && <span className="rb-span" style={row.span} />}
        {row.marks.map((mark, index) => (
          <span
            // The marks of a row never move apart from one another: their order is their identity.
            key={index}
            className={mark.kind === 'work' ? barClass : 'rb-wait'}
            data-tip="bar"
            data-part={mark.part ?? undefined}
            style={{ left: mark.left, width: mark.width, top: mark.top, height: mark.height }}
          />
        ))}
        {row.inForce && <span className="rb-inforce" style={row.inForce} />}
        {row.target != null && <span className="rb-target" data-tip="target" style={{ left: row.target }} />}
        {row.deadline && (
          <span className={row.deadline.missed ? 'rb-diamond rb-missed' : 'rb-diamond'} data-tip="deadline" style={{ left: row.deadline.left }} />
        )}
        {row.note && <span className="rb-note" data-tip-text={row.note.text} style={{ left: row.note.left }}>{row.note.text}</span>}
      </div>
    </div>
  );
});

export interface BandCell {
  col: number;
  left: number;
  width: number;
  /** The ink, as an image over the cell's opaque surface. */
  background: string;
  figure: string | null;
}

export interface BandRowView {
  key: string;
  kind: 'team' | 'person';
  /** Whether Enter or a click folds and unfolds it (a team whose persons are named). */
  foldable: boolean;
  name: string;
  tag: string | null;
  capacityText: string;
  cells: BandCell[];
  label: string;
}

export const BandRow = React.memo(function BandRow({
  row,
  width,
  open,
  selected,
  tabbable,
  focusBox,
}: {
  row: BandRowView;
  width: number;
  open: boolean;
  selected: boolean;
  tabbable: boolean;
  /** The column the keyboard is on, in this row only. */
  focusBox: { left: number; width: number } | null;
}) {
  return (
    <div
      className={`rb-row rb-${row.kind}`}
      role="option"
      data-row={row.key}
      aria-selected={selected}
      aria-expanded={row.foldable ? open : undefined}
      aria-label={row.label}
      tabIndex={tabbable ? 0 : -1}
    >
      <div className="rb-left">
        <span className="rb-chev" aria-hidden>
          {row.foldable ? (open ? <ExpandMoreIcon /> : <ChevronRightIcon />) : null}
        </span>
        <span className="rb-namecell">
          <span className="rb-name" data-tip-text={row.name}>{row.name}</span>
          {row.tag && <span className="rb-tag">{row.tag}</span>}
        </span>
        <span className="rb-end">{row.capacityText}</span>
      </div>
      <div className="rb-time" style={{ width }}>
        {row.cells.map((cell) => (
          <span
            key={cell.col}
            className="rb-cell"
            data-tip="cell"
            data-col={cell.col}
            style={{ left: cell.left, width: cell.width, backgroundImage: cell.background }}
          >
            {cell.figure}
          </span>
        ))}
        {focusBox && <span className="rb-focus" data-focus-cell style={focusBox} />}
      </div>
    </div>
  );
});
