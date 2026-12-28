import type { TFunction } from 'i18next';
import type { InventoryNamedTarget, InventoryServer, InventorySoftware } from '../../../api/endpoints/inventory';
import type { Answer } from './importParts';
import { K, proposedChoice, publisherName, reasonText, SET_ASIDE, yoursText } from './inventoryText';

/** The questions of a software and of a server, in plain words, with what each answer does. */

const join = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(' ');

/** "7.2.4", "1.2, 1.3 and 4 other versions", with a text that is no version said as such. */
export function versionsText(t: TFunction, row: InventorySoftware): string {
  const shown = row.versions.map(({ version }) => version).filter(Boolean).join(', ');
  const more = row.versions_total - row.versions.length;
  return [shown, more > 0 && t(`${K}versions.more`, { count: more })].filter(Boolean).join(' · ');
}

export function unreadableText(t: TFunction, row: InventorySoftware): string {
  const versions = row.versions.filter((item) => item.unreadable).map(({ version }) => version).join(', ');
  return versions && t(`${K}versions.unreadable`, { versions });
}

/** The servers a software is on: their names while they are few. */
export function serversText(t: TFunction, { servers, server_names: names = [] }: InventorySoftware): string {
  return servers > 0 && names.length === servers && servers <= 2 ? names.join(', ') : t(`${K}review.servers`, { count: servers });
}

/** Why it is asked: Kad's reason when the answer is his, what the rules saw otherwise. */
function whyOf(t: TFunction, row: InventorySoftware | InventoryServer, kadAnswers: boolean): string {
  if (row.suggested && row.decision_note) return row.decision_note;
  // "Yours to decide: the record is retired." says the reason with it.
  const saidOnce = ['target_deleted', 'asset_deleted', 'record_retired', 'refused'].includes(row.reason);
  const yours = kadAnswers && row.for_person;
  if (yours && saidOnce) return join([yoursText(t, row.reason), row.decision_note]);
  return join([reasonText(t, row), row.decision_note, yours && yoursText(t, row.reason)]);
}

export type SoftwareAnswers = { accept: () => void; link: (target: InventoryNamedTarget) => void; choose: () => void; ignore: () => void };

export function softwareQuestion(t: TFunction, row: InventorySoftware, kadAnswers: boolean, applications: boolean, does: SoftwareAnswers): { kad: boolean; ask: string; why: string; answers: Answer[] } {
  const ignore: Answer = { key: 'ignore', label: t(`${K}actions.ignore`), onClick: does.ignore };
  const kad = !!row.suggested;
  if (row.suggested === SET_ASIDE) {
    return {
      kad, ask: t(`${K}ask.ignore`), why: whyOf(t, row, kadAnswers),
      answers: [{ key: 'accept', label: t(`${K}ask.yesIgnore`), onClick: does.accept }, { key: 'choose', label: t(`${K}actions.other`), onClick: does.choose }],
    };
  }
  const choice = proposedChoice(row);
  const first = row.candidates.find((candidate) => candidate.choice === choice);
  const withheld = row.candidates_withheld > 0 && t(`${K}proposal.withheldCount`, { count: row.candidates_withheld });
  if (first) {
    return {
      kad, ask: t(`${K}ask.is`, { name: first.name }), why: join([whyOf(t, row, kadAnswers), withheld && `${withheld}.`]),
      answers: [
        { key: 'accept', label: t(`${K}ask.yes`, { name: first.name }), onClick: does.accept },
        { key: 'choose', label: t(`${K}actions.other`), onClick: does.choose },
        ignore,
      ],
    };
  }
  const editor = publisherName(row.publisher) || null;
  const known = row.reason !== 'unknown';
  return {
    kad, ask: t(`${K}ask.${known ? 'what' : 'unknown'}`),
    why: join([known && whyOf(t, row, kadAnswers), withheld && `${withheld}.`, editor && t(`${K}picker.publisher`, { name: editor })]),
    answers: [
      ...(applications ? [{ key: 'application', label: t(`${K}ask.application`), onClick: () => does.link({ kind: 'new_application', name: row.name, editor }) }] : []),
      { key: 'technology', label: t(`${K}ask.technology`), onClick: () => does.link({ kind: 'new', name: row.name, editor }) },
      { key: 'choose', label: t(`${K}ask.known`), onClick: does.choose },
      ignore,
    ],
  };
}

export type ServerAnswers = { accept: () => void; create: () => void; choose: () => void; ignore: () => void };

export function serverQuestion(t: TFunction, row: InventoryServer, kadAnswers: boolean, does: ServerAnswers): { kad: boolean; ask: string; why: string; answers: Answer[] } {
  const choice = proposedChoice(row);
  // A record another machine of the source has cannot be this one's too: the server refuses it.
  const first = row.candidates.find((candidate) => candidate.choice === choice && !candidate.taken);
  const why = join([
    whyOf(t, row, kadAnswers),
    (row.netbox === 'unknown' || row.netbox === 'missing') && t(`${K}netbox.${row.netbox}`),
    row.software > 0 && t(`${K}ask.waiting`, { count: row.software }),
  ]);
  const create: Answer = { key: 'create', label: t(`${K}proposal.newServer`), onClick: does.create };
  const ignore: Answer = { key: 'ignore', label: t(`${K}actions.ignore`), onClick: does.ignore };
  if (row.suggested === SET_ASIDE) {
    return {
      kad: true, ask: t(`${K}ask.ignore`), why,
      answers: [{ key: 'accept', label: t(`${K}ask.yesIgnore`), onClick: does.accept }, create, { key: 'choose', label: t(`${K}ask.known`), onClick: does.choose }],
    };
  }
  if (!first) return { kad: false, ask: t(`${K}ask.noRecord`), why, answers: [create, { key: 'choose', label: t(`${K}ask.known`), onClick: does.choose }, ignore] };
  const named = [first.name, first.reference && `(${first.reference})`].filter(Boolean).join(' ');
  return {
    kad: !!row.suggested, ask: t(`${K}ask.isServer`, { name: named }), why,
    answers: [
      // The record often has the name of the machine: its reference says which one it is.
      { key: 'accept', label: t(`${K}ask.yes`, { name: first.reference ?? first.name }), onClick: does.accept },
      create,
      { key: 'choose', label: t(`${K}actions.other`), onClick: does.choose },
      ignore,
    ],
  };
}

/** What the button writes on the record of a server, beside its software. */
export function updatesText(t: TFunction, updates: InventoryServer['updates']): string[] {
  const system = updates?.operating_system;
  return [
    system && (system.number
      ? t(`${K}proposal.systemNumber`, { from: system.from, numbers: system.number })
      : system.from ? `${system.from} → ${system.to}` : t(`${K}proposal.systemNew`, { to: system.to })),
    updates?.fields?.length ? t(`${K}proposal.completes`, { fields: updates.fields.map(({ field, to }) => `${t(`${K}fields.${field}`)} ${to}`).join(', ') }) : null,
  ].filter((text): text is string => !!text);
}
