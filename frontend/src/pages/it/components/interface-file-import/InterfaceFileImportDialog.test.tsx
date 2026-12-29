import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import frCommon from '../../../../locales/fr/common.json';
import frErrors from '../../../../locales/fr/errors.json';
import frIt from '../../../../locales/fr/it.json';

// The real French strings: the dialog and its report read in the interface language.
const instance = i18next.createInstance();
void instance.init({
  lng: 'fr',
  resources: { fr: { common: frCommon, errors: frErrors, it: frIt } },
  defaultNS: 'common',
  interpolation: { escapeValue: false },
});
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: (ns?: string | string[]) => ({
    t: instance.getFixedT('fr', Array.isArray(ns) ? ns[0] : ns),
    i18n: { language: 'fr', resolvedLanguage: 'fr' },
  }),
}));
const post = vi.hoisted(() => vi.fn());
vi.mock('../../../../api/client', () => ({ api: { post } }));
const get = vi.hoisted(() => vi.fn());
vi.mock('../../../../api', () => ({ default: { get } }));
const downloadBlob = vi.hoisted(() => vi.fn());
vi.mock('../../../../utils/downloadBlob', async (original) => ({ ...(await original<object>()), downloadBlob }));

import InterfaceFileImportDialog from './InterfaceFileImportDialog';

// The server's answers, as `POST /interface-files/import` gives them.
const FINGERPRINT = '0f3c2a9b8d7e6f5a4b3c2d1e0f9a8b7c';
const OTHER_FINGERPRINT = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const LEG = '7d9e2f4a-1b3c-4d5e-8f6a-9b0c1d2e3f4a';
const report = (over: Record<string, unknown> = {}) => ({
  ok: true, dryRun: true, total: 3, inserted: 1, updated: 1, unchanged: 1, errors: [], warnings: [], matched: [],
  notices: { dates: null, amounts: null }, gaps: [], requires_confirmation: false, fingerprint: FINGERPRINT, ...over,
});
const refusal = (status: number, data: unknown) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
const gaps = [
  { row: 2, code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', operation: 'create_instance',
    environments: [{ source_environment: 'prod', target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true }] },
];

const onClose = vi.fn();
const onImported = vi.fn();
let queryClient = new QueryClient();
const dialog = (shown = true) => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider theme={createAppTheme('light')}>
      <InterfaceFileImportDialog open={shown} onClose={onClose} onImported={onImported} />
    </ThemeProvider>
  </QueryClientProvider>
);
function open() {
  return render(dialog());
}
function pick(name = 'interfaces.csv', size?: number) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['row_type,ref\n'], name, { type: 'text/csv' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(input, { target: { files: [file] } });
}
const sent = (call: number) => {
  const [url, form, config] = post.mock.calls[call] as [string, FormData, { params: Record<string, unknown> }];
  return { url, file: form.get('file'), fingerprint: form.get('fingerprint'), params: config.params };
};
const loadButton = () => screen.getByRole('button', { name: /^(Charger|Confirmer et charger)$/ });
const deferred = () => {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise((ok, ko) => { resolve = ok; reject = ko; });
  return { promise, resolve, reject };
};
/** Neither an id nor a code reaches the screen. */
const noIdNorCode = () => {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  expect(text).not.toMatch(/[A-Z]+_[A-Z_]{3,}/);
};

describe('InterfaceFileImportDialog', () => {
  beforeEach(() => {
    post.mockReset();
    queryClient = new QueryClient();
    onClose.mockReset();
    onImported.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    get.mockReset();
    downloadBlob.mockReset();
  });

  it('offers the template and the example, and says a failed download in the dialog', async () => {
    open();
    const blob = new Blob(['x']);
    get.mockResolvedValueOnce({ data: blob, headers: { 'content-disposition': 'attachment; filename="interfaces_template.csv"' } });
    fireEvent.click(screen.getByRole('button', { name: frCommon.csv.downloadTemplate }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(blob, 'interfaces_template.csv'));
    expect(get).toHaveBeenLastCalledWith('/interface-files/export', { params: { scope: 'template', language: 'fr' }, responseType: 'blob' });
    get.mockResolvedValueOnce({ data: blob, headers: { 'content-disposition': 'attachment; filename="interfaces-exemple.xlsx"' } });
    fireEvent.click(screen.getByRole('button', { name: frCommon.csv.downloadExample }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(blob, 'interfaces-exemple.xlsx'));
    expect(get).toHaveBeenLastCalledWith('/import-examples/interfaces', { params: { language: 'fr' }, responseType: 'blob' });
    get.mockRejectedValueOnce(new Error('network'));
    fireEvent.click(screen.getByRole('button', { name: frCommon.csv.downloadTemplate }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
  afterEach(() => vi.restoreAllMocks());

  it('checks the file as soon as it is chosen, and never reads a running check as a clean one', async () => {
    const check = deferred();
    post.mockReturnValueOnce(check.promise);
    open();
    expect(loadButton()).toBeDisabled();
    pick();
    expect(sent(0)).toMatchObject({ url: '/interface-files/import', fingerprint: null, params: { file_version: 'auto', dryRun: true, language: 'fr' } });
    expect((sent(0).file as File).name).toBe('interfaces.csv');
    expect(screen.getByRole('status')).toHaveTextContent('Vérification du fichier');
    expect(screen.queryByText(/Validation réussie/)).toBeNull();
    expect(loadButton()).toBeDisabled();
    await act(async () => { check.resolve(report()); });
    expect(screen.getByText('Validation réussie. Prêt à importer 3 lignes.')).toBeInTheDocument();
    expect(screen.getByText('1 à insérer')).toBeInTheDocument();
    expect(screen.getByText('1 à mettre à jour')).toBeInTheDocument();
    expect(screen.getByText('1 inchangée')).toBeInTheDocument();
    expect(loadButton()).toBeEnabled();
  });

  it('lists ten refused rows with their total, the warnings and the sheet read, and keeps the load off', async () => {
    const errors = Array.from({ length: 12 }, (_, index) => ({
      row: index + 2, column: 'source_application', code: 'INTERFACE_FILE_VALUE_INVALID', message: `Write an application by its reference (APP-n): "x${index}".`,
      params: { column: 'source_application', value: `x${index}` },
    }));
    post.mockResolvedValueOnce(report({ ok: false, errors, notices: { dates: null, amounts: null, firstSheetOnly: 'Interfaces' },
      warnings: [{ row: 15, column: 'instance', code: 'INTERFACE_FILE_INSTANCE_CREATED', message: 'An instance of INT-4 in qa will be created for this usage.', params: { interface: 'INT-4', environment: 'qa' } }] }));
    open();
    pick();
    expect(await screen.findByText('Erreurs (12)')).toBeInTheDocument();
    expect(screen.getByText(/Écrivez l'application par sa référence \(APP-4\) : « x0 » n'en est pas une\./)).toBeInTheDocument();
    expect(screen.queryByText(/« x10 »/)).toBeNull();
    expect(screen.getByText('…et 2 erreurs supplémentaires')).toBeInTheDocument();
    expect(screen.getByText(/Une instance de INT-4 en QA sera créée pour cette ligne\./)).toBeInTheDocument();
    expect(screen.getByText('Seule la première feuille, Interfaces, a été lue.')).toBeInTheDocument();
    expect(loadButton()).toBeDisabled();
    expect(screen.queryByText(/Write an application|will be created/)).toBeNull();
  });

  it('shows the gaps with their row and reach, and the load carries their confirmation and the fingerprint of the check shown', async () => {
    post.mockResolvedValueOnce(report({ gaps, requires_confirmation: true }));
    open();
    pick();
    const list = (await screen.findByText('À confirmer')).parentElement as HTMLElement;
    expect(within(list).getByText(/Cette ligne sort de l'environnement de son instance : Prod → Prod\./)).toHaveTextContent(/^Ligne 2 :/);
    expect(screen.queryByRole('checkbox')).toBeNull();
    post.mockResolvedValueOnce(report({ dryRun: false }));
    fireEvent.click(loadButton());
    expect(loadButton()).toHaveTextContent('Confirmer et charger');
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(sent(1)).toMatchObject({ fingerprint: FINGERPRINT, params: { file_version: 'auto', dryRun: false, language: 'fr' } });
    noIdNorCode();
  });

  it('replaces the check with the new one a 409 brings, says the data changed, and asks for the load again', async () => {
    post.mockResolvedValueOnce(report());
    open();
    pick();
    await screen.findByText(/Validation réussie/);
    post.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This file needs a confirmation on its check.',
      preview: report({ gaps: [gaps[0]], requires_confirmation: true, fingerprint: OTHER_FINGERPRINT }) }));
    fireEvent.click(loadButton());
    expect(await screen.findByText('Les interfaces ont changé depuis la vérification. Relisez ce nouveau compte rendu, puis chargez de nouveau.')).toBeInTheDocument();
    expect(screen.getByText(/Ligne 2 :/)).toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
    expect(loadButton()).toHaveTextContent('Confirmer et charger');
    post.mockResolvedValueOnce(report({ dryRun: false }));
    fireEvent.click(loadButton());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(sent(2).fingerprint).toBe(OTHER_FINGERPRINT);
    expect(screen.queryByText(/needs a confirmation/)).toBeNull();
  });

  it('checks the file again by itself, once, on a 409 without a new check', async () => {
    post.mockResolvedValueOnce(report());
    open();
    pick();
    await screen.findByText(/Validation réussie/);
    post.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the check. Check the file again.' }));
    post.mockResolvedValueOnce(report({ updated: 2, unchanged: 0, fingerprint: OTHER_FINGERPRINT }));
    fireEvent.click(loadButton());
    expect(await screen.findByText('2 à mettre à jour')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(3);
    expect([sent(1).params.dryRun, sent(2).params.dryRun, sent(2).fingerprint]).toEqual([false, true, null]);
    expect(screen.getByText(/Les interfaces ont changé depuis la vérification/)).toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
    post.mockResolvedValueOnce(report({ dryRun: false }));
    fireEvent.click(loadButton());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(4));
    expect(sent(3).fingerprint).toBe(OTHER_FINGERPRINT);
    expect(screen.queryByText(/Check the file/)).toBeNull();
  });

  it('checks again once only when the interfaces keep changing during the check', async () => {
    const moving = () => refusal(409, { code: 'retry', message: 'The interfaces changed meanwhile. Check the file again.' });
    post.mockRejectedValueOnce(moving()).mockRejectedValueOnce(moving()).mockRejectedValueOnce(moving());
    open();
    pick();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(2);
    expect(loadButton()).toBeDisabled();
    expect(screen.queryByText(/changed meanwhile|Check the file/)).toBeNull();
    expect(screen.queryByText(/Validation réussie/)).toBeNull();
  });

  it('shows the rows of a load refused with its report', async () => {
    post.mockResolvedValueOnce(report());
    open();
    pick();
    await screen.findByText(/Validation réussie/);
    post.mockRejectedValueOnce(refusal(400, report({ ok: false, dryRun: false, fingerprint: FINGERPRINT,
      errors: [{ row: 3, column: 'environment', code: 'INTERFACE_FILE_ATTACHMENT_CHANGED', message: 'environment cannot change through the file: use the interface screen.', params: { column: 'environment', value: 'qa' } }] })));
    fireEvent.click(loadButton());
    expect(await screen.findByText(/L'environnement d'une instance enregistrée ne change pas par le fichier/)).toBeInTheDocument();
    expect(loadButton()).toBeDisabled();
    expect(onImported).not.toHaveBeenCalled();
  });

  it('words each refused request in French, never in the server\'s English', async () => {
    const cases: Array<[Error, string]> = [
      [refusal(413, { code: 'INTERFACE_FILE_TOO_HEAVY', message: 'This file is larger than 10 MB. Split it into several files.', params: { max_mb: 10 } }),
        'Ce fichier dépasse 10 Mo : répartissez-le en plusieurs fichiers.'],
      [refusal(400, { code: 'INTERFACE_FILE_TOO_MANY_INTERFACES', message: 'A file changes 100 interfaces at most: split it.', params: { max: 100, count: 101 } }),
        'Ce fichier crée ou change 101 interfaces, 100 au plus : répartissez-le en plusieurs fichiers.'],
      [refusal(400, { code: 'INTERFACE_FILE_TOO_MANY_ROWS', message: 'This file has more than 20,000 rows. Split it into several files.', params: { max: 20000 } }),
        'Ce fichier a plus de 20 000 lignes : répartissez-le en plusieurs fichiers.'],
      [refusal(400, { code: 'INTERFACE_FILE_MISSING', message: 'Choose a file to import.' }), 'Choisissez un fichier à importer.'],
      [refusal(400, { code: 'CSV_FILE_EMPTY', message: 'The file is empty.' }), 'Le fichier est vide.'],
      [refusal(400, { statusCode: 400, message: 'The separator could not be read from the header.', error: 'Bad Request' }), 'Le fichier n\'a pas pu être importé.'],
      [refusal(403, { code: 'MODULE_RIGHT_REQUIRED', message: 'Applications member required', params: { resource: 'applications', level: 'member' } }), 'Il vous manque le droit'],
      // The proxy's pages and a lost answer have no code: the dialog's sentences, never axios's English.
      [refusal(413, '<html><body>413 Request Entity Too Large</body></html>'), 'Ce fichier dépasse 10 Mo : répartissez-le en plusieurs fichiers.'],
      [refusal(502, '<html><body>502 Bad Gateway</body></html>'), 'Le fichier n\'a pas pu être importé.'],
      [Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }), 'Le fichier n\'a pas pu être importé.'],
    ];
    open();
    for (const [error, sentence] of cases) {
      post.mockRejectedValueOnce(error);
      pick();
      expect(await screen.findByText((text) => text.replace(/\s/g, ' ').startsWith(sentence.replace(/\s/g, ' ')))).toBeInTheDocument();
      expect(screen.queryByText(/Split it|Choose a file|is empty|separator|required|Request failed|Network Error|Entity|Gateway/)).toBeNull();
      expect(loadButton()).toBeDisabled();
    }
  });

  it('says what the load wrote, without the warnings of the check, and reloads the list and the interface pages', async () => {
    const created = { row: 3, column: 'instance', code: 'INTERFACE_FILE_INSTANCE_CREATED', message: 'An instance of INT-4 in qa will be created for this usage.',
      params: { interface: 'INT-4', environment: 'qa' } };
    post.mockResolvedValueOnce(report({ warnings: [created] }));
    open();
    pick();
    expect(await screen.findByText(/sera créée pour cette ligne/)).toBeInTheDocument();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    post.mockResolvedValueOnce(report({ dryRun: false, inserted: 2, updated: 1, unchanged: 0, warnings: [created] }));
    fireEvent.click(loadButton());
    expect(await screen.findByText('Importation terminée avec succès.')).toBeInTheDocument();
    expect(screen.getByText('2 créées')).toBeInTheDocument();
    expect(screen.queryByText(/sera créée/)).toBeNull();
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(invalidate.mock.calls.map(([filters]) => (filters as { queryKey: unknown[] }).queryKey)).toEqual([
      ['interface-links'], ['interface-instances'], ['interface-map'], ['interface-map-focus'],
    ]);
    expect(screen.queryByRole('button', { name: /^(Charger|Confirmer et charger)$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('refuses Escape, Cancel and the cross during a load, and closes during a check', async () => {
    post.mockResolvedValueOnce(report());
    open();
    pick();
    await screen.findByText(/Validation réussie/);
    const load = deferred();
    post.mockReturnValueOnce(load.promise);
    fireEvent.click(loadButton());
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fermer la boîte de dialogue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fermer la boîte de dialogue' }));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { load.resolve(report({ dryRun: false })); });
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape while the file is being checked, and opens again on an empty dialog', async () => {
    const check = deferred();
    post.mockReturnValueOnce(check.promise);
    const view = open();
    pick();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.rerender(dialog(false));
    view.rerender(dialog(true));
    await act(async () => { check.resolve(report()); });
    expect(screen.queryByText('Vérification du fichier')).toBeNull();
    expect(screen.queryByText(/Validation réussie/)).toBeNull();
    expect(screen.queryByText('interfaces.csv')).toBeNull();
  });

  it('refuses a file heavier than the server reads before sending it', () => {
    open();
    pick('big.csv', 10 * 1024 * 1024 + 1);
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('Ce fichier dépasse 10 Mo : répartissez-le en plusieurs fichiers.')).toBeInTheDocument();
    expect(loadButton()).toBeDisabled();
  });

  it('says a load without an answer may have been written', async () => {
    for (const lost of [Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }), refusal(504, '<html>504 Gateway Time-out</html>'),
      refusal(500, { statusCode: 500, message: 'Internal server error' })]) {
      post.mockResolvedValueOnce(report());
      const view = open();
      pick();
      await screen.findByText(/Validation réussie/);
      post.mockRejectedValueOnce(lost);
      fireEvent.click(loadButton());
      expect(await screen.findByText('Le chargement n\'a pas reçu de réponse et a pu être écrit. Vérifiez la liste avant d\'importer de nouveau le fichier.')).toBeInTheDocument();
      expect(screen.queryByText(/Network|Gateway|Internal/)).toBeNull();
      expect(onImported).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it('opens the file picker from the keyboard, without submitting the dialog', () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    open();
    const zone = screen.getByRole('button', { name: /Glissez-déposez un CSV ici/ });
    expect(zone).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyDown(zone, { key: ' ' });
    expect(click).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps the check of the last file chosen, whatever the earlier one answers', async () => {
    const first = deferred();
    post.mockReturnValueOnce(first.promise).mockResolvedValueOnce(report({ total: 7 }));
    open();
    pick('first.csv');
    pick('second.csv');
    expect(await screen.findByText('Validation réussie. Prêt à importer 7 lignes.')).toBeInTheDocument();
    await act(async () => { first.reject(refusal(400, { code: 'CSV_FILE_EMPTY', message: 'The file is empty.' })); });
    expect(screen.queryByText('Le fichier est vide.')).toBeNull();
    expect(screen.getByText('Validation réussie. Prêt à importer 7 lignes.')).toBeInTheDocument();
    expect(loadButton()).toBeEnabled();
  });

  it('sends one load for a double click', async () => {
    post.mockResolvedValueOnce(report());
    open();
    pick();
    await screen.findByText(/Validation réussie/);
    const load = deferred();
    post.mockReturnValueOnce(load.promise);
    const button = loadButton();
    act(() => { button.click(); button.click(); });
    await act(async () => { load.resolve(report({ dryRun: false })); });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('names the instance of each gap, by its attachment and its name when it has one', async () => {
    const outside = { code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', operation: 'create_binding',
      environments: [{ source_environment: 'prod', target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true }] };
    post.mockResolvedValueOnce(report({ requires_confirmation: true, gaps: [
      { ...outside, row: 2, instance: { name: 'North', environment: 'qa' } },
      { ...outside, row: 3, instance: { name: null, environment: 'qa' } },
    ] }));
    open();
    pick();
    const list = (await screen.findByText('À confirmer')).parentElement as HTMLElement;
    expect(within(list).getByText(/sort de l'environnement de son instance : Prod → Prod\. Instance : QA · North\.$/)).toHaveTextContent(/^Ligne 2 :/);
    expect(within(list).getByText(/sort de l'environnement de son instance : Prod → Prod\. Instance : QA\.$/)).toHaveTextContent(/^Ligne 3 :/);
  });

  it('words an instance that disagrees with its row, and each environment pair once', async () => {
    post.mockResolvedValueOnce(report({ ok: false, requires_confirmation: true, errors: [
      { row: 2, column: 'interface', code: 'INTERFACE_FILE_REF_MISMATCH', message: 'interface cannot change through the file: use the interface screen.', params: { column: 'interface', value: 'INT-9' } },
      { row: 3, column: 'environment', code: 'INTERFACE_FILE_REF_MISMATCH', message: 'environment cannot change through the file: use the interface screen.', params: { column: 'environment', value: 'qa' } },
    ], gaps: [{ row: 4, code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', operation: 'create_instance', environments: [
      { source_environment: 'prod', target_environment: 'qa', cross_environment: true, outside_interface_instance_environment: true },
      { source_environment: 'prod', target_environment: 'qa', cross_environment: true, outside_interface_instance_environment: true },
      { source_environment: null, target_environment: 'prod', cross_environment: null, outside_interface_instance_environment: true },
    ] }] }));
    open();
    pick();
    expect(await screen.findByText(/L'instance que nomme cette ligne appartient à une autre interface : corrigez la colonne interface/)).toBeInTheDocument();
    expect(screen.getByText(/L'instance que nomme cette ligne est dans un autre environnement : corrigez la colonne environment/)).toBeInTheDocument();
    expect(screen.getByText(/sort de l'environnement de son instance : Prod → QA, Prod\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/→ Prod/)).toBeNull();
  });

  it('words a refusal without a sentence of its own generically, and the rules of the interfaces as file rows, without id nor code', async () => {
    post.mockResolvedValueOnce(report({ ok: false, errors: [
      { row: 2, code: 'INTERFACE_SOMETHING_NEW', message: 'Something the server says in English.', params: {} },
      { row: 3, message: 'A refusal without a code.', params: {} },
      { row: 5, column: 'connection', code: 'INTERFACE_FILE_NOT_FOUND', message: `"${LEG}" was not found.`, params: { column: 'connection', value: LEG } },
      { row: 6, column: 'leg_type', code: 'INTERFACE_FILE_AMBIGUOUS', message: 'The interface has two flows of one type: name this usage on the interface screen.',
        params: { column: 'leg_type', value: 'load', candidates: `${LEG}, ${LEG}` } },
    ] }));
    open();
    pick();
    expect(await screen.findAllByText(/Cette ligne est refusée par une règle des interfaces\./)).toHaveLength(2);
    expect(screen.getByText(/L'enregistrement de la colonne connection est introuvable : vérifiez sa valeur\./)).toBeInTheDocument();
    expect(screen.getByText(/L'interface a deux flux de ce type : réglez cette ligne sur la fiche de l'interface\./)).toBeInTheDocument();
    expect(screen.queryByText(/English|without a code|was not found/)).toBeNull();
    noIdNorCode();
  });
});
