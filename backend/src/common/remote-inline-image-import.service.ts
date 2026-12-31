import { BadRequestException, Injectable } from '@nestjs/common';
import * as path from 'path';
import type { EntityManager } from 'typeorm';
import type { ImportExecutionOptions } from './import-connection';
import { openValidatedFetch, ValidatedFetchTarget } from './pinned-fetch';
import { codedUploadRefusal } from './upload-validation';

const MAX_REMOTE_INLINE_IMAGE_BYTES = 20 * 1024 * 1024;
const REMOTE_IMAGE_FETCH_TIMEOUT_MS = 15_000;

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

/** The codes of an image refused at its address (`errors:<code>`). */
export const IMAGE_IMPORT_TIMEOUT = 'IMAGE_IMPORT_TIMEOUT';
export const IMAGE_IMPORT_STATUS = 'IMAGE_IMPORT_STATUS';
export const IMAGE_IMPORT_TOO_LARGE = 'IMAGE_IMPORT_TOO_LARGE';
export const IMAGE_IMPORT_EMPTY = 'IMAGE_IMPORT_EMPTY';
export const IMAGE_IMPORT_ADDRESS = 'IMAGE_IMPORT_ADDRESS';
export const IMAGE_IMPORT_FAILED = 'IMAGE_IMPORT_FAILED';

function tooLargeRefusal(): BadRequestException {
  return codedUploadRefusal('Image size exceeds 20 MB limit', IMAGE_IMPORT_TOO_LARGE);
}

@Injectable()
export class RemoteInlineImageImportService {
  /** Replaced in specs. */
  fetchTimeoutMs = REMOTE_IMAGE_FETCH_TIMEOUT_MS;

  async importFromUrl(sourceUrl: string): Promise<Express.Multer.File> {
    // Always block private targets for user-supplied image URLs, in both deployment
    // modes, and connect to the validated addresses only. The connection is
    // released once the image is read.
    let target: ValidatedFetchTarget;
    try {
      target = await openValidatedFetch(sourceUrl, { enforcePrivateBlock: true });
    } catch (error) {
      if (error instanceof BadRequestException) throw codedUploadRefusal(error.message, IMAGE_IMPORT_ADDRESS);
      throw error;
    }
    try {
      return await this.download(target.url, target.fetch);
    } finally {
      await target.close();
    }
  }

  /**
   * The image a route saves on a record: read with the request's connection given back
   * (`releaseConnection`). `manager` is the one to save the image with.
   */
  async importForRequest(
    sourceUrl: string,
    opts?: ImportExecutionOptions,
  ): Promise<{ file: Express.Multer.File; manager: EntityManager | undefined }> {
    if (!opts?.releaseConnection) return { file: await this.importFromUrl(sourceUrl), manager: opts?.manager };
    const { result: file, manager } = await opts.releaseConnection(() => this.importFromUrl(sourceUrl));
    return { file, manager };
  }

  private async download(url: URL, boundFetch: typeof fetch): Promise<Express.Multer.File> {
    let response: Response;
    let buffer: Buffer;
    try {
      // The time covers the whole image: a server that sends it byte by byte ends too.
      response = await boundFetch(url.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(this.fetchTimeoutMs),
      });
      if (!response.ok) {
        throw codedUploadRefusal(
          `Unable to fetch remote image: HTTP ${response.status}`,
          IMAGE_IMPORT_STATUS,
          { status: response.status },
        );
      }

      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_REMOTE_INLINE_IMAGE_BYTES) {
        throw tooLargeRefusal();
      }

      buffer = await this.readResponseBuffer(response, MAX_REMOTE_INLINE_IMAGE_BYTES);
    } catch (error: any) {
      if (error instanceof BadRequestException) throw error;
      if (error?.name === 'TimeoutError') {
        throw codedUploadRefusal('Unable to fetch remote image: the server did not send it in time', IMAGE_IMPORT_TIMEOUT);
      }
      const reason = String(error?.message || error || 'request failed');
      throw codedUploadRefusal(`Unable to fetch remote image: ${reason}`, IMAGE_IMPORT_FAILED);
    }

    if (buffer.length === 0) {
      throw codedUploadRefusal('Remote image is empty', IMAGE_IMPORT_EMPTY);
    }

    const mimeType = String(response.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const originalName = this.deriveOriginalName(url, mimeType);

    return {
      fieldname: 'file',
      originalname: originalName,
      encoding: '7bit',
      mimetype: mimeType || 'application/octet-stream',
      size: buffer.length,
      buffer,
      destination: '',
      filename: path.basename(originalName),
      path: '',
      stream: undefined as any,
    };
  }

  private deriveOriginalName(url: URL, mimeType: string): string {
    const rawName = path.posix.basename(url.pathname || '');
    let safeName = this.sanitizeFilename(rawName);

    if (!safeName) {
      safeName = 'imported-image';
    }

    if (!path.extname(safeName)) {
      const extension = MIME_EXTENSION_MAP[mimeType] || '';
      if (extension) {
        safeName = `${safeName}${extension}`;
      }
    }

    return safeName;
  }

  private sanitizeFilename(value: string): string {
    let decoded = String(value || '').trim();
    if (!decoded) return '';

    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep the original value when decoding fails.
    }

    return path.basename(decoded).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  }

  private async readResponseBuffer(response: Response, maxBytes: number): Promise<Buffer> {
    if (!response.body) return Buffer.alloc(0);

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancellation failures when enforcing the size limit.
          }
          throw tooLargeRefusal();
        }

        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    return Buffer.concat(chunks, total);
  }
}
