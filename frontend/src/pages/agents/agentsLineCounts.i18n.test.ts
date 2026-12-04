import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import deAgents from '../../locales/de/agents.json';
import enAgents from '../../locales/en/agents.json';
import esAgents from '../../locales/es/agents.json';
import frAgents from '../../locales/fr/agents.json';

// Issue #1920: the line counts of the shared context page and of an agent's settings agree with the
// number in every language ("1 line", "2 lines").
const instance = i18next.createInstance();
void instance.init({
  lng: 'en',
  resources: {
    en: { agents: enAgents },
    fr: { agents: frAgents },
    de: { agents: deAgents },
    es: { agents: esAgents },
  },
  defaultNS: 'agents',
  interpolation: { escapeValue: false },
  initImmediate: false,
});

const t = (lng: string, key: string, count: number) => instance.getFixedT(lng, 'agents')(key, { count });

const expected: Record<string, Record<string, [string, string]>> = {
  en: {
    'sharedContext.lineCount': ['1 line', '2 lines'],
    'settings.sharedContextClamped': [
      '1 line of shared context is not being sent to the model.',
      '2 lines of shared context are not being sent to the model.',
    ],
    'settings.instructionsClamped': [
      '1 instruction line is not being sent to the model.',
      '2 instruction lines are not being sent to the model.',
    ],
    'settings.sharedContextTruncated': [
      '1 shared-context line reaches the model shortened (500-character limit per line).',
      '2 shared-context lines reach the model shortened (500-character limit per line).',
    ],
  },
  fr: {
    'sharedContext.lineCount': ['1 ligne', '2 lignes'],
    'settings.sharedContextClamped': [
      "1 ligne de contexte partagé n'est pas envoyée au modèle.",
      '2 lignes de contexte partagé ne sont pas envoyées au modèle.',
    ],
    'settings.instructionsClamped': [
      "1 ligne d'instructions n'est pas envoyée au modèle.",
      "2 lignes d'instructions ne sont pas envoyées au modèle.",
    ],
    'settings.sharedContextTruncated': [
      '1 ligne de contexte partagé arrive raccourcie au modèle (limite de 500 caractères par ligne).',
      '2 lignes de contexte partagé arrivent raccourcies au modèle (limite de 500 caractères par ligne).',
    ],
  },
  de: {
    'sharedContext.lineCount': ['1 Zeile', '2 Zeilen'],
    'settings.sharedContextClamped': [
      '1 Zeile gemeinsamen Kontexts wird nicht an das Modell gesendet.',
      '2 Zeilen gemeinsamen Kontexts werden nicht an das Modell gesendet.',
    ],
    'settings.instructionsClamped': [
      '1 Anweisungszeile wird nicht an das Modell gesendet.',
      '2 Anweisungszeilen werden nicht an das Modell gesendet.',
    ],
    'settings.sharedContextTruncated': [
      '1 Zeile des geteilten Kontexts erreicht das Modell gekürzt (Limit von 500 Zeichen pro Zeile).',
      '2 Zeilen des geteilten Kontexts erreichen das Modell gekürzt (Limit von 500 Zeichen pro Zeile).',
    ],
  },
  es: {
    'sharedContext.lineCount': ['1 línea', '2 líneas'],
    'settings.sharedContextClamped': [
      '1 línea de contexto compartido no se envía al modelo.',
      '2 líneas de contexto compartido no se envían al modelo.',
    ],
    'settings.instructionsClamped': [
      '1 línea de instrucciones no se envía al modelo.',
      '2 líneas de instrucciones no se envían al modelo.',
    ],
    'settings.sharedContextTruncated': [
      '1 línea de contexto compartido llega recortada al modelo (límite de 500 caracteres por línea).',
      '2 líneas de contexto compartido llegan recortadas al modelo (límite de 500 caracteres por línea).',
    ],
  },
};

describe('agents line counts', () => {
  for (const [lng, keys] of Object.entries(expected)) {
    for (const [key, [one, other]] of Object.entries(keys)) {
      it(`${lng} ${key} agrees with the number`, () => {
        expect(t(lng, key, 1)).toBe(one);
        expect(t(lng, key, 2)).toBe(other);
      });
    }
  }
});
