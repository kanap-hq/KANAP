import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { SettingsSaveStatus } from '../../../components/settings';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { NameDescriptionDialog } from './NameDescriptionDialog';
import { useInvalidateSharedLists } from './sharedLists';
import TabActions from './TabActions';
import type { PortfolioTeam, SettingsTabProps } from './types';
import { useSettingsDelete } from './useSettingsDelete';
import { useSettingSwitches } from './useSettingSwitches';
import { ValueRow } from './ValueRow';

/** The teams tab: the teams contributors belong to. */
export default function TeamsTab({ canEdit }: SettingsTabProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  const invalidate = useInvalidateSharedLists();
  const [teams, setTeams] = useState<PortfolioTeam[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<PortfolioTeam | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await api.get('/portfolio/teams');
      setTeams(res.data || []);
      setLoadError(null);
      setLoaded(true);
    } catch (e: any) {
      setLoadError(getApiErrorMessage(e, t, t('settings.messages.loadFailed')));
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const teamsChanged = useCallback(async () => {
    invalidate('teams');
    await loadData();
  }, [invalidate, loadData]);

  const deleteItem = useSettingsDelete({ canEdit, onDeleted: teamsChanged, onError: setError });

  const handleEditTeam = useCallback((team: PortfolioTeam) => {
    setEditingTeam(team);
    setTeamDialogOpen(true);
  }, []);

  const handleCreateTeam = useCallback(() => {
    setEditingTeam(null);
    setTeamDialogOpen(true);
  }, []);

  const handleDeleteTeam = useCallback((id: string) => deleteItem({
    id,
    name: teams.find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/teams',
    check: true,
    failed: t('settings.teams.messages.deleteFailed'),
  }), [deleteItem, teams, t]);

  const switches = useSettingSwitches();
  const handleToggleTeam = (team: PortfolioTeam) => {
    if (!canEdit) return;
    switches.toggle(team.id, team.is_active, async (is_active) => {
      await api.patch(`/portfolio/teams/${team.id}`, { is_active });
      await teamsChanged();
    });
  };

  const handleSeedTeams = useCallback(async () => {
    if (!canEdit) return;
    try {
      const res = await api.post('/portfolio/teams/seed-defaults');
      if (res.data?.created > 0) {
        teamsChanged();
      }
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('settings.teams.messages.seedDefaultsFailed')));
    }
  }, [canEdit, teamsChanged, t]);

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!loaded) return null;

  return (
    <>
      {canEdit && (
        <TabActions>
          <Stack direction="row" spacing={1} alignItems="center">
            <SettingsSaveStatus status={switches.autosave.status} />
            {teams.length === 0 && (
              <Button variant="action" startIcon={<PlaylistAddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleSeedTeams}>
                {t('settings.actions.seedDefaults')}
              </Button>
            )}
            <Button variant="action-primary" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleCreateTeam}>
              {t('settings.actions.addTeam')}
            </Button>
          </Stack>
        </TabActions>
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {switches.refusals.map(({ field, failure }) => (
        <Alert key={field} severity="error" sx={{ mb: 2 }}>
          {getApiErrorMessage(failure, t, t('settings.teams.messages.updateFailed'))}
        </Alert>
      ))}

      <TeamsSection
        teams={teams.map((team) => ({ ...team, is_active: switches.shown(team.id, team.is_active) }))}
        canEdit={canEdit}
        onEdit={handleEditTeam}
        onDelete={handleDeleteTeam}
        onToggle={handleToggleTeam}
      />

      <NameDescriptionDialog
        open={teamDialogOpen}
        title={editingTeam ? t('settings.teams.dialog.editTitle') : t('settings.teams.dialog.createTitle')}
        initialName={editingTeam?.name}
        initialDescription={editingTeam?.description}
        duplicateMessage={t('settings.teams.messages.duplicateName')}
        save={(name, description) => (editingTeam
          ? api.patch(`/portfolio/teams/${editingTeam.id}`, { name, description })
          : api.post('/portfolio/teams', { name, description }))}
        onClose={() => setTeamDialogOpen(false)}
        onSaved={() => {
          setTeamDialogOpen(false);
          teamsChanged();
        }}
      />
    </>
  );
}

// Teams Section Component
function TeamsSection({
  teams,
  canEdit,
  onEdit,
  onDelete,
  onToggle,
}: {
  teams: PortfolioTeam[];
  canEdit: boolean;
  onEdit: (team: PortfolioTeam) => void;
  onDelete: (id: string) => void;
  onToggle: (team: PortfolioTeam) => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  if (teams.length === 0) {
    return (
      <Typography className="kanap-empty-state" sx={{ fontSize: 13, color: 'kanap.text.tertiary', m: 0 }}>
        {t('settings.teams.empty')}
      </Typography>
    );
  }

  return (
    <Stack spacing={2}>

      <Card>
        <CardContent sx={{ p: 2 }}>
          <Stack spacing={1}>
            {teams.map((team) => (
              <ValueRow
                key={team.id}
                label={team.name}
                description={team.description}
                meta={t('settings.teams.memberCount', { count: team.member_count })}
                active={team.is_active}
                canEdit={canEdit}
                onToggle={() => onToggle(team)}
                onEdit={() => onEdit(team)}
                onDelete={() => onDelete(team.id)}
              />
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
