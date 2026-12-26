import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Drawer, IconButton, Link, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import MenuIcon from '@mui/icons-material/Menu';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import PageHeader from '../../components/PageHeader';
import { useKanapDialogs } from '../../components/design';
import { useFeatures } from '../../config/FeaturesContext';
import { useChat, MAX_PENDING_ATTACHMENTS } from '../../ai/useChat';
import { takeHandedFile } from '../../ai/fileHandoff';
import { useStickToBottom } from '../../ai/useStickToBottom';
import { aiConversationsApi } from '../../ai/aiApi';
import { chatAwaitsIncludedModelConfirmation, chatTurnedOffByAdmin } from '../../ai/includedModel';
import { useAiCapabilities } from '../../ai/useAiCapabilities';
import { AiMutationPreview, ChatConversation, ChatMessage } from '../../ai/aiTypes';
import { previewChainId } from '../../ai/previewChains';
import { conversationNameInText } from '../../ai/utils/conversationTitle';
import { extractMutationPreviews } from '../../ai/utils/chatShared';
import ArtifactPanel from '../../ai/components/ArtifactPanel';
import BuiltinUsageIndicator from '../../ai/components/BuiltinUsageIndicator';
import ChatMessageList from '../../ai/components/ChatMessageList';
import ChatInput, { ChatInputHandle } from '../../ai/components/ChatInput';
import ChatConversationList from '../../ai/components/ChatConversationList';
import ChatEmptyState from '../../ai/components/ChatEmptyState';
import TokenUsageBar from '../../ai/components/TokenUsageBar';
import PlaidConsent from '../../components/onboarding/PlaidConsent';

const SIDEBAR_WIDTH = 260;
const CONTENT_MAX_WIDTH = 760;

const ARTIFACT_OPEN_STORAGE_KEY = 'kanap.ai.artifactPanelOpen';

type PreviewGroup = {
  messageId: string;
  previewIds: string[];
};

function uniquePreviewIds(ids: string[] | undefined): string[] {
  const result: string[] = [];
  for (const id of ids || []) {
    if (id && !result.includes(id)) {
      result.push(id);
    }
  }
  return result;
}

function previewIdsForMessage(message: ChatMessage): string[] {
  const ids: string[] = [];
  const append = (previewId: string | null | undefined) => {
    if (previewId && !ids.includes(previewId)) {
      ids.push(previewId);
    }
  };

  for (const toolResult of message.toolResults || []) {
    if (toolResult.name === 'preview_execution_result') {
      continue;
    }
    for (const preview of extractMutationPreviews(toolResult.result)) {
      append(preview.preview_id);
    }
  }
  for (const previewId of message.previewIds || []) {
    append(previewId);
  }
  return ids;
}

function buildPreviewGroups(messages: ChatMessage[]): PreviewGroup[] {
  return messages
    .filter((message) => message.role === 'assistant')
    .map((message) => ({
      messageId: message.id,
      previewIds: uniquePreviewIds(previewIdsForMessage(message)),
    }))
    .filter((group) => group.previewIds.length > 0);
}

function pickPreviewForGroup(previews: AiMutationPreview[], previewIds: string[]): AiMutationPreview | null {
  const idSet = new Set(previewIds);
  const groupPreviews = previews.filter((preview) => idSet.has(previewChainId(preview)));
  return groupPreviews.find((preview) => preview.status === 'pending') || groupPreviews[groupPreviews.length - 1] || null;
}

export default function AiWorkspacePage() {
  const { config } = useFeatures();
  const queryClient = useQueryClient();
  const { t } = useTranslation(['ai']);
  const dialogs = useKanapDialogs();
  const aiCapabilities = useAiCapabilities();
  // Below md the conversations open over the page, closed at first: the chat has the whole width.
  const overlaySidebar = useMediaQuery(useTheme().breakpoints.down('md'));
  const [sidebarOpen, setSidebarOpen] = useState(!overlaySidebar);
  useEffect(() => { setSidebarOpen(!overlaySidebar); }, [overlaySidebar]);
  const chat = useChat();
  const inputRef = useRef<ChatInputHandle>(null);
  const builtinLimitReached = (chat.builtinUsage?.limit ?? 0) > 0
    && (chat.builtinUsage?.count ?? 0) >= (chat.builtinUsage?.limit ?? 0);
  // Same right as Admin > Plaid. The counters are for people who configure the assistant.
  const showTokenUsage = aiCapabilities.data?.surfaces.settings.available === true;

  const isEmpty = chat.messages.length === 0;
  const userMessageCount = chat.messages.filter((message) => message.role === 'user').length;
  const { scrollRef, contentRef } = useStickToBottom(`${chat.conversationId ?? ''}:${userMessageCount}`);

  const allPreviews = chat.previews;
  const previewGroups = useMemo(() => buildPreviewGroups(chat.messages), [chat.messages]);
  const latestPreviewGroup = previewGroups[previewGroups.length - 1] ?? null;
  const [activeArtifactPreviewIds, setActiveArtifactPreviewIds] = useState<string[]>([]);
  const seenArtifactGroupKeyRef = useRef<string>('');
  const latestPreviewGroupKey = latestPreviewGroup?.previewIds.join('\u0000') ?? '';
  const hasUnseenLatestPreviewGroup = Boolean(
    latestPreviewGroup
      && latestPreviewGroupKey
      && seenArtifactGroupKeyRef.current !== latestPreviewGroupKey,
  );
  const artifactPreviewIds = hasUnseenLatestPreviewGroup && latestPreviewGroup
    ? latestPreviewGroup.previewIds
    : (activeArtifactPreviewIds.length > 0
      ? activeArtifactPreviewIds
      : latestPreviewGroup?.previewIds ?? []);
  const artifactPreviews = useMemo(() => {
    // A message names the first card of a chain; the newest card of the chain shows in its place.
    const idSet = new Set(artifactPreviewIds);
    return allPreviews.filter((preview) => idSet.has(previewChainId(preview)));
  }, [allPreviews, artifactPreviewIds]);

  const [artifactPanelOpen, setArtifactPanelOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ARTIFACT_OPEN_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);

  useEffect(() => {
    setActiveArtifactPreviewIds([]);
    setSelectedArtifactId(null);
    seenArtifactGroupKeyRef.current = '';
  }, [chat.conversationId]);

  // Auto-open the latest preview group. The panel shows the active group instead
  // of accumulating every historical preview tab in the conversation.
  useEffect(() => {
    if (!latestPreviewGroup) return;
    if (!latestPreviewGroupKey || seenArtifactGroupKeyRef.current === latestPreviewGroupKey) return;
    seenArtifactGroupKeyRef.current = latestPreviewGroupKey;

    const trigger = pickPreviewForGroup(allPreviews, latestPreviewGroup.previewIds);
    setActiveArtifactPreviewIds(latestPreviewGroup.previewIds);
    if (trigger) {
      setSelectedArtifactId(trigger.preview_id);
    }
    setArtifactPanelOpen(true);
  }, [allPreviews, latestPreviewGroup, latestPreviewGroupKey]);

  // A card that expires (a newer card replaced it) gives way to the pending card of its group.
  useEffect(() => {
    if (!selectedArtifactId) return;
    if (allPreviews.find((preview) => preview.preview_id === selectedArtifactId)?.status !== 'expired') return;
    const group = previewGroups.find((item) => item.previewIds.includes(selectedArtifactId));
    const next = group ? pickPreviewForGroup(allPreviews, group.previewIds) : null;
    if (next?.status === 'pending') setSelectedArtifactId(next.preview_id);
  }, [allPreviews, previewGroups, selectedArtifactId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ARTIFACT_OPEN_STORAGE_KEY, artifactPanelOpen ? '1' : '0');
    } catch {
      // ignore quota / privacy errors
    }
  }, [artifactPanelOpen]);

  const toggleArtifactPanel = useCallback(() => {
    setArtifactPanelOpen((prev) => !prev);
  }, []);

  const openArtifactPanel = useCallback((previewId: string) => {
    const shown = allPreviews.find((preview) => preview.preview_id === previewId);
    const chain = shown ? previewChainId(shown) : previewId;
    const group = previewGroups.find((item) => item.previewIds.includes(chain));
    setActiveArtifactPreviewIds(group?.previewIds ?? [chain]);
    setSelectedArtifactId(previewId);
    setArtifactPanelOpen(true);
  }, [allPreviews, previewGroups]);

  // A choice on an import card answers a new card: it takes the place of the previous one, chosen if that one was.
  const handleReplacePreview = useCallback((previous: AiMutationPreview, next: AiMutationPreview) => {
    chat.replacePreview(next);
    setSelectedArtifactId((current) => (current === previous.preview_id ? next.preview_id : current));
  }, [chat.replacePreview]);

  const handleArtifactApprove = useCallback((previewId: string) => {
    void chat.sendMessage(`[APPROVE:${previewId}]`);
  }, [chat.sendMessage]);

  const handleArtifactReject = useCallback((previewId: string) => {
    void chat.sendMessage(`[REJECT:${previewId}]`);
  }, [chat.sendMessage]);

  const handleArtifactApproveMany = useCallback((previewIds: string[]) => {
    if (previewIds.length === 0) return;
    void chat.sendMessage(`[APPROVE_SELECTED:${previewIds.join(',')}]`);
  }, [chat.sendMessage]);

  const handleArtifactRejectMany = useCallback((previewIds: string[]) => {
    if (previewIds.length === 0) return;
    void chat.sendMessage(`[REJECT_SELECTED:${previewIds.join(',')}]`);
  }, [chat.sendMessage]);

  // Auto-focus input when AI finishes responding
  const wasStreamingRef = useRef(false);
  useEffect(() => {
    if (wasStreamingRef.current && !chat.isStreaming) {
      inputRef.current?.focus();
    }
    wasStreamingRef.current = chat.isStreaming;
  }, [chat.isStreaming]);

  const handleSelect = useCallback(
    (id: string) => {
      chat.loadConversation(id);
      if (overlaySidebar) setSidebarOpen(false);
    },
    [chat.loadConversation, overlaySidebar],
  );

  const handleNew = useCallback(() => {
    chat.newConversation();
    if (overlaySidebar) setSidebarOpen(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [chat.newConversation, overlaySidebar]);

  const handleSend = useCallback(
    async (text: string) => {
      const sent = await chat.sendMessage(text);
      // A refused attachment: the typed text goes back to the composer with the attachments.
      if (!sent) inputRef.current?.setText(text);
      queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
    },
    [chat.sendMessage, queryClient],
  );

  const awaitsConsent = chatAwaitsIncludedModelConfirmation(aiCapabilities.data);
  // An import refused elsewhere gave its file: attached here, with the request to send, once the
  // composer is on screen (the included model may have to be accepted first).
  useEffect(() => {
    if (awaitsConsent) return;
    const handed = takeHandedFile();
    if (!handed) return;
    chat.addPendingFiles([handed.file]);
    inputRef.current?.setText(handed.text);
  }, [awaitsConsent, chat.addPendingFiles]);

  const handleSuggestion = useCallback(
    (text: string) => {
      if (text.includes('@')) {
        inputRef.current?.setText(text);
        return;
      }
      void handleSend(text);
    },
    [handleSend],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const conversations = queryClient.getQueryData<ChatConversation[]>(['ai-conversations']);
      const storedTitle = conversations?.find((conversation) => conversation.id === id)?.title ?? '';
      const name = conversationNameInText(storedTitle) || t('conversationList.untitled');
      const confirmed = await dialogs.confirm({
        title: t('conversationList.deleteConfirmTitle', { name }),
        message: t('conversationList.deleteConfirmMessage'),
        confirmLabel: t('conversationList.delete'),
        intent: 'danger',
      });
      if (!confirmed) return;
      if (id === chat.conversationId) {
        chat.newConversation();
      }
      queryClient.setQueryData<ChatConversation[]>(
        ['ai-conversations'],
        (old) => old?.filter((c) => c.id !== id),
      );
      try {
        await aiConversationsApi.remove(id);
      } catch {
        queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
      }
    },
    [chat.conversationId, chat.newConversation, dialogs, queryClient, t],
  );

  const handleEditMessage = useCallback((messageId: string) => {
    // Inline edit: just flip the message into edit mode. The bubble renders an inline
    // editor; we do NOT prefill the composer below (that flow surprised users in early
    // testing because the highlighted message looked editable even though it wasn't).
    chat.startEdit(messageId);
  }, [chat.startEdit]);

  const handleSubmitEdit = useCallback((_messageId: string, newText: string) => {
    // sendMessage reads chat.editingMessageId set by startEdit and forwards it to the
    // backend as truncate_from_message_id, so this single call covers the whole edit.
    void chat.sendMessage(newText);
  }, [chat.sendMessage]);

  const handleCancelEdit = useCallback(() => {
    chat.cancelEdit();
  }, [chat.cancelEdit]);

  const handleRegenerateMessage = useCallback((messageId: string) => {
    void chat.regenerate(messageId);
  }, [chat.regenerate]);

  // The included model waits for its acceptance (a new trial, Plaid off too): the page opens as
  // usual, the acceptance box in place of the composer; ticking it also turns Plaid on. Turned off
  // by an administrator once the model is accepted: the page says so.
  const chatOff = !awaitsConsent && chatTurnedOffByAdmin(aiCapabilities.data);
  if (!config.features.aiChat || chatOff) {
    const administersAssistant = aiCapabilities.data?.surfaces.settings.available === true;
    return (
      <>
        <PageHeader title={t('workspace.title')} />
        <Alert severity="warning" sx={{ maxWidth: 600 }}>
          {t('workspace.messages.disabled')}
          {chatOff ? (
            <>
              {' '}
              {administersAssistant ? (
                <Link component={RouterLink} to="/admin/ai" underline="hover">
                  {t('workspace.messages.tenantDisabledAdminLink')}
                </Link>
              ) : (
                t('workspace.messages.tenantDisabledAskAdmin')
              )}
            </>
          ) : null}
        </Alert>
      </>
    );
  }

  const limitReachedHelper = builtinLimitReached ? (
    <Typography variant="body2" color="error.main" sx={{ fontSize: 12 }}>
      {t('usageIndicator.limitReachedCta')}{' '}
      {config.features.aiSettings ? (
        <Link component={RouterLink} to="/admin/ai" underline="hover">
          {t('usageIndicator.openSettings')}
        </Link>
      ) : null}
    </Typography>
  ) : null;

  const errorAlert = chat.error ? (
    <Alert severity="error" sx={{ mb: 1 }} onClose={() => {}}>
      {chat.error}
    </Alert>
  ) : null;

  const composer = awaitsConsent ? <PlaidConsent /> : (
    <ChatInput
      ref={inputRef}
      onSend={handleSend}
      disabled={chat.isStreaming || builtinLimitReached}
      autoFocus={isEmpty}
      helperText={limitReachedHelper}
      pendingAttachments={chat.pendingAttachments}
      onAddFiles={chat.addPendingFiles}
      onRemoveAttachment={chat.removePendingAttachment}
      attachmentLimit={MAX_PENDING_ATTACHMENTS}
      isStreaming={chat.isStreaming}
      onStop={chat.cancelStream}
    />
  );

  const conversationList = (
    <ChatConversationList
      activeId={chat.conversationId}
      onSelect={handleSelect}
      onNew={handleNew}
      onDelete={handleDelete}
      // Before the acceptance the server refuses the list: nothing to ask for yet.
      enabled={!!aiCapabilities.data && !awaitsConsent}
    />
  );

  return (
    // Fills the app's page scroller exactly (Layout bounds it to the viewport), trial banner
    // included, so the chat never scrolls the page.
    <Box sx={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      {/* The conversations: beside the chat, or over it on a narrow screen */}
      {overlaySidebar ? (
        <Drawer
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          PaperProps={{ sx: { width: SIDEBAR_WIDTH, bgcolor: 'kanap.bg.page', pt: { xs: 7, sm: 8 } } }}
        >
          {conversationList}
        </Drawer>
      ) : sidebarOpen && (
        <Box
          sx={(theme) => ({
            width: SIDEBAR_WIDTH,
            minWidth: SIDEBAR_WIDTH,
            borderRight: `1px solid ${theme.palette.kanap.border.default}`,
            bgcolor: theme.palette.kanap.bg.page,
            display: 'flex',
            flexDirection: 'column',
          })}
        >
          {conversationList}
        </Box>
      )}

      {/* Main chat area */}
      <Stack sx={{ flex: 1, minWidth: 0, height: '100%', position: 'relative' }}>
        {/* Toolbar */}
        <Stack direction="row" alignItems="center" sx={{ px: 1, py: 0.5, flexShrink: 0 }}>
          <IconButton
            size="small"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label={t(sidebarOpen ? 'workspace.hideConversations' : 'workspace.showConversations')}
            aria-expanded={sidebarOpen}
            sx={{ color: 'kanap.text.secondary' }}
          >
            <MenuIcon />
          </IconButton>
        </Stack>

        {isEmpty ? (
          /* ── Welcome screen: centered empty state + input ── */
          // On a low window the suggestions scroll and the input stays whole under them: attaching a
          // file never pushes its buttons out of the page. The auto margins centre both while they
          // fit. The acceptance box, taller than the input, scrolls with the suggestions.
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              overflow: awaitsConsent ? 'auto' : 'visible',
              px: { xs: 2, sm: 3 },
              pb: { xs: 2, sm: 6 },
            }}
          >
            <Box
              sx={{
                width: '100%',
                maxWidth: CONTENT_MAX_WIDTH,
                my: 'auto',
                minHeight: 0,
                flexShrink: awaitsConsent ? 0 : 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <Box data-testid="chat-welcome-suggestions" sx={{ minHeight: 0, overflowY: awaitsConsent ? 'visible' : 'auto' }}>
                <ChatEmptyState
                  onSuggestion={handleSuggestion}
                  disabled={chat.isStreaming || builtinLimitReached || awaitsConsent}
                />
              </Box>
              <Stack spacing={1} sx={{ flexShrink: 0 }}>
                <BuiltinUsageIndicator usage={chat.builtinUsage} />
                {errorAlert}
                {composer}
              </Stack>
            </Box>
          </Box>
        ) : (
          /* ── Active conversation: messages + bottom input ── */
          <>
            <Box
              ref={scrollRef}
              sx={{
                flex: 1,
                overflow: 'auto',
                minHeight: 0,
                '&::-webkit-scrollbar': { width: 4 },
                '&::-webkit-scrollbar-thumb': { bgcolor: 'action.disabled', borderRadius: 2 },
                '&::-webkit-scrollbar-track': { bgcolor: 'transparent' },
                scrollbarWidth: 'thin',
                scrollbarColor: 'auto transparent',
              }}
            >
              <Box ref={contentRef} sx={{ width: '100%', maxWidth: CONTENT_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 } }}>
                <ChatMessageList
                  messages={chat.messages}
                  previews={chat.previews}
                  disabled={chat.isStreaming}
                  onSend={handleSend}
                  onOpenArtifact={openArtifactPanel}
                  onReplacePreview={handleReplacePreview}
                  selectedArtifactId={artifactPanelOpen ? selectedArtifactId : null}
                  onEdit={handleEditMessage}
                  onSubmitEdit={handleSubmitEdit}
                  onCancelEdit={handleCancelEdit}
                  onRegenerate={handleRegenerateMessage}
                  editingMessageId={chat.editingMessageId}
                />
              </Box>
            </Box>

            {errorAlert && (
              <Box sx={{ width: '100%', maxWidth: CONTENT_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 }, flexShrink: 0 }}>
                {errorAlert}
              </Box>
            )}

            <Box
              sx={{
                flexShrink: 0,
                pt: 1,
                pb: 2,
              }}
            >
              <Box sx={{ width: '100%', maxWidth: CONTENT_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 } }}>
                <Stack spacing={0.75}>
                  <Stack direction="row" justifyContent="flex-end" alignItems="center" sx={{ minHeight: 18 }}>
                    <BuiltinUsageIndicator usage={chat.builtinUsage} />
                  </Stack>
                  {composer}
                  {showTokenUsage && chat.conversationUsage && (
                    <Box sx={{ pt: 0.25 }}>
                      <TokenUsageBar usage={chat.conversationUsage} lastRequestUsage={chat.lastRequestUsage} />
                    </Box>
                  )}
                </Stack>
              </Box>
            </Box>
          </>
        )}
      </Stack>

      <ArtifactPanel
        previews={artifactPreviews}
        selectedId={selectedArtifactId}
        open={artifactPanelOpen}
        disabled={chat.isStreaming || builtinLimitReached}
        onToggle={toggleArtifactPanel}
        onSelect={openArtifactPanel}
        onApprove={handleArtifactApprove}
        onReject={handleArtifactReject}
        onApproveMany={handleArtifactApproveMany}
        onRejectMany={handleArtifactRejectMany}
        onReplace={handleReplacePreview}
      />
    </Box>
  );
}
