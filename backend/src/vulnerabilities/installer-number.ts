import { VMWARE_UPDATE_PRODUCTS, withEsxiBuild } from './vmware-versions';

/**
 * The number a publisher gives to a release, from the one an installer or a person writes for it. An
 * inventory of Windows reads the installer's own number, larger than any fix: compared as it is, it
 * would say that everything is fixed. Any other text is unchanged, and the link keeps what it was given.
 */
export function publishedNumber(number: string, products: readonly string[]): string {
  if (products.includes('a:python:python')) return pythonRelease(number);
  const written = products.some((product) => VMWARE_UPDATE_PRODUCTS.has(product)) ? withEsxiBuild(number) : number;
  return products.some((product) => product.startsWith('o:microsoft:windows')) ? windowsBuild(written) : written;
}

/** What Python writes behind a release, as its installer counts it: `a1` is 101, `rc2` is 122, a final release 150. */
const PYTHON_LEVELS: ReadonlyArray<[number, string]> = [[150, ''], [120, 'rc'], [110, 'b'], [100, 'a']];

/** `3.12.3150.0` is Python 3.12.3, `3.13.1150.0` is 3.13.1 and `3.13.122.0` is 3.13.0rc2: the third number holds the release and its level. */
function pythonRelease(number: string): string {
  const read = /^(\d+\.\d+)\.(\d{3,6})(?:\.\d+)?$/.exec(number.trim());
  if (!read || Number(read[2]) < 100) return number;
  const level = Number(read[2]) % 1000;
  const [from, word] = PYTHON_LEVELS.find(([start]) => level >= start) ?? [0, ''];
  return `${read[1]}.${Math.floor(Number(read[2]) / 1000)}${word && `${word}${level - from}`}`;
}

/** The first two numbers of a build, for those that are not of Windows 10 and later. */
const WINDOWS_RELEASES: Readonly<Record<string, string>> = { 6002: '6.0', 6003: '6.0', 7601: '6.1', 9200: '6.2', 9600: '6.3' };

/** `20348.6019`, or the same behind `OS Build` (`winver`, the pages of Microsoft): `10.0.20348.6019`. */
function windowsBuild(number: string): string {
  const [, build, level] = /(?:^|\bbuild\s+)(\d{4,5})\.(\d{1,5})\)?$/i.exec(number.trim()) ?? [];
  if (!build) return number;
  const release = WINDOWS_RELEASES[build] ?? (Number(build) >= 10000 ? '10.0' : null);
  return release ? `${release}.${build}.${level}` : number;
}

/**
 * Whether an installed number and a bound count their third part apart: `5.17.31030`, the build Zoom gives
 * to its installer, and a fix in 5.17.10. The first two numbers are the same, and nothing says the rest.
 */
export function inAnotherScale(installed: readonly number[], bound: readonly number[]): boolean {
  return installed.length > 2 && bound.length > 2 && installed[0] === bound[0] && installed[1] === bound[1] && installed[2] >= 1000 && bound[2] < 100;
}
