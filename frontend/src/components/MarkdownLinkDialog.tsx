import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Box,
  IconButton,
  Paper,
  Popper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTheme } from '@mui/material/styles';
import {
  useCellValue,
  usePublisher,
  linkDialogState$,
  updateLink$,
  cancelLinkEdit$,
  switchFromPreviewToLinkEdit$,
  removeLink$,
  onWindowChange$,
  activeEditor$,
} from '@mdxeditor/editor';
import { richTextLinkAddress } from '../lib/richTextLinkAddress';
import KanapDialog from './design/KanapDialog';

/**
 * Custom replacement for MDXEditor's built-in link dialog.
 *
 * The default dialog renders its Radix popover with `align="center"` on a
 * zero-width anchor at the caret. When the caret sits near the left edge of the
 * editor (e.g. an empty Description field), half of the dialog spills left over
 * the navigation sidebar. This version anchors the dialog to the caret with
 * `placement="bottom-start"` and viewport collision handling, so it opens at the
 * caret and extends rightward, staying on screen at either edge.
 *
 * Wired via `linkDialogPlugin({ LinkDialog: MarkdownLinkDialog })`.
 */

interface LinkEditDialogProps {
  initialUrl: string;
  initialText: string;
  withAnchorText: boolean;
  title: string;
  onSubmit: (payload: { url: string; text: string; title: string }) => void;
  onCancel: () => void;
}

/**
 * The edit form, a centered modal. The editor keeps the focus rules: the dialog neither takes the
 * focus (the URL field does) nor gives it back, since the editor puts its caret back itself.
 */
function LinkEditDialog({
  initialUrl,
  initialText,
  withAnchorText,
  title,
  onSubmit,
  onCancel,
}: LinkEditDialogProps) {
  const { t } = useTranslation('common');
  const [url, setUrl] = React.useState(initialUrl);
  const [text, setText] = React.useState(initialText);

  return (
    <KanapDialog
      open
      title={t('markdownLink.title')}
      onClose={onCancel}
      onSave={() => onSubmit({ url: url.trim(), text, title })}
      disableEnforceFocus
      disableAutoFocus
      disableRestoreFocus
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <TextField
          label={t('markdownLink.url')}
          placeholder="https://example.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          size="small"
          autoFocus
          fullWidth
          InputLabelProps={{ shrink: true }}
        />
        {withAnchorText && (
          <TextField
            label={t('markdownLink.anchorText')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            size="small"
            fullWidth
            InputLabelProps={{ shrink: true }}
          />
        )}
      </Box>
    </KanapDialog>
  );
}

export default function MarkdownLinkDialog() {
  const { t } = useTranslation('common');
  const theme = useTheme();
  const state = useCellValue(linkDialogState$);
  const activeEditor = useCellValue(activeEditor$);
  const updateLink = usePublisher(updateLink$);
  const cancelLinkEdit = usePublisher(cancelLinkEdit$);
  const switchToEdit = usePublisher(switchFromPreviewToLinkEdit$);
  const removeLink = usePublisher(removeLink$);
  const publishWindowChange = usePublisher(onWindowChange$);

  // Keep the anchor rectangle in sync while scrolling/resizing (mirrors the
  // default dialog), so the preview popover follows the caret. Only while it shows: a window change
  // recomputes the state from the selection, which would close the edit form (a centered modal,
  // anchored nowhere) as soon as anything scrolls, such as the dialog the editor sits in.
  const previewing = state.type === 'preview';
  React.useEffect(() => {
    if (!previewing) return undefined;
    const update = () => {
      activeEditor?.getEditorState().read(() => {
        publishWindowChange(true);
      });
    };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [activeEditor, previewing, publishWindowChange]);

  const rect = state.type !== 'inactive' ? state.rectangle : null;
  const virtualAnchor = React.useMemo(() => {
    if (!rect) return null;
    const r = {
      x: rect.left,
      y: rect.top,
      top: rect.top,
      left: rect.left,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      width: rect.width,
      height: rect.height,
    };
    return { getBoundingClientRect: () => ({ ...r, toJSON: () => r }) as DOMRect };
  }, [rect?.top, rect?.left, rect?.width, rect?.height]);

  if (state.type === 'inactive') return <></>;

  // Edit form: a centered modal. Anchoring it to the caret read as "oddly placed"
  // when the caret sat at the editor's top-left (e.g. an empty Description).
  if (state.type === 'edit') {
    return (
      <LinkEditDialog
        key={state.linkNodeKey}
        initialUrl={state.url}
        initialText={state.text}
        withAnchorText={state.withAnchorText}
        title={state.title}
        onSubmit={(payload) => updateLink(payload)}
        onCancel={() => cancelLinkEdit()}
      />
    );
  }

  // Preview popover for an existing link: stays anchored to the link, and closes
  // when the selection moves off it (matching MDXEditor's default behaviour).
  if (!virtualAnchor) return <></>;
  // The preview opens the addresses a rich text may link to; any other address shows as text.
  const address = richTextLinkAddress(state.url);
  const urlIsExternal = address !== null && /^https?:/i.test(address);

  return (
    <Popper
      open
      anchorEl={virtualAnchor}
      placement="bottom-start"
      style={{ zIndex: theme.zIndex.modal + 3 }}
      modifiers={[
        { name: 'offset', options: { offset: [0, 5] } },
        { name: 'preventOverflow', options: { padding: 8 } },
        { name: 'flip', options: { padding: 8 } },
      ]}
    >
      <Paper
        elevation={2}
        sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}
      >
        <Stack
          direction="row"
          alignItems="center"
          spacing={0.5}
          sx={{ pl: 1.5, pr: 0.5, py: 0.5, maxWidth: 440 }}
        >
          <Typography
            {...(address === null
              ? { component: 'span' as const }
              : { component: 'a' as const, href: address, target: urlIsExternal ? '_blank' : undefined, rel: 'noreferrer' })}
            sx={{
              color: address === null ? 'text.secondary' : 'primary.main',
              textDecoration: 'none',
              maxWidth: 280,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 13,
              ...(address === null ? {} : { '&:hover': { textDecoration: 'underline' } }),
            }}
          >
            {state.url}
          </Typography>
          {urlIsExternal && (
            <OpenInNewIcon sx={{ fontSize: 14, color: 'text.secondary', flexShrink: 0 }} />
          )}
          <Tooltip title={t('markdownLink.editLink')}>
            <IconButton size="small" onClick={() => switchToEdit()}>
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('markdownLink.copyUrl')}>
            <IconButton size="small" onClick={() => void navigator.clipboard?.writeText(state.url)}>
              <ContentCopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('markdownLink.removeLink')}>
            <IconButton size="small" onClick={() => removeLink()}>
              <LinkOffIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Paper>
    </Popper>
  );
}
