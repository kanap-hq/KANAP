import { forwardRef, useEffect, useImperativeHandle, useMemo } from 'react';
import { Box, Stack, TextField, Typography } from '@mui/material';
import { Controller } from 'react-hook-form';
import { z } from 'zod';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import useZodForm from '../../hooks/useZodForm';
import FormErrorAlert from '../../components/forms/FormErrorAlert';
import CompanySelect from '../../components/fields/CompanySelect';
import DepartmentSelect from '../../components/fields/DepartmentSelect';
import MultiRoleSelect from '../../components/fields/MultiRoleSelect';
import StatusSwitch from '../../components/fields/StatusSwitch';
import { PropertyRow } from '../../components/design';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime } from '../../lib/dateFormat';

const optStr = (schema = z.string()) =>
  z.preprocess((v) => {
    if (v === '' || v == null) return null;
    const result = schema.safeParse(v);
    return result.success ? result.data : null;
  }, z.string().nullable());

/** The fields Microsoft Entra writes for an account of its directory (read-only in the form). */
const DIRECTORY_FIELDS = ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone'] as const;

export function createUserFormSchema(t: TFunction) {
  const emailSchema = z
    .string()
    .trim()
    .regex(/^[^@\s]+@[^@\s]+$/, t('validation:invalidEmail'))
    .or(z.string().email(t('validation:invalidEmail')));

  return z.object({
    email: emailSchema,
    first_name: optStr(),
    last_name: optStr(),
    job_title: optStr(z.string().max(200)),
    business_phone: optStr(z.string().max(50)),
    mobile_phone: optStr(z.string().max(50)),
    role_ids: z.array(z.string().uuid()).default([]),
    company_id: optStr(z.string().uuid()),
    department_id: optStr(z.string().uuid()),
    status: z.boolean().default(true),
  });
}

export type UserFormValues = z.infer<ReturnType<typeof createUserFormSchema>>;
export type UserInput = {
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  job_title?: string | null;
  business_phone?: string | null;
  mobile_phone?: string | null;
  /** Absent from the save of an existing person whose roles nobody touched. */
  role_ids?: string[];
  company_id?: string | null;
  department_id?: string | null;
  /** Absent from the save of an existing person whose switch nobody touched. */
  status?: string;
  external_auth_provider?: string | null;
};

export type UserFormIntent = 'save' | 'save-invite';
export type UserFormHandle = {
  /** Validates and submits the identity; false when it is invalid or the save was refused. */
  submit: (intent: UserFormIntent) => Promise<boolean>;
};

function normalizeEmptyToNull<T extends Record<string, any>>(obj: T): T {
  const out: any = Array.isArray(obj) ? [] : {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v === '') out[k] = null;
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = normalizeEmptyToNull(v as any);
    else out[k] = v;
  });
  return out;
}

/** The dialog's fields fill their column: the two-column rows and the full-width rows stay aligned. */
const fieldValueSx = { maxWidth: 'none' } as const;

/** First and last name, business and mobile phone: side by side on a desktop, stacked on a phone. */
const twoColumnsSx = {
  display: 'grid',
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
  columnGap: 1.5,
  rowGap: 0.5,
} as const;

/**
 * The identity of a user (spec §7.4): every directory field with its own validation, the roles,
 * the company and department, and the enabled switch. Rendered inside the user dialog's form, so it
 * takes no `<form>` of its own and submits through `UserFormHandle.submit`.
 */
const UserForm = forwardRef<UserFormHandle, {
  defaultValues?: Partial<UserInput> | Partial<UserFormValues>;
  onSubmit: (data: UserInput, intent: UserFormIntent) => boolean | Promise<boolean>;
  serverError?: unknown;
  onStateChange?: (s: { isDirty: boolean; isValid: boolean; isSubmitting: boolean }) => void;
  managedByEntra?: boolean;
  /** Every field shown and none changed: a person with more rights than the reader. */
  readOnly?: boolean;
  /** The person's roles could not be read: shown from their main role, not changed. */
  rolesLocked?: boolean;
}>(function UserForm({
  defaultValues,
  onSubmit,
  serverError,
  onStateChange,
  managedByEntra = false,
  readOnly = false,
  rolesLocked = false,
}, ref) {
  const { t } = useTranslation(['admin', 'validation']);
  const locale = useLocale();
  const syncedAt = (defaultValues as any)?.external_synced_at as string | null | undefined;
  const resolvedDefaults = useMemo(() => {
    const d: any = { ...(defaultValues ?? {}) };
    if (typeof d.status === 'string') d.status = d.status === 'enabled';
    if (typeof d.status !== 'boolean') d.status = true;
    // `roles` is the list from GET /users/:id/roles. An empty list is a user
    // with no role: the legacy role_id column still holds Contact (NOT NULL)
    // and must not become a chip. That column is used only when `roles` is absent.
    if (Array.isArray(d.roles)) {
      d.role_ids = d.roles.map((r: any) => r?.id).filter(Boolean);
    } else if (!Array.isArray(d.role_ids) || d.role_ids.length === 0) {
      const legacyId = d.role_id || d.role?.id;
      d.role_ids = legacyId ? [legacyId] : [];
    }
    return d;
  }, [defaultValues]);
  const schema = useMemo(() => createUserFormSchema(t), [t]);
  const methods = useZodForm<UserFormValues>({ schema, defaultValues: resolvedDefaults as any });
  const { register, handleSubmit, formState, watch, control, reset, getValues, setValue } = methods;
  const existingPerson = defaultValues != null;
  const statusTouched = !!formState.dirtyFields.status;
  const rolesTouched = !!formState.dirtyFields.role_ids;
  // A contact and an invited person read as off: until the switch is used, it names their status.
  const storedStatus = defaultValues?.status;
  const offLabel = !statusTouched && (storedStatus === 'contact' || storedStatus === 'invited')
    ? t(`users.status.${storedStatus}`)
    : t('common:statuses.disabled');

  // Reset when the person changes. Validating here would show "required" under the email of a
  // new user before anything is typed. isValid is still computed on mount, without those messages,
  // so Save stays disabled until the email is valid and enables after an edit.
  useEffect(() => {
    reset(resolvedDefaults as any);
  }, [reset, resolvedDefaults]);

  useEffect(() => {
    onStateChange?.({ isDirty: formState.isDirty, isValid: formState.isValid, isSubmitting: formState.isSubmitting });
  }, [formState.isDirty, formState.isValid, formState.isSubmitting, onStateChange]);

  const submit = useMemo(
    () => (intent: UserFormIntent) => new Promise<boolean>((resolve) => {
      void handleSubmit(async (values) => {
        const payload: Record<string, unknown> = normalizeEmptyToNull({
          ...values,
          status: values.status ? 'enabled' : 'disabled',
        });
        // The directory writes these fields: they are never sent, so a value the form cannot hold
        // (a phone longer than its limit) does not read as a change.
        if (managedByEntra) for (const field of DIRECTORY_FIELDS) delete payload[field];
        // The switch holds two values of the four a status has (a contact and an invited person read
        // as off): sent untouched, it would disable them. The roles likewise are sent when changed.
        if (existingPerson && !statusTouched) delete payload.status;
        if (existingPerson && !rolesTouched) delete payload.role_ids;
        let ok = false;
        try {
          ok = (await onSubmit(payload as UserInput, intent)) !== false;
          if (ok) reset(values);
        } finally {
          resolve(ok);
        }
      }, () => resolve(false))();
    }),
    [existingPerson, handleSubmit, managedByEntra, onSubmit, reset, rolesTouched, statusTouched],
  );
  useImperativeHandle(ref, () => ({ submit }), [submit]);

  const err = formState.errors as any;
  // The directory fields come from Entra for an Entra account; nothing changes on a read-only person.
  const directoryLocked = managedByEntra || readOnly;
  const heldRoleIds: string[] = Array.isArray(resolvedDefaults.role_ids) ? resolvedDefaults.role_ids : [];
  const selectedCompanyId = watch('company_id') as string | null | undefined;

  return (
    <Box>
      <FormErrorAlert error={serverError} />
      <Stack spacing={1.5}>
        {managedByEntra && (
          <Typography variant="caption" color="text.secondary">
            {t('userForm.entraManagedHint')}
            {syncedAt ? ` ${t('userForm.entraSyncedAt', { date: formatShortDateTime(syncedAt, locale) })}` : ''}
          </Typography>
        )}
        <PropertyRow label={t('userForm.fields.email')} required valueSx={fieldValueSx}>
          <TextField
            variant="standard"
            fullWidth
            {...register('email')}
            error={!!err.email}
            helperText={err.email?.message as string}
            autoComplete="email"
            inputProps={{ 'aria-label': t('userForm.fields.email'), 'aria-required': true }}
            disabled={directoryLocked}
          />
        </PropertyRow>
        <Box sx={twoColumnsSx}>
          <PropertyRow label={t('userForm.fields.firstName')} valueSx={fieldValueSx}>
            <TextField
              variant="standard"
              fullWidth
              {...register('first_name')}
              autoComplete="off"
              inputProps={{ 'aria-label': t('userForm.fields.firstName') }}
              disabled={directoryLocked}
            />
          </PropertyRow>
          <PropertyRow label={t('userForm.fields.lastName')} valueSx={fieldValueSx}>
            <TextField
              variant="standard"
              fullWidth
              {...register('last_name')}
              autoComplete="off"
              inputProps={{ 'aria-label': t('userForm.fields.lastName') }}
              disabled={directoryLocked}
            />
          </PropertyRow>
        </Box>
        <PropertyRow label={t('userForm.fields.jobTitle')} valueSx={fieldValueSx}>
          <TextField
            variant="standard"
            fullWidth
            {...register('job_title')}
            autoComplete="organization-title"
            inputProps={{ 'aria-label': t('userForm.fields.jobTitle') }}
            disabled={directoryLocked}
          />
        </PropertyRow>
        <Box sx={twoColumnsSx}>
          <PropertyRow label={t('userForm.fields.businessPhone')} valueSx={fieldValueSx}>
            <TextField
              variant="standard"
              fullWidth
              {...register('business_phone')}
              autoComplete="tel"
              inputProps={{ 'aria-label': t('userForm.fields.businessPhone') }}
              disabled={directoryLocked}
            />
          </PropertyRow>
          <PropertyRow label={t('userForm.fields.mobilePhone')} valueSx={fieldValueSx}>
            <TextField
              variant="standard"
              fullWidth
              {...register('mobile_phone')}
              autoComplete="tel-national"
              inputProps={{ 'aria-label': t('userForm.fields.mobilePhone') }}
              disabled={directoryLocked}
            />
          </PropertyRow>
        </Box>
        <PropertyRow label={t('userForm.fields.roles')} valueSx={fieldValueSx}>
          <Controller
            control={control}
            name="role_ids"
            render={({ field }) => (
              <MultiRoleSelect
                hideLabel
                label={t('userForm.fields.roles')}
                value={field.value ?? []}
                onChange={(v) => field.onChange(v)}
                disabled={readOnly || rolesLocked}
                heldRoleIds={heldRoleIds}
                error={!!err.role_ids}
                helperText={(err.role_ids?.message as string)
                  || (((field.value ?? []) as string[]).length === 0 ? t('userForm.fields.rolesEmptyHint') : '')}
              />
            )}
          />
        </PropertyRow>
        <PropertyRow label={t('userForm.fields.companyOptional')} valueSx={fieldValueSx}>
          <Controller
            control={control}
            name="company_id"
            render={({ field }) => (
              <CompanySelect
                hideLabel
                label={t('userForm.fields.companyOptional')}
                disabled={readOnly}
                value={field.value as any}
                onChange={(v) => {
                  // The department picker lists the company's departments only: another company
                  // leaves the department chosen in the old one, which travels cleared in the same save.
                  if ((v || null) !== (field.value || null) && getValues('department_id')) {
                    setValue('department_id', null as any, { shouldDirty: true });
                  }
                  field.onChange(v);
                }}
                helperText=""
              />
            )}
          />
        </PropertyRow>
        <PropertyRow label={t('userForm.fields.departmentOptional')} valueSx={fieldValueSx}>
          <Controller
            control={control}
            name="department_id"
            render={({ field }) => (
              <DepartmentSelect
                hideLabel
                label={t('userForm.fields.departmentOptional')}
                companyId={selectedCompanyId || undefined}
                disabled={readOnly}
                value={field.value as any}
                onChange={(v) => field.onChange(v)}
                helperText=""
              />
            )}
          />
        </PropertyRow>
        <Controller
          control={control}
          name="status"
          render={({ field }) => (
            <StatusSwitch
              label={t('userForm.fields.enabled')}
              offLabel={offLabel}
              value={!!field.value}
              onChange={(v) => field.onChange(v)}
              disabled={readOnly}
              error={!!err.status}
              helperText={err.status?.message as string}
              name={field.name}
            />
          )}
        />
      </Stack>
    </Box>
  );
});

export default UserForm;
