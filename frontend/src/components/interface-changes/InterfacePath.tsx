import React from 'react';
import { Box } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { environmentLabel } from '../../utils/applicationEnvironments';

/** A deployment of the path, already named: its application and its real environment (null when unknown). Null: a missing link. */
export type InterfacePathStop = { application: string; environment: string | null } | null;

export type InterfacePathGaps = {
  /** A binding goes from one environment to another (two known environments that differ). */
  crossEnvironment: boolean;
  /** A deployment of the path is in another environment than the instance's. */
  outsideInstance: boolean;
  /** An instance outside production uses a production deployment. */
  productionOutsideProduction: boolean;
};

/**
 * The gaps of a path read from its known facts only: an unknown environment, or a missing link,
 * proves nothing. Two neighbouring stops are the two ends of a binding.
 */
export function interfacePathGaps(environment: string | null, stops: readonly InterfacePathStop[]): InterfacePathGaps {
  const known = (stop: InterfacePathStop): string | null => stop?.environment ?? null;
  const crossEnvironment = stops.some((stop, index) => {
    const [from, to] = [known(stop), known(stops[index + 1] ?? null)];
    return !!from && !!to && from !== to;
  });
  const outsideInstance = environment != null && stops.some((stop) => !!known(stop) && known(stop) !== environment);
  const productionOutsideProduction = environment != null && environment !== 'prod' && stops.some((stop) => known(stop) === 'prod');
  return { crossEnvironment, outsideInstance, productionOutsideProduction };
}

const tertiarySx = { color: 'kanap.text.tertiary' } as const;
const gapSx = { m: 0, mt: 0.5, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;

/**
 * A binding or an instance in the real order of its deployments (source, relays, target), each with
 * its real environment, after the instance's environment. The gaps are said in words, never by a
 * colour alone. `environment`: the instance's environment, null for a binding outside any instance.
 */
export default function InterfacePath({ environment, stops }: { environment: string | null; stops: readonly InterfacePathStop[] }) {
  const { t } = useTranslation('it');
  const base = 'components.interfacePath';
  const gaps = interfacePathGaps(environment, stops);
  const gapKeys = (Object.keys(gaps) as Array<keyof InterfacePathGaps>).filter((key) => gaps[key]);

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
                {stop.environment ? environmentLabel(t, stop.environment) : <Box component="span" sx={tertiarySx}>{t(`${base}.unknownEnvironment`)}</Box>}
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
