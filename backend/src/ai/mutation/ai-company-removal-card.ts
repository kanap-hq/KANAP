import type { CompanyRemovalItem } from '../../applications/application-company-removal';
import type { AiMutationPreviewChangeDto } from '../ai.types';

/**
 * The card lines of the thread of an application's companies removed (`application-company-removal.ts`):
 * the interfaces that lose them, and those deleted with what goes with them. Shared by the relation
 * card (`companies`) and the card that clears the whole group (`all_companies`).
 */
export function companyRemovalCardChanges(thread: CompanyRemovalItem[]): Record<string, AiMutationPreviewChangeDto> {
  const changes: Record<string, AiMutationPreviewChangeDto> = {};
  const named = (item: CompanyRemovalItem) => [item.reference, item.name].filter(Boolean).join(' - ');
  const restricted = thread.filter((item) => item.action === 'remove_companies');
  if (restricted.length > 0) {
    const items = restricted.map((item) => ({ name: `${named(item)} (${item.companies.map((company) => company.name).join(', ')})`, role: null }));
    changes.interfaces_restricted = {
      label: 'Interfaces that lose the company',
      from: items.map((item) => item.name).join(', '),
      to: null,
      format: 'text',
      relation_items: { from: items, to: [] },
    };
  }
  const deleted = thread.filter((item) => item.action === 'delete');
  if (deleted.length > 0) {
    // The card words what goes with each interface (`contents`, the counts above zero); `from` keeps an English text of it.
    const items = deleted.map((item) => {
      const contents = Object.fromEntries(Object.entries(item.contents ?? {}).filter(([, total]) => Number(total) > 0).map(([kind, total]) => [kind, Number(total)]));
      return { name: named(item), role: null, ...(Object.keys(contents).length > 0 ? { contents } : {}) };
    });
    const english = items.map((item) => {
      const words = Object.entries(item.contents ?? {}).map(([kind, total]) => `${total} ${kind.replace(/_/g, ' ')}`);
      return words.length > 0 ? `${item.name} (${words.join(', ')})` : item.name;
    });
    changes.interfaces_deleted = {
      label: 'Interfaces deleted, their only company removed',
      from: english.join(', '),
      to: null,
      format: 'text',
      relation_items: { from: items, to: [] },
    };
  }
  return changes;
}
