import type { ServerField } from './server-fields';

/**
 * The differences a person takes the inventory's word for, by the key each row of `differences` gives
 * (`Difference.update`): what one software is on one server, the operating system of a server, one field of
 * its record, or a link the inventory wrote and holds no more.
 */
export const softwareUpdate = (hostId: string, id: string): string => `software:${hostId}:${id}`;
export const systemUpdate = (hostId: string): string => `system:${hostId}`;
export const fieldUpdate = (field: ServerField, hostId: string): string => `${field}:${hostId}`;
export const linkUpdate = (linkId: string): string => `link:${linkId}`;

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
export const UPDATE_KEY = new RegExp(`^(?:software:${UUID}:${UUID}|(?:system|link|name|serial_number|address|rack):${UUID})$`);
/** As many as one request takes. */
export const UPDATES_MAX = 500;

/** The machines these keys are about. */
export const machinesOf = (keys: Iterable<string>): string[] =>
  Array.from(new Set(Array.from(keys).filter((key) => !key.startsWith('link:')).map((key) => key.split(':')[1])));
