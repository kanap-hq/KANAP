import { BULK_LIST_CHANGED_MESSAGE } from '../common/bulk-edit/bulk-edit';
import type { EntityManager } from 'typeorm';
import type { ActionType } from '../technologies/reports/deadline-actions';
import { PRODUCT_NAME } from '../config/product';
import { expectedUnitsInWords } from '../accounts/account-expected-units';

/**
 * The sentences the backend writes itself around a write, in the person's language: the stops of
 * the write guards, the summaries of the preview cards and the messages written after an approval
 * or a rejection. The model writes everything else.
 *
 * English keeps the sentences each operation writes itself. French, German and Spanish name the
 * change once, as on a stamp: the action alone while it waits, then the card's status word and
 * the action ("Rejeté : création de la tâche « Migration »."), so no word has to agree with it.
 */

export type AiWriteLanguage = 'en' | 'fr' | 'de' | 'es';
export type AiTranslatedWriteLanguage = Exclude<AiWriteLanguage, 'en'>;

/** The person's stored locale (`fr-FR` reads as `fr`); English when it is missing or unknown. */
export function aiWriteLanguage(locale: string | null | undefined): AiWriteLanguage {
  const code = String(locale ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return code === 'fr' || code === 'de' || code === 'es' ? code : 'en';
}

/**
 * The language of the screen a request comes from when the person's profile sets none: the screen
 * then follows the browser, whose languages arrive in `Accept-Language`. The first one the interface
 * has, in the browser's order, as the screen picks it (`it, de` reads as `de`); null when none is.
 */
export function screenLanguageOf(acceptLanguage: string | readonly string[] | null | undefined): AiWriteLanguage | null {
  const raw = Array.isArray(acceptLanguage) ? acceptLanguage.join(',') : String(acceptLanguage ?? '');
  for (const part of raw.split(',')) {
    const tag = part.split(';', 1)[0]?.trim().toLowerCase() ?? '';
    const code = tag.split(/[-_]/)[0];
    if (code === 'en' || code === 'fr' || code === 'de' || code === 'es') return code;
  }
  return null;
}

/**
 * The language of the person a write belongs to: their stored locale, else the language of the screen
 * they act from (`AiExecutionContext.screenLanguage`), else English.
 */
export async function personWriteLanguage(
  manager: EntityManager,
  tenantId: string,
  userId: string | null | undefined,
  screenLanguage?: string | null,
): Promise<AiWriteLanguage> {
  if (!userId) return 'en';
  const rows: unknown = await manager.query(
    'SELECT locale FROM users WHERE tenant_id = $1 AND id = $2',
    [tenantId, userId],
  );
  const row = Array.isArray(rows) ? rows[0] as { locale?: string | null } | undefined : undefined;
  return aiWriteLanguage(row?.locale || screenLanguage || null);
}

type Texts = Record<AiWriteLanguage, string>;
type TranslatedTexts = Record<AiTranslatedWriteLanguage, string>;

/** A bulk change whose previews do not cover every record it concerns: nothing was changed. */
const BULK_PREVIEWS_INCOMPLETE: Texts = {
  en: 'I could not prepare a preview for every record this request concerns. Nothing has been changed.',
  fr: "Je n'ai pas pu préparer un aperçu pour chaque élément concerné par cette demande. Rien n'a été modifié.",
  de: 'Ich konnte nicht für jedes von dieser Anfrage betroffene Element eine Vorschau vorbereiten. Es wurde nichts geändert.',
  es: 'No he podido preparar una vista previa para cada elemento afectado por esta solicitud. No se ha modificado nada.',
};

/** A change the model described or asked about without preparing its preview: nothing was changed. */
const WRITE_PREVIEW_MISSING: Texts = {
  en: 'I could not prepare this change for your approval. Nothing has been changed.',
  fr: "Je n'ai pas pu préparer cette modification pour votre approbation. Rien n'a été modifié.",
  de: 'Ich konnte diese Änderung nicht zur Genehmigung vorbereiten. Es wurde nichts geändert.',
  es: 'No he podido preparar este cambio para su aprobación. No se ha modificado nada.',
};

/** A version leaving a manual split for an automatic method: its card removes the stored split itself. */
const MANUAL_ALLOCATION_REMOVED: Texts = {
  en: 'Approving this card also removes the stored manual allocation. No other step is needed.',
  fr: "Approuver cette carte supprime aussi la ventilation manuelle enregistrée. Aucune autre étape n'est nécessaire.",
  de: 'Mit der Genehmigung dieser Karte wird auch die gespeicherte manuelle Zuordnung entfernt. Kein weiterer Schritt ist nötig.',
  es: 'Aprobar esta tarjeta también elimina la asignación manual guardada. No hace falta ningún otro paso.',
};

export function manualAllocationRemovedText(language: AiWriteLanguage): string {
  return MANUAL_ALLOCATION_REMOVED[language];
}

/** Where the shares of a split come from, when a driver computes them. */
export type AllocationBasis = 'headcount' | 'it_users' | 'turnover' | 'department_headcount';

/**
 * A split as a `replace_allocations` card shows it: each company (or company / department) by name,
 * with its share when known, and the driver that computes the shares.
 */
export type AllocationSplitView =
  | { kind: 'none' }
  | { kind: 'automatic' }
  | { kind: 'rows'; rows: Array<{ label: string; pct: number | null }>; basis: AllocationBasis | null };

const NO_ALLOCATION: Texts = { en: 'No allocation rows', fr: 'Aucune ventilation', de: 'Keine Zuordnung', es: 'Sin asignación' };
const AUTOMATIC_ALLOCATION: Texts = { en: 'Automatic allocation', fr: 'Ventilation automatique', de: 'Automatische Zuordnung', es: 'Asignación automática' };
const ALLOCATION_BASIS: Record<AllocationBasis, Texts> = {
  headcount: { en: 'headcount', fr: 'effectif', de: 'Mitarbeiterzahl', es: 'plantilla' },
  it_users: { en: 'IT users', fr: 'utilisateurs IT', de: 'IT-Benutzer', es: 'usuarios IT' },
  turnover: { en: 'turnover', fr: "chiffre d'affaires", de: 'Umsatz', es: 'facturación' },
  department_headcount: { en: 'department headcount', fr: 'effectif des départements', de: 'Mitarbeiterzahl der Abteilungen', es: 'plantilla de los departamentos' },
};
const ALLOCATION_BASIS_PHRASE: Record<AiWriteLanguage, (basis: string) => string> = {
  en: (basis) => `according to the driver: ${basis}`,
  fr: (basis) => `selon l'inducteur : ${basis}`,
  de: (basis) => `nach Zuordnungsschlüssel: ${basis}`,
  es: (basis) => `según el inductor: ${basis}`,
};

export function allocationSplitText(language: AiWriteLanguage, split: AllocationSplitView): string {
  if (split.kind === 'none') return NO_ALLOCATION[language];
  if (split.kind === 'automatic') return AUTOMATIC_ALLOCATION[language];
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const percent = (pct: number) => `${number.format(pct)}${language === 'en' ? '%' : ' %'}`;
  const rows = split.rows.map((row) => (row.pct == null ? row.label : `${row.label} ${percent(row.pct)}`)).join(', ');
  return split.basis ? `${rows} (${ALLOCATION_BASIS_PHRASE[language](ALLOCATION_BASIS[split.basis][language])})` : rows;
}

export function bulkPreviewsIncompleteText(language: AiWriteLanguage): string {
  return BULK_PREVIEWS_INCOMPLETE[language];
}

export function writePreviewMissingText(language: AiWriteLanguage): string {
  return WRITE_PREVIEW_MISSING[language];
}

/** The whole line on a project's or a request's costs, as the cost cards name it (`costWholeLine`). */
const COST_WHOLE_LINE: Record<AiWriteLanguage, string> = { en: 'Whole line', fr: 'Ligne entière', de: 'Ganze Zeile', es: 'Línea completa' };

/**
 * An amount of a project's or a request's costs in the reporting currency: "2500 EUR" in English
 * (the text the model reads), with the separators and the currency of the language otherwise.
 */
export function costMoneyText(language: AiWriteLanguage, amount: number, currency: string): string {
  if (language === 'en' || !currency) return `${amount} ${currency}`.trim();
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat(language, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
}

/** A percentage a year takes from an earlier one. */
const COST_SHARE_CARRIED: Record<AiWriteLanguage, (pct: string, year: number) => string> = {
  en: (pct, year) => `${pct} (carried over from ${year})`,
  fr: (pct, year) => `${pct} (repris de ${year})`,
  de: (pct, year) => `${pct} (aus ${year} übernommen)`,
  es: (pct, year) => `${pct} (tomado de ${year})`,
};

/** The share of a line on the cost card: a percentage (`from`: the earlier year it comes from), an amount, or the whole line. */
export function costShareWords(language: AiWriteLanguage, share: { pct: number } | { amount: number } | null, currency: string, from?: number): string {
  if (!share) return COST_WHOLE_LINE[language];
  if ('amount' in share) return costMoneyText(language, share.amount, currency);
  const pct = `${language === 'en' ? share.pct : new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(share.pct)} %`;
  return from === undefined ? pct : COST_SHARE_CARRIED[language](pct, from);
}

/** The amounts of an entered cost by fiscal year: "2026: 16000 EUR, 2027: 3000 EUR"; "2026 : 16 000 €" in French. */
export function costAmountsWords(language: AiWriteLanguage, amounts: Record<string, number>, currency: string): string {
  const colon = language === 'fr' ? ' : ' : ': ';
  return Object.entries(amounts).map(([year, amount]) => `${year}${colon}${costMoneyText(language, amount, currency)}`).join(', ');
}

// ---------------------------------------------------------------------------------------------
// Preview summaries
// ---------------------------------------------------------------------------------------------

/** The counts of an import (lot I3 of the Plaid import), as rows of the file: created, updated, unchanged. */
const IMPORT_COUNT_LABELS: Record<AiWriteLanguage, { inserted: string; updated: string; unchanged: string; nothing: string }> = {
  en: { inserted: 'Created', updated: 'updated', unchanged: 'unchanged', nothing: 'Nothing has changed.' },
  fr: { inserted: 'Créées', updated: 'mises à jour', unchanged: 'inchangées', nothing: "Rien n'a changé." },
  de: { inserted: 'Erstellt', updated: 'aktualisiert', unchanged: 'unverändert', nothing: 'Es hat sich nichts geändert.' },
  es: { inserted: 'Creadas', updated: 'actualizadas', unchanged: 'sin cambios', nothing: 'No ha cambiado nada.' },
};

/** "Created: 12, updated: 3." The counts that are not zero, in order; the first one capitalised. */
export function importCountsText(language: AiWriteLanguage, counts: { inserted: number; updated: number; unchanged: number }): string {
  const labels = IMPORT_COUNT_LABELS[language];
  const colon = language === 'fr' ? ' : ' : ': ';
  const parts = (['inserted', 'updated', 'unchanged'] as const)
    .filter((key) => counts[key] > 0)
    .map((key) => `${labels[key]}${colon}${counts[key]}`);
  return parts.length === 0 ? labels.nothing : `${capitalize(parts.join(', '))}.`;
}

/** The status words of the preview card (`ai:previewStatuses`), written before the action. */
const STATUS_WORDS: Record<AiTranslatedWriteLanguage, Record<'executed' | 'rejected' | 'expired' | 'failed', string>> = {
  fr: { executed: 'Appliqué', rejected: 'Rejeté', expired: 'Expiré', failed: 'Échec' },
  de: { executed: 'Angewendet', rejected: 'Abgelehnt', expired: 'Abgelaufen', failed: 'Fehlgeschlagen' },
  es: { executed: 'Aplicada', rejected: 'Rechazada', expired: 'Caducada', failed: 'Fallida' },
};

const COLON: TranslatedTexts = { fr: ' : ', de: ': ', es: ': ' };

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** A name in the quotation marks of the language. */
export function quoted(language: AiWriteLanguage, text: string): string {
  switch (language) {
    case 'fr': return `« ${text} »`;
    case 'de': return `„${text}“`;
    case 'es': return `«${text}»`;
    default: return `"${text}"`;
  }
}

/** "Label : value." in the punctuation of the language. */
export function labelled(language: AiWriteLanguage, label: string, value: string | number): string {
  return `${label}${language === 'fr' ? ' : ' : ': '}${value}.`;
}

/**
 * The summary of a preview in French, German or Spanish: the action while it waits (with its
 * details), then the status word and the action. A failure that has an error message shows it,
 * as in English.
 */
export function previewSummaryText(
  language: AiTranslatedWriteLanguage,
  status: string,
  action: string,
  details: { pending?: string[]; executed?: string[]; errorMessage?: string | null } = {},
): string {
  const extra = (lines: string[] | undefined) => (lines && lines.length > 0 ? ` ${lines.join(' ')}` : '');
  // The error in the person's language: an error the backend writes itself reaches them translated.
  if (status === 'failed' && details.errorMessage) return previewErrorText(language, details.errorMessage) ?? details.errorMessage;
  if (status === 'pending') return `${capitalize(action)}.${extra(details.pending)}`;
  const word = STATUS_WORDS[language][status as keyof (typeof STATUS_WORDS)['fr']];
  if (!word) return `${capitalize(action)}.`;
  return `${word}${COLON[language]}${action}.${status === 'executed' ? extra(details.executed) : ''}`;
}

/** A change of the text of a published document: it waits in the draft for "Publish". */
const DRAFT_WRITE_NOTICE: Texts = {
  en: 'The change is saved in the draft: the published text stays as it is until the document is published.',
  fr: 'La modification est enregistrée dans le brouillon : le texte publié ne change pas avant la publication du document.',
  de: 'Die Änderung wird im Entwurf gespeichert: Der veröffentlichte Text bleibt unverändert, bis das Dokument veröffentlicht wird.',
  es: 'El cambio se guarda en el borrador: el texto publicado no cambia hasta que se publique el documento.',
};

export function draftWriteNoticeText(language: AiWriteLanguage): string {
  return DRAFT_WRITE_NOTICE[language];
}

/** The action phrases of the summaries, by operation. */
export const writeActionText = {
  createTask(language: AiTranslatedWriteLanguage, p: { subject: string; on: string | null; standalone: boolean }): string {
    switch (language) {
      case 'fr': return p.standalone
        ? `création de la tâche autonome ${p.subject}`
        : `création de la tâche ${p.subject}${p.on ? ` sur ${p.on}` : ''}`;
      case 'de': return p.standalone
        ? `Eigenständige Aufgabe ${p.subject} erstellen`
        : `Aufgabe ${p.subject}${p.on ? ` für ${p.on}` : ''} erstellen`;
      case 'es': return p.standalone
        ? `creación de la tarea independiente ${p.subject}`
        : `creación de la tarea ${p.subject}${p.on ? ` en ${p.on}` : ''}`;
    }
  },
  importTicket(
    language: AiTranslatedWriteLanguage,
    p: { ticketId: string; provider: string | null; subject: string; on: string | null },
  ): string {
    switch (language) {
      case 'fr': {
        const ticket = p.provider ? `ticket n° ${p.ticketId} de ${p.provider}` : `ticket GLPI n° ${p.ticketId}`;
        return `import du ${ticket} en tâche ${p.subject}${p.on ? ` sur ${p.on}` : ''}`;
      }
      case 'de': {
        const ticket = p.provider ? `Ticket Nr. ${p.ticketId} von ${p.provider}` : `GLPI-Ticket Nr. ${p.ticketId}`;
        return `${ticket} als Aufgabe ${p.subject}${p.on ? ` für ${p.on}` : ''} importieren`;
      }
      case 'es': {
        const ticket = p.provider ? `ticket n.º ${p.ticketId} de ${p.provider}` : `ticket de GLPI n.º ${p.ticketId}`;
        return `importación del ${ticket} como tarea ${p.subject}${p.on ? ` en ${p.on}` : ''}`;
      }
    }
  },
  importFile(language: AiTranslatedWriteLanguage, filename: string, list: string): string {
    switch (language) {
      case 'fr': return `import de ${quoted(language, filename)} dans la liste ${list}`;
      case 'de': return `Import von ${quoted(language, filename)} in die Liste ${list}`;
      case 'es': return `importación de ${quoted(language, filename)} en la lista ${list}`;
    }
  },
  addTaskComment(language: AiTranslatedWriteLanguage, ref: string): string {
    switch (language) {
      case 'fr': return `nouveau commentaire sur ${ref}`;
      case 'de': return `Kommentar zu ${ref} hinzufügen`;
      case 'es': return `nuevo comentario en ${ref}`;
    }
  },
  changeTaskStatus(language: AiTranslatedWriteLanguage, ref: string, from: string, to: string): string {
    switch (language) {
      case 'fr': return `changement de statut de ${ref} (${from} → ${to})`;
      case 'de': return `Status von ${ref} ändern (${from} → ${to})`;
      case 'es': return `cambio de estado de ${ref} (${from} → ${to})`;
    }
  },
  changeTaskAssignee(language: AiTranslatedWriteLanguage, ref: string, from: string, to: string): string {
    switch (language) {
      case 'fr': return `changement d'assignation de ${ref} (${from} → ${to})`;
      case 'de': return `Zuweisung von ${ref} ändern (${from} → ${to})`;
      case 'es': return `cambio de asignación de ${ref} (${from} → ${to})`;
    }
  },
  /** A change of fields of a record named by its reference (a task, a document). */
  updateRecord(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification de ${subject}`;
      case 'de': return `${subject} ändern`;
      case 'es': return `modificación de ${subject}`;
    }
  },
  createDocument(language: AiTranslatedWriteLanguage, subject: string, library: string | null): string {
    switch (language) {
      case 'fr': return `création du document ${subject}${library ? ` dans ${library}` : ''}`;
      case 'de': return `Dokument ${subject}${library ? ` in ${library}` : ''} erstellen`;
      case 'es': return `creación del documento ${subject}${library ? ` en ${library}` : ''}`;
    }
  },
  updateDocumentContent(language: AiTranslatedWriteLanguage, ref: string): string {
    switch (language) {
      case 'fr': return `modification du contenu de ${ref}`;
      case 'de': return `Inhalt von ${ref} ändern`;
      case 'es': return `modificación del contenido de ${ref}`;
    }
  },
  publishDocument(language: AiTranslatedWriteLanguage, ref: string): string {
    switch (language) {
      case 'fr': return `publication de ${ref}`;
      case 'de': return `${ref} veröffentlichen`;
      case 'es': return `publicación de ${ref}`;
    }
  },
  updateDocumentLinks(language: AiTranslatedWriteLanguage, ref: string): string {
    switch (language) {
      case 'fr': return `modification des liens de ${ref}`;
      case 'de': return `Verknüpfungen von ${ref} ändern`;
      case 'es': return `modificación de los vínculos de ${ref}`;
    }
  },
  /** The creation or the change of a record of a module or of master data, by its entity type. */
  writeRecord(language: AiTranslatedWriteLanguage, action: 'create' | 'update', entityType: string, subject: string): string {
    const noun = RECORD_NOUNS[entityType] ?? RECORD_NOUNS.default;
    switch (language) {
      case 'fr': return `${action === 'create' ? 'création' : 'modification'} ${noun.fr} ${subject}`;
      case 'de': return `${noun.de} ${subject} ${action === 'create' ? 'erstellen' : 'ändern'}`;
      case 'es': return `${action === 'create' ? 'creación' : 'modificación'} ${noun.es} ${subject}`;
    }
  },
  /** The share of a line linked to a project or a request for one fiscal year (lot E3c-2). */
  setCostShare(language: AiTranslatedWriteLanguage, line: string, year: number, subject: string, from: string, to: string): string {
    switch (language) {
      case 'fr': return `modification de la part de ${line} pour ${year} sur ${subject} (${from} → ${to})`;
      case 'de': return `Anteil von ${line} für ${year} an ${subject} ändern (${from} → ${to})`;
      case 'es': return `cambio de la parte de ${line} para ${year} en ${subject} (${from} → ${to})`;
    }
  },
  /** A cost entered by hand on a project or a request (lot E3c-2). */
  addCostItem(language: AiTranslatedWriteLanguage, label: string, subject: string, amounts: string): string {
    switch (language) {
      case 'fr': return `ajout du coût saisi ${quoted(language, label)} à ${subject} (${amounts})`;
      case 'de': return `Erfasste Kosten ${quoted(language, label)} zu ${subject} hinzufügen (${amounts})`;
      case 'es': return `adición del coste introducido ${quoted(language, label)} a ${subject} (${amounts})`;
    }
  },
  updateRelations(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des relations de ${subject}`;
      case 'de': return `Beziehungen von ${subject} ändern`;
      case 'es': return `modificación de las relaciones de ${subject}`;
    }
  },
  /**
   * An application's deployment, named by its label as the Deployments tab names it, after the
   * application: a label may end with "all companies of the application".
   */
  changeDeployment(language: AiTranslatedWriteLanguage, action: 'create' | 'update' | 'delete', environment: string, subject: string): string {
    switch (language) {
      case 'fr': return `${{ create: 'création', update: 'modification', delete: 'suppression' }[action]} d'un déploiement de ${subject} (${environment})`;
      case 'de': return `Bereitstellung von ${subject} (${environment}) ${{ create: 'anlegen', update: 'ändern', delete: 'löschen' }[action]}`;
      case 'es': return `${{ create: 'creación', update: 'modificación', delete: 'eliminación' }[action]} de un despliegue de ${subject} (${environment})`;
    }
  },
  /** Servers of an application attached to a deployment, detached from it, or changed on it; the deployment by its label. */
  assignServers(language: AiTranslatedWriteLanguage, action: 'add' | 'remove' | 'update', servers: string, deployment: string, subject: string): string {
    const where = deployment ? ` (${deployment})` : '';
    switch (language) {
      case 'fr': return `${{ add: `rattachement de ${servers} à un`, remove: `retrait de ${servers} d'un`, update: `modification de ${servers} sur un` }[action]} déploiement de ${subject}${where}`;
      case 'de': return `${servers} ${{ add: 'einer Bereitstellung', remove: 'von einer Bereitstellung', update: 'auf einer Bereitstellung' }[action]} von ${subject}${where} ${{ add: 'zuordnen', remove: 'lösen', update: 'ändern' }[action]}`;
      case 'es': return `${{ add: `asignación de ${servers} a`, remove: `retirada de ${servers} de`, update: `modificación de ${servers} en` }[action]} un despliegue de ${subject}${where}`;
    }
  },
  /** A technology adopted from the KANAP catalog: the record comes from the catalog, not typed. */
  adoptTechnology(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `adoption de ${quoted(language, subject)} depuis le catalogue ${PRODUCT_NAME}`;
      case 'de': return `${quoted(language, subject)} aus dem ${PRODUCT_NAME}-Katalog übernehmen`;
      case 'es': return `adopción de ${quoted(language, subject)} del catálogo ${PRODUCT_NAME}`;
    }
  },
  /** The links of a technology to its applications and servers. */
  updateTechnologyLinks(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des liens de ${subject}`;
      case 'de': return `Verknüpfungen von ${subject} ändern`;
      case 'es': return `modificación de los vínculos de ${subject}`;
    }
  },
  /** The versions of a technology: added and changed in one preview. */
  updateTechnologyVersions(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des versions de ${subject}`;
      case 'de': return `Versionen von ${subject} ändern`;
      case 'es': return `modificación de las versiones de ${subject}`;
    }
  },
  /** The owners and support contacts of a technology. */
  updateTechnologyPeople(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des responsables et contacts de ${subject}`;
      case 'de': return `Verantwortliche und Kontakte von ${subject} ändern`;
      case 'es': return `modificación de los responsables y contactos de ${subject}`;
    }
  },
  /** The web links of a technology. */
  updateTechnologyWebLinks(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des liens web de ${subject}`;
      case 'de': return `Weblinks von ${subject} ändern`;
      case 'es': return `modificación de los enlaces web de ${subject}`;
    }
  },
  /** The vulnerability alert setting and the version exceptions of a technology. */
  setTechnologyVulnerabilityAlerts(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des alertes de vulnérabilité de ${subject}`;
      case 'de': return `Sicherheitswarnungen von ${subject} ändern`;
      case 'es': return `modificación de las alertas de vulnerabilidades de ${subject}`;
    }
  },
  /** The type of a software: technology, utility or application. */
  changeSoftwareType(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `changement du type de ${subject}`;
      case 'de': return `Typ von ${subject} ändern`;
      case 'es': return `cambio del tipo de ${subject}`;
    }
  },
  /** The software an application is, its versions and its alerts. */
  setApplicationSoftware(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification du logiciel suivi de ${subject}`;
      case 'de': return `verfolgte Software von ${subject} ändern`;
      case 'es': return `modificación del software seguido de ${subject}`;
    }
  },
  /** A project, a request or a task attached to an end of support deadline, or detached from it. */
  updateEndOfSupportActions(language: AiTranslatedWriteLanguage, p: { attach: boolean; type: ActionType; item: string; subject: string }): string {
    switch (language) {
      case 'fr': {
        const of = { project: 'du projet', request: 'de la demande', task: 'de la tâche' }[p.type];
        return p.attach
          ? `rattachement ${of} ${p.item} à l'échéance de fin de support de ${p.subject}`
          : `détachement ${of} ${p.item} de l'échéance de fin de support de ${p.subject}`;
      }
      case 'de': return p.attach
        ? `${{ project: 'Projekt', request: 'Anfrage', task: 'Aufgabe' }[p.type]} ${p.item} der Supportende-Frist von ${p.subject} zuordnen`
        : `Zuordnung ${{ project: 'des Projekts', request: 'der Anfrage', task: 'der Aufgabe' }[p.type]} ${p.item} zur Supportende-Frist von ${p.subject} aufheben`;
      case 'es': {
        const of = { project: 'del proyecto', request: 'de la solicitud', task: 'de la tarea' }[p.type];
        return p.attach
          ? `asignación ${of} ${p.item} al vencimiento de fin de soporte de ${p.subject}`
          : `retirada ${of} ${p.item} del vencimiento de fin de soporte de ${p.subject}`;
      }
    }
  },
  /** A journal note on an incident: the journal only takes additions. */
  addIncidentNote(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `ajout d'une note à l'incident ${subject}`;
      case 'de': return `Notiz zum Vorfall ${subject} hinzufügen`;
      case 'es': return `adición de una nota al incidente ${subject}`;
    }
  },
  /** The links of an incident, added and removed in one preview. */
  updateIncidentLinks(language: AiTranslatedWriteLanguage, subject: string): string {
    switch (language) {
      case 'fr': return `modification des liens de l'incident ${subject}`;
      case 'de': return `Verknüpfungen des Vorfalls ${subject} ändern`;
      case 'es': return `modificación de los vínculos del incidente ${subject}`;
    }
  },
  /** An administrator changes the state of an incident; the reason is mandatory. */
  changeIncidentState(
    language: AiTranslatedWriteLanguage,
    action: 'reopen' | 'cancel',
    subject: string,
  ): string {
    switch (language) {
      case 'fr': return action === 'reopen'
        ? `réouverture de l'incident ${subject}`
        : `annulation de l'incident ${subject}`;
      case 'de': return action === 'reopen'
        ? `Vorfall ${subject} wieder öffnen`
        : `Vorfall ${subject} abbrechen`;
      case 'es': return action === 'reopen'
        ? `reapertura del incidente ${subject}`
        : `cancelación del incidente ${subject}`;
    }
  },
  /** An administrator restricts an incident or lifts its confidentiality. */
  setIncidentConfidentiality(
    language: AiTranslatedWriteLanguage,
    confidential: boolean,
    subject: string,
  ): string {
    switch (language) {
      case 'fr': return confidential
        ? `passage de l'incident ${subject} en confidentiel`
        : `levée de la confidentialité de l'incident ${subject}`;
      case 'de': return confidential
        ? `Vorfall ${subject} als vertraulich markieren`
        : `Vertraulichkeit des Vorfalls ${subject} aufheben`;
      case 'es': return confidential
        ? `marcado del incidente ${subject} como confidencial`
        : `levantamiento de la confidencialidad del incidente ${subject}`;
    }
  },
  /** The deletion of one record, the only irreversible write: one record at a time, under approval. */
  deleteRecord(language: AiTranslatedWriteLanguage, entityType: string, subject: string): string {
    const noun = RECORD_NOUNS[entityType] ?? RECORD_NOUNS.default;
    switch (language) {
      case 'fr': return `suppression ${noun.fr} ${subject}`;
      case 'de': return `${noun.de} ${subject} löschen`;
      case 'es': return `eliminación ${noun.es} ${subject}`;
    }
  },
  writeFinancialPlan(
    language: AiTranslatedWriteLanguage,
    action: 'create_version' | 'update_version' | 'upsert_amounts' | 'replace_allocations',
    subject: string,
  ): string {
    const texts: Record<typeof action, TranslatedTexts> = {
      create_version: {
        fr: `création d'une version budgétaire pour ${subject}`,
        de: `Budgetversion für ${subject} erstellen`,
        es: `creación de una versión presupuestaria para ${subject}`,
      },
      update_version: {
        fr: `modification de la version budgétaire ${subject}`,
        de: `Budgetversion ${subject} ändern`,
        es: `modificación de la versión presupuestaria ${subject}`,
      },
      upsert_amounts: {
        fr: `modification des montants de ${subject}`,
        de: `Beträge von ${subject} ändern`,
        es: `modificación de los importes de ${subject}`,
      },
      replace_allocations: {
        fr: `remplacement des ventilations de ${subject}`,
        de: `Zuordnungen von ${subject} ersetzen`,
        es: `sustitución de las asignaciones de ${subject}`,
      },
    };
    return texts[action][language];
  },
};

/**
 * The record of each entity type with its article: "de l'application" in French, "del contrato"
 * in Spanish, the noun alone in German (its phrases end with the verb).
 */
const RECORD_NOUNS: Record<string, TranslatedTexts> = {
  applications: { fr: "de l'application", de: 'Anwendung', es: 'de la aplicación' },
  assets: { fr: "de l'actif", de: 'Asset', es: 'del activo' },
  contracts: { fr: 'du contrat', de: 'Vertrag', es: 'del contrato' },
  projects: { fr: 'du projet', de: 'Projekt', es: 'del proyecto' },
  requests: { fr: 'de la demande', de: 'Anfrage', es: 'de la solicitud' },
  interfaces: { fr: "de l'interface", de: 'Schnittstelle', es: 'de la interfaz' },
  connections: { fr: 'de la connexion', de: 'Verbindung', es: 'de la conexión' },
  budget_lines: { fr: 'de la ligne budgétaire', de: 'Budgetzeile', es: 'de la línea presupuestaria' },
  incidents: { fr: "de l'incident", de: 'Vorfall', es: 'del incidente' },
  technologies: { fr: 'de la technologie', de: 'Technologie', es: 'de la tecnología' },
  utilities: { fr: "de l'utilitaire", de: 'Dienstprogramm', es: 'de la utilidad' },
  companies: { fr: 'de la société', de: 'Unternehmen', es: 'de la empresa' },
  departments: { fr: 'du département', de: 'Abteilung', es: 'del departamento' },
  suppliers: { fr: 'du fournisseur', de: 'Lieferant', es: 'del proveedor' },
  contacts: { fr: 'du contact', de: 'Kontakt', es: 'del contacto' },
  tasks: { fr: 'de la tâche', de: 'Aufgabe', es: 'de la tarea' },
  accounts: { fr: 'du compte', de: 'Konto', es: 'de la cuenta' },
  chart_of_accounts: { fr: 'du plan comptable', de: 'Kontenplan', es: 'del plan de cuentas' },
  analytics_categories: { fr: 'de la valeur de dimension', de: 'Dimensionswert', es: 'del valor de dimensión' },
  business_processes: { fr: 'du processus métier', de: 'Geschäftsprozess', es: 'del proceso de negocio' },
  locations: { fr: 'du site', de: 'Standort', es: 'de la ubicación' },
  documents: { fr: 'du document', de: 'Dokument', es: 'del documento' },
  default: { fr: "de l'élément", de: 'Element', es: 'del elemento' },
};

/** The card's warning on a closure: the record freezes and only an administrator reopens it. */
const INCIDENT_CLOSURE_WARNING: Texts = {
  en: 'This closes and freezes the incident: only an administrator can reopen it.',
  fr: "Cette clôture fige l'incident : seul un administrateur pourra le rouvrir.",
  de: 'Dies schließt und sperrt den Vorfall: Nur ein Administrator kann ihn wieder öffnen.',
  es: 'Esto cierra y bloquea el incidente: solo un administrador podrá reabrirlo.',
};

/** The card's warning on a cancellation: the record freezes until an administrator reopens it. */
const INCIDENT_CANCEL_WARNING: Texts = {
  en: 'This cancellation freezes the incident: only an administrator can reopen it.',
  fr: "Cette annulation fige l'incident : seul un administrateur pourra le rouvrir.",
  de: 'Diese Annullierung sperrt den Vorfall: Nur ein Administrator kann ihn wieder öffnen.',
  es: 'Esta anulación bloquea el incidente: solo un administrador podrá reabrirlo.',
};

/** The card's warning when the change makes the restricted incident disappear for the person. */
const INCIDENT_ACCESS_WARNING: Texts = {
  en: 'After this change, only register administrators, the reporter and the owner can open it. You will be taken back to the register.',
  fr: "Après cette modification, seuls les administrateurs du registre, le déclarant et le responsable pourront l'ouvrir. Vous serez renvoyé vers le registre.",
  de: 'Nach dieser Änderung können nur noch Registeradministratoren, der Melder und der Verantwortliche ihn öffnen. Sie werden zum Register zurückgeführt.',
  es: 'Tras este cambio, solo los administradores del registro, el notificante y el responsable podrán abrirlo. Volverá al registro.',
};

/**
 * The card's warning when its account expects quantity and price entry: the amounts Kad
 * writes are totals, never quantity × price, so the line's list shows them "To check". `amounts`:
 * Kad writes the amounts (a line's amounts, a new line with its amounts); `account`: the change
 * moves lines with their amounts onto the account (one line, or `many` in bulk). `account` is the
 * account as the card names it, `6100 - Software`. Nothing is refused: the card is approved as any other.
 * `units`: the units the account expects, said as the Budget tab's dot says them
 * (`ops:budgetTab.entryCheck.withUnits`); `units` as the kind: the line's columns are built as
 * quantity × price, with no calculation line in one of them (`ops:budgetTab.entryCheck.unitsAccount`).
 */
export function quantityPriceExpectedWarning(
  language: AiWriteLanguage,
  kind: 'amounts' | 'account' | 'units',
  account: string,
  many = false,
  units: readonly string[] | null = null,
): string {
  const words = units?.length ? expectedUnitsInWords(units, language) : null;
  if (kind === 'units' && words) {
    return {
      en: `The account ${account} expects calculation lines in ${words}: the columns built without one will be to check, to complete on the Budget tab of ${many ? 'each line' : 'the line'}.`,
      fr: `Le compte ${account} attend des lignes de calcul en ${words} : les colonnes construites sans l'une d'elles seront à vérifier, à compléter dans l'onglet Budget de ${many ? 'chaque ligne' : 'la ligne'}.`,
      de: `Das Konto ${account} erwartet Berechnungszeilen in der Einheit ${words}: Spalten ohne eine solche Zeile sind danach zu prüfen und auf der Registerkarte Budget ${many ? 'jeder Zeile' : 'der Zeile'} zu ergänzen.`,
      es: `La cuenta ${account} espera líneas de cálculo en ${words}: las columnas construidas sin ninguna quedarán por verificar y se completan en la pestaña Presupuesto de ${many ? 'cada línea' : 'la línea'}.`,
    }[language];
  }
  const expects = {
    en: `The account ${account} expects quantity and price entry${words ? `, with calculation lines in ${words}` : ''}`,
    fr: `Le compte ${account} attend une saisie en quantité et prix${words ? `, avec des lignes de calcul en ${words}` : ''}`,
    de: `Das Konto ${account} erwartet eine Erfassung nach Menge und Preis${words ? `, mit Berechnungszeilen in der Einheit ${words}` : ''}`,
    es: `La cuenta ${account} espera una introducción por cantidad y precio${words ? `, con líneas de cálculo en ${words}` : ''}`,
  }[language];
  if (kind === 'amounts') {
    return {
      en: `${expects}, and Kad only writes a total: this amount will be to check, to complete on the line's Budget tab.`,
      fr: `${expects}, et Kad n'écrit qu'un total : ce montant sera à vérifier, à compléter dans l'onglet Budget de la ligne.`,
      de: `${expects}, und Kad schreibt nur einen Gesamtbetrag: Dieser Betrag ist danach zu prüfen und auf der Registerkarte Budget der Zeile zu ergänzen.`,
      es: `${expects}, y Kad solo escribe un total: este importe quedará por verificar y se completa en la pestaña Presupuesto de la línea.`,
    }[language];
  }
  return {
    en: `${expects}: the amounts not entered that way will be to check, to complete on the Budget tab of ${many ? 'each line' : 'the line'}.`,
    fr: `${expects} : les montants qui ne sont pas saisis ainsi seront à vérifier, à compléter dans l'onglet Budget de ${many ? 'chaque ligne' : 'la ligne'}.`,
    de: `${expects}: Beträge, die nicht so erfasst sind, sind danach zu prüfen und auf der Registerkarte Budget ${many ? 'jeder Zeile' : 'der Zeile'} zu ergänzen.`,
    es: `${expects}: los importes que no se introducen así quedarán por verificar y se completan en la pestaña Presupuesto de ${many ? 'cada línea' : 'la línea'}.`,
  }[language];
}

/** The card's key of that warning: the frontend labels it as the list's column, "To check" (`ai:previewCard.fields.entry_check_warning`). */
export const ENTRY_CHECK_WARNING_FIELD = 'entry_check_warning';

export function incidentClosureWarning(language: AiWriteLanguage): string {
  return INCIDENT_CLOSURE_WARNING[language];
}

export function incidentCancelWarning(language: AiWriteLanguage): string {
  return INCIDENT_CANCEL_WARNING[language];
}

export function incidentAccessWarning(language: AiWriteLanguage): string {
  return INCIDENT_ACCESS_WARNING[language];
}

/** The three families of an incident's links, named as the Relations tab names them. */
const INCIDENT_LINK_KIND_LABELS: Record<'assets' | 'applications' | 'technologies', Texts> = {
  assets: { en: 'Linked assets', fr: 'Actifs liés', de: 'Verknüpfte Assets', es: 'Activos vinculados' },
  applications: { en: 'Linked applications', fr: 'Applications liées', de: 'Verknüpfte Anwendungen', es: 'Aplicaciones vinculadas' },
  technologies: { en: 'Linked technologies', fr: 'Technologies liées', de: 'Verknüpfte Technologien', es: 'Tecnologías vinculadas' },
};

export function incidentLinkKindText(
  language: AiWriteLanguage,
  kind: 'assets' | 'applications' | 'technologies',
): string {
  return INCIDENT_LINK_KIND_LABELS[kind][language];
}

/** The journal note card: its title and the optional event time. */
export function incidentNoteLabel(language: AiWriteLanguage): string {
  return { en: 'Note', fr: 'Note', de: 'Notiz', es: 'Nota' }[language];
}

export function incidentOccurredAtLabel(language: AiWriteLanguage): string {
  return { en: 'Occurred at', fr: "Date de l'événement", de: 'Zeitpunkt', es: 'Fecha del evento' }[language];
}

/** The mandatory reason of a reopen or a cancellation, as the screen asks for it. */
export function incidentReasonLabel(language: AiWriteLanguage): string {
  return { en: 'Reason', fr: 'Raison', de: 'Grund', es: 'Motivo' }[language];
}

export type IncidentLinkCardGroup = {
  /** The links the preview adds, as "AST-12 - name". */
  add: string[];
  /** The links it removes. */
  remove: string[];
  /** Links already present: nothing is written for them. */
  already: string[];
  /** Links already absent: nothing is written for them. */
  absent: string[];
};

/**
 * The markdown block of one link family on the card: what the approval adds and removes, then
 * the links it leaves as they are. Empty blocks are left out, so a preview with nothing to write
 * still says what it found.
 */
export function incidentLinkCardText(language: AiWriteLanguage, group: IncidentLinkCardGroup): string {
  const headings = {
    add: { en: 'Added', fr: 'Ajoutés', de: 'Hinzugefügt', es: 'Añadidos' }[language],
    remove: { en: 'Removed', fr: 'Retirés', de: 'Entfernt', es: 'Retirados' }[language],
    already: { en: 'Already linked', fr: 'Déjà liés', de: 'Bereits verknüpft', es: 'Ya vinculados' }[language],
    absent: { en: 'Not linked', fr: 'Pas liés', de: 'Nicht verknüpft', es: 'No vinculados' }[language],
  };
  const blocks: string[] = [];
  for (const key of ['add', 'remove', 'already', 'absent'] as const) {
    const items = group[key].filter((item) => item.trim().length > 0);
    if (items.length === 0) continue;
    blocks.push([`**${headings[key]}**`, ...items.map((item) => `- ${escapeMarkdownLabel(item)}`)].join('\n'));
  }
  return blocks.join('\n\n');
}

/** A record's label is data, not Markdown: escape the characters that would style the card. */
export function escapeMarkdownLabel(value: string): string {
  return value
    // The escape character itself first, so the backslashes added below stay single.
    .replace(/\\/g, '\\\\')
    .replace(/~/g, '\\~')
    // A leading list marker, quote or ordered-list number would structure the line.
    .replace(/^([>+-])/, '\\$1')
    .replace(/^(\d+)\./, '$1\\.')
    .replace(/([*_\[\]`#])/g, '\\$1');
}

/** The tech-link card group: the four headings of one kind, with the server wording for `already`. */
export type TechnologyLinkCardGroup = {
  add: string[];
  remove: string[];
  /** The links already there whose exact number changes. */
  number?: string[];
  already: string[];
  absent: string[];
};

export type TechnologyAdoptionCard = {
  /** The code of the family the adoption writes; the card shows it as its own field. */
  family: string;
  /** The catalog entry's key, listed when the adoption completes a hand-typed record. */
  catalog_key?: string | null;
  versions: number;
  support_from: string | null;
  support_to: string | null;
  /** The hand-typed record the adoption completes, when the catalog entry has one of its name. */
  completes?: { reference: string; missing_versions: string[]; typed_versions?: string[]; fills_description: boolean } | null;
};

/**
 * The catalog block of an adoption preview: the versions it brings, with the range of their
 * end-of-support dates. A completion under an existing hand-typed record says so and lists what
 * the adoption adds (the catalog key, the missing versions, the description when the record has
 * none) and which typed versions it completes. The family is a field of its own on the card, named from the tenant's list on the
 * frontend, in the person's language. The fields the person added are listed apart from this block.
 */
export function technologyAdoptionCardText(language: AiWriteLanguage, adoption: TechnologyAdoptionCard): string {
  const count = adoption.versions;
  const from = adoption.support_from;
  const to = adoption.support_to;
  const versions = {
    en: count === 1 ? '1 version' : `${count} versions`,
    fr: count === 1 ? '1 version' : `${count} versions`,
    de: count === 1 ? '1 Version' : `${count} Versionen`,
    es: count === 1 ? '1 versión' : `${count} versiones`,
  }[language];
  const range = from && to
    ? {
      en: `end of support from ${from} to ${to}`,
      fr: `fin de support de ${from} à ${to}`,
      de: `Supportende von ${from} bis ${to}`,
      es: `fin de soporte de ${from} a ${to}`,
    }[language]
    : from
      ? { en: `end of support from ${from}`, fr: `fin de support à partir du ${from}`, de: `Supportende ab ${from}`, es: `fin de soporte desde el ${from}` }[language]
      : to
        ? { en: `end of support up to ${to}`, fr: `fin de support jusqu'au ${to}`, de: `Supportende bis ${to}`, es: `fin de soporte hasta el ${to}` }[language]
        : { en: 'no end-of-support date', fr: 'sans date de fin de support', de: 'ohne Supportende', es: 'sin fecha de fin de soporte' }[language];
  const separator = language === 'fr' ? ' : ' : ': ';
  if (adoption.completes) {
    const heading = {
      en: `Completes ${adoption.completes.reference} with the ${PRODUCT_NAME} catalog`,
      fr: `Complète ${adoption.completes.reference} avec le catalogue ${PRODUCT_NAME}`,
      de: `Ergänzt ${adoption.completes.reference} aus dem ${PRODUCT_NAME}-Katalog`,
      es: `Completa ${adoption.completes.reference} con el catálogo ${PRODUCT_NAME}`,
    }[language];
    const keyLabel = { en: 'Catalog key', fr: 'Clé de catalogue', de: 'Katalogschlüssel', es: 'Clave de catálogo' }[language];
    const missingLabel = { en: 'missing versions', fr: 'versions manquantes', de: 'fehlende Versionen', es: 'versiones que faltan' }[language];
    const description = {
      en: 'Description added (the record has none)',
      fr: "Description ajoutée (la fiche n'en a pas)",
      de: 'Beschreibung ergänzt (der Eintrag hat keine)',
      es: 'Descripción añadida (la ficha no tiene)',
    }[language];
    const lines = [`- ${keyLabel}${separator}${escapeMarkdownLabel(String(adoption.catalog_key ?? ''))}`];
    if (adoption.completes.missing_versions.length) {
      lines.push(`- ${adoption.completes.missing_versions.length} ${missingLabel}${separator}${adoption.completes.missing_versions.join(', ')}`);
    }
    if (adoption.completes.typed_versions?.length) {
      const typedLabel = {
        en: 'Versions already there, completed from the catalog (dates already entered stay)',
        fr: 'Versions déjà présentes, complétées par le catalogue (les dates saisies restent)',
        de: 'Vorhandene Versionen, aus dem Katalog ergänzt (eingegebene Daten bleiben)',
        es: 'Versiones ya presentes, completadas con el catálogo (las fechas indicadas se mantienen)',
      }[language];
      lines.push(`- ${typedLabel}${separator}${adoption.completes.typed_versions.join(', ')}`);
    }
    if (adoption.completes.fills_description) lines.push(`- ${description}`);
    lines.push(`- ${versions}, ${range}`);
    return [`**${heading}**`, ...lines].join('\n');
  }
  const heading = {
    en: `Adopted from the ${PRODUCT_NAME} catalog`,
    fr: `Adoptée du catalogue ${PRODUCT_NAME}`,
    de: `Aus dem ${PRODUCT_NAME}-Katalog übernommen`,
    es: `Adoptada del catálogo ${PRODUCT_NAME}`,
  }[language];
  return [`**${heading}**`, `- ${versions}, ${range}`].join('\n');
}

/**
 * The versions of a technology as the card of `update_technology_versions` names them: an added
 * version with its end of support, a changed version with what moved, and, on the undo, the
 * versions the undo restores but does not remove.
 */
export type TechnologyVersionEditAdd = { label: string; end: string | null };
export type TechnologyVersionEditUpdate = {
  label: string;
  next_label: string | null;
  old_end: string | null;
  new_end: string | null;
  notes: 'updated' | 'cleared' | null;
  catalog: boolean;
};

export function technologyVersionEditCardText(
  language: AiWriteLanguage,
  edit: { add: TechnologyVersionEditAdd[]; update: TechnologyVersionEditUpdate[]; kept: string[] },
): string {
  const none = { en: 'none', fr: 'aucune', de: 'keine', es: 'ninguna' }[language];
  const noDate = { en: 'no support date', fr: 'sans date de support', de: 'ohne Supportdatum', es: 'sin fecha de soporte' }[language];
  const endOfSupport = { en: 'end of support', fr: 'fin de support', de: 'Supportende', es: 'fin de soporte' }[language];
  const newVersion = { en: 'new version', fr: 'nouvelle version', de: 'neue Version', es: 'nueva versión' }[language];
  const notesUpdated = { en: 'notes updated', fr: 'notes mises à jour', de: 'Notizen aktualisiert', es: 'notas actualizadas' }[language];
  const notesCleared = { en: 'notes cleared', fr: 'notes effacées', de: 'Notizen gelöscht', es: 'notas borradas' }[language];
  const catalog = { en: `from the ${PRODUCT_NAME} catalog`, fr: `du catalogue ${PRODUCT_NAME}`, de: `aus dem ${PRODUCT_NAME}-Katalog`, es: `del catálogo ${PRODUCT_NAME}` }[language];
  const lines: string[] = [];
  for (const add of edit.add) {
    const end = add.end ? `${endOfSupport} ${add.end}` : noDate;
    lines.push(`- ${newVersion} ${add.label} (${end})`);
  }
  for (const update of edit.update) {
    const name = update.next_label ? `${update.label} → ${update.next_label}` : update.label;
    const parts: string[] = [];
    if (update.old_end !== update.new_end) {
      parts.push(`${endOfSupport} ${update.old_end ?? none} → ${update.new_end ?? none}`);
    }
    if (update.notes === 'updated') parts.push(notesUpdated);
    if (update.notes === 'cleared') parts.push(notesCleared);
    const suffix = update.catalog ? ` (${catalog})` : '';
    const colon = language === 'fr' ? ' : ' : ': ';
    lines.push(parts.length > 0 ? `- ${name}${colon}${parts.join('; ')}${suffix}` : `- ${name}${suffix}`);
  }
  const blocks: string[] = [];
  if (lines.length > 0) blocks.push(lines.join('\n'));
  if (edit.kept.length > 0) {
    const heading = { en: 'Kept', fr: 'Conservées', de: 'Beibehalten', es: 'Conservadas' }[language];
    const note = {
      en: 'the undo restores the changed versions, not the new one',
      fr: "l'annulation restaure les versions modifiées, pas la nouvelle",
      de: 'das Rückgängigmachen stellt die geänderten Versionen wieder her, nicht die neue',
      es: 'la anulación restaura las versiones modificadas, no la nueva',
    }[language];
    blocks.push([`**${heading}**`, ...edit.kept.map((label) => `- ${newVersion} ${label} (${note})`)].join('\n'));
  }
  return blocks.join('\n\n');
}

/**
 * The card of a move to a catalog version: the two versions, what moves, the applications that stay
 * because the person cannot read them, and that there is no undo.
 */
export function technologyVersionMoveCard(
  language: AiWriteLanguage,
  move: { from: { label: string }; to: { label: string }; servers: number; applications: number; applications_hidden: boolean },
): Record<string, { label: string; from: string | null; to: string }> {
  const count = (n: number, [one, many]: readonly [string, string]) => (n > 0 ? `${n} ${n === 1 ? one : many}` : null);
  const servers = ({
    en: ['server', 'servers'], fr: ['serveur', 'serveurs'], de: ['Server', 'Server'], es: ['servidor', 'servidores'],
  } as const)[language];
  const applications = ({
    en: ['application', 'applications'], fr: ['application', 'applications'],
    de: ['Anwendung', 'Anwendungen'], es: ['aplicación', 'aplicaciones'],
  } as const)[language];
  const moved = [count(move.servers, servers), count(move.applications, applications)].filter(Boolean).join(', ');
  const card: Record<string, { label: string; from: string | null; to: string }> = {
    technology_version_move: {
      label: { en: 'Version', fr: 'Version', de: 'Version', es: 'Versión' }[language],
      from: move.from.label,
      to: move.to.label,
    },
    technology_links_moved: {
      label: { en: 'Links moved', fr: 'Liens déplacés', de: 'Verschobene Verknüpfungen', es: 'Vínculos movidos' }[language],
      from: null,
      to: moved,
    },
  };
  if (move.applications_hidden) {
    card.technology_applications_kept = {
      label: { en: 'Applications that stay', fr: 'Applications qui restent', de: 'Verbleibende Anwendungen', es: 'Aplicaciones que se quedan' }[language],
      from: null,
      to: {
        en: `Some applications stay on ${move.from.label}: you cannot read them.`,
        fr: `Certaines applications restent sur ${move.from.label} : vous n’y avez pas accès.`,
        de: `Einige Anwendungen bleiben auf ${move.from.label}: Sie haben keinen Lesezugriff darauf.`,
        es: `Algunas aplicaciones se quedan en ${move.from.label}: no tiene acceso a ellas.`,
      }[language],
    };
  }
  card.technology_move_undo = {
    label: { en: 'Undo', fr: 'Annulation', de: 'Rückgängig', es: 'Anulación' }[language],
    from: null,
    to: {
      en: 'This move cannot be undone.',
      fr: 'Ce déplacement ne peut pas être annulé.',
      de: 'Diese Verschiebung kann nicht rückgängig gemacht werden.',
      es: 'Este traslado no se puede anular.',
    }[language],
  };
  return card;
}

/**
 * The markdown block of the applications or the servers of a technology: what the approval adds
 * and removes, then what it leaves as it is. A server that already has the technology is listed as
 * equipped, not as linked. French and Spanish headings agree with the subject (`applications`
 * is feminine). Labels are data: they are escaped as the incident card escapes them.
 */
export function technologyLinkCardText(
  language: AiWriteLanguage,
  group: TechnologyLinkCardGroup,
  alreadyHeading: 'linked' | 'equipped' = 'linked',
  subject: 'applications' | 'servers' = 'servers',
): string {
  const headings = subject === 'applications'
    ? {
      add: { en: 'Added', fr: 'Ajoutées', de: 'Hinzugefügt', es: 'Añadidas' }[language],
      remove: { en: 'Removed', fr: 'Retirées', de: 'Entfernt', es: 'Retiradas' }[language],
      already: { en: 'Already linked', fr: 'Déjà liées', de: 'Bereits verknüpft', es: 'Ya vinculadas' }[language],
      absent: { en: 'Not linked', fr: 'Non liées', de: 'Nicht verknüpft', es: 'No vinculadas' }[language],
    }
    : {
      add: { en: 'Added', fr: 'Ajoutés', de: 'Hinzugefügt', es: 'Añadidos' }[language],
      remove: { en: 'Removed', fr: 'Retirés', de: 'Entfernt', es: 'Retirados' }[language],
      already: alreadyHeading === 'equipped'
        ? { en: 'Already equipped', fr: 'Déjà équipés', de: 'Bereits ausgestattet', es: 'Ya equipados' }[language]
        : { en: 'Already linked', fr: 'Déjà liés', de: 'Bereits verknüpft', es: 'Ya vinculados' }[language],
      absent: { en: 'Not linked', fr: 'Non liés', de: 'Nicht verknüpft', es: 'No vinculados' }[language],
    };
  const numbered = { en: 'Exact version', fr: 'Version exacte', de: 'Genaue Version', es: 'Versión exacta' }[language];
  const blocks: string[] = [];
  for (const [key, heading] of [['add', headings.add], ['remove', headings.remove], ['number', numbered], ['already', headings.already], ['absent', headings.absent]] as const) {
    const items = (group[key] ?? []).filter((item) => item.trim().length > 0);
    if (items.length === 0) continue;
    blocks.push([`**${heading}**`, ...items.map((item) => `- ${escapeMarkdownLabel(item)}`)].join('\n'));
  }
  return blocks.join('\n\n');
}

/** A version of the technology card with the exact number the link gets (`exact version 13.2.9`), when it gets one. */
export function technologyNumberCardText(language: AiWriteLanguage, version: string, installedVersion: string | null | undefined, ofAnother = false): string {
  if (!installedVersion) return version;
  return `${version}, ${{ en: 'exact version', fr: 'version exacte', de: 'genaue Version', es: 'versión exacta' }[language]} ${installedVersion}${ofAnother ? otherVersionNumberText(language) : ''}`;
}

/** Beside an exact number that reads as one of another version. */
export function otherVersionNumberText(language: AiWriteLanguage): string {
  return {
    en: ' (does not look like one of this version)', fr: ' (ne semble pas être un numéro de cette version)',
    de: ' (scheint keine Nummer dieser Version zu sein)', es: ' (no parece ser un número de esta versión)',
  }[language];
}

/** The line of a server's card, for such a number of its operating system. */
export function exactVersionWarning(language: AiWriteLanguage, number: string, version: string): string {
  return {
    en: `${number} does not look like a number of version ${version}.`, fr: `${number} ne semble pas être un numéro de la version ${version}.`,
    de: `${number} scheint keine Nummer der Version ${version} zu sein.`, es: `${number} no parece ser un número de la versión ${version}.`,
  }[language];
}

/**
 * A version as the technology card names it: the technology and its label with the existing end of
 * support date, or "new version 16, no support date" when the write creates it. Null is the
 * version-unknown link.
 */
export function technologyVersionCardText(
  language: AiWriteLanguage,
  technologyName: string,
  version: { label: string; created?: boolean; standard_support_end?: string | null; extended_support_end?: string | null } | null,
): string {
  if (!version) return { en: 'version unknown', fr: 'version inconnue', de: 'Version unbekannt', es: 'versión desconocida' }[language];
  const label = `${technologyName} ${version.label}`.trim();
  const end = version.extended_support_end ?? version.standard_support_end ?? null;
  if (version.created) {
    return {
      en: `new version ${version.label}, no support date`,
      fr: `nouvelle version ${version.label}, sans date de support`,
      de: `neue Version ${version.label}, ohne Supportdatum`,
      es: `nueva versión ${version.label}, sin fecha de soporte`,
    }[language];
  }
  if (end) {
    return {
      en: `${label} (existing, end of support ${end})`,
      fr: `${label} (existante, fin de support ${end})`,
      de: `${label} (vorhanden, Supportende ${end})`,
      es: `${label} (existente, fin de soporte ${end})`,
    }[language];
  }
  return {
    en: `${label} (existing, no support date)`,
    fr: `${label} (existante, sans date de support)`,
    de: `${label} (vorhanden, ohne Supportdatum)`,
    es: `${label} (existente, sin fecha de soporte)`,
  }[language];
}

/**
 * The versions a technology link write created on the way: an undo removes the links, never the
 * version. The card says so, in the person's language.
 */
export function technologyKeptVersionCardText(language: AiWriteLanguage, labels: string[]): string | null {
  if (labels.length === 0) return null;
  const heading = { en: 'Kept', fr: 'Conservées', de: 'Beibehalten', es: 'Conservadas' }[language];
  const note = {
    en: 'the undo removes the links, not the version',
    fr: "l'annulation retire les liens, pas la version",
    de: 'das Rückgängigmachen entfernt die Verknüpfungen, nicht die Version',
    es: 'la anulación quita los vínculos, no la versión',
  }[language];
  return [`**${heading}**`, ...labels.map((label) => `- ${technologyVersionCardText(language, '', { label, created: true })} (${note})`)].join('\n');
}

/** The four groups of a person or a web-link card: what the approval adds, removes and leaves as it is. */
export type TechnologyPersonCardGroup = {
  add: string[];
  remove: string[];
  already: string[];
  absent: string[];
};

const OWNER_TYPE_WORDS = {
  it: { en: 'IT owner', fr: 'responsable IT', de: 'IT-Verantwortlicher', es: 'responsable de TI' },
  business: { en: 'business owner', fr: 'responsable métier', de: 'Fachverantwortlicher', es: 'responsable de negocio' },
} as const;

/** `Paul Martin (IT owner)`: the name only, never an email (the interface shows names). */
export function technologyOwnerLine(language: AiWriteLanguage, name: string, ownerType: 'it' | 'business'): string {
  return `${escapeMarkdownLabel(name)} (${OWNER_TYPE_WORDS[ownerType][language]})`;
}

export function technologyOwnerCardText(language: AiWriteLanguage, group: TechnologyPersonCardGroup): string | null {
  const headings = {
    add: { en: 'Added', fr: 'Ajoutés', de: 'Hinzugefügt', es: 'Añadidos' }[language],
    remove: { en: 'Removed', fr: 'Retirés', de: 'Entfernt', es: 'Retirados' }[language],
    already: { en: 'Already owners', fr: 'Déjà responsables', de: 'Bereits verantwortlich', es: 'Ya responsables' }[language],
    absent: { en: 'Not owners', fr: 'Non responsables', de: 'Nicht verantwortlich', es: 'No responsables' }[language],
  };
  return personCard(group, headings);
}

/** `Oracle Support (role: Support)`: the contact's name and its role on the technology. */
export function technologyContactLine(language: AiWriteLanguage, name: string, role: string | null): string {
  const text = escapeMarkdownLabel(name);
  if (!role) return text;
  const label = { en: 'role', fr: 'rôle', de: 'Rolle', es: 'rol' }[language];
  const separator = language === 'fr' ? ' : ' : ': ';
  return `${text} (${label}${separator}${escapeMarkdownLabel(role)})`;
}

export function technologyContactCardText(language: AiWriteLanguage, group: TechnologyPersonCardGroup): string | null {
  const headings = {
    add: { en: 'Added', fr: 'Ajoutés', de: 'Hinzugefügt', es: 'Añadidos' }[language],
    remove: { en: 'Removed', fr: 'Retirés', de: 'Entfernt', es: 'Retirados' }[language],
    already: { en: 'Already listed', fr: 'Déjà listés', de: 'Bereits gelistet', es: 'Ya listados' }[language],
    absent: { en: 'Not listed', fr: 'Non listés', de: 'Nicht gelistet', es: 'No listados' }[language],
  };
  return personCard(group, headings);
}

function personCard(group: TechnologyPersonCardGroup, headings: Record<'add' | 'remove' | 'already' | 'absent', string>): string | null {
  const blocks: string[] = [];
  for (const key of ['add', 'remove', 'already', 'absent'] as const) {
    const items = group[key].filter((item) => item.trim().length > 0);
    if (items.length === 0) continue;
    blocks.push([`**${headings[key]}**`, ...items.map((item) => `- ${item}`)].join('\n'));
  }
  return blocks.length ? blocks.join('\n\n') : null;
}

/** The undo card of a people write: the owners and contacts it puts back, in their previous order. */
export function technologyPeopleRestoreCardText(
  language: AiWriteLanguage,
  owners: string[],
  contacts: string[],
): { owners: string | null; contacts: string | null } {
  const ownerHeading = { en: 'Owners restored', fr: 'Responsables restaurés', de: 'Verantwortliche wiederhergestellt', es: 'Responsables restaurados' }[language];
  const contactHeading = { en: 'Support contacts restored', fr: 'Contacts de support restaurés', de: 'Supportkontakte wiederhergestellt', es: 'Contactos de soporte restaurados' }[language];
  return {
    owners: owners.length ? [`**${ownerHeading}**`, ...owners.map((line) => `- ${line}`)].join('\n') : null,
    contacts: contacts.length ? [`**${contactHeading}**`, ...contacts.map((line) => `- ${line}`)].join('\n') : null,
  };
}

/** The four groups of a web-link card, with the updated links already worded line by line. */
export type TechnologyWebLinkCardGroup = {
  add: string[];
  update: string[];
  remove: string[];
  already: string[];
  absent: string[];
};

/** `https://example.com (Runbook)`: a link with its description, when it has one. */
export function technologyWebLinkAddText(url: string, description: string | null): string {
  return description ? `${url} (${description})` : url;
}

/** `https://old → https://new (description: Runbook)` or `url (description cleared)`. */
export function technologyWebLinkUpdateText(
  language: AiWriteLanguage,
  before: { url: string; description: string | null },
  after: { url: string; description: string | null },
  descriptionGiven: boolean,
): string {
  const moved = before.url !== after.url ? `${before.url} → ${after.url}` : before.url;
  if (!descriptionGiven) return moved;
  const label = { en: 'description', fr: 'description', de: 'Beschreibung', es: 'descripción' }[language];
  const cleared = { en: 'cleared', fr: 'effacée', de: 'gelöscht', es: 'eliminada' }[language];
  const separator = language === 'fr' ? ' : ' : ': ';
  return after.description
    ? `${moved} (${label}${separator}${after.description})`
    : `${moved} (${label} ${cleared})`;
}

export function technologyWebLinkCardText(language: AiWriteLanguage, group: TechnologyWebLinkCardGroup): string | null {
  const headings = {
    add: { en: 'Added', fr: 'Ajoutés', de: 'Hinzugefügt', es: 'Añadidos' }[language],
    update: { en: 'Updated', fr: 'Modifiés', de: 'Geändert', es: 'Modificados' }[language],
    remove: { en: 'Removed', fr: 'Retirés', de: 'Entfernt', es: 'Retirados' }[language],
    already: { en: 'Already present', fr: 'Déjà présents', de: 'Bereits vorhanden', es: 'Ya presentes' }[language],
    absent: { en: 'Not present', fr: 'Non présents', de: 'Nicht vorhanden', es: 'No presentes' }[language],
  };
  const blocks: string[] = [];
  for (const key of ['add', 'update', 'remove', 'already', 'absent'] as const) {
    const items = group[key].filter((item) => item.trim().length > 0);
    if (items.length === 0) continue;
    blocks.push([`**${headings[key]}**`, ...items.map((item) => `- ${escapeMarkdownLabel(item)}`)].join('\n'));
  }
  return blocks.length ? blocks.join('\n\n') : null;
}

/** The words of an action of an end of support deadline: attached, detached, its date, and its link with the record. */
const DEADLINE_ACTION_WORDS: Record<AiWriteLanguage, Record<ActionType, { attached: string; detached: string; end: string; linked: string; kept: string }>> = {
  en: {
    project: { attached: 'Project attached', detached: 'Project detached', end: 'planned end', linked: 'The project is also linked to the record in its relations, if it is not yet.', kept: 'The link between the project and the record stays in its relations.' },
    request: { attached: 'Request attached', detached: 'Request detached', end: 'target delivery date', linked: 'The request is also linked to the record in its relations, if it is not yet.', kept: 'The link between the request and the record stays in its relations.' },
    task: { attached: 'Task attached', detached: 'Task detached', end: 'due date', linked: 'The task is also linked to the record in its relations, if it is not yet.', kept: 'The link between the task and the record stays in its relations.' },
  },
  fr: {
    project: { attached: 'Projet rattaché', detached: 'Projet détaché', end: 'fin prévue', linked: "Le projet est aussi lié à la fiche dans ses relations, s'il ne l'est pas déjà.", kept: 'Le lien entre le projet et la fiche reste dans ses relations.' },
    request: { attached: 'Demande rattachée', detached: 'Demande détachée', end: 'date de livraison cible', linked: "La demande est aussi liée à la fiche dans ses relations, si elle ne l'est pas déjà.", kept: 'Le lien entre la demande et la fiche reste dans ses relations.' },
    task: { attached: 'Tâche rattachée', detached: 'Tâche détachée', end: 'échéance', linked: "La tâche est aussi liée à la fiche dans ses relations, si elle ne l'est pas déjà.", kept: 'Le lien entre la tâche et la fiche reste dans ses relations.' },
  },
  de: {
    project: { attached: 'Zugeordnetes Projekt', detached: 'Nicht mehr zugeordnetes Projekt', end: 'geplantes Ende', linked: 'Das Projekt wird auch in den Beziehungen des Datensatzes verknüpft, falls noch nicht geschehen.', kept: 'Die Verknüpfung zwischen Projekt und Datensatz bleibt in den Beziehungen bestehen.' },
    request: { attached: 'Zugeordnete Anfrage', detached: 'Nicht mehr zugeordnete Anfrage', end: 'Ziellieferdatum', linked: 'Die Anfrage wird auch in den Beziehungen des Datensatzes verknüpft, falls noch nicht geschehen.', kept: 'Die Verknüpfung zwischen Anfrage und Datensatz bleibt in den Beziehungen bestehen.' },
    task: { attached: 'Zugeordnete Aufgabe', detached: 'Nicht mehr zugeordnete Aufgabe', end: 'Fälligkeitsdatum', linked: 'Die Aufgabe wird auch in den Beziehungen des Datensatzes verknüpft, falls noch nicht geschehen.', kept: 'Die Verknüpfung zwischen Aufgabe und Datensatz bleibt in den Beziehungen bestehen.' },
  },
  es: {
    project: { attached: 'Proyecto asignado', detached: 'Proyecto retirado', end: 'fin planificado', linked: 'El proyecto también se vincula a la ficha en sus relaciones, si aún no lo está.', kept: 'El vínculo entre el proyecto y la ficha se mantiene en sus relaciones.' },
    request: { attached: 'Solicitud asignada', detached: 'Solicitud retirada', end: 'fecha de entrega objetivo', linked: 'La solicitud también se vincula a la ficha en sus relaciones, si aún no lo está.', kept: 'El vínculo entre la solicitud y la ficha se mantiene en sus relaciones.' },
    task: { attached: 'Tarea asignada', detached: 'Tarea retirada', end: 'fecha de vencimiento', linked: 'La tarea también se vincula a la ficha en sus relaciones, si aún no lo está.', kept: 'El vínculo entre la tarea y la ficha se mantiene en sus relaciones.' },
  },
};

/**
 * The card of a project, a request or a task attached to an end of support deadline, or detached from
 * it: the deadline with its date, the item with its end (and whether it is too late), and what becomes
 * of its link with the record (`linked`: a request and a task have none with a technology).
 */
export function endOfSupportActionCardText(
  language: AiWriteLanguage,
  card: { attach: boolean; type: ActionType; item: string; end: string | null; late: boolean; linked: boolean; date: string | null; milestone: string | null },
): string {
  const words = {
    en: { deadline: 'Deadline', end_of_life: 'End of life', support_contract: 'Support contract', late: 'ends too late' },
    fr: { deadline: 'Échéance', end_of_life: 'Fin de vie', support_contract: 'Contrat de support', late: 'finit trop tard' },
    de: { deadline: 'Frist', end_of_life: 'Lebensende', support_contract: 'Supportvertrag', late: 'endet zu spät' },
    es: { deadline: 'Vencimiento', end_of_life: 'Fin de vida', support_contract: 'Contrato de soporte', late: 'termina demasiado tarde' },
  }[language];
  const own = DEADLINE_ACTION_WORDS[language][card.type];
  const colon = language === 'fr' ? ' : ' : ': ';
  const milestone = card.milestone === 'end_of_life' || card.milestone === 'support_contract' ? words[card.milestone] : null;
  const end = card.end ? ` (${own.end} ${card.end}${card.attach && card.late ? `, ${words.late}` : ''})` : '';
  return [
    `- ${words.deadline}${colon}${[milestone, card.date].filter(Boolean).join(', ')}`,
    `- ${card.attach ? own.attached : own.detached}${colon}${escapeMarkdownLabel(card.item)}${end}`,
    ...(card.linked ? ['', card.attach ? own.linked : own.kept] : []),
  ].join('\n');
}

/** The alert state of a version: `true` and `false` are its own setting, `null` follows the technology or the utility. */
export function technologyAlertStateText(language: AiWriteLanguage, value: boolean | null, utility = false): string {
  if (value === true) return { en: 'alerts on', fr: 'alertes activées', de: 'Warnungen aktiv', es: 'alertas activadas' }[language];
  if (value === false) return { en: 'alerts off', fr: 'alertes désactivées', de: 'Warnungen inaktiv', es: 'alertas desactivadas' }[language];
  if (utility) return { en: 'follows the utility', fr: "suit l'utilitaire", de: 'folgt dem Dienstprogramm', es: 'sigue la utilidad' }[language];
  return { en: 'follows the technology', fr: 'suit la technologie', de: 'folgt der Technologie', es: 'sigue la tecnología' }[language];
}

export type TechnologyAlertsCard = {
  utility?: boolean;
  /** The technology's setting before and after, when the request names it; null, an operating system's default. */
  enabled: { from: boolean | null; to: boolean | null } | null;
  /** The version labels whose exceptions the setting clears. */
  cleared: string[];
  /** The exceptions the request sets, with the service packs each base release carries. */
  versions: Array<{ label: string; from: boolean | null; to: boolean | null; propagated: string[] }>;
};

/**
 * The vulnerability-alert block of a technology: the setting first (which clears the version
 * exceptions), then the version exceptions the request sets, with the service packs that follow a
 * base release. `pending` says "will be cleared"; an executed card says "cleared".
 */
export function technologyAlertsCardText(language: AiWriteLanguage, card: TechnologyAlertsCard, pending = true): string {
  const blocks: string[] = [];
  // The setting and what it clears are one list: the card's field label already names the setting.
  const state: string[] = [];
  if (card.enabled) {
    const on = { en: 'on', fr: 'activées', de: 'aktiv', es: 'activadas' }[language];
    const off = { en: 'off', fr: 'désactivées', de: 'inaktiv', es: 'desactivadas' }[language];
    const system = {
      en: 'the default for operating systems', fr: 'valeur par défaut des systèmes d\'exploitation', de: 'Standard für Betriebssysteme', es: 'valor predeterminado de los sistemas operativos',
    }[language];
    state.push(`- ${card.enabled.to === null ? system : card.enabled.to ? on : off}`);
  }
  if (card.cleared.length) {
    const count = card.cleared.length;
    const one = count === 1;
    const text = pending
      ? {
        en: `${count} version exception${one ? '' : 's'} will be cleared: ${card.cleared.join(', ')}`,
        fr: one
          ? `1 exception de version sera effacée : ${card.cleared.join(', ')}`
          : `${count} exceptions de version seront effacées : ${card.cleared.join(', ')}`,
        de: one
          ? `1 Versionsausnahme wird gelöscht: ${card.cleared.join(', ')}`
          : `${count} Versionsausnahmen werden gelöscht: ${card.cleared.join(', ')}`,
        es: one
          ? `1 excepción de versión se eliminará: ${card.cleared.join(', ')}`
          : `${count} excepciones de versión se eliminarán: ${card.cleared.join(', ')}`,
      }[language]
      : {
        en: `${count} version exception${one ? '' : 's'} cleared: ${card.cleared.join(', ')}`,
        fr: one
          ? `1 exception de version effacée : ${card.cleared.join(', ')}`
          : `${count} exceptions de version effacées : ${card.cleared.join(', ')}`,
        de: one
          ? `1 Versionsausnahme gelöscht: ${card.cleared.join(', ')}`
          : `${count} Versionsausnahmen gelöscht: ${card.cleared.join(', ')}`,
        es: one
          ? `1 excepción de versión eliminada: ${card.cleared.join(', ')}`
          : `${count} excepciones de versión eliminadas: ${card.cleared.join(', ')}`,
      }[language];
    state.push(`- ${text}`);
  }
  if (state.length) blocks.push(state.join('\n'));
  if (card.versions.length) {
    const label = { en: 'Versions', fr: 'Versions', de: 'Versionen', es: 'Versiones' }[language];
    const follow = {
      en: (base: string, packs: string[]) => `the service packs ${packs.join(', ')} follow base version ${base}`,
      fr: (base: string, packs: string[]) => `les service packs ${packs.join(', ')} suivent la version de base ${base}`,
      de: (base: string, packs: string[]) => `die Service Packs ${packs.join(', ')} folgen der Basisversion ${base}`,
      es: (base: string, packs: string[]) => `los service packs ${packs.join(', ')} siguen la versión base ${base}`,
    }[language];
    const colon = language === 'fr' ? ' : ' : ': ';
    const lines = card.versions.flatMap((version) => {
      const state = `${technologyAlertStateText(language, version.from, card.utility)} → ${technologyAlertStateText(language, version.to, card.utility)}`;
      const items = [`- ${version.label}${colon}${state}`];
      if (version.propagated.length) items.push(`  - ${follow(version.label, version.propagated)}`);
      return items;
    });
    blocks.push([`**${label}**`, ...lines].join('\n'));
  }
  return blocks.join('\n\n');
}

/**
 * The states of a vulnerability row, as the vulnerabilities page names them
 * (`pages.vulnerabilities.states`), in each language of the page.
 */
export const VULNERABILITY_STATE_LABELS: Readonly<Record<AiWriteLanguage, Readonly<Record<string, string>>>> = {
  en: { to_review: 'To review', handled: 'Handled', not_affected: 'Not affected' },
  fr: { to_review: 'À traiter', handled: 'Traitée', not_affected: 'Non concernée' },
  de: { to_review: 'Zu prüfen', handled: 'Behandelt', not_affected: 'Nicht betroffen' },
  es: { to_review: 'Por revisar', handled: 'Tratada', not_affected: 'No afectada' },
};

export function vulnerabilityStateLabel(state: string, language: AiWriteLanguage = 'en'): string {
  return VULNERABILITY_STATE_LABELS[language][state] ?? state;
}

/** `3 rows`, `1 ligne`, `2 Zeilen`, `1 fila`: the page's word for a vulnerability row. */
function vulnerabilityRowsText(language: AiWriteLanguage, count: number): string {
  const one = count === 1;
  const word = {
    en: one ? 'row' : 'rows',
    fr: one ? 'ligne' : 'lignes',
    de: one ? 'Zeile' : 'Zeilen',
    es: one ? 'fila' : 'filas',
  }[language];
  return `${count} ${word}`;
}

/** `2 CVEs` in English; the other languages write CVE as the page does, without a plural. */
function vulnerabilityCvesText(language: AiWriteLanguage, count: number): string {
  return language === 'en' ? `${count} CVE${count === 1 ? '' : 's'}` : `${count} CVE`;
}

/** The title of the card's target: the CVE count. */
export function vulnerabilityCveCountText(language: AiWriteLanguage, count: number): string {
  return vulnerabilityCvesText(language, count);
}

/** The action phrase of a change of vulnerability state, for the summaries in fr, de and es. */
export const vulnerabilityStateActionText = {
  change(language: AiTranslatedWriteLanguage, rows: number, state: string): string {
    const label = quoted(language, vulnerabilityStateLabel(state, language));
    switch (language) {
      case 'fr': return `passage de ${vulnerabilityRowsText(language, rows)} de vulnérabilités à l'état ${label}`;
      case 'de': return `${vulnerabilityRowsText(language, rows)} der Schwachstellen auf ${label} setzen`;
      case 'es': return `paso de ${vulnerabilityRowsText(language, rows)} de vulnerabilidades al estado ${label}`;
    }
  },
  undo(language: AiTranslatedWriteLanguage, rows: number): string {
    switch (language) {
      case 'fr': return `retour de ${vulnerabilityRowsText(language, rows)} de vulnérabilités à ${rows === 1 ? 'son' : 'leur'} état précédent`;
      case 'de': return `${vulnerabilityRowsText(language, rows)} der Schwachstellen auf den vorherigen Status zurücksetzen`;
      case 'es': return `retorno de ${vulnerabilityRowsText(language, rows)} de vulnerabilidades a su estado anterior`;
    }
  },
};

/** A row of the card: CVE, technology reference and name, version (null: not recorded). */
export type VulnerabilityStateCardRow = { cve_id: string; technology: string; technology_name: string; version: string | null };

export type VulnerabilityStateCard = {
  /** The rows named, the distinct CVE among them, and the rows the change writes. */
  rows: number;
  cves: number;
  changes: number;
  /** The states the written rows leave, in the page's order, and the state they take. */
  from: string[];
  to: string;
  /** The common note: text, null to clear every note, undefined when each row keeps its own. */
  note?: string | null;
  /** Up to five written rows; the card says how many more. */
  examples: VulnerabilityStateCardRow[];
  /** Written rows outside the vulnerability alerts, and rows that no longer match (back to review). */
  outsideAlerts: number;
  noLongerMatching: number;
};

/** `CVE-2024-1234 on TEC-3 PostgreSQL 14`, or `(version not recorded)`. */
export function vulnerabilityStateRowText(row: VulnerabilityStateCardRow, language: AiWriteLanguage = 'en'): string {
  const on = { en: 'on', fr: 'sur', de: 'auf', es: 'en' }[language];
  const missing = { en: 'version not recorded', fr: 'version non renseignée', de: 'Version nicht erfasst', es: 'versión no registrada' }[language];
  const version = row.version ? ` ${row.version}` : ` (${missing})`;
  return `${row.cve_id} ${on} ${row.technology ? `${row.technology} ` : ''}${row.technology_name}${version}`;
}

/** Rows back to review that no longer match: the lists and the counts leave them out. */
function vulnerabilityNoLongerMatchingText(language: AiWriteLanguage, n: number): string {
  const one = n === 1;
  return {
    en: one
      ? '1 no longer matches and will not come back to the list'
      : `${n} no longer match and will not come back to the list`,
    fr: one
      ? '1 ne correspond plus et ne reviendra pas dans la liste'
      : `${n} ne correspondent plus et ne reviendront pas dans la liste`,
    de: one
      ? '1 trifft nicht mehr zu und kehrt nicht in die Liste zurück'
      : `${n} treffen nicht mehr zu und kehren nicht in die Liste zurück`,
    es: one
      ? '1 ya no coincide y no volverá a la lista'
      : `${n} ya no coinciden y no volverán a la lista`,
  }[language];
}

/**
 * The card of a change of vulnerability state, as sober as the page's bulk dialog: the rows and
 * CVE, the states before and after, the note when one is given, up to five rows, and a line only
 * for what changes the decision (rows outside the alerts, rows that no longer match and stay out of
 * the list).
 */
export function vulnerabilityStateCardText(card: VulnerabilityStateCard, language: AiWriteLanguage = 'en'): string {
  const colon = language === 'fr' ? ' : ' : ': ';
  const rows = card.changes === card.rows
    ? vulnerabilityRowsText(language, card.rows)
    : {
      en: `${card.changes} of ${card.rows} rows`,
      fr: `${vulnerabilityRowsText(language, card.changes)} sur ${card.rows}`,
      de: `${card.changes} von ${card.rows} Zeilen`,
      es: `${vulnerabilityRowsText(language, card.changes)} de ${card.rows}`,
    }[language];
  const from = card.from.length
    ? card.from.map((state) => vulnerabilityStateLabel(state, language)).join(', ')
    : vulnerabilityStateLabel(card.to, language);
  const to = vulnerabilityStateLabel(card.to, language);
  const head = `${rows} (${vulnerabilityCvesText(language, card.cves)})${colon}`;
  const noteWord = { en: 'Note', fr: 'Note', de: 'Notiz', es: 'Nota' }[language];
  const noteText = card.note ? `${noteWord}${colon}${escapeMarkdownLabel(quoted(language, card.note))}` : null;
  // One block per line of meaning: a line right after a list item would join the item.
  const blocks: string[] = [];
  if (card.note !== undefined && card.from.every((state) => state === card.to)) {
    // The note alone changes: the state once, then the note ("Handled, note changed").
    const what = card.note
      ? { en: 'note changed', fr: 'note modifiée', de: 'Notiz geändert', es: 'nota modificada' }[language]
      : { en: 'note cleared', fr: 'note effacée', de: 'Notiz gelöscht', es: 'nota borrada' }[language];
    blocks.push(`${head}${to}, ${what}`);
    if (noteText) blocks.push(noteText);
  } else {
    blocks.push(`${head}${from} → ${to}`);
    if (card.note !== undefined) {
      blocks.push(noteText ?? { en: 'Note cleared', fr: 'Note effacée', de: 'Notiz gelöscht', es: 'Nota borrada' }[language]);
    }
  }
  const examples = card.examples.slice(0, 5);
  const more = card.changes - examples.length;
  if (examples.length > 0) {
    const andMore = {
      en: `and ${more} more`,
      fr: more === 1 ? 'et 1 autre' : `et ${more} autres`,
      de: `und ${more} weitere`,
      es: `y ${more} más`,
    }[language];
    blocks.push([
      ...examples.map((row) => `- ${escapeMarkdownLabel(vulnerabilityStateRowText(row, language))}`),
      ...(more > 0 ? [`- ${andMore}`] : []),
    ].join('\n'));
  }
  if (card.outsideAlerts > 0) {
    const one = card.outsideAlerts === 1;
    const n = card.outsideAlerts;
    blocks.push({
      en: one ? '1 is outside the vulnerability alerts' : `${n} are outside the vulnerability alerts`,
      fr: one ? "1 est hors des alertes de vulnérabilité" : `${n} sont hors des alertes de vulnérabilité`,
      de: one ? '1 ist nicht in den Schwachstellenwarnungen' : `${n} sind nicht in den Schwachstellenwarnungen`,
      es: one ? '1 está fuera de las alertas de vulnerabilidad' : `${n} están fuera de las alertas de vulnerabilidad`,
    }[language]);
  }
  if (card.noLongerMatching > 0) blocks.push(vulnerabilityNoLongerMatchingText(language, card.noLongerMatching));
  return blocks.join('\n\n');
}

export type VulnerabilityStateUndoCard = {
  /** The rows the change wrote, the distinct CVE among them, and the state they took. */
  rows: number;
  cves: number;
  from: string;
  /** Whether the change set a note: each group then names the note it gets back. */
  notes: boolean;
  /** The rows by the state and note they go back to. */
  groups: Array<{ state: string; note: string | null; rows: number }>;
  /** Rows going back to review that no longer match (left out of the lists). */
  noLongerMatching?: number;
};

/**
 * The card of the undo of a vulnerability state change: the rows and CVE, then each group with the
 * state (and the note, when the change set one) it goes back to. `pending` speaks in the future.
 */
export function vulnerabilityStateUndoCardText(card: VulnerabilityStateUndoCard, pending = true, language: AiWriteLanguage = 'en'): string {
  const one = card.rows === 1;
  const colon = language === 'fr' ? ' : ' : ': ';
  const back = {
    en: `back to ${one ? 'its' : 'their'} previous state`,
    fr: `retour à ${one ? 'son' : 'leur'} état précédent`,
    de: 'zurück auf den vorherigen Status',
    es: 'vuelta a su estado anterior',
  }[language];
  const head = `${vulnerabilityRowsText(language, card.rows)} (${vulnerabilityCvesText(language, card.cves)})${colon}`
    + `${vulnerabilityStateLabel(card.from, language)} → ${back}`;
  const lines = card.groups.map((group) => {
    const n = group.rows;
    const rows = vulnerabilityRowsText(language, n);
    const state = vulnerabilityStateLabel(group.state, language);
    const goes = {
      en: `${n} ${pending ? 'will go back' : 'back'} to ${state}`,
      fr: pending
        ? `${rows} ${n === 1 ? 'reviendra' : 'reviendront'} à l'état ${state}`
        : `${rows} ${n === 1 ? 'revenue' : 'revenues'} à l'état ${state}`,
      de: pending
        ? `${rows} ${n === 1 ? 'wird' : 'werden'} auf ${state} zurückgesetzt`
        : `${rows} auf ${state} zurückgesetzt`,
      es: pending
        ? `${rows} ${n === 1 ? 'volverá' : 'volverán'} al estado ${state}`
        : `${rows} ${n === 1 ? 'vuelta' : 'vueltas'} al estado ${state}`,
    }[language];
    const note = !card.notes
      ? ''
      : group.note
        ? `, ${{ en: 'note', fr: 'note', de: 'Notiz', es: 'nota' }[language]} ${quoted(language, group.note)}`
        : `, ${{ en: 'note cleared', fr: 'note effacée', de: 'Notiz gelöscht', es: 'nota borrada' }[language]}`;
    return `- ${escapeMarkdownLabel(`${goes}${note}`)}`;
  });
  const blocks = lines.length ? [head, lines.join('\n')] : [head];
  if (card.noLongerMatching) blocks.push(vulnerabilityNoLongerMatchingText(language, card.noLongerMatching));
  return blocks.join('\n\n');
}

/** The detail lines of a task preview: its assignee and its priority. */
export const taskDetailText = {
  assignee(language: AiTranslatedWriteLanguage, name: string): string {
    return labelled(language, { fr: 'Responsable', de: 'Zugewiesen an', es: 'Asignado a' }[language], name);
  },
  priority(language: AiTranslatedWriteLanguage, label: string): string {
    return labelled(language, { fr: 'Priorité', de: 'Priorität', es: 'Prioridad' }[language], label);
  },
};

/**
 * What a delete takes with the record, counted at the preview: the rows of the card's markdown
 * block, in the person's language, with the words of the record's screen. A family with no count
 * is left out; a contact's links stay anonymous when the person cannot read that family
 * (`readContactUsages` leaves the group out), and the linked records stay in every case.
 */
export type AiDeleteImpact = {
  counts: Record<string, number>;
  /** Links in families the person does not read (a contact's, a location's assets and documents), counted without naming them. */
  hidden?: number;
  /** Lines the card adds after the counts (a document's review or edit lock), already worded in the person's language. */
  notices?: string[];
  /** A document in review still deletes: the preview says so, as the Knowledge screen allows it. */
  inReview?: boolean;
  /** The person holding the document's edit lock, when it is not the deleter. */
  lockHolder?: string | null;
  /** An interface's instances: a named line after the counts (the key stored cards carry). */
  sharing?: AiInterfaceDeleteInstances;
};

/**
 * The instances an interface's delete takes with it, by name.
 * `environment`: a code where it is stored, the language's name where it is presented.
 */
export type AiInterfaceDeleteInstances = {
  /** `unnamed`: 0 for the only instance without a name among several of its environment, n for the n-th of several. */
  instances: Array<{ environment: string; name: string | null; unnamed?: number }>;
};

type DeleteImpactRow = {
  key: string;
  labels: Texts;
  /** The row counts links: the records stay, only their link to the deleted record goes. */
  link?: boolean;
};

const DELETE_IMPACT_ROWS: Record<string, ReadonlyArray<DeleteImpactRow>> = {
  utilities: [
    { key: 'assets', link: true, labels: { en: 'Servers it is on', fr: 'Serveurs où il est installé', de: 'Server, auf denen es installiert ist', es: 'Servidores donde está instalada' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
    { key: 'contracts', link: true, labels: { en: 'Links to contracts', fr: 'Liens aux contrats', de: 'Verknüpfungen mit Verträgen', es: 'Vínculos con contratos' } },
    { key: 'budget_lines', link: true, labels: { en: 'Links to budget lines', fr: 'Liens aux lignes budgétaires', de: 'Verknüpfungen mit Budgetzeilen', es: 'Vínculos con líneas presupuestarias' } },
    { key: 'projects', link: true, labels: { en: 'Links to projects', fr: 'Liens aux projets', de: 'Verknüpfungen mit Projekten', es: 'Vínculos con proyectos' } },
    { key: 'incidents', link: true, labels: { en: 'Links to incidents', fr: 'Liens aux incidents', de: 'Verknüpfungen mit Vorfällen', es: 'Vínculos con incidentes' } },
    { key: 'attachments', labels: { en: 'Attachments', fr: 'Pièces jointes', de: 'Anhänge', es: 'Archivos adjuntos' } },
  ],
  tasks: [
    { key: 'activities', labels: { en: 'Comments and changes', fr: 'Commentaires et changements', de: 'Kommentare und Änderungen', es: 'Comentarios y cambios' } },
    { key: 'time_entries', labels: { en: 'Time entries', fr: 'Temps saisis', de: 'Erfasste Zeiten', es: 'Tiempos registrados' } },
    { key: 'attachments', labels: { en: 'Attachments', fr: 'Pièces jointes', de: 'Anhänge', es: 'Archivos adjuntos' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
    { key: 'assets', link: true, labels: { en: 'Links to assets', fr: 'Liens aux actifs', de: 'Verknüpfungen mit Assets', es: 'Vínculos con activos' } },
    { key: 'documents', link: true, labels: { en: 'Links to documents', fr: 'Liens aux documents', de: 'Verknüpfungen mit Dokumenten', es: 'Vínculos con documentos' } },
  ],
  contacts: [
    { key: 'suppliers', link: true, labels: { en: 'Links to suppliers', fr: 'Liens aux fournisseurs', de: 'Verknüpfungen mit Lieferanten', es: 'Vínculos con proveedores' } },
    { key: 'budget_lines', link: true, labels: { en: 'Links to budget lines', fr: 'Liens aux lignes budgétaires', de: 'Verknüpfungen mit Budgetzeilen', es: 'Vínculos con líneas presupuestarias' } },
    { key: 'contracts', link: true, labels: { en: 'Links to contracts', fr: 'Liens aux contrats', de: 'Verknüpfungen mit Verträgen', es: 'Vínculos con contratos' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
    { key: 'assets', link: true, labels: { en: 'Links to assets', fr: 'Liens aux actifs', de: 'Verknüpfungen mit Assets', es: 'Vínculos con activos' } },
    { key: 'technologies', link: true, labels: { en: 'Links to technologies', fr: 'Liens aux technologies', de: 'Verknüpfungen mit Technologien', es: 'Vínculos con tecnologías' } },
    { key: 'locations', link: true, labels: { en: 'Links to locations', fr: 'Liens aux sites', de: 'Verknüpfungen mit Standorten', es: 'Vínculos con ubicaciones' } },
    { key: 'projects', link: true, labels: { en: 'Links to projects', fr: 'Liens aux projets', de: 'Verknüpfungen mit Projekten', es: 'Vínculos con proyectos' } },
    { key: 'requests', link: true, labels: { en: 'Links to requests', fr: 'Liens aux demandes', de: 'Verknüpfungen mit Anfragen', es: 'Vínculos con solicitudes' } },
  ],
  locations: [
    { key: 'contacts', link: true, labels: { en: 'Links to contacts', fr: 'Liens aux contacts', de: 'Verknüpfungen mit Kontakten', es: 'Vínculos con contactos' } },
    { key: 'links', labels: { en: 'Links', fr: 'Liens', de: 'Verknüpfungen', es: 'Vínculos' } },
    { key: 'sub_items', labels: { en: 'Sub-items', fr: 'Sous-éléments', de: 'Unterelemente', es: 'Subelementos' } },
    { key: 'documents', link: true, labels: { en: 'Links to documents', fr: 'Liens aux documents', de: 'Verknüpfungen mit Dokumenten', es: 'Vínculos con documentos' } },
  ],
  budget_lines: spendDeleteRows(),
  connections: [
    { key: 'hops', labels: { en: 'Hops', fr: 'Sauts', de: 'Hops', es: 'Saltos' } },
    { key: 'servers', link: true, labels: { en: 'Links to servers', fr: 'Liens aux serveurs', de: 'Verknüpfungen mit Servern', es: 'Vínculos con servidores' } },
    { key: 'protocols', labels: { en: 'Protocols', fr: 'Protocoles', de: 'Protokolle', es: 'Protocolos' } },
    { key: 'interfaces', link: true, labels: { en: 'Interfaces that will lose this connection', fr: 'Interfaces qui perdront cette connexion', de: 'Schnittstellen, die diese Verbindung verlieren', es: 'Interfaces que perderán esta conexión' } },
    { key: 'documents', link: true, labels: { en: 'Links to documents', fr: 'Liens aux documents', de: 'Verknüpfungen mit Dokumenten', es: 'Vínculos con documentos' } },
  ],
  documents: [
    { key: 'draft', labels: { en: 'Unpublished draft', fr: 'Brouillon non publié', de: 'Nicht veröffentlichter Entwurf', es: 'Borrador no publicado' } },
    { key: 'versions', labels: { en: 'Versions', fr: 'Versions', de: 'Versionen', es: 'Versiones' } },
    { key: 'attachments', labels: { en: 'Attachments', fr: 'Pièces jointes', de: 'Anhänge', es: 'Archivos adjuntos' } },
    { key: 'citing_documents', link: true, labels: { en: 'Documents that cite it', fr: 'Documents qui le citent', de: 'Dokumente, die es zitieren', es: 'Documentos que lo citan' } },
    { key: 'cited_documents', link: true, labels: { en: 'Documents it cites', fr: "Documents qu'il cite", de: 'Dokumente, die es zitiert', es: 'Documentos que cita' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
    { key: 'assets', link: true, labels: { en: 'Links to assets', fr: 'Liens aux actifs', de: 'Verknüpfungen mit Assets', es: 'Vínculos con activos' } },
    { key: 'projects', link: true, labels: { en: 'Links to projects', fr: 'Liens aux projets', de: 'Verknüpfungen mit Projekten', es: 'Vínculos con proyectos' } },
    { key: 'requests', link: true, labels: { en: 'Links to requests', fr: 'Liens aux demandes', de: 'Verknüpfungen mit Anfragen', es: 'Vínculos con solicitudes' } },
    { key: 'tasks', link: true, labels: { en: 'Links to tasks', fr: 'Liens aux tâches', de: 'Verknüpfungen mit Aufgaben', es: 'Vínculos con tareas' } },
    { key: 'locations', link: true, labels: { en: 'Links to locations', fr: 'Liens aux sites', de: 'Verknüpfungen mit Standorten', es: 'Vínculos con ubicaciones' } },
    { key: 'connections', link: true, labels: { en: 'Links to connections', fr: 'Liens aux connexions', de: 'Verknüpfungen mit Verbindungen', es: 'Vínculos con conexiones' } },
    { key: 'interfaces', link: true, labels: { en: 'Links to interfaces', fr: 'Liens aux interfaces', de: 'Verknüpfungen mit Schnittstellen', es: 'Vínculos con interfaces' } },
    { key: 'incidents', link: true, labels: { en: 'Links to incidents', fr: 'Liens aux incidents', de: 'Verknüpfungen mit Vorfällen', es: 'Vínculos con incidentes' } },
    { key: 'derived_documents', link: true, labels: { en: 'Documents created from it', fr: 'Documents créés depuis ce modèle', de: 'Aus dieser Vorlage erstellte Dokumente', es: 'Documentos creados a partir de esta plantilla' } },
  ],
  interfaces: [
    { key: 'bindings', labels: { en: 'Flows of the instances', fr: 'Flux des instances', de: 'Flüsse der Instanzen', es: 'Flujos de las instancias' } },
    { key: 'connection_links', link: true, labels: { en: 'Links to connections', fr: 'Liens aux connexions', de: 'Verknüpfungen mit Verbindungen', es: 'Vínculos con conexiones' } },
    { key: 'integrated_documents', labels: { en: 'Integrated documents', fr: 'Documents intégrés', de: 'Integrierte Dokumente', es: 'Documentos integrados' } },
    { key: 'documents', link: true, labels: { en: 'Links to documents', fr: 'Liens aux documents', de: 'Verknüpfungen mit Dokumenten', es: 'Vínculos con documentos' } },
    { key: 'dependencies', link: true, labels: { en: 'Links to dependent interfaces', fr: 'Liens aux interfaces dépendantes', de: 'Verknüpfungen mit abhängigen Schnittstellen', es: 'Vínculos con interfaces dependientes' } },
    { key: 'attachments', labels: { en: 'Attachments', fr: 'Pièces jointes', de: 'Anhänge', es: 'Archivos adjuntos' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
  ],
};

/** The rows of a budget line's delete: one family, the same card for both natures. */
function spendDeleteRows(): ReadonlyArray<DeleteImpactRow> {
  return [
    { key: 'amount_versions', labels: { en: 'Versions with amounts', fr: 'Versions avec des montants', de: 'Versionen mit Beträgen', es: 'Versiones con importes' } },
    { key: 'amount_years', labels: { en: 'Years with amounts', fr: 'Années avec des montants', de: 'Jahre mit Beträgen', es: 'Años con importes' } },
    { key: 'tasks', labels: { en: 'Deleted tasks', fr: 'Tâches supprimées', de: 'Gelöschte Aufgaben', es: 'Tareas eliminadas' } },
    { key: 'request_origins', link: true, labels: { en: 'Requests that lose their origin task', fr: "Demandes qui perdent leur tâche d'origine", de: 'Anfragen, die ihre Ursprungsaufgabe verlieren', es: 'Solicitudes que pierden su tarea de origen' } },
    { key: 'attachments', labels: { en: 'Attachments', fr: 'Pièces jointes', de: 'Anhänge', es: 'Archivos adjuntos' } },
    { key: 'contracts', link: true, labels: { en: 'Links to contracts', fr: 'Liens aux contrats', de: 'Verknüpfungen mit Verträgen', es: 'Vínculos con contratos' } },
    { key: 'projects', link: true, labels: { en: 'Links to projects', fr: 'Liens aux projets', de: 'Verknüpfungen mit Projekten', es: 'Vínculos con proyectos' } },
    { key: 'requests', link: true, labels: { en: 'Links to requests', fr: 'Liens aux demandes', de: 'Verknüpfungen mit Anfragen', es: 'Vínculos con solicitudes' } },
    { key: 'applications', link: true, labels: { en: 'Links to applications', fr: 'Liens aux applications', de: 'Verknüpfungen mit Anwendungen', es: 'Vínculos con aplicaciones' } },
    { key: 'assets', link: true, labels: { en: 'Links to assets', fr: 'Liens aux actifs', de: 'Verknüpfungen mit Assets', es: 'Vínculos con activos' } },
    { key: 'technologies', link: true, labels: { en: 'Links to technologies', fr: 'Liens aux technologies', de: 'Verknüpfungen mit Technologien', es: 'Vínculos con tecnologías' } },
    { key: 'contacts', link: true, labels: { en: 'Links to contacts', fr: 'Liens aux contacts', de: 'Verknüpfungen mit Kontakten', es: 'Vínculos con contactos' } },
    { key: 'links', labels: { en: 'Links', fr: 'Liens', de: 'Verknüpfungen', es: 'Vínculos' } },
    { key: 'dimension_values', labels: { en: 'Dimension values', fr: 'Valeurs de dimensions', de: 'Dimensionswerte', es: 'Valores de dimensiones' } },
  ];
}

const INTERFACE_LINKS_UNAVAILABLE: Texts = {
  en: 'Linked interfaces are hidden. Deleting the connection removes any links to them.',
  fr: 'Les interfaces liées sont masquées. La suppression de la connexion retire aussi ses éventuels liens avec elles.',
  de: 'Verknüpfte Schnittstellen sind ausgeblendet. Beim Löschen der Verbindung werden auch mögliche Verknüpfungen mit ihnen entfernt.',
  es: 'Las interfaces vinculadas están ocultas. Al eliminar la conexión se eliminan también los posibles vínculos con ellas.',
};

const DOCUMENT_LINKS_UNAVAILABLE: Texts = {
  en: 'Linked documents are hidden. Any links to them will also be removed.',
  fr: 'Les documents liés sont masqués. Les éventuels liens avec eux seront également retirés.',
  de: 'Verknüpfte Dokumente sind ausgeblendet. Mögliche Verknüpfungen mit ihnen werden ebenfalls entfernt.',
  es: 'Los documentos vinculados están ocultos. También se eliminarán los posibles vínculos con ellos.',
};

const DELETE_IMPACT_OTHER: Texts = {
  en: 'Other links', fr: "D'autres rattachements", de: 'Weitere Verknüpfungen', es: 'Otros vínculos',
};

const DELETE_IMPACT_NONE: Record<string, Texts> = {
  tasks: { en: 'Nothing else is deleted with this task.', fr: 'Aucun autre élément ne part avec cette tâche.', de: 'Sonst wird mit dieser Aufgabe nichts gelöscht.', es: 'No se elimina nada más con esta tarea.' },
  contacts: { en: 'No links.', fr: 'Aucun rattachement.', de: 'Keine Verknüpfungen.', es: 'Sin vínculos.' },
  locations: { en: 'Nothing else is deleted with this location.', fr: 'Aucun autre élément ne part avec ce site.', de: 'Sonst wird mit diesem Standort nichts gelöscht.', es: 'No se elimina nada más con esta ubicación.' },
  budget_lines: { en: 'Nothing else is deleted with this line.', fr: 'Aucun autre élément ne part avec cette ligne.', de: 'Sonst wird mit dieser Zeile nichts gelöscht.', es: 'No se elimina nada más con esta línea.' },
  connections: { en: 'Nothing else is deleted with this connection.', fr: 'Aucun autre élément ne part avec cette connexion.', de: 'Sonst wird mit dieser Verbindung nichts gelöscht.', es: 'No se elimina nada más con esta conexión.' },
  interfaces: { en: 'Nothing else is deleted with this interface.', fr: 'Aucun autre élément ne part avec cette interface.', de: 'Sonst wird mit dieser Schnittstelle nichts gelöscht.', es: 'No se elimina nada más con esta interfaz.' },
  documents: { en: 'Nothing else is deleted with this document.', fr: 'Aucun autre élément ne part avec ce document.', de: 'Sonst wird mit diesem Dokument nichts gelöscht.', es: 'No se elimina nada más con este documento.' },
  utilities: { en: 'Nothing else is deleted with this utility.', fr: 'Aucun autre élément ne part avec cet utilitaire.', de: 'Sonst wird mit diesem Dienstprogramm nichts gelöscht.', es: 'No se elimina nada más con esta utilidad.' },
};

const DELETE_IMPACT_CLOSING: Record<string, Texts> = {
  contacts: { en: 'The linked records stay.', fr: 'Les fiches liées restent.', de: 'Die verknüpften Einträge bleiben.', es: 'Los registros vinculados se conservan.' },
  connections: { en: 'The interfaces themselves are not deleted.', fr: 'Les interfaces elles-mêmes ne sont pas supprimées.', de: 'Die Schnittstellen selbst werden nicht gelöscht.', es: 'Las interfaces en sí no se eliminan.' },
  interfaces: { en: 'The connections stay.', fr: 'Les connexions sont conservées.', de: 'Die Verbindungen bleiben erhalten.', es: 'Las conexiones se conservan.' },
};

/** The names an interface delete's line shows before it counts the rest (`+3`). */
export const DELETE_INSTANCES_NAMED = 10;

const DELETE_INSTANCES_LABEL: Texts = { en: 'Instances deleted', fr: 'Instances supprimées', de: 'Gelöschte Instanzen', es: 'Instancias eliminadas' };

/** "No name", "No name 2": an instance without a name among several of its environment, as its tab says it. */
export function unnamedInstanceText(language: AiWriteLanguage, rank: number): string {
  const word = { en: 'No name', fr: 'Sans nom', de: 'Ohne Namen', es: 'Sin nombre' }[language];
  return rank > 0 ? `${word} ${rank}` : word;
}

/** The instances an interface's delete names: up to `DELETE_INSTANCES_NAMED`, then the rest counted. */
function deletedInstancesLine(language: AiWriteLanguage, instances: AiInterfaceDeleteInstances['instances'], colon: string): string {
  const names = instances.map((instance) => [instance.environment,
    instance.name ?? (instance.unnamed === undefined ? null : unnamedInstanceText(language, instance.unnamed))].filter(Boolean).join(' · '));
  const capped = names.length > DELETE_INSTANCES_NAMED ? [...names.slice(0, DELETE_INSTANCES_NAMED), `+${names.length - DELETE_INSTANCES_NAMED}`] : names;
  return `- ${DELETE_INSTANCES_LABEL[language]}${colon}${capped.join(', ')}`;
}

/**
 * The line a document's preview adds when it is in review or locked for editing: the delete stays
 * possible, as the Knowledge screen allows it, so the card says what is true rather than refusing.
 */
export function documentDeleteNoticeText(
  language: AiWriteLanguage,
  state: { inReview?: boolean; lockHolder?: string | null },
): string[] {
  const notices: string[] = [];
  if (state.inReview) {
    notices.push({
      en: 'In review. The delete remains possible.',
      fr: 'En cours de relecture. La suppression reste possible.',
      de: 'In Prüfung. Das Löschen bleibt möglich.',
      es: 'En revisión. La eliminación sigue siendo posible.',
    }[language]);
  }
  const holder = String(state.lockHolder ?? '').trim();
  if (holder) {
    notices.push({
      en: `Locked for editing by ${holder}. The delete remains possible.`,
      fr: `Verrouillé pour édition par ${holder}. La suppression reste possible.`,
      de: `Zur Bearbeitung gesperrt von ${holder}. Das Löschen bleibt möglich.`,
      es: `Bloqueado para edición por ${holder}. La eliminación sigue siendo posible.`,
    }[language]);
  }
  return notices;
}

/** Families whose unnamed count may include records deleted with the line (a budget line's tasks). */
const HIDDEN_INCLUDES_DELETED = new Set(['budget_lines']);

/** The markdown list of what goes with a deleted record, in the person's language. */
export function deletionImpactText(language: AiWriteLanguage, entityType: string, impact: AiDeleteImpact): string {
  const colon = language === 'fr' ? ' : ' : ': ';
  const shownRows = (DELETE_IMPACT_ROWS[entityType] ?? [])
    .filter((row) => Number(impact.counts?.[row.key] ?? 0) > 0);
  const lines = shownRows.map((row) => `- ${row.labels[language]}${colon}${Number(impact.counts[row.key])}`);
  if (impact.sharing?.instances.length) lines.push(deletedInstancesLine(language, impact.sharing.instances, colon));
  let showsLink = shownRows.some((row) => row.link === true);
  // Older cards included hidden interface counts in the total of other links.
  if (entityType === 'connections' && impact.counts.interfaces === undefined) {
    lines.push(`- ${INTERFACE_LINKS_UNAVAILABLE[language]}`);
    if (impact.counts.documents === undefined) lines.push(`- ${DOCUMENT_LINKS_UNAVAILABLE[language]}`);
  } else if (Number(impact.hidden ?? 0) > 0) {
    lines.push(`- ${DELETE_IMPACT_OTHER[language]}${colon}${Number(impact.hidden)}`);
    // A budget line's hidden count may hold its tasks, which are deleted: the card must not say they stay.
    if (!HIDDEN_INCLUDES_DELETED.has(entityType)) showsLink = true;
  }
  for (const notice of impact.notices ?? []) {
    if (notice.trim()) lines.push(`- ${notice.trim()}`);
  }
  if (lines.length === 0) {
    return DELETE_IMPACT_NONE[entityType]?.[language] ?? DELETE_IMPACT_NONE.tasks[language];
  }
  // A family whose card shows a link to records that stay says so, as a contact's card does;
  // a connection and an interface keep the closing that names what stays for them.
  const closing = DELETE_IMPACT_CLOSING[entityType]?.[language]
    ?? (showsLink ? DELETE_IMPACT_CLOSING.contacts[language] : null);
  return closing ? `${lines.join('\n')}\n\n${closing}` : lines.join('\n');
}

/** The counts of a ticket import, as "label: count" so no plural has to agree. */
export const ticketImportDetailText = {
  imagesQueued: (language: AiTranslatedWriteLanguage, count: number) => labelled(language, {
    fr: 'Images intégrées à importer', de: 'Eingebettete Bilder zum Import', es: 'Imágenes incrustadas por importar',
  }[language], count),
  followupsQueued: (language: AiTranslatedWriteLanguage, count: number) => labelled(language, {
    fr: 'Suivis publics à importer en commentaires',
    de: 'Öffentliche Follow-ups, die als Kommentare importiert werden',
    es: 'Seguimientos públicos por importar como comentarios',
  }[language], count),
  privateFollowupsSkipped: (language: AiTranslatedWriteLanguage, count: number) => labelled(language, {
    fr: 'Suivis privés ignorés', de: 'Übersprungene private Follow-ups', es: 'Seguimientos privados omitidos',
  }[language], count),
  imagesImported: (language: AiTranslatedWriteLanguage, imported: number, total: number) => labelled(language, {
    fr: 'Images intégrées importées', de: 'Importierte eingebettete Bilder', es: 'Imágenes incrustadas importadas',
  }[language], `${imported} ${{ fr: 'sur', de: 'von', es: 'de' }[language]} ${total}`),
  followupsImported: (language: AiTranslatedWriteLanguage, imported: number, total: number) => labelled(language, {
    fr: 'Suivis publics importés en commentaires',
    de: 'Als Kommentare importierte öffentliche Follow-ups',
    es: 'Seguimientos públicos importados como comentarios',
  }[language], `${imported} ${{ fr: 'sur', de: 'von', es: 'de' }[language]} ${total}`),
  imageWarnings: (language: AiTranslatedWriteLanguage, count: number) => labelled(language, {
    fr: "Avertissements lors de l'import des images",
    de: 'Warnungen beim Bildimport',
    es: 'Advertencias al importar las imágenes',
  }[language], count),
};

/** The values of a ticket import card: its source and its counts. English keeps its wording. */
export const ticketImportCardText = {
  source(language: AiWriteLanguage, ticketId: string, provider: string | null, url: string | null): string {
    const ticket = {
      en: provider ? `Ticket #${ticketId} from ${provider}` : `GLPI Ticket #${ticketId}`,
      fr: provider ? `Ticket n° ${ticketId} de ${provider}` : `Ticket GLPI n° ${ticketId}`,
      de: provider ? `Ticket Nr. ${ticketId} von ${provider}` : `GLPI-Ticket Nr. ${ticketId}`,
      es: provider ? `Ticket n.º ${ticketId} de ${provider}` : `Ticket de GLPI n.º ${ticketId}`,
    }[language];
    return url ? `${ticket} (${url})` : ticket;
  },
  none: (language: AiWriteLanguage) => ({ en: 'None', fr: 'Aucun', de: 'Keine', es: 'Ninguno' }[language]),
  queued: (language: AiWriteLanguage, count: number) => ({
    en: `${count} queued for import`, fr: `${count} à importer`, de: `${count} zum Import`, es: `${count} por importar`,
  }[language]),
  followups(language: AiWriteLanguage, publicCount: number, privateSkipped: number): string {
    if (language === 'en') {
      if (publicCount > 0) return `${publicCount} public queued as comments${privateSkipped > 0 ? `, ${privateSkipped} private skipped` : ''}`;
      return privateSkipped > 0 ? `${privateSkipped} private skipped` : 'None';
    }
    const colon = language === 'fr' ? ' : ' : ': ';
    const parts = [
      ...(publicCount > 0 ? [`${{ fr: 'publics, en commentaires', de: 'öffentlich, als Kommentare', es: 'públicos, como comentarios' }[language]}${colon}${publicCount}`] : []),
      ...(privateSkipped > 0 ? [`${{ fr: 'privés ignorés', de: 'private übersprungen', es: 'privados omitidos' }[language]}${colon}${privateSkipped}`] : []),
    ];
    return parts.length > 0 ? capitalize(parts.join(', ')) : ticketImportCardText.none(language);
  },
  followupImages(language: AiWriteLanguage, imported: number, total: number): string {
    if (total <= 0) return ticketImportCardText.none(language);
    if (imported <= 0) return language === 'en' ? `${total} queued` : ticketImportCardText.queued(language, total);
    return {
      en: `${imported} imported of ${total} queued`,
      fr: `${imported} importées sur ${total}`,
      de: `${imported} von ${total} importiert`,
      es: `${imported} importadas de ${total}`,
    }[language];
  },
};

/** The task statuses and priorities of the task screens (`portfolio:statuses.task`, `portfolio:priority`). */
const TASK_STATUS_LABELS: Record<AiWriteLanguage, Record<string, string>> = {
  en: { open: 'Open', in_progress: 'In progress', pending: 'Pending', in_testing: 'In testing', done: 'Done', cancelled: 'Cancelled' },
  fr: { open: 'Ouvert', in_progress: 'En cours', pending: 'En attente', in_testing: 'En test', done: 'Terminé', cancelled: 'Annulé' },
  de: { open: 'Offen', in_progress: 'In Bearbeitung', pending: 'Ausstehend', in_testing: 'Im Test', done: 'Erledigt', cancelled: 'Abgebrochen' },
  es: { open: 'Abierta', in_progress: 'En curso', pending: 'Pendiente', in_testing: 'En pruebas', done: 'Completada', cancelled: 'Cancelada' },
};

const TASK_PRIORITY_LABELS: Record<AiWriteLanguage, Record<string, string>> = {
  en: { blocker: 'Blocker', high: 'High', normal: 'Medium', low: 'Low', optional: 'Optional' },
  fr: { blocker: 'Bloquant', high: 'Haute', normal: 'Moyenne', low: 'Basse', optional: 'Optionnelle' },
  de: { blocker: 'Blocker', high: 'Hoch', normal: 'Mittel', low: 'Niedrig', optional: 'Optional' },
  es: { blocker: 'Bloqueante', high: 'Alta', normal: 'Media', low: 'Baja', optional: 'Opcional' },
};

const UNASSIGNED: Texts = { en: 'Unassigned', fr: 'Non assigné', de: 'Nicht zugewiesen', es: 'Sin asignar' };

function taskCode(value: string | null | undefined): string {
  return String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/** A task status as the task screens show it; the stored code when it is unknown. */
export function taskStatusText(language: AiWriteLanguage, status: string | null | undefined): string | null {
  if (!status) return null;
  return TASK_STATUS_LABELS[language][taskCode(status)] ?? status;
}

/** A task priority as the task screens show it; the stored code when it is unknown. */
export function taskPriorityText(language: AiWriteLanguage, priority: string | null | undefined): string | null {
  if (!priority) return null;
  return TASK_PRIORITY_LABELS[language][taskCode(priority)] ?? priority;
}

export function unassignedText(language: AiWriteLanguage): string {
  return UNASSIGNED[language];
}

// ---------------------------------------------------------------------------------------------
// Writes of the interface model: the card of an instance and the refusals of an approval
// ---------------------------------------------------------------------------------------------

/** A 409 of the interface commands at the approval: the state the card showed is gone. */
export const INTERFACE_CHANGE_STALE_MESSAGE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';
/** A coded refusal of the interface commands at the approval; its reason follows (`interfaceChangeRefusalText`). */
export const INTERFACE_CHANGE_REFUSED_MESSAGE = 'The interface no longer allows this change, so nothing was changed.';
/** A route change another write meets that only the route change and its preview make: Kad's route card does it. */
export const INTERFACE_ROUTE_SCREEN_MESSAGE = 'This change of route reaches shared or several instances of the interface, so nothing was changed. Ask Kad to change the route of the interface: its card shows what the change removes.';
/** To the model: `update_business_record` leaves an interface's route to `change_interface_route`. */
export const INTERFACE_ROUTE_FIELDS_MESSAGE = 'The route type, source, target and middleware applications of an interface are changed with change_interface_route, '
  + 'whose card shows what the change removes; nothing was prepared. Change the other fields of the interface without them.';
/** An `update_business_record` card on an interface's route, prepared before the dedicated tool. */
export const INTERFACE_ROUTE_FIELDS_APPROVAL_MESSAGE = 'The route of an interface now has its own card, so nothing was changed. '
  + 'Ask Kad to change the route of the interface: its card shows what the change removes.';
/**
 * The environment of an existing deployment is read-only in both Kad and the Deployments tab.
 * Explain the restriction to the model during preparation and to the user on the approval card.
 */
export const DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE = 'Kad cannot change the environment of an existing deployment. '
  + 'Create a deployment in the other environment and update any interface instances that need it.';
/** The right to change interfaces lost between the card and its approval. */
export const INTERFACE_CHANGE_RIGHT_MESSAGE = 'You no longer have the right to change interfaces, so nothing was changed.';
/** A saved card that the person can no longer read in full. */
export const INTERFACE_CARD_WITHHELD: Texts = {
  en: 'You no longer have access to all the information on this card.',
  fr: 'Vous n’avez plus accès à toutes les données de cette carte.',
  de: 'Sie haben nicht mehr auf alle Informationen dieser Karte Zugriff.',
  es: 'Ya no tiene acceso a todos los datos de esta tarjeta.',
};

export const INTERFACE_CHANGE_READ_RIGHT_MESSAGE = 'You no longer have the right to read the companies or the connections this card names, so nothing was changed.';

const INTERFACE_CHANGE_FIXED_ERRORS: Record<string, TranslatedTexts> = {
  [INTERFACE_CHANGE_STALE_MESSAGE]: {
    fr: "L'interface a changé depuis la préparation de cette carte : rien n'a été modifié. Demandez une nouvelle carte à Kad.",
    de: 'Die Schnittstelle hat sich seit der Vorbereitung dieser Karte geändert, daher wurde nichts geändert. Bitten Sie Kad um eine neue Karte.',
    es: 'La interfaz ha cambiado desde que se preparó esta tarjeta, así que no se ha modificado nada. Pida a Kad una nueva tarjeta.',
  },
  [INTERFACE_CHANGE_REFUSED_MESSAGE]: {
    fr: "L'interface ne permet plus cette modification : rien n'a été modifié.",
    de: 'Die Schnittstelle lässt diese Änderung nicht mehr zu, daher wurde nichts geändert.',
    es: 'La interfaz ya no permite este cambio, así que no se ha modificado nada.',
  },
  [INTERFACE_ROUTE_SCREEN_MESSAGE]: {
    fr: "Ce changement de route touche des instances partagées ou plusieurs instances de l'interface : rien n'a été modifié. Demandez à Kad de changer la route de l'interface : sa carte montre ce que le changement supprime.",
    de: 'Diese Routenänderung betrifft gemeinsame oder mehrere Instanzen der Schnittstelle, daher wurde nichts geändert. Bitten Sie Kad, die Route der Schnittstelle zu ändern: Seine Karte zeigt, was die Änderung entfernt.',
    es: 'Este cambio de ruta afecta a instancias compartidas o a varias instancias de la interfaz, así que no se ha modificado nada. Pida a Kad que cambie la ruta de la interfaz: su tarjeta muestra lo que elimina el cambio.',
  },
  [INTERFACE_ROUTE_FIELDS_APPROVAL_MESSAGE]: {
    fr: "La route d'une interface a désormais sa propre carte : rien n'a été modifié. Demandez à Kad de changer la route de l'interface : sa carte montre ce que le changement supprime.",
    de: 'Für die Route einer Schnittstelle gibt es jetzt eine eigene Karte, daher wurde nichts geändert. Bitten Sie Kad, die Route der Schnittstelle zu ändern: Seine Karte zeigt, was die Änderung entfernt.',
    es: 'La ruta de una interfaz tiene ahora su propia tarjeta, así que no se ha modificado nada. Pida a Kad que cambie la ruta de la interfaz: su tarjeta muestra lo que elimina el cambio.',
  },
  [DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE]: {
    fr: "Kad ne peut pas changer l'environnement d'un déploiement existant. Créez un déploiement dans l'autre environnement et rattachez-y les instances d'interface concernées.",
    de: 'Kad kann die Umgebung einer bestehenden Bereitstellung nicht ändern. Legen Sie eine Bereitstellung in der anderen Umgebung an und ordnen Sie ihr dann die betroffenen Schnittstelleninstanzen zu.',
    es: 'Kad no puede cambiar el entorno de un despliegue existente. Cree un despliegue en el otro entorno y asígnele después las instancias de interfaz afectadas.',
  },
  [INTERFACE_CHANGE_READ_RIGHT_MESSAGE]: {
    fr: "Vous n'avez plus le droit de lire les sociétés ou les connexions que nomme cette carte : rien n'a été modifié.",
    de: 'Sie haben nicht mehr das Recht, die Unternehmen oder Verbindungen zu lesen, die diese Karte nennt, daher wurde nichts geändert.',
    es: 'Ya no tiene derecho a leer las empresas o las conexiones que nombra esta tarjeta, así que no se ha modificado nada.',
  },
  [INTERFACE_CHANGE_RIGHT_MESSAGE]: {
    fr: "Vous n'avez plus le droit de modifier les interfaces : rien n'a été modifié.",
    de: 'Sie haben nicht mehr das Recht, Schnittstellen zu ändern, daher wurde nichts geändert.',
    es: 'Ya no tiene derecho a modificar las interfaces, así que no se ha modificado nada.',
  },
};

/** Why the interface commands refused an approval, by kind of their coded refusals (`ai-interface-change.ts`). */
export type InterfaceRefusalKind = 'gone' | 'deployment' | 'route' | 'application' | 'taken' | 'duplicate_path' | 'companies' | 'moved'
  | 'job_taken' | 'job_twice' | 'job_gone' | 'middleware_etl' | 'leg_gone' | 'binding_gone' | 'application_gone' | 'catalog_value_retired' | 'company_outside' | 'route_leg_absent' | 'mapping_rule_gone';
const INTERFACE_REFUSAL_REASONS: Record<InterfaceRefusalKind, Record<AiWriteLanguage, string>> = {
  job_taken: {
    en: 'Another job already has this name at this place.', fr: 'Un autre job a déjà ce nom à cet endroit.',
    de: 'Ein anderer Job hat an diesem Ort bereits diesen Namen.', es: 'Otro trabajo ya tiene este nombre en este lugar.',
  },
  job_twice: {
    en: 'A flow already has this job.', fr: 'Un flux a déjà ce job.', de: 'Ein Fluss hat diesen Job bereits.', es: 'Un flujo ya tiene este trabajo.',
  },
  job_gone: {
    en: 'The job no longer exists.', fr: "Le job n'existe plus.", de: 'Der Job existiert nicht mehr.', es: 'El trabajo ya no existe.',
  },
  // The refusals of a route change (`InterfaceRouteChangeService`).
  company_outside: {
    en: 'A company the interface is limited to is a company of neither its new source nor its new target: remove it from the companies of the interface first.',
    fr: "Une société à laquelle l'interface est limitée n'est une société ni de sa nouvelle source ni de sa nouvelle cible : retirez-la d'abord des sociétés de l'interface.",
    de: 'Ein Unternehmen, auf das die Schnittstelle beschränkt ist, gehört weder zur neuen Quelle noch zum neuen Ziel: Entfernen Sie es zuerst aus den Unternehmen der Schnittstelle.',
    es: 'Una empresa a la que se limita la interfaz no es una empresa ni de su nuevo origen ni de su nuevo destino: retírela primero de las empresas de la interfaz.',
  },
  route_leg_absent: {
    en: 'The new route has no flow of the type chosen for a mapping rule.', fr: "La nouvelle route n'a pas de flux du type choisi pour une règle de mappage.",
    de: 'Die neue Route hat keinen Fluss des Typs, der für eine Zuordnungsregel gewählt wurde.', es: 'La nueva ruta no tiene ningún flujo del tipo elegido para una regla de mapeo.',
  },
  mapping_rule_gone: {
    en: 'A mapping rule of this change no longer exists: prepare the card again.', fr: "Une règle de mappage de ce changement n'existe plus : préparez de nouveau la carte.",
    de: 'Eine Zuordnungsregel dieser Änderung existiert nicht mehr: Bereiten Sie die Karte erneut vor.', es: 'Una regla de mapeo de este cambio ya no existe: prepare de nuevo la tarjeta.',
  },
  application_gone: {
    en: 'An application of this change no longer exists.', fr: "Une application de ce changement n'existe plus.",
    de: 'Eine Anwendung dieser Änderung existiert nicht mehr.', es: 'Una aplicación de este cambio ya no existe.',
  },
  catalog_value_retired: {
    en: 'A value of the card is no longer offered by its list in the settings.', fr: "Une valeur de la carte n'est plus proposée par sa liste dans les paramètres.",
    de: 'Ein Wert der Karte wird von seiner Liste in den Einstellungen nicht mehr angeboten.', es: 'Un valor de la tarjeta ya no lo ofrece su lista en la configuración.',
  },
  // The refusals of the interface changes, by their code (`ai-interface-change.ts`).
  middleware_etl: {
    en: 'Enable Data integration / ETL on the application before using it as middleware.',
    fr: 'Cochez « Intégration de données / ETL » sur la fiche de l’application avant de l’utiliser comme middleware.',
    de: 'Aktivieren Sie „Datenintegration / ETL“ für die Anwendung, bevor Sie sie als Middleware verwenden.',
    es: 'Active «Integración de datos / ETL» en la aplicación antes de usarla como middleware.',
  },
  binding_gone: {
    en: 'This flow is no longer in the instance: prepare the card again.', fr: "Ce flux n'est plus dans l'instance : préparez de nouveau la carte.",
    de: 'Dieser Fluss ist nicht mehr in der Instanz: Bereiten Sie die Karte erneut vor.', es: 'Este flujo ya no está en la instancia: prepare de nuevo la tarjeta.',
  },
  leg_gone: {
    en: 'The flow no longer exists: prepare the card again.', fr: "Le flux n'existe plus : préparez de nouveau la carte.",
    de: 'Der Fluss existiert nicht mehr: Bereiten Sie die Karte erneut vor.', es: 'El flujo ya no existe: prepare de nuevo la tarjeta.',
  },
  moved: {
    en: 'The instance is no longer in this environment.', fr: "L'instance n'est plus dans cet environnement.",
    de: 'Die Instanz ist nicht mehr in dieser Umgebung.', es: 'La instancia ya no está en este entorno.',
  },
  gone: {
    en: 'The interface or its instance no longer exists.', fr: "L'interface ou son instance n'existe plus.",
    de: 'Die Schnittstelle oder ihre Instanz existiert nicht mehr.', es: 'La interfaz o su instancia ya no existe.',
  },
  deployment: {
    en: 'A deployment of these flows no longer exists.', fr: "Un déploiement de ces flux n'existe plus.",
    de: 'Eine Bereitstellung dieser Flüsse existiert nicht mehr.', es: 'Un despliegue de estos flujos ya no existe.',
  },
  route: {
    en: 'A flow no longer fits the route of the interface.', fr: "Un flux ne correspond plus à la route de l'interface.",
    de: 'Ein Fluss passt nicht mehr zur Route der Schnittstelle.', es: 'Un flujo ya no corresponde a la ruta de la interfaz.',
  },
  application: {
    en: 'A deployment no longer belongs to the application of its end.', fr: "Un déploiement n'appartient plus à l'application de son extrémité.",
    de: 'Eine Bereitstellung gehört nicht mehr zur Anwendung ihres Endpunkts.', es: 'Un despliegue ya no pertenece a la aplicación de su extremo.',
  },
  duplicate_path: {
    en: 'The instance would duplicate another one: same deployments, same companies. It needs a different job.',
    fr: "L'instance ferait doublon avec une autre : mêmes déploiements, mêmes sociétés. Il lui faut un autre job.",
    de: 'Die Instanz wäre ein Duplikat einer anderen: gleiche Bereitstellungen, gleiche Unternehmen. Sie braucht einen anderen Job.',
    es: 'La instancia duplicaría otra: mismos despliegues, mismas empresas. Necesita otro trabajo.',
  },
  taken: {
    en: 'A flow already has an instance in this environment.', fr: 'Un flux a déjà une instance dans cet environnement.',
    de: 'Ein Fluss hat in dieser Umgebung bereits eine Instanz.', es: 'Un flujo ya tiene una instancia en este entorno.',
  },
  companies: {
    en: 'The companies no longer fit: a deployment or the instance serves none of the companies of the interface.',
    fr: "Les sociétés ne correspondent plus : un déploiement ou l'instance ne sert aucune des sociétés de l'interface.",
    de: 'Die Unternehmen passen nicht mehr: Eine Bereitstellung oder die Instanz bedient keines der Unternehmen der Schnittstelle.',
    es: 'Las empresas ya no corresponden: un despliegue o la instancia no sirve a ninguna de las empresas de la interfaz.',
  },
};

/** The reason of a coded refusal of the interface commands, in one language. */
export function interfaceRefusalReasonText(language: AiWriteLanguage, kind: InterfaceRefusalKind): string {
  return INTERFACE_REFUSAL_REASONS[kind][language];
}

export const INTERFACE_CARD_LABELS = {
  instance: { en: 'Interface instance', fr: 'Instance d’interface', de: 'Schnittstelleninstanz', es: 'Instancia de interfaz' },
  job: { en: 'Interface job', fr: 'Job de l’interface', de: 'Schnittstellen-Job', es: 'Trabajo de la interfaz' },
  route: { en: 'Interface route', fr: 'Route de l’interface', de: 'Schnittstellenroute', es: 'Ruta de la interfaz' },
} satisfies Record<string, Record<AiWriteLanguage, string>>;

/** A leg's type as the Instances tab names it (`it:enums.legType`). */
export const INTERFACE_LEG_TYPE_LABELS: Record<AiWriteLanguage, Record<string, string>> = {
  en: { extract: 'Extract', transform: 'Transform', load: 'Load', direct: 'Direct' },
  fr: { extract: 'Extraction', transform: 'Transformation', load: 'Chargement', direct: 'Direct' },
  de: { extract: 'Extraktion', transform: 'Transformation', load: 'Laden', direct: 'Direkt' },
  es: { extract: 'Extracción', transform: 'Transformación', load: 'Carga', direct: 'Directo' },
};

const INSTANCE_CARD_WORDS: Record<AiWriteLanguage, {
  instance: (environment: string) => string; lifecycle: string; restricted: string; bindings: string; cross: string; outside: string;
  peers: (count: number, environment: string) => string; sameName: string; confirm: string; now: string; was: string;
}> = {
  en: {
    instance: (environment) => `New ${environment} instance`, lifecycle: 'Lifecycle', restricted: 'Restricted to', bindings: 'Flows',
    cross: 'between environments', outside: 'outside the environment of the instance',
    peers: (count, environment) => `${environment} already has ${count} instance${count === 1 ? '' : 's'}: this one is told apart by its name.`,
    sameName: 'Another instance of this environment has the same name. Rename one of them to tell them apart.',
    confirm: 'Approving confirms the environment gaps marked above.', now: 'Environments now:', was: 'was',
  },
  fr: {
    instance: (environment) => `Nouvelle instance ${environment}`, lifecycle: 'Cycle de vie', restricted: 'Limitée à', bindings: 'Flux',
    cross: 'entre environnements', outside: "hors de l'environnement de l'instance",
    peers: (count, environment) => `L'environnement ${environment} a déjà ${count} instance${count === 1 ? '' : 's'} : celle-ci se distingue par son nom.`,
    sameName: "Une autre instance de cet environnement porte le même nom. Renommez l'une d'elles pour les distinguer.",
    confirm: "L'approbation confirme les écarts d'environnement signalés ci-dessus.", now: 'Environnements désormais :', was: 'avant',
  },
  de: {
    instance: (environment) => `Neue Instanz ${environment}`, lifecycle: 'Lebenszyklus', restricted: 'Beschränkt auf', bindings: 'Flüsse',
    cross: 'zwischen Umgebungen', outside: 'außerhalb der Umgebung der Instanz',
    peers: (count, environment) => `Die Umgebung ${environment} hat bereits ${count} ${count === 1 ? 'Instanz' : 'Instanzen'}: Diese unterscheidet sich durch ihren Namen.`,
    sameName: 'Eine andere Instanz dieser Umgebung trägt denselben Namen. Benennen Sie eine davon um, um sie zu unterscheiden.',
    confirm: 'Mit der Genehmigung bestätigen Sie die oben markierten Umgebungsabweichungen.', now: 'Umgebungen jetzt:', was: 'vorher',
  },
  es: {
    instance: (environment) => `Nueva instancia ${environment}`, lifecycle: 'Ciclo de vida', restricted: 'Limitada a', bindings: 'Flujos',
    cross: 'entre entornos', outside: 'fuera del entorno de la instancia',
    peers: (count, environment) => `El entorno ${environment} ya tiene ${count} instancia${count === 1 ? '' : 's'}: esta se distingue por su nombre.`,
    sameName: 'Otra instancia de este entorno tiene el mismo nombre. Cambie el nombre de una de ellas para distinguirlas.',
    confirm: 'La aprobación confirma las diferencias de entorno señaladas arriba.', now: 'Entornos ahora:', was: 'antes',
  },
};

/** The card of a new instance; every name already in the person's language (environments, legs, deployments). */
export type InterfaceInstanceCardText = {
  environment: string;
  name: string | null;
  lifecycle: string | null;
  companies: string[];
  bindings: Array<{ step: string; source: string; target: string; cross: boolean; outside: boolean }>;
  peers: number;
  sameName: boolean;
  confirm: boolean;
};

export function interfaceInstanceCardText(language: AiWriteLanguage, card: InterfaceInstanceCardText): string {
  const words = INSTANCE_CARD_WORDS[language];
  const head = `${words.instance(card.environment)}${card.name ? ` ${quoted(language, escapeMarkdownLabel(card.name))}` : ''}`;
  const facts = [
    card.lifecycle ? labelled(language, words.lifecycle, escapeMarkdownLabel(card.lifecycle)) : null,
    card.companies.length ? labelled(language, words.restricted, card.companies.map(escapeMarkdownLabel).join(', ')) : null,
  ].filter(Boolean).join(' ');
  const bindings = card.bindings.map((row) => {
    const gaps = [row.cross ? words.cross : null, row.outside ? words.outside : null].filter(Boolean).join(', ');
    return `- ${row.step}${listColon(language)} ${escapeMarkdownLabel(row.source)} → ${escapeMarkdownLabel(row.target)}${gaps ? ` (${gaps})` : ''}`;
  });
  const notes = [card.peers ? words.peers(card.peers, card.environment) : null, card.sameName ? words.sameName : null,
    card.confirm ? words.confirm : null].filter(Boolean);
  return [[head, facts].filter(Boolean).join('\n'), `${words.bindings}${listColon(language)}\n${bindings.join('\n')}`, ...notes].join('\n\n');
}

function listColon(language: AiWriteLanguage): string {
  return language === 'fr' ? ' :' : ':';
}

/** The summary's action for a new instance, in French, German or Spanish. */
export function interfaceInstanceActionText(language: AiTranslatedWriteLanguage, environment: string, name: string | null, ref: string): string {
  const named = name ? ` ${quoted(language, name)}` : '';
  switch (language) {
    case 'fr': return `création de l'instance ${environment}${named} de ${ref}`;
    case 'de': return `Instanz ${environment}${named} von ${ref} anlegen`;
    case 'es': return `creación de la instancia ${environment}${named} de ${ref}`;
  }
}

/** A refused approval in the person's language: what refused it, and for a changed state what differs (environments by leg). */
export type InterfaceChangeRefusalText =
  | { kind: 'stale'; differences?: Array<{ step: string; before: string | null; after: string }> }
  | { kind: InterfaceRefusalKind | 'right' | 'read_right' | 'other'; subject?: string };

export function interfaceChangeRefusalText(language: AiWriteLanguage, refusal: InterfaceChangeRefusalText): string {
  if (refusal.kind === 'right') return previewErrorText(language, INTERFACE_CHANGE_RIGHT_MESSAGE)!;
  if (refusal.kind === 'read_right') return previewErrorText(language, INTERFACE_CHANGE_READ_RIGHT_MESSAGE)!;
  if (refusal.kind !== 'stale') {
    const head = previewErrorText(language, INTERFACE_CHANGE_REFUSED_MESSAGE)!;
    // A stored card may name a reason this version no longer knows.
    const reason = refusal.kind === 'other' ? null : INTERFACE_REFUSAL_REASONS[refusal.kind]?.[language];
    return reason ? `${head} ${refusal.subject ? `${refusal.subject}${listColon(language)} ` : ''}${reason}` : head;
  }
  const head = previewErrorText(language, INTERFACE_CHANGE_STALE_MESSAGE)!;
  const words = INSTANCE_CARD_WORDS[language];
  const lines = (refusal.differences ?? []).map((row) => `- ${row.step}${listColon(language)} ${row.after}${row.before ? ` (${words.was} ${row.before})` : ''}`);
  return lines.length ? `${head}\n\n${words.now}\n${lines.join('\n')}` : head;
}

/** The changes of an existing instance: its update, its delete, and one of its bindings added, changed or removed. */
export type InterfaceChangeAction = 'update_instance' | 'delete_instance' | 'create_binding' | 'update_binding' | 'delete_binding';

/** An instance as its tab titles it, in one language: "Prod", "Prod "North"", "Prod (No name 2)". */
export function interfaceInstanceTitleText(language: AiWriteLanguage, environment: string, title: { name: string | null; unnamed?: number }): string {
  if (title.name) return `${environment} ${quoted(language, title.name)}`;
  return title.unnamed === undefined ? environment : `${environment} (${unnamedInstanceText(language, title.unnamed)})`;
}

const CHANGE_ACTION_WORDS: Record<InterfaceChangeAction, { en: [pending: string, done: string] } & Record<AiTranslatedWriteLanguage, string>> = {
  update_instance: { en: ['change the instance {i} of {r}', 'Instance {i} of {r} changed'], fr: "modification de l'instance {i} de {r}",
    de: 'Instanz {i} von {r} ändern', es: 'modificación de la instancia {i} de {r}' },
  delete_instance: { en: ['delete the instance {i} of {r}', 'Instance {i} of {r} deleted'], fr: "suppression de l'instance {i} de {r}",
    de: 'Instanz {i} von {r} löschen', es: 'eliminación de la instancia {i} de {r}' },
  create_binding: { en: ['add a flow to the instance {i} of {r}', 'Flow added to the instance {i} of {r}'], fr: "ajout d'un flux à l'instance {i} de {r}",
    de: 'Fluss zur Instanz {i} von {r} hinzufügen', es: 'adición de un flujo a la instancia {i} de {r}' },
  update_binding: { en: ['change a flow of the instance {i} of {r}', 'Flow of the instance {i} of {r} changed'], fr: "modification d'un flux de l'instance {i} de {r}",
    de: 'Fluss der Instanz {i} von {r} ändern', es: 'modificación de un flujo de la instancia {i} de {r}' },
  delete_binding: { en: ['remove a flow of the instance {i} of {r}', 'Flow of the instance {i} of {r} removed'], fr: "retrait d'un flux de l'instance {i} de {r}",
    de: 'Fluss der Instanz {i} von {r} entfernen', es: 'retirada de un flujo de la instancia {i} de {r}' },
};

/** The summary's action; in English, `done` gives the sentence of an executed card. */
export function interfaceChangeActionText(language: AiWriteLanguage, action: InterfaceChangeAction, instance: string, ref: string, done = false): string {
  const words = CHANGE_ACTION_WORDS[action];
  return (language === 'en' ? words.en[done ? 1 : 0] : words[language]).replace('{i}', () => instance).replace('{r}', () => ref);
}

const CHANGE_CARD_WORDS: Record<AiWriteLanguage, {
  instance: string; name: string; none: string; allCompanies: string; deleted: string; removedBindings: string; added: string; changed: string;
  removed: string; becomes: string; status: string; links: string; last: string; manual: string;
}> = {
  en: { instance: 'Instance', name: 'Name', none: 'none', allCompanies: 'all companies of the interface', deleted: 'The instance is deleted with its flows.',
    removedBindings: 'Flows removed', added: 'New flow', changed: 'Flow changed', removed: 'Flow removed', becomes: 'becomes', status: 'Status',
    links: 'Network links removed', last: 'This is the last flow of the instance: the instance is deleted with it.',
    manual: 'Connections left without a link to an interface, back to manual risk' },
  fr: { instance: 'Instance', name: 'Nom', none: 'aucun', allCompanies: "toutes les sociétés de l'interface", deleted: "L'instance est supprimée avec ses flux.",
    removedBindings: 'Flux retirés', added: 'Nouveau flux', changed: 'Flux modifié', removed: 'Flux retiré', becomes: 'devient', status: 'Statut',
    links: 'Liens réseau retirés', last: "C'est le dernier flux de l'instance : l'instance est supprimée avec lui.",
    manual: 'Connexions qui ne sont plus liées à une interface, de nouveau en risque manuel' },
  de: { instance: 'Instanz', name: 'Name', none: 'keiner', allCompanies: 'alle Unternehmen der Schnittstelle', deleted: 'Die Instanz wird mit ihren Flüssen gelöscht.',
    removedBindings: 'Entfernte Flüsse', added: 'Neuer Fluss', changed: 'Geänderter Fluss', removed: 'Entfernter Fluss', becomes: 'wird zu', status: 'Status',
    links: 'Entfernte Netzwerkverknüpfungen', last: 'Dies ist der letzte Fluss der Instanz: Die Instanz wird mit ihm gelöscht.',
    manual: 'Verbindungen ohne Verknüpfung zu einer Schnittstelle, wieder mit manuellem Risiko' },
  es: { instance: 'Instancia', name: 'Nombre', none: 'ninguno', allCompanies: 'todas las empresas de la interfaz', deleted: 'La instancia se elimina con sus flujos.',
    removedBindings: 'Flujos retirados', added: 'Nuevo flujo', changed: 'Flujo modificado', removed: 'Flujo retirado', becomes: 'pasa a ser', status: 'Estado',
    links: 'Vínculos de red retirados', last: 'Es el último flujo de la instancia: la instancia se elimina con él.',
    manual: 'Conexiones que ya no están vinculadas a una interfaz, de nuevo con riesgo manual' },
};

const MOVE_WORDS = {
  en: { attachment: 'Instance environment', scope: 'Only this instance moves. Its flows keep their deployments and network links.',
    production: 'Production used outside production',
    applicable: 'Mapping rules that now apply', inapplicable: 'Mapping rules that no longer apply',
    created: 'new gap', changed: 'changed gap', removed: 'gap resolved', incomplete: 'Some flows are not configured.', relay: 'The path is missing a middleware.' },
  fr: { attachment: "Environnement de l'instance", scope: "Seule cette instance change d'environnement. Ses flux conservent leurs déploiements et leurs liens réseau.",
    production: 'Production utilisée hors production',
    applicable: "Règles de mappage qui s'appliquent désormais", inapplicable: "Règles de mappage qui ne s'appliquent plus",
    created: 'nouvel écart', changed: 'écart modifié', removed: 'écart levé', incomplete: 'Certains flux ne sont pas configurés.', relay: 'Il manque un middleware sur le chemin.' },
  de: { attachment: 'Umgebung der Instanz', scope: 'Nur diese Instanz wechselt die Umgebung. Ihre Flüsse behalten ihre Bereitstellungen und Netzwerkverknüpfungen.',
    production: 'Produktion außerhalb der Produktion genutzt',
    applicable: 'Neu geltende Zuordnungsregeln', inapplicable: 'Nicht mehr geltende Zuordnungsregeln',
    created: 'neue Abweichung', changed: 'geänderte Abweichung', removed: 'Abweichung behoben', incomplete: 'Einige Flüsse sind nicht konfiguriert.', relay: 'Im Pfad fehlt eine Middleware.' },
  es: { attachment: 'Entorno de la instancia', scope: 'Solo esta instancia cambia de entorno. Sus flujos conservan sus despliegues y vínculos de red.',
    production: 'Producción usada fuera de producción',
    applicable: 'Reglas de mapeo que ahora se aplican', inapplicable: 'Reglas de mapeo que dejan de aplicarse',
    created: 'nueva diferencia', changed: 'diferencia modificada', removed: 'diferencia resuelta', incomplete: 'Algunos flujos no están configurados.', relay: 'Falta un middleware en la ruta.' },
};

type ChangeEnds = { source: string; target: string };
/** The card of a change of an existing instance; every name already in the person's language. Lines of `from → to` only for what changes. */
export type InterfaceChangeCardText = {
  action: InterfaceChangeAction; instance: string;
  move?: { from: string; to: string; applicable: string[]; inapplicable: string[]; relay: boolean; incomplete: boolean };
  name?: { from: string | null; to: string | null }; lifecycle?: { from: string | null; to: string | null }; companies?: { from: string[]; to: string[] };
  bindings: Array<{ step: string; before: ChangeEnds | null; after: ChangeEnds | null; cross: boolean; outside: boolean; production?: boolean; gap?: 'created' | 'changed' | 'removed' }>;
  status: string | null; links: { count: number; names: string[] | null }; manual: number; orphans: string[];
  last: boolean; sameName: boolean; confirm: boolean;
};

export function interfaceChangeCardText(language: AiWriteLanguage, card: InterfaceChangeCardText): string {
  const words = CHANGE_CARD_WORDS[language];
  const instance = INSTANCE_CARD_WORDS[language];
  const colon = listColon(language);
  const change = (label: string, from: string, to: string) => labelled(language, label, `${escapeMarkdownLabel(from)} → ${escapeMarkdownLabel(to)}`);
  const companies = (names: string[]) => (names.length ? names.join(', ') : words.allCompanies);
  const ends = (row: ChangeEnds) => `${escapeMarkdownLabel(row.source)} → ${escapeMarkdownLabel(row.target)}`;
  const move = MOVE_WORDS[language];
  const head = [`${words.instance} ${escapeMarkdownLabel(card.instance)}`,
    card.move ? change(move.attachment, card.move.from, card.move.to) : null,
    card.name ? change(words.name, card.name.from ?? words.none, card.name.to ?? words.none) : null,
    card.lifecycle ? change(instance.lifecycle, card.lifecycle.from ?? words.none, card.lifecycle.to ?? words.none) : null,
    card.companies ? change(instance.restricted, companies(card.companies.from), companies(card.companies.to)) : null].filter(Boolean).join('\n');
  const title = card.move ? `${instance.bindings} (${card.bindings.length})` : { create_binding: words.added, update_binding: words.changed, delete_binding: words.removed, delete_instance: words.removedBindings }[card.action as string];
  const bindings = card.bindings.map((row) => {
    const gaps = [row.gap ? move[row.gap] : null, row.cross ? instance.cross : null, row.outside ? instance.outside : null,
      row.production ? move.production : null].filter(Boolean).join(', ');
    const shown = row.after && row.before ? `${ends(row.before)}\n  ${words.becomes}${colon} ${ends(row.after)}` : ends((row.after ?? row.before)!);
    return `- ${row.step}${colon} ${shown}${gaps ? ` (${gaps})` : ''}`;
  });
  const links = card.links.count ? `${words.links}${colon} ${card.links.count}${card.links.names ? ` (${card.links.names.map(escapeMarkdownLabel).join(', ')})` : ''}` : null;
  const closing = CARD_CLOSING_WORDS[language];
  const rules = (label: string, names: string[]) => names.length ? labelled(language, label,
    [...names.slice(0, 20).map(escapeMarkdownLabel), ...(names.length > 20 ? [closing.more(names.length - 20)] : [])].join(', ')) : null;
  const notes = card.move ? [move.scope, rules(move.applicable, card.move.applicable), rules(move.inapplicable, card.move.inapplicable),
    card.move.incomplete ? move.incomplete : null, card.move.relay ? move.relay : null, card.sameName ? instance.sameName : null, closing.confirm, closing.undo]
    : [card.action === 'delete_instance' ? words.deleted : null, card.last ? words.last : null,
      card.sameName ? instance.sameName : null, card.confirm ? instance.confirm : null];
  return [head, title && bindings.length ? `${title}${colon}\n${bindings.join('\n')}` : null,
    card.status ? labelled(language, words.status, escapeMarkdownLabel(card.status)) : null, links,
    card.manual ? `${words.manual}${colon} ${card.manual}` : null, orphanInstancesText(language, card.orphans), ...notes].filter(Boolean).join('\n\n');
}

/** Empty instances preserved by the write, by title. */
export function orphanInstancesText(language: AiWriteLanguage, titles: string[]): string | null {
  if (!titles.length) return null;
  const label = { en: 'Instances kept without a flow', fr: 'Instances conservées sans flux',
    de: 'Beibehaltene Instanzen ohne Fluss', es: 'Instancias conservadas sin flujo' }[language];
  return `${label}${listColon(language)} ${titles.map(escapeMarkdownLabel).join(', ')}`;
}

/** The words that close a card of an interface, and that count what a list leaves out. */
const CARD_CLOSING_WORDS: Record<AiWriteLanguage, { more: (count: number) => string; confirm: string; undo: string }> = {
  en: { more: (count) => `and ${count} more`, confirm: 'Approving confirms the changes above.', undo: 'Kad cannot undo this change.' },
  fr: { more: (count) => `et ${count} autre${count === 1 ? '' : 's'}`, confirm: "L'approbation confirme les changements ci-dessus.", undo: 'Kad ne peut pas annuler cette modification.' },
  de: { more: (count) => `und ${count} weitere`, confirm: 'Mit der Genehmigung bestätigen Sie die obigen Änderungen.', undo: 'Kad kann diese Änderung nicht rückgängig machen.' },
  es: { more: (count) => `y ${count} más`, confirm: 'La aprobación confirma los cambios de arriba.', undo: 'Kad no puede deshacer este cambio.' },
};

/** The fields of an interface's route, as its Overview names them. */
export type InterfaceRouteField = 'route' | 'source' | 'target' | 'middleware';

const ROUTE_CARD_WORDS: Record<AiWriteLanguage, {
  fields: Record<InterfaceRouteField, string>; action: string; nothing: string; instances: string; bindings: string;
  links: string; unlinked: string; legs: string; moved: string; removed: string; untitled: string;
}> = {
  en: { fields: { route: 'Route type', source: 'Source application', target: 'Target application', middleware: 'Middleware applications' },
    action: 'change the route of {r}', nothing: 'Nothing is removed: the instances and their configurations stay.',
    instances: 'Instances removed', bindings: 'Configurations removed', links: 'Network links of these configurations removed',
    unlinked: 'Network connections left without any interface link',
    legs: 'The current flows, with their trigger type, pattern, format and job name, are replaced by the flows of the new route',
    moved: 'Mapping rules moved to a flow of the new route', removed: 'Mapping rules removed', untitled: 'mapping rule without a title' },
  fr: { fields: { route: 'Type de route', source: 'Application source', target: 'Application cible', middleware: 'Applications middleware' },
    action: 'changement de la route de {r}', nothing: "Rien n'est supprimé : les instances et leurs configurations restent.",
    instances: 'Instances supprimées', bindings: 'Configurations supprimées', links: 'Liens réseau de ces configurations supprimés',
    unlinked: "Connexions réseau qui n'ont plus aucun lien d'interface",
    legs: 'Les flux actuels, avec leur type de déclencheur, leur modèle, leur format et leur nom de job, sont remplacés par les flux de la nouvelle route',
    moved: 'Règles de mappage déplacées vers un flux de la nouvelle route', removed: 'Règles de mappage supprimées', untitled: 'règle de mappage sans titre' },
  de: { fields: { route: 'Routentyp', source: 'Quellanwendung', target: 'Zielanwendung', middleware: 'Middleware-Anwendungen' },
    action: 'Route von {r} ändern', nothing: 'Nichts wird entfernt: Die Instanzen und ihre Konfigurationen bleiben erhalten.',
    instances: 'Entfernte Instanzen', bindings: 'Entfernte Konfigurationen', links: 'Entfernte Netzwerkverknüpfungen dieser Konfigurationen',
    unlinked: 'Netzwerkverbindungen ohne Verknüpfung mit einer Schnittstelle',
    legs: 'Die aktuellen Flüsse werden mit Auslösertyp, Muster, Format und Jobname durch die Flüsse der neuen Route ersetzt',
    moved: 'Zuordnungsregeln, verschoben auf einen Fluss der neuen Route', removed: 'Entfernte Zuordnungsregeln', untitled: 'Zuordnungsregel ohne Titel' },
  es: { fields: { route: 'Tipo de ruta', source: 'Aplicación de origen', target: 'Aplicación de destino', middleware: 'Aplicaciones middleware' },
    action: 'cambio de la ruta de {r}', nothing: 'No se elimina nada: las instancias y sus configuraciones se conservan.',
    instances: 'Instancias eliminadas', bindings: 'Configuraciones eliminadas', links: 'Vínculos de red de estas configuraciones eliminados',
    unlinked: 'Conexiones de red que quedan sin ningún vínculo de interfaz',
    legs: 'Los flujos actuales, con su tipo de disparador, patrón, formato y nombre del trabajo, se sustituyen por los flujos de la nueva ruta',
    moved: 'Reglas de mapeo movidas a un flujo de la nueva ruta', removed: 'Reglas de mapeo eliminadas', untitled: 'regla de mapeo sin título' },
};

/** The summary's action of a route card; in English, `done` gives the sentence of an executed card. */
export function interfaceRouteActionText(language: AiWriteLanguage, ref: string, done = false): string {
  return (language === 'en' && done ? 'Route of {r} changed' : ROUTE_CARD_WORDS[language].action).replace('{r}', () => ref);
}

/** A mapping rule of a route card: its title quoted, or the words of a rule without one. */
export function interfaceRouteRuleText(language: AiWriteLanguage, title: string): string {
  return title ? quoted(language, title) : ROUTE_CARD_WORDS[language].untitled;
}

/**
 * The card of a change of an interface's route; every name already in the person's language. The fields before and after,
 * then, for a new route type, what goes (instances, bindings, links, connections left unlinked), the legs created and the mapping rules moved or removed; capped lists say how many more.
 */
export type InterfaceRouteCardText = {
  fields: Array<{ field: InterfaceRouteField; before: string; after: string }>; changed: boolean;
  instances: { total: number; rows: string[] }; bindings: { total: number; rows: string[] }; links: number;
  unlinked: { count: number; names: string[] | null }; manual: number; legs: string[];
  moved: { total: number; rows: string[] }; removed: { total: number; rows: string[] }; confirm: boolean;
};

export function interfaceRouteCardText(language: AiWriteLanguage, card: InterfaceRouteCardText): string {
  const words = ROUTE_CARD_WORDS[language];
  const closing = CARD_CLOSING_WORDS[language];
  const colon = listColon(language);
  const text = escapeMarkdownLabel;
  const fields = card.fields.map((row) => labelled(language, words.fields[row.field], `${text(row.before)} → ${text(row.after)}`)).join('\n');
  if (!card.changed) return [fields, words.nothing, card.confirm ? closing.confirm : null, closing.undo].filter(Boolean).join('\n\n');
  const list = (title: string, rows: { total: number; rows: string[] }) => (rows.total ? `${title}${colon} ${rows.total}\n${rows.rows.map((row) => `- ${text(row)}`).join('\n')}${
    rows.total > rows.rows.length ? `\n- ${closing.more(rows.total - rows.rows.length)}` : ''}` : null);
  return [fields, list(words.instances, card.instances), list(words.bindings, card.bindings),
    card.links ? labelled(language, words.links, card.links) : null,
    card.unlinked.count ? labelled(language, words.unlinked, `${card.unlinked.count}${card.unlinked.names?.length ? ` (${[...card.unlinked.names.map(text),
      ...(card.unlinked.count > card.unlinked.names.length ? [closing.more(card.unlinked.count - card.unlinked.names.length)] : [])].join(', ')})` : ''}`) : null,
    card.manual ? labelled(language, CHANGE_CARD_WORDS[language].manual, card.manual) : null,
    labelled(language, words.legs, card.legs.join(', ')),
    list(words.moved, card.moved), list(words.removed, card.removed),
    card.confirm ? closing.confirm : null, closing.undo].filter(Boolean).join('\n\n');
}

/** What a job card does, and the fields of a job as its window names them. */
export type InterfaceJobAction = 'add' | 'change' | 'remove' | 'link_message' | 'unlink_message';
export type InterfaceJobField = 'name' | 'roles' | 'trigger_type' | 'trigger_details' | 'integration_pattern' | 'data_format' | 'authentication_mode'
  | 'monitoring_url' | 'source_addresses' | 'target_addresses' | 'notes';

const JOB_CARD_WORDS: Record<AiWriteLanguage, {
  fields: Record<InterfaceJobField, string>; actions: Record<InterfaceJobAction, string>; job: string; place: string; withheld: string; none: string;
  replaces: string; created: string; existing: string; shared: string; alsoUsed: string; recall: string; own: string; flows: string; jobs: string;
  deleted: string; unlinked: string; message: string;
}> = {
  en: { fields: { name: 'Job name', roles: 'Role', trigger_type: 'Trigger type', trigger_details: 'Trigger details', integration_pattern: 'Pattern', data_format: 'Output format',
      authentication_mode: 'Authentication mode', monitoring_url: 'Monitoring URL', source_addresses: 'Source addresses', target_addresses: 'Target addresses', notes: 'Notes' },
    actions: { add: 'add the job {j} to {r}', change: 'change the job {j} of {r}', remove: 'remove the job {j} from {r}',
      link_message: 'link a message to the job {j} of {r}', unlink_message: 'unlink a message from the job {j} of {r}' },
    job: 'Job', place: 'Runs on', withheld: 'a server you do not have access to', none: 'none', replaces: 'replaces the current value',
    created: 'This is a new job.', existing: 'This job already exists: it comes with its settings.', shared: 'The change also applies to', alsoUsed: 'Also used by',
    recall: '{r} takes the job that already has this name and place, with its settings.', own: '{r} gets its own job, with the same settings. The other interfaces keep theirs',
    flows: 'Flows', jobs: 'jobs', deleted: 'Deleted with its settings', unlinked: 'Loses its message links in {r}', message: 'Message' },
  fr: { fields: { name: 'Nom du job', roles: 'Rôle', trigger_type: 'Type de déclencheur', trigger_details: 'Détails du déclenchement', integration_pattern: 'Modèle', data_format: 'Format produit',
      authentication_mode: "Mode d'authentification", monitoring_url: 'URL de supervision', source_addresses: 'Adresses source', target_addresses: 'Adresses cible', notes: 'Notes' },
    actions: { add: 'ajout du job {j} à {r}', change: 'modification du job {j} de {r}', remove: 'retrait du job {j} de {r}',
      link_message: 'liaison d\'un message au job {j} de {r}', unlink_message: 'retrait du lien d\'un message avec le job {j} de {r}' },
    job: 'Job', place: 'Exécuté sur', withheld: "un serveur auquel vous n'avez pas accès", none: 'aucun', replaces: 'remplace la valeur actuelle',
    created: "C'est un nouveau job.", existing: 'Ce job existe déjà : il vient avec ses paramètres.', shared: "La modification s'applique aussi à", alsoUsed: 'Également utilisé par',
    recall: '{r} prend le job qui a déjà ce nom et ce lieu, avec ses paramètres.', own: '{r} reçoit son propre job, avec les mêmes paramètres. Les autres interfaces gardent le leur',
    flows: 'Flux', jobs: 'jobs', deleted: 'Supprimé avec ses paramètres', unlinked: 'Perd ses liens de messages dans {r}', message: 'Message' },
  de: { fields: { name: 'Jobname', roles: 'Rolle', trigger_type: 'Auslösertyp', trigger_details: 'Auslöserdetails', integration_pattern: 'Muster', data_format: 'Ausgabeformat',
      authentication_mode: 'Authentifizierungsmodus', monitoring_url: 'Monitoring-URL', source_addresses: 'Quelladressen', target_addresses: 'Zieladressen', notes: 'Notizen' },
    actions: { add: 'Job {j} zu {r} hinzufügen', change: 'Job {j} von {r} ändern', remove: 'Job {j} aus {r} entfernen',
      link_message: 'Nachricht mit dem Job {j} von {r} verknüpfen', unlink_message: 'Verknüpfung einer Nachricht mit dem Job {j} von {r} entfernen' },
    job: 'Job', place: 'Ausgeführt auf', withheld: 'ein Server, auf den Sie keinen Zugriff haben', none: 'keine Angabe', replaces: 'ersetzt den aktuellen Wert',
    created: 'Dies ist ein neuer Job.', existing: 'Dieser Job existiert bereits: Er kommt mit seinen Einstellungen.', shared: 'Die Änderung gilt auch für', alsoUsed: 'Auch verwendet von',
    recall: '{r} übernimmt den Job, der diesen Namen und Ort bereits hat, mit seinen Einstellungen.', own: '{r} erhält einen eigenen Job mit denselben Einstellungen. Die anderen Schnittstellen behalten ihren',
    flows: 'Flüsse', jobs: 'Jobs', deleted: 'Gelöscht mit seinen Einstellungen', unlinked: 'Verliert seine Nachrichtenverknüpfungen in {r}', message: 'Nachricht' },
  es: { fields: { name: 'Nombre del trabajo', roles: 'Función', trigger_type: 'Tipo de disparador', trigger_details: 'Detalles del disparador', integration_pattern: 'Patrón', data_format: 'Formato de salida',
      authentication_mode: 'Modo de autenticación', monitoring_url: 'URL de supervisión', source_addresses: 'Direcciones de origen', target_addresses: 'Direcciones de destino', notes: 'Notas' },
    actions: { add: 'adición del trabajo {j} a {r}', change: 'cambio del trabajo {j} de {r}', remove: 'retirada del trabajo {j} de {r}',
      link_message: 'vinculación de un mensaje al trabajo {j} de {r}', unlink_message: 'desvinculación de un mensaje del trabajo {j} de {r}' },
    job: 'Trabajo', place: 'Se ejecuta en', withheld: 'un servidor al que no tiene acceso', none: 'ninguno', replaces: 'sustituye el valor actual',
    created: 'Es un trabajo nuevo.', existing: 'Este trabajo ya existe: viene con sus parámetros.', shared: 'El cambio también se aplica a', alsoUsed: 'También lo usan',
    recall: '{r} toma el trabajo que ya tiene este nombre y lugar, con sus parámetros.', own: '{r} recibe su propio trabajo, con los mismos parámetros. Las demás interfaces conservan el suyo',
    flows: 'Flujos', jobs: 'trabajos', deleted: 'Eliminado con sus parámetros', unlinked: 'Pierde sus vínculos de mensajes en {r}', message: 'Mensaje' },
};

/** The summary's action of a job card; in English, `done` gives the sentence of an executed card. */
export function interfaceJobActionText(language: AiWriteLanguage, action: InterfaceJobAction, job: string, ref: string, done = false): string {
  const past: Record<InterfaceJobAction, string> = { add: 'Job {j} added to {r}', change: 'Job {j} of {r} changed', remove: 'Job {j} removed from {r}',
    link_message: 'Message linked to the job {j} of {r}', unlink_message: 'Message unlinked from the job {j} of {r}' };
  return (language === 'en' && done ? past : JOB_CARD_WORDS[language].actions)[action].replace(/\{([jr])\}/g, (_, mark) => (mark === 'r' ? ref : quoted(language, job)));
}

/** The card of a change of a job; every name already in the person's language. A place: null when withheld, undefined when there is none. */
export type InterfaceJobCardText = {
  action: InterfaceJobAction; ref: string; job: string; place: string | null | undefined; effect: 'new' | 'existing' | 'update' | 'recall' | 'own' | null; others: string[];
  /** `replaces`: a value that is never told is there today. */
  changes: Array<{ field: InterfaceJobField; before?: string | null; after: string | null; replaces?: boolean }>;
  moved?: { before: string | null | undefined; after: string | null | undefined }; instance: string | null;
  flows: Array<{ step: string; source: string; target: string; jobs: string[] }>; deleted: string[]; unlinked: string[]; message: string | null;
};

export function interfaceJobCardText(language: AiWriteLanguage, card: InterfaceJobCardText): string {
  const words = JOB_CARD_WORDS[language];
  const colon = listColon(language);
  const value = escapeMarkdownLabel;
  const line = (label: string, said: string) => `${label}${colon} ${said}`;
  const place = (said: string | null | undefined) => (said === undefined ? words.none : said === null ? words.withheld : value(said));
  const here = (sentence: string) => sentence.replace('{r}', () => card.ref);
  const names = (list: string[]) => list.map(value).join(', ');
  const others = card.others.length ? names(card.others) : null;
  const fields = card.changes.map((row) => line(words.fields[row.field], `${'before' in row ? `${row.before ? value(row.before) : words.none} → ` : ''}${
    row.after ? value(row.after) : words.none}${row.replaces ? ` (${words.replaces})` : ''}`));
  const head = [line(words.job, value(card.job)), card.moved ? line(words.place, `${place(card.moved.before)} → ${place(card.moved.after)}`)
    : card.place === undefined && card.effect !== 'new' ? null : line(words.place, place(card.place)), ...fields,
  card.message === null ? null : line(words.message, value(card.message))].filter(Boolean).join('\n');
  const effect = card.effect === 'new' ? words.created : card.effect === 'existing' ? words.existing
    : card.effect === 'recall' ? here(words.recall) : card.effect === 'own' ? line(here(words.own), others ?? words.none) : null;
  const shared = others && card.effect !== 'own' && card.effect !== 'recall' ? line(card.effect === 'update' ? words.shared : words.alsoUsed, others) : null;
  return [head, effect, shared, card.flows.length ? `${words.flows}${card.instance ? ` (${value(card.instance)})` : ''}${colon}\n${card.flows.map((row) =>
    `- ${row.step}${colon} ${value(row.source)} → ${value(row.target)} (${words.jobs}${colon} ${names(row.jobs) || words.none})`).join('\n')}` : null,
  card.deleted.length ? line(words.deleted, names(card.deleted)) : null, card.unlinked.length ? line(here(words.unlinked), names(card.unlinked)) : null,
  CARD_CLOSING_WORDS[language].undo].filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------------------------------------
// Fixed preview errors and the messages written after an approval or a rejection
// ---------------------------------------------------------------------------------------------

export const PREVIEW_ROADMAP_CHANGED_MESSAGE =
  'This simulation is no longer valid. Nothing changed. Run the simulation again before approval.';
export const PREVIEW_EXPIRED_MESSAGE = 'Preview expired before approval.';
export const PREVIEW_DATA_BUSY_MESSAGE =
  'The data this change writes was busy with another operation, so nothing was changed. Approve it again in a moment.';

/**
 * A document written by someone else while an approved change wrote it (the 409
 * `document_revision_conflict` of `knowledge/document-revision-conflict.ts`): nothing was written, and
 * the card starts from a text that is no longer the document's, so the request is made again.
 */
export const PREVIEW_DOCUMENT_CHANGED_MESSAGE =
  'The document changed in the meantime, so nothing was changed. Make the request again.';

/** A closure whose review is being edited by someone else (the 423 of the review lock). */
export const PREVIEW_INCIDENT_REVIEW_LOCKED_MESSAGE =
  'The incident review is being edited by someone else, so nothing was changed. Try again once that edit is saved or its lock is released.';

/**
 * The approval of an import card whose check found nothing to create or update (lot I2 of 26.11.9):
 * refused, and the card stays pending, so a choice on it can still give it something to import.
 */
export const PREVIEW_IMPORT_NOTHING_MESSAGE =
  'Nothing to import: this file creates and changes nothing, so there is nothing to approve.';

/**
 * An import of an attached file whose check found errors, on the card or again at the load: no row
 * was written (lot I3). Said as a check that failed, never as a refusal of the person or their rights.
 */
export const PREVIEW_IMPORT_CHECK_FAILED_MESSAGE =
  'The check of this file found errors, so nothing was imported. Correct the mapping or the file, then prepare the import again.';

/**
 * A card that met another budget operation of the workspace at its approval (a column copy, an
 * import, a change in bulk on the screen: the 409 `operation_running` of `budget-locks.ts`): nothing
 * was written and the card stays to approve.
 */
export const PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE =
  'Another budget operation was running for this workspace, so nothing was changed. Approve it again once it has finished.';

const FIXED_PREVIEW_ERRORS: Record<string, TranslatedTexts> = {
  ...INTERFACE_CHANGE_FIXED_ERRORS,
  // The list of a change in bulk changed between the card and its approval (`bulkListChanged`).
  [BULK_LIST_CHANGED_MESSAGE]: {
    fr: 'La liste a changé depuis le comptage : demandez une nouvelle carte à Kad.',
    de: 'Die Liste hat sich seit der Zählung geändert: Bitten Sie Kad um eine neue Karte.',
    es: 'La lista ha cambiado desde el recuento: pida a Kad una nueva tarjeta.',
  },
  [PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE]: {
    fr: "Une autre opération budgétaire était en cours dans cet espace : rien n'a été modifié. Approuvez de nouveau une fois qu'elle est terminée.",
    de: 'In diesem Arbeitsbereich lief ein anderer Budgetvorgang, daher wurde nichts geändert. Genehmigen Sie erneut, sobald er beendet ist.',
    es: 'Había otra operación presupuestaria en curso en este espacio, así que no se ha modificado nada. Vuelva a aprobar cuando haya terminado.',
  },
  [PREVIEW_IMPORT_CHECK_FAILED_MESSAGE]: {
    fr: "La vérification de ce fichier a trouvé des erreurs : rien n'a été importé. Corrigez la correspondance ou le fichier, puis préparez l'import de nouveau.",
    de: 'Die Prüfung dieser Datei hat Fehler gefunden, daher wurde nichts importiert. Korrigieren Sie die Zuordnung oder die Datei und bereiten Sie den Import erneut vor.',
    es: 'La comprobación de este archivo encontró errores, así que no se ha importado nada. Corrija la correspondencia o el archivo y vuelva a preparar la importación.',
  },
  [PREVIEW_IMPORT_NOTHING_MESSAGE]: {
    fr: "Rien à importer : ce fichier ne crée et ne modifie rien, il n'y a donc rien à approuver.",
    de: 'Nichts zu importieren: Diese Datei erstellt und ändert nichts, daher gibt es nichts zu genehmigen.',
    es: 'Nada que importar: este archivo no crea ni modifica nada, así que no hay nada que aprobar.',
  },
  [PREVIEW_EXPIRED_MESSAGE]: {
    fr: "L'aperçu a expiré avant l'approbation.",
    de: 'Die Vorschau ist vor der Genehmigung abgelaufen.',
    es: 'La vista previa caducó antes de la aprobación.',
  },
  [PREVIEW_DATA_BUSY_MESSAGE]: {
    fr: "Les données que cette modification écrit étaient occupées par une autre opération : rien n'a été modifié. Approuvez-la de nouveau dans un instant.",
    de: 'Die Daten, die diese Änderung schreibt, waren durch einen anderen Vorgang belegt. Es wurde nichts geändert. Genehmigen Sie sie gleich noch einmal.',
    es: 'Los datos que escribe este cambio estaban ocupados por otra operación, así que no se ha modificado nada. Vuelva a aprobarlo en un momento.',
  },
  [PREVIEW_ROADMAP_CHANGED_MESSAGE]: {
    fr: 'Cette simulation n’est plus valide. Aucune modification n’a été appliquée. Relancez la simulation avant de la valider.',
    de: 'Diese Simulation ist nicht mehr gültig. Es wurde nichts geändert. Führen Sie die Simulation vor der Freigabe erneut aus.',
    es: 'Esta simulación ya no es válida. No se ha aplicado ningún cambio. Repita la simulación antes de aprobarla.',
  },
  [PREVIEW_DOCUMENT_CHANGED_MESSAGE]: {
    fr: "Le document a changé entre-temps : rien n'a été modifié. Relancez la demande.",
    de: 'Das Dokument hat sich inzwischen geändert, daher wurde nichts geändert. Stellen Sie die Anfrage erneut.',
    es: 'El documento ha cambiado mientras tanto, así que no se ha modificado nada. Vuelva a hacer la solicitud.',
  },
  [PREVIEW_INCIDENT_REVIEW_LOCKED_MESSAGE]: {
    fr: "La revue de l'incident est en cours de modification par une autre personne : rien n'a été modifié. Réessayez quand cette modification sera enregistrée ou son verrou levé.",
    de: 'Die Vorfallprüfung wird gerade von einer anderen Person bearbeitet, daher wurde nichts geändert. Versuchen Sie es erneut, sobald diese Bearbeitung gespeichert oder ihre Sperre aufgehoben ist.',
    es: 'Otra persona está editando la revisión del incidente, así que no se ha modificado nada. Vuelva a intentarlo cuando se guarde esa edición o se libere su bloqueo.',
  },
};

/** A number as the person's language writes it (`5 002`, `5.002`, `5002`). */
function countText(language: AiTranslatedWriteLanguage, digits: string): string {
  return new Intl.NumberFormat(language).format(Number(digits));
}

const BULK_NARROWER_CARD: TranslatedTexts = {
  fr: 'demandez à Kad une nouvelle carte avec des filtres plus étroits.',
  de: 'Bitten Sie Kad um eine neue Karte mit engeren Filtern.',
  es: 'pida a Kad una nueva tarjeta con filtros más acotados.',
};

/**
 * The sentences the backend writes itself with a number in them: a change in bulk over the cap
 * at its approval (`bulkTooMany`). Fixed, as `FIXED_PREVIEW_ERRORS`, and in every language.
 */
const FIXED_PREVIEW_ERROR_PATTERNS: Array<{
  pattern: RegExp;
  render: (language: AiTranslatedWriteLanguage, match: RegExpMatchArray) => string;
}> = [
  {
    pattern: /^These filters reach (\d+) rows, more than (\d+) at once: narrow them\.$/,
    render: (language, match) => {
      const [rows, cap] = [countText(language, match[1]), countText(language, match[2])];
      if (language === 'fr') return `Ces filtres atteignent ${rows} lignes, plus de ${cap} à la fois : ${BULK_NARROWER_CARD.fr}`;
      if (language === 'de') return `Diese Filter erfassen ${rows} Zeilen, mehr als ${cap} auf einmal: ${BULK_NARROWER_CARD.de}`;
      return `Estos filtros alcanzan ${rows} filas, más de ${cap} a la vez: ${BULK_NARROWER_CARD.es}`;
    },
  },
  {
    pattern: /^At most (\d+) rows at once: narrow the filters\.$/,
    render: (language, match) => {
      const cap = countText(language, match[1]);
      if (language === 'fr') return `Au plus ${cap} lignes à la fois : ${BULK_NARROWER_CARD.fr}`;
      if (language === 'de') return `Höchstens ${cap} Zeilen auf einmal: ${BULK_NARROWER_CARD.de}`;
      return `Como máximo ${cap} filas a la vez: ${BULK_NARROWER_CARD.es}`;
    },
  },
];

/** Whether a preview error is one the backend writes itself (expired, data busy), in every language. */
export function isFixedPreviewError(message: string | null | undefined): boolean {
  return message != null && (Object.prototype.hasOwnProperty.call(FIXED_PREVIEW_ERRORS, message)
    || FIXED_PREVIEW_ERROR_PATTERNS.some((row) => row.pattern.test(message)));
}

/**
 * Screen words for the thing a drift or a missing record names (`Task`, `Budget line`, …).
 * A name that is not here is kept: it is a reference, a dimension name or a field label.
 * `es` carries its article, for "No se ha encontrado …".
 */
const PREVIEW_ERROR_THINGS: Record<string, { fr: string; de: string; es: string; plural?: boolean }> = {
  task: { fr: 'Tâche', de: 'Aufgabe', es: 'la tarea' },
  tasks: { fr: 'Tâches', de: 'Aufgaben', es: 'las tareas', plural: true },
  user: { fr: 'Utilisateur', de: 'Benutzer', es: 'el usuario' },
  users: { fr: 'Utilisateurs', de: 'Benutzer', es: 'los usuarios', plural: true },
  'current user': { fr: 'Utilisateur actuel', de: 'Aktueller Benutzer', es: 'el usuario actual' },
  'budget line': { fr: 'Ligne budgétaire', de: 'Budgetzeile', es: 'la línea presupuestaria' },
  'budget lines': { fr: 'Lignes budgétaires', de: 'Budgetzeilen', es: 'las líneas presupuestarias', plural: true },
  assignee: { fr: 'Responsable', de: 'Zuständige Person', es: 'el responsable' },
  version: { fr: 'Version', de: 'Version', es: 'la versión' },
  'financial version': { fr: 'Version budgétaire', de: 'Budgetversion', es: 'la versión presupuestaria' },
  document: { fr: 'Document', de: 'Dokument', es: 'el documento' },
  application: { fr: 'Application', de: 'Anwendung', es: 'la aplicación' },
  applications: { fr: 'Applications', de: 'Anwendungen', es: 'las aplicaciones', plural: true },
  asset: { fr: 'Actif', de: 'Asset', es: 'el activo' },
  assets: { fr: 'Actifs', de: 'Assets', es: 'los activos', plural: true },
  contract: { fr: 'Contrat', de: 'Vertrag', es: 'el contrato' },
  contracts: { fr: 'Contrats', de: 'Verträge', es: 'los contratos', plural: true },
  incident: { fr: 'Incident', de: 'Vorfall', es: 'el incidente' },
  incidents: { fr: 'Incidents', de: 'Vorfälle', es: 'los incidentes', plural: true },
  company: { fr: 'Société', de: 'Unternehmen', es: 'la empresa' },
  companies: { fr: 'Sociétés', de: 'Unternehmen', es: 'las empresas', plural: true },
  department: { fr: 'Département', de: 'Abteilung', es: 'el departamento' },
  departments: { fr: 'Départements', de: 'Abteilungen', es: 'los departamentos', plural: true },
  technology: { fr: 'Technologie', de: 'Technologie', es: 'la tecnología' },
  technologies: { fr: 'Technologies', de: 'Technologien', es: 'las tecnologías', plural: true },
  utility: { fr: 'Utilitaire', de: 'Dienstprogramm', es: 'la utilidad' },
  utilities: { fr: 'Utilitaires', de: 'Dienstprogramme', es: 'las utilidades', plural: true },
  contact: { fr: 'Contact', de: 'Kontakt', es: 'el contacto' },
  contacts: { fr: 'Contacts', de: 'Kontakte', es: 'los contactos', plural: true },
  link: { fr: 'Lien', de: 'Link', es: 'el enlace' },
  links: { fr: 'Liens', de: 'Links', es: 'los enlaces', plural: true },
  'sub-location': { fr: 'Sous-site', de: 'Unterstandort', es: 'la sub-ubicación' },
  'sub-locations': { fr: 'Sous-sites', de: 'Unterstandorte', es: 'las sub-ubicaciones', plural: true },
  record: { fr: 'Enregistrement', de: 'Eintrag', es: 'el registro' },
  project: { fr: 'Projet', de: 'Projekt', es: 'el proyecto' },
  projects: { fr: 'Projets', de: 'Projekte', es: 'los proyectos', plural: true },
  request: { fr: 'Demande', de: 'Anfrage', es: 'la solicitud' },
  requests: { fr: 'Demandes', de: 'Anfragen', es: 'las solicitudes', plural: true },
  location: { fr: 'Site', de: 'Standort', es: 'la ubicación' },
  locations: { fr: 'Sites', de: 'Standorte', es: 'las ubicaciones', plural: true },
  connection: { fr: 'Connexion', de: 'Verbindung', es: 'la conexión' },
  connections: { fr: 'Connexions', de: 'Verbindungen', es: 'las conexiones', plural: true },
  interface: { fr: 'Interface', de: 'Schnittstelle', es: 'la interfaz' },
  interfaces: { fr: 'Interfaces', de: 'Schnittstellen', es: 'las interfaces', plural: true },
  supplier: { fr: 'Fournisseur', de: 'Lieferant', es: 'el proveedor' },
  suppliers: { fr: 'Fournisseurs', de: 'Lieferanten', es: 'los proveedores', plural: true },
  account: { fr: 'Compte', de: 'Konto', es: 'la cuenta' },
  accounts: { fr: 'Comptes', de: 'Konten', es: 'las cuentas', plural: true },
  'chart of accounts': { fr: 'Plan comptable', de: 'Kontenplan', es: 'el plan de cuentas' },
  'charts of accounts': { fr: 'Plans comptables', de: 'Kontenpläne', es: 'los planes de cuentas', plural: true },
  'analytics category': { fr: 'Catégorie analytique', de: 'Analysekategorie', es: 'la categoría analítica' },
  'analytics categories': { fr: 'Catégories analytiques', de: 'Analysekategorien', es: 'las categorías analíticas', plural: true },
  'business process': { fr: 'Processus métier', de: 'Geschäftsprozess', es: 'el proceso de negocio' },
  'business processes': { fr: 'Processus métier', de: 'Geschäftsprozesse', es: 'los procesos de negocio', plural: true },
  'task type': { fr: 'Type de tâche', de: 'Aufgabentyp', es: 'el tipo de tarea' },
  'project phase': { fr: 'Phase du projet', de: 'Projektphase', es: 'la fase del proyecto' },
  owner: { fr: 'Responsable', de: 'Verantwortlicher', es: 'el responsable' },
  owners: { fr: 'Responsables', de: 'Verantwortliche', es: 'los responsables', plural: true },
  'support contacts': { fr: 'Contacts de support', de: 'Supportkontakte', es: 'los contactos de soporte', plural: true },
  'portfolio source': { fr: 'Source', de: 'Quelle', es: 'el origen' },
  'portfolio sources': { fr: 'Sources', de: 'Quellen', es: 'los orígenes', plural: true },
  'portfolio category': { fr: 'Catégorie', de: 'Kategorie', es: 'la categoría' },
  'portfolio categories': { fr: 'Catégories', de: 'Kategorien', es: 'las categorías', plural: true },
  'portfolio stream': { fr: 'Filière', de: 'Stream', es: 'la línea' },
  'portfolio streams': { fr: 'Filières', de: 'Streams', es: 'las líneas', plural: true },
  'cluster members': { fr: 'Membres du cluster', de: 'Cluster-Mitglieder', es: 'los miembros del clúster', plural: true },
  'asset assignments': { fr: "Affectations d'actifs", de: 'Asset-Zuordnungen', es: 'las asignaciones de activos', plural: true },
  'asset relations': { fr: 'Relations entre actifs', de: 'Asset-Beziehungen', es: 'las relaciones entre activos', plural: true },
  'internal contacts': { fr: 'Contacts internes', de: 'Interne Kontakte', es: 'los contactos internos', plural: true },
  'external contacts': { fr: 'Contacts externes', de: 'Externe Kontakte', es: 'los contactos externos', plural: true },
};

function previewErrorThing(subject: string) {
  return PREVIEW_ERROR_THINGS[subject.trim().toLowerCase()] ?? null;
}

/** The screen word when the subject is one, otherwise the subject as the message wrote it. */
function previewErrorSubject(language: AiTranslatedWriteLanguage, subject: string): string {
  const thing = previewErrorThing(subject);
  if (!thing) return subject;
  return language === 'es' ? thing.es : thing[language];
}

/** "X not found." A known thing uses the screen word; a reference or a name is kept. */
function missingRecordText(language: AiTranslatedWriteLanguage, subject: string, name?: string): string {
  const thing = previewErrorThing(subject);
  const quotedName = name ? quoted(language, name) : '';
  if (language === 'fr') {
    const word = thing?.fr ?? subject;
    const mark = thing?.plural ? 'introuvables' : 'introuvable';
    return quotedName ? `${word} ${quotedName} ${mark}.` : `${word} ${mark}.`;
  }
  if (language === 'de') {
    const word = thing?.de ?? subject;
    return quotedName ? `${word} ${quotedName} nicht gefunden.` : `${word} nicht gefunden.`;
  }
  const word = thing?.es ?? subject;
  const verb = thing?.plural ? 'han' : 'ha';
  return quotedName
    ? `No se ${verb} encontrado ${word} ${quotedName}.`
    : `No se ${verb} encontrado ${word}.`;
}

/**
 * "<subject> changed after the preview was created." A reference or a dimension name is kept at
 * the head. A known thing is named after the sentence in French and German, which then holds
 * whatever its gender and number; Spanish carries its article.
 */
function changedSincePreviewText(language: AiTranslatedWriteLanguage, subject: string): string {
  const thing = previewErrorThing(subject);
  if (language === 'fr') {
    return thing ? `Les données ont changé depuis l'aperçu : ${thing.fr}.` : `${subject} a changé depuis l'aperçu.`;
  }
  if (language === 'de') {
    return thing ? `Die Daten haben sich seit der Vorschau geändert: ${thing.de}.` : `${subject} hat sich seit der Vorschau geändert.`;
  }
  const word = thing ? capitalize(thing.es) : subject;
  return `${word} ha${thing?.plural ? 'n' : ''} cambiado desde la vista previa.`;
}

/**
 * "… of <ref> changed after the preview was created." The reference is kept as written.
 * Spanish names the noun with its article (`Los enlaces`, `Las versiones`).
 */
function changedOfText(
  language: AiTranslatedWriteLanguage,
  ref: string,
  words: TranslatedTexts,
): string {
  if (language === 'fr') return `Les ${words.fr} de ${ref} ont changé depuis l'aperçu.`;
  if (language === 'de') return `Die ${words.de} von ${ref} haben sich seit der Vorschau geändert.`;
  return `${words.es} de ${ref} han cambiado desde la vista previa.`;
}

/** A relation label in the sentence, with the screen word when it is a known thing. */
function relationLabel(language: AiTranslatedWriteLanguage, subject: string): string {
  const thing = previewErrorThing(subject);
  if (!thing) return subject;
  return language === 'es' ? capitalize(thing.es) : thing[language];
}

/** A relation's screen word, without the Spanish article, for a sentence that names it after a colon. */
function relationWord(language: AiTranslatedWriteLanguage, subject: string): string {
  const thing = previewErrorThing(subject);
  if (!thing) return subject;
  return language === 'es' ? capitalize(thing.es.replace(/^(?:el|la|los|las) /, '')) : thing[language];
}

const CHANGED_AFTER = String.raw` changed after the preview was created\.`;

/**
 * Drift since the preview, and a record gone at execution. Tried after the exact table.
 * These stay technical on the card (`isFixedPreviewError` does not see them): only the
 * detail is translated. The stored message stays the English sentence.
 */
/**
 * A shared deployment still used, refused on its deletion (`deploymentInUseRefusal`): its uses
 * counted, and what to remove first.
 */
function deploymentInUseText(language: AiTranslatedWriteLanguage, bindings: number, servers: number): string {
  const words = {
    fr: { binding: ["flux d'interface", "flux d'interface"], server: ['serveur', 'serveurs'], and: 'et' },
    de: { binding: ['Schnittstellenfluss', 'Schnittstellenflüsse'], server: ['Server', 'Server'], and: 'und' },
    es: { binding: ['flujo de interfaz', 'flujos de interfaz'], server: ['servidor', 'servidores'], and: 'y' },
  }[language];
  const counted = (total: number, [one, many]: string[]) => (total > 0 ? `${countText(language, String(total))} ${total > 1 ? many : one}` : null);
  const uses = [counted(bindings, words.binding), counted(servers, words.server)].filter(Boolean).join(` ${words.and} `);
  switch (language) {
    case 'fr': return `Ce déploiement partagé est encore utilisé par ${uses}. Retirez d'abord ses serveurs (onglet Déploiements de l'application) et ses flux (onglet Instances de chaque interface), puis supprimez-le. Rien n'a été supprimé.`;
    case 'de': return `Diese gemeinsame Bereitstellung wird noch verwendet: ${uses}. Entfernen Sie zuerst ihre Server (Registerkarte Bereitstellungen der Anwendung) und ihre Flüsse (Registerkarte Instanzen jeder Schnittstelle) und löschen Sie sie dann. Es wurde nichts gelöscht.`;
    case 'es': return `Este despliegue compartido todavía se usa: ${uses}. Retire primero sus servidores (pestaña Despliegues de la aplicación) y sus flujos (pestaña Instancias de cada interfaz) y luego elimínelo. No se ha eliminado nada.`;
  }
}

const PREVIEW_ERROR_PATTERNS: Array<{
  pattern: RegExp;
  render: (language: AiTranslatedWriteLanguage, match: RegExpMatchArray) => string;
}> = [
  {
    pattern: /^This shared deployment is still used by (?:(\d+) interface (?:leg|flow)s?)?(?: and )?(?:(\d+) server assignments?)?\. Remove its servers /,
    render: (language, match) => deploymentInUseText(language, Number(match[1] ?? 0), Number(match[2] ?? 0)),
  },
  {
    pattern: new RegExp(`^Links of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], { fr: 'liens', de: 'Verknüpfungen', es: 'Los enlaces' }),
  },
  {
    pattern: new RegExp(`^Links on (.+)${CHANGED_AFTER}$`),
    render: (language, match) => (language === 'fr'
      ? `Les liens sur ${match[1]} ont changé depuis l'aperçu.`
      : language === 'de'
        ? `Die Verknüpfungen an ${match[1]} haben sich seit der Vorschau geändert.`
        : `Los enlaces en ${match[1]} han cambiado desde la vista previa.`),
  },
  {
    pattern: new RegExp(`^Web links of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], { fr: 'liens web', de: 'Weblinks', es: 'Los enlaces web' }),
  },
  {
    pattern: new RegExp(`^Vulnerability alerts of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => (language === 'fr'
      ? `Les alertes de vulnérabilité de ${match[1]} ont changé depuis l'aperçu.`
      : language === 'de'
        ? `Die Sicherheitswarnungen von ${match[1]} haben sich seit der Vorschau geändert.`
        : `Las alertas de vulnerabilidades de ${match[1]} han cambiado desde la vista previa.`),
  },
  {
    pattern: new RegExp(`^Versions of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], { fr: 'versions', de: 'Versionen', es: 'Las versiones' }),
  },
  {
    pattern: new RegExp(`^People of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], { fr: 'personnes', de: 'Personen', es: 'Las personas' }),
  },
  {
    pattern: new RegExp(`^Owners of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], { fr: 'responsables', de: 'Verantwortlichen', es: 'Los responsables' }),
  },
  {
    pattern: new RegExp(`^Support contacts of (.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedOfText(language, match[1], {
      fr: 'contacts de support',
      de: 'Supportkontakte',
      es: 'Los contactos de soporte',
    }),
  },
  {
    pattern: new RegExp(`^Technology "(.*)"${CHANGED_AFTER}$`),
    render: (language, match) => (language === 'fr'
      ? `La technologie ${quoted(language, match[1])} a changé depuis l'aperçu.`
      : language === 'de'
        ? `Die Technologie ${quoted(language, match[1])} hat sich seit der Vorschau geändert.`
        : `La tecnología ${quoted(language, match[1])} ha cambiado desde la vista previa.`),
  },
  {
    pattern: new RegExp(`^Document (.+) relations${CHANGED_AFTER}$`),
    render: (language, match) => {
      const thing = previewErrorSubject(language, match[1]);
      if (language === 'fr') return `Les relations du document (${thing}) ont changé depuis l'aperçu.`;
      if (language === 'de') return `Die Dokumentbeziehungen (${thing}) haben sich seit der Vorschau geändert.`;
      return `Las relaciones del documento (${thing}) han cambiado desde la vista previa.`;
    },
  },
  {
    pattern: new RegExp(`^(.+) metrics for (.+)${CHANGED_AFTER}$`),
    render: (language, match) => {
      const year = match[2] === 'the selected year'
        ? { fr: "l'année sélectionnée", de: 'das ausgewählte Jahr', es: 'el año seleccionado' }[language]
        : match[2];
      const thing = previewErrorSubject(language, match[1]);
      if (language === 'fr') return `Les indicateurs (${thing}) pour ${year} ont changé depuis l'aperçu.`;
      if (language === 'de') return `Die Kennzahlen (${thing}) für ${year} haben sich seit der Vorschau geändert.`;
      return `Los indicadores (${thing}) para ${year} han cambiado desde la vista previa.`;
    },
  },
  {
    pattern: /^Document changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Le document a changé depuis l'aperçu."
      : language === 'de'
        ? 'Das Dokument hat sich seit der Vorschau geändert.'
        : 'El documento ha cambiado desde la vista previa.'),
  },
  {
    pattern: /^Task status changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Le statut de la tâche a changé depuis l'aperçu."
      : language === 'de'
        ? 'Der Aufgabenstatus hat sich seit der Vorschau geändert.'
        : 'El estado de la tarea ha cambiado desde la vista previa.'),
  },
  {
    pattern: /^Task assignee changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Le responsable de la tâche a changé depuis l'aperçu."
      : language === 'de'
        ? 'Der Zuständige der Aufgabe hat sich seit der Vorschau geändert.'
        : 'El responsable de la tarea ha cambiado desde la vista previa.'),
  },
  {
    pattern: /^The vulnerability rows changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Les lignes de vulnérabilités ont changé depuis l'aperçu."
      : language === 'de'
        ? 'Die Schwachstellenzeilen haben sich seit der Vorschau geändert.'
        : 'Las filas de vulnerabilidades han cambiado desde la vista previa.'),
  },
  {
    pattern: /^Financial amounts changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Les montants financiers ont changé depuis l'aperçu."
      : language === 'de'
        ? 'Die Finanzbeträge haben sich seit der Vorschau geändert.'
        : 'Los importes financieros han cambiado desde la vista previa.'),
  },
  {
    pattern: /^Financial allocations changed after the preview was created\.$/,
    render: (language) => (language === 'fr'
      ? "Les ventilations ont changé depuis l'aperçu."
      : language === 'de'
        ? 'Die Zuordnungen haben sich seit der Vorschau geändert.'
        : 'Las asignaciones han cambiado desde la vista previa.'),
  },
  // The relation cards (`ai-relation-mutation-support.service.ts`): the relation is named after the
  // sentence, which then holds whatever its gender and number.
  {
    pattern: new RegExp(`^The (.+) relation${CHANGED_AFTER}$`),
    render: (language, match) => {
      const word = relationWord(language, match[1]);
      if (language === 'fr') return `Cette relation a changé depuis l'aperçu : ${word}.`;
      if (language === 'de') return `Diese Beziehung hat sich seit der Vorschau geändert: ${word}.`;
      return `Esta relación ha cambiado desde la vista previa: ${word}.`;
    },
  },
  {
    pattern: /^(.+) could not be changed: nothing was written\.$/,
    render: (language, match) => {
      const word = relationWord(language, match[1]);
      if (language === 'fr') return `Cette relation n'a pas été modifiée, rien n'a été écrit : ${word}.`;
      if (language === 'de') return `Diese Beziehung wurde nicht geändert, nichts wurde geschrieben: ${word}.`;
      return `Esta relación no se ha modificado, no se ha escrito nada: ${word}.`;
    },
  },
  {
    pattern: /^(.+): the record was not found\.$/,
    render: (language, match) => {
      const word = relationWord(language, match[1]);
      if (language === 'fr') return `${word} : la fiche est introuvable.`;
      if (language === 'de') return `${word}: der Eintrag wurde nicht gefunden.`;
      return `${word}: no se ha encontrado el registro.`;
    },
  },
  {
    pattern: new RegExp(`^(.+)${CHANGED_AFTER}$`),
    render: (language, match) => changedSincePreviewText(language, match[1]),
  },
  {
    pattern: /^No (.+?) found matching "(.*)"\.$/,
    render: (language, match) => missingRecordText(language, match[1], match[2]),
  },
  {
    pattern: /^(.+?) "(.*)" not found\.?$/,
    render: (language, match) => missingRecordText(language, match[1], match[2]),
  },
  {
    pattern: /^(.+): the line was not found\.$/,
    render: (language, match) => {
      const label = relationLabel(language, match[1]);
      if (language === 'fr') return `${label} : la ligne est introuvable.`;
      if (language === 'de') return `${label}: die Zeile wurde nicht gefunden.`;
      return `${label}: no se ha encontrado la línea.`;
    },
  },
  {
    pattern: /^(.+): the asset was not found\.$/,
    render: (language, match) => {
      const label = relationLabel(language, match[1]);
      if (language === 'fr') return `${label} : l'actif est introuvable.`;
      if (language === 'de') return `${label}: das Asset wurde nicht gefunden.`;
      return `${label}: no se ha encontrado el activo.`;
    },
  },
  {
    pattern: /^(.+) not found\.?$/,
    render: (language, match) => missingRecordText(language, match[1]),
  },
];

/**
 * A preview error in the person's language. Exact sentences first, then the drift and
 * missing-record patterns. English, and any other sentence, is returned as stored.
 */
export function previewErrorText(language: AiWriteLanguage, message: string | null | undefined): string | null {
  if (message == null) return null;
  if (language === 'en') return message;
  const fixed = FIXED_PREVIEW_ERRORS[message]?.[language];
  if (fixed) return fixed;
  for (const row of [...FIXED_PREVIEW_ERROR_PATTERNS, ...PREVIEW_ERROR_PATTERNS]) {
    const match = row.pattern.exec(message);
    if (match) return row.render(language, match);
  }
  return message;
}

/** The messages of a preview result when its summary is empty, by status. */
const RESULT_FALLBACKS: Record<'executed' | 'rejected' | 'failed' | 'expired' | 'other', Texts> = {
  executed: {
    en: 'The approved change has been executed.',
    fr: 'La modification approuvée a été appliquée.',
    de: 'Die genehmigte Änderung wurde angewendet.',
    es: 'Se ha aplicado el cambio aprobado.',
  },
  rejected: {
    en: 'The preview was rejected.',
    fr: "L'aperçu a été rejeté.",
    de: 'Die Vorschau wurde abgelehnt.',
    es: 'Se ha rechazado la vista previa.',
  },
  failed: {
    en: 'The approved change failed.',
    fr: "La modification approuvée n'a pas pu être appliquée.",
    de: 'Die genehmigte Änderung ist fehlgeschlagen.',
    es: 'No se ha podido aplicar el cambio aprobado.',
  },
  expired: {
    en: 'The preview expired before approval.',
    fr: "L'aperçu a expiré avant l'approbation.",
    de: 'Die Vorschau ist vor der Genehmigung abgelaufen.',
    es: 'La vista previa caducó antes de la aprobación.',
  },
  other: {
    en: 'The backend processed the preview action.',
    fr: "L'action sur l'aperçu a été traitée.",
    de: 'Die Aktion zur Vorschau wurde verarbeitet.',
    es: 'Se ha procesado la acción sobre la vista previa.',
  },
};

export function previewResultFallbackText(
  language: AiWriteLanguage,
  status: 'executed' | 'rejected' | 'failed' | 'expired' | 'other',
): string {
  return RESULT_FALLBACKS[status][language];
}

/** "Error: …" after a result whose change failed. */
export function previewErrorLine(language: AiWriteLanguage, message: string): string {
  return `${{ en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' }[language]}${language === 'fr' ? ' : ' : ': '}${message}`;
}

/** The first line of the message after several previews were approved or rejected at once. */
export function previewBatchText(
  language: AiWriteLanguage,
  counts: { applied: number; rejected: number; failed: number; expired: number; unchanged: number },
): string {
  const words: Record<keyof typeof counts, Texts> = {
    applied: { en: 'applied', fr: 'appliqués', de: 'angewendet', es: 'aplicadas' },
    rejected: { en: 'rejected', fr: 'rejetés', de: 'abgelehnt', es: 'rechazadas' },
    failed: { en: 'failed', fr: 'en échec', de: 'fehlgeschlagen', es: 'fallidas' },
    expired: { en: 'expired', fr: 'expirés', de: 'abgelaufen', es: 'caducadas' },
    unchanged: { en: 'unchanged', fr: 'inchangés', de: 'unverändert', es: 'sin cambios' },
  };
  const keys = (Object.keys(words) as Array<keyof typeof counts>).filter((key) => counts[key] > 0);
  if (language === 'en') {
    const parts = keys.map((key) => `${counts[key]} ${words[key].en}`);
    return parts.length > 0 ? `Preview batch completed: ${parts.join(', ')}.` : 'Preview batch completed.';
  }
  const head: TranslatedTexts = { fr: 'Aperçus traités', de: 'Vorschauen verarbeitet', es: 'Vistas previas procesadas' };
  if (keys.length === 0) return `${head[language]}.`;
  const colon = language === 'fr' ? ' : ' : ': ';
  return `${head[language]} (${keys.map((key) => `${words[key][language]}${colon}${counts[key]}`).join(', ')}).`;
}

export const previewBatchDetailText = {
  failuresHeading: (language: AiWriteLanguage) => ({ en: 'Failures:', fr: 'Échecs :', de: 'Fehler:', es: 'Errores:' }[language]),
  moreFailures: (language: AiWriteLanguage, count: number) => (language === 'en'
    ? `${count} more failed previews.`
    : labelled(language, { fr: 'Autres échecs', de: 'Weitere Fehler', es: 'Otros errores' }[language], count)),
  noErrorDetail: (language: AiWriteLanguage) => ({
    en: 'No error detail was returned.',
    fr: "Aucun détail d'erreur n'a été renvoyé.",
    de: 'Es wurden keine Fehlerdetails zurückgegeben.',
    es: 'No se ha devuelto ningún detalle del error.',
  }[language]),
};

/** The line announcing previews a plan prepared after an approval, then "N more." */
export const followUpPreviewText = {
  heading: (language: AiWriteLanguage, count: number) => (language === 'en'
    ? `${count} dependent preview${count > 1 ? 's are' : ' is'} now prepared and waiting for explicit approval.`
    : labelled(language, {
      fr: 'Aperçus dépendants prêts, en attente de votre approbation',
      de: 'Abhängige Vorschauen bereit, die auf Ihre Genehmigung warten',
      es: 'Vistas previas dependientes listas, a la espera de su aprobación',
    }[language], count)),
  more: (language: AiWriteLanguage, count: number) => (language === 'en'
    ? `${count} more.`
    : labelled(language, { fr: 'Autres', de: 'Weitere', es: 'Otras' }[language], count)),
};

/**
 * The sentence of a refusal the load of an approved import gives when the data changed since the
 * card's check (lot I2 of 26.11.9), in the four languages: the words of the card
 * (`frontend/src/locales/<lang>/errors.json`), which `ai-import-card-texts.spec.ts` compares.
 * `{{name}}` takes the refusal's value of that name.
 */
export const IMPORT_LOAD_REFUSALS: Record<string, Texts> = {
  BUDGET_FILE_LOOKALIKE_CHANGED: {
    en: '{{ref}} changed since the check.',
    fr: '{{ref}} a changé depuis la vérification.',
    de: '{{ref}} wurde seit der Prüfung geändert.',
    es: '{{ref}} ha cambiado desde la comprobación.',
  },
  // An applications import (lot I3 of 26.11.9, T-I3l): a row whose situation changed since the check.
  CSV_LOOKALIKE_CHANGED: {
    en: '{{ref}} changed since the check.',
    fr: '{{ref}} a changé depuis la vérification.',
    de: '{{ref}} wurde seit der Prüfung geändert.',
    es: '{{ref}} ha cambiado desde la comprobación.',
  },
  CSV_LOOKALIKE_GONE: {
    en: 'The application chosen at the check no longer exists.',
    fr: "L'application choisie à la vérification n'existe plus.",
    de: 'Die bei der Prüfung gewählte Anwendung existiert nicht mehr.',
    es: 'La aplicación elegida en la comprobación ya no existe.',
  },
  // Any import of the shared service (lot I6 of 26.11.9, pass G): a record deleted while the load ran.
  CSV_RECORD_DELETED: {
    en: 'This record was deleted during the import.',
    fr: "Cette fiche a été supprimée pendant l'import.",
    de: 'Dieser Datensatz wurde während des Imports gelöscht.',
    es: 'Este registro se eliminó durante la importación.',
  },
  CSV_LOOKALIKE_NAME_FOUND: {
    en: '{{ref}} took this name after the check.',
    fr: '{{ref}} a pris ce nom après la vérification.',
    de: '{{ref}} hat diesen Namen nach der Prüfung erhalten.',
    es: '{{ref}} tomó este nombre después de la comprobación.',
  },
  CSV_LOOKALIKE_NEW: {
    en: 'The row looks like {{ref}} since the check.',
    fr: 'La ligne ressemble à {{ref}} depuis la vérification.',
    de: 'Die Zeile ähnelt seit der Prüfung {{ref}}.',
    es: 'La fila se parece a {{ref}} desde la comprobación.',
  },
};

const REFUSED_ROW_TEXTS = {
  line: { en: 'Line', fr: 'Ligne', de: 'Zeile', es: 'Fila' } as Texts,
  /** A refusal without a sentence here: the card gives it. */
  refused: {
    en: 'refused, the card gives the reason.',
    fr: 'refusée, la carte en donne la raison.',
    de: 'abgelehnt, die Karte nennt den Grund.',
    es: 'rechazada, la tarjeta indica el motivo.',
  } as Texts,
  more: {
    en: '{{count}} more rows refused, listed on the card.',
    fr: '{{count}} autres lignes refusées, listées sur la carte.',
    de: '{{count}} weitere abgelehnte Zeilen, auf der Karte aufgeführt.',
    es: '{{count}} filas rechazadas más, indicadas en la tarjeta.',
  } as Texts,
};

/** The rows of a refused load named in its sentence; the card lists the others. */
const REFUSED_ROWS_SHOWN = 10;

/**
 * The rows the load of an approved import refused, one sentence each, in the person's language (lot
 * I2 of 26.11.9): `Ligne 5 : BL-67 a changé depuis la vérification.` The failed card's summary
 * carries it, so the message after the approval says it and the model reads it back. A column is
 * named by its title on the card (`titles`), never by its code.
 */
export function importRefusalText(
  language: AiWriteLanguage,
  result: { report: { kind: 'rows'; errors: Array<{ row: number; column?: string; code?: string; params?: Record<string, string | number> }> } | { kind: 'budget_file'; file: Record<string, unknown> | null } },
  titles: ReadonlyMap<string, string>,
): string {
  type Refusal = { line: number; column?: string | null; code?: string | null; params?: Record<string, unknown> | null };
  const refusals: Refusal[] = result.report.kind === 'rows'
    ? result.report.errors.map((error) => ({ line: error.row, column: error.column, code: error.code, params: error.params }))
    : ((result.report.file?.errors as Refusal[] | undefined) ?? []);
  const colon = language === 'fr' ? ' : ' : ': ';
  const rows = refusals.filter((refusal) => refusal.line > 0);
  const sentences = rows.slice(0, REFUSED_ROWS_SHOWN).map((refusal) => {
    const column = refusal.column ? titles.get(refusal.column) : undefined;
    const where = `${REFUSED_ROW_TEXTS.line[language]} ${refusal.line}${column ? ` (${column})` : ''}`;
    const sentence = refusal.code ? IMPORT_LOAD_REFUSALS[refusal.code]?.[language] : undefined;
    const said = sentence
      ? sentence.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(refusal.params?.[name] ?? ''))
      : REFUSED_ROW_TEXTS.refused[language];
    return `${where}${colon}${said}`;
  });
  if (rows.length > REFUSED_ROWS_SHOWN) {
    sentences.push(REFUSED_ROW_TEXTS.more[language].replace('{{count}}', String(rows.length - REFUSED_ROWS_SHOWN)));
  }
  return sentences.join(' ');
}
