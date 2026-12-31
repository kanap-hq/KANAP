import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadSvgAsPng } from './svgToPng';

const downloadBlob = vi.hoisted(() => vi.fn());
vi.mock('./downloadBlob', () => ({ downloadBlob }));

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>Été & # 100 %</text></svg>';
const FILE = new Blob(['png'], { type: 'image/png' });
let sources: string[];
let readable: boolean;
let file: Blob | null;

describe('downloadSvgAsPng', () => {
  beforeEach(() => {
    sources = [];
    readable = true;
    file = FILE;
    downloadBlob.mockReset();
    vi.stubGlobal('Image', class {
      onload?: () => void;
      onerror?: () => void;
      set src(value: string) {
        sources.push(value);
        queueMicrotask(() => (readable ? this.onload?.() : this.onerror?.()));
      }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ scale() {}, fillRect() {}, drawImage() {} } as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(file));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('reads the drawing from a data: address and names the file', async () => {
    await downloadSvgAsPng({ svg: SVG, width: 10, height: 10 }, 'map');
    expect(sources).toHaveLength(1);
    expect(sources[0].startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(sources[0].slice(sources[0].indexOf(',') + 1))).toBe(SVG);
    expect(downloadBlob).toHaveBeenCalledWith(FILE, 'map.png');
  });

  it('rejects without a file when the drawing cannot be read or the picture written', async () => {
    readable = false;
    await expect(downloadSvgAsPng({ svg: SVG, width: 10, height: 10 }, 'map')).rejects.toThrow();
    readable = true;
    file = null;
    await expect(downloadSvgAsPng({ svg: SVG, width: 10, height: 10 }, 'map')).rejects.toThrow();
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});
