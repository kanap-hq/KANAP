import type { PackageFamily } from './package-version-order';
import { readLines } from './public-files';

/**
 * What a distribution's list of packages (`Packages.xz`, Alpine's `APKINDEX`) says of each source: its versions, and the
 * packages it builds. The inventory of a server names packages, the advisories name sources.
 */
export type IndexedSource = {
  source: string;
  versions: string[];
  packages: string[];
  /** The packages whose version is not their source's (`libldb2` of samba): package, its version, the source's. */
  other: Array<[string, string, string]>;
};

/** A package rebuilt without a change of its source: `1.2.3-4+b2` is source 1.2.3-4. */
export const withoutRebuild = (version: string): string => version.replace(/\+b\d+$/, '');

/** How each family writes the name, the version and the source of a package. */
const FIELDS: Record<Exclude<PackageFamily, 'rpm'>, [name: string, version: string, source: string]> = {
  deb: ['Package: ', 'Version: ', 'Source: '],
  apk: ['P:', 'V:', 'o:'],
};

export async function readPackageIndex(bytes: AsyncIterable<Buffer>, family: Exclude<PackageFamily, 'rpm'> = 'deb'): Promise<IndexedSource[]> {
  const [nameField, versionField, sourceField] = FIELDS[family];
  const sources = new Map<string, { versions: Set<string>; packages: Set<string>; other: Array<[string, string, string]> }>();
  let name = '';
  let version = '';
  let source = '';
  const close = () => {
    if (name && version) {
      // `Source: samba (2:4.19.5+dfsg-4ubuntu9.4)`: without the field, the source has the package's name and version.
      const [, sourceName, sourceVersion] = /^(\S+)(?:\s+\(([^)]+)\))?/.exec(source) ?? [null, name, undefined];
      const built = sourceVersion ?? withoutRebuild(version);
      let entry = sources.get(sourceName!);
      if (!entry) sources.set(sourceName!, entry = { versions: new Set(), packages: new Set(), other: [] });
      entry.versions.add(built);
      entry.packages.add(name);
      if (withoutRebuild(version) !== built) entry.other.push([name, version, built]);
    }
    name = '';
    version = '';
    source = '';
  };
  await readLines(bytes, (line) => {
    if (line === '') close();
    else if (line.startsWith(nameField)) name = line.slice(nameField.length).trim();
    else if (line.startsWith(versionField)) version = line.slice(versionField.length).trim();
    else if (line.startsWith(sourceField)) source = line.slice(sourceField.length).trim();
  });
  close();
  if (sources.size === 0) throw new Error('The list of packages is empty');
  return Array.from(sources, ([key, entry]) => ({ source: key, versions: [...entry.versions], packages: [...entry.packages], other: entry.other }));
}
