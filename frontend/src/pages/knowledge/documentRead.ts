import { normalizeMarkdownForRichTextEditor } from '../../lib/markdownEditorNormalization';

/** The text of a document: what its draft holds, apart from the document until it is published. */
export type DocumentText = { title: string; summary: string; content_markdown: string };

/** What is saved with the text, under the same lock. */
export type DocumentProperties = {
  status: string;
  folder_id: string | null;
  document_type_id: string | null;
  template_document_id: string | null;
  template_document_title: string;
  template_document_type_id: string | null;
};

/** A document as last read: its working text, its properties, and the revisions a write is checked against. */
export type DocumentRead = {
  revision: number;
  /** Null when no draft was read: the server refuses a write that does not say so. */
  draft_revision: number | null;
  properties: DocumentProperties;
  /** The working text as the server holds it. */
  text: DocumentText;
  /** The same text as it was typed: the server may trim it, which is not a modification. */
  typed: DocumentText;
};

export type DocumentLockHolder = { holder_user_id: string; holder_name: string; expires_at: string };

/** The text the person reads and writes: the draft for who is given one, else the published text. */
export function workingTextOf(doc: any): DocumentText {
  const source = doc?.draft ?? doc;
  return {
    title: String(source?.title || ''),
    summary: String(source?.summary || ''),
    // In the form the editor gives it back: opening it for writing changes nothing.
    content_markdown: normalizeMarkdownForRichTextEditor(String(source?.content_markdown || '')),
  };
}

/** The text of these is only read, so that a letter typed by mistake changes nothing of it; another status opens it again. */
export const isTextClosed = (status: string) => status === 'archived' || status === 'obsolete';

export function sameText(left: DocumentText, right: DocumentText): boolean {
  return left.title === right.title && left.summary === right.summary && left.content_markdown === right.content_markdown;
}

/** `before`: what was read until now. Its text goes on as it was typed when the server's is the same. */
export function documentReadOf(doc: any, before?: DocumentRead, sent?: DocumentText): DocumentRead {
  const text = workingTextOf(doc);
  return {
    revision: Number(doc?.revision || 1),
    draft_revision: doc?.draft ? Number(doc.draft.revision) : null,
    properties: {
      status: String(doc?.status || 'draft'),
      folder_id: doc?.folder_id || null,
      document_type_id: doc?.document_type_id || null,
      template_document_id: doc?.template_document_id || null,
      template_document_title: doc?.template_document_title || '',
      template_document_type_id: doc?.template_document_type_id || null,
    },
    text,
    typed: sent ?? (before && sameText(text, before.text) ? before.typed : text),
  };
}

export function lockHolderOf(raw: any): DocumentLockHolder | null {
  const holder_user_id = String(raw?.holder_user_id || '').trim();
  const expires_at = String(raw?.expires_at || '').trim();
  if (!holder_user_id || !expires_at) return null;
  return { holder_user_id, holder_name: String(raw.holder_name || '').trim() || holder_user_id, expires_at };
}
