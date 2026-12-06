export type FinanceModuleConfig = {
  module: 'opex' | 'capex';
  itemsApi: string;
  versionsApi: string;
  freezeScope: 'opex' | 'capex';
  i18nPrefix: 'opex' | 'capex';
  queryKeyPrefix: string;
};

export const OPEX_FINANCE_CONFIG: FinanceModuleConfig = {
  module: 'opex',
  itemsApi: '/spend-items',
  versionsApi: '/spend-versions',
  freezeScope: 'opex',
  i18nPrefix: 'opex',
  queryKeyPrefix: 'spend',
};

/** The CAPEX line's children live under the neutral routes: `/budget-lines/:id/…` and `/budget-lines/versions/:id/…`. */
export const CAPEX_FINANCE_CONFIG: FinanceModuleConfig = {
  module: 'capex',
  itemsApi: '/budget-lines',
  versionsApi: '/budget-lines/versions',
  freezeScope: 'capex',
  i18nPrefix: 'capex',
  queryKeyPrefix: 'capex',
};
