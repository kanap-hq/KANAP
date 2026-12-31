import { downloadBlob } from './downloadBlob';

export type SvgPicture = {
  /** The whole SVG document, as text. */
  svg: string;
  width: number;
  height: number;
  /** Pixels of the file per pixel of the drawing. */
  scale?: number;
  background?: string;
};

/**
 * Draws an SVG document on a canvas and downloads it as a PNG. Rejects when the browser cannot
 * read the drawing or write the file: the caller tells the person.
 *
 * The drawing is read from a `data:` address. From a `blob:` one, the browser refuses to write a
 * canvas that holds HTML (`foreignObject`), whatever the policy of the web server.
 */
export async function downloadSvgAsPng(picture: SvgPicture, fileName: string): Promise<void> {
  const { svg, width, height, scale = 1, background } = picture;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No drawing context');

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The drawing could not be read'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  ctx.imageSmoothingEnabled = false;
  ctx.scale(scale, scale);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(image, 0, 0);

  const file = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  if (!file) throw new Error('The picture could not be written');
  downloadBlob(file, `${fileName}.png`);
}
