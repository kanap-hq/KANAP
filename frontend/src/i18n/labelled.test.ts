import { describe, expect, it } from 'vitest';
import { labelled } from './formatters';

describe('labelled', () => {
  it('puts a no-break space before the colon in French only', () => {
    expect(labelled('Statut', 'ouvert', 'fr')).toBe('Statut\u00a0: ouvert');
    expect(labelled('Statut', 'ouvert', 'fr-FR')).toBe('Statut\u00a0: ouvert');
    for (const locale of ['en', 'de', 'es']) expect(labelled('Status', 'x', locale)).toBe('Status: x');
  });
});
