import { softwarePath, type SoftwareKind } from './softwareKind';

/** An application a followed software is (`software_of`), among those the person reads. */
export type SoftwareApplication = { id: string; reference: string | null; name: string };
/** A technology, a utility or the software of an application, as the API names it on a row. An answer without `kind` is a technology. */
export type SoftwareSubject = { id: string; kind?: SoftwareKind; reference: string | null; name: string };

export type SoftwareRecordView = {
  kind: SoftwareKind;
  reference: string | null;
  name: string;
  /** The page of the record; null for the software of applications the person does not read. */
  path: string | null;
  /** The other applications that share the software. */
  others: SoftwareApplication[];
};

/** The record that shows a software: its own, or the application it is, by the application's reference and name. */
export function softwareRecord(software: SoftwareSubject, softwareOf?: SoftwareApplication[] | null): SoftwareRecordView {
  const kind = software.kind ?? 'technology';
  if (kind !== 'application') {
    return { kind, reference: software.reference, name: software.name, path: softwarePath(kind, software.reference ?? software.id), others: [] };
  }
  const [first, ...others] = softwareOf ?? [];
  if (!first) return { kind, reference: null, name: software.name, path: null, others: [] };
  return { kind, reference: first.reference, name: first.name, path: softwarePath('application', first.reference ?? first.id), others };
}

/** "Grafana +1": the name, and how many other applications share the software. */
export const softwareName = ({ name, others }: SoftwareRecordView): string => (others.length > 0 ? `${name} +${others.length}` : name);
/** "APP-4 Grafana +1". */
export const softwareText = (record: SoftwareRecordView): string => [record.reference, softwareName(record)].filter(Boolean).join(' ');

/** The other applications of a "+N", one per line, for its tooltip; undefined without any. */
export const otherApplications = ({ others }: SoftwareRecordView): string | undefined => (
  others.length > 0 ? others.map((app) => [app.reference, app.name].filter(Boolean).join(' ')).join('\n') : undefined
);
