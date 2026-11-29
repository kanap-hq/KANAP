import React from 'react';
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Box,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useTranslation } from 'react-i18next';
import InfoHint from '../workspace/InfoHint';
import type { AutosaveStatus } from '../../hooks/useAutosave';
import { SettingsSaveStatus } from './SettingsPage';

export interface SettingsSectionProps {
  title: string;
  description?: string;
  /** What the list is for, when its rows do not say it: one sentence in a tooltip beside the title. */
  hint?: string;
  children: React.ReactNode;
  defaultExpanded?: boolean;
  actions?: React.ReactNode;
  /** Shown above the content of a collapsible section. */
  controls?: React.ReactNode;
  /**
   * `collapsible` (default): the folding section of the lists of values. `flat`: a section of a
   * settings page (design-ecrans.md §3): the title (13 px, 500) with 24 px above it, the hint beside
   * it, nothing under it; `description`, `defaultExpanded`, `actions` and `controls` do not apply.
   */
  variant?: 'collapsible' | 'flat';
  /**
   * A flat section with an autosave of its own (a screen whose sections save apart, without a page
   * header): its save state, on the right of the title. Omitted, the section shows none.
   */
  status?: AutosaveStatus;
  /** A collapsible section: told each time the person opens or folds it. */
  onExpandedChange?: (expanded: boolean) => void;
  /**
   * A collapsible section its page opens: each new value opens it (a refusal that comes for it),
   * and the person still folds and opens it. The person's clicks render the section alone.
   */
  openRequest?: unknown;
  /** A grey word beside the title: "installation" on a section of the installation's settings. */
  tag?: string;
}

/** The grey word beside a title (`tag`). */
export function SettingsTitleTag({ children }: { children: React.ReactNode }) {
  return (
    <Typography component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{children}</Typography>
  );
}

/** A flat section of a settings page: its title, then its fields. */
function FlatSettingsSection({ title, hint, status, tag, children }: Pick<SettingsSectionProps, 'title' | 'hint' | 'status' | 'tag' | 'children'>) {
  const titleId = React.useId();
  const heading = (
    <Stack direction="row" alignItems="center" spacing={0.5} sx={status === undefined ? { mb: 1 } : undefined}>
      <Typography id={titleId} component="h2" sx={{ fontSize: 13, fontWeight: 500, color: 'kanap.text.primary' }}>
        {title}
      </Typography>
      {tag && <SettingsTitleTag>{tag}</SettingsTitleTag>}
      {hint && <InfoHint text={hint} />}
    </Stack>
  );
  return (
    <Box component="section" aria-labelledby={titleId} sx={{ mt: 3 }}>
      {status === undefined ? heading : (
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2} sx={{ mb: 1 }}>
          {heading}
          <SettingsSaveStatus status={status} />
        </Stack>
      )}
      {children}
    </Box>
  );
}

/**
 * A section of a settings page: collapsible (MUI Accordion with deferred rendering), or flat.
 */
export function SettingsSection(props: SettingsSectionProps) {
  if (props.variant === 'flat') {
    return <FlatSettingsSection title={props.title} hint={props.hint} status={props.status} tag={props.tag}>{props.children}</FlatSettingsSection>;
  }
  return <CollapsibleSettingsSection {...props} />;
}

function CollapsibleSettingsSection({
  title,
  description,
  hint,
  children,
  defaultExpanded = false,
  actions,
  controls,
  onExpandedChange,
  openRequest,
  tag,
}: SettingsSectionProps) {
  const { t } = useTranslation('common');
  const [expanded, setExpanded] = React.useState(defaultExpanded || openRequest !== undefined);
  const [requestSeen, setRequestSeen] = React.useState(openRequest);
  if (openRequest !== requestSeen) {
    setRequestSeen(openRequest);
    if (openRequest !== undefined) setExpanded(true);
  }
  const [hasOpened, setHasOpened] = React.useState(expanded);
  if (expanded && !hasOpened) setHasOpened(true);
  const descriptionId = React.useId();

  const handleChange = (_: React.SyntheticEvent, nextExpanded: boolean) => {
    setExpanded(nextExpanded);
    if (nextExpanded) setHasOpened(true);
    onExpandedChange?.(nextExpanded);
  };

  const shouldRender = hasOpened || expanded;

  return (
    <Accordion
      expanded={expanded}
      onChange={handleChange}
      disableGutters
      elevation={0}
      square
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        '&:before': { display: 'none' },
      }}
    >
      <AccordionSummary
        // The header is the button that folds the section: named after the section, its state in
        // aria-expanded, its description read as such. The chevron and its tooltip are for the eye.
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        expandIcon={(
          <Tooltip title={t(expanded ? 'settingsSection.collapse' : 'settingsSection.expand')}>
            <ExpandMoreIcon />
          </Tooltip>
        )}
      >
        <Stack direction="row" alignItems="center" sx={{ flex: 1, pr: 2 }}>
          <Stack spacing={0.25} sx={{ flex: 1 }}>
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>{title}</Typography>
              {tag && <SettingsTitleTag>{tag}</SettingsTitleTag>}
              {hint && <InfoHint text={hint} />}
            </Stack>
            {description && (
              <Typography id={descriptionId} variant="caption" color="text.secondary">{description}</Typography>
            )}
          </Stack>
          {actions && (
            <Box onClick={(e) => e.stopPropagation()}>
              {actions}
            </Box>
          )}
        </Stack>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0 }}>
        {shouldRender ? (
          <>
            {controls}
            {children}
          </>
        ) : null}
      </AccordionDetails>
    </Accordion>
  );
}

export interface SettingsGroupProps {
  title: string;
  children: React.ReactNode;
  showDivider?: boolean;
}

/**
 * A group container for organizing related settings sections.
 */
export function SettingsGroup({
  title,
  children,
  showDivider = true,
}: SettingsGroupProps) {
  return (
    <Stack spacing={1.5}>
      <Stack spacing={0.25} sx={{ pt: 0.5 }}>
        <Typography
          variant="caption"
          sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.secondary' }}
        >
          {title}
        </Typography>
      </Stack>
      {showDivider && <Box sx={{ borderBottom: 1, borderColor: 'divider' }} />}
      <Stack spacing={1.5}>{children}</Stack>
    </Stack>
  );
}

export default SettingsSection;
