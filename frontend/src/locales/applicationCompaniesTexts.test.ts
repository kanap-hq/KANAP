import { describe, expect, it } from 'vitest';
import enCommon from './en/common.json';
import frCommon from './fr/common.json';
import deCommon from './de/common.json';
import esCommon from './es/common.json';
import enIt from './en/it.json';
import frIt from './fr/it.json';
import deIt from './de/it.json';
import esIt from './es/it.json';

// The server's specs read these texts word for word (the columns of the import screen, the refusals
// of a change in bulk, Kad's cards): they are the same in the four languages.
const COMMON = { en: enCommon, fr: frCommon, de: deCommon, es: esCommon } as const;
const IT = { en: enIt, fr: frIt, de: deIt, es: esIt } as const;

const COLUMNS = {
  en: ['Companies', 'Departments'],
  fr: ['Sociétés', 'Départements'],
  de: ['Unternehmen', 'Abteilungen'],
  es: ['Empresas', 'Departamentos'],
} as const;
const REFUSALS = {
  en: ['Company disabled', 'Company deleted since'],
  fr: ['Société désactivée', 'Société supprimée depuis'],
  de: ['Unternehmen deaktiviert', 'Unternehmen inzwischen gelöscht'],
  es: ['Empresa desactivada', 'Empresa eliminada desde entonces'],
} as const;

describe('the texts of the companies and departments of applications', () => {
  for (const language of ['en', 'fr', 'de', 'es'] as const) {
    it(`names the columns of the list and of the import file, and the refusals of a change in bulk, in ${language}`, () => {
      const common = COMMON[language] as any;
      const it_ = IT[language] as any;
      const [companies, departments] = COLUMNS[language];
      expect(it_.pages.applications.columns.companies).toBe(companies);
      expect(it_.pages.applications.columns.departments).toBe(departments);
      expect(common.csv.fields.applications.companies).toBe(companies);
      expect(common.csv.fields.applications.departments).toBe(departments);
      expect(common.bulkEdit.refusals.company_inactive).toBe(REFUSALS[language][0]);
      expect(common.bulkEdit.refusals.company_not_found).toBe(REFUSALS[language][1]);
      // The tab "Ownership & audience" is gone: its text is read nowhere.
      expect(it_.workspace.application.tabs.ownership).toBeUndefined();
    });
  }
});
