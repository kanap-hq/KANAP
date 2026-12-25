import { alpha, type SxProps, type Theme } from '@mui/material/styles';
import { MONO_FONT_FAMILY } from '../config/ThemeContext';

/** Lines longer than this tire the eye: the text stops there, tables, code and images do not. */
const LINE_MAX_WIDTH = 860;
/** The page beside its outline, too narrow for wide margins. */
const NARROW = '@container (max-width: 700px)';

/** Blocks that follow each other: those of the text, and those of a note. */
const eachBlock = (selector: string) => (
  `& .kanap-mdx-content > ${selector}, & [class*="_admonition"] [contenteditable] > ${selector}`
);

/**
 * The sheet of a document (`MarkdownEditor` `page`): the bar of tools above the text, in place while
 * the page scrolls, and a text as high as what it holds, in the type of the application.
 */
export const pageEditorSx = (readOnly: boolean): SxProps<Theme> => (theme) => {
  const { bg, border, text, teal, orange } = theme.palette.kanap;
  const surface = readOnly ? bg.primary : bg.composer;
  const isDark = theme.palette.mode === 'dark';
  return {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    border: `1px solid ${border.default}`,
    borderRadius: '8px',
    bgcolor: surface,
    ...(readOnly ? {} : { '&:focus-within': { borderColor: teal } }),
    '& button': { fontFamily: 'inherit' },

    '& .kanap-mdx-toolbar': {
      top: 'var(--page-sticky-top, 0px)',
      width: 'auto',
      overflow: 'visible',
      flexWrap: 'wrap',
      gap: '2px',
      p: '4px 6px',
      borderBottom: `1px solid ${border.default}`,
      borderRadius: '7px 7px 0 0',
      bgcolor: surface,
    },
    '& .kanap-mdx-toolbar svg': { width: 20, height: 20 },
    '& .kanap-mdx-toolbar [role="separator"]': { m: '4px 2px' },
    '& .kanap-mdx-tools': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px', flex: '1 1 0', minWidth: 0, '& > *': { m: 0 } },
    '& .kanap-mdx-code-tools': { position: 'absolute', top: '6px', left: '6px' },

    '& .kanap-mdx-content': {
      p: '30px 48px 48px',
      [NARROW]: { p: '20px 18px 28px' },
      // A click under a short text still lands in it.
      minHeight: 'max(320px, 55vh)',
      outline: 'none',
      color: text.primary,
      fontSize: 14,
      lineHeight: 1.65,
      overflowWrap: 'break-word',
    },
    '& [class*="_placeholder_"]': { color: text.tertiary },
    [eachBlock('*')]: { my: 0 },
    [eachBlock('* + *')]: { mt: '0.8em' },
    [eachBlock(':is(p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote)')]: { maxWidth: LINE_MAX_WIDTH },
    '& :is(h1, h2, h3, h4, h5, h6)': { fontSize: '1em', fontWeight: 600, lineHeight: 1.4 },
    '& h1': { fontSize: '1.4em', fontWeight: 500, lineHeight: 1.3 },
    '& h2': { fontSize: '1.2em', fontWeight: 500, lineHeight: 1.35 },
    '& :is(h4, h5, h6)': { fontWeight: 500, color: text.secondary },
    [eachBlock('* + :is(h1, h2)')]: { mt: '1.7em' },
    [eachBlock('* + :is(h3, h4, h5, h6)')]: { mt: '1.6em' },
    '& strong': { fontWeight: 600 },
    '& :is(ul, ol)': { pl: '22px', my: 0 },
    '& li': { m: 0, '& + li, & > :is(ul, ol)': { mt: '4px' } },
    // The box of a checklist sits on its line of text.
    '& li[role="checkbox"]': { ml: '-22px', pl: '24px', pr: 0, '&::before': { top: '3px' }, '&::after': { top: '5px' } },
    '& li[aria-checked="false"]::before': { borderColor: text.tertiary },
    // They leave the lines of a paragraph evenly spaced.
    '& :is(sub, sup)': { fontSize: '0.8em', lineHeight: 0 },
    '& blockquote': { borderLeft: `3px solid ${border.strong}`, pl: '14px', mx: 0, color: text.secondary },
    '& hr': { border: 0, borderTop: `1px solid ${border.default}` },
    [eachBlock('* + hr')]: { mt: '1.6em' },
    [eachBlock('hr + *')]: { mt: '1.6em' },
    '& a': { color: teal, textDecoration: 'underline', textUnderlineOffset: '2px' },
    '& mark': { color: 'inherit', bgcolor: alpha(orange, isDark ? 0.32 : 0.28), borderRadius: '2px' },
    '& img': { maxWidth: '100%', height: 'auto', borderRadius: '4px' },
    '& code': { fontFamily: MONO_FONT_FAMILY, fontSize: '0.9em', bgcolor: theme.palette.action.hover, borderRadius: '4px', px: '4px', py: '1px' },
    // The library styles the span inside these elements too.
    '& :is(code, sub, sup) > span': { p: 0, bgcolor: 'transparent', fontSize: 'inherit', verticalAlign: 'baseline !important' },

    // Wider than the sheet, a table scrolls in its own box: each column keeps a width to read in.
    '& [data-lexical-decorator]:has(> table)': { overflowX: 'auto' },
    '& table': { width: '100%', tableLayout: 'auto', fontSize: '0.93em', lineHeight: 1.5 },
    '&&& tbody > tr > :is(th, td):not([data-tool-cell])': {
      minWidth: 96,
      border: `1px solid ${border.default}`,
      p: '7px 12px',
      verticalAlign: 'top',
    },
    '&&& tbody > tr > th:not([data-tool-cell])': { bgcolor: bg.drawer, color: text.secondary, fontWeight: 500 },

    '& [class*="_admonition"]': {
      m: 0,
      p: '10px 14px',
      bgcolor: bg.drawer,
      border: `1px solid ${border.default}`,
      // What tells a warning from a note.
      borderLeft: '3px solid var(--admonitionBorder)',
      borderRadius: '8px',
      '& [contenteditable]': { p: 0, bgcolor: 'transparent' },
    },

    '& [class*="_codeMirrorWrapper_"]': {
      m: 0,
      p: '10px 12px',
      bgcolor: bg.drawer,
      border: `1px solid ${border.default}`,
      borderRadius: '8px',
    },
    // Above the code: over it, they would cover the end of its first lines.
    '& [class*="_codeMirrorToolbar_"]': readOnly
      ? { display: 'none' }
      : { position: 'static', justifyContent: 'flex-end', p: 0, bgcolor: 'transparent', '& > button': { bgcolor: 'transparent' } },
    '& .kanap-mdx-root.kanap-mdx-root .cm-editor': { p: 0, backgroundColor: 'transparent !important' },
    '& .kanap-mdx-root.kanap-mdx-root .cm-gutters': { backgroundColor: 'transparent !important', border: 0 },
    // Its colours are those of a light theme, too pale on white and too dim on a dark ground: every
    // one of them reaches 4.5:1 with this.
    '& .cm-content': { filter: isDark ? 'brightness(1.7)' : 'brightness(0.55) saturate(1.5)' },
    '& .kanap-mdx-root.kanap-mdx-root .cm-editor:not(.cm-focused) :is(.cm-activeLine, .cm-activeLineGutter)': { backgroundColor: 'transparent !important' },
    '& .cm-scroller': { fontFamily: MONO_FONT_FAMILY, fontSize: 12.6, lineHeight: 1.5 },

    '& .mdxeditor-source-editor': { p: '18px 24px 36px', minHeight: 'max(320px, 55vh)' },
  };
};
