import { renderHook } from '@testing-library/react';
import { afterAll, describe, expect, it } from 'vitest';
import i18n from '../../../i18n';
import { useRelativeTime } from './useRelativeTime';

const ago = (minutes: number) => Date.now() - minutes * 60_000;

describe('useRelativeTime', () => {
  afterAll(async () => { await i18n.changeLanguage('en'); });

  it.each([
    ['en', 'Requested just now', 'Requested 3m ago', 'Requested 24 Dec'],
    ['fr', "Demandé : à l'instant", 'Demandé : il y a 3min', 'Demandé : 24 Dec'],
    ['de', 'Angefordert: gerade eben', 'Angefordert: vor 3min', 'Angefordert: 24 Dec'],
    ['es', 'Solicitado: ahora mismo', 'Solicitado: hace 3min', 'Solicitado: 24 Dec'],
  ])('reads as a sentence in %s, and keeps its capital alone', async (language, now, minutes, date) => {
    await i18n.changeLanguage(language);
    const { result } = renderHook(() => ({ alone: useRelativeTime(), within: useRelativeTime({ inSentence: true }) }));
    const requested = (value: number) => i18n.t('common:dashboard.tiles.requestedAgo', { time: result.current.within(value, () => '24 Dec') }).replace(/\u00a0|\u202f/g, ' ');
    expect([requested(ago(0)), requested(ago(3)), requested(ago(20_000))]).toEqual([now, minutes, date]);
    expect(result.current.alone(ago(0), () => '')).toMatch(/^\p{Lu}/u);
  });
});
