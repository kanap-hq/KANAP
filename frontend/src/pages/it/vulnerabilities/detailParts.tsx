import React from 'react';
import { Box, Link as MLink, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { RelationRef } from '../../../components/workspace/RelationsTable';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { otherApplications, type SoftwareRecordView } from '../../../utils/softwareRecord';

// The side panel of the vulnerabilities page: shared by a vulnerability and by an update to make.

/** A neutral link (a server, an application, a technology): underline and teal on hover only. */
export function RecordLink({ to, children, quiet = false }: { to: string; children: React.ReactNode; quiet?: boolean }) {
  return (
    <MLink
      component={RouterLink}
      to={to}
      underline="hover"
      onClick={(event: React.MouseEvent) => event.stopPropagation()}
      sx={{ color: quiet ? 'kanap.text.tertiary' : 'kanap.text.primary', fontSize: 13, '&:hover': { color: 'primary.main' } }}
    >
      {children}
    </MLink>
  );
}

/** The record of a software, by its reference and name; an application that shares it with others says how many. */
export function SoftwareLink({ record }: { record: SoftwareRecordView }) {
  const others = otherApplications(record);
  const name = <>{record.reference && <><RelationRef>{record.reference}</RelationRef>{' '}</>}{record.name}</>;
  return (
    <>
      {record.path ? <RecordLink to={record.path}>{name}</RecordLink> : <Box component="span" sx={{ fontSize: 13 }}>{name}</Box>}
      {others && (
        <TextTooltip title={others}>
          <Box component="span" sx={{ ml: 0.5, fontSize: 13, color: 'kanap.text.secondary' }}>{`+${record.others.length}`}</Box>
        </TextTooltip>
      )}
    </>
  );
}

/** One section of the detail drawer. Later sections take a soft rule and the same gap. */
export function DetailBlock({ title, children, divided = false }: { title?: string; children: React.ReactNode; divided?: boolean }) {
  return (
    <Box sx={{
      minWidth: 0,
      ...(divided ? { mt: 3, pt: 3, borderTop: '1px solid', borderColor: 'kanap.border.soft' } : {}),
    }}
    >
      {title ? (
        <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.secondary', mb: 1 }}>{title}</Typography>
      ) : null}
      {children}
    </Box>
  );
}

/** Same placement as the interface-mapping rule drawer: under the 48px application bar. */
export const detailDrawerPaperSx = {
  top: 48,
  height: 'calc(100dvh - 48px)',
  width: { xs: '100vw', sm: 600 },
  maxWidth: '100vw',
  bgcolor: 'kanap.bg.drawer',
  borderLeft: '1px solid',
  borderColor: 'kanap.border.default',
  boxShadow: 'none',
  overflow: 'hidden',
} as const;

export const detailDrawerShellSx = {
  height: '100%',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  bgcolor: 'kanap.bg.drawer',
  color: 'kanap.text.primary',
} as const;

export const detailDrawerHeaderSx = {
  px: 2,
  py: 1.25,
  gap: 1,
  borderBottom: '1px solid',
  borderColor: 'kanap.border.soft',
  bgcolor: 'kanap.bg.drawer',
  flex: '0 0 auto',
} as const;

export const detailDrawerBodySx = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  px: 2,
  py: 2,
} as const;

export const detailCloseButtonSx = {
  width: 28,
  height: 28,
  color: 'kanap.text.secondary',
  flexShrink: 0,
} as const;

export const listSx = { listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: '2px', fontSize: 13, lineHeight: 1.4 } as const;
export const quietSx = { fontSize: 13, color: 'kanap.text.tertiary' } as const;
