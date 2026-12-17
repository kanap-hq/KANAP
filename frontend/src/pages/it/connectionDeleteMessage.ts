import type { TFunction } from 'i18next';

/**
 * Confirmation names the usages unlinked and their distinct interfaces. Links the
 * person cannot read are said so, never counted; a reading still to come (`undefined`) names none.
 */
export function connectionDeleteUsageMessage(
  t: TFunction,
  hops: number,
  links: { usages: number; interfaces: number } | 'withheld' | undefined,
): string {
  const base = hops > 0 ? t('workspace.connection.deleteDialog.messageWithHops', {
    hops: t('workspace.connection.deleteDialog.hops', { count: hops }),
  }) : t('workspace.connection.deleteDialog.message');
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
