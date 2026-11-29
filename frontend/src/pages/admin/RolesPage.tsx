import React from 'react';
import PageHeader from '../../components/PageHeader';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControl, Grid, InputLabel, List, ListItemButton, ListItemText, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { refusalCounts } from '../../utils/deleteRefusal';
import { RESOURCE_LABELS } from '../../utils/permissionLabels';
import { PERMISSION_GROUPS } from './rolePermissionGroups';
import { roleDescription, roleLabel } from '../../utils/roleLabel';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RecordHistoryButton from '../../components/history/RecordHistoryButton';
import { useDataAccessAdmin } from '../../auth/dataAccess';
import { useKanapDialogs } from '../../components/design';

type Role = {
  id: string;
  role_name: string;
  role_description: string;
  is_system?: boolean;
  is_built_in?: boolean;
  user_count?: number;
  /** Whether the reader may give the role, as the server reads it: a copy gives its rights too. */
  grantable?: boolean;
};
type PermissionLevel = 'reader'|'contributor'|'member'|'admin'|null;
type ConcretePermissionLevel = Exclude<PermissionLevel, null>;


// Flat list of all resources for API compatibility
const RESOURCES = Object.values(PERMISSION_GROUPS).flat();

const ALL_LEVEL_OPTIONS: Array<{ value: ConcretePermissionLevel; label: string }> = [
  { value: 'reader', label: 'roles.levels.reader' },
  { value: 'contributor', label: 'roles.levels.contributor' },
  { value: 'member', label: 'roles.levels.member' },
  { value: 'admin', label: 'roles.levels.admin' },
];

const LEVEL_RANK: Record<ConcretePermissionLevel, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

function getLevelOptions(resource: string): Array<{ value: ConcretePermissionLevel; label: string }> {
  if (resource === 'knowledge') {
    return ALL_LEVEL_OPTIONS.filter((option) => option.value !== 'contributor');
  }
  // Two levels: the pages of these rights are read or administered (a member level reads as reader).
  if (resource === 'organization' || resource === 'settings') {
    return ALL_LEVEL_OPTIONS.filter((option) => option.value === 'reader' || option.value === 'admin');
  }
  if (resource === 'ai_settings') {
    return ALL_LEVEL_OPTIONS.filter((option) => option.value === 'admin');
  }
  if (resource === 'ai_agents') {
    return ALL_LEVEL_OPTIONS.filter((option) => option.value !== 'member');
  }
  if (resource === 'ai_chat' || resource === 'ai_mcp') {
    return ALL_LEVEL_OPTIONS.filter((option) => option.value !== 'contributor');
  }
  return ALL_LEVEL_OPTIONS;
}

export default function RolesPage() {
  const { hasLevel } = useAuth();
  const { t, i18n } = useTranslation(['admin', 'common']);
  const canEdit = hasLevel('users','admin');
  // A role's history: users at admin level with access to all data, shipped roles included.
  const canReadHistory = useDataAccessAdmin();
  const qc = useQueryClient();
  const dialogs = useKanapDialogs();
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<{ items: Role[] }>('/roles')).data.items });
  const language = i18n.resolvedLanguage || i18n.language;
  // Alphabetical in the language on screen. The stored English name stays the sort key on the server.
  const orderedRoles = React.useMemo(() => {
    const list = [...(roles ?? [])];
    list.sort((a, b) => roleLabel(a, t).localeCompare(roleLabel(b, t), language, { sensitivity: 'base' }));
    return list;
  }, [roles, t, language]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  // A refused write of the selected role (rename, duplicate, rights), in the interface language.
  const [writeError, setWriteError] = React.useState<string | null>(null);
  const refusal = (error: unknown) => getApiErrorMessage(error, t, t('roles.messages.saveFailed'));
  const selected = orderedRoles.find((r: Role) => r.id === selectedId) ?? orderedRoles[0] ?? null;

  React.useEffect(() => {
    if (!selectedId && orderedRoles.length > 0) setSelectedId(orderedRoles[0].id);
  }, [orderedRoles, selectedId]);

  const { data: perms } = useQuery({
    queryKey: ['role-perms', selected?.id],
    queryFn: async ({ queryKey }: { queryKey: any[] }) => {
      const id = queryKey[1] as string;
      const res = await api.get(`/roles/${id}/permissions`);
      return res.data as Record<string, PermissionLevel>;
    },
    enabled: !!selected?.id,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = React.useState<Record<string, PermissionLevel>>({});
  // On role change, clear draft immediately to avoid showing previous role values
  React.useEffect(() => { setDraft({}); setWriteError(null); }, [selected?.id]);
  // When fetched, apply role permissions to draft
  React.useEffect(() => { setDraft((perms || {}) as any); }, [perms]);

  const { mutate: savePerms, isPending } = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      await api.put(`/roles/${selected.id}/permissions`, { permissions: draft });
    },
    onSuccess: async () => {
      if (selected?.id) {
        // Optimistically sync cache to current draft to ensure immediate correctness
        qc.setQueryData(['role-perms', selected.id], { ...(draft as any) });
        await qc.invalidateQueries({ queryKey: ['role-perms', selected.id] });
      }
      // The checkboxes stay as saved: the page already shows the result.
    },
    onMutate: () => setWriteError(null),
    // Nothing was saved: the selectors show the saved levels again.
    onError: (error: unknown) => {
      setWriteError(refusal(error));
      setDraft({ ...((perms || {}) as Record<string, PermissionLevel>) });
    },
  });

  // Create role modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');
  const [createError, setCreateError] = React.useState<string | null>(null);
  const openCreate = () => { setCreateError(null); setCreateOpen(true); };
  const { mutate: createRole, isPending: creating } = useMutation({
    mutationFn: async () => {
      const res = await api.post('/roles', { role_name: newName.trim(), role_description: newDesc.trim() });
      return res.data as Role;
    },
    onSuccess: async (created: Role) => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      setSelectedId(created?.id || null);
      setCreateOpen(false);
      setNewName(''); setNewDesc('');
    },
    onMutate: () => setCreateError(null),
    onError: (error: unknown) => setCreateError(refusal(error)),
  });

  // Duplicate role: the name of the copy is asked first, proposed in the language on screen.
  const { mutate: duplicateRole, isPending: duplicating } = useMutation({
    mutationFn: async (roleName: string) => {
      if (!selected) return null;
      const res = await api.post(`/roles/${selected.id}/duplicate`, { role_name: roleName });
      return res.data as Role;
    },
    onSuccess: async (created: Role | null) => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      // The copy is selected, so its name and permissions are what the page shows.
      if (created?.id) setSelectedId(created.id);
    },
    onMutate: () => setWriteError(null),
    onError: (error: unknown) => setWriteError(refusal(error)),
  });

  // Update role meta (name/description)
  const [editName, setEditName] = React.useState('');
  const [editDesc, setEditDesc] = React.useState('');
  React.useEffect(() => {
    // A role without a description shows an empty field, not the description of the role shown before.
    if (selected) { setEditName(selected.role_name ?? ''); setEditDesc(selected.role_description ?? ''); }
  }, [selected?.id]);
  const { mutate: saveMeta, isPending: savingMeta } = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      await api.put(`/roles/${selected.id}`, { role_name: editName.trim(), role_description: editDesc.trim() });
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['roles'] }); },
    onMutate: () => setWriteError(null),
    onError: (error: unknown) => setWriteError(refusal(error)),
  });

  // Delete role
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const { mutateAsync: doDelete, isPending: deleting } = useMutation({
    mutationFn: async () => { if (selected) await api.delete(`/roles/${selected.id}`); },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      setConfirmDelete(false);
      setSelectedId(null);
    },
  });
  const openDelete = () => { setDeleteError(null); setConfirmDelete(true); };
  const confirmRoleDelete = async () => {
    try {
      await doDelete();
    } catch (error) {
      // A refusal in the interface language (ROLE_IN_USE, ROLE_BUILT_IN), with what to do instead.
      setDeleteError(getApiErrorMessage(error, t, t('roles.messages.deleteFailed')));
    }
  };
  // A role given to users is refused: the dialog says so, as the server would, with Close only.
  const usersOfSelected = selected?.user_count ?? 0;
  const deleteRefusal = usersOfSelected > 0
    ? t('errors:ROLE_IN_USE', {
      count: usersOfSelected,
      usages: refusalCounts({ usages: [{ type: 'users', total: usersOfSelected }] }, t, i18n?.resolvedLanguage || i18n?.language || 'en'),
    })
    : deleteError;

  const roleKey = (selected?.role_name ?? '').toLowerCase();
  const isSystem = !!selected?.is_system && (roleKey === 'administrator' || roleKey === 'contact');
  const isBuiltIn = !!selected?.is_built_in;
  const locked = isSystem || isBuiltIn;
  const selectedLabel = selected ? roleLabel(selected, t) : '';
  const lockedMessage = isSystem
    ? (roleKey === 'contact'
      ? t('roles.messages.contactLocked')
      : t('roles.messages.administratorLocked'))
    : t('roles.messages.builtInLocked');

  const askDuplicate = async () => {
    if (!selected) return;
    const name = await dialogs.prompt({
      title: t('roles.dialogs.duplicateTitle'),
      initialValue: t('roles.dialogs.duplicateName', { name: selectedLabel }),
      confirmLabel: t('roles.actions.duplicate'),
      required: true,
    });
    if (name?.trim()) duplicateRole(name.trim());
  };

  const getRoleBadge = (role: Role) => {
    const key = (role.role_name ?? '').toLowerCase();
    if (role.is_system && (key === 'administrator' || key === 'contact')) {
      return <Typography variant="body2" color="text.secondary">{t('roles.badges.system')}</Typography>;
    }
    if (role.is_built_in) {
      return <Typography variant="body2" color="text.secondary">{t('roles.badges.builtIn')}</Typography>;
    }
    return null;
  };

  const getGroupLabel = (groupName: string) => t(`roles.groups.${groupName}`, { defaultValue: groupName });
  const getResourceLabel = (resource: string) => t(`roles.resources.${resource}`, { defaultValue: RESOURCE_LABELS[resource] || resource });
  const getLevelLabel = (key: ConcretePermissionLevel) => t(`roles.levels.${key}`);
  // A person gives only the rights they hold, as the server checks on save: a level above the
  // role's saved one and above the reader's own cannot be chosen (an Administrator holds every level).
  const levelAboveOwnRights = (resource: string, level: ConcretePermissionLevel) => {
    const saved = perms?.[resource];
    if (saved && LEVEL_RANK[level] <= (LEVEL_RANK[saved] ?? 0)) return false;
    return !hasLevel(resource, level);
  };

  return (
    <>
      <PageHeader
        title={t('roles.title')}
        actions={canEdit ? (
          <Stack direction="row" spacing={1}>
            {selected && !isSystem && selected.grantable !== false && (
              <Button variant="action" onClick={() => { void askDuplicate(); }} disabled={duplicating}>
                {duplicating ? t('roles.actions.duplicating') : t('roles.actions.duplicate')}
              </Button>
            )}
            <Button variant="action-primary" onClick={openCreate}>{t('roles.actions.newRole')}</Button>
          </Stack>
        ) : undefined}
      />
      <Grid container spacing={2}>
        <Grid item xs={12} md={4} lg={3}>
          <Card variant="outlined">
            <CardContent>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('roles.sections.roles')}</Typography>
              <List dense sx={{ maxHeight: 480, overflow: 'auto' }}>
                {orderedRoles.map((r: Role) => (
                  <ListItemButton key={r.id} selected={r.id === selected?.id} onClick={() => setSelectedId(r.id)}>
                    <ListItemText
                      primary={<Stack direction="row" spacing={1} alignItems="center"><span>{roleLabel(r, t)}</span>{getRoleBadge(r)}</Stack>}
                      secondary={roleDescription(r, t)}
                      secondaryTypographyProps={{ sx: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }}
                    />
                  </ListItemButton>
                ))}
              </List>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} md={8} lg={9}>
          {selected ? (
            <Card key={selected.id} variant="outlined">
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{selectedLabel}</Typography>
                    {getRoleBadge(selected)}
                  </Stack>
                  <Stack direction="row" spacing={1} alignItems="center">
                    {typeof selected.user_count === 'number' && <Typography variant="body2" color="text.secondary">{t('roles.userCount', { count: selected.user_count })}</Typography>}
                    {canReadHistory && <RecordHistoryButton table="roles" recordId={selected.id} />}
                    {canEdit && !locked && (
                      <DeleteIconButton onClick={openDelete} />
                    )}
                  </Stack>
                </Stack>
                {writeError && <Alert severity="error" sx={{ mb: 2 }}>{writeError}</Alert>}
                {locked && (
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {lockedMessage}
                  </Typography>
                )}
                {!locked && (
                  <Stack spacing={2} sx={{ maxWidth: 520, mb: 2 }}>
                    <TextField size="small" label={t('roles.fields.roleName')} value={editName} onChange={(e) => setEditName(e.target.value)} disabled={!canEdit} InputLabelProps={{ shrink: true }} />
                    <TextField size="small" label={t('roles.fields.description')} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} disabled={!canEdit} InputLabelProps={{ shrink: true }} />
                    <Box>
                      <Button variant="outlined" onClick={() => saveMeta()} disabled={!canEdit || savingMeta || editName.trim().length === 0}
                        startIcon={savingMeta ? <CircularProgress size={16} color="inherit" /> : undefined}
                      >
                        {savingMeta ? t('common:status.saving') : t('roles.actions.saveDetails')}
                      </Button>
                    </Box>
                  </Stack>
                )}
                <Divider sx={{ mb: 2 }} />

                {/* Grouped permissions */}
                <Stack spacing={3}>
                  {Object.entries(PERMISSION_GROUPS).map(([groupName, resources]) => (
                    <Box key={groupName}>
                      <Typography variant="subtitle2" sx={{ mb: 1.5, color: 'text.secondary' }}>{getGroupLabel(groupName)}</Typography>
                      <Grid container spacing={2}>
                        {resources.map((r) => (
                          <Grid item xs={12} sm={6} md={4} key={r}>
                            <FormControl size="small" fullWidth disabled={!canEdit || locked}>
                              <InputLabel id={`perm-${r}`} shrink>{getResourceLabel(r)}</InputLabel>
                              <Select labelId={`perm-${r}`} value={(draft?.[r] ?? '') as any} displayEmpty label={getResourceLabel(r)}
                                onChange={(e) => setDraft((m) => ({ ...m, [r]: (e.target.value || null) as PermissionLevel }))}
                              >
                                <MenuItem value=""><em>{t('roles.levels.none')}</em></MenuItem>
                                {getLevelOptions(r).map((option) => (
                                  <MenuItem key={option.value} value={option.value} disabled={levelAboveOwnRights(r, option.value)}>
                                    {getLevelLabel(option.value)}
                                  </MenuItem>
                                ))}
                              </Select>
                            </FormControl>
                          </Grid>
                        ))}
                      </Grid>
                    </Box>
                  ))}
                </Stack>

                <Box sx={{ mt: 3 }}>
                  <Button variant="contained" onClick={() => savePerms()} disabled={!canEdit || locked || isPending}
                    startIcon={isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
                  >
                    {isPending ? t('common:status.saving') : t('roles.actions.savePermissions')}
                  </Button>
                </Box>
              </CardContent>
            </Card>
          ) : (
            <Typography variant="body2" color="text.secondary">{t('roles.empty')}</Typography>
          )}
        </Grid>
      </Grid>

      {/* Create Role Dialog */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('roles.dialogs.createTitle')}</DialogTitle>
        <DialogContent
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !creating && newName.trim().length > 0) {
              e.preventDefault();
              createRole();
            }
          }}
        >
          <Stack spacing={2} sx={{ mt: 1 }}>
            {createError && <Alert severity="error">{createError}</Alert>}
            <TextField autoFocus label={t('roles.fields.roleName')} value={newName} onChange={(e) => setNewName(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField label={t('roles.fields.description')} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} InputLabelProps={{ shrink: true }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="action" onClick={() => setCreateOpen(false)}>{t('common:buttons.cancel')}</Button>
          <Button variant="action-primary" onClick={() => createRole()} disabled={creating || newName.trim().length === 0}>{t('common:buttons.create')}</Button>
        </DialogActions>
      </Dialog>

      {/* Confirm Delete */}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)}>
        <DialogTitle>{selectedLabel ? t('common:delete.recordTitle', { name: selectedLabel }) : t('roles.dialogs.deleteTitle')}</DialogTitle>
        <DialogContent>
          {deleteRefusal
            ? <Alert severity="warning">{deleteRefusal}</Alert>
            : <Typography variant="body2">{t('roles.dialogs.deleteMessage')}</Typography>}
        </DialogContent>
        <DialogActions>
          {deleteRefusal ? (
            <Button variant="action" onClick={() => setConfirmDelete(false)}>{t('common:buttons.close')}</Button>
          ) : (
            <>
              <Button variant="action" onClick={() => setConfirmDelete(false)}>{t('common:buttons.cancel')}</Button>
              <Button variant="action-danger" onClick={() => { void confirmRoleDelete(); }} disabled={deleting}>{t('common:buttons.delete')}</Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
}
