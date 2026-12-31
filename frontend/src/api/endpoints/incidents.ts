import { api } from '../client';
import { extractFilenameFromDisposition } from '../../utils/downloadBlob';

export type IncidentSeverity = 'critical' | 'major' | 'minor' | 'low';
export type IncidentStatus = 'open' | 'in_progress' | 'resolved' | 'closed' | 'cancelled';
export type IncidentEntryKind = 'note' | 'status_change' | 'severity_change' | 'reopen' | 'link_change' | 'system';

export const INCIDENT_SEVERITIES: IncidentSeverity[] = ['critical', 'major', 'minor', 'low'];
export const INCIDENT_STATUSES: IncidentStatus[] = ['open', 'in_progress', 'resolved', 'closed', 'cancelled'];

/**
 * Incident row as returned by the list endpoint (GET /incidents)
 */
export interface IncidentRow {
  id: string;
  item_number: number;
  title: string;
  category: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  started_at: string | null;
  detected_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  owner_user_id: string | null;
  owner_name: string | null;
  reporter_user_id: string | null;
  reporter_name: string | null;
  confidential?: boolean;
  personal_data_affected: boolean;
  authority_notification_required: boolean;
  authority_notified_at: string | null;
  asset_count: number;
  application_count: number;
  /** Null without the tasks right. */
  task_count: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * Full incident (GET /incidents/:id)
 */
export interface Incident extends IncidentRow {
  confidential: boolean;
  /** Short summary. The full account lives in the `incidents:review` integrated document. */
  description: string | null;
  source_ref: string | null;
  personal_data_affected: boolean;
  authority_notification_required: boolean;
  authority_notified_at: string | null;
  notified_parties: string | null;
  created_by: string | null;
  updated_by: string | null;
  counts: {
    entries: number;
    // Null when the caller cannot see that section of the Relations tab.
    assets: number | null;
    applications: number | null;
    technologies: number | null;
    /** Null without the tasks right. */
    tasks: number | null;
    documents: number;
    attachments: number;
  };
}

/**
 * Fields accepted by POST /incidents and PATCH /incidents/:id
 */
export type IncidentEditableFields = Pick<Incident,
  | 'title'
  | 'category'
  | 'severity'
  | 'status'
  | 'started_at'
  | 'detected_at'
  | 'resolved_at'
  | 'closed_at'
  | 'reporter_user_id'
  | 'owner_user_id'
  | 'description'
  | 'source_ref'
  | 'personal_data_affected'
  | 'authority_notification_required'
  | 'authority_notified_at'
  | 'notified_parties'
  | 'confidential'
>;

export type CreateIncidentInput = Partial<IncidentEditableFields> & {
  title: string;
  severity: IncidentSeverity;
};

export type UpdateIncidentInput = Partial<IncidentEditableFields>;

/**
 * List envelope (GET /incidents) — same shape as the other ServerDataGrid endpoints
 */
export interface IncidentListResponse {
  items: IncidentRow[];
  total: number;
  page: number;
  limit: number;
}

export interface IncidentListParams {
  page?: number;
  limit?: number;
  sort?: string;
  q?: string;
  filters?: string;
  asset_id?: string;
  application_id?: string;
}

/**
 * Append-only journal entry (GET /incidents/:id/entries)
 */
export interface IncidentEntry {
  id: string;
  incident_id: string;
  kind: IncidentEntryKind;
  content: string | null;
  /** A link change may count the records the reader does not see (`hidden`), per direction. */
  changed_fields: Record<string, { from: unknown; to: unknown; hidden?: { linked?: number; unlinked?: number } }> | null;
  occurred_at: string;
  author_id: string | null;
  author_name: string | null;
  created_at: string;
}

/**
 * Attachment (GET /incidents/:id/attachments) — same fields as task attachments
 */
export interface IncidentAttachment {
  id: string;
  incident_id: string;
  original_filename: string;
  mime_type: string | null;
  size: number;
  uploaded_at: string;
}

/**
 * Incidents API endpoints
 */
export const incidentsApi = {
  list: (params: IncidentListParams = {}): Promise<IncidentListResponse> =>
    api.get<IncidentListResponse>('/incidents', { params }),

  get: (idOrRef: string): Promise<Incident> =>
    api.get<Incident>(`/incidents/${idOrRef}`),

  /** The created incident, with the token that lets its creator cancel the creation (`DELETE /incidents/:id/creation`). */
  create: (data: CreateIncidentInput): Promise<Incident & { creation_token: string }> =>
    api.post<Incident & { creation_token: string }, CreateIncidentInput>('/incidents', data),

  update: (idOrRef: string, data: UpdateIncidentInput): Promise<Incident> =>
    api.patch<Incident, UpdateIncidentInput>(`/incidents/${idOrRef}`, data),

  reopen: (idOrRef: string, reason: string): Promise<Incident> =>
    api.post<Incident>(`/incidents/${idOrRef}/reopen`, { reason }),

  cancel: (idOrRef: string, reason: string): Promise<Incident> =>
    api.post<Incident>(`/incidents/${idOrRef}/cancel`, { reason }),

  setConfidentiality: (idOrRef: string, confidential: boolean): Promise<Incident> =>
    api.post<Incident>(`/incidents/${idOrRef}/confidentiality`, { confidential }),

  listEntries: (idOrRef: string): Promise<IncidentEntry[]> =>
    api.get<IncidentEntry[]>(`/incidents/${idOrRef}/entries`),

  createEntry: (idOrRef: string, data: { content: string; occurred_at?: string }): Promise<IncidentEntry> =>
    api.post<IncidentEntry>(`/incidents/${idOrRef}/entries`, data),

  listAttachments: (idOrRef: string): Promise<IncidentAttachment[]> =>
    api.get<IncidentAttachment[]>(`/incidents/${idOrRef}/attachments`),

  uploadAttachment: (idOrRef: string, file: File): Promise<IncidentAttachment> => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post<IncidentAttachment, FormData>(`/incidents/${idOrRef}/attachments`, formData);
  },

  deleteAttachment: (attachmentId: string): Promise<void> =>
    api.patch<void>(`/incidents/attachments/${attachmentId}/delete`),

  exportReport: async (idOrRef: string, lang: string, timeZone?: string): Promise<{ blob: Blob; filename: string | null }> => {
    const response = await api.getAxiosInstance().get<Blob>(`/incidents/${idOrRef}/report`, {
      params: { lang, tz: timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone },
      responseType: 'blob',
    });
    return {
      blob: response.data,
      filename: extractFilenameFromDisposition(response.headers?.['content-disposition']),
    };
  },
};
