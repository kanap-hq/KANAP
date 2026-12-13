import { useEffect, useState } from 'react';
import {
  Button,
  Stack,
  Typography,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Box,
  LinearProgress,
  Alert,
  Radio,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { getWithListContext } from '../../lib/listContext';
import { useCsvExport } from './useCsvExport';
import { csvRequestErrorMessage } from './csvRequestError';
import { screenLanguage } from './readings';
import { CsvFieldSelector } from './CsvFieldSelector';
import { CsvFieldInfo, CsvExportPreset } from './csv.types';
import { csvEntityOf, csvPresetLabel } from './csvLabels';
import { ExportFormat, readExportFormat, writeExportFormat } from './exportFormat';
import KanapDialog from '../design/KanapDialog';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface CsvExportDialogV2Props {
  open: boolean;
  onClose: () => void;
  endpoint: string;
  title?: string;
  /**
   * Sent with the export. A list passes what its grid asked (filters, quick search, scope): the
   * file holds the rows the list shows. Filters too long for an address go as a saved list context.
   */
  params?: Record<string, unknown>;
  presets?: CsvExportPreset[];
  /** One line saying which rows the file holds, under the description ("6 applications, following the filters of the list."). */
  scopeSummary?: string;
}

export default function CsvExportDialogV2({
  open,
  onClose,
  endpoint,
  title: titleProp,
  params,
  presets: propPresets = [],
  scopeSummary,
}: CsvExportDialogV2Props) {
  const { t, i18n } = useTranslation(['common', 'ops']);
  // The file follows the screen: separator, days, decimal mark and yes or no.
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const [fieldsInfo, setFieldsInfo] = useState<CsvFieldInfo[]>([]);
  const [backendPresets, setBackendPresets] = useState<CsvExportPreset[]>([]);
  const [loadingFields, setLoadingFields] = useState(false);
  const [showFieldSelector, setShowFieldSelector] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entity = csvEntityOf(endpoint);
  // CSV or Excel: the choice last made in any export dialog of this browser.
  const [format, setFormat] = useState<ExportFormat>(readExportFormat);
  useEffect(() => {
    if (open) setFormat(readExportFormat());
  }, [open]);
  const chooseFormat = (next: ExportFormat) => {
    setFormat(next);
    writeExportFormat(next);
  };

  const {
    preset,
    selectedFields,
    loading,
    fieldCount,
    totalFields,
    setLoading,
    toggleField,
    selectAll,
    deselectAll,
    applyPreset,
    getFieldsParam,
  } = useCsvExport(fieldsInfo);

  // A reading copy is an explicit choice each time. Reopening offers a file for import again.
  useEffect(() => {
    if (!open && entity === 'applications' && preset === 'reading') selectAll();
  }, [open, entity, preset, selectAll]);

  // Merge backend presets with prop presets (backend takes precedence for fields)
  const presets = backendPresets.length > 0 ? backendPresets : propPresets;

  // Load field metadata when dialog opens
  useEffect(() => {
    if (open && fieldsInfo.length === 0) {
      setLoadingFields(true);
      setError(null);
      api
        .get(`${endpoint}/csv-fields`)
        .then((res) => {
          // Handle both old format (array) and new format ({ fields, presets })
          if (Array.isArray(res.data)) {
            setFieldsInfo(res.data);
          } else {
            setFieldsInfo(res.data.fields ?? []);
            setBackendPresets(res.data.presets ?? []);
          }
        })
        .catch(async (err) => {
          console.error('Failed to load CSV fields', err);
          setError(await csvRequestErrorMessage(err, t, t('messages.loadFailedRefresh')));
        })
        .finally(() => {
          setLoadingFields(false);
        });
    }
  }, [open, endpoint, fieldsInfo.length, t]);

  const download = async (scope: 'template' | 'data') => {
    setLoading(true);
    setError(null);
    try {
      const queryParams: Record<string, any> = { ...(params ?? {}), scope, language };
      // An import template is a CSV file.
      const fileFormat: ExportFormat = scope === 'template' ? 'csv' : format;
      if (fileFormat === 'xlsx') queryParams.format = 'xlsx';

      // Add field selection based on preset
      if (preset === 'custom' && scope === 'data') {
        queryParams.fields = getFieldsParam();
      } else if (preset && preset !== 'full' && preset !== 'custom') {
        queryParams.preset = preset;
      }
      // 'full' preset: no params needed - backend returns all exportable fields

      const res = await getWithListContext(`${endpoint}/export`, queryParams, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: fileFormat === 'xlsx' ? XLSX_TYPE : 'text/csv;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;

      const disposition = (res.headers?.['content-disposition'] ?? res.headers?.['Content-Disposition']) as string | undefined;
      let filename = scope === 'template' ? 'template.csv' : `data.${fileFormat}`;
      if (disposition) {
        const match = /filename="?([^"]+)"?/i.exec(disposition);
        if (match?.[1]) filename = match[1];
      }

      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      // The browser shows the download: the dialog has nothing left to say.
      onClose();
    } catch (e) {
      console.error('Export failed', e);
      setError(await csvRequestErrorMessage(e, t, t('messages.exportFailed')));
    } finally {
      setLoading(false);
    }
  };

  const availablePresets: CsvExportPreset[] = [
    { name: 'full', label: entity === 'applications' ? t('csv.presets.applications.full') : t('csv.fullExport') },
    ...presets.map((p) => ({ ...p, label: csvPresetLabel(t, entity, p) })),
    { name: 'custom', label: t('csv.customSelection') },
  ];

  return (
    <KanapDialog
      open={open}
      title={titleProp || t('export.button')}
      onClose={onClose}
      onSave={() => download('data')}
      saveLabel={t('csv.exportData')}
      saveDisabled={loadingFields || loading || fieldCount === 0}
      cancelLabel={t('buttons.close')}
      sx={{ maxWidth: 600 }}
    >
      <Box
        // Enter on a choice chooses; it never starts the export (the form would submit it).
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement && (event.target.type === 'radio' || event.target.type === 'checkbox')) event.preventDefault();
        }}
      >
        {loadingFields ? (
          <LinearProgress sx={{ my: 2 }} />
        ) : (
          <>
            {scopeSummary && (
              <Typography variant="body2" sx={{ mb: 2 }}>
                {scopeSummary}
              </Typography>
            )}

            {/* Preset selector */}
            <FormControl fullWidth size="small" sx={{ mb: 2 }}>
              <InputLabel>{t('csv.exportPreset')}</InputLabel>
              <Select
                value={preset}
                label={t('csv.exportPreset')}
                onChange={(e) => {
                  const selectedPreset = e.target.value;
                  const presetDef = availablePresets.find((p) => p.name === selectedPreset);
                  applyPreset(selectedPreset, presetDef?.fields);
                  setShowFieldSelector(selectedPreset === 'custom');
                }}
              >
                {availablePresets.map((p) => (
                  <MenuItem key={p.name} value={p.name}>
                    {p.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {/* Field count indicator */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem' }}>
                {t('csv.fieldsSelected', { selected: fieldCount, total: totalFields })}
              </Typography>
              {preset === 'custom' && (
                <Stack direction="row" spacing={1}>
                  <Button size="small" onClick={selectAll}>{t('buttons.selectAll')}</Button>
                  <Button size="small" onClick={deselectAll}>{t('buttons.clear')}</Button>
                </Stack>
              )}
            </Box>

            {/* Field selector (for custom preset) */}
            {(preset === 'custom' || showFieldSelector) && (
              <Box sx={{ maxHeight: 300, overflow: 'auto', mb: 2 }}>
                <CsvFieldSelector
                  fields={fieldsInfo.filter((f) => f.exportable)}
                  selectedFields={selectedFields}
                  onToggle={toggleField}
                  entity={entity}
                />
              </Box>
            )}

            {/* File format */}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary' }}>
                {t('ops:operations.budgetFile.format')}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2.5 }}>
                {(['csv', 'xlsx'] as const).map((choice) => (
                  <Box key={choice} component="label" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, cursor: 'pointer' }}>
                    <Radio
                      size="small"
                      checked={format === choice}
                      onChange={() => chooseFormat(choice)}
                      value={choice}
                      name="csv-export-format"
                      sx={{ p: 0.25 }}
                    />
                    <Typography component="span" sx={{ fontSize: 13, color: 'kanap.text.primary', lineHeight: 1.4 }}>
                      {t(choice === 'csv' ? 'ops:operations.budgetFile.formatCsv' : 'ops:operations.budgetFile.formatXlsx')}
                    </Typography>
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary', lineHeight: 1.4 }}>
                {t('csv.csvFileNoteFlexible')}
              </Typography>
            </Box>

            {loading && <LinearProgress sx={{ mt: 2 }} />}
          </>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </Box>
    </KanapDialog>
  );
}
