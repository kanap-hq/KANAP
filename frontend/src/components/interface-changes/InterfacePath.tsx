import React from 'react';
import { Box } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { environmentLabel } from '../../utils/applicationEnvironments';

/** A deployment of the path, already named: its application and its real environment (null when unknown). Null: a missing link. */
export type InterfacePathStop = { application: string; environment: string | null } | null;

export type InterfacePathProps = {
  /** The instance's environment; null for a binding outside any instance. */
  environment: string | null;
  /** The deployments in their real order: source, relays, target. */
  stops: readonly InterfacePathStop[];
  /** A binding joins two different environments (the server's `cross_environment`). */
  crossEnvironment: boolean;
  /** A binding uses another environment than the instance's (the server's `outside_interface_instance_environment`). */
  outsideInstance: boolean;
};

const code = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/-/g, '_');
const tertiarySx = { color: 'kanap.text.tertiary' } as const;
const gapSx = { m: 0, mt: 0.5, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;

/**
 * A binding or an instance in the real order of its deployments, each with its real environment,
 * after the instance's environment. The gaps are said in words, never by a colour alone: the two
 * the server measures, and production used by an instance outside production.
 */
export default function InterfacePath({ environment, stops, crossEnvironment, outsideInstance }: InterfacePathProps) {
  const { t } = useTranslation('it');
  const base = 'components.interfacePath';
  const attachment = code(environment);
  const productionOutsideProduction = !!attachment && attachment !== 'prod' && stops.some((stop) => code(stop?.environment) === 'prod');
  const gaps = { crossEnvironment, outsideInstance, productionOutsideProduction };
  const gapKeys = (Object.keys(gaps) as Array<keyof typeof gaps>).filter((key) => gaps[key]);

  return (
    <Box sx={{ fontSize: 13 }}>
      <Box component="p" sx={{ m: 0 }}>
        {environment != null && <>{t(`${base}.instance`, { environment: environmentLabel(t, environment) })}{' · '}</>}
        {stops.map((stop, index) => (
          <React.Fragment key={index}>
            {index > 0 && ' → '}
            {stop ? (
              <span>
                {stop.application}{' '}
                {code(stop.environment) ? environmentLabel(t, stop.environment) : <Box component="span" sx={tertiarySx}>{t(`${base}.unknownEnvironment`)}</Box>}
              </span>
            ) : <Box component="span" sx={tertiarySx}>{t(`${base}.missingLink`)}</Box>}
          </React.Fragment>
        ))}
      </Box>
      {gapKeys.map((key) => (
        <Box component="p" key={key} sx={gapSx}>
          <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />
          {t(`${base}.gaps.${key}`)}
        </Box>
      ))}
    </Box>
  );
}
