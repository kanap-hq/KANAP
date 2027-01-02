import TextTooltip from '../../components/workspace/TextTooltip';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, IconButton, Link as MuiLink, Stack, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessLimited } from '../../auth/dataAccess';
import useAutosave, { useAutosaveRegistry } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import { PortfolioMetadataItem, PortfolioStatusMetadata } from '../portfolio/workspace/PortfolioMetadataBar';
import { PropertyGroup, PropertyRow } from '../../components/design';
import SupplierSelect from '../../components/fields/SupplierSelect';
import { matching } from '../../components/finance/itemReferences';
import { guessCountryFromDialCode, splitPhone } from '../../lib/phoneUtils';
import { attentionDotSx, drawerFieldValueSx, longFormSurfaceFieldSx } from '../../theme/formSx';
import { getApiErrorCode, getApiErrorMessage } from '../../utils/apiErrorMessage';
import { getDotColor } from '../../utils/statusColors';
import { CountryField } from '../companies/CompanyFields';
import {
  type Contact,
  type ContactPatch,
  type ContactRole,
  DEFAULT_CONTACT_ROLE,
  NOTES_MAX_LENGTH,
  contactName,
  emailError,
  isContactRole,
  phoneError,
  safeReturnTo,
} from './contactModel';
import { ContactNameDraft, ContactNameTitle, ContactPhoneField, ContactRoleSelect, MetadataMenu, useContactRoleOptions } from './ContactFields';
import RecordUsagesSection, { recordUsagesKey, scrollToUsages, useRecordUsages } from '../../components/usages/RecordUsagesSection';
import { SUPPLIERS_PATH } from '../suppliers/supplierModel';
import RecordDeleteButton from '../../components/workspace/RecordDeleteButton';
import { CreationActions, saveEditsSince, useCreatedFromDraft, useCreationLeave, useDraftCreation } from '../../components/workspace/creation';
import useRecordEditorKey from '../../components/workspace/useRecordEditorKey';
import { formatItemRef, itemAddress } from '../../utils/item-ref';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';

const LIST_PATH = '/master-data/contacts';
const DRAWER_KEY = 'kanap.contacts.drawerOpen';
const LIST_CONTEXT_KEYS = ['sort', 'q', 'filters'];

type FieldKey = 'name' | 'email' | 'job_title' | 'phone' | 'mobile' | 'country' | 'supplier_id' | 'supplier_role' | 'notes' | 'active';
type FieldErrors = Partial<Record<FieldKey, string>>;

const sectionLabelSx = { fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', mb: 1 } as const;

/** The list's sort, search and filters, kept in every address of the page. */
function useListContext() {
  const [searchParams] = useSearchParams();
  const context = React.useMemo(() => {
    const sp = new URLSearchParams();
    for (const key of LIST_CONTEXT_KEYS) {
      const value = searchParams.get(key);
      if (value) sp.set(key, value);
    }
    return sp.toString();
  }, [searchParams]);
  return React.useCallback((path: string) => `${path}${context ? `?${context}` : ''}`, [context]);
}

/** The phone a dial code may also give the country of a contact that has none. */
function withGuessedCountry(patch: ContactPatch, phone: string | null, country: string | null): ContactPatch {
  if (country || !phone) return patch;
  const guess = guessCountryFromDialCode(splitPhone(phone).code);
  return guess ? { ...patch, country: guess } : patch;
}

/** The draft's fields that Create sends and a patch can change. */
const DRAFT_FIELDS = [
  'email', 'first_name', 'last_name', 'job_title', 'phone', 'mobile', 'country', 'supplier_id', 'supplier_role', 'notes', 'active',
] as const;
/** The fields whose refusal shows in the properties drawer. */
const DRAWER_FIELDS = ['supplier_id', 'supplier_role', 'email', 'job_title', 'phone', 'mobile', 'country'] as const;

/** A contact as Create sends it: the names trimmed, the type only with a supplier. */
const asSent = (values: Contact): Contact => ({
  ...values,
  first_name: values.first_name?.trim() || null,
  last_name: values.last_name?.trim() || null,
  supplier_role: values.supplier_id ? values.supplier_role : null,
});

const fetchContact = async (contactId: string) => (await api.get<Contact>(`/contacts/${contactId}`)).data;

/** The contact's reference (`CTCT-4`), the one its address and its cache entry name. */
const contactReference = (contact: Pick<Contact, 'item_number'> | null | undefined) => (
  contact?.item_number ? formatItemRef('contact', contact.item_number) : null
);
/**
 * The contact's cache entry: `['contacts', 'CTCT-4']`, read by its page and written by every save.
 * A page opened by a legacy address (a uuid, `ctct-4`) reads under that address, then puts the
 * contact under its reference and moves there.
 */
const contactKey = (address: string) => ['contacts', address] as const;

export default function ContactWorkspacePage() {
  const params = useParams();
  const location = useLocation();
  // The address names the contact by its reference (`CTCT-4`); a uuid or `ctct-4` moves to it once read.
  const id = String(params.id || '');
  // The contact the draft has just created: the page stays the draft's, so that what is typed
  // while it is written, and the field being typed in, are kept.
  const fromDraft = useCreatedFromDraft('contacts', id);
  // The same through the move from a legacy address to the reference.
  const editorKey = useRecordEditorKey('contacts', id);
  // One tab: any other address of the former page (or the former Used by tab) opens it.
  if (params.tab && params.tab !== 'overview') {
    return <Navigate replace to={`${LIST_PATH}/${id}/overview${location.search}`} />;
  }
  // The new page is the contact's own page on a draft, sent by Create.
  if (id === 'new') return <ContactEditor key="draft" id="new" />;
  // Keyed by contact: drafts and pending saves belong to the contact they were typed on.
  return <ContactEditor key={fromDraft ? 'draft' : editorKey} id={id} />;
}

function ContactEditor({ id }: { id: string }) {
  const { t } = useTranslation(['master-data', 'common']);
  const theme = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasLevel } = useAuth();
  // A contact is common to every data scope: editing it follows the role; deleting one is reserved to
  // people with access to all data.
  const dataAccessLimited = useDataAccessLimited();
  const canEdit = hasLevel('contacts', 'manager');
  const canDelete = hasLevel('contacts', 'admin') && !dataAccessLimited;
  const withContext = useListContext();
  const { addToRecent } = useRecentlyViewed();
  const roleOptions = useContactRoleOptions();
  const isCreate = id === 'new';
  const [searchParams] = useSearchParams();

  // Opened from a supplier's contacts: the supplier and the type come with the address.
  const prefillSupplierId = isCreate ? searchParams.get('supplier_id') || null : null;
  const rawRole = searchParams.get('supplier_role');
  const prefillRole = prefillSupplierId && isContactRole(rawRole) ? rawRole : null;
  // Where the contact was opened from (a supplier page): its back arrow leads there.
  const returnTo = safeReturnTo(searchParams.get('returnTo'));

  const detailKey = React.useMemo(() => contactKey(id), [id]);
  // Set once the contact is deleted: the page leaves without loading it again.
  const [deletedId, setDeletedId] = React.useState<string | null>(null);
  const { data: stored, error: loadError } = useQuery({
    queryKey: detailKey,
    queryFn: () => fetchContact(id),
    enabled: deletedId !== id && !isCreate,
  });
  const reference = isCreate ? null : contactReference(stored);
  // The contact's uuid, for its child routes and its saves.
  const recordId = isCreate ? '' : stored?.id ?? '';
  // A new contact: the fields write here, Create sends it.
  const [draft, setDraft] = React.useState<Contact>(() => ({
    id: '', first_name: null, last_name: null, job_title: null, email: '', phone: null, mobile: null, country: null,
    notes: null, active: true, supplier_id: prefillSupplierId,
    supplier_role: prefillSupplierId ? prefillRole ?? DEFAULT_CONTACT_ROLE : null,
  }));
  const draftRef = React.useRef(draft);
  const data = isCreate ? draft : stored;
  const { data: usages } = useRecordUsages('contacts', recordId, !!recordId);

  React.useEffect(() => {
    const shown = stored ? contactName(stored) || stored.email : null;
    if (!isCreate && stored?.id && shown) addToRecent('contact', stored.id, shown, reference ?? undefined);
  }, [addToRecent, isCreate, reference, stored]);

  // A legacy address (uuid, `ctct-4`) becomes the reference's, its query kept (the supplier it was
  // opened from): the contact read is put under the reference's entry first, so nothing is read
  // again or mounted again.
  React.useEffect(() => {
    if (isCreate || !stored || !reference || id === reference) return;
    queryClient.setQueryData(contactKey(reference), stored);
    const search = searchParams.toString();
    navigate(`${LIST_PATH}/${reference}/overview${search ? `?${search}` : ''}`, { replace: true });
  }, [id, isCreate, navigate, queryClient, reference, searchParams, stored]);

  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [pageError, setPageError] = React.useState<string | null>(null);
  // Writes queue one after the other: a response never overwrites a newer one.
  const chainRef = React.useRef<Promise<unknown>>(Promise.resolve());
  const registry = useAutosaveRegistry();
  // The notes save after a pause in typing; their error shows under them (see `save`).
  const autosave = useAutosave({ registry, onError: () => undefined });

  /** Shows a refusal under the field saved; a name's in the page's notice. */
  const showRefusal = React.useCallback((e: unknown, field: FieldKey | 'first_name' | 'last_name') => {
    const message = field === 'email' && getApiErrorCode(e as Parameters<typeof getApiErrorCode>[0]) === 'CONTACT_EMAIL_TAKEN'
      ? t('contacts.messages.emailTaken')
      : getApiErrorMessage(e, t, t('contacts.messages.saveFailed'));
    if (field === 'name' || field === 'first_name' || field === 'last_name') setPageError(message);
    else setErrors((prev) => ({ ...prev, [field]: message }));
  }, [t]);

  /**
   * Saves the fields the person changed, and no other: a page open since long never writes its
   * older email back. A select, a toggle or a supplier shows its new value at once (`optimistic`);
   * a refusal shows under the field and the stored values come back.
   */
  const save = React.useCallback((patch: ContactPatch, field: FieldKey, optimistic?: Partial<Contact>): Promise<void> => {
    if (isCreate) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
      draftRef.current = { ...draftRef.current, ...patch };
      setDraft(draftRef.current);
      return Promise.resolve();
    }
    const contactId = queryClient.getQueryData<Contact>(detailKey)?.id;
    if (!canEdit || !contactId) return Promise.resolve();
    // The page's entry: the reference's, or the address's while a legacy address is replaced.
    const recordKey = contactKey(contactReference(queryClient.getQueryData<Contact>(detailKey)) ?? id);
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    if (field === 'name') setPageError(null);
    if (optimistic) queryClient.setQueryData<Contact>(recordKey, (prev) => (prev ? { ...prev, ...optimistic } : prev));
    const run = async () => {
      try {
        const res = await api.patch<Contact>(`/contacts/${contactId}`, patch);
        queryClient.setQueryData<Contact>(recordKey, (prev) => ({
          ...(prev as Contact),
          ...res.data,
          // The update's answer has no supplier name: the chosen one stays until the reload.
          supplier_name: res.data.supplier_id === prev?.supplier_id ? prev?.supplier_name ?? null : null,
        }));
        void queryClient.invalidateQueries({ queryKey: recordKey, exact: true });
        // Supplier pages list their contacts with names, roles and phones.
        void queryClient.invalidateQueries({ queryKey: ['supplier-contacts'] });
        // The "Used by" section shows the supplier with the contact type.
        if (field === 'supplier_id' || field === 'supplier_role') {
          void queryClient.invalidateQueries({ queryKey: recordUsagesKey('contacts', contactId), exact: true });
        }
      } catch (e) {
        showRefusal(e, field);
        if (optimistic) void queryClient.invalidateQueries({ queryKey: recordKey, exact: true });
        throw e;
      }
    };
    const result = chainRef.current.then(run, run);
    chainRef.current = result.catch(() => undefined);
    return result;
  }, [canEdit, detailKey, id, isCreate, queryClient, showRefusal]);

  // The notes scheduled on the draft are saved by the contact's page once the draft has created it.
  const saveRef = React.useRef(save);
  saveRef.current = save;

  const saveNow = (patch: ContactPatch, field: FieldKey, optimistic?: Partial<Contact>) => {
    void save(patch, field, optimistic).catch(() => undefined);
  };

  const commitText = (field: 'email' | 'job_title', raw: string) => {
    if (!data) return;
    const next = raw.trim();
    // A new contact's fields are checked on Create.
    if (isCreate) {
      saveNow({ [field]: field === 'email' ? next : next || null }, field);
      return;
    }
    if (field === 'email') {
      const invalid = emailError(next, t);
      if (invalid) {
        setErrors((prev) => ({ ...prev, email: invalid }));
        return;
      }
      if (next.toLowerCase() === data.email) {
        setErrors((prev) => ({ ...prev, email: undefined }));
        return;
      }
      saveNow({ email: next }, 'email');
      return;
    }
    const value = next || null;
    if (value === (data[field] ?? null)) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
      return;
    }
    saveNow({ [field]: value }, field);
  };

  const commitPhone = (field: 'phone' | 'mobile', next: string | null) => {
    if (!data) return;
    const invalid = isCreate ? null : phoneError(next, t);
    if (invalid) {
      setErrors((prev) => ({ ...prev, [field]: invalid }));
      return;
    }
    if (next === (data[field] ?? null)) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
      return;
    }
    const patch = withGuessedCountry({ [field]: next }, next, data.country);
    saveNow(patch, field, patch);
  };

  /** A supplier never stays without a type: choosing one gives the default type to a contact that has none. */
  const changeSupplier = (supplierId: string | null, supplierName: string | null) => {
    if (!data || supplierId === data.supplier_id) return;
    if (!supplierId) {
      saveNow({ supplier_id: null, supplier_role: null }, 'supplier_id', { supplier_id: null, supplier_role: null, supplier_name: null });
      return;
    }
    const role = data.supplier_role ?? DEFAULT_CONTACT_ROLE;
    saveNow({ supplier_id: supplierId, supplier_role: role }, 'supplier_id', { supplier_id: supplierId, supplier_role: role, supplier_name: supplierName });
  };

  const changeRole = (role: ContactRole) => {
    if (!data?.supplier_id || role === data.supplier_role) return;
    saveNow({ supplier_role: role }, 'supplier_role', { supplier_role: role });
  };

  const close = async () => {
    await registry.flushAll();
    navigate(returnTo ?? withContext(LIST_PATH));
  };

  // Back where the creation started: the supplier it came from, else the previous page, else the list.
  const leave = useCreationLeave(() => navigate(withContext(LIST_PATH)));
  const leaveCreation = () => (returnTo ? navigate(returnTo) : leave());
  // The required fields a contact still lacks: an email (the contact's key), the type of a supplier
  // contact. Create marks them on their label.
  const missingOf = (values: Contact | undefined): FieldKey[] => (values ? ([
    !values.email.trim() && 'email' as const,
    !!values.supplier_id && !values.supplier_role && 'supplier_role' as const,
  ] as Array<FieldKey | false>).filter((key): key is FieldKey => !!key) : []);
  // What the draft holds but is not valid: said under each field.
  const invalidFields = (): FieldErrors => {
    const values = draftRef.current;
    const invalid: FieldErrors = {};
    const invalidEmail = values.email.trim() ? emailError(values.email, t) : undefined;
    if (invalidEmail) invalid.email = invalidEmail;
    const invalidPhone = phoneError(values.phone, t);
    if (invalidPhone) invalid.phone = invalidPhone;
    const invalidMobile = phoneError(values.mobile, t);
    if (invalidMobile) invalid.mobile = invalidMobile;
    return invalid;
  };
  // The draft is created once it has a valid email (and the names typed are left); the contact then
  // opens with Done (kept, back where the creation started) and Cancel (deleted).
  const creation = useDraftCreation({
    isCreate,
    family: 'contacts',
    apiBase: '/contacts',
    recordId: stored?.id ?? null,
    listPath: withContext(LIST_PATH),
    returnTo,
    recordLabel: t('contacts.creationRecord'),
    queryKeyPrefixes: ['contacts', 'supplier-contacts'],
    ready: () => missingOf(draftRef.current).length === 0 && Object.keys(invalidFields()).length === 0,
    missing: () => missingOf(isCreate ? draftRef.current : stored),
    valueOf: (key) => (isCreate ? draftRef.current : stored)?.[key as 'email' | 'supplier_role'],
    post: async () => {
      await autosave.flush();
      const sent = asSent(draftRef.current);
      setPageError(null);
      try {
        const { data: created } = await api.post<Contact & { creation_token: string }>('/contacts', {
          email: sent.email,
          first_name: sent.first_name,
          last_name: sent.last_name,
          job_title: sent.job_title,
          phone: sent.phone,
          mobile: sent.mobile,
          country: sent.country,
          supplier_id: sent.supplier_id,
          supplier_role: sent.supplier_role,
          notes: sent.notes,
          active: sent.active,
        });
        void queryClient.invalidateQueries({ queryKey: ['supplier-contacts'] });
        // The page moves to the contact with its data in hand, and keeps what was typed since the
        // draft was sent (the next field, while the contact was written): saved on the contact.
        const createdRef = contactReference(created) ?? created.id;
        const createdKey = contactKey(createdRef);
        await queryClient.fetchQuery({ queryKey: createdKey, queryFn: () => fetchContact(created.id) }).catch(() => undefined);
        await saveEditsSince({
          sent,
          now: () => asSent(draftRef.current),
          fields: DRAFT_FIELDS,
          save: async (edits) => {
            // A supplier is saved with its type.
            const now = asSent(draftRef.current);
            const withType = 'supplier_id' in edits || 'supplier_role' in edits ? { supplier_id: now.supplier_id, supplier_role: now.supplier_role } : {};
            const res = await api.patch<Contact>(`/contacts/${created.id}`, { ...edits, ...withType });
            queryClient.setQueryData<Contact>(createdKey, (prev) => ({
              ...(prev as Contact),
              ...res.data,
              supplier_name: res.data.supplier_id === prev?.supplier_id ? prev?.supplier_name ?? null : null,
            }));
          },
          refuse: showRefusal,
        });
        // Its back arrow still leads to the supplier it came from.
        const back = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
        const path = returnTo ? `${LIST_PATH}/${createdRef}/overview${back}` : withContext(`${LIST_PATH}/${createdRef}/overview`);
        return { id: created.id, token: created.creation_token, path, reference: contactReference(created) };
      } catch (e) {
        const message = getApiErrorMessage(e, t, t('contacts.messages.createFailed'));
        // The email is the one field the page cannot check by itself: another contact may have it.
        if (getApiErrorCode(e as Parameters<typeof getApiErrorCode>[0]) === 'CONTACT_EMAIL_TAKEN') setErrors((prev) => ({ ...prev, email: t('contacts.messages.emailTaken') }));
        else setPageError(message);
        return null;
      }
    },
    onError: setPageError,
  });
  // Each committed field, never a keystroke of the names in the header (they commit on leaving them).
  React.useEffect(() => { creation.attempt(); }, [
    creation.attempt, draft.email, draft.job_title, draft.phone, draft.mobile, draft.country,
    draft.supplier_id, draft.supplier_role, draft.notes, draft.active,
  ]);
  const handleCreate = async () => {
    await autosave.flush();
    if (!canEdit && !creation.beingCreated) return;
    if (isCreate) {
      const invalid = invalidFields();
      if (Object.keys(invalid).length > 0) setErrors((prev) => ({ ...prev, ...invalid }));
    }
    creation.create();
  };

  const [drawerOpenRequest, setDrawerOpenRequest] = React.useState(0);
  const openDrawer = () => setDrawerOpenRequest((n) => n + 1);

  const disabled = !canEdit || !data;
  const name = data ? contactName(data) : null;
  // A supplier without a type (an import, an older record): the page says so until one is chosen.
  // A contact being created marks it on Create instead.
  const roleMissing = !isCreate && !creation.beingCreated && !!data?.supplier_id && !data.supplier_role;
  const roleError = errors.supplier_role ?? (roleMissing ? t('contacts.messages.typeRequired') : undefined);
  const activeColor = getDotColor('success', theme.palette.mode);
  const inactiveColor = getDotColor('default', theme.palette.mode);
  const tertiary = (text: string) => <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{text}</Box>;

  const metadata = data ? (
    <>
      {isCreate ? null : data.supplier_id ? (
        <PortfolioMetadataItem label={t('contacts.fields.supplier')}>
          <TextTooltip asChild title={t('contacts.metadata.openSupplier')}>
            <Box
              component={RouterLink}
              to={`${SUPPLIERS_PATH}/${itemAddress('supplier', matching(data.supplier_option, data.supplier_id) ?? { id: data.supplier_id })}`}
              sx={(th) => ({
                color: 'inherit',
                textDecoration: 'none',
                '&:hover': { color: th.palette.kanap.teal, textDecoration: 'underline', textUnderlineOffset: '2px' },
              })}
            >
              {/* The name of a supplier just chosen comes with the reload that follows the save. */}
              {data.supplier_name ?? '…'}
            </Box>
          </TextTooltip>
        </PortfolioMetadataItem>
      ) : (
        <PortfolioMetadataItem
          label={t('contacts.fields.supplier')}
          onClick={canEdit ? openDrawer : undefined}
          title={canEdit ? t('contacts.metadata.chooseInProperties') : undefined}
        >
          {tertiary(t('contacts.metadata.supplierMissing'))}
        </PortfolioMetadataItem>
      )}
      {!isCreate && data.supplier_id && (
        <PortfolioMetadataItem label={t('contacts.fields.contactType')}>
          <MetadataMenu<ContactRole>
            value={data.supplier_role}
            options={roleOptions}
            onChange={changeRole}
            disabled={disabled}
            ariaLabel={t('contacts.fields.contactType')}
            display={data.supplier_role
              ? roleOptions.find((option) => option.value === data.supplier_role)?.label
              : (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Box component="span" sx={attentionDotSx} />
                  {t('contacts.metadata.typeMissing')}
                </Box>
              )}
          />
        </PortfolioMetadataItem>
      )}
      <PortfolioMetadataItem label={t('contacts.fields.status')}>
        <PortfolioStatusMetadata
          value={data.active ? 'active' : 'inactive'}
          label={data.active ? t('contacts.status.active') : t('contacts.status.inactive')}
          color={data.active ? activeColor : inactiveColor}
          options={[
            { value: 'active', label: t('contacts.status.active'), color: activeColor },
            { value: 'inactive', label: t('contacts.status.inactive'), color: inactiveColor },
          ]}
          onChange={(value) => {
            const active = value === 'active';
            if (active !== data.active) saveNow({ active }, 'active', { active });
          }}
          disabled={disabled}
        />
      </PortfolioMetadataItem>
      {!isCreate && (
        <PortfolioMetadataItem
          label={t('shared.usages.title')}
          onClick={scrollToUsages}
          title={t('shared.usages.open')}
        >
          {usages ? usages.total : '…'}
        </PortfolioMetadataItem>
      )}
    </>
  ) : undefined;

  const properties = data ? (
    <>
      <PropertyGroup>
        <PropertyRow label={t('contacts.fields.supplier')}>
          <SupplierSelect
            label={t('contacts.fields.supplier')}
            hideLabel
            value={data.supplier_id}
            selectedOption={matching(data.supplier_option, data.supplier_id)}
            onChange={(supplierId) => changeSupplier(supplierId, null)}
            disabled={disabled || !!prefillSupplierId}
            error={!!errors.supplier_id}
            helperText={errors.supplier_id}
            placeholder={t('contacts.placeholders.supplier')}
          />
        </PropertyRow>
        <PropertyRow label={t('contacts.fields.contactType')} required={!!data.supplier_id} missing={creation.marked.has('supplier_role')}>
          <ContactRoleSelect
            value={data.supplier_role}
            hasSupplier={!!data.supplier_id}
            onChange={changeRole}
            disabled={disabled || !!prefillRole}
            error={roleError}
          />
        </PropertyRow>
      </PropertyGroup>
      <PropertyGroup>
        <ContactTextRow
          label={t('contacts.fields.email')}
          placeholder={t('contacts.placeholders.email')}
          required
          missing={creation.marked.has('email')}
          value={data.email}
          disabled={disabled}
          error={errors.email}
          inputType="email"
          onCommit={(next) => commitText('email', next)}
        />
        <ContactTextRow
          label={t('contacts.fields.jobTitle')}
          placeholder={t('contacts.placeholders.jobTitle')}
          value={data.job_title ?? ''}
          disabled={disabled}
          error={errors.job_title}
          onCommit={(next) => commitText('job_title', next)}
        />
      </PropertyGroup>
      <PropertyGroup>
        <PropertyRow label={t('contacts.fields.phone')}>
          <ContactPhoneField
            value={data.phone}
            label={t('contacts.fields.phone')}
            placeholder={t('contacts.placeholders.phone')}
            onCommit={(next) => commitPhone('phone', next)}
            disabled={disabled}
            error={errors.phone}
          />
        </PropertyRow>
        <PropertyRow label={t('contacts.fields.mobile')}>
          <ContactPhoneField
            value={data.mobile}
            label={t('contacts.fields.mobile')}
            placeholder={t('contacts.placeholders.mobile')}
            onCommit={(next) => commitPhone('mobile', next)}
            disabled={disabled}
            error={errors.mobile}
          />
        </PropertyRow>
        <PropertyRow label={t('contacts.fields.country')}>
          <CountryField
            value={data.country ?? ''}
            onChange={(country) => {
              const next = country || null;
              if (next !== (data.country ?? null)) saveNow({ country: next }, 'country', { country: next });
            }}
            clearable
            disabled={disabled}
            error={errors.country}
          />
        </PropertyRow>
      </PropertyGroup>
    </>
  ) : <Box />;

  // A contact that does not exist (the API answers 404): the not found page, as the other records
  // have. Any other failure keeps the record frame.
  if (!isCreate && !data && (loadError as { response?: { status?: number } } | null)?.response?.status === 404) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">{t('contacts.messages.notFound')}</Alert>
        <MuiLink
          component={RouterLink}
          to={withContext(LIST_PATH)}
          sx={{ display: 'inline-block', mt: 2, fontSize: 13, fontWeight: 400, color: 'kanap.teal' }}
        >
          {t('shared.backToList')}
        </MuiLink>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={(pageError || loadError) ? (
          <Alert severity="error" onClose={pageError ? () => setPageError(null) : undefined}>
            {pageError ?? t('contacts.messages.loadFailed')}
          </Alert>
        ) : undefined}
        saveStatus={isCreate || creation.beingCreated ? undefined : autosave.status}
        activeTab="overview"
        tabs={[{ key: 'overview', label: t('shared.labels.overview') }]}
        onTabChange={() => undefined}
        drawerStorageKey={DRAWER_KEY}
        drawerOpenRequest={drawerOpenRequest}
        // Opened from a supplier, the way back names the suppliers.
        backLabel={returnTo?.startsWith(`${SUPPLIERS_PATH}/`) ? t('suppliers.title') : t('contacts.title')}
        onBack={isCreate ? leaveCreation : () => { void close(); }}
        title={isCreate ? '' : name ?? ''}
        itemReference={reference}
        onCopyReference={reference ? () => { void navigator.clipboard?.writeText(reference)?.catch(() => undefined); } : undefined}
        titleFallback={isCreate ? t('contacts.newContact') : t('contacts.contactFallback')}
        isCreate={isCreate}
        // A new record's required fields sit in the drawer: it stays open.
        // A refusal said in the drawer stays in sight.
        forceDrawerOpen={isCreate || DRAWER_FIELDS.some((field) => errors[field])}
        titleEditor={isCreate ? (
          <ContactNameDraft
            firstName={draft.first_name ?? ''}
            lastName={draft.last_name ?? ''}
            onChange={(next) => saveNow(next, 'name')}
            onCancel={leaveCreation}
            onCommit={() => creation.attempt()}
          />
        ) : data ? (
          <ContactNameTitle
            firstName={data.first_name}
            lastName={data.last_name}
            fallback={data.email || t('contacts.contactFallback')}
            fallbackIsPlaceholder={!data.email}
            canEdit={!disabled}
            onSave={(next) => saveNow(next, 'name', next)}
          />
        ) : undefined}
        onSaveShortcut={() => { void autosave.flush(); }}
        metadata={metadata}
        // One tab: the shell shows the History button in the header, never a tab, and mounts the
        // shared history in its right panel on demand.
        history={data && !isCreate ? { table: 'contacts', recordId: data.id } : undefined}
        actions={isCreate || creation.beingCreated ? (
          <CreationActions
            onCreate={() => void handleCreate()}
            onCancel={isCreate ? leaveCreation : () => { void creation.cancelCreation(); }}
            busy={!canEdit || creation.cancelling}
            writing={creation.writing}
            done={!isCreate}
          />
        ) : (
          <>
            {data && canDelete && (
              <RecordDeleteButton
                base="/contacts"
                id={data.id}
                reference={reference}
                name={name ?? t('contacts.contactFallback')}
                deleteFailed="contacts.messages.deleteFailed"
                // Nothing refuses a contact's delete: the confirmation says which links go with it.
                confirmMessage={t('contacts.delete.warning', { count: 1 })}
                checkUsages={false}
                onDeleted={() => { setDeletedId(id); navigate(withContext(LIST_PATH)); }}
              />
            )}
            <TextTooltip asChild title={t('common:buttons.close')}>
              <IconButton aria-label={t('common:buttons.close')} size="small" onClick={() => { void close(); }}>
                <CloseIcon />
              </IconButton>
            </TextTooltip>
          </>
        )}
        properties={properties}
      >
        {data && (
          <Stack spacing={3} sx={{ maxWidth: 900 }}>
            <ContactNotes
              value={data.notes ?? ''}
              disabled={disabled}
              error={errors.notes}
              onTyped={(notes) => {
                autosave.schedule(() => saveRef.current({ notes: notes.trim() ? notes : null }, 'notes'));
              }}
              onCommit={() => { void autosave.flush(); }}
            />
            {!isCreate && <RecordUsagesSection owner="contacts" id={data.id} />}
          </Stack>
        )}
      </PortfolioDetailWorkspaceShell>
    </Box>
  );
}

function ContactTextRow({
  label,
  placeholder,
  required,
  missing,
  value,
  disabled,
  error,
  inputType,
  onCommit,
}: {
  label: string;
  placeholder: string;
  required?: boolean;
  missing?: boolean;
  value: string;
  disabled: boolean;
  error?: string;
  inputType?: string;
  onCommit: (next: string) => void;
}) {
  const { draft, setDraft, onFocus, onBlur } = useFieldDraft(value, undefined, !!error);
  return (
    <PropertyRow label={label} required={required} missing={missing}>
      <TextField
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={onFocus}
        onBlur={() => {
          onBlur();
          onCommit(draft);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        }}
        type={inputType}
        variant="standard"
        sx={drawerFieldValueSx}
        placeholder={placeholder}
        disabled={disabled}
        error={!!error}
        helperText={error}
        inputProps={{ 'aria-label': label }}
      />
    </PropertyRow>
  );
}

/** Notes on a long-form surface: saved after a pause in typing, and when focus leaves them. */
function ContactNotes({
  value,
  disabled,
  error,
  onTyped,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  error?: string;
  onTyped: (next: string) => void;
  onCommit: () => void;
}) {
  const { t } = useTranslation(['master-data']);
  const { draft, setDraft, onFocus, onBlur } = useFieldDraft(value, undefined, !!error);
  return (
    <Box data-creation-description={disabled ? undefined : ''}>
      <Typography sx={sectionLabelSx}>{t('contacts.fields.notes')}</Typography>
      <TextField
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          onTyped(event.target.value);
        }}
        onFocus={onFocus}
        onBlur={() => {
          onBlur();
          onCommit();
        }}
        multiline
        minRows={4}
        variant="standard"
        placeholder={t('contacts.placeholders.notes')}
        disabled={disabled}
        error={!!error}
        helperText={error}
        sx={longFormSurfaceFieldSx}
        inputProps={{ 'aria-label': t('contacts.fields.notes'), maxLength: NOTES_MAX_LENGTH }}
      />
    </Box>
  );
}
