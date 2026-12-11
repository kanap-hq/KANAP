import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BulkEditField } from '../../components/bulk-edit/BulkEditDialog';
import FlatSelect from '../../components/bulk-edit/BulkEditFlatSelect';
import MultiChoiceField, { lookupFieldProps } from '../../components/fields/MultiChoiceField';
import UserMultiSelect from '../../components/fields/UserMultiSelect';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import useApplicationClassificationCatalog from '../../hooks/useApplicationClassificationCatalog';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { classificationText } from '../../utils/applicationClassification';
import { offeredCatalogOptions } from '../../utils/catalogOffered';

/** The dialog holds one value per field: a list of people travels as their ids joined by commas. */
const toIds = (value: string | null): string[] => (value ? value.split(',') : []);

function ownersField(field: 'owners_business' | 'owners_it', label: string): BulkEditField {
  return {
    key: field,
    label,
    optional: true,
    render: ({ value, onChange, label: aria, disabled }) => (
      <UserMultiSelect
        hideLabel
        label={aria}
        value={toIds(value)}
        // Removing every person is "nothing picked"; leaving the role empty is the dialog's Empty button.
        onChange={(ids) => onChange(ids.length > 0 ? ids.join(',') : null)}
        disabled={disabled}
      />
    ),
    changes: (value) => ({ [field]: toIds(value) }),
  };
}

type CompanyOption = { id: string; name: string };

/** The companies the selection takes in place of its own: active companies only (the lookup offers no other). */
function CompaniesPicker({ value, onChange, label, disabled }: { value: string | null; onChange: (value: string | null) => void; label: string; disabled: boolean }) {
  const { t } = useTranslation('common');
  const picker = useLookupPicker<CompanyOption>({ endpoint: '/companies/lookup', value: toIds(value) });
  return (
    <MultiChoiceField<CompanyOption>
      {...lookupFieldProps(picker.autocomplete)}
      options={picker.options}
      value={picker.selected}
      onChange={(next) => {
        picker.remember(next);
        onChange(next.length > 0 ? next.map((company) => company.id).join(',') : null);
      }}
      getOptionLabel={(option) => picker.label(option, (company) => company.name ?? '')}
      getOptionKey={(option) => option.id}
      ariaLabel={label}
      placeholder={t('selects.notSet')}
      disabled={disabled || picker.hydrating}
    />
  );
}

/**
 * The fields "Change the selection" changes on applications (`POST /applications/bulk-update`, lot F2
 * of 26.11.8): business owners and IT owners (the people picked replace that role's, as on the
 * application page; emptied, the role has nobody), companies (the active companies picked replace
 * the applications' own; emptied, none; the departments of a company removed go with it), category (the categories still offered, never
 * empty; decision D15 of 26.11.9), lifecycle (the lifecycles still offered, never empty), business
 * and cyber criticality (the levels still offered, as on the application page; may be emptied).
 */
export function useApplicationBulkFields(): BulkEditField[] {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const { data: catalog } = useApplicationClassificationCatalog();

  return useMemo<BulkEditField[]>(() => {
    // Rule P7: a retired value is offered to no record of a selection (the API refuses it on the
    // records that do not hold it).
    const offered = (options: ReadonlyArray<{ code: string; label?: string | null; deprecated?: boolean }> | undefined) => offeredCatalogOptions(options)
      .filter((option) => typeof option.code === 'string' && option.code.trim() !== '')
      .map((option) => ({ value: option.code, label: option.label || option.code }));
    const lifecycleOptions = offered(byField.lifecycleStatus);
    const categoryOptions = offered(byField.applicationCategory);
    const criticalityOptions = offered(catalog?.businessCriticalityLevels);
    const cyberOptions = offered(catalog?.cyberCriticalityLevels);
    return [
      ownersField('owners_business', t('pages.applications.columns.businessOwners')),
      ownersField('owners_it', t('pages.applications.columns.itOwners')),
      {
        key: 'companies',
        label: t('pages.applications.columns.companies'),
        optional: true,
        render: ({ value, onChange, label, disabled }) => <CompaniesPicker value={value} onChange={onChange} label={label} disabled={disabled} />,
        changes: (value) => ({ companies: toIds(value) }),
      },
      {
        key: 'category',
        label: t('pages.applications.columns.category'),
        optional: false,
        render: ({ value, onChange, label, disabled }) => <FlatSelect value={value} onChange={onChange} label={label} disabled={disabled} options={categoryOptions} />,
        changes: (value) => ({ category: value }),
      },
      {
        key: 'lifecycle',
        label: t('common.lifecycle'),
        optional: false,
        render: ({ value, onChange, label, disabled }) => <FlatSelect value={value} onChange={onChange} label={label} disabled={disabled} options={lifecycleOptions} />,
        changes: (value) => ({ lifecycle: value }),
      },
      {
        key: 'criticality',
        label: classificationText('Business criticality'),
        optional: true,
        render: ({ value, onChange, label, disabled }) => <FlatSelect value={value} onChange={onChange} label={label} disabled={disabled} options={criticalityOptions} />,
        changes: (value) => ({ criticality: value }),
      },
      {
        key: 'cyber_criticality',
        label: classificationText('Cyber criticality'),
        optional: true,
        render: ({ value, onChange, label, disabled }) => <FlatSelect value={value} onChange={onChange} label={label} disabled={disabled} options={cyberOptions} />,
        changes: (value) => ({ cyber_criticality: value }),
      },
    ];
  }, [byField.applicationCategory, byField.lifecycleStatus, catalog?.businessCriticalityLevels, catalog?.cyberCriticalityLevels, t]);
}
