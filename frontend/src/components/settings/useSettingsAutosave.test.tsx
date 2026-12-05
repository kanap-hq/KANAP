import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key };
  return { useTranslation: () => translation };
});
const confirm = vi.fn(async (_options: unknown) => true);
vi.mock('../design', () => ({ useKanapDialogs: () => ({ confirm }) }));

import { SETTINGS_NOTHING_SAVED, useSettingsAutosave, type SettingsAutosave, type SettingsAutosaveOptions } from './useSettingsAutosave';
import { confirmLeave } from '../../hooks/leaveGuard';
import { createAutosaveQueue, createAutosaveRegistry } from '../../hooks/useAutosave';

let current: SettingsAutosave;
function Probe({ options }: { options?: SettingsAutosaveOptions }) {
  current = useSettingsAutosave(options);
  return <span data-testid="status">{current.status}</span>;
}

const busy = Object.assign(new Error('busy'), { response: { status: 503, data: { code: 'busy' } } });
const refused = Object.assign(new Error('Bad Request'), { response: { status: 400, data: { message: 'No.' } } });

describe('useSettingsAutosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    confirm.mockClear();
    confirm.mockResolvedValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const flushPromises = async () => {
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
  };

  it('sends a choice at once, says Saving then Saved, then rests', async () => {
    const save = vi.fn(async () => undefined);
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('mode', save));
    await flushPromises();
    expect(save).toHaveBeenCalledTimes(1);
    expect(getByTestId('status').textContent).toBe('saved');
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(getByTestId('status').textContent).toBe('idle');
  });

  it('never says Saved after a run whose saves stored nothing', async () => {
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('mode', async () => SETTINGS_NOTHING_SAVED));
    await flushPromises();
    expect(getByTestId('status').textContent).toBe('idle');
    act(() => current.choose('mode', async () => undefined));
    await flushPromises();
    expect(getByTestId('status').textContent).toBe('saved');
  });

  it('sends a text 700 ms after the last key, once, with the last value', async () => {
    const save = vi.fn(async (_value: string) => undefined);
    const { getByTestId } = render(<Probe />);
    act(() => current.type('name', () => save('A')));
    await act(async () => { vi.advanceTimersByTime(400); });
    act(() => current.type('name', () => save('A1')));
    expect(getByTestId('status').textContent).toBe('pending');
    await act(async () => { vi.advanceTimersByTime(699); });
    expect(save).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    await flushPromises();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('A1');
  });

  it('sends a text when the field loses the focus, without waiting', async () => {
    const save = vi.fn(async () => undefined);
    render(<Probe />);
    act(() => current.type('name', save));
    act(() => current.commit());
    await flushPromises();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('never sends a value the page refuses: what waited for the field is dropped', async () => {
    const save = vi.fn(async () => undefined);
    const { getByTestId } = render(<Probe />);
    act(() => current.type('name', save));
    act(() => current.type('name', null));
    await act(async () => { vi.advanceTimersByTime(2000); });
    await flushPromises();
    expect(save).not.toHaveBeenCalled();
    expect(getByTestId('status').textContent).toBe('idle');
    expect(current.isBusy()).toBe(false);
  });

  it('keeps the save of another field when one field is refused', async () => {
    const other = vi.fn(async () => undefined);
    render(<Probe />);
    act(() => current.type('first', other));
    act(() => current.type('second', null));
    act(() => current.commit());
    await flushPromises();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('gives the server refusal to the page, by field, and drops the save', async () => {
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('mode', async () => { throw refused; }));
    await flushPromises();
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.errorOf?.('mode')).toBe(refused);
    expect(current.error).toBeNull();
    expect(current.isBusy()).toBe(false);
  });

  it('sends both waiting fields when the server refuses the first one', async () => {
    const first = vi.fn(async () => { throw refused; });
    const second = vi.fn(async () => undefined);
    const { getByTestId } = render(<Probe />);
    act(() => current.type('first', first));
    act(() => current.type('second', second));
    act(() => current.commit());
    await flushPromises();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.errorOf?.('first')).toBe(refused);
    expect(current.errorOf?.('second') ?? null).toBeNull();
  });

  it('sends the third field when the server refuses the second one, both sent while the first was on its way', async () => {
    let releaseFirst: () => void = () => undefined;
    const first = vi.fn(() => new Promise<void>((resolve) => { releaseFirst = resolve; }));
    const second = vi.fn(async () => { throw refused; });
    const third = vi.fn(async () => undefined);
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('first', first));
    await flushPromises();
    act(() => current.choose('second', second));
    act(() => current.choose('third', third));
    await act(async () => { releaseFirst(); });
    await flushPromises();
    expect(second).toHaveBeenCalledTimes(1);
    expect(third).toHaveBeenCalledTimes(1);
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.errorOf?.('second')).toBe(refused);
    expect(current.errorOf?.('third') ?? null).toBeNull();
    expect(current.isBusy()).toBe(false);
  });

  it('sends again a field the busy server put off, when another field of the same run is refused', async () => {
    let calls = 0;
    const later = vi.fn(async () => { calls += 1; if (calls === 1) throw busy; });
    const refusedField = vi.fn(async () => { throw refused; });
    const { getByTestId } = render(<Probe />);
    act(() => current.type('later', later));
    act(() => current.type('refused', refusedField));
    act(() => current.commit());
    await flushPromises();
    await act(async () => { vi.advanceTimersByTime(1000); });
    await flushPromises();
    expect(later).toHaveBeenCalledTimes(2);
    expect(refusedField).toHaveBeenCalledTimes(1);
    expect(current.errorOf?.('refused')).toBe(refused);
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.isBusy()).toBe(false);
  });

  it('keeps the refusal of a field until that field changes again, not when another field changes', async () => {
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('a', async () => { throw refused; }));
    await flushPromises();
    act(() => current.choose('b', async () => undefined));
    await flushPromises();
    // The refusal of a still stands: the header says so.
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.errorOf?.('a')).toBe(refused);
    act(() => current.choose('a', async () => undefined));
    expect(current.errorOf?.('a') ?? null).toBeNull();
    await flushPromises();
    expect(getByTestId('status').textContent).toBe('saved');
  });

  it('a text typed then put back while another save is on its way leaves that save its outcome: refused', async () => {
    let rejectFirst: (failure: unknown) => void = () => undefined;
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('enabled', () => new Promise((_, reject) => { rejectFirst = reject; })));
    await flushPromises();
    act(() => current.type('name', async () => undefined));
    act(() => current.type('name', null));
    await act(async () => { rejectFirst(refused); });
    await flushPromises();
    // Nothing waits any more: the refusal shows at once, and nothing holds the page.
    expect(getByTestId('status').textContent).toBe('error');
    expect(current.errorOf?.('enabled')).toBe(refused);
    expect(current.isBusy()).toBe(false);
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(false);
  });

  it('a text typed then put back while another save is on its way leaves that save its outcome: put off, then sent again', async () => {
    let calls = 0;
    let rejectFirst: (failure: unknown) => void = () => undefined;
    const choice = vi.fn(() => {
      calls += 1;
      return calls === 1 ? new Promise<void>((_, reject) => { rejectFirst = reject; }) : Promise.resolve();
    });
    const { getByTestId } = render(<Probe />);
    act(() => current.choose('enabled', choice));
    await flushPromises();
    act(() => current.type('name', async () => undefined));
    act(() => current.type('name', null));
    await act(async () => { rejectFirst(busy); });
    await flushPromises();
    await act(async () => { vi.advanceTimersByTime(1000); });
    await flushPromises();
    expect(choice).toHaveBeenCalledTimes(2);
    expect(getByTestId('status').textContent).toBe('saved');
  });

  describe('a text typed while a save is on its way', () => {
    /** A choice sent and on its way; `answer` lets the server reply. */
    function choiceOnItsWay() {
      let answer: () => void = () => undefined;
      const choice = vi.fn(() => new Promise<void>((resolve) => { answer = resolve; }));
      act(() => current.choose('enabled', choice));
      return { choice, answer: () => answer() };
    }

    it('waits for its own pause, then goes once with the last value', async () => {
      const save = vi.fn(async (_value: string) => undefined);
      const { getByTestId } = render(<Probe />);
      const { choice, answer } = choiceOnItsWay();
      await flushPromises();
      expect(choice).toHaveBeenCalledTimes(1);
      act(() => current.type('vlan', () => save('1')));
      await act(async () => { vi.advanceTimersByTime(200); });
      act(() => current.type('vlan', () => save('12')));
      await act(async () => { answer(); });
      await flushPromises();
      expect(save).not.toHaveBeenCalled();
      expect(getByTestId('status').textContent).toBe('pending');
      await act(async () => { vi.advanceTimersByTime(200); });
      act(() => current.type('vlan', () => save('125')));
      await act(async () => { vi.advanceTimersByTime(699); });
      await flushPromises();
      expect(save).not.toHaveBeenCalled();
      expect(getByTestId('status').textContent).toBe('pending');
      await act(async () => { vi.advanceTimersByTime(1); });
      await flushPromises();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith('125');
      expect(getByTestId('status').textContent).toBe('saved');
    });

    it('goes on the answer when a choice or the field exit comes meanwhile', async () => {
      const typed = vi.fn(async () => undefined);
      const chosen = vi.fn(async () => undefined);
      render(<Probe />);
      const first = choiceOnItsWay();
      await flushPromises();
      act(() => current.type('vlan', typed));
      act(() => current.choose('zone', chosen));
      await act(async () => { first.answer(); });
      await flushPromises();
      expect(typed).toHaveBeenCalledTimes(1);
      expect(chosen).toHaveBeenCalledTimes(1);

      const left = vi.fn(async () => undefined);
      const second = choiceOnItsWay();
      await flushPromises();
      act(() => current.type('cidr', left));
      act(() => current.commit());
      await act(async () => { second.answer(); });
      await flushPromises();
      expect(left).toHaveBeenCalledTimes(1);
    });

    it('drops the refusal of a choice made again before the text waiting goes: Saved once both went', async () => {
      const text = vi.fn(async () => undefined);
      const { getByTestId } = render(<Probe />);
      let refuse: (failure: unknown) => void = () => undefined;
      act(() => current.choose('enabled', () => new Promise((_, reject) => { refuse = reject; })));
      await flushPromises();
      act(() => current.type('vlan', text));
      await act(async () => { refuse(refused); });
      await flushPromises();
      expect(current.errorOf('enabled')).toBe(refused);
      // A valid value for the refused field, before the text's pause ends.
      const again = vi.fn(async () => undefined);
      act(() => current.choose('enabled', again));
      await flushPromises();
      await act(async () => { vi.advanceTimersByTime(700); });
      await flushPromises();
      expect(again).toHaveBeenCalledTimes(1);
      expect(text).toHaveBeenCalledTimes(1);
      expect(current.errorOf('enabled')).toBeNull();
      expect(getByTestId('status').textContent).toBe('saved');
    });

    it('leaves at the first click once the refused text is put back, the text waiting sent', async () => {
      const text = vi.fn(async () => undefined);
      render(<Probe />);
      let refuse: (failure: unknown) => void = () => undefined;
      act(() => current.type('name', () => new Promise((_, reject) => { refuse = reject; })));
      act(() => current.commit());
      await flushPromises();
      act(() => current.type('vlan', text));
      await act(async () => { refuse(refused); });
      await flushPromises();
      // The refused text back to the stored value: nothing to send for it.
      act(() => current.type('name', null));
      let allowed: boolean | null = null;
      await act(async () => { allowed = await confirmLeave(); });
      expect(text).toHaveBeenCalledTimes(1);
      expect(allowed).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('reports a refusal still standing once the text waiting behind it went', async () => {
      const text = vi.fn(async () => undefined);
      const { getByTestId } = render(<Probe />);
      let refuse: (failure: unknown) => void = () => undefined;
      act(() => current.choose('enabled', () => new Promise((_, reject) => { refuse = reject; })));
      await flushPromises();
      act(() => current.type('vlan', text));
      await act(async () => { refuse(refused); });
      await flushPromises();
      // The refusal shows at once: the text waiting elsewhere does not hide it.
      expect(getByTestId('status').textContent).toBe('error');
      await act(async () => { vi.advanceTimersByTime(700); });
      await flushPromises();
      expect(text).toHaveBeenCalledTimes(1);
      expect(getByTestId('status').textContent).toBe('error');
      expect(current.errorOf('enabled')).toBe(refused);
    });

    it('says Saving while a request is on its way, whatever waits behind it', async () => {
      const chosen = vi.fn(async () => undefined);
      const typed = vi.fn(async () => undefined);
      const held = vi.fn(async () => undefined);
      const { getByTestId } = render(<Probe />);
      const first = choiceOnItsWay();
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('saving');
      act(() => current.choose('zone', chosen));
      act(() => current.type('vlan', typed));
      act(() => current.hold('notes', held));
      await act(async () => { vi.advanceTimersByTime(2000); });
      await flushPromises();
      expect(chosen).not.toHaveBeenCalled();
      expect(getByTestId('status').textContent).toBe('saving');
      await act(async () => { first.answer(); });
      await flushPromises();
      expect(chosen).toHaveBeenCalledTimes(1);
      expect(typed).toHaveBeenCalledTimes(1);
      // Nothing goes any more and the held text waits for its field's exit.
      expect(held).not.toHaveBeenCalled();
      expect(getByTestId('status').textContent).toBe('pending');
    });

    it('keeps Not saved while a text waits elsewhere and nothing goes', async () => {
      const text = vi.fn(async () => undefined);
      const { getByTestId } = render(<Probe />);
      act(() => current.choose('enabled', () => Promise.reject(refused)));
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('error');
      act(() => current.type('name', text));
      expect(getByTestId('status').textContent).toBe('error');
      act(() => current.hold('notes', text));
      expect(getByTestId('status').textContent).toBe('error');
      await act(async () => { vi.advanceTimersByTime(700); });
      await flushPromises();
      expect(text).toHaveBeenCalledTimes(1);
      expect(getByTestId('status').textContent).toBe('error');
      expect(current.errorOf('enabled')).toBe(refused);
    });

    it('says Not saved while a refusal stands under its field, whatever happens to the other fields', async () => {
      const { getByTestId } = render(<Probe />);
      let refuse: (failure: unknown) => void = () => undefined;
      act(() => current.choose('enabled', () => new Promise((_, reject) => { refuse = reject; })));
      await flushPromises();
      act(() => current.type('name', async () => undefined));
      await act(async () => { refuse(refused); });
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('error');
      // The text waiting is typed back to its stored value: the refusal still stands.
      act(() => current.type('name', null));
      await flushPromises();
      expect(current.errorOf('enabled')).toBe(refused);
      expect(getByTestId('status').textContent).toBe('error');
      // Another field saved: Saving while it goes, then the refusal, which still stands.
      let answerZone: () => void = () => undefined;
      const zone = vi.fn(() => new Promise<void>((resolve) => { answerZone = resolve; }));
      act(() => current.choose('zone', zone));
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('saving');
      await act(async () => { answerZone(); });
      await flushPromises();
      expect(zone).toHaveBeenCalledTimes(1);
      expect(getByTestId('status').textContent).toBe('error');
      // The refused field changed: no refusal stands any more.
      const again = vi.fn(async () => undefined);
      act(() => current.choose('enabled', again));
      await flushPromises();
      expect(again).toHaveBeenCalledTimes(1);
      expect(getByTestId('status').textContent).toBe('saved');
    });

    it('goes when the page is left meanwhile, without a question', async () => {
      const save = vi.fn(async () => undefined);
      render(<Probe />);
      const { answer } = choiceOnItsWay();
      await flushPromises();
      act(() => current.type('vlan', save));
      let allowed: boolean | null = null;
      const leaving = confirmLeave().then((value) => { allowed = value; });
      await act(async () => { answer(); });
      await act(async () => { await leaving; });
      expect(save).toHaveBeenCalledTimes(1);
      expect(allowed).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  it('stays on the page, without a question, when the save sent on leaving is refused', async () => {
    render(<Probe />);
    act(() => current.type('name', async () => { throw refused; }));
    let allowed: boolean | null = null;
    await act(async () => { allowed = await confirmLeave(); });
    expect(allowed).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(current.errorOf?.('name')).toBe(refused);
  });

  it('sends what waits before the page is left, and asks nothing when it went through', async () => {
    const save = vi.fn(async () => undefined);
    render(<Probe />);
    act(() => current.type('name', save));
    let allowed = false;
    await act(async () => { allowed = await confirmLeave(); });
    expect(allowed).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before leaving when a save could not go through, and stays when the person says so', async () => {
    const save = vi.fn(async () => { throw busy; });
    render(<Probe />);
    act(() => current.type('name', save));
    confirm.mockResolvedValueOnce(false);
    let allowed: boolean | null = null;
    const leaving = confirmLeave().then((value) => { allowed = value; });
    // The three automatic retries of a busy server, then the question.
    for (let i = 0; i < 6; i += 1) {
      await act(async () => { vi.advanceTimersByTime(4000); });
      await flushPromises();
    }
    await act(async () => { await leaving; });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(allowed).toBe(false);
    expect(current.isBusy()).toBe(true);
    // Kept to be sent again: the page says it is not saved yet.
    expect(current.error).toBe(busy);
  });

  it('warns on a reload while a save waits', () => {
    render(<Probe />);
    act(() => current.type('name', async () => undefined));
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  describe('hold: a text sent when its field is left', () => {
    it('sends nothing after a pause, waits meanwhile, and sends the last value once the field is left', async () => {
      const save = vi.fn(async (_value: string) => undefined);
      const { getByTestId } = render(<Probe />);
      act(() => current.hold('mission', () => save('A')));
      act(() => current.hold('mission', () => save('AB')));
      await act(async () => { vi.advanceTimersByTime(5000); });
      await flushPromises();
      expect(save).not.toHaveBeenCalled();
      expect(current.isBusy()).toBe(true);
      expect(getByTestId('status').textContent).toBe('pending');
      act(() => current.commit());
      await flushPromises();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith('AB');
      expect(current.isBusy()).toBe(false);
    });

    it('says a held text is not sent yet, then Saving while it goes, then Saved', async () => {
      let release: () => void = () => undefined;
      const save = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
      const { getByTestId } = render(<Probe />);
      act(() => current.hold('mission', save));
      expect(getByTestId('status').textContent).toBe('pending');
      act(() => current.choose('language', async () => undefined));
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('pending');
      act(() => current.commit());
      await flushPromises();
      expect(save).toHaveBeenCalledTimes(1);
      expect(getByTestId('status').textContent).toBe('saving');
      await act(async () => { release(); });
      await flushPromises();
      expect(getByTestId('status').textContent).toBe('saved');
    });

    it('sends a held text on flush', async () => {
      const save = vi.fn(async () => undefined);
      render(<Probe />);
      act(() => current.hold('mission', save));
      let saved = false;
      await act(async () => { saved = await current.flush(); });
      expect(saved).toBe(true);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('keeps holding a text while another field is chosen and sent', async () => {
      const held = vi.fn(async () => undefined);
      const choice = vi.fn(async () => undefined);
      render(<Probe />);
      act(() => current.hold('mission', held));
      act(() => current.choose('language', choice));
      await flushPromises();
      expect(choice).toHaveBeenCalledTimes(1);
      expect(held).not.toHaveBeenCalled();
      expect(current.isBusy()).toBe(true);
    });

    it('drops a held text the page refuses', async () => {
      const save = vi.fn(async () => undefined);
      render(<Probe />);
      act(() => current.hold('mission', save));
      act(() => current.hold('mission', null));
      expect(current.isBusy()).toBe(false);
      act(() => current.commit());
      await flushPromises();
      expect(save).not.toHaveBeenCalled();
    });

    it('sends a held text before the page is left, and warns on a reload while it waits', async () => {
      const save = vi.fn(async () => undefined);
      render(<Probe />);
      act(() => current.hold('mission', save));
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      await flushPromises();
      let allowed = false;
      await act(async () => { allowed = await confirmLeave(); });
      expect(allowed).toBe(true);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('sends a held text when the page goes without a flush', async () => {
      const save = vi.fn(async () => undefined);
      const { unmount } = render(<Probe />);
      act(() => current.hold('mission', save));
      unmount();
      await flushPromises();
      expect(save).toHaveBeenCalledTimes(1);
    });
  });

  describe('options', () => {
    it('joins the page registry: its flush sends the held and the typed saves, its busy state sees them', async () => {
      const registry = createAutosaveRegistry();
      const held = vi.fn(async () => undefined);
      const typed = vi.fn(async () => undefined);
      render(<Probe options={{ registry }} />);
      act(() => current.hold('mission', held));
      expect(registry.isBusy()).toBe(true);
      act(() => current.type('tone', typed));
      let saved = false;
      await act(async () => { saved = await registry.flushAll(); });
      expect(saved).toBe(true);
      expect(held).toHaveBeenCalledTimes(1);
      expect(typed).toHaveBeenCalledTimes(1);
      expect(registry.isBusy()).toBe(false);
    });

    it('asks one question for the autosaves of a registry when each keeps a save put off', async () => {
      const registry = createAutosaveRegistry();
      const sections: SettingsAutosave[] = [];
      function Section({ index }: { index: number }) {
        sections[index] = useSettingsAutosave({ registry });
        return null;
      }
      render(<><Section index={0} /><Section index={1} /></>);
      const first = vi.fn(async () => { throw busy; });
      const second = vi.fn(async () => { throw busy; });
      act(() => sections[0].type('mission', first));
      act(() => sections[1].type('targeting', second));
      let allowed: boolean | null = null;
      const leaving = confirmLeave().then((value) => { allowed = value; });
      // The three automatic retries of a busy server, then the question.
      for (let i = 0; i < 6; i += 1) {
        await act(async () => { vi.advanceTimersByTime(4000); });
        await flushPromises();
      }
      await act(async () => { await leaving; });
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(allowed).toBe(true);
      expect(sections[0].isBusy()).toBe(false);
      expect(sections[1].isBusy()).toBe(false);
    });

    it('stays without a question when one autosave of the registry is refused and another put off', async () => {
      const registry = createAutosaveRegistry();
      const sections: SettingsAutosave[] = [];
      function Section({ index }: { index: number }) {
        sections[index] = useSettingsAutosave({ registry });
        return null;
      }
      render(<><Section index={0} /><Section index={1} /></>);
      act(() => sections[0].type('mission', async () => { throw refused; }));
      act(() => sections[1].type('targeting', async () => { throw busy; }));
      let allowed: boolean | null = null;
      const leaving = confirmLeave().then((value) => { allowed = value; });
      for (let i = 0; i < 6; i += 1) {
        await act(async () => { vi.advanceTimersByTime(4000); });
        await flushPromises();
      }
      await act(async () => { await leaving; });
      expect(allowed).toBe(false);
      expect(confirm).not.toHaveBeenCalled();
      expect(sections[0].errorOf('mission')).toBe(refused);
    });

    it('runs its saves in the page queue, after what is already in it', async () => {
      const queue = createAutosaveQueue();
      const order: string[] = [];
      let releaseFirst: () => void = () => undefined;
      void queue.run(() => new Promise<void>((resolve) => { releaseFirst = () => { order.push('header'); resolve(); }; }));
      render(<Probe options={{ queue }} />);
      act(() => current.choose('mode', async () => { order.push('section'); }));
      await flushPromises();
      expect(order).toEqual([]);
      await act(async () => { releaseFirst(); });
      await flushPromises();
      expect(order).toEqual(['header', 'section']);
    });
  });
});
