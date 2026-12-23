import React from 'react';
import {
  Box,
  Button,
  TextField,
  Stack,
  Typography,
  Stepper,
  Step,
  StepLabel,
  Checkbox,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  CircularProgress,
  Alert,
} from '@mui/material';
import DateEUField from '../../../components/fields/DateEUField';
import api from '../../../api';
import { KanapDialog, PropertyRow } from '../../../components/design';
import InfoHint from '../../../components/workspace/InfoHint';
import { drawerFieldValueSx } from '../../../theme/formSx';

import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
interface InterfaceForMigration {
  fingerprint: string;
  id: string;
  name: string | null;
  interface_reference?: string | null;
  interface_id?: string | null;
  lifecycle: string;
  source_app_name: string | null;
  target_app_name: string | null;
  app_role: 'source' | 'target' | 'both' | 'via_middleware' | 'runner';
}

interface SourceApp {
  id: string;
  name: string;
}

interface CreateVersionDialogProps {
  open: boolean;
  onClose: () => void;
  sourceApp: SourceApp;
  onSuccess: (newApp: any) => void;
}

export default function CreateVersionDialog({ open, onClose, sourceApp, onSuccess }: CreateVersionDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const copyScopeHint = `${t('components.createVersion.alwaysCopied')} ${t('components.createVersion.suitesNotCopied')}`;
  const steps: Array<{ key: string; label: string; hint?: string }> = [
    { key: 'details', label: t('components.createVersion.steps.versionDetails') },
    { key: 'copy', label: t('components.createVersion.steps.copyOptions'), hint: copyScopeHint },
    { key: 'interfaces', label: t('components.createVersion.steps.interfaces') },
  ];
  const [step, setStep] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [interfaces, setInterfaces] = React.useState<InterfaceForMigration[]>([]);
  const [readFailed, setReadFailed] = React.useState(false);
  const [interfacesLoading, setInterfacesLoading] = React.useState(false);

  // Form state - Step 1
  const [name, setName] = React.useState('');
  const [version, setVersion] = React.useState('');
  const [goLiveDate, setGoLiveDate] = React.useState<string>('');
  const [endOfSupportDate, setEndOfSupportDate] = React.useState<string>('');

  // Form state - Step 2
  const [copyOptions, setCopyOptions] = React.useState({
    copyOwners: true,
    copyCompanies: true,
    copyDepartments: true,
    copyDataResidency: true,
    copyLinks: true,
    copySupportContacts: true,
    copySpendItems: true,
    copyCapexItems: true,
    copyContracts: true,
    copyInstances: false,
    copyBindings: false,
  });

  // Form state - Step 3
  const [selectedInterfaceIds, setSelectedInterfaceIds] = React.useState<string[]>([]);

  // Reset form when dialog opens
  React.useEffect(() => {
    if (open) {
      setStep(0);
      setError(null);
      setName(t('components.createVersion.defaultName', { name: sourceApp.name }));
      setVersion('');
      setGoLiveDate('');
      setEndOfSupportDate('');
      setCopyOptions({
        copyOwners: true,
        copyCompanies: true,
        copyDepartments: true,
        copyDataResidency: true,
        copyLinks: true,
        copySupportContacts: true,
        copySpendItems: true,
        copyCapexItems: true,
        copyContracts: true,
        copyInstances: false,
        copyBindings: false,
      });
      setSelectedInterfaceIds([]);
      setInterfaces([]);
    }
  }, [open, sourceApp.name, t]);

  // The binding option and the selection use the same read. Returning to the options
  // refreshes both, including after a refused confirmation.
  const choosing = step > 0;
  const [revision, refresh] = React.useReducer(n => n + 1, 0);
  React.useEffect(() => {
    if (!open || !choosing) return;
    let cancelled = false;
    setInterfacesLoading(true);
    setReadFailed(false);
    api.get<InterfaceForMigration[]>(`/applications/${sourceApp.id}/interfaces-for-migration`)
      .then(({ data }) => {
        if (cancelled) return;
        setInterfaces(data);
        setSelectedInterfaceIds(ids => ids.filter(id => data.some(row => row.id === id)));
      })
      .catch(() => { if (!cancelled) setReadFailed(true); })
      .finally(() => { if (!cancelled) setInterfacesLoading(false); });
    return () => { cancelled = true; };
  }, [open, choosing, revision, sourceApp.id]);

  const handleCreate = async () => {
    if (!name.trim()) {
      setError(t('components.createVersion.nameRequired'));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await api.post(`/applications/${sourceApp.id}/create-version`, {
        name: name.trim(),
        version: version.trim() || undefined,
        go_live_date: goLiveDate || undefined,
        end_of_support_date: endOfSupportDate || undefined,
        ...copyOptions,
        interfaceIds: chosen,
        interfaceVersions: Object.fromEntries(offered.filter(i => chosen.includes(i.id)).map(i => [i.id, i.fingerprint])),
      });
      onSuccess(result.data);
      onClose();
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code;
      if (code === 'edit_conflict' && chosen.length) {
        setStep(1);
        setError(t('pages.interfaces.copyUnavailable'));
      } else if (code === 'INTERFACE_CHANGE_PREVIEW_CHANGED') {
        refresh();
        setStep(1);
        setError(t('components.interfaceChanges.changed'));
      } else setError(getApiErrorMessage(err, t, t('messages.createVersionFailed')));
    } finally {
      setLoading(false);
    }
  };

  // An interface this application only runs follows the bindings that name it: it is offered with them.
  const offered = interfaces.filter(i => i.app_role !== 'runner' || copyOptions.copyBindings);
  const chosen = selectedInterfaceIds.filter(id => offered.some(i => i.id === id));

  const toggleInterface = (id: string) => {
    setSelectedInterfaceIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const selectAllInterfaces = () => {
    setSelectedInterfaceIds(offered.map(i => i.id));
  };

  const deselectAllInterfaces = () => {
    setSelectedInterfaceIds([]);
  };

  const copyOptionRows: Array<{
    key: keyof typeof copyOptions;
    label: string;
    disabled?: boolean;
    indent?: boolean;
    hint?: string;
    onChange?: (checked: boolean) => void;
  }> = [
    { key: 'copyOwners', label: t('components.createVersion.copyOwners') },
    { key: 'copyCompanies', label: t('components.createVersion.copyCompanies') },
    { key: 'copyDepartments', label: t('components.createVersion.copyDepartments') },
    { key: 'copyDataResidency', label: t('components.createVersion.copyDataResidency') },
    { key: 'copyLinks', label: t('components.createVersion.copyLinks') },
    { key: 'copySupportContacts', label: t('components.createVersion.copySupportContacts') },
    {
      key: 'copySpendItems',
      label: t('components.createVersion.copyBudgetItems'),
      onChange: (checked) => setCopyOptions({ ...copyOptions, copySpendItems: checked, copyCapexItems: checked }),
    },
    { key: 'copyContracts', label: t('components.createVersion.copyContracts') },
    {
      key: 'copyInstances',
      label: t('components.createVersion.copyInstances'),
      onChange: (checked) => setCopyOptions({
        ...copyOptions,
        copyInstances: checked,
        copyBindings: checked ? copyOptions.copyBindings : false,
      }),
    },
    {
      key: 'copyBindings',
      label: t('components.createVersion.copyBindings'),
      disabled: !copyOptions.copyInstances,
      indent: true,
      hint: t('components.createVersion.bindingsHint'),
    },
  ];

  return (
    <KanapDialog
      open={open}
      onClose={onClose}
      title={t('components.createVersion.dialogTitle')}
      onSave={() => {
        if (step < 2) {
          setStep(step + 1);
          return;
        }
        void handleCreate();
      }}
      saveLabel={step < 2 ? t('components.createVersion.next') : t('components.createVersion.createVersion')}
      saveDisabled={step === 2 && (!name.trim() || interfacesLoading || readFailed)}
      saveLoading={step === 2 && loading}
      sx={{ maxWidth: 720 }}
      footerLeft={step > 0 ? (
        <Button variant="action" onClick={() => { if (step === 2) refresh(); setStep(step - 1); }} disabled={loading}>
          {t('components.createVersion.back')}
        </Button>
      ) : null}
    >
        <Stepper
          activeStep={step}
          sx={(theme) => ({
            mb: 3,
            '& .MuiStepLabel-label': {
              fontSize: 12,
              fontWeight: 400,
              color: theme.palette.kanap.text.secondary,
            },
            '& .MuiStepLabel-label.Mui-active': {
              fontWeight: 500,
              color: theme.palette.kanap.text.primary,
            },
            '& .MuiStepIcon-root': {
              width: 18,
              height: 18,
            },
          })}
        >
          {steps.map((item) => (
            <Step key={item.key}>
              <StepLabel>
                {item.hint ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    {item.label}
                    <InfoHint text={item.hint} />
                  </Box>
                ) : item.label}
              </StepLabel>
            </Step>
          ))}
        </Stepper>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {step === 0 && (
          <Stack spacing={1.35}>
            <PropertyRow label={t('components.createVersion.applicationName')} required>
              <TextField
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                fullWidth
                variant="standard"
                sx={drawerFieldValueSx}
              />
            </PropertyRow>
            <PropertyRow label={t('components.createVersion.version')}>
              <TextField
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder={t('components.createVersion.versionPlaceholder')}
                fullWidth
                variant="standard"
                sx={drawerFieldValueSx}
              />
            </PropertyRow>
            <PropertyRow label={t('components.createVersion.goLiveDate')}>
              <DateEUField
                label={t('components.createVersion.goLiveDate')}
                valueYmd={goLiveDate}
                onChangeYmd={setGoLiveDate}
                hideLabel
                textFieldSx={drawerFieldValueSx}
              />
            </PropertyRow>
            <PropertyRow label={t('components.createVersion.endOfSupportDate')}>
              <DateEUField
                label={t('components.createVersion.endOfSupportDate')}
                valueYmd={endOfSupportDate}
                onChangeYmd={setEndOfSupportDate}
                hideLabel
                textFieldSx={drawerFieldValueSx}
              />
            </PropertyRow>
          </Stack>
        )}

        {step === 1 && (
          <Stack spacing={1}>
            {copyOptionRows.map((row) => (
              <Box
                key={row.key}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  pl: row.indent ? '24px' : 0,
                }}
              >
                <Box
                  component="label"
                  sx={(theme) => ({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: 13,
                    color: row.disabled ? theme.palette.kanap.text.tertiary : theme.palette.kanap.text.primary,
                  })}
                >
                  <input
                    type="checkbox"
                    checked={!!copyOptions[row.key]}
                    disabled={row.disabled}
                    onChange={(e) => {
                      if (row.onChange) {
                        row.onChange(e.target.checked);
                      } else {
                        setCopyOptions({ ...copyOptions, [row.key]: e.target.checked });
                      }
                    }}
                    style={{ accentColor: 'var(--kanap-teal)' }}
                  />
                  {row.label}
                </Box>
                {row.hint ? <InfoHint text={row.hint} /> : null}
              </Box>
            ))}
          </Stack>
        )}

        {step === 2 && (
          <Stack spacing={2}>
            {interfacesLoading ? (
              <Stack alignItems="center" py={4}>
                <CircularProgress size={24} />
                <Typography sx={(theme) => ({ mt: 1, fontSize: 13, color: theme.palette.kanap.text.secondary })}>
                  {t('components.createVersion.loadingInterfaces')}
                </Typography>
              </Stack>
            ) : readFailed ? (
              <Typography role="alert" color="error">{t('messages.loadInterfaceFailed')}</Typography>
            ) : offered.length === 0 ? (
              <Typography sx={(theme) => ({ py: 2, fontSize: 13, color: theme.palette.kanap.text.secondary })}>
                {t('components.createVersion.noInterfaces')}
              </Typography>
            ) : (
              <>
                <Stack direction="row" spacing={1}>
                  <Button variant="action" size="small" onClick={selectAllInterfaces}>{t('components.createVersion.selectAll')}</Button>
                  <Button variant="action" size="small" onClick={deselectAllInterfaces}>{t('components.createVersion.deselectAll')}</Button>
                  <Typography sx={(theme) => ({ ml: 'auto', alignSelf: 'center', fontSize: 12, color: theme.palette.kanap.text.secondary })}>
                    {t('components.createVersion.selectedOf', { count: chosen.length, total: offered.length })}
                  </Typography>
                </Stack>
                <List dense sx={(theme) => ({ maxHeight: 300, overflow: 'auto', border: `1px solid ${theme.palette.kanap.border.soft}`, borderRadius: '6px' })}>
                  {offered.map(iface => {
                    const isMiddleware = iface.app_role === 'via_middleware';
                    const roleLabel = iface.app_role === 'runner' ? t('components.createVersion.runner') : iface.app_role === 'both'
                      ? t('components.createVersion.sourceTarget')
                      : iface.app_role === 'target'
                        ? t('components.createVersion.roleTarget')
                        : t('components.createVersion.roleSource');
                    const route = { source: iface.source_app_name || '?', target: iface.target_app_name || '?' };
                    const title = [iface.interface_reference, iface.name].filter(Boolean).join(' · ') || iface.interface_id;
                    return (
                      <ListItem key={iface.id} disablePadding>
                        <ListItemButton aria-pressed={selectedInterfaceIds.includes(iface.id)} onClick={() => toggleInterface(iface.id)}>
                          <ListItemIcon>
                            <Checkbox
                              edge="start"
                              checked={selectedInterfaceIds.includes(iface.id)}
                              inputProps={{ 'aria-label': title ?? undefined }}
                              tabIndex={-1}
                              disableRipple
                            />
                          </ListItemIcon>
                          <ListItemText
                            primary={isMiddleware ? (
                              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                {title}
                                <Box
                                  component="span"
                                  onClick={(event) => event.stopPropagation()}
                                  onMouseDown={(event) => event.stopPropagation()}
                                  sx={{ display: 'inline-flex' }}
                                >
                                  <InfoHint text={t('components.createVersion.middlewareHint')} />
                                </Box>
                              </Box>
                            ) : title}
                            secondary={
                              isMiddleware
                                ? t('components.createVersion.flowsThroughAs', route)
                                : t('components.createVersion.asRole', { ...route, role: roleLabel })
                            }
                          />
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              </>
            )}
          </Stack>
        )}
    </KanapDialog>
  );
}
