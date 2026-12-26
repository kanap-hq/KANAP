import { useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';

/** One typed version the catalog writes otherwise, of `GET /technologies/:id/version-moves`. */
type VersionMove = {
  from: { id: string; label: string };
  to: { id: string; label: string };
  servers: number;
  applications: number;
  /** Declarations of applications the caller cannot read stay where they are. */
  applications_hidden: boolean;
};

/**
 * Under the versions of a catalog technology: the servers and applications still on a version typed
 * by hand, and the gesture that moves them to the catalog version. Nothing moves without it.
 */
export default function TechnologyVersionMoves({ technologyId, versionKey, onMoved, onError }: {
  technologyId: string;
  /** The versions on screen: a change asks again. */
  versionKey: string;
  onMoved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['technology-version-moves', technologyId, versionKey],
    queryFn: async () => (await api.get<{ moves: VersionMove[] }>(`/technologies/${technologyId}/version-moves`)).data,
  });
  const moves = query.data?.moves ?? [];
  if (moves.length === 0) return null;

  const move = async (item: VersionMove) => {
    setBusy(true);
    try {
      await api.post(`/technologies/${technologyId}/version-moves`, { from_version_id: item.from.id, to_version_id: item.to.id });
      await onMoved();
      await queryClient.invalidateQueries({ queryKey: ['technology-version-moves', technologyId] });
      await queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
    } catch (err) {
      onError(getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={0.5} data-testid="technology-version-moves">
      {moves.map((item) => (
        <Box key={item.from.id} sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {t('workspace.technology.moves.line', {
              from: item.from.label,
              to: item.to.label,
              links: [
                item.servers > 0 ? t('workspace.technology.moves.servers', { count: item.servers }) : null,
                item.applications > 0 ? t('workspace.technology.moves.applications', { count: item.applications }) : null,
              ].filter(Boolean).join(', '),
            })}
            {item.applications_hidden && ` ${t('workspace.technology.moves.hidden', { from: item.from.label })}`}
          </Typography>
          <Button variant="text" size="small" onClick={() => void move(item)} disabled={busy} sx={{ fontSize: 12, minWidth: 0, px: 1 }}>
            {t('workspace.technology.moves.move', { to: item.to.label })}
          </Button>
        </Box>
      ))}
    </Stack>
  );
}
