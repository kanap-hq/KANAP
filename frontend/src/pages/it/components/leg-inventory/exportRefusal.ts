/** The sentence keys (under `workspace.application.legs`) of a refused register export. */
export type ExportRefusalKey = 'exportTooLarge' | 'exportGone' | 'exportForbidden' | 'exportFailed';

/**
 * Why the register export failed, read from the server's answer. A download asks for a blob, so its JSON error arrives
 * as a blob too (as `csvRequestErrorMessage` reads it): a register beyond the rows an import reads (400
 * `INTERFACE_FILE_TOO_LARGE`), a middleware gone (404), a refusal of access (403); anything else is the general sentence.
 */
export async function exportRefusalKey(error: unknown): Promise<ExportRefusalKey> {
  const response = (error as { response?: { status?: number; data?: unknown } } | null | undefined)?.response;
  let body = response?.data;
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    try {
      body = JSON.parse(await body.text());
    } catch {
      body = null;
    }
  }
  const code = (body as { code?: unknown } | null | undefined)?.code;
  if (response?.status === 400 && code === 'INTERFACE_FILE_TOO_LARGE') return 'exportTooLarge';
  if (response?.status === 404) return 'exportGone';
  if (response?.status === 403) return 'exportForbidden';
  return 'exportFailed';
}
