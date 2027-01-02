import { SaveStatus } from '../../../components/design/SaveStatus';
import type { AutosaveStatus } from '../../../hooks/useAutosave';
import TextTooltip from '../../../components/workspace/TextTooltip';
import React from 'react';
import {
  Box,
  Button,
  IconButton,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { taskDetailTokens, taskDetailTypography } from '../theme/taskDetailTokens';
import type { TaskStatus } from '../task.constants';
import type { PriorityLevel } from '../theme/taskDetailTokens';
import TaskNavChip from './TaskNavChip';
import TaskMetadataBar from './TaskMetadataBar';
import SendLinkButton from '../../../components/workspace/SendLinkButton';
import type { TaskCrumb } from '../taskWorkspaceOrigin';
import DeleteIconButton from '../../../components/workspace/DeleteIconButton';
import WorkspaceTabs, { withTabClick, type WorkspaceTab } from '../../portfolio/workspace/WorkspaceTabs';
import EditableTitle from '../../../components/workspace/EditableTitle';
import { CreationPreview } from '../../../components/workspace/creation';

/** Under it, the actions go below the title. */
const TITLE_MIN_WIDTH = 320;

function isModifiedClick(event: React.MouseEvent) {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}

interface TaskDetailHeaderProps {
  saveStatus?: AutosaveStatus;
  // Task data
  taskId: string;
  itemNumber: number | null;
  title: string;
  status: TaskStatus;
  priorityLevel: PriorityLevel;
  priorityScore: number | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  isProjectTask: boolean;
  hasConvertedRequest: boolean;
  projectId?: string | null;
  projectName?: string | null;
  onNavigateToProject?: (projectId: string) => void;

  // Navigation
  currentIndex: number;
  totalCount: number;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;

  // Actions
  onClose: () => void;
  onConvertToRequest: () => void;
  onDelete: () => void;
  onTitleChange: (newTitle: string) => void;
  onTitleSave: (newTitle: string) => void;
  onMetadataPatch: (patch: Record<string, any>) => void;

  // State
  canManage: boolean;
  canDelete: boolean;
  canConvertToRequest: boolean;
  convertDisabledTitle?: string;

  // Breadcrumb
  crumbs: TaskCrumb[];
  onOriginClick: () => void;
  onParentClick: (href: string) => void;

  // Tab row
  tabs: WorkspaceTab[];
  activeTab: string;
  onTabChange: (nextTab: string) => void;
  onTabClick?: (tab: string) => void;

  // Creation at the title (the new page, and the task while it is being created)
  /** Create and Cancel: shown in place of the record actions, the close button and the previous/next chip. */
  creationActions?: React.ReactNode;
  /** The new page: the title opens for typing, and the metadata bar is the draft's, dimmed. */
  titleToGive?: boolean;
  titleError?: string | null;
  titleFocusRequest?: number;
  /** Shown under the title emptied on a task being created, which keeps the one it has. */
  titleRequiredMessage?: string;
  onTitleDraftChange?: (draft: string) => void;
  /** Escape in the empty title of the new page. */
  onTitleCancel?: () => void;
}

/* ------------------------------------------------------------------ */
/*  TaskDetailHeader                                                   */
/* ------------------------------------------------------------------ */

export default function TaskDetailHeader({
  taskId,
  itemNumber,
  title,
  status,
  priorityLevel,
  priorityScore,
  assigneeUserId,
  assigneeName,
  dueDate,
  isProjectTask,
  hasConvertedRequest,
  projectId,
  projectName,
  onNavigateToProject,
  currentIndex,
  totalCount,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onConvertToRequest,
  onDelete,
  onTitleChange,
  saveStatus,
  onTitleSave,
  onMetadataPatch,
  canManage,
  canDelete,
  canConvertToRequest,
  convertDisabledTitle,
  crumbs,
  onOriginClick,
  onParentClick,
  tabs,
  activeTab,
  onTabChange,
  onTabClick,
  creationActions,
  titleToGive = false,
  titleError,
  titleFocusRequest,
  titleRequiredMessage,
  onTitleDraftChange,
  onTitleCancel,
}: TaskDetailHeaderProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  // A phone: the title takes the whole width, with the actions under it, as on every record page.
  const isCompact = useMediaQuery(useTheme().breakpoints.down('sm'));
  const originCrumb = crumbs.find((crumb) => crumb.key === 'origin');
  const parentCrumb = crumbs.find((crumb) => crumb.key === 'parent');
  const metadataBar = (
    <TaskMetadataBar
      status={status}
      priorityLevel={priorityLevel}
      priorityScore={priorityScore}
      assigneeUserId={assigneeUserId}
      assigneeName={assigneeName}
      dueDate={dueDate}
      readOnly={!canManage}
      isProjectTask={isProjectTask}
      onPatch={onMetadataPatch}
      projectId={projectId}
      projectName={projectName}
      onNavigateToProject={onNavigateToProject}
    />
  );

  return (
    <Box sx={{ flexShrink: 0 }}>
      {/* ---- Topbar ---- */}
      <Box
        component="header"
        sx={(theme) => ({
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          columnGap: '12px',
          py: taskDetailTokens.topbar.py,
          px: isCompact ? 2 : taskDetailTokens.topbar.px,
          borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
        })}
      >
        <Box
          component="nav"
          aria-label={t('common:labels.breadcrumb')}
          sx={{ display: 'flex', alignItems: 'center', gap: taskDetailTokens.breadcrumb.gap, fontSize: '12px', minWidth: 0, overflow: 'hidden' }}
        >
          {originCrumb && (
            <Typography
              component="a"
              href={originCrumb.href}
              onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                if (isModifiedClick(e)) return;
                e.preventDefault();
                onOriginClick();
              }}
              sx={(theme) => ({
                color: theme.palette.kanap.text.secondary,
                textDecoration: 'none',
                cursor: 'pointer',
                fontSize: '12px',
                flexShrink: 0,
                maxWidth: parentCrumb ? '46%' : '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                '&:hover': { color: theme.palette.kanap.text.primary },
              })}
            >
              <ArrowBackIcon sx={{ fontSize: 14, mr: '5px', verticalAlign: '-2px' }} />{originCrumb.label}
            </Typography>
          )}
          {parentCrumb && (
            <>
              <Box component="span" sx={(theme) => ({ color: theme.palette.kanap.text.tertiary, flexShrink: 0 })}>/</Box>
              <TextTooltip asChild title={parentCrumb.label}>
                <Typography
                  component="a"
                  href={parentCrumb.href}
                  onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                    if (isModifiedClick(e)) return;
                    e.preventDefault();
                    onParentClick(parentCrumb.href);
                  }}
                  sx={(theme) => ({
                    color: theme.palette.primary.main,
                    textDecoration: 'none',
                    cursor: 'pointer',
                    fontSize: '12px',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    '&:hover': { textDecoration: 'underline', textUnderlineOffset: '2px' },
                  })}
                >
                  {parentCrumb.label}
                </Typography>
              </TextTooltip>
            </>
          )}
        </Box>
        <Box sx={{ justifySelf: 'center', display: 'flex', alignItems: 'center' }}>
          {!creationActions && (
            <TaskNavChip
              currentIndex={currentIndex + 1}
              totalCount={totalCount}
              onPrev={onPrev}
              onNext={onNext}
              hasPrev={hasPrev}
              hasNext={hasNext}
            />
          )}
        </Box>
      </Box>

      {/* ---- TitleBlock ---- */}
      <Box sx={{ pt: taskDetailTokens.titleBlock.pt, px: isCompact ? 2 : taskDetailTokens.titleBlock.px, pb: taskDetailTokens.titleBlock.pb }}>
        {/* Title row */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', columnGap: taskDetailTokens.titleRow.gap, rowGap: taskDetailTokens.titleStack.gap, mb: taskDetailTokens.titleStack.metadataToTabsGap }}>
          <Box sx={{ flex: `1 1 ${TITLE_MIN_WIDTH}px`, minWidth: 0, display: 'flex', flexDirection: 'column', gap: taskDetailTokens.titleStack.gap }}>
            <Box component="h1" sx={{ ...taskDetailTypography.title, m: 0, minWidth: 0, display: 'flex', alignItems: 'baseline', flexWrap: isCompact ? 'wrap' : 'nowrap', rowGap: '4px' }}>
              {itemNumber && (
                <TextTooltip asChild title={t('portfolio:workspace.task.actions.copyReference')}>
                  <Box
                    component="span"
                    onClick={() => navigator.clipboard.writeText(`T-${itemNumber}`)}
                    sx={(theme) => ({
                      fontFamily: MONO_FONT_FAMILY,
                      ...taskDetailTypography.idPrefix,
                      color: theme.palette.kanap.text.secondary,
                      mr: '14px',
                      cursor: 'pointer',
                      flexShrink: 0,
                      '&:hover': { color: theme.palette.kanap.text.primary },
                    })}
                  >
                    T-{itemNumber}
                  </Box>
                </TextTooltip>
              )}
              <Box data-creation-title="" sx={{ flex: 1, minWidth: isCompact ? '100%' : 0, overflowWrap: 'anywhere' }}>
                <EditableTitle
                  value={titleToGive ? '' : title}
                  fallback={titleToGive ? t('portfolio:workspace.task.title.placeholder') : t('portfolio:workspace.task.title.untitled')}
                  canEdit={canManage}
                  autoEdit={titleToGive}
                  emphasizeEmpty={titleToGive}
                  error={titleError}
                  focusRequest={titleFocusRequest}
                  requiredMessage={titleRequiredMessage}
                  onDraftChange={onTitleDraftChange}
                  onCancel={onTitleCancel}
                  onSave={(next) => {
                    if (!titleToGive) onTitleChange(next);
                    onTitleSave(next);
                  }}
                />
              </Box>
            </Box>

            {/* Metadata bar: the draft's on the new page, out of reach until the title creates the task */}
            {titleToGive ? <CreationPreview>{metadataBar}</CreationPreview> : metadataBar}
          </Box>

          {/* Actions bar */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: taskDetailTokens.actionPills.gap, flexShrink: 0, maxWidth: '100%', flexWrap: 'wrap', mt: isCompact ? 0 : '7px' }}>
            {creationActions ?? (
              <>
                {/* Its reserved width would push the first pill to the right of a phone's row: it goes last there. */}
                {saveStatus !== undefined && !isCompact && <SaveStatus status={saveStatus} />}
                <SendLinkButton
                  itemType="task"
                  itemId={taskId}
                  itemName={title || t('portfolio:workspace.task.title.untitled')}
                  itemNumber={itemNumber}
                />

                <TextTooltip asChild title={convertDisabledTitle}>
                  <Button
                    variant="action"
                    onClick={onConvertToRequest}
                    disabled={!canConvertToRequest || hasConvertedRequest}
                  >
                    {t('portfolio:actions.convertToRequest')}
                  </Button>
                </TextTooltip>

                {canDelete && (
                  <DeleteIconButton onClick={onDelete} />
                )}

                {saveStatus !== undefined && isCompact && <SaveStatus status={saveStatus} />}
                <IconButton
                  onClick={onClose}
                  size="small"
                  aria-label={t('common:buttons.close')}
                  sx={(theme) => ({ color: theme.palette.kanap.text.tertiary, ml: isCompact ? 'auto' : '4px' })}
                >
                  <CloseIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </>
            )}
          </Box>
        </Box>

        <WorkspaceTabs tabs={withTabClick(tabs, onTabClick)} activeTab={activeTab} onTabChange={onTabChange} />
      </Box>
    </Box>
  );
}
