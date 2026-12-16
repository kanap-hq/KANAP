import type { TFunction } from 'i18next';

/**
 * Confirmation of deleting one connection. Hops are deleted with it. Interface bindings are
 * unlinked and the interfaces stay, so each effect keeps its own clause.
 */
export function connectionDeleteMessage(t: TFunction, hops: number, bindings: number): string {
  if (hops > 0 && bindings > 0) {
    return t('workspace.connection.deleteDialog.messageWithBindingsAndHops', {
      count: bindings,
      hops: t('workspace.connection.deleteDialog.hops', { count: hops }),
    }) as string;
  }
  if (hops > 0) {
    return t('workspace.connection.deleteDialog.messageWithHops', {
      hops: t('workspace.connection.deleteDialog.hops', { count: hops }),
    }) as string;
  }
  if (bindings > 0) {
    return t('workspace.connection.deleteDialog.messageWithBindings', { count: bindings }) as string;
  }
  return t('workspace.connection.deleteDialog.message') as string;
}

/**
 * The same confirmation on the interface model: the usages unlinked and their distinct interfaces. Links the
 * person cannot read are said so, never counted; a reading still to come (`undefined`) names none.
 */
export function connectionDeleteUsageMessage(
  t: TFunction,
  hops: number,
  links: { usages: number; interfaces: number } | 'withheld' | undefined,
): string {
  const base = connectionDeleteMessage(t, hops, 0);
  if (links === 'withheld') return `${base} ${t('workspace.connection.deleteDialog.withheldLinks')}`;
  if (!links || links.usages === 0) return base;
  const counts = { count: links.usages, interfaces: t('workspace.connection.deleteDialog.interfaces', { count: links.interfaces }) };
  if (hops > 0) {
    return t('workspace.connection.deleteDialog.messageWithUsagesAndHops', {
      ...counts,
      hops: t('workspace.connection.deleteDialog.hops', { count: hops }),
    }) as string;
  }
  return t('workspace.connection.deleteDialog.messageWithUsages', counts) as string;
}
