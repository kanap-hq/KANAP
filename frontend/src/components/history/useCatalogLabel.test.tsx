import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const settings = {
  serverRoles: [{ code: 'db', label: 'Base de l’espace' }],
  serverKinds: [{ code: 'virtual_machine', label: 'VM de l’espace' }],
  serverProviders: [{ code: 'aws', label: 'Amazon Web Services' }],
  hostingTypes: [{ code: 'saas', label: 'SaaS de l’espace' }],
  entities: [{ code: 'internet', label: 'Internet public' }],
  pathHopFunctions: [{ code: 'firewall', label: 'Pare-feu de l’espace' }],
  connectionTypes: [{ code: 'tcp', label: 'TCP de l’espace' }],
  applicationCategories: [{ code: 'erp', label: 'ERP de l’espace' }],
  domains: [{ code: 'corp', label: 'Réseau du siège' }],
  adminZones: [{ code: 't0', label: 'Niveau 0' }],
};

vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  useItOpsEnumOptions: () => ({ settings, byField: {}, labelFor: () => '' }),
}));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({
  useApplicationClassificationCatalog: () => ({ data: undefined }),
}));

import { isItCatalogList, useCatalogLabel } from './useCatalogLabel';

describe('useCatalogLabel', () => {
  it('names the codes of every IT settings list the audit log detail reads', () => {
    const { result } = renderHook(() => useCatalogLabel({ it: true, classification: false }));
    const label = result.current;
    expect(label('serverRoles', 'db')).toBe('Base de l’espace');
    expect(label('serverKinds', 'virtual_machine')).toBe('VM de l’espace');
    expect(label('serverProviders', 'aws')).toBe('Amazon Web Services');
    expect(label('hostingTypes', 'saas')).toBe('SaaS de l’espace');
    expect(label('entities', 'INTERNET')).toBe('Internet public');
    expect(label('pathHopFunctions', 'firewall')).toBe('Pare-feu de l’espace');
    expect(label('connectionTypes', 'tcp')).toBe('TCP de l’espace');
    expect(label('applicationCategories', 'erp')).toBe('ERP de l’espace');
    expect(label('domains', 'corp')).toBe('Réseau du siège');
    expect(label('adminZones', 't0')).toBe('Niveau 0');
    expect(label('serverKinds', 'unknown')).toBeNull();
  });

  it('tells the IT settings lists from the classification catalog', () => {
    for (const list of ['serverKinds', 'serverProviders', 'hostingTypes', 'entities', 'pathHopFunctions', 'connectionTypes'] as const) {
      expect(isItCatalogList(list), list).toBe(true);
    }
    expect(isItCatalogList('recoveryWaves')).toBe(false);
  });
});
