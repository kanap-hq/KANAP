import React from 'react';
import { Alert, Box, Button, CircularProgress, Tab, Tabs } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessAdmin } from '../../auth/dataAccess';
import { useRecordTabMemory } from '../../hooks/useRecordTab';
import { KanapDialog } from '../../components/design';
import { useNotify } from '../../components/notify/NotifyProvider';
import RecordHistoryTab from '../../components/history/RecordHistoryTab';
import DataAccessPanel, {
  type DataAccessPanelHandle,
  type DataAccessPanelState,
} from '../../components/dataAccess/DataAccessPanel';
import { textTabSx, textTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import UserForm, {
  type UserFormHandle,
  type UserFormIntent,
  type UserInput,
} from '../forms/UserForm';
import { postInvite, useInviteConfirm, type InviteChoice } from './inviteConfirm';

export type UserDialogTab = 'identity' | 'access' | 'history';

type Props = {
  open: boolean;
  mode: 'create' | 'edit';
  userId?: string | number | null;
  personName?: string;
  /** The tab asked for. Without one, a person opens on the last tab used, a new one on the identity. */
  initialTab?: UserDialogTab;
  onClose: () => void;
  onSaved?: () => void;
};

type IdentityState = { isDirty: boolean; isValid: boolean; isSubmitting: boolean };

/**
 * The user dialog (spec §7.4): the identity on one tab and, for a viewer who administers data
 * access, the person's data access on another. One footer saves what changed, identity first and
 * then access, and opens the tab of the save that failed. A create keeps "Save and invite".
 * The same viewer reads the person's history on a last tab, for every person they open, their own
 * account and a person above their rights included: the history only reads.
 */
export default function UserDialog({
  open,
  mode,
  userId,
  personName,
  initialTab,
  onClose,
  onSaved,
}: Props) {
  const { t } = useTranslation(['admin', 'common']);
  const { profile, tenantAuth } = useAuth();
  const confirmInvite = useInviteConfirm();
  const notify = useNotify();
  const canAdminDataAccess = useDataAccessAdmin();
  const queryClient = useQueryClient();

  // The person this dialog created: once they exist, the dialog shows them as an edit, so a failure
  // of what follows the creation (the invitation) is retried without creating them again.
  const [createdId, setCreatedId] = React.useState<string | null>(null);
  const personId = createdId ?? userId;
  const isNew = mode === 'create' && !createdId;
  const editing = !isNew && personId != null;
  const ownAccount = editing && String(personId) === String(profile?.id);

  const userQuery = useQuery({
    queryKey: ['user-dialog', personId],
    queryFn: async () => {
      const [userRes, rolesRes] = await Promise.allSettled([
        api.get(`/users/${personId}`),
        api.get(`/users/${personId}/roles`),
      ]);
      if (userRes.status === 'rejected') throw userRes.reason;
      // Roles that could not be read are neither shown as "no role" nor saved.
      if (rolesRes.status === 'rejected') return { ...userRes.value.data, roles: undefined, rolesUnread: true };
      return { ...userRes.value.data, roles: rolesRes.value.data?.items ?? [] };
    },
    enabled: open && editing,
    refetchOnWindowFocus: false,
    retry: false,
  });
  // A person with more rights than the reader (the server says so): shown, never changed.
  const readOnly = editing && userQuery.data?.above_own_rights === true;
  const rolesUnread = editing && userQuery.data?.rolesUnread === true;
  const showAccessTab = editing && canAdminDataAccess && !ownAccount && !readOnly;
  // The history needs users at admin level and access to all data, as its route does.
  const showHistoryTab = editing && canAdminDataAccess;
  const showTabs = showAccessTab || showHistoryTab;
  const tabShown = React.useCallback((tab: UserDialogTab) => (
    tab === 'identity' || (tab === 'access' && showAccessTab) || (tab === 'history' && showHistoryTab)
  ), [showAccessTab, showHistoryTab]);

  const { recall: recallTab, remember: rememberTab } = useRecordTabMemory('user');
  // Read once per opening: a click in the tab bar, which changes the memory, moves nothing by itself.
  const openingTab = React.useMemo(
    () => initialTab ?? ((mode === 'edit' && open && (recallTab() as UserDialogTab | null)) || 'identity'),
    [initialTab, mode, open, recallTab],
  );
  const [activeTab, setActiveTab] = React.useState<UserDialogTab>(openingTab);
  const [accessMounted, setAccessMounted] = React.useState(openingTab === 'access');
  // Read on first open of the tab only: a person shown on another tab never has their history read.
  const [historyMounted, setHistoryMounted] = React.useState(false);
  const resolvedTab: UserDialogTab = tabShown(activeTab) ? activeTab : 'identity';

  // A tab the person may not open shows the identity (`resolvedTab`), so the tab asked for applies
  // once the person is read, without moving a viewer who already chose another tab. Closed, the
  // dialog forgets the tab and the history read: kept mounted and opened again, it opens on the tab
  // asked for and reads the history only when that tab is opened.
  React.useEffect(() => {
    setActiveTab(openingTab);
    if (!open) setHistoryMounted(false);
  }, [openingTab, open]);

  React.useEffect(() => {
    if (resolvedTab === 'access') setAccessMounted(true);
    if (open && resolvedTab === 'history') setHistoryMounted(true);
  }, [open, resolvedTab]);

  const [identityState, setIdentityState] = React.useState<IdentityState>({
    isDirty: false,
    isValid: false,
    isSubmitting: false,
  });
  const [accessState, setAccessState] = React.useState<DataAccessPanelState>({ dirty: false, canSave: false });
  const [identityError, setIdentityError] = React.useState<unknown>();
  const [saving, setSaving] = React.useState(false);
  const identityRef = React.useRef<UserFormHandle>(null);
  const accessRef = React.useRef<DataAccessPanelHandle>(null);

  // After a write, the person is read again: the list, and this dialog's own read, which a parent
  // opening the dialog again would otherwise show from the cache as it was before the save.
  const refreshPerson = React.useCallback((id: string | number | null | undefined) => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    if (id != null) void queryClient.invalidateQueries({ queryKey: ['user-dialog', id] });
  }, [queryClient]);

  const saveIdentity = React.useCallback(async (values: UserInput, intent: UserFormIntent): Promise<boolean> => {
    // Asked before the account is created: cancelling leaves the form as it is and sends nothing.
    let invite: InviteChoice = null;
    if (intent === 'save-invite') {
      invite = await confirmInvite([values.email]);
      if (!invite) return false;
    }
    setIdentityError(undefined);
    try {
      if (isNew) {
        // The person and their roles in one request: a refused role creates nothing, so no
        // invitation leaves either.
        const created = await api.post<{ id: string }>('/users', values);
        const newId = created.data?.id;
        refreshPerson(newId);
        if (newId && invite) {
          try {
            await postInvite(newId, invite);
          } catch (e) {
            // The person exists: the dialog stays on them, with the refusal of the invitation.
            setCreatedId(newId);
            onSaved?.();
            setIdentityError(e);
            return false;
          }
          // The dialog closes, and the list shows the enabled people by default: say that it left.
          notify({ message: t('users.messages.inviteSentOne', { email: values.email }) });
        }
        return true;
      }
      if (personId == null) return false;
      // The profile and the roles, when they changed, in one request: a refusal of either writes neither.
      await api.patch(`/users/${personId}`, values);
      refreshPerson(personId);
      return true;
    } catch (e: any) {
      // A taken e-mail on a change answers 409 `duplicate`; the coded refusals (a taken e-mail on a
      // creation, roles, last administrator) are worded by the form's alert.
      const code = e?.response?.data?.code;
      setIdentityError(
        e?.response?.status === 409 && (!code || code === 'duplicate') ? new Error(t('users.messages.emailUnique')) : e,
      );
      return false;
    }
  }, [confirmInvite, isNew, notify, onSaved, personId, refreshPerson, t]);

  const handleSave = React.useCallback(async (intent: UserFormIntent) => {
    if (saving) return;
    setIdentityError(undefined);
    setSaving(true);
    try {
      if (isNew) {
        const ok = (await identityRef.current?.submit(intent)) ?? false;
        if (!ok) {
          setActiveTab('identity');
          return;
        }
        onSaved?.();
        onClose();
        return;
      }
      if (identityState.isDirty) {
        const ok = (await identityRef.current?.submit('save')) ?? false;
        if (!ok) {
          setActiveTab('identity');
          return;
        }
      }
      if (showAccessTab && accessState.dirty) {
        const ok = (await accessRef.current?.save()) ?? false;
        if (!ok) {
          setActiveTab('access');
          return;
        }
      }
      // The person this dialog created, invited again: only the invitation is sent.
      if (intent === 'save-invite' && createdId) {
        const invite = await confirmInvite([userQuery.data?.email ?? '']);
        if (!invite) return;
        try {
          await postInvite(createdId, invite);
        } catch (e) {
          setIdentityError(e);
          setActiveTab('identity');
          return;
        }
        // The invitation changes the person's status.
        refreshPerson(createdId);
        notify({ message: t('users.messages.inviteSentOne', { email: userQuery.data?.email ?? '' }) });
      }
      onSaved?.();
      onClose();
    } finally {
      setSaving(false);
    }
  }, [accessState.dirty, confirmInvite, createdId, identityState.isDirty, isNew, notify, onClose, onSaved, refreshPerson, saving, showAccessTab, t, userQuery.data?.email]);

  const hasChanges = identityState.isDirty || (showAccessTab && accessState.dirty);
  const identityMustBeValid = isNew || identityState.isDirty;
  const invalidChanges = (identityMustBeValid && !identityState.isValid)
    || (showAccessTab && accessState.dirty && !accessState.canSave);
  const saveDisabled = saving || !hasChanges || invalidChanges;

  const managedByEntra = tenantAuth?.sso_provider === 'entra'
    && tenantAuth?.sso_enabled
    && userQuery.data?.external_auth_provider === 'entra';

  const fetchedName = userQuery.data
    ? `${userQuery.data.first_name ?? ''} ${userQuery.data.last_name ?? ''}`.trim()
      || userQuery.data.email
      || ''
    : '';
  const accessName = personName || fetchedName;

  const identityPanel = userQuery.isLoading ? (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
      <CircularProgress size={20} />
    </Box>
  ) : userQuery.isError ? (
    <Alert severity="error">
      {getApiErrorMessage(userQuery.error, t, t('users.messages.loadFailed'))}
    </Alert>
  ) : (
    <UserForm
      ref={identityRef}
      defaultValues={editing ? userQuery.data : undefined}
      onSubmit={saveIdentity}
      serverError={identityError}
      onStateChange={setIdentityState}
      managedByEntra={managedByEntra}
      readOnly={readOnly}
      rolesLocked={rolesUnread}
    />
  );

  const saveAndInvite = mode === 'create' ? (
    <Button
      variant="action"
      onClick={() => { void handleSave('save-invite'); }}
      // Once the person exists, inviting them again needs no change to the form.
      disabled={isNew ? saveDisabled : saving || invalidChanges || readOnly}
    >
      {t('users.dialogs.saveAndInvite')}
    </Button>
  ) : undefined;

  return (
    <KanapDialog
      open={open}
      title={isNew ? t('users.dialogs.newUser') : readOnly ? t('users.dialogs.viewUser') : t('users.dialogs.editUser')}
      onClose={onClose}
      onSave={() => { void handleSave('save'); }}
      showSave={!readOnly}
      cancelLabel={readOnly ? t('common:buttons.close') : undefined}
      saveDisabled={saveDisabled || readOnly}
      saveLoading={saving}
      secondaryActions={saveAndInvite}
      sx={{ maxWidth: 640 }}
    >
      {showTabs && (
        <Tabs
          value={resolvedTab}
          onChange={(_event, value: UserDialogTab) => setActiveTab(tabShown(value) ? value : 'identity')}
          sx={[textTabsSx, { mb: 2 }]}
        >
          <Tab
            id="user-tab-identity"
            aria-controls="user-tabpanel-identity"
            value="identity"
            onClick={() => rememberTab('identity')}
            disableRipple
            label={t('users.dialogs.identity')}
            sx={textTabSx(resolvedTab === 'identity')}
          />
          {showAccessTab && (
            <Tab
              id="user-tab-access"
              aria-controls="user-tabpanel-access"
              value="access"
              onClick={() => rememberTab('access')}
              disableRipple
              label={t('users.actions.dataAccess')}
              sx={textTabSx(resolvedTab === 'access')}
            />
          )}
          {showHistoryTab && (
            <Tab
              id="user-tab-history"
              aria-controls="user-tabpanel-history"
              value="history"
              onClick={() => rememberTab('history')}
              disableRipple
              label={t('auditLogs.history.title')}
              sx={textTabSx(resolvedTab === 'history')}
            />
          )}
        </Tabs>
      )}
      {/* Without tabs the body of the shared dialog is the only scroll area: the panel bounds
          nothing. With tabs it keeps one height for all of them, so the dialog does not change
          size from one tab to another; that height already leaves room for the tab row and for
          the dialog's own title and footer. */}
      <Box sx={showTabs ? { height: 'min(600px, calc(100vh - 260px))', overflowY: 'auto', scrollPaddingBlock: '8px' } : undefined}>
        <Box
          role={showTabs ? 'tabpanel' : undefined}
          id={showTabs ? 'user-tabpanel-identity' : undefined}
          aria-labelledby={showTabs ? 'user-tab-identity' : undefined}
          hidden={showTabs && resolvedTab !== 'identity'}
        >
          {identityPanel}
        </Box>
        {showAccessTab && accessMounted && (
          <Box
            role="tabpanel"
            id="user-tabpanel-access"
            aria-labelledby="user-tab-access"
            hidden={resolvedTab !== 'access'}
          >
            <DataAccessPanel
              ref={accessRef}
              open={open}
              userId={String(personId)}
              personName={accessName}
              onStateChange={setAccessState}
            />
          </Box>
        )}
        {showHistoryTab && historyMounted && (
          <Box
            role="tabpanel"
            id="user-tabpanel-history"
            aria-labelledby="user-tab-history"
            hidden={resolvedTab !== 'history'}
          >
            <RecordHistoryTab table="users" recordId={String(personId)} />
          </Box>
        )}
      </Box>
    </KanapDialog>
  );
}
