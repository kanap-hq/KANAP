import React from 'react';
import { normalizeMarkdownForRichTextEditor } from '../../lib/markdownEditorNormalization';

/** The text of a document: what its draft holds, apart from the document until it is published. */
export type DocumentText = { title: string; summary: string; content_markdown: string };

/** A document as last read: its working text, its status, and the revisions a write is checked against. */
export type DocumentRead = {
  revision: number;
  /** Null when no draft was read: the server refuses a write that does not say so. */
  draft_revision: number | null;
  status: string;
  text: DocumentText;
};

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

export function sameText(left: DocumentText, right: DocumentText): boolean {
  return left.title === right.title && left.summary === right.summary && left.content_markdown === right.content_markdown;
}

function documentReadOf(doc: any): DocumentRead {
  return {
    revision: Number(doc?.revision || 1),
    draft_revision: doc?.draft ? Number(doc.draft.revision) : null,
    status: String(doc?.status || 'draft'),
    text: workingTextOf(doc),
  };
}

const NEVER_READ = documentReadOf(null);

/**
 * The writes of a document's text (saves, publication, review, restore) go one at a time, each with
 * the revisions the previous one answered: two at once would carry the same ones, and the second
 * would be refused as a conflict. What was read is kept by address, so the answer of a document
 * left behind says nothing of the one on screen.
 */
export function useDocumentWrites() {
  const readsRef = React.useRef(new Map<string, DocumentRead>());
  const queueRef = React.useRef<Promise<unknown>>(Promise.resolve());

  return React.useMemo(() => ({
    /** The document is on screen as `doc` gives it. */
    noteRead: (address: string, doc: any) => { readsRef.current.set(address, documentReadOf(doc)); },
    lastRead: (address: string) => readsRef.current.get(address) ?? NEVER_READ,
    /** Sends once the writes before it have answered. Every write answers with the document. */
    write: (address: string, send: (read: DocumentRead) => Promise<{ data: any }>): Promise<any> => {
      const sent = queueRef.current.catch(() => undefined).then(async () => {
        const { data } = await send(readsRef.current.get(address) ?? NEVER_READ);
        if (data?.revision != null) readsRef.current.set(address, documentReadOf(data));
        return data;
      });
      queueRef.current = sent;
      return sent;
    },
    /** Once the writes on their way have answered, refused or not. */
    settled: () => queueRef.current.catch(() => undefined),
  }), []);
}
