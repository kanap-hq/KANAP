import { useCallback, useRef, useState } from 'react';
import { useSettingsAutosave } from '../../../components/settings';
import { isTransientSaveFailure } from '../../../hooks/useAutosave';

/**
 * The switches of a tab of the portfolio settings, on the page's one autosave (`useSettingsAutosave`):
 * a switch shows the value chosen and goes at once. Refused, the stored value shows again and the
 * refusal stays until that switch changes again; a busy server keeps the value chosen, sent again.
 */
export function useSettingSwitches() {
  const autosave = useSettingsAutosave();
  // What the person chose and the server has not answered yet, by field: shown in place of the stored value.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const fieldsRef = useRef(new Set<string>());

  const settle = useCallback((field: string, value: boolean) => setChosen((current) => {
    if (current[field] !== value) return current;
    const { [field]: _answered, ...rest } = current;
    return rest;
  }), []);

  const shown = (field: string, stored: boolean) => chosen[field] ?? stored;

  /** Turns the switch `field` over and sends `save` with its new value (the list is read again inside). */
  const toggle = (field: string, stored: boolean, save: (value: boolean) => Promise<unknown>) => {
    const value = !shown(field, stored);
    fieldsRef.current.add(field);
    setChosen((current) => ({ ...current, [field]: value }));
    autosave.choose(field, async () => {
      try {
        await save(value);
        settle(field, value);
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) settle(field, value);
        throw failure;
      }
    });
  };

  /** The refusals the tab shows, by field, in the order the switches were first changed. */
  const refusals = [...fieldsRef.current]
    .map((field) => ({ field, failure: autosave.errorOf(field) }))
    .filter((entry) => !!entry.failure);

  return { autosave, shown, toggle, refusals };
}
