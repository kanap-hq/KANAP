import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const t = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en' } }),
}));
vi.mock('../../../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })) } }));

import KnowledgeFolderMoveDialog from './KnowledgeFolderMoveDialog';
import KnowledgeMoveDialog from './KnowledgeMoveDialog';

const library = (id: string, name: string, slug: string) => ({ id, name, slug, is_system: false, display_order: 0, can_write: true });
const LIBRARIES = [
  library('lib-docs', 'Documents', 'documents'),
  library('lib-sd', 'Service desk', 'service-desk'),
  library('lib-managed', 'Managed', 'managed-docs'),
  library('lib-templates', 'Templates', 'templates'),
];
const shared = {
  open: true,
  onClose: () => undefined,
  onConfirm: () => undefined,
  libraries: LIBRARIES,
  activeLibraryId: null,
  canChangeLibrary: true,
  templateLibraryId: 'lib-templates',
};

/** The libraries the window offers to move to. */
function offered(dialog: React.ReactElement) {
  const view = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient()}>{dialog}</QueryClientProvider>
    </ThemeProvider>,
  );
  fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
  const names = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
  view.unmount();
  return names;
}

describe('move windows of the knowledge list', () => {
  it.each([
    ['lib-docs', ['Documents', 'Service desk']],
    ['lib-managed', ['Documents', 'Service desk', 'Managed']],
  ])('offers neither the managed documents nor the templates as a target, from %s', (from, names) => {
    const row = { id: 'doc-1', item_ref: 'DOC-1', title: 'Doc', library_id: from, library_name: 'Library', folder_id: null };
    expect(offered(<KnowledgeMoveDialog {...shared} selectedRows={[row]} />)).toEqual(names);
    expect(offered(<KnowledgeFolderMoveDialog {...shared} folder={{ id: 'fld-1', name: 'Folder', library_id: from, library_name: 'Library' }} />)).toEqual(names);
  });
});
