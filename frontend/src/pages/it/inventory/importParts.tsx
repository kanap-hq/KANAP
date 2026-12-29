import React from 'react';
import { Box, Button, Checkbox, IconButton, Link, MenuItem, Select, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { drawerMenuItemSx, tealLinkSx } from '../../../theme/formSx';
import { K } from './inventoryText';

/**
 * The one screen of an import, whatever its source: what Kadratis asks, what will change, and what is
 * left aside. These parts only show; each source brings its rows and what its answers do.
 */

/** The width of the screen: a line reads from its name to its answers without a jump. */
export const IMPORT_WIDTH = 1180;

export type Answer = { key: string; label: string; disabled?: boolean } & ({ onClick: () => void; to?: undefined } | { to: string; onClick?: undefined });
export type Question = {
  key: string;
  name: string;
  /** Opens what is known of it. */
  onOpen?: () => void;
  /** Its page in the source. */
  href?: string;
  version?: string;
  on?: React.ReactNode;
  /** Beside the reason: how much depends on the answer. It opens the same details as the name. */
  waits?: string;
  /** The answer comes from Kad. */
  kad?: boolean;
  ask: string;
  why?: React.ReactNode;
  /** What the first answer holds, chosen beside it. */
  choice?: { label: string; placeholder: string; value: string; options: ReadonlyArray<{ value: string; label: string }>; onChange: (value: string) => void };
  /** The same, for a field of its own. */
  field?: React.ReactNode;
  /** What the answer may cover too. */
  also?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
  answers: Answer[];
};
export type Change = {
  key: string;
  name: string;
  onOpen?: () => void;
  href?: string;
  version?: string;
  /** Under the name. */
  note?: React.ReactNode;
  to: React.ReactNode;
  side?: React.ReactNode;
  actions: Array<{ key: string; label: string; onClick: () => void }>;
};

const boxSx = { border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.primary' } as const;
const quiet = { fontSize: 12, color: 'kanap.text.tertiary' } as const;
const rowSx = (theme: Theme) => ({
  borderBottom: `1px solid ${theme.palette.kanap.border.soft}`, px: 1.75, fontSize: 13, lineHeight: 1.45, color: theme.palette.kanap.text.primary,
  '&:last-of-type': { borderBottom: 0 },
});
const nameSx = {
  p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', overflowWrap: 'anywhere',
  '&:hover': { textDecoration: 'underline' },
} as const;
/** A gesture on a line already settled: there when it is needed, out of the way otherwise. */
export const rowActionSx = {
  p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', fontSize: 12, color: 'kanap.text.secondary', cursor: 'pointer', whiteSpace: 'nowrap',
  '&:hover': { color: 'kanap.text.primary', textDecoration: 'underline' },
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '2px', borderRadius: '2px' },
} as const;

/** The title and the buttons, in sight however long the lists are (16 px: the page's own margin). */
export function ImportHeader({ title, actions }: { title: string; actions: React.ReactNode }) {
  return (
    <Box sx={{ position: 'sticky', top: -16, zIndex: 3, mt: -2, pt: 2, bgcolor: 'background.default', boxShadow: (theme) => `0 4px 0 ${theme.palette.background.default}` }}>
      <PageHeader title={title} actions={<Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{actions}</Box>} />
    </Box>
  );
}

/** Under the title: what was read, and when. */
export function SourceText({ children, status = false }: { children: React.ReactNode; status?: boolean }) {
  return <Box role={status ? 'status' : undefined} sx={{ mt: -1.5, fontSize: 13, color: 'kanap.text.secondary' }}>{children}</Box>;
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <Box component="span" sx={{ ml: 0.75, px: '6px', py: '1px', borderRadius: '4px', fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap', bgcolor: 'kanap.bg.hover', color: 'kanap.text.secondary' }}>{children}</Box>;
}

/** Kad says it; why, when he gave his reason. */
export function KadMark({ why }: { why?: string | null }) {
  const { t } = useTranslation('it');
  return (
    <TextTooltip title={why} sx={{ px: '6px', py: '1px', borderRadius: '4px', fontSize: 11, fontWeight: 500, bgcolor: 'kanap.bg.hover', color: 'kanap.text.secondary' }}>
      {t(`${K}kad.name`)}
    </TextTooltip>
  );
}

/** The name of a line: it opens what is known of it, or its page in the source. */
function Name({ name, onOpen, href, strong = false }: { name: string; onOpen?: () => void; href?: string; strong?: boolean }) {
  const { t } = useTranslation('it');
  const weight = { fontWeight: strong ? 500 : 400 };
  if (onOpen) return <Box component="button" type="button" aria-label={t(`${K}actions.details`, { name })} onClick={onOpen} sx={{ ...nameSx, ...weight }}>{name}</Box>;
  if (href) return <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" color="inherit" sx={{ ...weight, overflowWrap: 'anywhere' }}>{name}</Link>;
  return <Box component="span" sx={{ ...weight, overflowWrap: 'anywhere' }}>{name}</Box>;
}

/** A number of things, which opens their list. */
export function CountLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <Box component="button" type="button" onClick={onClick} sx={{ ...rowActionSx, fontSize: 'inherit', color: 'inherit', textAlign: 'left', whiteSpace: 'normal', textDecoration: 'underline dotted', textUnderlineOffset: '3px' }}>{children}</Box>;
}

const versionSx = { fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: 'kanap.text.secondary', overflowWrap: 'anywhere' } as const;

export function Section({ title, hint, action, children }: { title: string; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <Box component="section" aria-labelledby={id} sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1.25, rowGap: 0.5, mb: 1 }}>
        <Typography id={id} component="h2" sx={{ fontSize: 15, fontWeight: 500 }}>{title}</Typography>
        <Box sx={{ flex: '1 1 auto', fontSize: 13, color: 'kanap.text.secondary' }}>{hint}</Box>
        {action}
      </Box>
      {children}
    </Box>
  );
}

/** The questions, one under the other, with the answers in plain words. */
export function Questions({ rows, busy = false, children }: { rows: readonly Question[]; busy?: boolean; /** Under the rows: how to see the next ones. */ children?: React.ReactNode }) {
  const listRef = React.useRef<HTMLDivElement>(null);
  /** Where the last answer was given: its row leaves, and the keyboard goes to the next one. */
  const answered = React.useRef<number | null>(null);
  const keys = rows.map(({ key }) => key).join('\n');
  React.useEffect(() => {
    const at = answered.current;
    answered.current = null;
    if (at === null || (document.activeElement && document.activeElement !== document.body)) return;
    const next = listRef.current?.querySelectorAll('[data-question]');
    next?.[Math.min(at, next.length - 1)]?.querySelector<HTMLElement>('[data-answer]')?.focus({ preventScroll: true });
  }, [keys]);
  if (rows.length === 0) return null;
  return (
    <Box ref={listRef} sx={boxSx}>
      {rows.map((row, index) => (
        <Box
          key={row.key}
          data-question={row.key}
          role="group"
          aria-label={[row.name, row.ask].join(': ')}
          sx={(theme) => ({ ...rowSx(theme), py: 1.5, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) auto' }, gap: '6px 18px', alignItems: 'center' })}
        >
          <Box sx={{ minWidth: 0 }}>
            <Name name={row.name} onOpen={row.onOpen} href={row.href} strong />
            {row.version && <Box component="span" sx={{ ...versionSx, ml: 0.75 }}>{row.version}</Box>}
            {row.on && <Box component="span" sx={{ ...quiet, ml: 0.75 }}>{row.on}</Box>}
            <Box sx={{ mt: 0.25 }}>
              {row.kad && <><KadMark />{' '}</>}
              <span>{row.ask}</span>
              {row.why && <Box component="span" sx={{ ml: 0.75, color: 'kanap.text.secondary' }}>{row.why}</Box>}
              {row.also && (
                <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, width: 'fit-content', mt: 0.5, fontSize: 12, color: 'kanap.text.secondary', cursor: 'pointer' }}>
                  <Checkbox size="small" checked={row.also.checked} disabled={busy} onChange={(event) => row.also!.onChange(event.target.checked)} sx={{ p: 0 }} />
                  {row.also.label}
                </Box>
              )}
              {row.waits && <Box component="span" sx={{ ml: 0.75, color: 'kanap.text.secondary' }}>{row.onOpen ? <CountLink onClick={row.onOpen}>{row.waits}</CountLink> : row.waits}</Box>}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, justifyContent: { md: 'flex-end' }, maxWidth: { md: 520 } }}>
            {row.choice && (
              <Select
                variant="standard"
                displayEmpty
                value={row.choice.value}
                disabled={busy}
                onChange={(event) => row.choice!.onChange(event.target.value)}
                renderValue={(value) => row.choice!.options.find((option) => option.value === value)?.label ?? row.choice!.placeholder}
                SelectDisplayProps={{ 'aria-label': `${row.choice.label}: ${row.name}` } as React.HTMLAttributes<HTMLDivElement>}
                sx={{ mr: 0.75, fontSize: 13, maxWidth: 300 }}
              >
                {row.choice.options.map(({ value, label }) => <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{label}</MenuItem>)}
              </Select>
            )}
            {row.field}
            {row.answers.map((answer) => {
              const common = { variant: 'action' as const, size: 'small' as const, 'aria-label': `${answer.label}: ${row.name}`, 'data-answer': '' };
              return answer.to !== undefined
                ? <Button key={answer.key} {...common} component={RouterLink} to={answer.to}>{answer.label}</Button>
                : <Button key={answer.key} {...common} disabled={busy || answer.disabled} onClick={() => { answered.current = index; answer.onClick!(); }}>{answer.label}</Button>;
            })}
          </Box>
        </Box>
      ))}
      {children}
    </Box>
  );
}

/** The box of what will change: its groups, one under the other. */
export function Changes({ children }: { children: React.ReactNode }) {
  return <Box sx={{ ...boxSx, '& > [data-group]:first-of-type > :first-of-type': { borderRadius: '8px 8px 0 0' } }}>{children}</Box>;
}

export function ChangeGroup({ title, hint, action, children }: { title: string; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Box data-group role="group" aria-label={title} sx={{ '& + &': { borderTop: '1px solid', borderColor: 'kanap.border.default' } }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 1, px: 1.75, py: 0.875, fontSize: 12, bgcolor: 'kanap.bg.drawer', color: 'kanap.text.secondary', borderBottom: '1px solid', borderColor: 'kanap.border.soft' }}>
        <Box component="span" sx={{ fontWeight: 500 }}>{title}</Box>
        {hint && <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{hint}</Box>}
        {action && <Box sx={{ ml: 'auto' }}>{action}</Box>}
      </Box>
      {children}
    </Box>
  );
}

export function RowActions({ name, actions, disabled = false }: { name: string; actions: Change['actions']; disabled?: boolean }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, justifyContent: { md: 'flex-end' } }}>
      {actions.map((action) => (
        <Box key={action.key} component="button" type="button" disabled={disabled} aria-label={`${action.label}: ${name}`} onClick={action.onClick} sx={rowActionSx}>{action.label}</Box>
      ))}
    </Box>
  );
}

/** What a line was, what it becomes, and the way to correct it. */
export function ChangeRow({ row, disabled = false }: { row: Change; disabled?: boolean }) {
  return (
    <Box
      data-change={row.key}
      sx={(theme) => ({
        ...rowSx(theme), py: 1, display: 'grid', alignItems: 'center', columnGap: 1.25, rowGap: 0.25,
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.25fr) 22px minmax(0, 1.5fr) minmax(0, 1fr) 92px' },
        '&:hover': { bgcolor: theme.palette.kanap.bg.hover },
      })}
    >
      <Box sx={{ minWidth: 0 }}>
        <Name name={row.name} onOpen={row.onOpen} href={row.href} />
        {row.version && <Box component="span" sx={{ ...versionSx, ml: 0.75 }}>{row.version}</Box>}
        {row.note && <Box sx={quiet}>{row.note}</Box>}
      </Box>
      <Arrow />
      <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{row.to}</Box>
      <Box sx={{ minWidth: 0, overflowWrap: 'anywhere', ...quiet }}>{row.side}</Box>
      <RowActions name={row.name} actions={row.actions} disabled={disabled} />
    </Box>
  );
}

export function Arrow() {
  return <Box aria-hidden sx={{ display: { xs: 'none', md: 'block' }, color: 'kanap.text.tertiary' }}>→</Box>;
}

/** The end of a list read part by part. */
export function More({ shown, total, loading = false, onMore }: { shown: number; total: number; loading?: boolean; onMore: () => void }) {
  const { t } = useTranslation('it');
  if (shown >= total) return null;
  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'baseline', px: 1.75, py: 1, ...quiet }}>
      <Box component="button" type="button" disabled={loading} onClick={onMore} sx={tealLinkSx}>{t(`${K}review.more`)}</Box>
      <span>{t(`${K}review.shown`, { shown, total })}</span>
    </Box>
  );
}

/** A link that unfolds a part of the page under it. */
export function Fold({ open, onToggle, label, children }: { open: boolean; onToggle: () => void; label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 3 }}>
      <Box component="button" type="button" aria-expanded={open} onClick={onToggle} sx={{ ...tealLinkSx, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
        <ChevronRightIcon aria-hidden sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none' }} />
        {label}
      </Box>
      {open && <Box sx={{ mt: 1 }}>{children}</Box>}
    </Box>
  );
}

/** What was just written, in one line. */
export function ResultLine({ children, link, onDetail, onClose }: { children: React.ReactNode; /** Where to see part of it. */ link?: { to: string; label: string } | null; onDetail?: () => void; onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  return (
    <Box sx={{ ...boxSx, display: 'flex', alignItems: 'center', gap: 1.25, mt: 1.5, px: 1.5, minHeight: 40, fontSize: 13 }}>
      <CheckIcon aria-hidden sx={{ fontSize: 18, color: 'success.main' }} />
      <Box role="status" sx={{ flex: 1, py: 1 }}>{children}</Box>
      {link && <Link component={RouterLink} to={link.to} sx={{ ...tealLinkSx, fontSize: 13 }}>{link.label}</Link>}
      {onDetail && <Box component="button" type="button" onClick={onDetail} sx={{ ...tealLinkSx, fontSize: 13 }}>{t(`${K}review.seeDetail`)}</Box>}
      <IconButton size="small" aria-label={t('common:buttons.close')} onClick={onClose}><CloseIcon sx={{ fontSize: 16 }} /></IconButton>
    </Box>
  );
}

/** One quiet line in place of a list with nothing in it. */
export function Nothing({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ mt: 3, fontSize: 13, color: 'kanap.text.secondary' }}>{children}</Typography>;
}

/** In place of the page's lists before anything was read: why, and the one thing to do next. */
export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Box sx={{ ...boxSx, py: 5, px: 2, mt: 2, textAlign: 'center' }}>
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{children}</Typography>
      {action && <Box sx={{ mt: 1.5 }}>{action}</Box>}
    </Box>
  );
}
