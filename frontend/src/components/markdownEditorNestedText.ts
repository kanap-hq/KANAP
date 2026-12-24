/**
 * The cells and the notes typed in: each has an editor of its own, and the text of the document
 * takes what is typed there when the caret leaves it, or when it is asked for. Not at each letter:
 * its undo steps would no longer be those on screen. Apart from the editor, which its page loads
 * on demand.
 */
const typedIn = new Map<object, () => void>();

/** An editor was typed in; `give` hands its text to the text around it. */
export function noteNestedTyping(editor: object, give: () => void): void {
  typedIn.set(editor, give);
}

export function forgetNestedTyping(editor: object): void {
  typedIn.delete(editor);
}

/** What was typed in the cells and the notes reaches the text of its document (`onChange`). */
export function giveNestedText(): void {
  for (const [editor, give] of [...typedIn]) {
    typedIn.delete(editor);
    give();
  }
}
