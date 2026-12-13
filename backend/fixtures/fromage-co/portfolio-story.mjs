// The Fromage & Co portfolio as the roadmap reads it, written by the runner (setup-tenant.mjs)
// through the API: the delivery teams and the contributor cards, the people named on the projects
// and on two requests, the scores of the projects and the dependencies between them. The roadmap
// scenario spec (src/portfolio/__tests__/sample-roadmap-scenario.spec.ts) computes the roadmap from
// the same values. Project and request names are the English ones of the CSV files, translated by
// the runner; team texts go through its `t`, so the translation generator reads them here
// (translations/fields.mjs, RUNNER_FILES).

/** The delivery teams: the key the contributors name, the name and description in the dataset language. */
export function portfolioTeams(t) {
  return [
    { key: 'Business Applications', name: t('Business Applications'), description: t('Business Applications delivery team') },
    { key: 'Development', name: t('Development'), description: t('Development delivery team') },
    { key: 'Infrastructure', name: t('Infrastructure'), description: t('Infrastructure delivery team') },
  ];
}

/**
 * The contributor cards: team (a key of portfolioTeams, null for none) and project availability
 * in days per month. Enora Le Floch is the one card left at the default 5 days and without a
 * team: the roadmap names her as an availability never entered. The four other users of
 * 10-users.csv have no card.
 */
export const CONTRIBUTORS = [
  { email: 'sophie.laurent@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'marc.petit@fromage-co.example', team: 'Development', availability: 10 },
  { email: 'pierre.martin@fromage-co.example', team: 'Infrastructure', availability: 10 },
  { email: 'lucas.bernard@fromage-co.example', team: 'Infrastructure', availability: 15 },
  { email: 'clara.dupont@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'amelie.rousseau@fromage-co.example', team: 'Development', availability: 15 },
  { email: 'hugo.mercier@fromage-co.example', team: 'Development', availability: 15 },
  { email: 'thomas.berger@fromage-co.example', team: 'Infrastructure', availability: 10 },
  { email: 'jan.bakker@kaasmeester.example', team: 'Business Applications', availability: 20, contract: 'External', dailyRate: 880 },
  { email: 'luca.ferrari@formaggio-supremo.example', team: 'Business Applications', availability: 10, contract: 'External', dailyRate: 1050 },
  { email: 'maria.casanova@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'isabelle.moreau@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'jacques.dubois@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'catherine.blanc@fromage-co.example', team: 'Business Applications', availability: 10 },
  { email: 'enora.lefloch@fromage-co.example', team: null, availability: 5 },
];

export const CONTRACT_RATES = { Internal: 480, External: 750, Apprentice: 180, Other: 400 };

/** Workday's monthly reviews on the first Wednesday of the last six complete months. */
export function workdayReviews(day, t) {
  const [year, month] = day.split('-').map(Number);
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - 6 + index, 1));
    date.setUTCDate(1 + (3 - date.getUTCDay() + 7) % 7);
    return {
      day: date.toISOString().slice(0, 10),
      notes: `${t('Workday payroll review')} (${index + 1}/6)`,
    };
  });
}

/** The people named on each project (besides its leads), per side. */
export const PROJECT_TEAMS = {
  'Fromage-as-a-Service': {
    it: ['amelie.rousseau@fromage-co.example', 'clara.dupont@fromage-co.example', 'hugo.mercier@fromage-co.example'],
    business: ['isabelle.moreau@fromage-co.example'],
  },
  'Zero Trust Fromage': {
    it: ['lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example', 'thomas.berger@fromage-co.example'],
    business: ['enora.lefloch@fromage-co.example'],
  },
  'Workday Global Rollout': {
    it: ['sophie.laurent@fromage-co.example', 'jan.bakker@kaasmeester.example', 'luca.ferrari@formaggio-supremo.example'],
    business: ['maria.casanova@fromage-co.example'],
  },
  'Territory Planning Cockpit': {
    it: [],
    business: ['isabelle.moreau@fromage-co.example', 'maria.casanova@fromage-co.example'],
  },
  'Espace contrats fournisseurs': {
    it: [],
    business: ['maria.casanova@fromage-co.example', 'isabelle.moreau@fromage-co.example'],
  },
  'Facturation électronique 2026': {
    it: ['sophie.laurent@fromage-co.example', 'pierre.martin@fromage-co.example'],
    business: ['maria.casanova@fromage-co.example'],
  },
  'Pricing Rules API Refactor': {
    it: ['amelie.rousseau@fromage-co.example', 'clara.dupont@fromage-co.example', 'hugo.mercier@fromage-co.example'],
    business: [],
  },
  'Customer 360 Data Contracts': {
    it: ['clara.dupont@fromage-co.example', 'jan.bakker@kaasmeester.example', 'luca.ferrari@formaggio-supremo.example'],
    business: [],
  },
  'Branch Network Segmentation': {
    it: ['lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example', 'thomas.berger@fromage-co.example'],
    business: [],
  },
  'Endpoint Compliance Automation': {
    it: ['sophie.laurent@fromage-co.example', 'pierre.martin@fromage-co.example', 'lucas.bernard@fromage-co.example'],
    business: [],
  },
  // Enora Le Floch carries IT work here, so the roadmap names her availability with its default settings.
  'Project Fondue': {
    it: ['enora.lefloch@fromage-co.example'],
    business: [],
  },
  'Cave Climate Digital Twin': {
    it: ['marc.petit@fromage-co.example'],
    business: ['jacques.dubois@fromage-co.example', 'catherine.blanc@fromage-co.example'],
  },
};

/** The people named on two requests, per side: the simulated AI Cheese Grading takes them along. */
export const REQUEST_TEAMS = {
  'AI Cheese Grading': {
    it: ['marc.petit@fromage-co.example'],
    business: ['jacques.dubois@fromage-co.example'],
  },
  'Smart Packaging Automation': {
    it: ['hugo.mercier@fromage-co.example', 'amelie.rousseau@fromage-co.example'],
    business: ['catherine.blanc@fromage-co.example'],
  },
};

/**
 * The score of every project the roadmap computes, on the default criteria (labels as in
 * DEMAND_SCORES of demand-scores.mjs; the two time estimations follow the project's effort). The
 * converted project keeps the score of its demand. Started projects come first, then the others,
 * each by score, so the scores keep the order of the planning mock-up; AI Cheese Grading (about
 * 43.96) enters above every project not started.
 */
export const PROJECT_SCORES = [
  score('Zero Trust Fromage', ['50-200k€', 'Top', '50-200k€', 'Not quantifiable', 'Medium', 'Critical', '10-20 MD', '0-10 MD']),
  score('Workday Global Rollout', ['200-500k€', 'High', '200-500k€', '2-5y', 'Medium', 'Critical', '20-50 MD', '10-20 MD']),
  score('Fromage-as-a-Service', ['>500k€', 'High', '200-500k€', '1-2y', 'Medium', 'Medium', '20-50 MD', '10-20 MD']),
  score('Facturation électronique 2026', ['10-50k€', 'High', '50-200k€', 'Not quantifiable', 'Medium', 'Critical', '20-50 MD', '0-10 MD']),
  score('Customer 360 Data Contracts', ['10-50k€', 'Medium', '50-200k€', '5-10y', 'Medium', 'Low', '0-10 MD', '0-10 MD']),
  score('Espace contrats fournisseurs', ['10-50k€', 'Medium', '50-200k€', '5-10y', 'Medium', 'Low', '10-20 MD', '0-10 MD']),
  score('Endpoint Compliance Automation', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Medium', 'Medium', '10-20 MD', '0-10 MD']),
  score('Branch Network Segmentation', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Low', 'Low', '10-20 MD', '0-10 MD']),
  score('Territory Planning Cockpit', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Medium', 'Low', '10-20 MD', '0-10 MD']),
  score('Pricing Rules API Refactor', ['10-50k€', 'Low', '50-200k€', 'Not quantifiable', 'Medium', 'Low', '10-20 MD', '0-10 MD']),
  score('SAP Cheddar Migration', ['>500k€', 'High', '>500k€', '>10y', 'Top', 'Low', '20-50 MD', '10-20 MD']),
  score('Digital Cheese Passport', ['10-50k€', 'Medium', '200-500k€', 'Not quantifiable', 'Top', 'Low', '10-20 MD', '0-10 MD']),
  score('Project Fondue', ['50-200k€', 'Low', '>500k€', 'Not quantifiable', 'Top', 'Low', '10-20 MD', '0-10 MD']),
];

/** The dependencies between projects: [the project that waits, the project it waits for]. */
export const PROJECT_DEPENDENCIES = [
  ['Territory Planning Cockpit', 'Customer 360 Data Contracts'],
  ['Project Fondue', 'SAP Cheddar Migration'],
];

function score(name, labels) {
  const criteria = ['Business value', 'Strategic alignment', 'Project costs', 'ROI', 'Risk level', 'Urgency', 'Time estimation IT', 'Time estimation Business'];
  return { name, values: Object.fromEntries(criteria.map((criterion, index) => [criterion, labels[index]])) };
}
