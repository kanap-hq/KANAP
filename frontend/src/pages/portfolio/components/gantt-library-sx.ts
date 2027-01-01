/** What both Gantt charts correct in the styles of the library. */
export const GANTT_LIBRARY_SX = {
  // An empty layer of the library covers the diamond and would keep its tooltip from opening.
  '& .wx-bar.wx-milestone .wx-content': { pointerEvents: 'none' },
  '& .wx-willow-dark-theme': {
    height: '100%',
    fontFamily: 'inherit',
    // The task template paints the diamond. The theme would add its purple one behind it.
    '--wx-gantt-milestone-color': 'transparent',
    // The library draws its grid with this border, and the theme takes it from a variable that
    // the stylesheet of the chart does not define.
    '--wx-gantt-border': '1px solid var(--wx-gantt-border-color)',
  },
} as const;
