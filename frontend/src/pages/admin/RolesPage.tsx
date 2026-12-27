import React from 'react';
import PageHeader from '../../components/PageHeader';
import { Box, Button, Card, CardContent, Divider, Grid, List, ListItemButton, ListItemText, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { refusalCounts } from '../../utils/deleteRefusal';
import { RESOURCE_LABELS, rightLevelKey } from '../../utils/permissionLabels';
import { PERMISSION_GROUPS } from './rolePermissionGroups';
import { roleDescription, roleLabel } from '../../utils/roleLabel';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RecordHistoryButton from '../../components/history/RecordHistoryButton';
import { useDataAccessAdmin } from '../../auth/dataAccess';
import { KanapDialog, useKanapDialogs, WorkingLabel } from '../../components/design';
import { SettingField, useSettingsAutosave } from '../../components/settings';
import { SaveStatus } from '../../components/design/SaveStatus';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';

type Role = {
  id: string;
  role_name: string;
  role_description: string | null;
  is_system?: boolean;
  is_built_in?: boolean;
  user_count?: number;
  /** Whether the reader may give the role, as the server reads it: a copy gives its rights too. */
  grantable?: boolean;
};
type PermissionLevel = 'reader'|'contributor'|'member'|'admin'|null;
type ConcretePermissionLevel = Exclude<PermissionLevel, null>;
/** A role's rights as `GET /roles/:id/permissions` answers them: every right, `null` where none. */
type Matrix = Record<string, PermissionLevel>;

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

/**
 * The matrix after a save: `PUT /roles/:id/permissions` answers the stored rights only (no `null`),
 * so a right it leaves out is none.
 */
function matrixAfterSave(current: Matrix | undefined, saved: Record<string, PermissionLevel>): Matrix {
  const out: Matrix = {};
  for (const resource of new Set([...Object.keys(current ?? {}), ...Object.keys(saved ?? {})])) out[resource] = saved?.[resource] ?? null;
  return out;
}

const refusalSx = { fontSize: 12, color: 'kanap.danger' } as const;

// A read-only field shows its value on the greyed background the theme gives `readOnly`, with the
// plain pointer: nothing to open or type there. The settings base has no read-only `Select` (it
// keeps the frame and the arrow), so a right read-only is a read-only field showing its level.
const readOnlyFieldSx = { '& .MuiInputBase-input': { cursor: 'default' } } as const;

export default function RolesPage() {
  const { hasLevel } = useAuth();
  const { t, i18n } = useTranslation(['admin', 'common']);
  // A reader of the organization opens the page read-only: same fields, no action.
  const canEdit = hasLevel('users', 'admin');
  // A role's history: users at admin level with access to all data, shipped roles included.
  const canReadHistory = useDataAccessAdmin();
  const qc = useQueryClient();
  const dialogs = useKanapDialogs();
  const rolesQuery = useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<{ items: Role[] }>('/roles')).data.items });
  const roles = rolesQuery.data;
  const language = i18n.resolvedLanguage || i18n.language;
  // Alphabetical in the language on screen. The stored English name stays the sort key on the server.
  const orderedRoles = React.useMemo(() => {
    const list = [...(roles ?? [])];
    list.sort((a, b) => roleLabel(a, t).localeCompare(roleLabel(b, t), language, { sensitivity: 'base' }));
    return list;
  }, [roles, t, language]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = orderedRoles.find((r: Role) => r.id === selectedId) ?? orderedRoles[0] ?? null;
  // One autosave for the page: a right goes when chosen, the name and description when their field
  // is left. Only the refusals of the role shown are on screen.
  const autosave = useSettingsAutosave({ refusalShown: (field) => !!selected && field.startsWith(`${selected.id}:`) });

  React.useEffect(() => {
    if (!selectedId && orderedRoles.length > 0) setSelectedId(orderedRoles[0].id);
  }, [orderedRoles, selectedId]);

  // The role shown stays in sight in the list: a role just created or copied may sort below the
  // fold. Only the list scrolls (`scrollIntoView` would also move the page under the top bar).
  const listRef = React.useRef<HTMLUListElement | null>(null);
  const selectedRowRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const list = listRef.current;
    const row = selectedRowRef.current;
    if (!list || !row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selected?.id]);

  const permsQuery = useQuery({
    queryKey: ['role-perms', selected?.id],
    queryFn: async ({ queryKey }: { queryKey: any[] }) => {
      const id = queryKey[1] as string;
      const res = await api.get(`/roles/${id}/permissions`);
      return res.data as Matrix;
    },
    enabled: !!selected?.id,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
  const perms = permsQuery.data;

  // The levels chosen whose save has not answered yet, by role then right: shown in place of the stored one.
  const [chosen, setChosen] = React.useState<Record<string, Record<string, PermissionLevel>>>({});
  const shownLevel = (resource: string): PermissionLevel => {
    const mine = selected ? chosen[selected.id] : undefined;
    return mine && resource in mine ? mine[resource] : perms?.[resource] ?? null;
  };

  const errorOf = (field: string) => {
    const failure = autosave.errorOf(field);
    return failure ? getApiErrorMessage(failure, t, t('roles.messages.saveFailed')) : null;
  };

  /**
   * One right chosen: sent at once, alone, with the tasks right as stored (so the server adds no
   * tasks right on its own, and the rights another administrator changed meanwhile stay theirs).
   * Nothing is chosen before the role's rights are read: the stored tasks right is not known yet.
   * Refused: the stored level shows again, the refusal under the selector. A busy server keeps the choice.
   */
  const chooseLevel = (role: Role, resource: string, level: PermissionLevel) => {
    if (!qc.getQueryData<Matrix>(['role-perms', role.id])) return;
    const settle = () => setChosen((current) => {
      const mine = { ...(current[role.id] ?? {}) };
      if (!(resource in mine) || mine[resource] !== level) return current;
      delete mine[resource];
      return { ...current, [role.id]: mine };
    });
    setChosen((current) => ({ ...current, [role.id]: { ...(current[role.id] ?? {}), [resource]: level } }));
    autosave.choose(`${role.id}:perm:${resource}`, async () => {
      const stored = qc.getQueryData<Matrix>(['role-perms', role.id]);
      // The tasks right goes only as read from the server, never as a guess.
      const permissions = resource === 'tasks' || !stored || !('tasks' in stored)
        ? { [resource]: level }
        : { [resource]: level, tasks: stored.tasks ?? null };
      try {
        const res = await api.put(`/roles/${role.id}/permissions`, { permissions });
        qc.setQueryData<Matrix>(['role-perms', role.id], (current) => matrixAfterSave(current, res.data as Record<string, PermissionLevel>));
        settle();
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) settle();
        throw failure;
      }
    });
  };

  // Name and description of the role shown, as typed.
  const [editName, setEditName] = React.useState('');
  const [editDesc, setEditDesc] = React.useState('');
  const draftRef = React.useRef({ name: '', description: '' });
  draftRef.current = { name: editName, description: editDesc };
  React.useEffect(() => {
    // A role without a description shows an empty field, not the description of the role shown before.
    if (selected) { setEditName(selected.role_name ?? ''); setEditDesc(selected.role_description ?? ''); }
  }, [selected?.id]);

  const storedRole = (id: string) => qc.getQueryData<Role[]>(['roles'])?.find((role) => role.id === id);
  const patchRole = (id: string, change: Partial<Role>) => {
    qc.setQueryData<Role[]>(['roles'], (current) => current?.map((role) => (role.id === id ? { ...role, ...change } : role)));
  };

  /**
   * A text saved when its field is left (never after a pause: each save is an audit entry). Refused:
   * the stored text shows again, unless typed since, and the refusal stays under the field.
   */
  const textSave = (id: string, part: 'name' | 'description', value: string, body: Partial<Role>) => async () => {
    try {
      await api.put(`/roles/${id}`, body);
      // The field sent is now the stored one (the list, the comparison of the next change).
      patchRole(id, body);
    } catch (failure) {
      if (!isTransientSaveFailure(failure) && draftRef.current[part] === value) {
        const stored = storedRole(id);
        if (part === 'name') setEditName(stored?.role_name ?? '');
        else setEditDesc(stored?.role_description ?? '');
      }
      throw failure;
    }
  };

  const onName = (value: string) => {
    if (!selected) return;
    setEditName(value);
    const next = value.trim();
    autosave.hold(`${selected.id}:name`, !next || next === selected.role_name
      ? null
      : textSave(selected.id, 'name', value, { role_name: next }));
  };

  const onDescription = (value: string) => {
    if (!selected) return;
    setEditDesc(value);
    const next = value.trim();
    autosave.hold(`${selected.id}:description`, next === (selected.role_description ?? '')
      ? null
      : textSave(selected.id, 'description', value, { role_description: next || null }));
  };

  // Another role: what waits is sent first; a refusal keeps the page on this role, under its field.
  const selectRole = async (id: string) => {
    if (id === selected?.id) return;
    if (!(await autosave.flush())) return;
    setSelectedId(id);
  };

  // Create role dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');
  const [createError, setCreateError] = React.useState<string | null>(null);
  const newNameRef = React.useRef<HTMLInputElement | null>(null);
  const openCreate = () => { setCreateError(null); setNewName(''); setNewDesc(''); setCreateOpen(true); };
  const { mutate: createRole, isPending: creating } = useMutation({
    mutationFn: async () => {
      const res = await api.post('/roles', { role_name: newName.trim(), role_description: newDesc.trim() });
      return res.data as Role;
    },
    onSuccess: async (created: Role) => {
      await autosave.flush();
      await qc.invalidateQueries({ queryKey: ['roles'] });
      setSelectedId(created?.id || null);
      setCreateOpen(false);
    },
    onMutate: () => setCreateError(null),
    onError: (error: unknown) => setCreateError(getApiErrorMessage(error, t, t('roles.messages.saveFailed'))),
  });
  const submitCreate = () => {
    if (creating) return;
    if (!newName.trim()) {
      setCreateError(t('common:enumEditor.nameRequired'));
      newNameRef.current?.focus();
      return;
    }
    createRole();
  };

  // Duplicate role: the name of the copy is asked first, proposed in the language on screen.
  const { mutate: duplicateRole, isPending: duplicating } = useMutation({
    mutationFn: async ({ id, roleName }: { id: string; roleName: string }) => {
      const res = await api.post(`/roles/${id}/duplicate`, { role_name: roleName });
      return res.data as Role;
    },
    onSuccess: async (created: Role | null) => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      // The copy is selected, so its name and permissions are what the page shows.
      if (created?.id) setSelectedId(created.id);
    },
    onError: (error: unknown) => {
      void dialogs.alert({ title: t('roles.dialogs.duplicateTitle'), message: getApiErrorMessage(error, t, t('roles.messages.saveFailed')) });
    },
  });

  const roleKey = (selected?.role_name ?? '').toLowerCase();
  const isSystem = !!selected?.is_system && (roleKey === 'administrator' || roleKey === 'contact');
  const isBuiltIn = !!selected?.is_built_in;
  const locked = isSystem || isBuiltIn;
  const readOnly = !canEdit || locked;
  const selectedLabel = selected ? roleLabel(selected, t) : '';
  const lockedMessage = isSystem
    ? (roleKey === 'contact'
      ? t('roles.messages.contactLocked')
      : t('roles.messages.administratorLocked'))
    : t('roles.messages.builtInLocked');

  const askDuplicate = async () => {
    if (!selected) return;
    const role = selected;
    const name = await dialogs.prompt({
      title: t('roles.dialogs.duplicateTitle'),
      initialValue: t('roles.dialogs.duplicateName', { name: selectedLabel }),
      confirmLabel: t('roles.actions.duplicate'),
      required: true,
    });
    if (!name?.trim()) return;
    if (!(await autosave.flush())) return;
    duplicateRole({ id: role.id, roleName: name.trim() });
  };

  // Delete: a free role after a confirmation; a role given to people gets the refusal and Close only, without a call.
  const askDelete = async () => {
    if (!selected) return;
    const role = selected;
    const title = t('common:delete.recordTitle', { name: selectedLabel });
    const users = role.user_count ?? 0;
    if (users > 0) {
      await dialogs.alert({
        title,
        message: t('errors:ROLE_IN_USE', {
          count: users,
          usages: refusalCounts({ usages: [{ type: 'users', total: users }] }, t, language || 'en'),
        }),
      });
      return;
    }
    const confirmed = await dialogs.confirm({
      title,
      message: t('roles.dialogs.deleteMessage'),
      confirmLabel: t('common:buttons.delete'),
      intent: 'danger',
    });
    if (!confirmed) return;
    await autosave.flush();
    try {
      await api.delete(`/roles/${role.id}`);
      qc.setQueryData<Role[]>(['roles'], (current) => current?.filter((item) => item.id !== role.id));
      setSelectedId(null);
      void qc.invalidateQueries({ queryKey: ['roles'] });
    } catch (error) {
      // A refusal in the interface language (ROLE_IN_USE, ROLE_BUILT_IN), with what to do instead.
      await dialogs.alert({ title, message: getApiErrorMessage(error, t, t('roles.messages.deleteFailed')) });
    }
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
  // A right may carry a tooltip beside its name: present when its key exists in the locale file.
  const getResourceHint = (resource: string) => {
    const key = `roles.resourceHints.${resource}`;
    return i18n.exists(key, { ns: 'admin' }) ? t(key) : undefined;
  };
  // A level in the words of its right ("Detailed reader" for the contributor level of the costs).
  const getLevelLabel = (key: ConcretePermissionLevel, resource: string) => t(rightLevelKey(key, resource));
  const levelText = (resource: string) => {
    const level = shownLevel(resource);
    return level ? getLevelLabel(level, resource) : t('roles.levels.none');
  };
  // A person gives only the rights they hold, as the server checks on save: a level above the
  // role's saved one and above the reader's own cannot be chosen (an Administrator holds every level).
  const levelAboveOwnRights = (resource: string, level: ConcretePermissionLevel) => {
    const saved = perms?.[resource];
    if (saved && LEVEL_RANK[level] <= (LEVEL_RANK[saved] ?? 0)) return false;
    return !hasLevel(resource, level);
  };
  // Contacts stays readable while Suppliers gives Contributor or more (the server derives it):
  // "None" would change nothing, so it is not offered then.
  const noneOffered = (resource: string) => {
    if (resource !== 'contacts' || shownLevel('contacts') == null) return true;
    const suppliers = shownLevel('suppliers');
    return !suppliers || LEVEL_RANK[suppliers] < LEVEL_RANK.contributor;
  };

  const loadError = rolesQuery.isError ? getApiErrorMessage(rolesQuery.error, t, t('roles.messages.loadFailed')) : null;
  const permsError = permsQuery.isError ? getApiErrorMessage(permsQuery.error, t, t('roles.messages.loadFailed')) : null;
  const kept = autosave.error ? autosaveErrorMessage(autosave.error, t, t('roles.messages.saveFailed')) : null;
  const nameError = editName.trim() ? errorOf(`${selected?.id}:name`) : t('common:enumEditor.nameRequired');
  const descriptionError = errorOf(`${selected?.id}:description`);

  return (
    <>
      <PageHeader
        title={t('roles.title')}
        actions={canEdit && !loadError ? (
          <Stack direction="row" spacing={1} alignItems="center">
            <SaveStatus status={autosave.status} />
            {selected && !isSystem && selected.grantable !== false && (
              <Button variant="action" onClick={() => { void askDuplicate(); }} disabled={duplicating} aria-busy={duplicating || undefined}>
                <WorkingLabel working={duplicating}>{t('roles.actions.duplicate')}</WorkingLabel>
              </Button>
            )}
            <Button variant="action-primary" onClick={openCreate}>{t('roles.actions.newRole')}</Button>
          </Stack>
        ) : undefined}
      />
      {loadError ? (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{loadError}</Typography>
      ) : (
        <Grid container spacing={2}>
          <Grid item xs={12} md={4} lg={3}>
            <Card variant="outlined">
              <CardContent>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('roles.sections.roles')}</Typography>
                <List ref={listRef} dense sx={{ maxHeight: 480, overflow: 'auto' }}>
                  {orderedRoles.map((r: Role) => (
                    <ListItemButton
                      key={r.id}
                      ref={r.id === selected?.id ? selectedRowRef : undefined}
                      selected={r.id === selected?.id}
                      onClick={() => { void selectRole(r.id); }}
                    >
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
                      <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>{selectedLabel}</Typography>
                      {getRoleBadge(selected)}
                    </Stack>
                    <Stack direction="row" spacing={1} alignItems="center">
                      {typeof selected.user_count === 'number' && <Typography variant="body2" color="text.secondary">{t('roles.userCount', { count: selected.user_count })}</Typography>}
                      {canReadHistory && !permsError && <RecordHistoryButton table="roles" recordId={selected.id} />}
                      {canEdit && !locked && !permsError && (
                        <DeleteIconButton onClick={() => { void askDelete(); }} />
                      )}
                    </Stack>
                  </Stack>
                  {permsError ? (
                    <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{permsError}</Typography>
                  ) : !perms ? (
                    // The rights are not read yet: no selector, so no level is shown or chosen before them.
                    <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('common:status.loading')}</Typography>
                  ) : (
                    <>
                      {kept && <Typography role="alert" sx={{ ...refusalSx, mb: 2 }}>{kept}</Typography>}
                      {locked && canEdit && (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                          {lockedMessage}
                        </Typography>
                      )}
                      {!locked && (
                        <Box sx={{ mb: 2 }}>
                          <SettingField label={t('roles.fields.roleName')} error={readOnly ? null : nameError}>
                            {({ aria }) => (
                              <TextField
                                variant="standard"
                                fullWidth
                                value={editName}
                                onChange={(e) => onName(e.target.value)}
                                onBlur={() => autosave.commit()}
                                InputProps={{ readOnly }}
                                sx={readOnly ? readOnlyFieldSx : undefined}
                                inputProps={{ 'aria-label': t('roles.fields.roleName'), ...aria }}
                              />
                            )}
                          </SettingField>
                          <SettingField label={t('roles.fields.description')} error={readOnly ? null : descriptionError}>
                            {({ aria }) => (
                              <TextField
                                variant="standard"
                                fullWidth
                                value={editDesc}
                                onChange={(e) => onDescription(e.target.value)}
                                onBlur={() => autosave.commit()}
                                InputProps={{ readOnly }}
                                sx={readOnly ? readOnlyFieldSx : undefined}
                                inputProps={{ 'aria-label': t('roles.fields.description'), ...aria }}
                              />
                            )}
                          </SettingField>
                        </Box>
                      )}
                      <Divider sx={{ mb: 2 }} />

                      {/* Grouped permissions */}
                      <Stack spacing={3}>
                        {Object.entries(PERMISSION_GROUPS).map(([groupName, resources]) => (
                          <Box key={groupName}>
                            <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>{getGroupLabel(groupName)}</Typography>
                            <Grid container columnSpacing={2}>
                              {resources.map((r) => {
                                const label = getResourceLabel(r);
                                const error = readOnly ? null : errorOf(`${selected.id}:perm:${r}`);
                                return (
                                  <Grid item xs={12} sm={6} md={4} key={r}>
                                    <SettingField label={label} hint={getResourceHint(r)} error={error}>
                                      {({ aria }) => (readOnly ? (
                                        <TextField
                                          variant="standard"
                                          fullWidth
                                          value={levelText(r)}
                                          InputProps={{ readOnly: true }}
                                          sx={readOnlyFieldSx}
                                          inputProps={{ 'aria-label': label }}
                                        />
                                      ) : (
                                        <Select
                                          variant="standard"
                                          fullWidth
                                          value={(shownLevel(r) ?? '') as string}
                                          displayEmpty
                                          SelectDisplayProps={{ 'aria-label': label, ...aria } as React.HTMLAttributes<HTMLDivElement>}
                                          onChange={(e) => chooseLevel(selected, r, (e.target.value || null) as PermissionLevel)}
                                        >
                                          {noneOffered(r) && <MenuItem value="">{t('roles.levels.none')}</MenuItem>}
                                          {getLevelOptions(r).map((option) => (
                                            <MenuItem key={option.value} value={option.value} disabled={levelAboveOwnRights(r, option.value)}>
                                              {getLevelLabel(option.value, r)}
                                            </MenuItem>
                                          ))}
                                        </Select>
                                      ))}
                                    </SettingField>
                                  </Grid>
                                );
                              })}
                            </Grid>
                          </Box>
                        ))}
                      </Stack>
                    </>
                  )}
                </CardContent>
              </Card>
            ) : rolesQuery.isSuccess ? (
              <Typography variant="body2" color="text.secondary">{t('roles.empty')}</Typography>
            ) : null}
          </Grid>
        </Grid>
      )}

      <KanapDialog
        open={createOpen}
        title={t('roles.dialogs.createTitle')}
        onClose={() => setCreateOpen(false)}
        onSave={submitCreate}
        saveLabel={t('common:buttons.create')}
        saveLoading={creating}
        initialFocusRef={newNameRef}
      >
        <SettingField label={t('roles.fields.roleName')} required error={createError}>
          {({ aria }) => (
            <TextField
              variant="standard"
              fullWidth
              value={newName}
              inputRef={newNameRef}
              onChange={(e) => { setNewName(e.target.value); setCreateError(null); }}
              inputProps={{ 'aria-label': t('roles.fields.roleName'), ...aria }}
            />
          )}
        </SettingField>
        <SettingField label={t('roles.fields.description')}>
          {({ aria }) => (
            <TextField
              variant="standard"
              fullWidth
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              inputProps={{ 'aria-label': t('roles.fields.description'), ...aria }}
            />
          )}
        </SettingField>
      </KanapDialog>
    </>
  );
}
