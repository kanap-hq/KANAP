// Shared upload configuration for attachments
// Aligns attachment upload size across workspaces
import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import * as path from 'path';
import { Features } from '../config/features';
import { CSV_DECODE_MESSAGES, CsvDecodeErrorCode } from './csv-sheet/decode';
import { XLSX_CONTENT_TYPE } from './xlsx/write';
import {
  AI_ATTACHMENT_TYPE_MESSAGE,
  codedUploadRefusal,
  emptyUploadRefusal,
  INLINE_IMAGE_TYPE_MESSAGE,
  isUploadTypeAllowedForScope,
  UPLOAD_IMAGE_TYPE,
  UploadValidationScope,
} from './upload-validation';

export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024; // 20 MB
export const CSV_IMPORT_MAX_BYTES = 1 * 1024 * 1024; // 1 MB

/**
 * Limits of every multipart upload besides the file size. The app sends one
 * file and at most one text field (`snapshot`, `kind` or `source_field`), with
 * flat names. `fieldSize` keeps multer's default (1 MB), except for the budget
 * file (`spend/budget-file/upload.ts`).
 */
export const MULTIPART_LIMITS = {
  files: 1,
  fields: 10,
  parts: 11,
  fieldNameSize: 100,
  fieldNestingDepth: 2,
  fieldArrayIndexLimit: 10,
} as const;

export type MultipartLimits = typeof MULTIPART_LIMITS & { fileSize: number };

/**
 * The bytes of an uploaded file. Uploads stay in memory (no route configures multer disk
 * storage), so a file is its buffer; reading a path the request names is never needed.
 */
export function uploadedBytes(file: Express.Multer.File | undefined): Buffer {
  if (!file) throw new BadRequestException('No file uploaded');
  if (!file.buffer) throw emptyUploadRefusal();
  return file.buffer;
}

export function multipartLimits(fileSize: number): MultipartLimits {
  return { ...MULTIPART_LIMITS, fileSize };
}

/** A CSV import refuses a workbook by its name with the sentence that says how to save it as CSV. */
function csvRefusalCode(originalName: string | undefined): CsvDecodeErrorCode {
  const extension = path.extname(String(originalName || '')).toLowerCase();
  if (['.xlsx', '.xlsm', '.xls'].includes(extension)) return 'CSV_FILE_EXCEL';
  if (extension === '.ods') return 'CSV_FILE_OPENDOCUMENT';
  return 'CSV_FILE_NOT_TEXT';
}

/**
 * An Excel workbook offered to a data import, while the imports read them (`IMPORT_XLSX`): an .xlsx,
 * or the xlsx type. An .xls passes too, so that its content gets the sentence of the old format. The
 * import reads the file by its content, never by this name.
 */
function isWorkbookUpload(file: Pick<Express.Multer.File, 'mimetype' | 'originalname'>): boolean {
  if (!Features.IMPORT_XLSX) return false;
  const extension = path.extname(String(file.originalname || '')).toLowerCase();
  const mimeType = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
  return extension === '.xlsx' || extension === '.xls' || mimeType === XLSX_CONTENT_TYPE;
}

const buildFileFilter = (scope: UploadValidationScope): NonNullable<MulterOptions['fileFilter']> => {
  return (_req, file, cb) => {
    if (isUploadTypeAllowedForScope(file, { scope }) || (scope === 'csv-import' && isWorkbookUpload(file))) {
      cb(null, true);
      return;
    }

    if (scope === 'inline-image') {
      cb(codedUploadRefusal(INLINE_IMAGE_TYPE_MESSAGE, UPLOAD_IMAGE_TYPE), false);
      return;
    }
    if (scope === 'ai-attachment') {
      cb(new BadRequestException({ message: AI_ATTACHMENT_TYPE_MESSAGE, code: 'AI_ATTACHMENT_TYPE' }), false);
      return;
    }
    if (scope === 'document-import') {
      cb(new BadRequestException('Unsupported file type. Allowed: DOCX'), false);
      return;
    }
    if (scope === 'csv-import') {
      const code = csvRefusalCode(file.originalname);
      cb(new BadRequestException({ message: CSV_DECODE_MESSAGES[code], code }), false);
      return;
    }

    cb(new BadRequestException('Unsupported file type'), false);
  };
};

export const attachmentMulterOptions: MulterOptions = {
  limits: multipartLimits(ATTACHMENT_MAX_BYTES),
  fileFilter: buildFileFilter('attachment'),
};

export const inlineImageMulterOptions: MulterOptions = {
  limits: multipartLimits(ATTACHMENT_MAX_BYTES),
  fileFilter: buildFileFilter('inline-image'),
};

/** A Plaid chat attachment: an image, or a spreadsheet (its own cap is checked when it is read). */
export const aiAttachmentMulterOptions: MulterOptions = {
  limits: multipartLimits(ATTACHMENT_MAX_BYTES),
  fileFilter: buildFileFilter('ai-attachment'),
};

export const documentImportMulterOptions: MulterOptions = {
  limits: multipartLimits(ATTACHMENT_MAX_BYTES),
  fileFilter: buildFileFilter('document-import'),
};

export const csvImportMulterOptions: MulterOptions = {
  limits: multipartLimits(CSV_IMPORT_MAX_BYTES),
  fileFilter: buildFileFilter('csv-import'),
};

/**
 * The UTF-8 name multer read one character per byte. A name with a character above one byte, or
 * whose bytes are not UTF-8, already holds its real characters (a `filename*` parameter, an image
 * imported from an address): it is kept.
 */
function decodeMulterFilename(name: string): string {
  if (/[^\u0000-\u00ff]/.test(name)) return name;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(name, 'latin1'));
  } catch {
    return name;
  }
}

/** The name of an uploaded file as the person gave it: one file name, without folder nor control character. */
export function fixMulterFilename(name: string | undefined): string {
  if (!name) return '';
  const lastSegment = decodeMulterFilename(name).split(/[/\\]/).pop() ?? '';
  return lastSegment.replace(/\p{Cc}/gu, '');
}
