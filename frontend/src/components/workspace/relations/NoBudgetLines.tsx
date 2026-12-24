import { Box, Link } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthContext';

/**
 * What the "Add" picker of budget lines says when there is none to add: with the right to create
 * one, "New line" opens the creation page of either nature in a new tab, the record left open.
 */
export default function NoBudgetLines() {
  const { t } = useTranslation(['portfolio', 'ops']);
  const { hasLevel } = useAuth();
  return (
    <Box sx={{ p: 1, fontSize: 13 }}>
      {t('portfolio:workspace.costs.lines.noneAvailable')}
      {hasLevel('budget', 'manager') && (
        <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
          {t('ops:budget.newLine')}
          {(['opex', 'capex'] as const).map((nature) => (
            <Link component={RouterLink} key={nature} target="_blank" rel="noopener" to={`/ops/budget/new?nature=${nature}`}>
              {t(`ops:budget.${nature}`)}
            </Link>
          ))}
        </Box>
      )}
    </Box>
  );
}
