import type { CsvLanguage } from '../../common/csv-sheet/types';
import type { ReportCell, ReportColumn, ReportExport } from '../../common/report-export';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import { moduleRightRequired } from '../../auth/module-right-required';

export const ROADMAP_OCCUPATION_EXPORT_LABELS = {
  en: {
    contributorsSheet: 'Contributors', teamsSheet: 'Teams', team: 'Team', contributor: 'Contributor',
    noTeam: 'No team', capacity: 'Days per week', average: 'Average', simulation: 'Simulation',
    parallel: 'Simultaneous projects per person', pause: 'Allow pauses', business: 'Count business effort',
    excluded: 'Excluded projects', yes: 'Yes', no: 'No',
  },
  fr: {
    contributorsSheet: 'Contributeurs', teamsSheet: 'Équipes', team: 'Équipe', contributor: 'Contributeur',
    noTeam: 'Sans équipe', capacity: 'Jours par semaine', average: 'Moyenne', simulation: 'Simulation',
    parallel: 'Projets simultanés par personne', pause: 'Autoriser la mise en pause', business: 'Compter la charge métier',
    excluded: 'Projets retirés', yes: 'Oui', no: 'Non',
  },
  de: {
    contributorsSheet: 'Mitwirkende', teamsSheet: 'Teams', team: 'Team', contributor: 'Mitwirkende',
    noTeam: 'Ohne Team', capacity: 'Tage pro Woche', average: 'Durchschnitt', simulation: 'Simulation',
    parallel: 'Gleichzeitige Projekte pro Person', pause: 'Pausen erlauben', business: 'Fachlichen Aufwand berücksichtigen',
    excluded: 'Ausgeschlossene Projekte', yes: 'Ja', no: 'Nein',
  },
  es: {
    contributorsSheet: 'Colaboradores', teamsSheet: 'Equipos', team: 'Equipo', contributor: 'Colaborador',
    noTeam: 'Sin equipo', capacity: 'Días por semana', average: 'Media', simulation: 'Simulación',
    parallel: 'Proyectos simultáneos por persona', pause: 'Permitir pausas', business: 'Contar el esfuerzo de negocio',
    excluded: 'Proyectos excluidos', yes: 'Sí', no: 'No',
  },
} as const;

type Load = { capacity: number; days: number[] };
type Member = Load & { name: string };
type Team = Load & { members: Member[] };

/** Both tables use the same weeks and capacity as the roadmap. A team's percentage is
 * its total effort over its total capacity, including people with no planned work. */
type Workload = Pick<PlanningRoadmapResponse, 'launch' | 'readsPersons' | 'settings' | 'persons' | 'teams' | 'capacity' | 'weeks' | 'excludedProjectIds'>;

export function roadmapOccupationExport(roadmap: Workload, language: CsvLanguage): ReportExport {
  if (!roadmap.readsPersons) throw moduleRightRequired('portfolio_reports', 'reader', 'You cannot read individual workloads.');
  const labels = ROADMAP_OCCUPATION_EXPORT_LABELS[language];
  const { weeks, settings } = roadmap;
  const empty = (): Load => ({ capacity: 0, days: weeks.map(() => 0) });
  const teams = new Map<string | null, Team>();
  const people = new Map(roadmap.persons.map(p => [p.id, p]));
  const members = new Map<string, { member: Member; team: Team }>();
  for (const { who, daysPerWeek } of roadmap.capacity) {
    if (!who.personId) continue;
    const person = people.get(who.personId);
    const name = [person?.firstName, person?.lastName].filter(Boolean).join(' ') || person?.ref || '';
    const team = teams.get(who.teamId) ?? { ...empty(), members: [] as Member[] };
    const member = { ...empty(), capacity: daysPerWeek, name };
    team.members.push(member);
    team.capacity += daysPerWeek;
    teams.set(who.teamId, team);
    members.set(who.personId, { member, team });
  }
  weeks.forEach((week, i) => {
    for (const { who, days } of week.load) {
      const row = who.personId && members.get(who.personId);
      if (!row) continue;
      row.member.days[i] += days;
      row.team.days[i] += days;
    }
  });

  const columns: ReportColumn[] = [
    { header: labels.capacity, kind: 'number', decimals: 2 },
    ...weeks.map((week): ReportColumn => ({ header: week.monday, kind: 'percent' })),
    { header: labels.average, kind: 'percent' },
  ];
  const cells = ({ capacity, days }: Load): ReportCell[] => {
    const share = (value: number): ReportCell => capacity > 0 ? { kind: 'percent', value: value / capacity } : null;
    return [
      { kind: 'number', value: capacity, decimals: 2 },
      ...days.map(share),
      days.length ? share(days.reduce((a, b) => a + b, 0) / days.length) : null,
    ];
  };
  const contributorRows: ReportCell[][] = [];
  const teamRows: ReportCell[][] = [];
  const collator = new Intl.Collator(language);
  for (const { id, name } of [...roadmap.teams, { id: null, name: labels.noTeam }]) {
    const team = teams.get(id);
    if (!team || (id === null && !team.days.some(d => d > 0))) continue;
    teamRows.push([name, ...cells(team)]);
    for (const member of team.members.sort((a, b) => collator.compare(a.name, b.name))) {
      contributorRows.push([name, member.name, ...cells(member)]);
    }
  }
  const teamColumn: ReportColumn = { header: labels.team, kind: 'text' };
  return {
    fileBase: 'roadmap-occupation',
    limited: false,
    tables: [
      {
        key: 'contributors', sheet: labels.contributorsSheet, rows: contributorRows,
        columns: [teamColumn, { header: labels.contributor, kind: 'text' }, ...columns],
      },
      { key: 'teams', sheet: labels.teamsSheet, rows: teamRows, columns: [teamColumn, ...columns] },
    ],
    parameters: [
      [labels.simulation, roadmap.launch === 'propose' ? labels.yes : labels.no],
      [labels.parallel, String(settings.maxParallel)],
      [labels.pause, settings.allowPause ? labels.yes : labels.no],
      [labels.business, settings.countBusinessEffort ? labels.yes : labels.no],
      [labels.excluded, String(roadmap.excludedProjectIds?.length ?? 0)],
    ],
  };
}
