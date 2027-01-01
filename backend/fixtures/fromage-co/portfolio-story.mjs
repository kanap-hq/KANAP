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
  { email: 'sophie.laurent@fromage-co.example', team: 'Business Applications', availability: 11 },
  { email: 'marc.petit@fromage-co.example', team: 'Development', availability: 10 },
  { email: 'pierre.martin@fromage-co.example', team: 'Infrastructure', availability: 11 },
  { email: 'lucas.bernard@fromage-co.example', team: 'Infrastructure', availability: 10 },
  { email: 'clara.dupont@fromage-co.example', team: 'Business Applications', availability: 14 },
  { email: 'amelie.rousseau@fromage-co.example', team: 'Development', availability: 13 },
  { email: 'hugo.mercier@fromage-co.example', team: 'Development', availability: 13 },
  { email: 'thomas.berger@fromage-co.example', team: 'Infrastructure', availability: 3 },
  { email: 'jan.bakker@kaasmeester.example', team: 'Business Applications', availability: 10, contract: 'External', dailyRate: 880 },
  { email: 'luca.ferrari@formaggio-supremo.example', team: 'Business Applications', availability: 8, contract: 'External', dailyRate: 1050 },
  { email: 'maria.casanova@fromage-co.example', team: 'Business Applications', availability: 6 },
  { email: 'isabelle.moreau@fromage-co.example', team: 'Business Applications', availability: 6 },
  { email: 'jacques.dubois@fromage-co.example', team: 'Business Applications', availability: 4 },
  { email: 'catherine.blanc@fromage-co.example', team: 'Business Applications', availability: 4 },
  { email: 'enora.lefloch@fromage-co.example', team: null, availability: 5 },
];

export const CONTRACT_RATES = { Internal: 480, External: 750, Apprentice: 180, Other: 400 };

/**
 * The two contractors of Workday Global Rollout. The budget line that pays each one covers the days
 * planned for them (30 % each of the project's 160 IT days), split between two budget years.
 */
export const WORKDAY_CONTRACTORS = [
  { email: 'jan.bakker@kaasmeester.example', line: 'Contractor · Workday project manager · TRV-500', previousYear: 16, currentYear: 32 },
  { email: 'luca.ferrari@formaggio-supremo.example', line: 'Contractor · Workday payroll consultant · TRV-500', previousYear: 16, currentYear: 32 },
];

/** The people named on each project (besides its leads), per side. */
export const PROJECT_TEAMS = {
  'Legacy CRM Decommission': {
    it: ['sophie.laurent@fromage-co.example', 'clara.dupont@fromage-co.example'],
    business: ['isabelle.moreau@fromage-co.example'],
  },
  'Connected cheese maturation monitoring': {
    it: ['marc.petit@fromage-co.example', 'pierre.martin@fromage-co.example'],
    business: ['jacques.dubois@fromage-co.example'],
  },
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
  // Nobody but the lead on the IT side: the roadmap names the project, whose whole load is on her.
  'Territory Planning Cockpit': {
    it: [],
    business: ['isabelle.moreau@fromage-co.example', 'maria.casanova@fromage-co.example'],
  },
  'Supplier contract workspace': {
    it: ['isabelle.moreau@fromage-co.example', 'maria.casanova@fromage-co.example'],
    business: ['maria.casanova@fromage-co.example', 'isabelle.moreau@fromage-co.example'],
  },
  'E-invoicing 2026': {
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
    it: ['lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example'],
    business: [],
  },
  'Endpoint Compliance Automation': {
    it: ['lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example'],
    business: [],
  },
  // Enora Le Floch carries IT work here, so the roadmap names her availability with its default settings.
  'Project Fondue': {
    it: ['hugo.mercier@fromage-co.example', 'jan.bakker@kaasmeester.example', 'enora.lefloch@fromage-co.example'],
    business: [],
  },
  'SAP Cheddar Migration': {
    it: ['sophie.laurent@fromage-co.example', 'jan.bakker@kaasmeester.example', 'luca.ferrari@formaggio-supremo.example', 'clara.dupont@fromage-co.example'],
    business: ['maria.casanova@fromage-co.example'],
  },
  // Catherine Blanc and, on the cave twin, Jacques Dubois test for the IT side as key users.
  'Digital Cheese Passport': {
    it: ['marc.petit@fromage-co.example', 'hugo.mercier@fromage-co.example', 'catherine.blanc@fromage-co.example'],
    business: ['jacques.dubois@fromage-co.example'],
  },
  'Virtualization Cluster Renewal': {
    it: ['pierre.martin@fromage-co.example', 'lucas.bernard@fromage-co.example', 'thomas.berger@fromage-co.example'],
    business: [],
  },
  'PostgreSQL 13 Retirement': {
    it: ['marc.petit@fromage-co.example', 'hugo.mercier@fromage-co.example'],
    business: [],
  },
  'Retailer Ordering Portal': {
    it: ['amelie.rousseau@fromage-co.example', 'hugo.mercier@fromage-co.example', 'isabelle.moreau@fromage-co.example'],
    business: ['isabelle.moreau@fromage-co.example'],
  },
  'SQL Server Consolidation': {
    it: ['lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example'],
    business: [],
  },
  'Sage to S/4HANA Convergence': {
    it: ['jan.bakker@kaasmeester.example', 'luca.ferrari@formaggio-supremo.example', 'sophie.laurent@fromage-co.example', 'jacques.dubois@fromage-co.example'],
    business: ['maria.casanova@fromage-co.example'],
  },
  'Shop Till Replacement': {
    it: [
      'hugo.mercier@fromage-co.example', 'amelie.rousseau@fromage-co.example', 'marc.petit@fromage-co.example', 'clara.dupont@fromage-co.example',
      'lucas.bernard@fromage-co.example', 'pierre.martin@fromage-co.example', 'thomas.berger@fromage-co.example',
    ],
    business: ['isabelle.moreau@fromage-co.example'],
  },
  'Cave Climate Digital Twin': {
    it: ['marc.petit@fromage-co.example', 'jacques.dubois@fromage-co.example', 'enora.lefloch@fromage-co.example'],
    business: ['jacques.dubois@fromage-co.example', 'catherine.blanc@fromage-co.example'],
  },
};

/** The people named on two requests, per side: the simulated AI Cheese Grading takes them along. */
export const REQUEST_TEAMS = {
  'AI Cheese Grading': {
    it: ['marc.petit@fromage-co.example', 'clara.dupont@fromage-co.example', 'catherine.blanc@fromage-co.example'],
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
 * each by score; AI Cheese Grading (about 43.96) enters above every project not started.
 */
export const PROJECT_SCORES = [
  score('E-invoicing 2026', ['Mandatory', 'High', '50-200k€', 'Not quantifiable', 'Medium', 'Critical', '>50 MD', '0-10 MD']),
  score('Zero Trust Fromage', ['50-200k€', 'Top', '50-200k€', 'Not quantifiable', 'Medium', 'Critical', '>50 MD', '0-10 MD']),
  score('Workday Global Rollout', ['200-500k€', 'High', '200-500k€', '2-5y', 'Medium', 'Critical', '>50 MD', '10-20 MD']),
  score('Fromage-as-a-Service', ['>500k€', 'High', '200-500k€', '1-2y', 'Medium', 'Medium', '>50 MD', '10-20 MD']),
  score('Endpoint Compliance Automation', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Medium', 'Medium', '20-50 MD', '0-10 MD']),
  score('Customer 360 Data Contracts', ['50-200k€', 'Medium', '50-200k€', '5-10y', 'Medium', 'Low', '>50 MD', '0-10 MD']),
  score('Supplier contract workspace', ['10-50k€', 'Medium', '50-200k€', '5-10y', 'Medium', 'Low', '>50 MD', '0-10 MD']),
  score('Territory Planning Cockpit', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Medium', 'Low', '0-10 MD', '0-10 MD']),
  score('Branch Network Segmentation', ['10-50k€', 'Medium', '50-200k€', 'Not quantifiable', 'Low', 'Low', '>50 MD', '0-10 MD']),
  score('PostgreSQL 13 Retirement', ['10-50k€', 'Low', '10-50k€', 'Not quantifiable', 'Medium', 'Low', '20-50 MD', '0-10 MD']),
  score('Pricing Rules API Refactor', ['10-50k€', 'Low', '50-200k€', 'Not quantifiable', 'Medium', 'Low', '20-50 MD', '0-10 MD']),
  score('SAP Cheddar Migration', ['>500k€', 'High', '>500k€', '>10y', 'Top', 'Medium', '>50 MD', '20-50 MD']),
  score('Digital Cheese Passport', ['Mandatory', 'Medium', '200-500k€', 'Not quantifiable', 'Top', 'Low', '>50 MD', '10-20 MD']),
  score('Project Fondue', ['200-500k€', 'Medium', '200-500k€', 'Not quantifiable', 'High', 'Low', '>50 MD', '10-20 MD']),
  score('Virtualization Cluster Renewal', ['10-50k€', 'Medium', '200-500k€', 'Not quantifiable', 'High', 'Low', '>50 MD', '0-10 MD']),
  score('Retailer Ordering Portal', ['50-200k€', 'Medium', '200-500k€', 'Not quantifiable', 'High', 'Low', '>50 MD', '10-20 MD']),
  score('SQL Server Consolidation', ['10-50k€', 'Low', '50-200k€', 'Not quantifiable', 'High', 'Low', '>50 MD', '0-10 MD']),
  score('Sage to S/4HANA Convergence', ['50-200k€', 'Low', '200-500k€', 'Not quantifiable', 'High', 'Low', '>50 MD', '10-20 MD']),
];

/**
 * The applications each project builds, changes or replaces, by name (12-applications.csv). Supplier
 * contract workspace and Pricing Rules API Refactor have no application of their own in the set.
 */
export const PROJECT_APPLICATIONS = {
  'Legacy CRM Decommission': ['Salesforce Sales Cloud', 'Salesforce Service Cloud'],
  'Connected cheese maturation monitoring': ['CaveGuard IoT', 'Cave Monitoring Dashboard'],
  'Fromage-as-a-Service': ['La Boutique du Fromage'],
  'Zero Trust Fromage': ['Okta Workforce Identity', 'Fortinet FortiGate', 'Sophos Intercept X'],
  'Workday Global Rollout': ['Workday HCM', 'Legacy HR System'],
  'SAP Cheddar Migration': ['SAP S/4HANA', 'AS/400 Order Management'],
  'Digital Cheese Passport': ['CheeseTrack', 'CaveGuard IoT'],
  'Project Fondue': ['Snowflake'],
  'Territory Planning Cockpit': ['Salesforce Sales Cloud'],
  'Customer 360 Data Contracts': ['Salesforce Sales Cloud', 'Salesforce Service Cloud', 'Snowflake'],
  'Branch Network Segmentation': ['Fortinet FortiGate', 'Cisco Meraki'],
  'Endpoint Compliance Automation': ['Sophos Intercept X'],
  'E-invoicing 2026': ['SAP S/4HANA', 'Factuvallon'],
  'Cave Climate Digital Twin': ['CaveGuard IoT'],
  'Virtualization Cluster Renewal': ['VMware vSphere'],
  'PostgreSQL 13 Retirement': ['Fromage B2B Portal'],
  'Retailer Ordering Portal': ['Fromage B2B Portal'],
  'SQL Server Consolidation': ['CheeseTrack', 'Sage X3', 'QualityLab LIMS'],
  'Sage to S/4HANA Convergence': ['Sage X3', 'SAP S/4HANA'],
  'Shop Till Replacement': ['SAP S/4HANA'],
};

/** The dependencies between projects: [the project that waits, the project it waits for]. */
export const PROJECT_DEPENDENCIES = [
  ['Territory Planning Cockpit', 'Customer 360 Data Contracts'],
  ['Project Fondue', 'SAP Cheddar Migration'],
  ['Retailer Ordering Portal', 'Pricing Rules API Refactor'],
  ['Sage to S/4HANA Convergence', 'SAP Cheddar Migration'],
];

function score(name, labels) {
  const criteria = ['Business value', 'Strategic alignment', 'Project costs', 'ROI', 'Risk level', 'Urgency', 'Time estimation IT', 'Time estimation Business'];
  return { name, values: Object.fromEntries(criteria.map((criterion, index) => [criterion, labels[index]])) };
}
