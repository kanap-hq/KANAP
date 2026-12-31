import { describe, expect, it } from 'vitest';
import { getDocUrl } from './docUrls';
import { STEP_SCREENS, stepHref } from '../components/onboarding/onboardingPaths';

describe('getDocUrl', () => {
  it('opens the current interface tab in the localized manual, including an old mapping link', () => {
    expect(getDocUrl('/it/interfaces/INT-12/flow', 'es')).toBe('https://doc.kadratis.com/es/interfaces/#flow');
    expect(getDocUrl('/it/interfaces/INT-12/environments', 'fr')).toBe('https://doc.kadratis.com/fr/interfaces/#instances');
    for (const tab of ['mapping', 'data-mapping']) {
      expect(getDocUrl('/it/interfaces/INT-12/' + tab, 'fr')).toBe('https://doc.kadratis.com/fr/interfaces/#data-mapping');
    }
  });

  it('opens the budget lines manual from the list and a line', () => {
    expect(getDocUrl('/ops/budget')).toBe('https://doc.kadratis.com/budget-lines/');
    expect(getDocUrl('/ops/budget/BL-12/overview', 'fr')).toBe('https://doc.kadratis.com/fr/budget-lines/');
  });

  it('opens the record history manual from the History tab of a line', () => {
    expect(getDocUrl('/ops/budget/BL-12/history')).toBe('https://doc.kadratis.com/record-history/');
    expect(getDocUrl('/ops/budget/BL-12/history', 'de')).toBe('https://doc.kadratis.com/de/record-history/');
  });

  it('opens the utilities manual on the list and on a record', () => {
    expect(getDocUrl('/it/utilities')).toBe('https://doc.kadratis.com/utilities/');
    expect(getDocUrl('/it/utilities/UTI-29', 'fr')).toBe('https://doc.kadratis.com/fr/utilities/');
  });

  it('opens the technologies manual, and the report its own page', () => {
    expect(getDocUrl('/it/technologies')).toBe('https://doc.kadratis.com/technologies/');
    expect(getDocUrl('/it/technologies/TEC-4/overview', 'de')).toBe('https://doc.kadratis.com/de/technologies/');
    expect(getDocUrl('/it/technologies/end-of-support')).toBe('https://doc.kadratis.com/end-of-support/');
  });

  it('opens the vulnerabilities and administration view manuals', () => {
    expect(getDocUrl('/it/vulnerabilities')).toBe('https://doc.kadratis.com/vulnerabilities/');
    expect(getDocUrl('/it/vulnerabilities', 'fr')).toBe('https://doc.kadratis.com/fr/vulnerabilities/');
    expect(getDocUrl('/it/administration-view')).toBe('https://doc.kadratis.com/administration-view/');
  });

  it('opens the incident register manual from the list and an incident', () => {
    expect(getDocUrl('/it/incidents')).toBe('https://doc.kadratis.com/incidents/');
    expect(getDocUrl('/it/incidents/INC-14/journal', 'es')).toBe('https://doc.kadratis.com/es/incidents/');
  });

  it('opens the Netbox manual from the Netbox tab and the IT settings manual from the lists', () => {
    expect(getDocUrl('/it/settings')).toBe('https://doc.kadratis.com/it-ops-settings/');
    expect(getDocUrl('/it/settings/lists', 'fr')).toBe('https://doc.kadratis.com/fr/it-ops-settings/');
    expect(getDocUrl('/it/settings/netbox', 'de', '?state=linked')).toBe('https://doc.kadratis.com/de/netbox/');
    expect(getDocUrl('/it/settings/glpi', 'fr')).toBe('https://doc.kadratis.com/fr/inventory-import/');
    expect(getDocUrl('/it/settings', 'fr', '?tab=lists')).toBe('https://doc.kadratis.com/fr/it-ops-settings/');
    expect(getDocUrl('/it/settings', 'de', '?tab=netbox')).toBe('https://doc.kadratis.com/de/netbox/');
    expect(getDocUrl('/it/settings', 'es', '?tab=netbox&state=linked')).toBe('https://doc.kadratis.com/es/netbox/');
    expect(getDocUrl('/it/netbox', undefined, '?state=missing')).toBe('https://doc.kadratis.com/netbox/');
    expect(getDocUrl('/it/inventory', 'fr', '?source=netbox&list=linked')).toBe('https://doc.kadratis.com/fr/netbox/');
  });

  it('opens the inventory import manual from the review of servers and software', () => {
    expect(getDocUrl('/it/inventory')).toBe('https://doc.kadratis.com/inventory-import/');
    expect(getDocUrl('/it/inventory', 'es', '?list=ready')).toBe('https://doc.kadratis.com/es/inventory-import/');
  });

  it('opens the data access manual from the administration page', () => {
    expect(getDocUrl('/admin/data-access')).toBe('https://doc.kadratis.com/data-access/');
    expect(getDocUrl('/admin/data-access', 'fr')).toBe('https://doc.kadratis.com/fr/data-access/');
  });

  it('opens the users manual from the users list and a person', () => {
    expect(getDocUrl('/admin/users')).toBe('https://doc.kadratis.com/users/');
    expect(getDocUrl('/admin/users/3f1c', 'fr')).toBe('https://doc.kadratis.com/fr/users/');
  });

  it('opens the roles manual from its page', () => {
    expect(getDocUrl('/admin/roles')).toBe('https://doc.kadratis.com/roles/');
    expect(getDocUrl('/admin/roles', 'de')).toBe('https://doc.kadratis.com/de/roles/');
  });

  it('opens the audit log manual from its page', () => {
    expect(getDocUrl('/admin/audit-logs')).toBe('https://doc.kadratis.com/audit-log/');
    expect(getDocUrl('/admin/audit-logs', 'fr')).toBe('https://doc.kadratis.com/fr/audit-log/');
  });

  it('opens the billing manual from its page', () => {
    expect(getDocUrl('/admin/billing')).toBe('https://doc.kadratis.com/billing/');
    expect(getDocUrl('/admin/billing', 'es')).toBe('https://doc.kadratis.com/es/billing/');
  });

  it('opens the authentication manual from its page', () => {
    expect(getDocUrl('/admin/auth')).toBe('https://doc.kadratis.com/authentication/');
    expect(getDocUrl('/admin/auth', 'fr')).toBe('https://doc.kadratis.com/fr/authentication/');
  });

  it('opens the all settings manual from its page', () => {
    expect(getDocUrl('/admin/all-settings')).toBe('https://doc.kadratis.com/all-settings/');
    // My account: every tab opens its page, connected applications their own.
    expect(getDocUrl('/settings')).toBe('https://doc.kadratis.com/my-account/');
    expect(getDocUrl('/settings/security', 'fr')).toBe('https://doc.kadratis.com/fr/my-account/');
    expect(getDocUrl('/settings/connected-apps')).toBe('https://doc.kadratis.com/connected-apps/');
    expect(getDocUrl('/admin/all-settings', 'de')).toBe('https://doc.kadratis.com/de/all-settings/');
  });

  it('opens the scheduled tasks manual from its page of the Installation section', () => {
    expect(getDocUrl('/admin/installation/scheduled-tasks')).toBe('https://doc.kadratis.com/scheduled-tasks/');
    expect(getDocUrl('/admin/installation/scheduled-tasks', 'de')).toBe('https://doc.kadratis.com/de/scheduled-tasks/');
  });

  it('opens the security manual from its page of the Installation section', () => {
    expect(getDocUrl('/admin/installation/security')).toBe('https://doc.kadratis.com/security/');
    expect(getDocUrl('/admin/installation/security', 'fr')).toBe('https://doc.kadratis.com/fr/security/');
  });

  it('opens the external feeds manual from its page of the Installation section', () => {
    expect(getDocUrl('/admin/installation/feeds')).toBe('https://doc.kadratis.com/external-feeds/');
    expect(getDocUrl('/admin/installation/feeds', 'de')).toBe('https://doc.kadratis.com/de/external-feeds/');
  });

  it('opens the guide of the trial step a screen was opened from', () => {
    expect(getDocUrl('/ops/budget', undefined, '?step=budget_overview')).toBe('https://doc.kadratis.com/first-steps/budget-example/');
    expect(getDocUrl('/it/locations', 'fr', '?step=own_sites')).toBe('https://doc.kadratis.com/fr/first-steps/landscape-own-data/');
    expect(getDocUrl('/portfolio/projects/PRJ-3/relations', 'de', '?step=own_project_budget')).toBe('https://doc.kadratis.com/de/first-steps/portfolio-own-data/');
    expect(getDocUrl('/portfolio/contributors/me', 'es', '?step=own_invite')).toBe('https://doc.kadratis.com/es/first-steps/portfolio-own-data/');
    // The colleague step on the users list names its path. Without that name, the users page stays.
    expect(stepHref('own_invite', 'budget')).toBe('/admin/users?step=own_invite&angle=budget');
    expect(stepHref('own_invite', 'cartography')).toBe('/admin/users?step=own_invite&angle=cartography');
    expect(stepHref('own_invite', 'portfolio')).toBe('/portfolio/contributors/me?step=own_invite');
    for (const locale of [undefined, 'fr', 'de', 'es'] as const) {
      const prefix = locale ? `/${locale}` : '';
      const budget = stepHref('own_invite', 'budget') ?? '';
      const landscape = stepHref('own_invite', 'cartography') ?? '';
      expect(getDocUrl('/admin/users', locale, `?${budget.split('?')[1]}`)).toBe(`https://doc.kadratis.com${prefix}/first-steps/budget-own-data/`);
      expect(getDocUrl('/admin/users', locale, `?${landscape.split('?')[1]}`)).toBe(`https://doc.kadratis.com${prefix}/first-steps/landscape-own-data/`);
      expect(getDocUrl('/admin/users', locale)).toBe(`https://doc.kadratis.com${prefix}/users/`);
    }
    expect(getDocUrl('/admin/users', undefined, '?step=own_invite')).toBe('https://doc.kadratis.com/users/');
    expect(getDocUrl('/admin/users', 'fr', '?step=own_invite&angle=portfolio')).toBe('https://doc.kadratis.com/fr/users/');
    expect(getDocUrl('/ops/budget', undefined, '?step=unknown')).toBe('https://doc.kadratis.com/budget-lines/');
  });

  it('gives every trial step a guide', () => {
    for (const key of Object.keys(STEP_SCREENS)) {
      const angles = key === 'own_invite' ? (['budget', 'cartography', 'portfolio'] as const) : [null];
      for (const angle of angles) {
        const [path, search] = (stepHref(key, angle) ?? '').split('?');
        expect(getDocUrl(path, undefined, `?${search}`), `${key} ${angle ?? ''}`).toMatch(/^https:\/\/doc\.kadratis\.com\/first-steps\//);
      }
    }
  });

  it('keeps the overview and falls back to the docs home', () => {
    expect(getDocUrl('/ops')).toBe('https://doc.kadratis.com/my-dashboard/');
    expect(getDocUrl('/ops/budgets')).toBe('https://doc.kadratis.com/');
  });
});
