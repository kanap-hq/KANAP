import React from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { NetboxNotice, NetboxPreviewResult, NetboxStatus } from '../../../api/endpoints/netbox';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { getDotColor } from '../../../utils/statusColors';

/** Stable diff keys from the API; anything else falls back to the raw key. */
export const DIFF_FIELD_KEYS: string[] = [
  'name', 'kind', 'location', 'sub_location', 'status', 'hostname', 'domain', 'operating_system',
  'primary_ip', 'serial_number', 'manufacturer', 'model', 'rack_location', 'rack_unit', 'cluster',
  'placement',
];

export function syncResultColor(status: NetboxStatus['sync']['status'], mode: 'light' | 'dark'): string {
  switch (status) {
    case 'success': return getDotColor('success', mode);
    case 'failure': return getDotColor('error', mode);
    case 'running': return getDotColor('info', mode);
    default: return getDotColor('default', mode);
  }
}

/**
 * An API failure on this page. A 5xx without an application code is the server's
 * own English ("Internal server error"): the caller's translated fallback is
 * shown instead. A 4xx keeps the business sentence, as `getApiErrorMessage` does.
 */
export function netboxErrorText(error: unknown, t: TFunction, fallback: string): string {
  const data = (error as { response?: { status?: number; data?: { code?: unknown; error?: unknown } } } | null)?.response;
  const raw = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  // Nest names the HTTP reason in `error` ("Internal Server Error"). An application code has no space.
  const coded = [raw(data?.data?.code), raw(data?.data?.error)].some((value) => value !== '' && !/\s/.test(value));
  if ((data?.status ?? 0) >= 500 && !coded) return fallback;
  return getApiErrorMessage(error, t, fallback);
}

/**
 * The one place a structured notice becomes display text: translate by code,
 * interpolate the params, and fall back to the server's English text for a code
 * this build does not know. `validation_failed` appends the asset service's own
 * detail after a translated lead-in.
 */
export function useNoticeText() {
  const { t } = useTranslation('it');
  return React.useCallback((notice: NetboxNotice | null | undefined, options?: { preview?: boolean }): string => {
    if (!notice) return '';
    // The records list says what already happened. The preview says what will happen.
    if (options?.preview) {
      const previewText = t(`pages.netbox.previewNotices.${notice.code}`, {
        ...notice.params,
        defaultValue: '',
      });
      if (previewText) return previewText;
    }
    const key = `pages.netbox.notices.${notice.code}`;
    if (notice.code === 'netbox_status_attention') {
      // The sentence takes the translated mid-sentence label, not the raw value.
      const value = notice.params?.value || '';
      const status = t(`pages.netbox.netboxStatusInline.${value}`, { defaultValue: value });
      return t(key, { status, defaultValue: notice.text });
    }
    if (notice.code === 'validation_failed') {
      const leadIn = t(key, { defaultValue: '' });
      if (!leadIn) return notice.text;
      const detail = notice.params?.detail;
      return detail ? `${leadIn} ${detail}` : leadIn;
    }
    return t(key, { ...notice.params, defaultValue: notice.text });
  }, [t]);
}

/** "3 minutes ago" style label; null when there is nothing to show. */
export function useRelativeLabel() {
  const { t } = useTranslation('it');
  return React.useCallback((value: string | null): string | null => {
    if (!value) return null;
    const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
    if (!Number.isFinite(minutes)) return null;
    if (minutes < 1) return t('pages.netbox.time.justNow');
    if (minutes < 60) return t('pages.netbox.time.minutesAgo', { count: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t('pages.netbox.time.hoursAgo', { count: hours });
    return t('pages.netbox.time.daysAgo', { count: Math.floor(hours / 24) });
  }, [t]);
}

/**
 * The sentence under a failed run. A code is translated (`errors:<code>`),
 * and the stored English sentence is the fallback. A state written before
 * codes existed has no code, so its text is shown as stored.
 */
export function syncFailureText(sync: NetboxStatus['sync'], t: TFunction): string | null {
  const code = typeof sync.error_code === 'string' ? sync.error_code.trim() : '';
  if (code) {
    const translated = t(`errors:${code}`, { defaultValue: sync.error || '' });
    if (typeof translated === 'string' && translated.trim() && translated !== `errors:${code}`) {
      return translated;
    }
  }
  const text = sync.error?.trim();
  return text || null;
}

/** Notices that ask the person for a decision; shown on the row itself, not in the warnings list. */
export const DECISION_NOTICE_CODES: string[] = [
  'ambiguous_candidates',
  'contested_asset',
  'ip_match_candidates',
  'similar_name_candidates',
];

/** One object is settled by its Netbox type and id; the preview never repeats a pair. */
export function rowKey(row: { external_type: string; external_id: string }): string {
  return `${row.external_type}:${row.external_id}`;
}

export function previewFailureText(preview: NetboxPreviewResult, t: TFunction): string {
  const fallback = preview.message || t('pages.netbox.messages.previewFailed');
  if (preview.code) {
    const translated = t(`errors:${preview.code}`, { defaultValue: fallback });
    if (typeof translated === 'string' && translated.trim()) return translated;
  }
  return fallback;
}
