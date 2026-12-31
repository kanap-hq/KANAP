import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Collapse,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useFeatures } from '../../config/FeaturesContext';
import InfoHint from '../../components/workspace/InfoHint';
import { useSettingsAutosave } from '../../components/settings';
import { autosaveErrorMessage, isTransientSaveFailure, type AutosaveStatus } from '../../hooks/useAutosave';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

interface WorkspaceSettings {
  portfolio: {
    enabled: boolean;
    status_changes: boolean;
    team_additions: boolean;
    team_changes_as_lead: boolean;
    comments: boolean;
  };
  tasks: {
    enabled: boolean;
    as_assignee: boolean;
    as_requestor: boolean;
    as_viewer: boolean;
    status_changes: boolean;
    comments: boolean;
  };
  budget: {
    enabled: boolean;
    expiration_warnings: boolean;
    status_changes: boolean;
    comments: boolean;
  };
  technologies?: {
    enabled: boolean;
    vulnerabilities: boolean;
  };
}

interface NotificationPreferencesData {
  emails_enabled: boolean;
  workspace_settings: WorkspaceSettings;
  weekly_review_enabled: boolean;
  weekly_review_day: number;
  weekly_review_hour: number;
  timezone: string;
}

const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => ({
  value: i,
  label: `${String(i).padStart(2, '0')}:00`,
}));

const COMMON_TIMEZONES = [
  'Europe/Paris',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Brussels',
  'Europe/Zurich',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Dubai',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
];

type TopLevelField = 'emails_enabled' | 'weekly_review_enabled' | 'weekly_review_day' | 'weekly_review_hour' | 'timezone';
const QUERY_KEY = ['notification-preferences'];

/** The stored preferences with the values chosen and not answered yet (`workspace_settings.<area>.<switch>` for an area's switch). */
function withChosen(stored: NotificationPreferencesData, chosen: Record<string, unknown>): NotificationPreferencesData {
  const prefs = { ...stored, workspace_settings: { ...stored.workspace_settings } } as any;
  for (const [field, value] of Object.entries(chosen)) {
    const [head, area, name] = field.split('.');
    if (head !== 'workspace_settings') prefs[head] = value;
    else prefs.workspace_settings[area] = { ...prefs.workspace_settings[area], [name]: value };
  }
  return prefs;
}

/**
 * The person's email notifications, on the page's one autosave (`useSettingsAutosave`): a switch or a
 * list goes at once. Refused, the stored value shows again with the refusal; `onStatus` gives the save
 * state to the page, which shows it in its header.
 */
export default function NotificationsTab({ onStatus }: { onStatus?: (status: AutosaveStatus) => void }) {
  const queryClient = useQueryClient();
  const { t } = useTranslation(['settings', 'common', 'errors']);
  const { config } = useFeatures();
  const autosave = useSettingsAutosave();
  // What the person chose and the server has not answered yet, by field: shown in place of the stored value.
  const [chosen, setChosen] = useState<Record<string, unknown>>({});
  // The fields changed on this visit: the refusals shown are theirs.
  const changedRef = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    onStatus?.(autosave.status);
  }, [autosave.status, onStatus]);

  const dayOptions = useMemo(
    () => DAY_KEYS.map((key, i) => ({ value: i, label: t(`settings:notifications.days.${key}`) })),
    [t],
  );

  const sendTestEmail = useCallback(async () => {
    setSendingTest(true);
    setError(null);
    try {
      const res = await api.post('/users/me/notification-preferences/test-weekly-review');
      if (res.data?.success) {
        setSuccessMessage(res.data.message || t('common:messages.testEmailSent'));
        setTimeout(() => setSuccessMessage(''), 5000);
      } else {
        const code = res.data?.code;
        setError(code ? t(`errors:${code}`, { defaultValue: res.data?.message }) : (res.data?.message || t('common:messages.testEmailFailed')));
      }
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('common:messages.testEmailFailed')));
    } finally {
      setSendingTest(false);
    }
  }, [t]);

  // Fetch current preferences
  const { data, isLoading, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await api.get('/users/me/notification-preferences');
      return res.data as NotificationPreferencesData;
    },
  });

  // The values chosen as they stand, read when a save is sent (`chosen` renders them).
  const chosenRef = useRef<Record<string, unknown>>({});
  const keepChosen = useCallback((next: Record<string, unknown>) => {
    chosenRef.current = next;
    setChosen(next);
  }, []);

  /** Removes the value kept for `field` once the server answered it, unless another one replaced it since. */
  const settle = useCallback((field: string, value: unknown) => {
    const current = chosenRef.current;
    if (!(field in current) || current[field] !== value) return;
    const { [field]: _answered, ...rest } = current;
    keepChosen(rest);
  }, [keepChosen]);

  /** One preference changed: shown at once and sent alone (an area's switch sends the areas as shown). */
  const change = (field: string, value: unknown) => {
    if (!data) return;
    changedRef.current.add(field);
    keepChosen({ ...chosenRef.current, [field]: value });
    autosave.choose(field, async () => {
      // Built when it is sent, sent again included: the areas as stored now, with the choices still kept.
      const stored = queryClient.getQueryData<NotificationPreferencesData>(QUERY_KEY) ?? data;
      const body = field.startsWith('workspace_settings.')
        ? { workspace_settings: withChosen(stored, chosenRef.current).workspace_settings }
        : { [field]: value };
      try {
        const res = await api.patch('/users/me/notification-preferences', body);
        queryClient.setQueryData(QUERY_KEY, res.data);
        settle(field, value);
      } catch (failure) {
        // Refused: the stored value shows again. A busy server keeps the choice, sent again.
        if (!isTransientSaveFailure(failure)) settle(field, value);
        throw failure;
      }
    });
  };
  const updatePrefs = (updates: Partial<Pick<NotificationPreferencesData, TopLevelField>>) => {
    for (const [field, value] of Object.entries(updates)) change(field, value);
  };
  const updateWorkspaceSettings = (workspace: keyof WorkspaceSettings, field: string, value: boolean) => {
    change(`workspace_settings.${workspace}.${field}`, value);
  };

  if (isLoading) {
    return <Typography>{t('common:status.loading')}</Typography>;
  }

  if (isError || !data) {
    return (
      <Alert severity="error">
        {t('common:messages.loadFailedRefresh')}
      </Alert>
    );
  }

  const prefs = withChosen(data, chosen);
  const emailsEnabled = prefs.emails_enabled;
  // On by default (the server's defaults): an owner hears of a critical flaw unless he turns it off.
  const technologies = prefs.workspace_settings.technologies ?? { enabled: true, vulnerabilities: true };
  const refusals = [...changedRef.current]
    .map((field) => ({ field, failure: autosave.errorOf(field) }))
    .filter((entry) => !!entry.failure);

  return (
    <Stack spacing={3}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {refusals.map(({ field, failure }) => (
        <Alert key={field} severity="error">{getApiErrorMessage(failure, t, t('common:messages.saveFailed'))}</Alert>
      ))}
      {!!autosave.error && (
        <Alert severity="error">{autosaveErrorMessage(autosave.error, t, t('common:messages.saveFailed'))}</Alert>
      )}
      {successMessage && (
        <Alert severity="success" sx={{ opacity: 0.9 }}>
          {successMessage}
        </Alert>
      )}

      {/* Master Toggle */}
      <Card>
        <CardContent>
          <FormControlLabel
            control={
              <Switch
                checked={prefs.emails_enabled}
                onChange={(e) => updatePrefs({ emails_enabled: e.target.checked })}
              />
            }
            label={
              <Typography variant="subtitle1">{t('settings:notifications.emailNotifications')}</Typography>
            }
          />
        </CardContent>
      </Card>

      {/* Workspace Notifications */}
      <Collapse in={emailsEnabled}>
        <Stack spacing={2}>
          {/* Portfolio Section */}
          <Card>
            <CardContent>
              <FormControlLabel
                control={
                  <Switch
                    checked={prefs.workspace_settings.portfolio.enabled}
                    onChange={(e) =>
                      updateWorkspaceSettings('portfolio', 'enabled', e.target.checked)
                    }
                  />
                }
                label={
                  <Typography variant="subtitle1">{t('settings:notifications.portfolio.title')}</Typography>
                }
              />
              <Collapse in={prefs.workspace_settings.portfolio.enabled}>
                <Stack spacing={1} sx={{ ml: 4.5, mt: 1 }}>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.portfolio.status_changes}
                        onChange={(e) =>
                          updateWorkspaceSettings('portfolio', 'status_changes', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.portfolio.statusChanges')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.portfolio.team_additions}
                        onChange={(e) =>
                          updateWorkspaceSettings('portfolio', 'team_additions', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.portfolio.teamAdditions')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.portfolio.team_changes_as_lead ?? true}
                        onChange={(e) =>
                          updateWorkspaceSettings('portfolio', 'team_changes_as_lead', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.portfolio.teamChangesAsLead')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.portfolio.comments}
                        onChange={(e) =>
                          updateWorkspaceSettings('portfolio', 'comments', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.portfolio.comments')}</Typography>
                    }
                  />
                </Stack>
              </Collapse>
            </CardContent>
          </Card>

          {/* Tasks Section */}
          <Card>
            <CardContent>
              <FormControlLabel
                control={
                  <Switch
                    checked={prefs.workspace_settings.tasks.enabled}
                    onChange={(e) =>
                      updateWorkspaceSettings('tasks', 'enabled', e.target.checked)
                    }
                  />
                }
                label={
                  <Typography variant="subtitle1">{t('settings:notifications.tasks.title')}</Typography>
                }
              />
              <Collapse in={prefs.workspace_settings.tasks.enabled}>
                <Stack spacing={1} sx={{ ml: 4.5, mt: 1 }}>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {t('settings:notifications.tasks.notifyWhen')}
                  </Typography>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.tasks.as_assignee}
                        onChange={(e) =>
                          updateWorkspaceSettings('tasks', 'as_assignee', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.tasks.asAssignee')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.tasks.as_requestor}
                        onChange={(e) =>
                          updateWorkspaceSettings('tasks', 'as_requestor', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.tasks.asRequestor')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.tasks.as_viewer}
                        onChange={(e) =>
                          updateWorkspaceSettings('tasks', 'as_viewer', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.tasks.asViewer')}</Typography>
                    }
                  />
                  <Divider sx={{ my: 1 }} />
                  <Typography variant="body2" color="text.secondary">
                    {t('settings:notifications.tasks.eventTypes')}
                  </Typography>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.tasks.status_changes}
                        onChange={(e) =>
                          updateWorkspaceSettings('tasks', 'status_changes', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.tasks.statusChanges')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.tasks.comments}
                        onChange={(e) =>
                          updateWorkspaceSettings('tasks', 'comments', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.tasks.comments')}</Typography>
                    }
                  />
                </Stack>
              </Collapse>
            </CardContent>
          </Card>

          {/* Budget Section */}
          <Card>
            <CardContent>
              <FormControlLabel
                control={
                  <Switch
                    checked={prefs.workspace_settings.budget.enabled}
                    onChange={(e) =>
                      updateWorkspaceSettings('budget', 'enabled', e.target.checked)
                    }
                  />
                }
                label={
                  <Typography variant="subtitle1">{t('settings:notifications.budget.title')}</Typography>
                }
              />
              <Collapse in={prefs.workspace_settings.budget.enabled}>
                <Stack spacing={1} sx={{ ml: 4.5, mt: 1 }}>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.budget.expiration_warnings}
                        onChange={(e) =>
                          updateWorkspaceSettings('budget', 'expiration_warnings', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.budget.expirationWarnings')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.budget.status_changes}
                        onChange={(e) =>
                          updateWorkspaceSettings('budget', 'status_changes', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.budget.statusChanges')}</Typography>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={prefs.workspace_settings.budget.comments}
                        onChange={(e) =>
                          updateWorkspaceSettings('budget', 'comments', e.target.checked)
                        }
                        size="small"
                      />
                    }
                    label={
                      <Typography variant="body2">{t('settings:notifications.budget.comments')}</Typography>
                    }
                  />
                </Stack>
              </Collapse>
            </CardContent>
          </Card>

          {/* Technologies Section: shown while the vulnerability feed is on */}
          {config.features.vulnerabilityFeed && (
            <Card>
              <CardContent>
                <FormControlLabel
                  control={
                    <Switch
                      checked={technologies.enabled}
                      onChange={(e) =>
                        updateWorkspaceSettings('technologies', 'enabled', e.target.checked)
                      }
                    />
                  }
                  label={
                    <Typography variant="subtitle1">{t('settings:notifications.technologies.title')}</Typography>
                  }
                />
                <Collapse in={technologies.enabled}>
                  <Stack spacing={1} sx={{ ml: 4.5, mt: 1 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={technologies.vulnerabilities}
                          onChange={(e) =>
                            updateWorkspaceSettings('technologies', 'vulnerabilities', e.target.checked)
                          }
                          size="small"
                        />
                      }
                      label={
                        <Typography variant="body2">{t('settings:notifications.technologies.vulnerabilities')}</Typography>
                      }
                    />
                  </Stack>
                </Collapse>
              </CardContent>
            </Card>
          )}

          {/* Weekly Review Section */}
          <Card>
            <CardContent>
              <FormControlLabel
                control={
                  <Switch
                    checked={prefs.weekly_review_enabled}
                    onChange={(e) => updatePrefs({ weekly_review_enabled: e.target.checked })}
                  />
                }
                label={
                  <Stack direction="row" spacing={0.75} alignItems="center">
                    <Typography variant="subtitle1">{t('settings:notifications.weeklyReview.title')}</Typography>
                    <InfoHint text={t('settings:notifications.weeklyReview.description')} />
                  </Stack>
                }
              />
              <Collapse in={prefs.weekly_review_enabled}>
                <Stack spacing={2} sx={{ ml: 4.5, mt: 2 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <FormControl size="small" sx={{ minWidth: 140 }}>
                      <InputLabel>{t('settings:notifications.weeklyReview.day')}</InputLabel>
                      <Select
                        value={prefs.weekly_review_day}
                        label={t('settings:notifications.weeklyReview.day')}
                        onChange={(e) =>
                          updatePrefs({ weekly_review_day: e.target.value as number })
                        }
                      >
                        {dayOptions.map((opt) => (
                          <MenuItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <FormControl size="small" sx={{ minWidth: 100 }}>
                      <InputLabel>{t('settings:notifications.weeklyReview.time')}</InputLabel>
                      <Select
                        value={prefs.weekly_review_hour}
                        label={t('settings:notifications.weeklyReview.time')}
                        onChange={(e) =>
                          updatePrefs({ weekly_review_hour: e.target.value as number })
                        }
                      >
                        {HOUR_OPTIONS.map((opt) => (
                          <MenuItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Stack>
                  <FormControl size="small" sx={{ maxWidth: 240 }}>
                    <InputLabel>{t('settings:notifications.weeklyReview.timezone')}</InputLabel>
                    <Select
                      value={prefs.timezone}
                      label={t('settings:notifications.weeklyReview.timezone')}
                      onChange={(e) => updatePrefs({ timezone: e.target.value })}
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <MenuItem key={tz} value={tz}>
                          {tz.replace(/_/g, ' ')}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<SendIcon />}
                    onClick={sendTestEmail}
                    disabled={sendingTest}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    {sendingTest ? t('settings:notifications.weeklyReview.sending') : t('settings:notifications.weeklyReview.previewEmail')}
                  </Button>
                </Stack>
              </Collapse>
            </CardContent>
          </Card>
        </Stack>
      </Collapse>
    </Stack>
  );
}
