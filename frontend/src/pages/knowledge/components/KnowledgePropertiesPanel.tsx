import React from 'react';
import { Autocomplete, Box, Button, Divider, IconButton, Link as MLink, MenuItem, Stack, TextField } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthContext';
import { PropertyGroup, PropertyRow } from '../../../components/design';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { drawerAutocompleteListboxSx, drawerMenuItemSx, drawerSelectSx, longFormSurfaceFieldSx } from '../../../theme/formSx';
import { knowledgeFolderName, localizeKnowledgeFolderTree } from '../../../utils/knowledgeNames';
import { KNOWLEDGE_STATUS_COLORS } from '../../../utils/statusColors';
import DotLabel from './DotLabel';
import { flattenFolders } from './folderTree';
import KnowledgeReviewGroup, { type ReviewDecision } from './KnowledgeReviewGroup';
import {
  contributorLabel,
  useKnowledgeClassificationOptions,
  useKnowledgeContributorOptions,
  useKnowledgeDocumentTypes,
  useKnowledgeFolderTree,
  useKnowledgeRelationOptions,
  type ClassificationRow,
  type ContributorAssignments,
  type KnowledgeContributorOption,
  type RelationKey,
  type RelationOption,
  type RelationSelections,
} from './knowledgeChoices';

// The long-form surface of the page, at the size of the panel's fields.
const summaryFieldSx = {
  '& .MuiInputBase-root': { minHeight: 0, px: '10px', py: '8px' },
  '& .MuiInputBase-input': { fontSize: '13px !important', lineHeight: '1.5 !important' },
} as const;

const STATUS_OPTIONS = ['draft', 'published', 'archived', 'obsolete'];

const EMPTY_CLASSIFICATION_ROW: ClassificationRow = { category_id: '', stream_id: null };

/** The reference the server puts before the name of a linked record ("PRJ-3 - ...", "INC-1 · ..."). */
const REFERENCED_NAME = /^((?:PRJ|REQ|T|INC)-\d+) [-·] (.+)$/;

type PropertiesForm = {
  summary: string;
  status: string;
  folder_id: string | null;
  document_type_id: string | null;
  template_document_id: string | null;
  template_document_title: string;
};

type Props = {
  doc: any;
  form: PropertiesForm;
  onChange: (field: string, value: any) => void;
  isCreate: boolean;
  /** The fields may be changed: the person holds the document's lock. Otherwise they read as values. */
  canEdit: boolean;
  libraryId: string | null;
  currentUserId: string | null;
  contributorAssignments: ContributorAssignments;
  onContributorAssignmentsChange: (next: ContributorAssignments) => void;
  classificationRows: ClassificationRow[];
  onClassificationRowsChange: (rows: ClassificationRow[]) => void;
  relationSelections: RelationSelections;
  /** The families the person reads, as the document returned them: only these show. */
  relationKeys: RelationKey[];
  onRelationSelectionsChange: (key: RelationKey, values: RelationOption[]) => void;
  activities: any[];
  decision: ReviewDecision;
  /** A link of the panel leaves the page: the page saves first when the document is being written. */
  onFollowLink: (event: React.MouseEvent, to: string) => void;
};

/** A property as it reads; "None" when it holds nothing. */
function PropertyValue({ children }: { children?: React.ReactNode }) {
  const { t } = useTranslation(['knowledge']);
  const empty = !children;
  return (
    <Box sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line', color: empty ? 'kanap.text.tertiary' : 'kanap.text.primary' }}>
      {empty ? t('shared.none') : children}
    </Box>
  );
}

/** The selector of one family of linked records. Its options load once it opens. */
function RelationField({ family, value, onChange }: {
  family: RelationKey;
  value: RelationOption[];
  onChange: (key: RelationKey, values: RelationOption[]) => void;
}) {
  const { t } = useTranslation(['knowledge']);
  const [opened, setOpened] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const options = useKnowledgeRelationOptions(family, search, opened);
  const label = t(`sidebar.relations.labels.${family}`);
  const searchLabel = t('sidebar.relations.search', { value: family });
  return (
    <PropertyRow label={label}>
      <MultiChoiceField
        size="small"
        options={[...options, ...value.filter((entry) => !options.some((option) => option.id === entry.id))]}
        value={value.map((entry) => options.find((option) => option.id === entry.id) ?? entry)}
        onChange={(values) => onChange(family, values)}
        onInputChange={(_, text) => setSearch(text)}
        onOpen={() => setOpened(true)}
        isOptionEqualToValue={(option, entry) => option.id === entry.id}
        getOptionLabel={(option) => option.label}
        placeholder={searchLabel}
        searchPlaceholder={searchLabel}
        ariaLabel={label}
      />
    </PropertyRow>
  );
}

/** The linked records as they read: one line each, all families together. */
function LinkedRecords({ relationKeys, relationSelections }: Pick<Props, 'relationKeys' | 'relationSelections'>) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexDirection: 'column', gap: '5px' }}>
      {relationKeys.flatMap((key) => relationSelections[key].map((entry) => {
        const [, reference, referencedName] = REFERENCED_NAME.exec(entry.label) ?? [];
        const name = referencedName ?? entry.label;
        return (
          <Box component="li" key={`${key}:${entry.id}`} sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
            {reference && (
              <Box component="span" sx={{ flexShrink: 0, fontFamily: MONO_FONT_FAMILY, fontSize: 11, color: 'kanap.text.tertiary' }}>{reference}</Box>
            )}
            <TextTooltip cutOnly title={name} sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {name}
            </TextTooltip>
          </Box>
        );
      }))}
    </Box>
  );
}

/**
 * The properties of a document, in its page's panel. The page's shell mounts it only while the
 * panel is open, so the choices of its fields are read here: a closed panel asks for none.
 */
const KnowledgePropertiesPanel = React.memo(function KnowledgePropertiesPanel({
  doc,
  form,
  onChange,
  isCreate,
  canEdit,
  libraryId,
  currentUserId,
  contributorAssignments,
  onContributorAssignmentsChange,
  classificationRows,
  onClassificationRowsChange,
  relationSelections,
  relationKeys,
  onRelationSelectionsChange,
  activities,
  decision,
  onFollowLink,
}: Props) {
  const { t } = useTranslation(['knowledge', 'common']);
  const { hasLevel } = useAuth();
  const mayManage = !isCreate && hasLevel('knowledge', 'member');
  const { data: folderTree } = useKnowledgeFolderTree(libraryId, canEdit);
  const { data: documentTypes = [] } = useKnowledgeDocumentTypes(canEdit);
  const contributorOptions = useKnowledgeContributorOptions(mayManage);
  const { data: classificationOptions } = useKnowledgeClassificationOptions(mayManage);

  const managed = !!doc?.is_managed_integrated_document;
  /** What the record that manages the document decides, whoever writes it. */
  const canEditFiling = canEdit && !managed;
  const managedHint = (key: string) => (managed ? t(`sidebar.tooltips.${key}`) : undefined);

  // Type and folder
  const typeOptions = documentTypes.filter((row) => row.is_active || row.id === form.document_type_id);
  const folderOptions = React.useMemo(
    () => flattenFolders(localizeKnowledgeFolderTree(t, folderTree?.items)),
    [folderTree?.items, t],
  );
  const templateRef = doc?.template_document_item_number ? `DOC-${doc.template_document_item_number}` : form.template_document_id;

  // Contributors
  const people = React.useMemo(() => {
    const out = [...contributorOptions];
    const seen = new Set(out.map((row) => row.id));
    for (const row of Array.isArray(doc?.contributors) ? doc.contributors : []) {
      const id = String(row?.user_id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, email: String(row?.email || ''), label: String(row?.user_name || id) });
    }
    const ownIndex = out.findIndex((row) => row.id === currentUserId);
    if (ownIndex > 0) out.unshift(...out.splice(ownIndex, 1));
    return out;
  }, [contributorOptions, currentUserId, doc?.contributors]);
  const personOf = (id: string | null) => people.find((row) => row.id === id) ?? null;
  const peopleOf = (ids: string[]) => ids.map(personOf).filter((row): row is KnowledgeContributorOption => !!row);
  const personOption = (option: KnowledgeContributorOption) => (
    <div style={{ fontWeight: 500 }}>
      {option.id === currentUserId ? `${contributorLabel(option)} ${t('common:selects.meSuffix')}` : contributorLabel(option)}
    </div>
  );
  const isMeFirst = (option: KnowledgeContributorOption) => option.id === currentUserId && people.length > 1;
  const owner = personOf(contributorAssignments.owner_user_id);
  const roles = [
    { key: 'authors', field: 'author_user_ids' },
    { key: 'reviewers', field: 'reviewer_user_ids' },
    { key: 'approvers', field: 'approver_user_ids' },
  ] as const;
  // Read only, a role nobody holds stays out.
  const shownRoles = isCreate ? [] : roles.filter((role) => canEdit || contributorAssignments[role.field].length > 0);

  // Classification
  const categories = (classificationOptions?.categories || []).filter((row) => row.is_active !== false);
  const streams = (classificationOptions?.streams || []).filter((row) => row.is_active !== false);
  const editedRows = classificationRows.length > 0 ? classificationRows : [EMPTY_CLASSIFICATION_ROW];
  const updateRow = (index: number, next: ClassificationRow) => onClassificationRowsChange(
    editedRows.map((row, i) => (i === index ? next : row)),
  );
  const classificationLabel = (row: ClassificationRow) => {
    const stored = (doc?.classifications || []).find((entry: any) => entry.category_id === row.category_id && (entry.stream_id || null) === row.stream_id);
    const category = classificationOptions?.categories.find((entry) => entry.id === row.category_id)?.name || stored?.category_name || t('shared.unknown');
    const stream = classificationOptions?.streams.find((entry) => entry.id === row.stream_id)?.name || stored?.stream_name;
    return stream ? `${category} / ${stream}` : category;
  };

  // A family the person cannot read is absent from `relationKeys`: an empty list never says "none".
  const hasLinkedRecords = relationKeys.some((key) => relationSelections[key].length > 0);
  const showsReview = !!doc?.workflow?.is_active || !!doc?.latest_approved_workflow;

  return (
    <>
      <PropertyGroup>
        <PropertyRow label={t('sidebar.fields.status')} hint={managedHint('managedStatus')}>
          {canEditFiling ? (
            <TextField
              select
              variant="standard"
              value={form.status || 'draft'}
              onChange={(e) => onChange('status', e.target.value)}
              fullWidth
              sx={drawerSelectSx}
            >
              {form.status === 'in_review' && (
                <MenuItem value="in_review" sx={drawerMenuItemSx}>{t('statuses.in_review')}</MenuItem>
              )}
              {STATUS_OPTIONS.map((value) => (
                <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{t(`statuses.${value}`)}</MenuItem>
              ))}
            </TextField>
          ) : (
            <DotLabel color={KNOWLEDGE_STATUS_COLORS[form.status]} label={t(`statuses.${form.status || 'draft'}`)} />
          )}
        </PropertyRow>
        <PropertyRow label={t('sidebar.fields.type')} hint={managedHint('managedType')}>
          {canEditFiling && typeOptions.length > 0 ? (
            <TextField
              select
              variant="standard"
              value={form.document_type_id || ''}
              onChange={(e) => onChange('document_type_id', e.target.value || null)}
              fullWidth
              sx={drawerSelectSx}
            >
              {typeOptions.map((option) => (
                <MenuItem
                  key={option.id}
                  value={option.id}
                  disabled={!option.is_active && option.id !== form.document_type_id}
                  sx={drawerMenuItemSx}
                >
                  {option.name}
                  {option.is_default ? ` (${t('sidebar.values.default')})` : ''}
                  {!option.is_active ? ` (${t('sidebar.values.inactive')})` : ''}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <PropertyValue>{doc?.document_type_name || t('shared.document')}</PropertyValue>
          )}
        </PropertyRow>
        <PropertyRow label={t('sidebar.fields.folder')} hint={managedHint('managedFolder')}>
          {canEditFiling ? (
            <TextField
              select
              variant="standard"
              value={form.folder_id || ''}
              onChange={(e) => onChange('folder_id', e.target.value || null)}
              fullWidth
              sx={drawerSelectSx}
              // The empty option carries the label of the state (Unfiled): MUI shows the chosen option's
              // label only for a filled value, so without this the field reads blank (as ContributorPropertiesDrawer does).
              SelectProps={{ displayEmpty: true }}
            >
              <MenuItem value="" sx={drawerMenuItemSx}>{t('shared.unfiled')}</MenuItem>
              {/* The folder list arrives after the record, and a record can hold a folder the list no longer
                  names: a hidden, disabled item keeps the value in range without touching the screen, as LevelSelect does. */}
              {form.folder_id && !folderOptions.some((folder) => folder.id === form.folder_id) && (
                <MenuItem value={form.folder_id} disabled sx={{ display: 'none' }} />
              )}
              {folderOptions.map((folder) => (
                <MenuItem key={folder.id} value={folder.id} sx={drawerMenuItemSx}>
                  {`${'  '.repeat(folder.depth)}${folder.name}`}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <PropertyValue>
              {form.folder_id
                ? knowledgeFolderName(t, { name: doc?.folder_name, system_key: doc?.folder_system_key })
                : t('shared.unfiled')}
            </PropertyValue>
          )}
        </PropertyRow>
        {form.template_document_title && templateRef && (
          <PropertyRow label={t('sidebar.fields.basedOnTemplate')} hint={managedHint('managedTemplate')}>
            <PropertyValue>
              <MLink component={Link} to={`/knowledge/${templateRef}`} onClick={(event: React.MouseEvent) => onFollowLink(event, `/knowledge/${templateRef}`)} underline="hover">
                {form.template_document_title}
              </MLink>
            </PropertyValue>
          </PropertyRow>
        )}
      </PropertyGroup>

      <PropertyGroup>
        {!isCreate && (
          <PropertyRow label={t('sidebar.contributors.fields.owner')}>
            {canEdit ? (
              <Autocomplete
                size="small"
                options={people}
                disableClearable
                // Controlled from the first render: an owner found once the options
                // arrive (a document just created) shows, where `undefined` would not.
                value={owner as KnowledgeContributorOption}
                onChange={(_, value) => onContributorAssignmentsChange({ ...contributorAssignments, owner_user_id: value?.id || null })}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                getOptionLabel={contributorLabel}
                renderOption={(props, option) => {
                  // React wants the key passed on its own, not spread with the other props.
                  const { key, ...optionProps } = props as typeof props & { key: React.Key };
                  return (
                    <React.Fragment key={option.id}>
                      <li {...optionProps}>{personOption(option)}</li>
                      {isMeFirst(option) && <Divider sx={{ borderColor: 'kanap.border.soft' }} />}
                    </React.Fragment>
                  );
                }}
                ListboxProps={{ sx: drawerAutocompleteListboxSx }}
                renderInput={(params) => (
                  <TextField {...params} variant="standard" placeholder={t('sidebar.contributors.placeholders.owner')} />
                )}
              />
            ) : (
              <PropertyValue>{owner && contributorLabel(owner)}</PropertyValue>
            )}
          </PropertyRow>
        )}
        <PropertyRow label={t('sidebar.fields.summary')}>
          {canEdit ? (
            <TextField
              variant="standard"
              value={form.summary || ''}
              onChange={(e) => onChange('summary', e.target.value)}
              multiline
              minRows={2}
              maxRows={4}
              fullWidth
              placeholder={t('sidebar.fields.summary')}
              sx={[longFormSurfaceFieldSx, summaryFieldSx]}
            />
          ) : (
            <PropertyValue>{form.summary}</PropertyValue>
          )}
        </PropertyRow>
      </PropertyGroup>

      {shownRoles.length > 0 && (
        <PropertyGroup>
          {shownRoles.map(({ key, field }) => (
            <PropertyRow key={key} label={t(`sidebar.contributors.fields.${key}`)}>
              {canEdit ? (
                <MultiChoiceField<KnowledgeContributorOption>
                  size="small"
                  options={people}
                  value={peopleOf(contributorAssignments[field])}
                  onChange={(values) => onContributorAssignmentsChange({ ...contributorAssignments, [field]: values.map((row) => row.id) })}
                  isOptionEqualToValue={(option, value) => option.id === value.id}
                  getOptionLabel={contributorLabel}
                  renderOption={personOption}
                  separatorAfter={isMeFirst}
                  placeholder={t(`sidebar.contributors.placeholders.${key}`)}
                  ariaLabel={t(`sidebar.contributors.fields.${key}`)}
                />
              ) : (
                <PropertyValue>{peopleOf(contributorAssignments[field]).map(contributorLabel).join('\n')}</PropertyValue>
              )}
            </PropertyRow>
          ))}
        </PropertyGroup>
      )}

      {!isCreate && (
        <PropertyGroup>
          {canEdit ? (
            <>
              {editedRows.map((row, index) => {
                const streamOptions = streams.filter((stream) => stream.category_id === row.category_id);
                return (
                  <React.Fragment key={`${index}-${row.category_id}`}>
                    <Stack direction="row" spacing={0.5} alignItems="flex-end">
                      <PropertyRow label={t('sidebar.classification.fields.category')} sx={{ flex: 1, minWidth: 0 }}>
                        <TextField
                          select
                          variant="standard"
                          value={row.category_id}
                          onChange={(e) => updateRow(index, { category_id: e.target.value, stream_id: null })}
                          fullWidth
                          sx={drawerSelectSx}
                        >
                          <MenuItem value="" sx={drawerMenuItemSx}>{t('sidebar.classification.values.select')}</MenuItem>
                          {/* The categories arrive after the record, and a category deactivated after it was
                              assigned leaves the list: a hidden, disabled item keeps the value in range without
                              touching the screen and without making it selectable again, as LevelSelect does. */}
                          {row.category_id && !categories.some((category) => category.id === row.category_id) && (
                            <MenuItem value={row.category_id} disabled sx={{ display: 'none' }} />
                          )}
                          {categories.map((category) => (
                            <MenuItem key={category.id} value={category.id} sx={drawerMenuItemSx}>{category.name}</MenuItem>
                          ))}
                        </TextField>
                      </PropertyRow>
                      {classificationRows.length > 0 && (
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={t('common:buttons.delete')}
                          onClick={() => onClassificationRowsChange(classificationRows.filter((_, i) => i !== index))}
                          sx={{ mb: '6px' }}
                        >
                          <DeleteIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                    </Stack>
                    {row.category_id && streamOptions.length > 0 && (
                      <PropertyRow label={t('sidebar.classification.fields.stream')}>
                        <TextField
                          select
                          variant="standard"
                          value={row.stream_id || ''}
                          onChange={(e) => updateRow(index, { ...row, stream_id: e.target.value || null })}
                          fullWidth
                          sx={drawerSelectSx}
                          // None is the state the row holds when it names no stream, not a gap: the
                          // closed field shows the option's label like the folder field does.
                          SelectProps={{ displayEmpty: true }}
                        >
                          <MenuItem value="" sx={drawerMenuItemSx}>{t('shared.none')}</MenuItem>
                          {streamOptions.map((stream) => (
                            <MenuItem key={stream.id} value={stream.id} sx={drawerMenuItemSx}>{stream.name}</MenuItem>
                          ))}
                        </TextField>
                      </PropertyRow>
                    )}
                  </React.Fragment>
                );
              })}
              {classificationRows.length > 0 && (
                <Button
                  size="small"
                  variant="action"
                  startIcon={<AddIcon />}
                  onClick={() => onClassificationRowsChange([...classificationRows, { ...EMPTY_CLASSIFICATION_ROW }])}
                  disabled={classificationRows.some((row) => !row.category_id)}
                  sx={{ my: '5px' }}
                >
                  {t('common:buttons.add')}
                </Button>
              )}
            </>
          ) : (
            <PropertyRow label={t('sidebar.sections.classification')}>
              <PropertyValue>{classificationRows.map(classificationLabel).join('\n')}</PropertyValue>
            </PropertyRow>
          )}
        </PropertyGroup>
      )}

      {!isCreate && canEditFiling && relationKeys.length > 0 && (
        <PropertyGroup>
          {relationKeys.map((key) => (
            <RelationField key={key} family={key} value={relationSelections[key]} onChange={onRelationSelectionsChange} />
          ))}
        </PropertyGroup>
      )}
      {!isCreate && !canEditFiling && hasLinkedRecords && (
        <PropertyGroup>
          <PropertyRow label={t('sidebar.sections.linkedRecords')} hint={managedHint('managedRelations')}>
            <LinkedRecords relationKeys={relationKeys} relationSelections={relationSelections} />
          </PropertyRow>
        </PropertyGroup>
      )}

      {showsReview && (
        <KnowledgeReviewGroup
          workflow={doc.workflow}
          latestApprovedWorkflow={doc.latest_approved_workflow}
          activities={activities}
          currentUserId={currentUserId}
          decision={decision}
          hint={managedHint('managedWorkflow')}
        />
      )}
    </>
  );
});

export default KnowledgePropertiesPanel;
