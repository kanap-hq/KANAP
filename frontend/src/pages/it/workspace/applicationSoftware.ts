import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../api';
import type { SameProduct } from '../../../components/software/SameProductLine';
import type { CloseProduct } from '../components/knownProducts';
import type { TechnologyCveName } from './TechnologyCveNames';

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
  /** Null while the vulnerability feed is off. `may_be_fixed`: of `open`, those a missing exact number may settle. */
  vulnerabilities: { open: number; severe: number; may_be_fixed?: number } | null;
};

/** `GET /applications/:id/software`, which every write answers too. */
export type ApplicationSoftware = {
  state: 'tracked' | 'suggested' | 'untracked' | 'in_house';
  software: { id: string; name: string; editor: string | null; cpe_products?: string[]; cve_names?: TechnologyCveName[]; vulnerability_alerts: boolean; shared_with: RecordName[]; shared_with_hidden: number } | null;
  suggestion: { target: SoftwareTarget; name: string; editor: string | null } | null;
  versions: ApplicationSoftwareVersion[];
  /** The deployment servers a version can be added on. */
  servers: RecordName[];
  /** The technology or the utility that is the same product, which can become one with it. */
  same_product?: SameProduct | null;
  /** The products it may be, while nothing identifies it. */
  close_products?: CloseProduct[];
};

export type SoftwareChoice = { target: SoftwareTarget; name: string; editor: string | null; applications: RecordName[] };

/** Starts with `technolog`: a write on a server, a version or an alert reads it again with the technologies. */
export const applicationSoftwareKey = (applicationId: string) => ['technology-application-software', applicationId];

export const useApplicationSoftware = (applicationId: string | undefined) => useQuery({
  queryKey: applicationSoftwareKey(applicationId ?? ''),
  queryFn: async () => (await api.get<ApplicationSoftware>(`/applications/${applicationId}/software`)).data,
  enabled: !!applicationId,
});

/** Reads the tracked software again each time another answer arrives on the vulnerabilities of the same application: a search that ends, a decision. */
export function useSoftwareCountsWith(applicationId: string | undefined, vulnerabilities: unknown) {
  const client = useQueryClient();
  const read = React.useRef<{ applicationId?: string; vulnerabilities?: unknown }>({});
  React.useEffect(() => {
    const before = read.current;
    read.current = { applicationId, vulnerabilities };
    if (applicationId && before.applicationId === applicationId && before.vulnerabilities && vulnerabilities && before.vulnerabilities !== vulnerabilities) {
      void client.invalidateQueries({ queryKey: applicationSoftwareKey(applicationId) });
    }
  }, [applicationId, client, vulnerabilities]);
}

/** Whether anything can be searched on a tracked software. Without the CVE.org list, its names match nothing. */
export const isSearchable = (software: ApplicationSoftware['software'], cveNames: boolean) => !software
  || !software.cpe_products // An answer that does not say.
  || software.cpe_products.length > 0
  || (cveNames && (software.cve_names?.length ?? 0) > 0);

/** The number read on the server (`6.5.2`), else the version it is on (`6.5`). */
export const shownVersion = ({ installed_version, label }: Pick<ApplicationSoftwareVersion, 'installed_version' | 'label'>) => installed_version ?? label;
