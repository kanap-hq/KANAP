import i18next, { type TFunction } from 'i18next';
import { refusalSentenceParams, type DeleteFailure } from './deleteRefusal';
import { moduleRightLabel, rightLevelLabel } from './permissionLabels';
import { catalogValueName } from './catalogValueName';
import { deploymentLabelFull, type DeploymentLabelPieces } from './deploymentLabel';
import { environmentLabel } from './applicationEnvironments';

type ApiErrorPayload = {
  message?: unknown;
  code?: unknown;
  error?: unknown;
  /** Variant of the message for this installation (`onprem`): the `errors:<code>_<variant>` key. */
  variant?: unknown;
  /** A refused delete: what still uses the record, counted per kind (`{{usages}}` in the message). */
  usages?: unknown;
  /** Values the refusal's sentence names besides the counts (a frozen column and its year). */
  params?: unknown;
  /** Which sentence of `DATA_ACCESS_LIMITED` this is (`errors:dataAccess.*`, hidden links aside). */
  reason?: unknown;
  /** The applications an asset delete refusal names. */
  applications?: unknown;
  /** The connections an asset delete refusal names (reference and name). */
  connections?: unknown;
  /** The interfaces whose jobs run on an asset (reference and name). */
  interfaces?: unknown;
};

type ApiErrorLike = {
  message?: unknown;
  code?: unknown;
  error?: unknown;
  response?: {
    status?: number;
    data?: ApiErrorPayload;
  };
};

/** A frozen budget column's product name (`ops:operations.budgetColumns.*`), by its freeze key. */
const FROZEN_COLUMN_LABEL_KEYS: Record<string, string> = {
  budget: 'budget',
  revision: 'revision',
  forecast: 'forecast',
  actual: 'followUp',
  landing: 'landing',
};

/**
 * A refusal whose sentence names a budget column (`{{column}}`), beyond the frozen ones: the copy of
 * a budget line and an amount over the column's limit. They carry `columnKey` and `columnName` as the
 * freeze does, so `frozenColumnLabel` names the column in the screen's language for all of them.
 */
const COLUMN_NAMED_REFUSALS = new Set([
  'BUDGET_LINE_FROZEN',
  'budget_frozen',
  'BUDGET_AMOUNT_TOO_LARGE',
  'BUDGET_COPY_EMPTY_SOURCE',
  'BUDGET_COPY_SOURCE_OUTSIDE_DATES',
]);

/**
 * The field a line's refused value names (`BUDGET_LINE_VALUE_NOT_ACCEPTED`), as the key of the lines
 * table's own column header (`ops:budgetTab.lines.*`), which is where the screen reads those two
 * column names from. The server sends the column's key (`quantity`, `unit_price`).
 */
const LINE_FIELD_LABEL_KEYS: Record<string, string> = { quantity: 'quantity', unit_price: 'unitPrice' };

/**
 * A frozen budget column as the person reads it: the name the workspace gave it (`columnName`), else
 * its product name in the screen's language (`columnKey`), else the name the server sent (`column`).
 * Every refusal that names a frozen column goes through it: a frozen column, a line delete, a type change.
 */
export function frozenColumnLabel(t: TFunction, names: { column?: unknown; columnKey?: unknown; columnName?: unknown }): string {
  if (typeof names.columnName === 'string' && names.columnName) return names.columnName;
  const fallback = typeof names.column === 'string' ? names.column : '';
  const labelKey = typeof names.columnKey === 'string' ? FROZEN_COLUMN_LABEL_KEYS[names.columnKey] : undefined;
  return labelKey ? t(`ops:operations.budgetColumns.${labelKey}`, { defaultValue: fallback }) : fallback;
}

function stringifyErrorValue(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value.map(stringifyErrorValue).filter(Boolean).join(' ');
  }

  return '';
}

/**
 * An application code has no space (`TRIAL_EXPIRED`, `DATA_ACCESS_UNAVAILABLE`).
 * Nest's HTTP reason has one (`Internal Server Error`, `Bad Gateway`).
 */
function isApplicationCode(value: unknown): boolean {
  const text = stringifyErrorValue(value);
  return text !== '' && !/\s/.test(text);
}

/** The refusal code of an API answer: `code`, then `error`. Empty when the answer has none. */
export function getApiErrorCode(apiError: ApiErrorLike | null | undefined): string {
  const payload = apiError?.response?.data;
  return (
    stringifyErrorValue(payload?.code) ||
    stringifyErrorValue(payload?.error) ||
    stringifyErrorValue(apiError?.code) ||
    stringifyErrorValue(apiError?.error)
  );
}

/** A refusal for a name another record already has (409 `duplicate`): pages show it under the name field. */
export function isDuplicateError(error: unknown): boolean {
  const response = (error as ApiErrorLike | null | undefined)?.response;
  return response?.status === 409 && response.data?.code === 'duplicate';
}

/**
 * The sentences of a refused data access (403 `DATA_ACCESS_LIMITED`), by the server's English text:
 * one code carries several messages, each translated here (`errors:dataAccess.*`). A message not
 * listed shows as the server wrote it.
 */
const DATA_ACCESS_MESSAGE_KEYS: Record<string, string> = {
  'This item is outside your data access.': 'outside',
  'This line is read only in your access.': 'readOnlyLine',
  'This contract is read only in your access.': 'readOnlyContract',
  'This company or cost center is not part of your access.': 'placement',
  'This action is reserved to people with access to all data.': 'reserved',
  'The chargeback of this company is outside your data access.': 'chargebackCompany',
  'This task is read only in your access.': 'readOnlyTask',
  'Only someone who can modify the line or contract of this task can delete it.': 'taskDelete',
  'This change would take the line out of your access. Keep yourself as an owner, or ask someone with access to its company.': 'leavesAccess',
};
/** `BL-12 is read only in your access.` (budget file). */
const DATA_ACCESS_READ_ONLY_REF = /^(\S+) is read only in your access\.$/;
/** `OPX-12 is no longer available since the export.` (budget file: deleted, or out of the person's access). */
const DATA_ACCESS_NO_LONGER_AVAILABLE = /^(\S+) is no longer available since the export\.$/;
/**
 * `This application is linked to 3 lines outside your access.`: a refused delete. Its sentence is
 * the delete check's refusal (`errors:APPLICATION_HIDDEN_LINES`, and the asset's, technology's,
 * project's and request's).
 */
const DATA_ACCESS_HIDDEN_LINES = /^This (application|asset|technology|project|request) is linked to (\d+) lines? outside your access\.$/;
/** `This application is linked to 2 contracts outside your access.` (lot 5, contracts counted too). */
const DATA_ACCESS_HIDDEN_CONTRACTS = /^This (application|asset|technology) is linked to (\d+) contracts? outside your access\.$/;
/** `This application is linked to 1 line and 2 contracts outside your access.` */
const DATA_ACCESS_HIDDEN_LINKS = /^This (application|asset|technology) is linked to (\d+) lines? and (\d+) contracts? outside your access\.$/;

type Translate = (key: string, options?: Record<string, unknown>) => string;

const HIDDEN_LINK_OWNERS = new Set(['application', 'asset', 'technology', 'project', 'request']);

/**
 * The sentence of a delete refused for hidden links, by the owner and both counts:
 * `errors:<OWNER>_HIDDEN_LINKS` when both are counted, else the noun alone. Null for an unknown
 * owner or no count.
 */
function hiddenLinksSentence(owner: string, lines: number, contracts: number, message: string, t: Translate): string | null {
  const noun = owner.toLowerCase();
  if (!HIDDEN_LINK_OWNERS.has(noun)) return null;
  const key = noun.toUpperCase();
  if (lines > 0 && contracts > 0) {
    return t(`errors:${key}_HIDDEN_LINKS`, {
      lines: t('errors:hiddenLinks.line', { count: lines }),
      contracts: t('errors:hiddenLinks.contract', { count: contracts }),
      defaultValue: message,
    });
  }
  if (contracts > 0) return t(`errors:${key}_HIDDEN_CONTRACTS`, { count: contracts, defaultValue: message });
  if (lines > 0) return t(`errors:${key}_HIDDEN_LINES`, { count: lines, defaultValue: message });
  return null;
}

/** The reasons whose sentence is a plain `errors:dataAccess.*` key. */
const DATA_ACCESS_REASON_KEYS: Record<string, string> = {
  outside: 'outside',
  readOnlyLine: 'readOnlyLine',
  readOnlyContract: 'readOnlyContract',
  placement: 'placement',
  reserved: 'reserved',
  chargebackCompany: 'chargebackCompany',
  readOnlyTask: 'readOnlyTask',
  taskDelete: 'taskDelete',
  leavesAccess: 'leavesAccess',
};

/**
 * A refusal by its `reason` and `params`: null for an unknown reason or a missing value, so an
 * older API (no reason) keeps the English sentence path below.
 */
function dataAccessReasonSentence(reason: string, params: Record<string, unknown>, message: string, t: Translate): string | null {
  if (reason === 'hiddenLinks') {
    return hiddenLinksSentence(
      stringifyErrorValue(params.owner),
      Number(params.lines ?? 0),
      Number(params.contracts ?? 0),
      message,
      t,
    );
  }
  if (reason === 'readOnlyRef') {
    const ref = stringifyErrorValue(params.ref);
    return ref ? t('errors:dataAccess.readOnlyRef', { ref, defaultValue: message }) : null;
  }
  const key = DATA_ACCESS_REASON_KEYS[reason];
  return key ? t(`errors:dataAccess.${key}`, { ...params, defaultValue: message }) : null;
}

/**
 * A data access sentence of the server in the screen language: a refusal (`DATA_ACCESS_LIMITED`)
 * or a budget file row error of the same words. Null when the sentence is none of them.
 */
export function dataAccessSentence(message: string, t: Translate): string | null {
  const key = DATA_ACCESS_MESSAGE_KEYS[message];
  if (key) return t(`errors:dataAccess.${key}`, { defaultValue: message });
  const readOnly = DATA_ACCESS_READ_ONLY_REF.exec(message);
  if (readOnly) return t('errors:dataAccess.readOnlyRef', { ref: readOnly[1], defaultValue: message });
  const gone = DATA_ACCESS_NO_LONGER_AVAILABLE.exec(message);
  if (gone) return t('errors:dataAccess.noLongerAvailable', { ref: gone[1], defaultValue: message });
  const both = DATA_ACCESS_HIDDEN_LINKS.exec(message);
  if (both) return hiddenLinksSentence(both[1], Number(both[2]), Number(both[3]), message, t);
  const contracts = DATA_ACCESS_HIDDEN_CONTRACTS.exec(message);
  if (contracts) return hiddenLinksSentence(contracts[1], 0, Number(contracts[2]), message, t);
  const hidden = DATA_ACCESS_HIDDEN_LINES.exec(message);
  if (hidden) return hiddenLinksSentence(hidden[1], Number(hidden[2]), 0, message, t);
  return null;
}

function dataAccessRefusalMessage(message: string, t: TFunction): string {
  return dataAccessSentence(message, t)
    || message
    || t('errors:dataAccess.outside', { defaultValue: 'This item is outside your data access.' });
}

/** A refusal for data outside the person's access (403 `DATA_ACCESS_LIMITED`). */
export function isDataAccessRefusal(error: unknown): boolean {
  const response = (error as ApiErrorLike | null | undefined)?.response;
  return response?.status === 403 && response.data?.code === 'DATA_ACCESS_LIMITED';
}

/** Names joined as a list of the screen language ("A, B and C"). */
function formatNames(names: string[], language: string): string {
  // Intl.ListFormat is in every supported browser; this TypeScript lib predates it.
  type ListFormat = new (locale: string, options: { style: string; type: string }) => { format: (list: readonly string[]) => string };
  const ListFormat = (Intl as unknown as { ListFormat?: ListFormat }).ListFormat;
  if (!ListFormat) return names.join(', ');
  try {
    return new ListFormat(language, { style: 'long', type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

export function getApiErrorMessage(error: unknown, t: TFunction, fallback: string): string {
  const apiError = error as ApiErrorLike | null | undefined;
  const payload = apiError?.response?.data;
  const payloadMessage = stringifyErrorValue(payload?.message);
  const status = apiError?.response?.status;
  // Axios names every failure itself ("Network Error", "Request failed with status code 502").
  // With no answer, or a 5xx, that sentence is not a message from the server.
  const clientOnly = apiError?.response == null || (typeof status === 'number' && status >= 500);
  const message = payloadMessage || (clientOnly ? '' : stringifyErrorValue(apiError?.message));

  const code = getApiErrorCode(apiError);

  // A refusal with no code of its own (Nest's "Forbidden resource", `error: 'Forbidden'`): the
  // plain sentence. A coded one (`TRIAL_EXPIRED`, `NO_ACCESS`) says why below. The code of the
  // answer only: axios gives every failed request a code of its own (`ERR_BAD_REQUEST`).
  const answerCode = getApiErrorCode({ response: apiError?.response });
  if (status === 403 && (!answerCode || answerCode === 'Forbidden')) {
    const translated = t('errors:forbidden', { defaultValue: message || fallback });
    if (typeof translated === 'string' && translated.trim()) {
      return translated;
    }
  }

  if (answerCode === 'DATA_ACCESS_LIMITED') {
    const payloadParams = payload?.params && typeof payload.params === 'object'
      ? (payload.params as Record<string, unknown>)
      : {};
    const reason = stringifyErrorValue(payload?.reason);
    const translated = (reason ? dataAccessReasonSentence(reason, payloadParams, payloadMessage, t) : null)
      || dataAccessRefusalMessage(payloadMessage, t);
    if (typeof translated === 'string' && translated.trim()) {
      return translated;
    }
  }

  // No answer, or a 5xx with no application code of its own: the screen's fallback.
  // Nest names the HTTP reason in `error` ("Internal Server Error"). A coded 5xx
  // (`DATA_ACCESS_UNAVAILABLE`, `MARKDOWN_UNAVAILABLE`) still says why, below.
  // The answer's own `code` and `error` only: axios names every failed request
  // (`ERR_BAD_RESPONSE`), and that name is not a code of the answer.
  const coded = isApplicationCode(payload?.code) || isApplicationCode(payload?.error);
  if (clientOnly && !coded) {
    return fallback;
  }

  // A rate limit answers with no code of its own (ThrottlerException, `message` only): the sentence
  // of the block, before the code below, which would read the name axios gives the failure
  // (`ERR_BAD_REQUEST`) and show the server's English text.
  if (status === 429 && !coded) {
    const translated = t('errors:rate_limited', { defaultValue: fallback });
    if (typeof translated === 'string' && translated.trim()) {
      return translated;
    }
  }

  if (code) {
    const variant = stringifyErrorValue(payload?.variant);
    const usages = Array.isArray(payload?.usages) ? (payload.usages as DeleteFailure['usages']) : null;
    const applications = Array.isArray(payload?.applications)
      ? payload.applications.map((name) => String(name ?? '')).filter(Boolean)
      : undefined;
    const connections = Array.isArray(payload?.connections)
      ? payload.connections.map((name) => String(name ?? '')).filter(Boolean)
      : undefined;
    const interfaces = Array.isArray(payload?.interfaces)
      ? payload.interfaces.map((name) => String(name ?? '')).filter(Boolean)
      : undefined;
    // The language of `t` (a fixed one), else the interface's.
    const language = (t as { lng?: string }).lng || i18next.resolvedLanguage || i18next.language || 'en';
    const params = payload?.params && typeof payload.params === 'object' ? { ...(payload.params as Record<string, unknown>) } : {};
    // A field the sentence names (`rto_minutes`) is shown as the screen names it (`errors:fields.*`).
    if (typeof params.field === 'string' && params.field) {
      params.field = t(`errors:fields.${params.field}`, { defaultValue: params.field });
    }
    // A line's quantity and unit price are named by the lines table's column header, which is where
    // that screen reads those two names from (`errors:fields.*` has neither).
    if (code === 'BUDGET_LINE_VALUE_NOT_ACCEPTED' && typeof params.field === 'string' && params.field) {
      const labelKey = LINE_FIELD_LABEL_KEYS[params.field];
      if (labelKey) params.field = t(`ops:budgetTab.lines.${labelKey}`, { defaultValue: params.field });
    }
    // A deployment the sentence names is written by its label in the screen's language (the server's is English).
    const deployment = (payload as { deployment?: unknown } | undefined)?.deployment;
    if (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE' && deployment && typeof deployment === 'object' && typeof (deployment as { environment?: unknown }).environment === 'string') {
      params.deployment = deploymentLabelFull(t, deployment as DeploymentLabelPieces);
    }
    // An environment the sentence names (`pre_prod`) is shown as the Deployments tab names it (Pre-prod).
    if (typeof params.environment === 'string' && params.environment) {
      params.environment = environmentLabel((key) => t(`it:${key}`), params.environment) || params.environment;
    }
    // A family the sentence names (`applications`, `interface_bindings`) is shown by its plural name.
    if (typeof params.family === 'string' && params.family) {
      params.family = t(`errors:families.${params.family}`, { defaultValue: params.family });
    }
    // A column the sentence names (a frozen one, a copy, an amount over the limit) is named in the
    // screen's language (`frozenColumnLabel`); the action it refused (`Copy`) is named in that language too.
    if (code.startsWith('DATA_FROZEN') || COLUMN_NAMED_REFUSALS.has(code)) {
      params.column = frozenColumnLabel(t, params);
    }
    if (code.startsWith('DATA_FROZEN')) {
      if (typeof params.actionKey === 'string' && params.actionKey) {
        params.action = t(`errors:frozenActions.${params.actionKey}`, { defaultValue: params.action });
      }
    }
    // Modules the sentence names (`['applications', 'infrastructure']`) are shown as the roles screen
    // shows them, in a list written in the language of the screen.
    if (Array.isArray(params.resources)) {
      const labels = params.resources
        .filter((resource): resource is string => typeof resource === 'string' && resource !== '')
        .map((resource) => moduleRightLabel(t, resource));
      params.resources = formatNames(labels, language);
    }
    // A missing module right names its module and level as the roles screen shows them.
    if (code === 'MODULE_RIGHT_REQUIRED') {
      const right = typeof params.resource === 'string' && params.resource ? params.resource : null;
      if (right) params.resource = moduleRightLabel(t, right);
      if (typeof params.level === 'string' && params.level) {
        params.level = rightLevelLabel(t, params.level, right);
      }
    }
    // A price line without a label is named `Line 2` by the server: the screen names it in its own
    // words, as the copy's preview does.
    if (code === 'BUDGET_COLUMN_COPY_PRICE_TOO_LARGE' && typeof params.line === 'string' && typeof params.lineNumber === 'number'
      && params.line === `Line ${params.lineNumber}`) {
      params.line = t('ops:operations.copyBudget.lineNumber', { n: params.lineNumber, defaultValue: params.line });
    }
    // A copy of a column names the budget line, then the reason one of its lines gave. The reason
    // carries its own code and its own parameters, so it is worded first and the whole reads in the
    // language of the screen. An error with no code of its own has no sentence to translate: the
    // server's own, word for word.
    if (code === 'BUDGET_COLUMN_COPY_LINE_REFUSED') {
      const reason = getApiErrorMessage(
        { response: { status: 400, data: { code: params.code, message: '', params: params.params } } },
        t,
        '',
      );
      if (!reason) return message || fallback;
      params.reason = reason;
    }
    // A retired catalog value (rule P7) is named as the field's selector names it, and the message
    // does not list the values allowed: the selector shows them. Plaid, the API and the import report
    // keep that list (`catalog_value_retired`).
    const retiredValue = code === 'catalog_value_retired';
    if (retiredValue) params.value = catalogValueName(params, language) ?? params.value;
    const translated = t(`errors:${retiredValue ? 'catalog_value_no_longer_offered' : code}`, {
      ...params,
      defaultValue: message || fallback,
      ...(variant ? { context: variant } : {}),
      ...refusalSentenceParams(code, usages, applications, t, language, connections, interfaces),
    });
    if (typeof translated === 'string' && translated.trim()) {
      return translated;
    }
  }

  if (message) {
    return message;
  }

  return fallback;
}

/**
 * `getApiErrorMessage` for a failed save of a document's text. A text over the
 * size limit gets a message that says what to do with the document, also when
 * the save is automatic.
 */
export function getDocumentSaveErrorMessage(error: unknown, t: TFunction, fallback: string): string {
  if (getApiErrorCode(error as ApiErrorLike | null | undefined) === 'MARKDOWN_TOO_LARGE') {
    const translated = t('errors:MARKDOWN_TOO_LARGE_DOCUMENT', { defaultValue: '' });
    if (typeof translated === 'string' && translated.trim()) {
      return translated;
    }
  }
  return getApiErrorMessage(error, t, fallback);
}
