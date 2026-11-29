import React from 'react';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import type { TFunction } from 'i18next';
import { descriptionColumn, nameColumn, retiredColumn, TypedTextField, type EnumEditorColumn } from '../../../components/settings';
import { tableCellTextFieldSx, tealLinkSx } from '../../../theme/formSx';
import type { CatalogLocale, DomainOption, ItOpsEnumOption } from '../../../services/itOpsSettings';
import type { LocationOption } from '../../../hooks/useLocationOptions';
import { connectionTypeCategoryBase, connectionTypeCategoryLabel, connectionTypePortsBase, connectionTypePortsLabel } from '../../../utils/itOpsCatalogDefaults';

/**
 * The columns of the lists of the IT landscape settings that carry columns of their own: connection
 * types, domains, subnets, administration zones and the classification levels. Each list's name
 * comes first (a subnet has none), then its own columns, then "Stop offering".
 */

/** The server's limits (`backend/src/it-ops-settings`): a longer text would be refused. */
export const TEXT_LIMITS = { forest: 200, admin_group: 200, adminZoneDescription: 2000, levelDescription: 4000 } as const;
export const MAX_COUNT = 100_000_000;

/** A number field without the browser's arrows: the count is typed. */
const numberFieldSx = {
  ...tableCellTextFieldSx,
  '& input[type=number]': { appearance: 'textfield', MozAppearance: 'textfield' },
  '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
} as const;

/** A free text column of a list. */
function textColumn<T extends ItOpsEnumOption>(args: {
  key: string;
  header: string;
  width?: string;
  placeholder?: string;
  maxLength?: number;
  shown?: (item: T) => string;
  stored?: (text: string, item: T) => Partial<T>;
}): EnumEditorColumn<T> {
  return {
    key: args.key,
    header: args.header,
    width: args.width,
    render: (item, onChange, isLocked, isFocused, focusRef, cell) => (cell?.builtIn ? null : (
      <TypedTextField
        value={args.shown ? args.shown(item) : String((item as any)[args.key] ?? '')}
        putBack={cell?.putBack(args.key)}
        onText={(text) => onChange(args.stored ? args.stored(text, item) : ({ [args.key]: text || undefined } as Partial<T>))}
        size="small"
        fullWidth
        placeholder={args.placeholder}
        disabled={isLocked}
        inputRef={isFocused ? focusRef : undefined}
        error={!!cell?.issueProps(args.key).error}
        // A field takes the width of its column: its own default width (20 characters) never widens the table.
        inputProps={{ size: 1, ...(args.maxLength ? { maxLength: args.maxLength } : {}), 'aria-label': `${args.header} ${cell?.shownName ?? ''}`.trim(), 'aria-describedby': cell?.issueProps(args.key).describedBy }}
        sx={tableCellTextFieldSx}
      />
    )),
  };
}

/** A whole number column: empty is absent (or `empty`); the server's range is said by the list's checks or kept by `clamp`. */
function numberColumn<T extends ItOpsEnumOption>(args: {
  key: string;
  header: string;
  hint?: string;
  width?: string;
  placeholder?: string;
  clamp?: { min: number; max: number };
  empty?: null;
  minWidth?: string;
}): EnumEditorColumn<T> {
  return {
    key: args.key,
    header: args.header,
    hint: args.hint,
    width: args.width,
    minWidth: args.minWidth,
    render: (item, onChange, isLocked, isFocused, focusRef, cell) => {
      if (cell?.builtIn) return null;
      const value = (item as any)[args.key];
      const parse = (text: string) => {
        if (text.trim() === '') return args.empty === null ? null : undefined;
        const n = Number(text);
        if (!args.clamp || !Number.isFinite(n)) return n;
        return Math.min(args.clamp.max, Math.max(args.clamp.min, Math.trunc(n)));
      };
      return (
        <TypedTextField
          value={value === undefined || value === null ? '' : String(value)}
          putBack={cell?.putBack(args.key)}
          onText={(text) => onChange({ [args.key]: parse(text) } as Partial<T>)}
          size="small"
          fullWidth
          type="number"
          placeholder={args.placeholder}
          disabled={isLocked}
          inputRef={isFocused ? focusRef : undefined}
          error={!!cell?.issueProps(args.key).error}
          inputProps={{ ...(args.clamp ? { min: args.clamp.min, max: args.clamp.max } : {}), 'aria-label': `${args.header} ${cell?.shownName ?? ''}`.trim(), 'aria-describedby': cell?.issueProps(args.key).describedBy }}
          sx={numberFieldSx}
        />
      );
    },
  };
}

/** Connection types: the name, the category (shown translated while shipped) and the typical ports. */
export function connectionTypeColumns(t: TFunction, tc: TFunction, locale: CatalogLocale): EnumEditorColumn<any>[] {
  return [
    nameColumn(tc, '26%', t('pages.settings.placeholders.connectionName')),
    textColumn<ItOpsEnumOption>({
      key: 'category',
      header: tc('enumEditor.category'),
      width: '24%',
      shown: (item) => connectionTypeCategoryLabel(item.category || '', locale),
      stored: (text) => ({ category: connectionTypeCategoryBase(text, locale) }),
    }),
    textColumn<ItOpsEnumOption & { typicalPorts?: string }>({
      key: 'typicalPorts',
      header: t('pages.settings.columns.typicalPorts'),
      width: '24%',
      placeholder: t('pages.settings.placeholders.typicalPorts'),
      // The shipped "custom" types store "specify": the person gives the port, as everywhere else.
      shown: (item) => (item.typicalPorts === 'specify' ? '' : connectionTypePortsLabel(item.typicalPorts || '', locale)),
      stored: (text) => ({ typicalPorts: connectionTypePortsBase(text, locale) || undefined }),
    }),
    retiredColumn(tc, '12%'),
  ];
}

/**
 * Domains: the name (the DNS suffix follows it until it is edited by hand), the DNS suffix, the
 * forest, the numbers of accounts and computers, the trusts (a dialog). A system domain is a line
 * of text.
 */
export function domainColumns(t: TFunction, tc: TFunction, openTrusts: (item: DomainOption & { localId: string }, save: (trusts: DomainOption['trusts']) => void) => void, readOnly: boolean): EnumEditorColumn<any>[] {
  const name = nameColumn<any>(tc, '17%', t('pages.settings.placeholders.domainName'));
  const trustLabel = (item: DomainOption) => {
    const count = item.trusts?.length ?? 0;
    return count ? t('pages.settings.trusts.count', { count }) : t('pages.settings.trusts.none');
  };
  return [
    {
      ...name,
      render: (item, onChange, isLocked, isFocused, focusRef, cell) => {
        if (cell.builtIn) return name.render!(item, onChange, isLocked, isFocused, focusRef, cell);
        return (
          <TypedTextField
            value={cell.shownName}
            putBack={cell.putBack('label')}
            onText={(text) => {
              const patch = cell.retype('label', text) as Partial<DomainOption>;
              const auto = (label: string) => label.toLowerCase().replace(/\s+/g, '');
              const suffix = item.dns_suffix || '';
              onChange(!suffix || suffix === auto(item.label || '') ? { ...patch, dns_suffix: auto(String(patch.label ?? text)) } : patch);
            }}
            size="small"
            fullWidth
            required
            placeholder={t('pages.settings.placeholders.domainName')}
            disabled={isLocked}
            inputRef={isFocused ? focusRef : undefined}
            error={!!cell.issueProps('label').error}
            inputProps={{ maxLength: 200, 'aria-label': tc('enumEditor.name'), 'aria-describedby': cell.issueProps('label').describedBy }}
            sx={tableCellTextFieldSx}
          />
        );
      },
    },
    textColumn<any>({
      key: 'dns_suffix',
      header: t('pages.settings.columns.dnsSuffix'),
      width: '15%',
      placeholder: t('pages.settings.placeholders.dnsSuffix'),
      stored: (text) => ({ dns_suffix: text.toLowerCase() }),
    }),
    { ...textColumn<any>({ key: 'forest', header: t('pages.settings.columns.forest'), width: '14%', placeholder: t('pages.settings.placeholders.forest'), maxLength: TEXT_LIMITS.forest }), hint: t('pages.settings.hints.forest') },
    numberColumn<any>({ key: 'account_count', header: t('pages.settings.columns.accountCount'), hint: t('pages.settings.hints.accountCount'), width: '11%', placeholder: t('pages.settings.placeholders.accountCount'), clamp: { min: 0, max: MAX_COUNT }, minWidth: '110px' }),
    numberColumn<any>({ key: 'machine_count', header: t('pages.settings.columns.computerCount'), hint: t('pages.settings.hints.computerCount'), width: '11%', placeholder: t('pages.settings.placeholders.machineCount'), clamp: { min: 0, max: MAX_COUNT }, minWidth: '110px' }),
    {
      key: 'trusts',
      header: t('pages.settings.columns.trusts'),
      width: '10%',
      render: (item, onChange, _isLocked, _isFocused, _focusRef, cell) => {
        if (cell.builtIn || !item.code) return null;
        if (readOnly) return <Typography sx={{ fontSize: 13, color: 'kanap.text.primary', py: '4px' }}>{trustLabel(item)}</Typography>;
        return (
          <Box
            component="button"
            type="button"
            onClick={() => openTrusts(item, (trusts) => onChange({ trusts }, 'choose'))}
            aria-label={`${t('pages.settings.columns.trusts')} ${cell.shownName}`}
            {...(cell.issueProps('trusts').error ? { 'aria-invalid': true, 'aria-describedby': cell.issueProps('trusts').describedBy } : {})}
            sx={{ ...tealLinkSx, fontSize: 13, py: '4px', ...(cell.issueProps('trusts').error ? { color: 'kanap.danger' } : {}) }}
          >
            {trustLabel(item)}
          </Box>
        );
      },
    },
    retiredColumn(tc, '9%'),
  ];
}

/** Subnets: the site, the CIDR, the VLAN, the network zone (named in the person's language), the description. */
export function subnetColumns(t: TFunction, tc: TFunction, locations: LocationOption[], zones: ItOpsEnumOption[]): EnumEditorColumn<any>[] {
  const select = (key: 'location_id' | 'network_zone', header: string, width: string, options: (item: any) => Array<{ value: string; label: string }>): EnumEditorColumn<any> => ({
    key,
    header,
    width,
    render: (item, onChange, isLocked, _isFocused, _focusRef, cell) => (
      <TextField
        select
        value={item[key] || ''}
        onChange={(e) => onChange({ [key]: e.target.value }, 'choose')}
        size="small"
        fullWidth
        disabled={isLocked}
        error={!!cell.issueProps(key).error}
        sx={tableCellTextFieldSx}
        SelectProps={{ displayEmpty: true, SelectDisplayProps: { 'aria-label': `${header} ${cell.shownName}`.trim(), ...(cell.issueProps(key).error ? { 'aria-invalid': true, 'aria-describedby': cell.issueProps(key).describedBy } : {}) } as React.HTMLAttributes<HTMLDivElement> }}
      >
        <MenuItem value=""><Typography component="span" sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('pages.settings.placeholders.select')}</Typography></MenuItem>
        {options(item).map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
      </TextField>
    ),
  });
  return [
    select('location_id', t('pages.settings.columns.location'), '18%', () => locations.map((loc) => ({ value: loc.id, label: `${loc.location_reference}${loc.name ? ` · ${loc.name}` : ''}` }))),
    textColumn<any>({ key: 'cidr', header: t('pages.settings.columns.cidr'), width: '17%', placeholder: t('pages.settings.placeholders.cidr'), stored: (text) => ({ cidr: text }) }),
    numberColumn<any>({ key: 'vlan_number', header: t('pages.settings.columns.vlan'), width: '10%', placeholder: '1-4094' }),
    select('network_zone', t('pages.settings.columns.networkZone'), '17%', (item) => zones
      .filter((zone) => !zone.deprecated || zone.code === item.network_zone)
      .map((zone) => ({ value: zone.code, label: zone.label }))),
    textColumn<any>({ key: 'description', header: t('pages.settings.columns.description'), width: '24%', stored: (text) => ({ description: text }) }),
    retiredColumn(tc, '9%'),
  ];
}

/** Administration zones: the name, the administrator group, the description (translated while shipped). */
export function adminZoneColumns(t: TFunction, tc: TFunction): EnumEditorColumn<any>[] {
  return [
    nameColumn(tc, '26%', t('pages.settings.placeholders.adminZoneName')),
    textColumn<any>({ key: 'admin_group', header: t('pages.settings.columns.adminGroup'), width: '22%', placeholder: t('pages.settings.placeholders.adminGroup'), maxLength: TEXT_LIMITS.admin_group }),
    descriptionColumn(tc, { width: '36%', maxLength: TEXT_LIMITS.adminZoneDescription, placeholder: t('pages.settings.placeholders.adminZoneDescription'), optional: true }),
    retiredColumn(tc, '12%'),
  ];
}

/** Classification levels: the name, the description, the maximum downtime of a business level. */
export function levelColumns(t: TFunction, tc: TFunction, axis: string, placeholder: string): EnumEditorColumn<any>[] {
  const business = axis === 'businessCriticalityLevels';
  return [
    nameColumn(tc, business ? '26%' : '32%', placeholder),
    descriptionColumn(tc, { width: business ? '38%' : '50%', maxLength: TEXT_LIMITS.levelDescription }),
    // An emptied downtime is "no limit": null, as the server stores it.
    ...(business ? [numberColumn<any>({ key: 'maxMtdMinutes', header: t('pages.settings.columns.maxDowntime'), width: '18%', placeholder: t('pages.settings.placeholders.noLimit'), empty: null })] : []),
    retiredColumn(tc, '12%'),
  ];
}
