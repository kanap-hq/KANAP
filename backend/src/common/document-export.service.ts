import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { openBoundedArchive } from './archive-limits';
import { converterEnv } from './converter-env';
import { ExportFormat } from './dto/export.dto';
import { isDevelopmentEnv, parseBoolean } from './env';
import { readStreamWithCaps, StreamLimitError } from './bounded-stream';
import { decodeHtmlEntities } from './html-entities';
import { trailingRun } from './text-scan';

const execFileAsync = promisify(execFile);

const MAX_EXPORT_CONTENT_BYTES = 1_000_000;
// Budgets mémoire. Les images validées sont incorporées à l'arbre sous forme de
// data: URI : leur contenu transite donc entièrement par la mémoire du processus,
// d'où trois plafonds distincts (téléchargement, incorporation, arbre sérialisé).
export const MAX_IMAGE_BYTES_PER_IMAGE = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES_TOTAL = 32 * 1024 * 1024;
const MAX_INLINED_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_PARSED_AST_JSON_BYTES = 32 * 1024 * 1024;
const MAX_REWRITTEN_AST_JSON_BYTES = 64 * 1024 * 1024;
const PANDOC_TIMEOUT_MS = 30_000;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const PANDOC_MAX_BUFFER_BYTES = 10 * 1024 * 1024;
const DEFAULT_FILENAME = 'document';
const HTML_IMAGE_RE = /<img\b[^>]*>/gi;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const ODT_MAX_IMAGE_WIDTH_CM = 16;
const ODT_SIZE_RE = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)\s*(cm|mm|in|pt|px)$/i;
const EXPORT_ATTRIBUTE_ENTITIES = { amp: '&', quot: '"', '#39': '\'', lt: '<', gt: '>' };

// The page text of Pandoc's Typst template is 6in wide, and a cell has 6pt of inset on each side.
const PDF_TEXT_WIDTH_PT = 432;
const CELL_INSETS_PT = 12;
/** Type size of a table of declared widths. No character of the font is wider than its size. */
const DECLARED_TABLE_TEXT_PT = 9;
/** The texts, spaces and breaks of one paragraph in a table cell: about 1,000 words. */
const MAX_CELL_PARAGRAPH_INLINES = 2_000;
/** Up to this size (`textSize`), a cell of the narrowest column stays well under the height of a page. */
const MAX_WHOLE_ROW_CELL_SIZE = 120;
const MAX_HEADER_CELL_SIZE = 500;

/**
 * Règles d'impression des PDF, écrites en Typst et confiées à Pandoc par
 * `--include-in-header` (son gabarit Typst les insère avant le corps). Elles reprennent les
 * règles CSS d'un document imprimé :
 * - `sticky` garde un titre avec le bloc qui le suit (`break-after: avoid`) ;
 * - la figure qui porte une table redevient sécable (Pandoc l'enveloppe dans une figure
 *   insécable par défaut), pour que les lignes continuent sur la page suivante ;
 * - une cellule de tableau insécable garde sa ligne sur une page (`break-inside: avoid`) ; une ligne
 *   plus haute que la page, dont Typst perdait la fin sans le dire, continue sur les suivantes ;
 * - les cellules ne sont pas coupées par césure, ce qui laisse les mots entiers dans une
 *   colonne de contenu élargie.
 */
const TYPST_PRINT_RULES = [
  '// Keep a heading with the block that follows it.',
  '#show heading: set block(sticky: true)',
  '// Pandoc wraps a table in a figure, unbreakable by default: let the table continue',
  '// on the next page, between rows. Each row then stays whole (see table.cell below).',
  '#show figure.where(kind: table): set block(breakable: true)',
  '// A table row stays on one page: no cell is split across two pages.',
  '#set table.cell(breakable: false)',
  '// A row that may be taller than the page comes with breakable cells (see fitTableCells). It still moves',
  '// whole to the next page, each cell being one block, unless it fills most of a page (a header line',
  '// repeats above it): it then goes on from page to page.',
  '#show table.cell.where(breakable: true): it => layout(page-text => {',
  '  let whole = measure(it, width: page-text.width).height <= 0.75 * page-text.height',
  '  if whole { block(breakable: false, it) } else { it }',
  '})',
  '// No hyphenation in table cells: a wide content column gets whole words.',
  '#show table.cell: set text(hyphenate: false)',
  '// The paragraphs of a cell follow each other as the lines of one (the spacing is the leading).',
  '#show table.cell: set par(spacing: 0.65em)',
  '// A table of declared widths: small type, and spaces of their natural width.',
  '#let fitted-table(body) = {',
  `  set text(size: ${DECLARED_TABLE_TEXT_PT}pt)`,
  '  set par(justify: false)',
  '  body',
  '}',
  '// A word wider than its column (`room`) fills each line, after its separators when a piece fits on',
  '// a line, else letter by letter. Each line is a box: the word breaks between two of them, without a',
  '// character of its own in the text copied from the PDF.',
  '#let fitted-word(room, word) = context {',
  '  let fits(text) = measure(text).width <= room',
  '  if fits(word) { return word }',
  '  let lines = ("",)',
  '  for piece in word.matches(regex("[^@._/\\\\-]+[@._/\\\\-]*|[@._/\\\\-]+")) {',
  '    let parts = if fits(piece.text) { (piece.text,) } else { piece.text.clusters() }',
  '    for part in parts {',
  '      if fits(lines.last() + part) { lines.last() += part } else { lines.push(part) }',
  '    }',
  '  }',
  '  lines.filter(line => line != "").map(line => box(line)).join()',
  '}',
].join('\n');
const TYPST_PRINT_RULES_FILE = 'print-rules.typ';
/** The character references a writer of Markdown puts for the characters of a URL. */
const URL_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

type ExportConfig = {
  extension: 'pdf' | 'docx' | 'odt';
  mimeType: string;
  pandocTarget: 'pdf' | 'docx' | 'odt';
};

export type ExportImageFetchOptions = {
  imageFetchHeaders?: Record<string, string>;
  /**
   * Résolution interne d'une image de l'application (lecture du stockage, contrôlée
   * par les droits de l'appelant), prioritaire sur le téléchargement HTTP. Fournie
   * par les appelants qui disposent d'une identité et d'un contexte tenant ; son
   * absence laisse le comportement d'origine intact.
   */
  resolveInlineImage?: (rawTarget: string) => Promise<ResolvedExportImage | null>;
};

export type ResolvedExportImage = {
  buffer: Buffer;
  mimeType: string | null;
};

type ImageBudget = {
  downloadedBytes: number;
  inlinedBytes: number;
};

type AstImageContext = {
  opts?: ExportImageFetchOptions;
  cache: Map<string, string>;
  budget: ImageBudget;
};

@Injectable()
export class DocumentExportService {
  private readonly logger = new Logger(DocumentExportService.name);
  private readonly allowedImageHostPatterns = this.buildAllowedImageHostPatterns();
  private readonly mediaBaseUrl = this.resolveMediaBaseUrl();
  private readonly selfHostnames = this.buildSelfHostnames();

  async exportMarkdown(
    content: string,
    format: ExportFormat,
    title?: string,
    opts?: ExportImageFetchOptions,
  ): Promise<{ buffer: Buffer; mimeType: string; extension: string; filename: string }> {
    const normalized = String(content || '');
    const sizeBytes = Buffer.byteLength(normalized, 'utf8');
    if (!normalized.trim()) {
      throw new BadRequestException('content is required');
    }
    if (sizeBytes > MAX_EXPORT_CONTENT_BYTES) {
      throw new BadRequestException(`content exceeds ${MAX_EXPORT_CONTENT_BYTES} bytes`);
    }

    const config = this.getExportConfig(format);
    const safeTitle = this.sanitizeFilename(title || DEFAULT_FILENAME);

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanap-export-'));
    const inputFile = path.join(tempDir, 'input.md');
    const parsedAstFile = path.join(tempDir, 'parsed.json');
    const rewrittenAstFile = path.join(tempDir, 'rewritten.json');
    const outputFile = path.join(tempDir, `output.${config.extension}`);

    try {
      await fs.writeFile(inputFile, normalized, 'utf8');
      // The PDF header is written once per export. Inside the --sandbox, Pandoc may read the
      // files named on its command line, so this path is passed explicitly below.
      const printRulesFile = path.join(tempDir, TYPST_PRINT_RULES_FILE);
      if (config.pandocTarget === 'pdf') {
        await fs.writeFile(printRulesFile, TYPST_PRINT_RULES, 'utf8');
      }

      // Passe 1 — lecture seule. Le lecteur Pandoc résout lui-même les images par
      // référence et certaines balises HTML : c'est son arbre, et non une
      // reconnaissance textuelle du Markdown, qui fait autorité pour la validation.
      // Aucune ressource n'est chargée pendant cette passe.
      await this.runPandoc(
        ['--sandbox', '--from', 'gfm', '--to', 'json', '--output', parsedAstFile, inputFile],
        tempDir,
      );
      const parsedAst = await this.readAstFile(parsedAstFile, MAX_PARSED_AST_JSON_BYTES);
      this.applyDeclaredTableWidths(parsedAst);
      this.readBareUrls(parsedAst.blocks);
      if (config.pandocTarget === 'pdf') {
        this.fitTableCells(parsedAst.blocks);
        this.keepLeadingMarksAsText(parsedAst.blocks);
      }
      // A link to a heading that was renamed is a Typst label that does not exist.
      // `typst compile` then rejects the PDF. Drop that link before the writer runs.
      this.rewriteMissingInternalLinks(parsedAst);

      // Toutes les ressources sont validées puis incorporées ici : la passe 2 ne
      // verra plus que des data: URI produites par nos soins. Les métadonnées du
      // document sont écartées ; le titre reste fourni par l'application.
      await this.inlineAstImages(parsedAst, {
        opts,
        cache: new Map<string, string>(),
        budget: { downloadedBytes: 0, inlinedBytes: 0 },
      });

      const rewrittenAst = JSON.stringify(parsedAst);
      if (Buffer.byteLength(rewrittenAst, 'utf8') > MAX_REWRITTEN_AST_JSON_BYTES) {
        throw new BadRequestException('Document export is too large');
      }
      await fs.writeFile(rewrittenAstFile, rewrittenAst, 'utf8');

      const args = [
        '--sandbox',
        '--from',
        'json',
        '--to',
        config.pandocTarget,
        '--standalone',
        '--output',
        outputFile,
      ];
      if (title && title.trim()) {
        args.push('--metadata', `title=${title.trim()}`);
      }
      if (config.pandocTarget === 'pdf') {
        args.push(
          '--pdf-engine=typst',
          '--pdf-engine-opt=--font-path=/usr/share/fonts',
          '--pdf-engine-opt=--font-path=/usr/local/share/fonts',
          '--variable=mainfont:Noto Sans',
          '--variable=sansfont:Noto Sans',
          '--variable=monofont:DejaVu Sans Mono',
          `--include-in-header=${printRulesFile}`,
        );
      }
      args.push(rewrittenAstFile);

      await this.runPandoc(args, tempDir);

      if (config.pandocTarget === 'odt') {
        await this.normalizeOdtImageFrames(outputFile).catch((error: any) => {
          const message = String(error?.message || error || 'unknown error');
          this.logger.warn(`ODT image post-processing skipped: ${message}`);
        });
      }

      const buffer = await fs.readFile(outputFile);
      return {
        buffer,
        mimeType: config.mimeType,
        extension: config.extension,
        filename: `${safeTitle}.${config.extension}`,
      };
    } catch (error: any) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      const stderr = String(error?.stderr || error?.message || 'unknown error');
      this.logger.error(`Pandoc export failed (${format}): ${stderr}`);
      throw new InternalServerErrorException('Document export failed');
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * `--sandbox` limite les E/S des lecteurs et rédacteurs Pandoc aux fichiers
   * nommés sur la ligne de commande. Il ne limite ni les filtres ni la production
   * du PDF (moteur externe, ici Typst) et ne constitue donc pas un confinement de
   * processus : c'est une protection complémentaire. La garantie principale reste
   * qu'aucune ressource n'est résolue par Pandoc — tout est validé puis fourni
   * sous forme de data: URI. Pandoc, et Typst qu'il lance, reçoivent l'environnement
   * construit par `converterEnv` (common/converter-env.ts), rien d'autre de l'API.
   */
  private async runPandoc(args: string[], cwd: string): Promise<void> {
    await execFileAsync('pandoc', args, {
      cwd,
      env: await converterEnv(cwd),
      timeout: PANDOC_TIMEOUT_MS,
      maxBuffer: PANDOC_MAX_BUFFER_BYTES,
    });
  }

  private async readAstFile(file: string, maxBytes: number): Promise<any> {
    const stats = await fs.stat(file);
    if (stats.size > maxBytes) {
      throw new BadRequestException('Document export is too large');
    }
    const raw = await fs.readFile(file, 'utf8');
    try {
      return JSON.parse(raw);
    } catch {
      throw new InternalServerErrorException('Document export failed');
    }
  }

  private getExportConfig(format: ExportFormat): ExportConfig {
    switch (format) {
      case 'pdf':
        return {
          extension: 'pdf',
          mimeType: 'application/pdf',
          pandocTarget: 'pdf',
        };
      case 'docx':
        return {
          extension: 'docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          pandocTarget: 'docx',
        };
      case 'odt':
        return {
          extension: 'odt',
          mimeType: 'application/vnd.oasis.opendocument.text',
          pandocTarget: 'odt',
        };
      default:
        throw new BadRequestException('Unsupported export format');
    }
  }

  /**
   * Pandoc's GFM reader drops the pipe-table separator widths when it writes its JSON AST
   * (`ColWidthDefault` for every column), so a Markdown table cannot widen one column through
   * its dashes. A table declared with `<!-- kanap:table-widths=3,3,3,3,10 -->` on the line
   * before it gets the relative widths here, before the Typst pass. The marker is removed, and the
   * PDF keeps every word of that table inside its column (`fitTableCells`).
   */
  private applyDeclaredTableWidths(ast: any): void {
    if (!ast || typeof ast !== 'object') return;
    ast.blocks = this.rewriteTableWidths(ast.blocks);
  }

  private rewriteTableWidths(node: any): any {
    if (Array.isArray(node)) {
      const rewritten: any[] = [];
      for (let index = 0; index < node.length; index += 1) {
        const child = node[index];
        const weights = this.tableWidthMarker(child);
        const table = node[index + 1];
        if (weights && table?.t === 'Table') {
          const declared = this.setTableColumnWidths(table, weights);
          const fitted = this.rewriteTableWidths(table);
          // Only the Typst writer keeps these two blocks: the Word and ODT ones drop them.
          rewritten.push(...(declared
            ? [{ t: 'RawBlock', c: ['typst', '#fitted-table['] }, fitted, { t: 'RawBlock', c: ['typst', ']'] }]
            : [fitted]));
          index += 1;
          continue;
        }
        rewritten.push(this.rewriteTableWidths(child));
      }
      return rewritten;
    }
    if (!node || typeof node !== 'object') return node;
    for (const key of Object.keys(node)) {
      node[key] = this.rewriteTableWidths(node[key]);
    }
    return node;
  }

  private tableWidthMarker(block: any): number[] | null {
    if (!block || block.t !== 'RawBlock' || !Array.isArray(block.c) || block.c[0] !== 'html') return null;
    const match = String(block.c[1] ?? '').trim().match(/^<!--\s*kanap:table-widths=([0-9]+(?:\s*,\s*[0-9]+)*)\s*-->$/);
    if (!match) return null;
    const weights = match[1]
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value) && value > 0);
    return weights.length > 0 ? weights : null;
  }

  /** Gives the table its relative widths; false when they do not match its columns. */
  private setTableColumnWidths(table: any, weights: number[]): boolean {
    // Pandoc 3's Table node is [attr, caption, colspecs, head, bodies, foot]; older ASTs
    // started at the caption. Take the first array of column specs in either shape.
    const node = table?.c;
    const colspecIndex = Array.isArray(node?.[2]) && node.length >= 6 ? 2 : 1;
    const colspecs = node?.[colspecIndex];
    if (!Array.isArray(colspecs) || colspecs.length !== weights.length) return false;
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (!total) return false;
    node[colspecIndex] = colspecs.map((spec, index) => [
      Array.isArray(spec) ? spec[0] : { t: 'AlignDefault' },
      { t: 'ColWidth', c: weights[index] / total },
    ]);
    return true;
  }

  /**
   * Pandoc reads a bare URL (`https://host/a\_b?x=1&amp;y=2`) as it is written: its text and its target
   * keep the Markdown escapes and the character references, which every other text loses. Both are read
   * here as the rest of the document.
   */
  private readBareUrls(node: any): void {
    if (!node || typeof node !== 'object') return;
    const text = node.t === 'Link' && node.c?.[1]?.length === 1 && node.c[1][0].t === 'Str' ? String(node.c[1][0].c) : '';
    if (/^(https?:\/\/|www\.)/i.test(text) && String(node.c[2]?.[0]).endsWith(text)) {
      const read = (value: string) => decodeHtmlEntities(value.replace(/\\([!-/:-@[-`{-~]|$)/g, '$1'), { entities: URL_ENTITIES, numeric: true });
      node.c[1][0].c = read(text);
      node.c[2][0] = read(String(node.c[2][0]));
      return;
    }
    for (const value of Object.values(node)) this.readBareUrls(value);
  }

  /**
   * Pandoc writes a text that opens a table cell, a list item or a link as it is, and Typst reads its first
   * mark again: `3. Dez. 2026` became a numbered list, `- x` a bullet, `= x` a heading. An empty Typst
   * content before the mark keeps it a text. A list of the document is a list in the tree: it has no mark.
   */
  private keepLeadingMarksAsText(node: any): void {
    if (!node || typeof node !== 'object') return;
    for (const value of Object.values(node)) this.keepLeadingMarksAsText(value);
    if (!Array.isArray(node)) return;
    for (let index = node.length - 1; index >= 0; index -= 1) {
      const opens = index === 0 || node[index - 1]?.t === 'LineBreak' || node[index - 1]?.t === 'SoftBreak';
      if (opens && node[index]?.t === 'Str' && /^(\d+\.|[-+/]|=+)$/.test(node[index].c)) {
        node.splice(index, 0, { t: 'RawInline', c: ['typst', '#[]'] });
      }
    }
  }

  /**
   * Makes the text of the table cells fit a PDF, at a cost that stays in proportion to its length.
   * - A long text becomes several paragraphs, set as one: Typst takes ever longer for each line of a paragraph
   *   that grows.
   * - In a table of declared widths, a word that may be wider than its column becomes a call to `fitted-word`,
   *   which measures it. The others, nearly all of them, stay text: Typst refuses a rule applied to every word
   *   of a long cell.
   */
  private fitTableCells(node: any): void {
    if (!node || typeof node !== 'object') return;
    if (node.t !== 'Table') {
      for (const value of Object.values(node)) this.fitTableCells(value);
      return;
    }
    const [, , colspecs, head, bodies] = node.c;
    // Typst never splits a header line: one that long reads as the first line of the table.
    const isLong = (limit: number) => ([, cells]: any) => cells.some((cell: any) => this.textSize(cell[4]) > limit);
    if (bodies.length && head[1].some(isLong(MAX_HEADER_CELL_SIZE))) bodies[0][3].unshift(...head[1].splice(0));
    for (const row of [...head[1], ...bodies.flatMap((body: any) => body[3])]) {
      const mayOverflow = isLong(MAX_WHOLE_ROW_CELL_SIZE)(row);
      row[1].forEach((cell: any, index: number) => {
        if (mayOverflow) cell[0][2].push(['typst:breakable', 'true']);
        // Only a declared table carries widths: the GFM reader gives none.
        const width = colspecs[index]?.[1];
        if (width?.t === 'ColWidth') this.fitWords(cell[4], width.c * PDF_TEXT_WIDTH_PT - CELL_INSETS_PT);
        cell[4] = cell[4].flatMap((block: any) => this.splitLongText(block));
      });
    }
  }

  /** The characters of a text. A line break counts for a short line, an image for a tall text. */
  private textSize(node: any): number {
    if (!node || typeof node !== 'object') return 0;
    if (node.t === 'Str') return node.c.length;
    if (node.t === 'Code' || node.t === 'Math' || node.t === 'RawInline') return node.c[1].length;
    if (node.t === 'LineBreak') return 4;
    if (node.t === 'Image') return MAX_WHOLE_ROW_CELL_SIZE + 1;
    return Object.values(node).reduce((sum: number, value) => sum + this.textSize(value), 0);
  }

  private fitWords(node: any, room: number): void {
    if (!node || typeof node !== 'object') return;
    if (node.t === 'Str' && node.c.length * DECLARED_TABLE_TEXT_PT > room) {
      const word = node.c.replace(/["\\]/g, '\\$&');
      node.t = 'RawInline';
      node.c = ['typst', `#fitted-word(${room.toFixed(2)}pt, "${word}");`];
      return;
    }
    for (const value of Object.values(node)) this.fitWords(value, room);
  }

  /** Cuts at a line break of the text when there is one in reach, else between two words. */
  private splitLongText(block: any): any[] {
    if (block.t !== 'Plain' || block.c.length <= MAX_CELL_PARAGRAPH_INLINES) return [block];
    const parts: any[] = [];
    let start = 0;
    while (block.c.length - start > MAX_CELL_PARAGRAPH_INLINES) {
      const reach = block.c.slice(start, start + MAX_CELL_PARAGRAPH_INLINES);
      const lastOf = (...types: string[]) => reach.findLastIndex((inline: any) => types.includes(inline.t));
      const lineBreak = lastOf('LineBreak');
      const cut = lineBreak > 0 ? lineBreak : lastOf('Space', 'SoftBreak');
      if (cut <= 0) break;
      parts.push({ t: 'Para', c: reach.slice(0, cut) });
      start += cut + 1;
    }
    return [...parts, { t: 'Para', c: block.c.slice(start) }];
  }

  /**
   * Pandoc turns `[text](#id)` into a Typst label reference (`#link(<id>)`).
   * Typst stops when that label is not in the document (`label <id> does not
   * exist`), which is what a renamed or removed heading leaves behind. The
   * link is replaced by its own text, formatting included. A link whose target
   * is an identifier of this document stays a link, and so does every target
   * that does not start with `#` (an external URL, another file).
   *
   * The Typst writer percent-decodes the identifier one `%HH` byte at a time
   * before it builds the label (`Network.URI.unEscapeString`). The comparison
   * uses that same decoding. A heading's identifier is the first field of its
   * attribute, and the attribute follows the level (`c[1]`); on a Div or a
   * Span the attribute is `c[0]`.
   */
  private rewriteMissingInternalLinks(ast: any): void {
    if (!ast || typeof ast !== 'object') return;
    const identifiers = new Set<string>();
    this.collectDocumentIdentifiers(ast, identifiers);
    ast.blocks = this.rewriteMissingLinkNodes(ast.blocks, identifiers);
  }

  private collectDocumentIdentifiers(node: any, identifiers: Set<string>): void {
    if (Array.isArray(node)) {
      for (const child of node) this.collectDocumentIdentifiers(child, identifiers);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const label = this.documentIdentifier(node);
    if (label) identifiers.add(label);
    for (const value of Object.values(node)) this.collectDocumentIdentifiers(value, identifiers);
  }

  /** Typst label of a Header, Div or Span, or null when that node defines none. */
  private documentIdentifier(node: any): string | null {
    if (!node || typeof node !== 'object' || !Array.isArray(node.c)) return null;
    const attr = node.t === 'Header' ? node.c[1]
      : node.t === 'Div' || node.t === 'Span' ? node.c[0]
      : null;
    if (!Array.isArray(attr) || typeof attr[0] !== 'string' || attr[0].length === 0) return null;
    const label = this.typstLabelName(attr[0]);
    return label.length > 0 ? label : null;
  }

  /**
   * Decoded fragment of an internal link. Empty for a bare `#`, which names
   * no identifier. Null when the target is not internal (it has no leading `#`).
   */
  private internalLinkLabel(target: string): string | null {
    const value = String(target ?? '').trim();
    if (!value.startsWith('#')) return null;
    return this.typstLabelName(value.slice(1));
  }

  /** Percent-decoding of one `%HH` byte, matching Pandoc's `unEscapeString`. */
  private typstLabelName(ident: string): string {
    return String(ident ?? '').replace(/%([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  }

  private rewriteMissingLinkNodes(node: any, identifiers: Set<string>): any {
    if (Array.isArray(node)) {
      const rewritten: any[] = [];
      for (const child of node) {
        // Nested arrays (attributes, table rows, list items) stay nested.
        if (Array.isArray(child)) {
          rewritten.push(this.rewriteMissingLinkNodes(child, identifiers));
          continue;
        }
        // `null` and scalars are significant (an empty Maybe, a heading level).
        if (child === null || typeof child !== 'object') {
          rewritten.push(child);
          continue;
        }
        // A dropped link is replaced by its inlines, which splice in here.
        const value = this.rewriteMissingLinkNodes(child, identifiers);
        if (Array.isArray(value)) rewritten.push(...value);
        else rewritten.push(value);
      }
      return rewritten;
    }
    if (!node || typeof node !== 'object') return node;

    if (node.t === 'Link' && Array.isArray(node.c) && Array.isArray(node.c[2])) {
      const label = this.internalLinkLabel(String(node.c[2][0] ?? ''));
      if (label !== null && !identifiers.has(label)) {
        const inlines = Array.isArray(node.c[1]) ? node.c[1] : [];
        return this.rewriteMissingLinkNodes(inlines, identifiers);
      }
    }

    for (const key of Object.keys(node)) {
      node[key] = this.rewriteMissingLinkNodes(node[key], identifiers);
    }
    return node;
  }

  private async inlineAstImages(ast: any, ctx: AstImageContext): Promise<void> {
    if (!ast || typeof ast !== 'object') return;
    ast.blocks = await this.rewriteImageNodes(ast.blocks, ctx);
    ast.meta = {};
  }

  /**
   * Parcours récursif de l'arbre : tout nœud Image — quelle que soit la syntaxe
   * d'origine, y compris les images par référence que seul le lecteur Pandoc
   * résout — est remplacé par une ressource validée par nos soins.
   */
  private async rewriteImageNodes(node: any, ctx: AstImageContext): Promise<any> {
    if (Array.isArray(node)) {
      const rewritten: any[] = [];
      for (const child of node) {
        // Les tableaux imbriqués de l'AST (attributs, listes d'inlines, lignes de
        // tableau…) sont des données : ils restent imbriqués tels quels.
        if (Array.isArray(child)) {
          rewritten.push(await this.rewriteImageNodes(child, ctx));
          continue;
        }
        // `null` et les valeurs scalaires sont signifiants dans l'AST (un `Maybe`
        // vide, un niveau de titre…) : ils sont recopiés sans modification.
        if (child === null || typeof child !== 'object') {
          rewritten.push(child);
          continue;
        }
        // Un nœud remplacé par plusieurs nœuds (images issues de HTML brut, texte
        // de remplacement d'une image) est inséré à la place de l'original.
        const value = await this.rewriteImageNodes(child, ctx);
        if (Array.isArray(value)) rewritten.push(...value);
        else rewritten.push(value);
      }
      return rewritten;
    }

    if (!node || typeof node !== 'object') return node;

    if (node.t === 'Image' && Array.isArray(node.c) && Array.isArray(node.c[2])) {
      const alt = Array.isArray(node.c[1]) ? node.c[1] : [];
      const rawTarget = String(node.c[2][0] ?? '');
      if (!rawTarget.trim()) {
        // Cible vide : il n'y a aucune ressource à charger. L'image est remplacée
        // par son texte de remplacement plutôt que de faire échouer l'export sur
        // une syntaxe incomplète. Ce texte peut lui-même contenir des images.
        return this.rewriteImageNodes(alt, ctx);
      }
      node.c[2] = [await this.imageTargetToDataUri(rawTarget, ctx), node.c[2][1] ?? ''];
      // Pas de retour anticipé : le texte alternatif est lui aussi parcouru, car
      // `![a ![b](cible)](cible)` y imbrique un nœud Image qui doit passer par la
      // même validation.
    }

    if ((node.t === 'RawInline' || node.t === 'RawBlock') && Array.isArray(node.c) && node.c[0] === 'html') {
      const images = await this.extractHtmlImages(String(node.c[1] ?? ''), ctx);
      if (images.length > 0) {
        // Les sorties bureautiques ignorent le HTML brut : les images qu'il
        // contient étaient donc perdues. On les réinjecte comme nœuds Image,
        // validés par la même voie que les images Markdown.
        return node.t === 'RawBlock' ? images.map((image) => ({ t: 'Para', c: [image] })) : images;
      }
      return node;
    }

    for (const key of Object.keys(node)) {
      node[key] = await this.rewriteImageNodes(node[key], ctx);
    }
    return node;
  }

  private async extractHtmlImages(html: string, ctx: AstImageContext): Promise<any[]> {
    const images: any[] = [];
    const regex = new RegExp(HTML_IMAGE_RE.source, 'gi');
    // Every tag ends with ">": the text after the last one holds none.
    const searched = html.slice(0, html.lastIndexOf('>') + 1);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(searched)) !== null) {
      const rawSrc = this.readHtmlAttribute(match[0], 'src');
      if (!rawSrc || !rawSrc.trim()) continue;
      const alt = this.readHtmlAttribute(match[0], 'alt') || '';
      const target = await this.imageTargetToDataUri(rawSrc, ctx);
      images.push({
        t: 'Image',
        c: [['', [], []], alt ? [{ t: 'Str', c: alt }] : [], [target, '']],
      });
    }
    return images;
  }

  private async imageTargetToDataUri(rawTarget: string, ctx: AstImageContext): Promise<string> {
    const cacheKey = String(rawTarget ?? '').trim();
    const cached = ctx.cache.get(cacheKey);
    if (cached) {
      this.accountInlinedImage(cached, ctx);
      return cached;
    }

    // Le résolveur interne passe **avant** la validation d'hôte : une image servie
    // depuis notre stockage n'a ni hôte à autoriser ni requête à émettre, ce qui la
    // rend insensible à APP_URL et à la liste d'hôtes. Tout le reste garde le
    // comportement d'origine, validation comprise (chemin local, data: d'auteur,
    // schéma non HTTP, hôte hors allowlist → BadRequestException).
    const internal = await ctx.opts?.resolveInlineImage?.(cacheKey);
    const dataUri = internal
      ? this.dataUriFromResolvedImage(internal, ctx)
      : await this.fetchImageAsDataUri(this.normalizeAndValidateImageTarget(rawTarget), ctx);

    ctx.cache.set(cacheKey, dataUri);
    this.accountInlinedImage(dataUri, ctx);
    return dataUri;
  }

  private dataUriFromResolvedImage(image: ResolvedExportImage, ctx: AstImageContext): string {
    // Une image lue depuis le stockage consomme la même mémoire qu'une image
    // téléchargée : elle entre donc dans le même budget total.
    ctx.budget.downloadedBytes += image.buffer.length;
    if (ctx.budget.downloadedBytes > MAX_IMAGE_BYTES_TOTAL) {
      throw new BadRequestException('Exported images exceed the size budget');
    }
    return this.toDataUri(image.buffer, this.resolveImageMimeType(image.buffer, image.mimeType || ''));
  }

  private accountInlinedImage(dataUri: string, ctx: AstImageContext): void {
    // Une image répétée est incorporée autant de fois que d'occurrences : le budget
    // porte donc sur les incorporations, pas sur les téléchargements uniques.
    ctx.budget.inlinedBytes += dataUri.length;
    if (ctx.budget.inlinedBytes > MAX_INLINED_IMAGE_BYTES) {
      throw new BadRequestException('Exported images exceed the size budget');
    }
  }

  private readHtmlAttribute(tag: string, attrName: string): string | null {
    const pattern = new RegExp(
      `\\b${attrName}\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))`,
      'i',
    );
    const match = String(tag || '').match(pattern);
    const raw = String(match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
    if (!raw) return null;
    return decodeHtmlEntities(raw, { entities: EXPORT_ATTRIBUTE_ENTITIES });
  }

  /**
   * Télécharge une ressource autorisée et l'encode en data: URI. La lecture est
   * bornée pendant le transfert : ni la taille annoncée ni la taille réelle ne
   * peuvent faire dépasser les budgets mémoire du processus.
   */
  private async fetchImageAsDataUri(target: string, ctx: AstImageContext): Promise<string> {
    const candidates = this.buildImageFetchCandidates(target);
    let lastError = '';

    for (const candidate of candidates) {
      let response: Response;
      try {
        const parsed = new URL(candidate);
        this.assertAllowedImageHost(parsed.hostname);
        response = await fetch(candidate, {
          headers: this.imageFetchHeadersFor(candidate, ctx),
          redirect: 'error',
          signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
        });
      } catch (error: any) {
        lastError = String(error?.message || error || 'fetch failed');
        continue;
      }

      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        await this.cancelStream(response.body);
        continue;
      }

      const responseContentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (responseContentType && !responseContentType.startsWith('image/') && responseContentType !== 'application/octet-stream' && responseContentType !== 'application/pdf') {
        lastError = `unexpected content-type: ${responseContentType}`;
        await this.cancelStream(response.body);
        continue;
      }

      const remainingTotal = MAX_IMAGE_BYTES_TOTAL - ctx.budget.downloadedBytes;
      const buffer = await this.readImageBody(response, target, remainingTotal);
      if (buffer.length === 0) {
        lastError = 'empty image payload';
        continue;
      }

      ctx.budget.downloadedBytes += buffer.length;
      return this.toDataUri(buffer, this.resolveImageMimeType(buffer, responseContentType));
    }

    const suffix = lastError ? ` (${lastError})` : '';
    throw new BadRequestException(`Unable to fetch image: ${target}${suffix}`);
  }

  /**
   * Le cookie de session n'est transmis qu'aux cibles de notre propre
   * infrastructure (self hosts et boucle locale) : il n'a aucune raison d'aller
   * vers un CDN tiers, même présent dans la liste autorisée.
   */
  private imageFetchHeadersFor(candidate: string, ctx: AstImageContext): Record<string, string> | undefined {
    const configured = ctx.opts?.imageFetchHeaders;
    if (!configured) return undefined;
    try {
      const host = new URL(candidate).hostname.toLowerCase();
      if (this.selfHostnames.has(host) || LOOPBACK_HOSTS.has(host)) return configured;
    } catch {
      // Candidat illisible : aucun en-tête transmis.
    }
    return undefined;
  }

  private async readImageBody(
    response: Response,
    target: string,
    remainingTotalBytes: number,
  ): Promise<Buffer> {
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES_PER_IMAGE) {
      await this.cancelStream(response.body);
      throw new BadRequestException(`Image too large for export: ${target}`);
    }
    if (remainingTotalBytes <= 0) {
      await this.cancelStream(response.body);
      throw new BadRequestException('Exported images exceed the size budget');
    }

    const body = response.body as any;
    // Attention : appeler `body.getReader()` ici verrouillerait le flux avant de le
    // confier au lecteur partagé. On se contente donc de vérifier sa présence.
    if (!body || typeof body.getReader !== 'function') {
      // Corps non diffusé (réponse vide) : le contrôle a posteriori reste appliqué.
      const fallback = Buffer.from(await response.arrayBuffer());
      this.assertImageBytesWithinCaps(fallback.length, remainingTotalBytes, target);
      return fallback;
    }

    try {
      // Lecture bornée partagée avec les flux du stockage objet : le compteur est
      // incrémenté à chaque morceau et l'annulation passe par le lecteur (`body`
      // étant verrouillé, `body.cancel()` laisserait la connexion ouverte).
      return await readStreamWithCaps(
        { web: body },
        { maxBytes: MAX_IMAGE_BYTES_PER_IMAGE, remainingTotalBytes },
      );
    } catch (error) {
      if (error instanceof StreamLimitError) {
        throw new BadRequestException(
          error.failure === 'per-resource'
            ? `Image too large for export: ${target}`
            : 'Exported images exceed the size budget',
        );
      }
      throw error;
    }
  }

  private assertImageBytesWithinCaps(total: number, remainingTotalBytes: number, target: string): void {
    if (total > MAX_IMAGE_BYTES_PER_IMAGE) {
      throw new BadRequestException(`Image too large for export: ${target}`);
    }
    if (total > remainingTotalBytes) {
      throw new BadRequestException('Exported images exceed the size budget');
    }
  }

  /**
   * Annule un transfert abandonné pour ne pas laisser une connexion ouverte :
   * budget dépassé, type refusé, erreur de lecture. Accepte un `ReadableStream`
   * ou le lecteur qui le verrouille — dans ce second cas, seul `reader.cancel()`
   * atteint réellement la source.
   */
  private async cancelStream(source: { cancel?: () => Promise<void> } | null | undefined): Promise<void> {
    try {
      await source?.cancel?.();
    } catch {
      // Flux déjà consommé, annulé ou verrouillé : rien à faire de plus.
    }
  }

  private toDataUri(buffer: Buffer, mimeType: string): string {
    return `data:${mimeType};base64,${buffer.toString('base64')}`;
  }

  private resolveImageMimeType(buffer: Buffer, declaredContentType: string): string {
    // Le type réel prime : Pandoc et Typst doivent pouvoir décoder la ressource
    // même si le serveur annonce application/octet-stream ou un type erroné.
    const sniffed = this.sniffImageMimeType(buffer);
    if (sniffed) return sniffed;
    return declaredContentType || 'application/octet-stream';
  }

  private sniffImageMimeType(buffer: Buffer): string | null {
    const startsWith = (bytes: number[], offset = 0) =>
      buffer.length >= offset + bytes.length &&
      bytes.every((byte, index) => buffer[offset + index] === byte);

    if (startsWith([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
    if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
    if (startsWith([0x42, 0x4d])) return 'image/bmp';
    if (
      startsWith([0x52, 0x49, 0x46, 0x46]) &&
      buffer.length >= 12 &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (startsWith([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';

    const head = buffer.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      return 'image/svg+xml';
    }

    return null;
  }

  private buildImageFetchCandidates(target: string): string[] {
    const candidates: string[] = [];
    const seen = new Set<string>();
    const add = (value: string) => {
      const trimmed = String(value || '').trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      candidates.push(trimmed);
    };

    const parsed = new URL(target);
    const hasApiPrefix = parsed.pathname.startsWith('/api/');
    const backendPort = String(process.env.PORT || '8080').trim() || '8080';
    const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());

    add(parsed.toString());

    if (hasApiPrefix) {
      const stripped = new URL(parsed.toString());
      stripped.pathname = stripped.pathname.replace(/^\/api/, '') || '/';
      add(stripped.toString());
    }

    if (isLoopback && parsed.port !== backendPort) {
      const backendDirect = new URL(parsed.toString());
      backendDirect.port = backendPort;
      add(backendDirect.toString());

      if (hasApiPrefix) {
        const backendStripped = new URL(backendDirect.toString());
        backendStripped.pathname = backendStripped.pathname.replace(/^\/api/, '') || '/';
        add(backendStripped.toString());
      }
    }

    const isSelfHost = this.selfHostnames.has(parsed.hostname.toLowerCase());
    if (isSelfHost && !isLoopback) {
      const backendDirect = new URL(parsed.toString());
      backendDirect.protocol = 'http:';
      backendDirect.hostname = '127.0.0.1';
      backendDirect.port = backendPort;
      add(backendDirect.toString());

      if (hasApiPrefix) {
        const backendStripped = new URL(backendDirect.toString());
        backendStripped.pathname = backendStripped.pathname.replace(/^\/api/, '') || '/';
        add(backendStripped.toString());
      }
    }

    return candidates;
  }

  private async normalizeOdtImageFrames(odtPath: string): Promise<void> {
    const archive = openBoundedArchive(odtPath);
    const zip = archive.zip;
    const entry = zip.getEntry('content.xml');
    if (!entry) return;

    const originalXml: string = archive.readText(entry);
    let changed = false;
    const updatedXml = originalXml.replace(/<draw:frame\b[^>]*>/gi, (tag) => {
      const widthMatch = tag.match(/\bsvg:width="([^"]+)"/i);
      if (!widthMatch) return tag;

      const widthCm = this.odtSizeToCm(widthMatch[1]);
      if (!widthCm || widthCm <= ODT_MAX_IMAGE_WIDTH_CM) return tag;

      const ratio = ODT_MAX_IMAGE_WIDTH_CM / widthCm;
      let updatedTag = tag.replace(
        /\bsvg:width="[^"]+"/i,
        `svg:width="${this.cmToOdtSize(ODT_MAX_IMAGE_WIDTH_CM)}"`,
      );

      const heightMatch = updatedTag.match(/\bsvg:height="([^"]+)"/i);
      if (heightMatch) {
        const heightCm = this.odtSizeToCm(heightMatch[1]);
        if (heightCm) {
          updatedTag = updatedTag.replace(
            /\bsvg:height="[^"]+"/i,
            `svg:height="${this.cmToOdtSize(heightCm * ratio)}"`,
          );
        }
      }

      if (updatedTag !== tag) changed = true;
      return updatedTag;
    });

    if (!changed) return;
    zip.updateFile('content.xml', Buffer.from(updatedXml, 'utf8'));
    zip.writeZip(odtPath);
  }

  private odtSizeToCm(value: string): number | null {
    const match = String(value || '').trim().match(ODT_SIZE_RE);
    if (!match) return null;
    const size = Number(match[1]);
    if (!Number.isFinite(size) || size <= 0) return null;
    const unit = String(match[2] || '').toLowerCase();
    switch (unit) {
      case 'cm':
        return size;
      case 'mm':
        return size / 10;
      case 'in':
        return size * 2.54;
      case 'pt':
        return size * (2.54 / 72);
      case 'px':
        return size * (2.54 / 96);
      default:
        return null;
    }
  }

  private cmToOdtSize(cm: number): string {
    const normalized = Math.max(0.01, Math.round(cm * 100) / 100);
    const text = Number.isInteger(normalized)
      ? normalized.toFixed(0)
      : normalized.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return `${text}cm`;
  }

  private normalizeAndValidateImageTarget(rawTarget: string): string {
    const target = String(rawTarget || '').trim();
    if (!target) {
      throw new BadRequestException('Image URL cannot be empty');
    }

    // Les data: URI sont produits par le service après validation, jamais acceptés
    // en entrée : c'est ce qui garantit qu'une cible fournie par l'auteur passe
    // toujours par la liste d'hôtes autorisés.
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(target)) {
      throw new BadRequestException('Inline base64 images are not supported. Upload image attachments first.');
    }
    if (/^data:/i.test(target)) {
      throw new BadRequestException('Unsupported image URI scheme');
    }

    if (/^\/\//.test(target)) {
      const parsed = new URL(`https:${target}`);
      this.assertAllowedImageHost(parsed.hostname);
      return parsed.toString();
    }

    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      const parsed = new URL(target);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new BadRequestException('Unsupported image URI scheme');
      }
      this.assertAllowedImageHost(parsed.hostname);
      return parsed.toString();
    }

    if (target.startsWith('/')) {
      if (!this.mediaBaseUrl) {
        throw new BadRequestException('Relative image URLs require EXPORT_MEDIA_BASE_URL or APP_BASE_URL');
      }
      const parsed = new URL(target, this.mediaBaseUrl);
      this.assertAllowedImageHost(parsed.hostname);
      return parsed.toString();
    }

    throw new BadRequestException('Only absolute HTTP(S) or root-relative image URLs are allowed');
  }

  private resolveMediaBaseUrl(): string | null {
    const candidates = [
      process.env.EXPORT_MEDIA_BASE_URL,
      process.env.APP_URL,
      process.env.APP_BASE_URL,
      process.env.PUBLIC_APP_URL,
    ];
    for (const candidate of candidates) {
      const raw = String(candidate || '').trim();
      if (!raw) continue;
      try {
        return new URL(raw).origin;
      } catch {
        // ignore malformed entries
      }
    }
    return null;
  }

  private buildSelfHostnames(): Set<string> {
    const hosts = new Set<string>();
    for (const candidate of [
      process.env.EXPORT_MEDIA_BASE_URL,
      process.env.APP_URL,
      process.env.APP_BASE_URL,
      process.env.PUBLIC_APP_URL,
    ]) {
      const raw = String(candidate || '').trim();
      if (!raw) continue;
      try {
        hosts.add(new URL(raw).hostname.toLowerCase());
      } catch {
        // ignore malformed entries
      }
    }
    return hosts;
  }

  private buildAllowedImageHostPatterns(): string[] {
    const patterns = new Set<string>();
    const rawList = String(process.env.EXPORT_ALLOWED_IMAGE_HOSTS || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);

    for (const entry of rawList) {
      patterns.add(this.normalizeHostPattern(entry));
    }

    const urlCandidates = [
      process.env.EXPORT_MEDIA_BASE_URL,
      process.env.APP_URL,
      process.env.APP_BASE_URL,
      process.env.PUBLIC_APP_URL,
    ];
    for (const candidate of urlCandidates) {
      const raw = String(candidate || '').trim();
      if (!raw) continue;
      try {
        patterns.add(new URL(raw).hostname.toLowerCase());
      } catch {
        // ignore malformed entries
      }
    }

    if (this.allowLoopbackImageHosts()) {
      for (const host of LOOPBACK_HOSTS) {
        patterns.add(host);
      }
    }

    return [...patterns];
  }

  private allowLoopbackImageHosts(): boolean {
    const raw = process.env.EXPORT_ALLOW_LOOPBACK_IMAGE_HOSTS;
    if (raw !== undefined) return parseBoolean(raw);
    return isDevelopmentEnv();
  }

  private normalizeHostPattern(pattern: string): string {
    const value = String(pattern || '').trim().toLowerCase();
    if (!value) return '';
    if (value.includes('://')) {
      try {
        return new URL(value).hostname.toLowerCase();
      } catch {
        return value;
      }
    }
    return value;
  }

  private assertAllowedImageHost(hostname: string): void {
    const host = String(hostname || '').trim().toLowerCase();
    if (!host) {
      throw new BadRequestException('Invalid image host');
    }

    const allowed = this.allowedImageHostPatterns.some((pattern) => {
      if (!pattern) return false;
      if (pattern.startsWith('*.')) {
        const suffix = pattern.slice(1).toLowerCase(); // ".example.com"
        return host.endsWith(suffix) && host.length > suffix.length;
      }
      return host === pattern;
    });

    if (!allowed) {
      throw new BadRequestException(`Image host is not allowed: ${host}`);
    }
  }

  private sanitizeFilename(value: string): string {
    const cleaned = String(value || DEFAULT_FILENAME)
      .trim()
      .replace(/[^\w.-]+/g, '_')
      .replace(/^_+/, '')
      .replace(trailingRun('_', false), '');
    return cleaned || DEFAULT_FILENAME;
  }
}
