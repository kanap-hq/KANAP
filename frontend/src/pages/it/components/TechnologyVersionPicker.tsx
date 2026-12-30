import React from 'react';
import { Box, CircularProgress, MenuItem, MenuList, Popover, TextField, type Theme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { fieldResetSx } from '../../../theme/formSx';
import { ofAnotherVersion, saysVersion, versionOfNumber, type VersionPrefixes } from './installedVersionFit';
import { matchVersionLabel } from './versionLabelMatch';

export type VersionOption = VersionPrefixes & { id: string };

/**
 * What a link names as its version, in the body of the link routes: an existing version, a label
 * the server resolves without case and creates when missing, or none ("version unknown").
 */
export type VersionChoice = ({ technology_version_id: string | null } | { version_label: string }) & { installed_version?: string | null };

/** The exact number installed (13.2.9) of a link whose version is a branch (13.2), alone: the version stays. */
export type NumberChange = { installed_version: string | null };

/** The longest exact number the server accepts (`INSTALLED_VERSION_MAX`). */
const INSTALLED_VERSION_MAX = 100;

/**
 * The version of a link as a person knows it, once: the exact number when there is one, since it says the version it is
 * of (`2.4.52` is of `2.4`). A number that does not say it stands beside it, in grey (`2022 10.0.20348.2000`).
 */
export function LinkVersion({ label, number }: { label: string | null | undefined; number: string | null | undefined }) {
  if (!number || number === label) return <>{label || <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>—</Box>}</>;
  if (!label || saysVersion(number, label)) return <>{number}</>;
  return <>{label}{' '}<Box component="span" sx={{ ml: 0.25, fontSize: 12, color: 'kanap.text.tertiary' }}>{number}</Box></>;
}

/** What a clipped version says on hover: the exact number first, then the version its support is followed on. */
export const linkVersionTitle = (label: string | null | undefined, number: string | null | undefined, ...rest: string[]): string =>
  Array.from(new Set([number, label, ...rest])).filter(Boolean).join(' · ');

type Props = {
  anchorEl: HTMLElement;
  /**
   * Which edge of the anchor the panel shares. An Add button is `'left'` (the panel grows into
   * the content). A row button is `'right'`, so the panel stays over the table.
   */
  align?: 'left' | 'right';
  /** The technology's versions, newest first; undefined while they load. */
  versions: VersionOption[] | undefined;
  /** The version the link names now (`null`: unknown), marked in the list; absent when adding. */
  current?: string | null;
  /** The exact number the link holds now, with `current`. */
  installed?: string | null;
  onPick: (choice: VersionChoice) => void;
  /** The exact number alone was changed, on a link that exists. Absent when adding: the number goes with the version. */
  onNumber?: (change: NumberChange) => void;
  onClose: () => void;
};

/** Both fields of the panel look like fields: the number has to be seen as one to type. */
const fieldSx = (theme: Theme) => ({
  px: 0.75,
  py: 0.375,
  border: 1,
  borderColor: theme.palette.kanap.border.default,
  borderRadius: 0.75,
  bgcolor: theme.palette.kanap.bg.composer,
  '& input': { fontSize: 13, py: 0.25 },
});

const itemSx = { minHeight: 32, py: 0.75, fontSize: 13, color: 'kanap.text.primary' } as const;

/** The shape of an exact number: that of the version's own builds on Windows, where the last part alone tells the level. */
const exampleOf = (version: VersionOption | undefined): string => {
  const build = version?.build_prefixes?.find((prefix) => /^\d+\.\d+\.\d{4,}$/.test(prefix));
  return build ? `${build}.6019` : '13.2.9';
};

/**
 * The version of a technology link, chosen in one step under the control that opens it: "version
 * unknown", one of the existing versions (filtered as the user types), or the label typed, which
 * the server creates. The label typed finds a version by the server's rule (`versionLabelMatch`:
 * the same label without case, `22.04` for `22.04 LTS`, `2022 Datacenter` for `2022`): that version
 * is offered, never the creation the server would not make. Enter takes it, else the first version
 * that contains the text; it creates the label typed only when no version matches. A full number typed
 * there (13.2.9) is offered first as a number of the version it belongs to (`versionOfNumber`).
 * Between the field and the list, the exact number installed: saved with the version chosen, or alone (Enter, or a
 * click away) on a link that exists. Escape leaves the link as it is. A number that reads as one of
 * another version (`ofAnotherVersion`) is said in one line, and saved all the same.
 */
export default function TechnologyVersionPicker({ anchorEl, align = 'left', versions, current, installed, onPick, onNumber, onClose }: Props) {
  const { t } = useTranslation('it');
  const [text, setText] = React.useState('');
  const [number, setNumber] = React.useState(installed ?? '');
  const listRef = React.useRef<HTMLUListElement | null>(null);
  const typed = text.trim();
  const needle = typed.toLowerCase();
  const contained = (versions ?? []).filter((version) => !needle || version.label.toLowerCase().includes(needle));
  const found = matchVersionLabel(versions ?? [], typed);
  const taken = found.kind === 'none' ? undefined : found.row;
  const matches = taken && !contained.includes(taken) ? [taken, ...contained] : contained;
  const holder = taken ? undefined : versionOfNumber(typed, versions ?? []);
  const label = t('workspace.technology.versionPicker.search');

  const nextNumber = number.trim() || null;
  // The version the number would go with: the one typed, else the link's. Never the one under the
  // mouse: the line below would come and go, move the panel, and the click would take the next version.
  const version = taken ?? holder ?? versions?.find((option) => option.id === current);
  const isOther = !!nextNumber && !!version && ofAnotherVersion(nextNumber, version);
  const numberChanged = nextNumber !== (installed ?? null);
  // A number left as it was is not sent: the server clears it when it is not one of the new version.
  const pick = (choice: VersionChoice) => onPick(numberChanged ? { ...choice, installed_version: nextNumber } : choice);
  const saveNumber = () => {
    if (onNumber && numberChanged) onNumber({ installed_version: nextNumber });
    else onClose();
  };

  const pickNumber = (of: VersionOption) => {
    if (of.id !== current || !onNumber) onPick({ technology_version_id: of.id, installed_version: typed });
    else if (typed !== installed) onNumber({ installed_version: typed });
    else onClose();
  };

  // Enter never creates a version while one matches: a partial label picks its first match.
  const submit = () => {
    if (holder) { pickNumber(holder); return; }
    const match = taken ?? (needle ? matches[0] : undefined);
    if (match) pick({ technology_version_id: match.id });
    else if (typed) pick({ version_label: typed });
  };

  return (
    <Popover
      open
      anchorEl={anchorEl}
      onClose={(_event, reason) => (reason === 'backdropClick' ? saveNumber() : onClose())}
      anchorOrigin={{ vertical: 'bottom', horizontal: align }}
      transformOrigin={{ vertical: 'top', horizontal: align }}
      slotProps={{ paper: { sx: { p: 1, width: 300, mt: 0.5 } } }}
    >
      <TextField
        autoFocus
        fullWidth
        size="small"
        variant="standard"
        placeholder={t('workspace.technology.versionPicker.placeholder')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            listRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus();
          }
          if (event.key === 'Enter') { event.preventDefault(); submit(); }
        }}
        inputProps={{ 'aria-label': label, role: 'combobox', 'aria-expanded': true }}
        sx={[fieldResetSx, fieldSx, { mb: 0.75 }]}
      />
      <Box
        component="label"
        sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75, pl: 0.75, fontSize: 12, color: 'kanap.text.secondary' }}
      >
        <Box component="span" sx={{ flexShrink: 0 }}>{t('workspace.technology.versionPicker.exact')}</Box>
        <TextField
          fullWidth
          size="small"
          variant="standard"
          placeholder={t('workspace.technology.versionPicker.exactPlaceholder', { example: exampleOf(version) })}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            // A version typed or a link to create: Enter takes the version, the number with it.
            if (typed) submit();
            else if (onNumber) saveNumber();
            else listRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus();
          }}
          inputProps={{ maxLength: INSTALLED_VERSION_MAX }}
          sx={[fieldResetSx, fieldSx]}
        />
      </Box>
      {isOther && (
        <Box role="status" sx={{ mb: 0.75, px: 0.75, fontSize: 12, color: 'kanap.text.tertiary' }}>
          {t('workspace.technology.versionPicker.exactOther', { version: version.label })}
        </Box>
      )}
      {!versions ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}><CircularProgress size={18} /></Box>
      ) : (
        <MenuList ref={listRef} role="listbox" aria-label={label} dense disablePadding sx={{ py: 0.25, maxHeight: 260, overflowY: 'auto' }}>
          {!typed && (
            <MenuItem role="option" aria-selected={current === null} selected={current === null} onClick={() => pick({ technology_version_id: null })} sx={{ ...itemSx, color: 'kanap.text.secondary' }}>
              {t('workspace.technology.versionPicker.unknown')}
            </MenuItem>
          )}
          {holder && (
            <MenuItem role="option" aria-selected={false} onClick={() => pickNumber(holder)} sx={itemSx}>
              <span>{holder.label}{typed !== holder.label && <>{' '}<Box component="span" sx={{ ml: 0.25, fontSize: 12, color: 'kanap.text.tertiary' }}>{typed}</Box></>}</span>
            </MenuItem>
          )}
          {matches.map((version) => (
            <MenuItem
              key={version.id}
              role="option"
              aria-selected={current === version.id}
              selected={current === version.id}
              onClick={() => pick({ technology_version_id: version.id })}
              sx={itemSx}
            >
              {version.label}
            </MenuItem>
          ))}
          {typed && !taken && (
            <MenuItem role="option" aria-selected={false} onClick={() => pick({ version_label: typed })} sx={itemSx}>
              {t('workspace.technology.versionPicker.create', { label: typed })}
            </MenuItem>
          )}
        </MenuList>
      )}
    </Popover>
  );
}
