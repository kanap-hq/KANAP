import { Tooltip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { deploymentLabel, type DeploymentLabelPieces } from '../../../utils/deploymentLabel';

/** A deployment's label as text, the whole label in a tooltip when it is shortened ("+2"). */
export default function DeploymentLabel({ deployment, environment }: { deployment: DeploymentLabelPieces; environment?: string }) {
  const { t } = useTranslation(['it']);
  const label = deploymentLabel(t, deployment, environment);
  if (!label.full) return <>{label.text}</>;
  return (
    <Tooltip title={label.full}>
      <span aria-label={label.full}>{label.text}</span>
    </Tooltip>
  );
}
