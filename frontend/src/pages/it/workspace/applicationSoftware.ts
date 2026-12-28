import { useQuery } from '@tanstack/react-query';
import api from '../../../api';

type RecordName = { id: string; reference: string | null; name: string };

/** What an application can be tied to: a catalog product, a published name, a new software, or the software of another application. */
export type SoftwareTarget = { kind: 'catalog' | 'cve_name' | 'new' | 'software'; [key: string]: unknown };

export type ApplicationSoftwareVersion = {
  link_id: string;
  /** Null for the version the application itself says, without a server. */
  asset: RecordName | null;
  label: string | null;
  installed_version: string | null;
  source: string;
  source_ref: string | null;
  observed_at: string | null;
  standard_support_end: string | null;
  extended_support_end: string | null;
  /** Null while the vulnerability feed is off. */
  vulnerabilities: { open: number; severe: number } | null;
};

/** `GET /applications/:id/software`, which every write answers too. */
export type ApplicationSoftware = {
  state: 'tracked' | 'suggested' | 'untracked' | 'in_house';
  software: { id: string; name: string; editor: string | null; vulnerability_alerts: boolean; shared_with: RecordName[]; shared_with_hidden: number } | null;
  suggestion: { target: SoftwareTarget; name: string; editor: string | null } | null;
  versions: ApplicationSoftwareVersion[];
  /** The deployment servers a version can be added on. */
  servers: RecordName[];
};

export type SoftwareChoice = { target: SoftwareTarget; name: string; editor: string | null; applications: RecordName[] };

/** Starts with `technolog`: a write on a server, a version or an alert reads it again with the technologies. */
export const applicationSoftwareKey = (applicationId: string) => ['technology-application-software', applicationId];

export const useApplicationSoftware = (applicationId: string | undefined) => useQuery({
  queryKey: applicationSoftwareKey(applicationId ?? ''),
  queryFn: async () => (await api.get<ApplicationSoftware>(`/applications/${applicationId}/software`)).data,
  enabled: !!applicationId,
});

/** The number read on the server (`6.5.2`), else the version it is on (`6.5`). */
export const shownVersion = ({ installed_version, label }: Pick<ApplicationSoftwareVersion, 'installed_version' | 'label'>) => installed_version ?? label;
