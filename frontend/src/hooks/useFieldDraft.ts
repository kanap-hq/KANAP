import React from 'react';

/**
 * The text of an autosaved field. It follows the stored value, except while the user is editing
 * it (focused and changed since focus): a save that lands while the user types again must not
 * replace what they typed. A stored change that lands while the field only has focus (a value
 * the server normalised, for example) still shows.
 *
 * `normalize`: the page's form of a text as the server stores it (trimmed, for example). Leaving
 * the field shows the stored value when the text typed is that value in another form, so the
 * server's form shows even when it landed while the user was editing.
 *
 * `refused`: the field shows a refusal. The text it took from a draft stays when the record the draft
 * became, which refused it, gives its own value (`saveEditsSince`).
 */
export function useFieldDraft(value: string, normalize?: (text: string) => string, refused = false) {
  const [draft, setDraftState] = React.useState(value);
  // The text on screen, read at once (a refusal compares it with the value refused).
  const draftRef = React.useRef(value);
  const show = React.useCallback((next: string) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);
  const focusedRef = React.useRef(false);
  const dirtyRef = React.useRef(false);
  const refusedRef = React.useRef(refused);
  refusedRef.current = refused;
  const followedRef = React.useRef(value);
  React.useEffect(() => {
    const before = followedRef.current;
    followedRef.current = value;
    if (refusedRef.current && value !== before && draftRef.current === before) return;
    if (!(focusedRef.current && dirtyRef.current)) show(value);
  }, [value, show]);
  const setDraft = React.useCallback((next: string) => {
    if (focusedRef.current) dirtyRef.current = true;
    show(next);
  }, [show]);
  const onFocus = React.useCallback(() => {
    focusedRef.current = true;
    dirtyRef.current = false;
  }, []);
  const valueRef = React.useRef(value);
  valueRef.current = value;
  const normalizeRef = React.useRef(normalize);
  normalizeRef.current = normalize;
  const onBlur = React.useCallback(() => {
    focusedRef.current = false;
    dirtyRef.current = false;
    const form = normalizeRef.current;
    if (form && draftRef.current !== valueRef.current && form(draftRef.current) === form(valueRef.current)) show(valueRef.current);
  }, [show]);
  /**
   * A refused value shows the stored text again. With the value refused: when the field still
   * shows it, focused or not (sent after a pause while the user kept the focus), and the field
   * follows the stored value again. Without: unless the user has typed something since focus.
   */
  const revert = React.useCallback((refused?: string) => {
    if (refused !== undefined) {
      if (draftRef.current !== refused) return;
      dirtyRef.current = false;
      show(valueRef.current);
      return;
    }
    if (focusedRef.current && dirtyRef.current) return;
    show(valueRef.current);
  }, [show]);
  return { draft, setDraft, onFocus, onBlur, revert };
}
