import TextTooltip from '../workspace/TextTooltip';
import { Box, Typography } from '@mui/material';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import type { Translate } from '../../lib/audit/auditLogLabels';
import {
  auditFieldLabel,
  auditRowField,
  auditRowLabel,
  formatAuditValue,
  type AuditFields,
  type AuditValueContext,
} from '../../lib/audit/auditLogValues';
import {
  historyChildTitle,
  historyLines,
  historySubjectText,
  type HistoryLine,
  type RecordHistoryItem,
} from './recordHistoryText';

/** The field table of one audit entry: the changed fields, or the one side a create or delete wrote. */
const auditFieldsTableSx = {
  width: '100%',
  minWidth: 520,
  borderCollapse: 'collapse',
  tableLayout: 'fixed',
  '& th': {
    fontSize: 11,
    fontWeight: 500,
    color: 'kanap.text.tertiary',
    textAlign: 'left',
    py: '6px',
    pr: '12px',
    borderBottom: '1px solid',
    borderColor: 'kanap.border.default',
    whiteSpace: 'nowrap',
  },
  '& td': {
    fontSize: 13,
    color: 'kanap.text.primary',
    py: '6px',
    pr: '12px',
    borderBottom: '1px solid',
    borderColor: 'kanap.border.soft',
    verticalAlign: 'top',
    overflowWrap: 'anywhere',
  },
  '& tr:last-of-type td': { borderBottom: 0 },
} as const;

const unknownFieldSx = {
  fontFamily: MONO_FONT_FAMILY,
  fontSize: 12,
  color: 'kanap.text.secondary',
} as const;

/** A value read for its cell; should the reading fail anyway, the value as sent, so the page stays up. */
function cellValue(value: unknown, field: string, context: AuditValueContext): ReturnType<typeof formatAuditValue> {
  try {
    return formatAuditValue(value, field, context);
  } catch {
    let text: string;
    try {
      text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
    } catch {
      text = Object.prototype.toString.call(value);
    }
    return { text, parts: [{ text, raw: true }] };
  }
}

export function AuditValueCell({ value, field, context, colSpan }: { value: unknown; field: string; context: AuditValueContext; colSpan?: number }) {
  const display = cellValue(value, field, context);
  return (
    <TextTooltip asChild title={display.title}>
      <Box
        component="td"
        colSpan={colSpan}
        sx={{
          color: display.secondary ? 'kanap.text.secondary' : 'kanap.text.primary',
          whiteSpace: display.text.includes('\n') ? 'pre-line' : undefined,
        }}
      >
        {/* A parameter or a value the app has no label for is shown as sent, in the technical style. */}
        {display.parts
          ? display.parts.map((part, index) => (part.raw ? <Box component="span" key={index} sx={unknownFieldSx}>{part.text}</Box> : part.text))
          : display.text}
      </Box>
    </TextTooltip>
  );
}

export function AuditFieldsTable({ fields, t, context }: { fields: AuditFields; t: Translate; context: AuditValueContext }) {
  const twoSided = fields.mode === 'change';
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={auditFieldsTableSx}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={{ width: twoSided ? '30%' : '34%' }}>{t('auditLogs.details.field')}</Box>
            {twoSided ? (
              <>
                <Box component="th">{t('auditLogs.details.before')}</Box>
                <Box component="th">{t('auditLogs.details.after')}</Box>
              </>
            ) : (
              <Box component="th">{t('auditLogs.details.value')}</Box>
            )}
          </Box>
        </Box>
        <Box component="tbody">
          {/* Which record the update changed (a freeze: its year, scope and column): one value, no change. */}
          {fields.identity?.map((row) => (
            <Box component="tr" key={`identity:${row.key}`}>
              <Box component="td">{auditFieldLabel(row.key, t, context.table)}</Box>
              <AuditValueCell value={row.value} field={row.key} context={context} colSpan={twoSided ? 2 : undefined} />
            </Box>
          ))}
          {fields.rows.map((row) => {
            const label = auditRowLabel(row, t, context.referencedRecords, context.table);
            const field = auditRowField(row);
            return (
              <Box component="tr" key={row.key}>
                {/* A flag (`password_changed`) is a sentence: its label across the row, no value. */}
                <Box component="td" colSpan={row.flag ? (twoSided ? 3 : 2) : undefined}>
                  <Box component="span" sx={label === row.key ? unknownFieldSx : undefined}>{label}</Box>
                </Box>
                {row.flag ? null : twoSided ? (
                  <>
                    <AuditValueCell value={row.before} field={field} context={context} />
                    <AuditValueCell value={row.after} field={field} context={context} />
                  </>
                ) : (
                  <AuditValueCell value={row.value} field={field} context={context} />
                )}
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}

/** A child row of a record's history, as the audit log detail returns it (`history`). */
export type AuditHistoryPresentation = {
  /** The record's table: the history words follow it ("Hop 2" on a connection). */
  table: string;
  item: RecordHistoryItem;
};

function HistoryValueCell({ text, suffix, colSpan }: { text: string | undefined; suffix?: string[]; colSpan?: number }) {
  return (
    <Box component="td" colSpan={colSpan}>
      {text ?? '\u2014'}
      {suffix && suffix.length > 0 && (
        <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` (${suffix.join(', ')})`}</Box>
      )}
    </Box>
  );
}

/**
 * The lines of a child row in the field table's frame, in the words of the record's History tab
 * (`historyLines`): a sentence across the row, or a label and its values. The title of the child
 * (a version, a hop) comes first when the lines do not name it.
 */
export function AuditHistoryTable({
  presentation,
  t,
  context,
}: {
  presentation: AuditHistoryPresentation;
  t: Translate;
  context: Pick<AuditValueContext, 'locale' | 'catalogLabel'>;
}) {
  const { item, table } = presentation;
  const lines: HistoryLine[] = historyLines(item, { t, locale: context.locale, table, catalogLabel: context.catalogLabel });
  const title = historyChildTitle(item, t, table) ?? historySubjectText(item.subject, t, table);
  if (lines.length === 0 && !title) {
    return <Typography variant="body2" color="text.secondary">{t('auditLogs.details.noFieldChanges')}</Typography>;
  }
  const twoSided = lines.some((line) => line.before !== undefined);
  const span = twoSided ? 3 : 2;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={auditFieldsTableSx}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={{ width: twoSided ? '30%' : '34%' }}>{t('auditLogs.details.field')}</Box>
            {twoSided ? (
              <>
                <Box component="th">{t('auditLogs.details.before')}</Box>
                <Box component="th">{t('auditLogs.details.after')}</Box>
              </>
            ) : (
              <Box component="th">{t('auditLogs.details.value')}</Box>
            )}
          </Box>
        </Box>
        <Box component="tbody">
          {title && (
            <Box component="tr">
              <Box component="td" colSpan={span}>{title}</Box>
            </Box>
          )}
          {lines.map((line, index) => (
            <Box component="tr" key={index}>
              {line.text ? (
                <HistoryValueCell text={line.text} suffix={line.suffix} colSpan={span} />
              ) : (
                <>
                  <Box component="td">{line.label}</Box>
                  {twoSided ? (
                    <>
                      <HistoryValueCell text={line.before} />
                      <HistoryValueCell text={line.after} suffix={line.suffix} />
                    </>
                  ) : (
                    <HistoryValueCell text={line.after ?? line.before} suffix={line.suffix} />
                  )}
                </>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
