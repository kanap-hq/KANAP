import { randomUUID } from 'crypto';

/**
 * Where a new uploaded file is stored: `files/<folder…>/<generated id><extension>`. The name the
 * person gave never enters the key: it lives in `original_filename`, which the lists and the
 * downloads show. `folder` holds server values (tenant, module, record id) and `extension` comes
 * from the upload validation.
 */
export function newStoredFile(folder: readonly string[], extension: string): { storedName: string; key: string } {
  const storedName = `${randomUUID()}${extension}`;
  return { storedName, key: ['files', ...folder, storedName].join('/') };
}

/**
 * Refuses a key that is not a plain path under the bucket: no `.` or `..` segment, no leading
 * slash. A new object (`write`) is also never named with a backslash or a control character. Files
 * stored earlier, when the key held the person's file name, may have one of these two (an image
 * imported from an address): they stay readable and deletable.
 */
export function assertStorageKey(key: string, use: 'write' | 'existing'): void {
  const plain = !!key && !key.startsWith('/') && !key.split('/').some((segment) => segment === '.' || segment === '..');
  if (!plain || (use === 'write' && /[\\\p{Cc}]/u.test(key))) throw new Error('Invalid storage key');
}
