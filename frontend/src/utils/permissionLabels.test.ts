import '../i18n';
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';
import { moduleRightLabel, rightLevelLabel } from './permissionLabels';

describe('permission labels', () => {
  it('names a module and a level as the roles screen does', () => {
    expect(moduleRightLabel(i18n.getFixedT('fr'), 'budget')).toBe('Budget');
    expect(moduleRightLabel(i18n.getFixedT('fr'), 'infrastructure')).toBe('Infrastructure');
    expect(moduleRightLabel(i18n.getFixedT('en'), 'budget_ops')).toBe('Budget settings and operations');
    expect(moduleRightLabel(i18n.getFixedT('fr'), 'organization')).toBe('Organisation');
    expect(moduleRightLabel(i18n.getFixedT('fr'), 'settings')).toBe('Paramètres de la cartographie');
    expect(moduleRightLabel(i18n.getFixedT('en'), 'not_a_module')).toBe('not_a_module');
    expect(rightLevelLabel(i18n.getFixedT('fr'), 'reader')).toBe('Lecteur');
    expect(rightLevelLabel(i18n.getFixedT('en'), 'reader')).toBe('Reader');
    expect(rightLevelLabel(i18n.getFixedT('en'), 'unknown')).toBe('unknown');
  });

  it('names a level in the words of its right when it has some', () => {
    const en = i18n.getFixedT('en');
    // The contributor level of the portfolio costs reads person by person: "Detailed reader".
    expect(rightLevelLabel(en, 'contributor', 'portfolio_costs')).toBe('Detailed reader');
    expect(rightLevelLabel(en, 'reader', 'portfolio_costs')).toBe('Reader');
    expect(rightLevelLabel(en, 'admin', 'portfolio_costs')).toBe('Admin');
    // Every other right keeps the common word.
    expect(rightLevelLabel(en, 'contributor', 'portfolio_projects')).toBe('Contributor');
    expect(rightLevelLabel(i18n.getFixedT('fr'), 'contributor', 'portfolio_projects')).toBe('Contributeur');
    expect(moduleRightLabel(en, 'portfolio_costs')).toBe('Portfolio costs');
  });
});
