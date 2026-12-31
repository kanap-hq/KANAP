import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';
import { frenchSpacing } from '../i18n/formatters';
import enMasterData from '../locales/en/master-data.json';
import frMasterData from '../locales/fr/master-data.json';
import deMasterData from '../locales/de/master-data.json';
import esMasterData from '../locales/es/master-data.json';

// Column titles written by the suppliers template (`backend/src/suppliers/supplier-csv-headers.ts`).
const TEMPLATE_TITLES = {
  en: { status: 'Status', disabledAt: 'Disabled on' },
  fr: { status: 'Statut', disabledAt: 'Désactivé le' },
  de: { status: 'Status', disabledAt: 'Deaktiviert am' },
  es: { status: 'Estado', disabledAt: 'Desactivado el' },
} as const;

const dialogs = vi.hoisted(() => ({ import: null as null | Record<string, unknown> }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'fr', resolvedLanguage: 'fr' } }),
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' } }) }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'fr' }));
vi.mock('../components/PageHeader', () => ({ default: () => null }));
vi.mock('../components/ServerDataGrid', () => ({ default: () => null }));
vi.mock('../components/DeleteSelectedButton', () => ({ default: () => null }));
vi.mock('../components/csv/CsvExportDialog', () => ({ default: () => null }));
vi.mock('../components/csv/CsvImportDialog', () => ({
  default: (props: Record<string, unknown>) => { dialogs.import = props; return null; },
}));

import SuppliersPage from './SuppliersPage';

const hints = {
  en: enMasterData.suppliers.importHint,
  fr: frMasterData.suppliers.importHint,
  de: deMasterData.suppliers.importHint,
  es: esMasterData.suppliers.importHint,
};

describe('suppliers CSV import dialog', () => {
  beforeEach(() => {
    dialogs.import = null;
  });

  it('passes the suppliers hint to the import dialog', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <SuppliersPage />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(dialogs.import).toMatchObject({
      endpoint: '/suppliers',
      example: 'suppliers',
      hint: 'suppliers.importHint',
    });
  });

  it('names the status and end-of-validity columns by the template titles', () => {
    for (const language of ['en', 'fr', 'de', 'es'] as const) {
      const hint = hints[language];
      const titles = TEMPLATE_TITLES[language];
      expect(hint.includes(titles.status)).toBe(true);
      expect(hint.includes(titles.disabledAt)).toBe(true);
      expect(hint.includes('enabled')).toBe(true);
      expect(hint.includes('disabled')).toBe(true);
      expect(hint.includes('disabled_at')).toBe(false);
      expect(/\bstatus\b/.test(hint)).toBe(false);
    }
  });

  it('says one fact per line: the status values, the end of validity, the contacts', () => {
    expect(hints.en).toBe(
      'Status: enabled or disabled.\nDisabled on: the end of validity.\nContact columns: the e-mail of a contact that already exists in Contacts.',
    );
    expect(hints.fr).toBe(
      'Statut : enabled ou disabled.\nDésactivé le : la fin de validité.\nColonnes de contact : l\'e-mail d\'un contact qui existe déjà dans Contacts.',
    );
    expect(hints.de).toBe(
      'Status: enabled oder disabled.\nDeaktiviert am: das Gültigkeitsende.\nKontaktspalten: die E-Mail-Adresse eines Kontakts, der unter Kontakte bereits existiert.',
    );
    expect(hints.es).toBe(
      'Estado: enabled o disabled.\nDesactivado el: el fin de validez.\nColumnas de contacto: el correo electrónico de un contacto que ya existe en Contactos.',
    );
  });

  it('puts a no-break space before the French colon', () => {
    const shown = frenchSpacing(hints.fr);
    expect(shown).toBe(hints.fr.replace(/ :/g, '\u00a0:'));
    expect(shown.includes('Statut\u00a0:')).toBe(true);
  });
});
