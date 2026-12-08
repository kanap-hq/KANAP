/**
 * Reads the filters of a list. They reach the service as a JSON string from the query string or as
 * an object the body parser already read. This was redefined inside four `listFilterValues` before
 * moving here, in the same body: an empty or unparsable text, and a value that is not an object,
 * give no filter; an object gives a copy the caller may drop a key from.
 */
export function parseFilters(value: any): Record<string, any> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? { ...value } : {};
}