import { createElement, type ReactNode } from 'react';
import { WillowDark } from '@svar-ui/react-gantt';

/** The dark theme of the library, without its icon font: the arrows are drawn below. */
export const GanttDarkTheme = ({ children }: { children?: ReactNode }) => createElement(WillowDark, { fonts: false }, children);

/** What both Gantt charts correct in the styles of the library. */
export const GANTT_LIBRARY_SX = {
  // An empty layer of the library covers the diamond and would keep its tooltip from opening.
  '& .wx-bar.wx-milestone .wx-content': { pointerEvents: 'none' },
  // The library leaves the diamond at the top of its box.
  '& .wx-bar.wx-milestone': { display: 'flex', alignItems: 'center' },
  // The arrows that fold a project and show the sort of a column: the library leaves them to an
  // icon font it fetches from its own server.
  '& .wx-toggle-icon, & .wx-sort [class*="wxi-arrow-"]': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    '&::before': {
      content: '""',
      borderStyle: 'solid',
      borderColor: 'currentColor transparent transparent',
      borderWidth: '5px 4px 0',
    },
    '&.wxi-menu-right::before': { transform: 'rotate(-90deg)' },
    '&.wxi-arrow-up::before': { transform: 'rotate(180deg)' },
  },
  // The header's padding, which only the dark theme gives: counted in the width, it does not push
  // the end of the header under the chart.
  '& .wx-table .wx-header .wx-cell': {
    boxSizing: 'border-box',
    '--wx-grid-cell-padding-x': '12px',
    '--wx-grid-header-sort-padding-right': '4px',
  },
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
