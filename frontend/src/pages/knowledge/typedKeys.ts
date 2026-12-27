import { addParagraph, codeViewOf, focusCode, insertTypedText, readTypedCaret } from '../../components/markdownEditorTypedText';
import {
  domPointAt,
  findPoint,
  movePlace,
  offsetIn,
  textPointAt,
  textUnitsOf,
  type FoundPoint,
  type TextBlock,
  type TextPlace,
  type TextUnit,
} from './textUnits';

type Key = Pick<KeyboardEventInit, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'> & { key: string };
type Typed = { at: number } & ({ text: string } | { key: Key } | { paste: DataTransfer });
/** What was typed from one place, without the caret moved meanwhile; null when that place was not in a block. */
type Run = { place: TextPlace | null; typed: Typed[] };

const EDITABLE = '[contenteditable="true"]';
const MOVES = /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/;
const EDITS = ['Enter', 'Backspace', 'Delete', 'Tab'];
/** The editor undoes at once what was typed with shorter pauses than this. */
const UNDO_PAUSE_MS = 300;
/** Frames a cell or a code block may take to come up and to take the caret. */
const MAX_FRAMES = 60;

export const contentOf = (box: HTMLElement) => box.querySelector<HTMLElement>('.kanap-mdx-content');

/** The next frame, or a moment later in a window that draws none. */
export const nextFrame = () => new Promise<void>((resolve) => {
  const timer = window.setTimeout(resolve, 100);
  requestAnimationFrame(() => {
    window.clearTimeout(timer);
    resolve();
  });
});

/** The blocks of the text on screen, or the lines of its source. */
function unitsIn(box: HTMLElement): TextUnit[] {
  const source = box.querySelector('.mdxeditor-source-editor .cm-content');
  if (source) return Array.from(source.querySelectorAll<HTMLElement>('.cm-line')).map((element) => (
    { element, text: element.textContent ?? '', kind: 'text', box: null }
  ));
  const content = contentOf(box);
  return content ? textUnitsOf(content) : [];
}

/** Where the caret or the selection is in the text of `box`. */
function placeOf(box: HTMLElement): TextPlace | null {
  const selection = document.getSelection();
  if (!selection?.rangeCount || !box.contains(selection.anchorNode)) return null;
  const units = unitsIn(box);
  const { startContainer, startOffset, endContainer, endOffset, collapsed } = selection.getRangeAt(0);
  const start = textPointAt(units, startContainer, startOffset);
  if (!start) return null;
  const end = collapsed ? null : textPointAt(units, endContainer, endOffset);
  const blocks: TextBlock[] = units.map(({ text, kind, box: around }) => ({ text, kind, box: around }));
  const code = codeViewOf(units[start.unit].element);
  if (code) {
    // A long code is only partly on screen.
    const { from, to } = code.state.selection.main;
    const text = code.state.doc.toString();
    blocks[start.unit].text = text;
    const point = (offset: number) => ({ unit: start.unit, before: text.slice(0, offset), after: text.slice(offset) });
    return { blocks, start: point(from), end: from === to ? null : point(to) };
  }
  return { blocks, start, end };
}

/** Without its last character, or its last word. */
const without = (text: string, word: boolean) => (word ? text.replace(/\S*\s*$/, '') : Array.from(text).slice(0, -1).join(''));

/**
 * The letters typed in the text of the document before it is known to be its last one, each with
 * where it goes. When the document turns out to have changed, they are typed again in the text that
 * takes its place: nothing typed is lost, nor goes elsewhere. Meanwhile the letters appear as usual;
 * only while a text replaces another on screen are they held, until it can take them.
 */
export function createTyping() {
  let box: HTMLElement | null = null;
  let isSafe = () => false;
  let runs: Run[] = [];
  // The next letter goes on from the last one.
  let open = false;
  let held = false;
  let replaying = false;
  // A key sent to the editor by the replay, not by the person.
  let sending = false;
  // The person put the caret in the new text before it had taken the letters.
  let clicked = false;
  let composing = false;
  let lost = false;
  // The page waits for the letters: they go even while the person types in another field.
  let urgent = false;
  let catcher: HTMLTextAreaElement | null = null;
  let waiting: Array<() => void> = [];

  /** An accent is being typed; one whose text went away is over. */
  const isComposing = () => composing && !!box?.contains(document.activeElement);
  const hasTyped = () => runs.some(({ typed }) => typed.length > 0);

  const start = () => {
    if (!held && isSafe()) {
      runs = [];
      open = false;
      return false;
    }
    if (open && !clicked) return true;
    const place = box && placeOf(box);
    // Held without a caret in the text: it goes on from the last place.
    if (place || !held || runs.length === 0) runs.push({ place, typed: [] });
    open = true;
    clicked = false;
    return true;
  };
  const note = (typed: { text: string } | { key: Key } | { paste: DataTransfer }) => {
    if (start()) runs[runs.length - 1].typed.push({ ...typed, at: Date.now() });
  };

  /** What the editor just undid: the last letters typed without a pause. */
  const undo = () => {
    let next = Infinity;
    for (let run = runs[runs.length - 1]; run; run = runs[runs.length - 1]) {
      const last = run.typed[run.typed.length - 1];
      if (last && next - last.at > UNDO_PAUSE_MS && next !== Infinity) return;
      if (last) {
        next = last.at;
        run.typed.pop();
      } else if (runs.length > 1) runs.pop();
      else return;
    }
  };

  const isTyping = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    return !sending && !!target && (target === catcher || !!target.closest(EDITABLE));
  };
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isTyping(event) || event.isComposing) return;
    const { key, ctrlKey, metaKey, shiftKey, altKey } = event;
    const command = (ctrlKey || metaKey) && !altKey;
    const pressed = { key, ctrlKey, metaKey, shiftKey, altKey };
    if (command && key.toLowerCase() === 'z' && !shiftKey) {
      if (replaying) note({ key: pressed });
      else undo();
    } else if (MOVES.test(key) || key === 'Escape') {
      if (held) note({ key: pressed });
      else open = false;
    } else if (EDITS.includes(key) ? key !== 'Enter' || !command : command && /^[biu]$/i.test(key)) {
      // From cell to cell.
      if (!held && (key === 'Enter' || key === 'Tab') && (event.target as Element).closest('td, th')) open = false;
      else note({ key: pressed });
    } else {
      // The letter itself comes next; until it does, it is not a shortcut of the page.
      if (held && key.length === 1 && !command) event.stopImmediatePropagation();
      return;
    }
    if (held) swallow(event);
  };
  const onBeforeInput = (event: InputEvent) => {
    if (!isTyping(event) || event.isComposing || event.inputType === 'insertCompositionText') return;
    if (event.inputType === 'insertText' && event.data) note({ text: event.data });
    // A word corrected by the browser is not at the caret.
    else open = open && event.inputType !== 'insertReplacementText';
    if (held) swallow(event);
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!isTyping(event) || !event.clipboardData) return;
    const paste = new DataTransfer();
    for (const type of event.clipboardData.types) if (type !== 'Files') paste.setData(type, event.clipboardData.getData(type));
    for (const file of event.clipboardData.files) paste.items.add(file);
    note({ paste });
    if (held) swallow(event);
  };
  const onCut = (event: ClipboardEvent) => {
    if (isTyping(event) && !held) note({ key: { key: 'Backspace' } });
  };
  const onCompositionStart = (event: CompositionEvent) => {
    if (!isTyping(event)) return;
    composing = true;
    start();
  };
  const onCompositionEnd = (event: CompositionEvent) => {
    composing = false;
    if (!isTyping(event)) return;
    if (event.data) note({ text: event.data });
    if (catcher) catcher.value = '';
  };
  const onPointerDown = (event: PointerEvent) => {
    if (held) clicked ||= !!(event.target as Element).closest?.(EDITABLE);
    else open = false;
  };

  const end = () => {
    held = false;
    replaying = false;
    urgent = false;
    clicked = false;
    runs = [];
    open = false;
    catcher?.remove();
    catcher = null;
    waiting.splice(0).forEach((resolve) => resolve());
  };

  /** Puts the caret at the place of a run; a cell and a code block take it a few frames later. */
  const goTo = async (place: TextPlace | null): Promise<FoundPoint & { range: boolean }> => {
    let found: FoundPoint = { unit: 0, offset: 0, same: false, before: false, after: false };
    let added: Element | null = null;
    for (let frames = 0; frames < MAX_FRAMES && box; frames += 1) {
      const units = unitsIn(box);
      const content = contentOf(box);
      if (units.length === 0) {
        content?.focus({ preventScroll: true });
        return { ...found, range: false };
      }
      const start = findPoint(place?.blocks ?? [], place?.start ?? null, units);
      if (start.missing) {
        if (content && !added) {
          added = addParagraph(content, units[start.unit]?.element ?? null);
          await nextFrame();
          continue;
        }
        start.unit = Math.max(0, units.findIndex((unit) => unit.element === added));
      }
      found = start;
      const { element } = units[start.unit];
      const editable = element.closest<HTMLElement>(EDITABLE);
      const isActive = editable === document.activeElement;
      if (!isActive) editable?.focus({ preventScroll: true });
      if (element.matches('.cm-content')) {
        const view = codeViewOf(element);
        if (view) {
          const text = view.state.doc.toString();
          if (place) found = { unit: start.unit, ...offsetIn(text, place.start, 'same') };
          const to = place?.end && found.same && place.end.unit === place.start.unit ? place.end.before.length : null;
          const { from, to: upTo } = view.state.selection.main;
          if (isActive && from === found.offset && upTo === (to ?? found.offset)) return { ...found, range: to !== null };
          view.dispatch({ selection: { anchor: found.offset, head: to ?? found.offset } });
        } else focusCode(element);
      } else {
        const end = place?.end && start.same ? findPoint(place.blocks, place.end, units) : null;
        const to = end?.same ? end : null;
        const selection = document.getSelection()!;
        const now = selection.rangeCount && editable?.contains(selection.anchorNode) ? selection.getRangeAt(0) : null;
        const isAt = (node: Node, offset: number, point: FoundPoint) => {
          const at = textPointAt(units, node, offset);
          return at?.unit === point.unit && at.before.length === point.offset;
        };
        if (isActive && now && isAt(now.startContainer, now.startOffset, start) && isAt(now.endContainer, now.endOffset, to ?? start)) {
          readTypedCaret(editable);
          return { ...start, range: !!to };
        }
        const anchor = domPointAt(element, start.offset);
        const focus = to ? domPointAt(units[to.unit].element, to.offset) : anchor;
        selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
        readTypedCaret(editable);
      }
      await nextFrame();
    }
    return { ...found, range: false };
  };

  const send = (event: Event) => {
    sending = true;
    document.activeElement?.dispatchEvent(event);
    sending = false;
  };
  const press = (key: Key) => send(new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true }));

  /** Types a run again at its place, with what the person goes on typing. */
  const retype = async ({ place, typed }: Run) => {
    let from = place;
    let found = await goTo(place);
    let { before } = found;
    // A selection that is no longer the same is left as it is.
    let selected = !!place?.end && !found.range;
    let own = '';
    for (let i = 0; i < typed.length; i += 1) {
      const one = typed[i];
      if ('text' in one) {
        for (const character of one.text) {
          insertTypedText(document.activeElement!, character);
          // The editor answers some characters: a list, a title, a menu.
          await Promise.resolve();
        }
        own += one.text;
      } else if ('paste' in one) {
        send(new ClipboardEvent('paste', { clipboardData: one.paste, bubbles: true, cancelable: true }));
        own += one.paste.getData('text/plain');
        await nextFrame();
      } else {
        const { key, ...modifiers } = one.key;
        if (key === 'Backspace') {
          const word = !!(modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey);
          const left = without(own, word);
          // Where the words before are others, only what was typed is taken back.
          if (selected) { /* The selection it took away is not there. */ } else if (before) press(one.key);
          else for (let n = Array.from(own).length - Array.from(left).length; n > 0; n -= 1) press({ key });
          own = left;
        } else if (key === 'Delete') {
          if (!selected && found.after) press(one.key);
        } else if (MOVES.test(key) && !found.same) {
          // Pressed on the former text, it is followed there: in other words it would lead elsewhere.
          if (from && !own) {
            from = movePlace(from, key, !!(modifiers.ctrlKey || modifiers.altKey));
            found = await goTo(from);
            before = found.before;
          }
        } else if (MOVES.test(key) && !codeViewOf(document.activeElement!)) {
          const back = /Left|Up|Home/.test(key);
          const by = /Home|End/.test(key) ? 'lineboundary' : /Up|Down/.test(key) ? 'line' : modifiers.ctrlKey || modifiers.altKey ? 'word' : 'character';
          document.getSelection()?.modify(modifiers.shiftKey ? 'extend' : 'move', back ? 'backward' : 'forward', by);
          readTypedCaret(document.activeElement);
          own = '';
        } else {
          const inCell = !!document.activeElement?.closest('td, th');
          // The menu of "/" is up once drawn, and another cell once the editor has moved to it.
          await nextFrame();
          press(one.key);
          await nextFrame();
          if (key === 'Enter' && !inCell) own += '\n';
          else if (key === 'Enter' || key === 'Tab') {
            await nextFrame();
            own = '';
            before ||= inCell;
          }
        }
        // The keys above are answered at the end of this turn.
        await Promise.resolve();
      }
      selected = false;
    }
  };

  return {
    /** Follows the typing in `element`, where the text of the document is drawn. */
    watch: (element: HTMLElement, safe: () => boolean) => {
      box = element;
      isSafe = safe;
      const listeners: Array<[string, (event: any) => void]> = [
        ['keydown', onKeyDown],
        ['beforeinput', onBeforeInput],
        ['paste', onPaste],
        ['cut', onCut],
        ['compositionstart', onCompositionStart],
        ['compositionend', onCompositionEnd],
        ['pointerdown', onPointerDown],
      ];
      listeners.forEach(([name, listener]) => element.addEventListener(name, listener, true));
      return () => listeners.forEach(([name, listener]) => element.removeEventListener(name, listener, true));
    },
    /** The text on screen is the last one, with what was typed in it. */
    clear: () => {
      if (held) return;
      runs = [];
      open = false;
    },
    hasTyped,
    isReplacing: () => held,
    /** Letters wait for the text that comes on screen. */
    isHeld: () => held && hasTyped(),
    /** Another text comes on screen: from now on the letters wait for it. */
    hold: () => {
      if (held || !box) return;
      if (!open && box.contains(document.activeElement)) {
        const place = placeOf(box);
        if (place) {
          runs.push({ place, typed: [] });
          open = true;
        }
      }
      held = true;
    },
    /** Between the two texts, the keyboard is given to a field that is not seen. */
    catchKeys: () => {
      if (!held || !box || catcher) return;
      catcher = document.createElement('textarea');
      catcher.tabIndex = -1;
      catcher.setAttribute('aria-hidden', 'true');
      catcher.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0';
      box.append(catcher);
      catcher.focus({ preventScroll: true });
    },
    /** The new text is drawn, and may be written: the caret goes back to its place, with what was typed. */
    replay: async () => {
      if (!held || replaying) return;
      const elsewhere = () => {
        const active = document.activeElement;
        return active && active !== document.body && !box?.contains(active) ? active as HTMLElement : null;
      };
      while (isComposing() || (!urgent && hasTyped() && elsewhere()?.matches('input, textarea'))) {
        await nextFrame();
        if (!held) return;
      }
      replaying = true;
      const back = elsewhere();
      if (!back || hasTyped()) {
        for (let run = 0; run < runs.length || clicked; run += 1) {
          if (clicked) start();
          if (runs[run]) await retype(runs[run]);
          if (!held) return;
        }
      }
      end();
      if (back && back !== document.activeElement) back.focus({ preventScroll: true });
    },
    /** The text that came may not be written, or was asked for in place of what was typed. */
    drop: end,
    /** An accent being typed is finished in the text it was begun in. */
    composed: async () => {
      while (isComposing()) await nextFrame();
    },
    /** What was typed is in the text of the document; throws when the page went away before. */
    settled: async () => {
      if (held && hasTyped()) {
        urgent = true;
        await new Promise<void>((resolve) => { waiting.push(resolve); });
      }
      if (lost) throw new Error('The page went away before what was typed was in its text');
    },
    enter: () => { lost = false; },
    /** The page goes away. */
    leave: () => {
      lost = held && hasTyped();
      end();
    },
  };
}

export type Typing = ReturnType<typeof createTyping>;
