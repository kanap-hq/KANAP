// The phases and the milestones of the Fromage & Co projects, written by the runner
// (setup-tenant.mjs) through the API. Dates of the portfolio, moved like the portfolio files when
// they are sent. Texts go through the runner's `t`, so the translation generator reads them here
// (translations/fields.mjs, RUNNER_FILES).

import { caveProjectPhases } from './sample-story.mjs';

/** The phases of each project: name, planned start, planned end, status. */
export function projectPhases(t) {
  return {
    'Legacy CRM Decommission': [
      [t('Data cleaning and design'), '2024-01-15', '2024-06-28', 'completed'],
      [t('Migration to Salesforce'), '2024-07-01', '2025-01-31', 'completed'],
      [t('Sales team switchover'), '2025-02-03', '2025-03-31', 'completed'],
    ],
    'Connected cheese maturation monitoring': [
      [t('Sensor choice and cellar survey'), '2024-09-02', '2024-12-20', 'completed'],
      [t('Installation in the two pilot cellars'), '2025-01-06', '2025-06-30', 'completed'],
    ],
    'Fromage-as-a-Service': [
      [t('Discovery & UX Design'), '2025-06-02', '2025-09-30', 'completed'],
      [t('MVP Development'), '2025-09-01', '2026-08-31', 'completed'],
      [t('Beta Testing'), '2026-09-01', '2027-01-29', 'in_progress'],
      [t('Launch & Scale'), '2027-02-01', '2027-02-26', 'pending'],
    ],
    'Zero Trust Fromage': [
      [t('Assessment & Architecture'), '2025-04-01', '2025-08-31', 'completed'],
      [t('Network Segmentation'), '2025-09-01', '2026-09-30', 'completed'],
      [t('Identity Hardening'), '2026-10-01', '2027-02-26', 'in_progress'],
      [t('Validation & Audit'), '2027-03-01', '2027-04-02', 'pending'],
    ],
    'Workday Global Rollout': [
      [t('France Go-Live'), '2025-04-01', '2025-12-31', 'completed'],
      [t('Netherlands Rollout'), '2026-01-05', '2026-10-30', 'completed'],
      [t('Italy Rollout'), '2026-09-01', '2027-01-29', 'in_progress'],
      [t('US Rollout'), '2027-01-11', '2027-03-19', 'pending'],
    ],
    'E-invoicing 2026': [
      [t('Platform selection'), '2025-04-07', '2025-07-25', 'completed'],
      [t('Receiving supplier invoices'), '2025-09-01', '2026-08-28', 'completed'],
      [t('Issuing customer invoices'), '2026-02-02', '2026-12-18', 'in_progress'],
    ],
    'Branch Network Segmentation': [
      [t('Site surveys'), '2027-02-22', '2027-03-19', 'pending'],
      [t('Warehouse rollout'), '2027-03-22', '2027-05-14', 'pending'],
      [t('Branch rollout'), '2027-05-17', '2027-07-09', 'pending'],
    ],
    'SAP Cheddar Migration': [
      [t('Scope and design'), '2027-01-11', '2027-05-14', 'pending'],
      [t('Build and data migration'), '2027-05-17', '2027-08-13', 'pending'],
      [t('Tests and go-live'), '2027-08-16', '2027-09-17', 'pending'],
    ],
    'Cave Climate Digital Twin': caveProjectPhases(t),
  };
}

/** The milestones of each project: name, phase, target date, status. */
export function projectMilestones(t) {
  return {
    'Legacy CRM Decommission': [
      [t('Customer data in Salesforce'), t('Migration to Salesforce'), '2025-01-31', 'achieved'],
      [t('Old contact lists closed'), t('Sales team switchover'), '2025-03-31', 'achieved'],
    ],
    'Connected cheese maturation monitoring': [
      [t('First cellar monitored in real time'), t('Installation in the two pilot cellars'), '2025-06-02', 'achieved'],
    ],
    'Fromage-as-a-Service': [
      [t('First version online for the staff'), t('MVP Development'), '2026-08-28', 'achieved'],
      [t('Beta test with the cheese clubs complete'), t('Beta Testing'), '2027-01-29', 'pending'],
      [t('Public opening of the shop'), t('Launch & Scale'), '2027-02-12', 'pending'],
    ],
    'Zero Trust Fromage': [
      [t('Paris data center segmented'), t('Network Segmentation'), '2026-09-25', 'achieved'],
      [t('MFA in every subsidiary'), t('Identity Hardening'), '2027-01-22', 'pending'],
      [t('Security audit passed'), t('Validation & Audit'), '2027-03-26', 'pending'],
    ],
    'Workday Global Rollout': [
      [t('First Dutch payroll in Workday'), t('Netherlands Rollout'), '2026-10-28', 'achieved'],
      [t('First Italian payroll in Workday'), t('Italy Rollout'), '2027-01-27', 'pending'],
      [t('First US payroll in Workday'), t('US Rollout'), '2027-03-17', 'pending'],
    ],
    'E-invoicing 2026': [
      [t('Supplier invoices received electronically'), t('Receiving supplier invoices'), '2026-08-28', 'achieved'],
      [t('First customer invoices issued electronically'), t('Issuing customer invoices'), '2026-09-01', 'achieved'],
      [t('Every distributor invoiced electronically'), t('Issuing customer invoices'), '2026-11-27', 'missed'],
      [t('All customers invoiced electronically'), t('Issuing customer invoices'), '2026-12-18', 'pending'],
    ],
    'Branch Network Segmentation': [
      [t('Target network approved'), t('Site surveys'), '2027-03-19', 'pending'],
      [t('Last warehouse switched over'), t('Warehouse rollout'), '2027-05-14', 'pending'],
    ],
    'SAP Cheddar Migration': [
      [t('Integrator selected'), t('Scope and design'), '2027-03-31', 'pending'],
      [t('Data migration rehearsal passed'), t('Build and data migration'), '2027-08-06', 'pending'],
      [t('New S/4HANA release in production'), t('Tests and go-live'), '2027-09-06', 'pending'],
    ],
    'Cave Climate Digital Twin': [
      [t('Twelve months of cave readings gathered'), t('Sensor history baseline'), '2026-06-26', 'achieved'],
      [t('Twin approved by the cave masters'), t('Cave master review'), '2027-03-26', 'pending'],
      [t('First cave run remotely'), t('Remote cave management'), '2027-05-21', 'pending'],
    ],
  };
}

/** Creates the milestones a project lacks. One already there, by its name, keeps its date and status. */
export async function ensureProjectMilestones({ t, portfolioDate, getAll, apiPost, apiPatch, warn, ok }) {
  const projects = await getAll('/portfolio/projects?limit=1000&status=all');
  let created = 0;
  for (const [projectName, milestones] of Object.entries(projectMilestones(t))) {
    const projectId = projects.find((item) => item.name === t(projectName))?.id;
    if (!projectId) {
      warn(`Project '${projectName}' not found; skipping milestones`);
      continue;
    }
    const route = `/portfolio/projects/${projectId}/milestones`;
    const existing = await getAll(route);
    const phases = await getAll(`/portfolio/projects/${projectId}/phases`);
    for (const [name, phaseName, date, status] of milestones) {
      if (existing.some((item) => item.name === name)) continue;
      const phase_id = phases.find((item) => item.name === phaseName)?.id;
      const milestone = await apiPost(route, { name, phase_id, target_date: portfolioDate(date) });
      if (status !== 'pending') await apiPatch(`${route}/${milestone.id}`, { status });
      created += 1;
    }
  }
  ok(`Project milestones ensured (${created} added)`);
}
