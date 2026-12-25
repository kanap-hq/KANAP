import { describe, expect, it } from 'vitest';

// The words of the interface model: an application runs as deployments, and an interface is made of
// flows (flow, flux, Fluss, flujo). "Application instance", "interface segment" and "leg" must not come back.
const bundles = import.meta.glob<Record<string, unknown>>('./{en,fr,de,es}/*.json', { import: 'default', eager: true });
const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
type Language = (typeof LANGUAGES)[number];

function strings(tree: unknown, path: string[] = []): Array<[string, string]> {
  if (typeof tree === 'string') return [[path.join('.'), tree]];
  if (!tree || typeof tree !== 'object') return [];
  return Object.entries(tree as Record<string, unknown>).flatMap(([key, child]) => strings(child, [...path, key]));
}

function valuesOf(language: Language): Array<[string, string]> {
  return Object.entries(bundles)
    .filter(([file]) => file.startsWith(`./${language}/`))
    .flatMap(([file, bundle]) => strings(bundle).map(([key, text]): [string, string] => [`${file.slice(5, -5)}:${key}`, text]));
}

// Compound and prepositional forms ("instance of the application", "Instanz der Anwendung").
const APPLICATION_INSTANCE: Record<Language, RegExp> = {
  en: /\b(application|app) instances?\b|\binstances? of (the |an? |this |its )?(applications?|apps?)\b/i,
  fr: /\binstances? (d['’]|de l['’]|des |d['’]une |de cette )applications?\b/i,
  de: /anwendungsinstanz|\binstanz(en)? (der|einer|dieser|ihrer) anwendung/i,
  es: /\binstancias? de (la |las |una |esta )?aplicaci[oó]n(es)?\b/i,
};

// Any segment: an interface has flows. German compounds included ("Schnittstellensegment").
const SEGMENT: Record<Language, RegExp> = {
  en: /\bsegments?\b/i,
  fr: /\bsegments?\b/i,
  de: /segment/i,
  es: /\bsegmentos?\b/i,
};

// Segments that are not part of an interface: a network segment.
const SEGMENT_EXCEPTIONS = [
  'admin:auditLogs.fields.networkSegments',
  'it:pages.connectionMap.networkSegment',
];

// The former word for a flow. Placeholders ({{leg}}) and column names (leg_type) are not texts.
// German "Abschnitt" is also a section of a page: only its interface compounds and pairs are refused.
const LEG: Record<Language, RegExp> = {
  en: /(?<!\{)\blegs?\b(?!\})/i,
  fr: /tron[cç]on/i,
  de: /(schnittstellen|instanz|verbindungs)abschnitt|\{\{(count|index|environment)\}\} abschnitt|^abschnitte?$/i,
  es: /\btramos?\b/i,
};

// The interface file's own row type, which the reader types as it is.
const LEG_EXCEPTIONS = ['errors:INTERFACE_FILE_ROW_TYPE_INVALID'];

describe('interface model vocabulary', () => {
  it.each(LANGUAGES)('%s: a deployment is never called an application instance', (language) => {
    const found = valuesOf(language).filter(([, text]) => APPLICATION_INSTANCE[language].test(text)).map(([key]) => key);
    expect(found).toEqual([]);
  });

  it.each(LANGUAGES)('%s: an interface flow is never called a segment', (language) => {
    const found = valuesOf(language)
      .filter(([key, text]) => SEGMENT[language].test(text) && !SEGMENT_EXCEPTIONS.includes(key))
      .map(([key]) => key);
    expect(found).toEqual([]);
  });

  it.each(LANGUAGES)('%s: a flow is never called a leg', (language) => {
    const found = valuesOf(language)
      .filter(([key, text]) => LEG[language].test(text) && !LEG_EXCEPTIONS.includes(key))
      .map(([key]) => key);
    expect(found).toEqual([]);
  });

  it('each exception still names a segment in some language', () => {
    const stale = SEGMENT_EXCEPTIONS.filter((key) => !LANGUAGES.some((language) =>
      valuesOf(language).some(([found, text]) => found === key && SEGMENT[language].test(text))));
    expect(stale).toEqual([]);
  });
});
