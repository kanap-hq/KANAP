// The people of the Fromage & Co data set, written by the runner (setup-tenant.mjs) through the
// API: the skills of the contributors and the headcount of each department. The headcounts of
// 08b-department-headcounts.csv add up to the headcount of their company in 01-companies.csv.
// Texts go through the runner's `t`, so the translation generator reads them here
// (translations/fields.mjs, RUNNER_FILES).

/** The skills catalog, one row per skill: the key the cards below use, category and name. */
export function portfolioSkills(t) {
  return [
    { key: 'sap', category: t('Business Applications'), name: t('SAP S/4HANA') },
    { key: 'workday', category: t('Business Applications'), name: t('Workday HCM') },
    { key: 'integration', category: t('Business Applications'), name: t('Integration and middleware') },
    { key: 'backend', category: t('Development'), name: t('Backend development') },
    { key: 'frontend', category: t('Development'), name: t('Frontend development') },
    { key: 'data', category: t('Development'), name: t('Data engineering') },
    { key: 'network', category: t('Infrastructure'), name: t('Network administration') },
    { key: 'virtualization', category: t('Infrastructure'), name: t('Servers and virtualization') },
    { key: 'database', category: t('Infrastructure'), name: t('Database administration') },
    { key: 'security', category: t('Infrastructure'), name: t('Cybersecurity') },
    { key: 'projects', category: t('Project management'), name: t('Project management') },
    { key: 'analysis', category: t('Project management'), name: t('Business analysis') },
  ];
}

/** The skills of each contributor card, with the proficiency from 1 (basic) to 4 (expert). */
export const CONTRIBUTOR_SKILLS = {
  'sophie.laurent@fromage-co.example': { sap: 4, projects: 4, workday: 3, analysis: 3, integration: 2 },
  'marc.petit@fromage-co.example': { backend: 4, data: 3, integration: 3, database: 2 },
  'pierre.martin@fromage-co.example': { virtualization: 4, database: 3, network: 3, security: 2 },
  'lucas.bernard@fromage-co.example': { security: 4, network: 4, virtualization: 2, projects: 2 },
  'clara.dupont@fromage-co.example': { analysis: 4, integration: 3, sap: 2, projects: 2 },
  'amelie.rousseau@fromage-co.example': { frontend: 4, backend: 3, projects: 3 },
  'hugo.mercier@fromage-co.example': { backend: 4, integration: 3, data: 3, frontend: 2 },
  'thomas.berger@fromage-co.example': { projects: 4, security: 3, virtualization: 2 },
  'jan.bakker@kaasmeester.example': { workday: 4, projects: 3, sap: 3, integration: 2 },
  'luca.ferrari@formaggio-supremo.example': { workday: 4, sap: 3, analysis: 3 },
  'maria.casanova@fromage-co.example': { analysis: 4, projects: 3, sap: 2 },
  'isabelle.moreau@fromage-co.example': { analysis: 3, projects: 3, frontend: 1 },
  'jacques.dubois@fromage-co.example': { analysis: 3, projects: 2, sap: 1 },
  'catherine.blanc@fromage-co.example': { analysis: 4, projects: 2, data: 1 },
  'enora.lefloch@fromage-co.example': { analysis: 2, data: 2, sap: 1 },
};

/**
 * Creates the skills the tenant lacks. Gives, for a contributor's e-mail, the skills of the card
 * as the contributor route takes them.
 */
export async function ensureSkills({ t, apiGet, apiPost, ok }) {
  const existing = (await apiGet('/portfolio/skills')).items;
  const ids = new Map();
  for (const { key, category, name } of portfolioSkills(t)) {
    const skill = existing.find((item) => item.category === category && item.name === name)
      ?? await apiPost('/portfolio/skills', { category, name });
    ids.set(key, skill.id);
  }
  ok(`Skills ensured (${ids.size})`);
  return (email) => Object.entries(CONTRIBUTOR_SKILLS[email] ?? {})
    .map(([key, proficiency]) => ({ skill_id: ids.get(key), proficiency }));
}

/**
 * Writes the headcount of each department for the years of 08b-department-headcounts.csv (already
 * moved to the load's years), so an application used by some departments shows its users.
 */
export async function ensureDepartmentHeadcounts({ readCsv, getAll, apiPatch, warn, ok }) {
  const departments = await getAll('/departments?limit=1000');
  const companies = await getAll('/companies?limit=500');
  let written = 0;
  for (const row of readCsv('08b-department-headcounts.csv')) {
    const company = companies.find((item) => item.name === row.company_name);
    const department = departments.find((item) => item.company_id === company?.id && item.name === row.department_name);
    if (!department) {
      warn(`Department '${row.department_name}' of '${row.company_name}' not found; its headcount was not set`);
      continue;
    }
    for (const [column, value] of Object.entries(row)) {
      const year = /^headcount_(\d{4})$/.exec(column)?.[1];
      if (!year) continue;
      await apiPatch(`/department-metrics/${department.id}?year=${year}`, { headcount: Number(value) });
      written += 1;
    }
  }
  ok(`Department headcounts ensured (${written})`);
}
