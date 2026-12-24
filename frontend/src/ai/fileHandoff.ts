/** A file another screen gives to the assistant's page, with the request that goes with it. */
export type FileHandoff = { file: File; text: string };

let waiting: FileHandoff | null = null;

/** Keeps the file until the assistant's page opens (the caller goes there next). */
export function handFileToAgent(handoff: FileHandoff): void {
  waiting = handoff;
}

/** The file waiting, given once. */
export function takeHandedFile(): FileHandoff | null {
  const handoff = waiting;
  waiting = null;
  return handoff;
}
