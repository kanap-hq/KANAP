/** What is used of a code block, whose editor keeps its text and its caret apart from the page. */
type CodeState = {
  doc: { toString(): string };
  selection: { main: { anchor: number; head: number; from: number; to: number } };
  facet: (facet: unknown) => Array<(view: CodeView, from: number, to: number, text: string, insert: () => object) => boolean>;
  replaceSelection: (text: string) => object;
  update: (change: object) => object;
};
export type CodeView = { contentDOM: HTMLElement; state: CodeState; dispatch: (change: object) => void };

/**
 * The way into the texts of an editor (the text itself, a cell, a note) for what was typed before
 * they came on screen. Apart from the editor, which its page loads on demand.
 */
type TypedInto = {
  /** The caret is where the page put it. */
  readCaret: () => void;
  /** Types a text at the caret. */
  insert: (text: string) => void;
  /** The empty paragraph after the block that holds an element, or before them all: a new one unless it is there. */
  addParagraph: (after: Element | null) => Element | null;
};
const typedInto = new WeakMap<Element, TypedInto>();
type CodeBlocks = {
  /** The one that has the focus. */
  inFocus: () => CodeView | null;
  /** Gives the focus to the one `element` is the text of. */
  focus: (element: Element) => void;
  /** Something is typed in one. */
  onTypedText: () => void;
};
let codeBlocks: CodeBlocks | null = null;

export function registerTypedText(element: Element, into: TypedInto): void {
  typedInto.set(element, into);
}

/** The page put the caret in `element`: its editor, which keeps a caret of its own, takes it from there. */
export function readTypedCaret(element: Element | null): void {
  if (element) typedInto.get(element)?.readCaret();
}

/** A paragraph to type in, in a text (`element`) that has none left. */
export function addParagraph(element: Element, after: Element | null): Element | null {
  return typedInto.get(element)?.addParagraph(after) ?? null;
}

export function registerCodeBlocks(blocks: CodeBlocks): void {
  codeBlocks = blocks;
}

/** Puts the focus in the code block `element` is the text of: `codeViewOf` gives it from then on. */
export function focusCode(element: Element): void {
  codeBlocks?.focus(element);
}

/** The code block `element` is the text of, once it has the focus. */
export function codeViewOf(element: Element): CodeView | null {
  const view = codeBlocks?.inFocus();
  return view?.contentDOM === element ? view : null;
}

/** Types a text at the caret of `element`, as a person does. */
export function insertTypedText(element: Element, text: string): void {
  const view = codeViewOf(element);
  if (!view) {
    typedInto.get(element)?.insert(text);
    return;
  }
  codeBlocks?.onTypedText();
  const insert = () => view.state.update({ ...view.state.replaceSelection(text), userEvent: 'input.type', scrollIntoView: true });
  // What answers the typing of a character first, such as the closing of a bracket.
  const { from, to } = view.state.selection.main;
  const handlers = view.state.facet((view.constructor as unknown as { inputHandler: unknown }).inputHandler);
  if (!handlers.some((handle) => handle(view, from, to, text, insert))) view.dispatch(insert());
}
