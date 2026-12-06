import React from 'react';
import { businessProcessPathTitle } from './businessProcessOption';
import TextTooltip from '../workspace/TextTooltip';

/** The sub-process a row comes from: null on a link the process holds itself. */
export type ViaProcess = { id: string; name: string; path?: string | null };

/**
 * The « Via » cell of a relations row (`BusinessProcessApplicationsSection` and the requests and
 * projects of a process): the sub-process the row comes from, its path from the top of the tree in
 * a tooltip, and the empty glyph on a row the process holds itself.
 */
export default function BusinessProcessVia({ via, dash }: { via: ViaProcess | null | undefined; dash: string }) {
  if (!via) return <>{dash}</>;
  const title = businessProcessPathTitle(via);
  return title ? <TextTooltip title={title}>{via.name}</TextTooltip> : <>{via.name}</>;
}