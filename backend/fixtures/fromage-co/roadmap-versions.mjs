// The versions of the roadmap the Fromage & Co data set holds, validated by the runner
// (setup-tenant.mjs) through the API: a first one with three projects at a time for a person, then
// the one in force, with two. Both keep the starting order of the projects.

const VERSION_SETTINGS = [{ maxParallel: 3 }, { maxParallel: 2 }];

/**
 * Validates the two versions when the tenant holds none. True when it did: validating a version
 * writes its dates on every project, the two ends promised earlier included, so the runner puts
 * those back.
 */
export async function ensureRoadmapVersions({ apiGet, apiPost, ok }) {
  const { versions } = await apiGet('/portfolio/planning/roadmap/versions');
  if (versions.length) return false;
  let basedOnVersion = null;
  for (const settings of VERSION_SETTINGS) {
    const roadmap = await apiPost('/portfolio/planning/roadmap/propose', { settings });
    const validated = await apiPost('/portfolio/planning/roadmap/validate', {
      settings,
      proposal: roadmap.projects.map(({ id, start, end }) => ({ projectId: id, start, end })),
      basedOnVersion,
      weekZero: roadmap.weekZero,
    });
    basedOnVersion = validated.version.number;
  }
  ok(`Roadmap versions validated (${VERSION_SETTINGS.length})`);
  return true;
}
