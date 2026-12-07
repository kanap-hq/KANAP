import type { SxProps, Theme } from '@mui/material';
import { getDotColor } from '../../../../utils/statusColors';

/**
 * The sections, overview band and tables of the project's Effort tab, shared with the Costs tab of
 * a project and a request: `kanap-section` (`-head`, `-title`, `-subtitle`), `kanap-effort-overview`
 * (`kanap-ov-*`), `kanap-table` (`r` for a figure column) and the baseline table.
 */
export const effortTabSx: SxProps<Theme> = (theme) => ({
  '& .kanap-section': {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  '& .kanap-section-head': {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '16px',
  },
  '& .kanap-section-title': {
    m: 0,
    fontSize: 14,
    fontWeight: 500,
    lineHeight: 1.4,
    color: theme.palette.kanap.text.primary,
  },
  '& .kanap-section-subtitle': {
    fontSize: 11,
    fontWeight: 400,
    color: theme.palette.kanap.text.tertiary,
    ml: '8px',
  },
  '& .kanap-link-teal': {
    appearance: 'none',
    border: 0,
    bgcolor: 'transparent',
    background: 'transparent',
    p: 0,
    m: 0,
    color: theme.palette.kanap.teal,
    fontFamily: theme.typography.fontFamily,
    fontSize: 12,
    fontWeight: 400,
    lineHeight: 1.4,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  '& .kanap-link-teal:hover': {
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
  },
  '& .kanap-link-teal:disabled': {
    color: theme.palette.kanap.text.tertiary,
    cursor: 'default',
    textDecoration: 'none',
  },
  '& .kanap-effort-overview': {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '28px',
    flexWrap: 'wrap',
    fontSize: 13,
    p: '14px 18px',
    bgcolor: theme.palette.kanap.bg.drawer,
    borderRadius: '8px',
    border: `1px solid ${theme.palette.kanap.border.soft}`,
    width: '100%',
    boxSizing: 'border-box',
  },
  '& .kanap-ov-group': {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  '& .kanap-ov-main': {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  '& .kanap-ov-label': {
    fontSize: 12,
    color: theme.palette.kanap.text.tertiary,
    whiteSpace: 'nowrap',
  },
  '& .kanap-ov-val': {
    fontWeight: 500,
    color: theme.palette.kanap.text.primary,
  },
  '& .kanap-ov-sub': {
    fontSize: 11,
    color: theme.palette.kanap.text.tertiary,
  },
  '& .kanap-ov-source': {
    fontSize: 10,
    color: theme.palette.kanap.text.tertiary,
    pl: 0,
  },
  '& .kanap-ov-meter': {
    width: 200,
    height: 4,
    borderRadius: '2px',
    overflow: 'hidden',
    bgcolor: theme.palette.kanap.sliderTrack,
  },
  '& .kanap-ov-meter-fill': {
    height: '100%',
    bgcolor: theme.palette.kanap.teal,
  },
  '& .kanap-alloc-grid': {
    display: 'grid',
    gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
    columnGap: '48px',
    rowGap: '24px',
  },
  '& .kanap-alloc-block + .kanap-alloc-block': {
    borderLeft: { xs: 0, md: `1px solid ${theme.palette.kanap.border.soft}` },
    pl: { xs: 0, md: '24px' },
  },
  '& .kanap-alloc-head': {
    display: 'flex',
    alignItems: 'baseline',
    gap: '10px',
    mb: '10px',
    flexWrap: 'wrap',
  },
  '& .kanap-alloc-title, & .kanap-alloc-total': {
    fontSize: 13,
    fontWeight: 500,
    color: theme.palette.kanap.text.primary,
  },
  '& .kanap-alloc-total': {
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: '4px',
  },
  '& .kanap-alloc-effort-input': {
    width: '52px',
    border: 0,
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
    borderRadius: 0,
    p: 0,
    bgcolor: 'transparent',
    color: theme.palette.kanap.text.primary,
    fontFamily: theme.typography.fontFamily,
    fontSize: 13,
    fontWeight: 500,
    lineHeight: 1.4,
    textAlign: 'right',
    outline: 'none',
  },
  '& .kanap-alloc-effort-input:focus': {
    borderBottomColor: theme.palette.kanap.teal,
  },
  '& .kanap-alloc-effort-input:disabled': {
    color: theme.palette.kanap.text.primary,
    borderBottomColor: 'transparent',
    WebkitTextFillColor: theme.palette.kanap.text.primary,
  },
  '& .kanap-alloc-tag': {
    fontSize: 11,
    color: theme.palette.kanap.text.tertiary,
  },
  '& .kanap-lead-tag': {
    fontSize: 10,
    color: theme.palette.kanap.text.tertiary,
    ml: '6px',
    fontWeight: 400,
  },
  '& .kanap-orphan-tag': {
    fontSize: 10,
    color: theme.palette.warning.main,
    ml: '6px',
    fontWeight: 400,
  },
  '& .kanap-alloc-warning': {
    mb: '8px',
    fontSize: 11,
    color: theme.palette.warning.main,
  },
  '& .kanap-table': {
    width: '100%',
    borderCollapse: 'collapse',
  },
  '& .kanap-table th': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    textAlign: 'left',
    p: '6px 8px',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .kanap-table th.r': { textAlign: 'right' },
  '& .kanap-table td': {
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.primary,
    p: '8px 8px',
    borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'middle',
  },
  '& .kanap-table td.r': { textAlign: 'right' },
  '& .kanap-table tr:hover td': {
    bgcolor: theme.palette.action.hover,
  },
  '& .kanap-text-tertiary': {
    color: theme.palette.kanap.text.tertiary,
  },
  '& .kanap-link-subtle': {
    color: theme.palette.kanap.text.primary,
    textDecoration: 'none',
  },
  '& .kanap-link-subtle:hover': {
    color: theme.palette.kanap.teal,
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
  },
  '& .kanap-bl-table': {
    width: 'auto',
    borderCollapse: 'collapse',
  },
  '& .kanap-bl-table th': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    textAlign: 'left',
    p: '6px 16px 6px 0',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .kanap-bl-table td': {
    fontSize: 13,
    p: '6px 16px 6px 0',
    borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
  },
  '& .kanap-bl-label': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    cursor: 'help',
    borderBottom: `1px dotted ${theme.palette.kanap.text.tertiary}`,
  },
  '& .kanap-bl-late': {
    color: theme.palette.kanap.danger,
    fontSize: 12,
  },
  '& .kanap-bl-ok': {
    color: getDotColor('success', theme.palette.mode),
    fontSize: 12,
  },
});
