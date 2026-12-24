import TextTooltip from '../../../components/workspace/TextTooltip';
import useApplicationClassificationCatalog from '../../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Box, MenuItem, Popover, Typography, useTheme, type Theme } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { buildItemPath } from '../../../utils/item-ref';
import {
  PortfolioMetadataItem,
  PortfolioStatusMetadata,
} from '../../portfolio/workspace/PortfolioMetadataBar';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx } from '../../../theme/formSx';
import { CRITICALITY_COLORS, getDotColor, LIFECYCLE_COLORS } from '../../../utils/statusColors';
import { classificationText } from '../../../utils/applicationClassification';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../utils/catalogOffered';
import { legCards } from '../components/interface-flow/directGroups';

type Props = {
  lifecycle: string;
  criticality: string;
  classificationIncomplete?: boolean;
  sourceName?: string | null;
  targetName?: string | null;
  sourceApplicationId?: string | null;
  targetApplicationId?: string | null;
  legs?: readonly { leg_type: string; source_application_id?: string | null; target_application_id?: string | null; flow_label?: string | null }[];
  routeType: 'direct' | 'via_middleware';
  dataClass: string;
  containsPii: boolean;
  disabled?: boolean;
  onLifecycleChange: (next: string) => void;
  onCriticalityChange: (next: string) => void;
  onDataClassChange: (next: string) => void;
  onFlowClick?: () => void;
};

// The look of a record link in a metadata bar (the supplier of a contact): neutral, teal and underlined on hover.
const applicationLinkSx = (theme: Theme) => ({
  color: 'inherit',
  textDecoration: 'none',
  '&:hover': { color: theme.palette.kanap.teal, textDecoration: 'underline', textUnderlineOffset: '2px' },
});

function humanize(value: string | null | undefined) {
  const text = String(value || '').trim();
  if (!text) return classificationText('Not set');
  return text.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
}

export default function InterfaceMetadataBar({
  lifecycle,
  criticality,
  classificationIncomplete = false,
  sourceName,
  targetName,
  sourceApplicationId,
  targetApplicationId,
  legs = [],
  routeType,
  dataClass,
  containsPii,
  disabled = false,
  onLifecycleChange,
  onCriticalityChange,
  onDataClassChange,
  onFlowClick,
}: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const theme = useTheme();
  const { byField, labelFor } = useItOpsEnumOptions();
  const [dataClassAnchor, setDataClassAnchor] = React.useState<HTMLElement | null>(null);

  const lifecycleOptions = React.useMemo(() => (
    // Rule P7: the values still offered, plus the one the interface holds.
    offeredCatalogOptions(byField.lifecycleStatus, lifecycle)
      .map((item) => ({
        value: item.code,
        label: catalogOptionLabel(item, t),
        color: getDotColor(LIFECYCLE_COLORS[item.code] || 'default', theme.palette.mode),
      }))
  ), [byField.lifecycleStatus, lifecycle, theme.palette.mode]);

  const criticalityOptions = [{ value: '', label: classificationText('Not set'), color: getDotColor('default', theme.palette.mode) }, ...offeredCatalogOptions(classificationCatalog?.businessCriticalityLevels, criticality).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t), color: getDotColor('default', theme.palette.mode) }))];

  const dataClassOptions = React.useMemo(() => (
    offeredCatalogOptions(byField.dataClass, dataClass)
      .map((item) => ({
        value: item.code,
        label: catalogOptionLabel(item, t),
      }))
  ), [byField.dataClass, dataClass]);

  // Each application opens its own page; the arrow stays text. Without both, the item leads to the Flow tab.
  const direct = legs.filter(l => l.leg_type === 'direct').map(legCards);
  const loads = legs.filter(l => l.leg_type === 'load').length;
  // As many as the Flow tab draws: direct transfers share their cards.
  const inputs = new Set(direct.map(c => c.source)).size + legs.filter(l => l.leg_type === 'extract').length;
  const outputs = new Set(direct.map(c => c.target)).size + loads;
  const several = inputs > 1 || outputs > 1;
  const flowLinked = !several && !!(sourceName && targetName && sourceApplicationId && targetApplicationId);
  const applicationLink = (applicationId: string, name: string) => (
    <TextTooltip asChild title={t('it:workspace.interface.metadata.openApplication')}>
      <Box
        component={RouterLink}
        to={`${buildItemPath('application', applicationId)}/overview`}
        sx={applicationLinkSx}
      >
        {name}
      </Box>
    </TextTooltip>
  );
  const flowLabel = several
    ? `${t('it:workspace.interface.exchange.inputs')} (${inputs}) → ${t('it:workspace.interface.exchange.outputs')} (${outputs})`
    : flowLinked
    ? <>{applicationLink(sourceApplicationId!, sourceName!)} -&gt; {applicationLink(targetApplicationId!, targetName!)}</>
    : sourceName && targetName
      ? `${sourceName} -> ${targetName}`
      : t('it:workspace.interface.metadata.applicationsMissing');
  const routeLabel = direct.length && loads
    ? [t('it:enums.routeType.direct'), t('it:enums.routeType.viaMiddleware')].join(' · ')
    : routeType === 'via_middleware' ? t('it:enums.routeType.viaMiddleware') : t('it:enums.routeType.direct');
  const dataClassLabel = classificationCatalog?.dataClasses.find((item) => item.code === dataClass)?.label || dataClass || classificationText('Not set');

  return (
    <>
      <PortfolioStatusMetadata
        value={lifecycle || 'active'}
        label={labelFor('lifecycleStatus', lifecycle) || humanize(lifecycle)}
        color={getDotColor(LIFECYCLE_COLORS[lifecycle] || 'default', theme.palette.mode)}
        options={lifecycleOptions}
        onChange={onLifecycleChange}
        disabled={disabled}
      />
      <PortfolioStatusMetadata
        name={t('it:workspace.connection.compliance.criticality')}
        value={criticality || ''}
        label={`${classificationCatalog?.businessCriticalityLevels.find((item) => item.code === criticality)?.label || criticality || classificationText('Not set')}${classificationIncomplete ? ` (${classificationText('Incomplete inheritance')})` : ''}`}
        color={getDotColor(CRITICALITY_COLORS[criticality] || 'default', theme.palette.mode)}
        options={criticalityOptions}
        onChange={onCriticalityChange}
        disabled={disabled}
      />
      <PortfolioMetadataItem
        label={t('it:workspace.interface.metadata.flow')}
        onClick={flowLinked ? undefined : onFlowClick}
        disabled={flowLinked || !onFlowClick}
      >
        {flowLabel}
      </PortfolioMetadataItem>
      <PortfolioMetadataItem label={t('it:workspace.interface.metadata.route')} onClick={onFlowClick} disabled={!onFlowClick}>
        {routeLabel}
      </PortfolioMetadataItem>
      <PortfolioMetadataItem
        label={t('it:workspace.interface.metadata.data')}
        onClick={(event) => !disabled && setDataClassAnchor(event.currentTarget)}
        disabled={disabled}
      >
        {dataClassLabel}
      </PortfolioMetadataItem>
      <PortfolioMetadataItem disabled>
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Typography component="span" sx={{ fontSize: 12 }}>
            {containsPii ? t('it:workspace.connection.compliance.effectivePii') : t('it:workspace.interface.bindings.noPii')}
          </Typography>
        </Box>
      </PortfolioMetadataItem>

      <Popover
        open={Boolean(dataClassAnchor)}
        anchorEl={dataClassAnchor}
        onClose={() => setDataClassAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      >
        <Box sx={{ minWidth: 200, py: 0.5 }}>
          {dataClassOptions.map((option) => (
            <MenuItem
              key={option.value}
              selected={option.value === dataClass}
              sx={drawerMenuItemSx}
              onClick={() => {
                onDataClassChange(option.value);
                setDataClassAnchor(null);
              }}
            >
              {option.label}
            </MenuItem>
          ))}
        </Box>
      </Popover>
    </>
  );
}
