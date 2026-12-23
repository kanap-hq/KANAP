import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** What a chart says over an empty drawing, in the interface language (the library's own words are English). */
export function useChartOverlays() {
  const { t } = useTranslation('common');
  return useMemo(() => ({
    noData: { text: t('common:labels.noData') },
    noVisibleSeries: { text: t('common:labels.noVisibleSeries') },
  }), [t]);
}

/**
 * A pie whose every slice is 0 draws an empty circle: it is given no data, and says so. Any other
 * chart keeps its options (a bar at 0 still reads on its axis).
 */
export function withoutEmptyPie<T extends { data?: any[]; series?: any[] }>(options: T): T {
  const pies = options?.series ?? [];
  if (!options?.data?.length || !pies.length || pies.some((series) => series.type !== 'pie')) return options;
  const drawn = options.data.some((datum) => pies.some((pie) => Number(datum[pie.angleKey]) > 0));
  return drawn ? options : { ...options, data: [] };
}
