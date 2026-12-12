import { deploymentLabelText, type DeploymentDesignation } from '../app-instances/deployment-designation';
import type { DeploymentLabel } from '../app-instances/deployment-label';

/**
 * How the assistant and the MCP server name a deployment: its id, environment, name, the companies
 * it serves (the whole list), whether it is shared, and its label as text. Since an environment may
 * hold several deployments of an application (one per set of companies served, or told apart by a
 * name), the environment alone no longer designates one.
 *
 * The companies are read with the right on companies, as an application's companies
 * (`RIGHT_GATED_FIELDS`): without it they are null, `shared` too, and the read names the field in
 * `fields_withheld`; never an empty list, which would say "shared".
 */

/** A shared deployment, in plain words: it serves every company of its application, those added later too. */
export const AI_SHARED_DEPLOYMENT = 'all companies of the application';

export const AI_DEPLOYMENT_COMPANIES_WITHHELD = {
  field: 'deployments.companies',
  reason: 'The companies a deployment serves are read with the right on companies (Master data, reader level), and this person does not have it. '
    + 'Tell them the companies of the deployments are not available to them, and never report a deployment as shared or as serving no company.',
};

/** The label as the assistant writes it: "prod · Armor SA", "prod · Group · all companies of the application", "prod · Group" or "prod" alone. */
export function aiDeploymentLabel(label: DeploymentLabel, readsCompanies: boolean): string {
  if (readsCompanies || label.alone) return deploymentLabelText(label, label.environment, AI_SHARED_DEPLOYMENT);
  return [label.environment, label.name].filter(Boolean).join(' · ');
}

/** A deployment as the assistant reads it, companies by name (a list). */
export function aiDeployment(designation: DeploymentDesignation, readsCompanies: boolean) {
  return {
    deployment_id: designation.id,
    environment: designation.environment,
    name: designation.name,
    companies: readsCompanies ? designation.companies.map((company) => company.name) : null,
    shared: readsCompanies ? designation.shared : null,
    label: aiDeploymentLabel(designation, readsCompanies),
  };
}

/** The same, flat (the entity context's metadata holds scalars): the companies joined, `AI_SHARED_DEPLOYMENT` for a shared one. */
export function aiDeploymentMetadata(designation: DeploymentDesignation, readsCompanies: boolean): Record<string, string | boolean | null> {
  const read = aiDeployment(designation, readsCompanies);
  return {
    ...read,
    companies: read.companies === null ? null : designation.shared ? AI_SHARED_DEPLOYMENT : read.companies.join(', '),
  };
}

/** "Shared" in the words of a card, in the person's language. */
export const AI_SHARED_DEPLOYMENT_WORDS: Readonly<Record<'en' | 'fr' | 'de' | 'es', string>> = {
  en: AI_SHARED_DEPLOYMENT,
  fr: 'toutes les sociétés de l\'application',
  de: 'alle Unternehmen der Anwendung',
  es: 'todas las empresas de la aplicación',
};

/**
 * The pieces of a deployment's label as a card keeps them: its companies by name (null when the
 * person does not read the companies), shared, and alone in its environment.
 */
export type AiDeploymentCardPieces = { environment: string; name: string | null; companies: string[] | null; shared: boolean; alone: boolean };

/**
 * A deployment's label on a card, in the person's language: its environment's name and its name when
 * it has one; when the environment holds several, its companies too (the whole list), or the words
 * of a shared one. A name entered is always read. `environmentName`: the environment as the language
 * names it.
 */
export function aiDeploymentCardLabel(pieces: AiDeploymentCardPieces, environmentName: string, language: 'en' | 'fr' | 'de' | 'es'): string {
  if (pieces.alone) return [environmentName, pieces.name].filter(Boolean).join(' · ');
  return [environmentName, pieces.name, aiDeploymentCardCompanies(pieces, language)].filter(Boolean).join(' · ');
}

/** A deployment's companies on a card: their names, the words of a shared one, null when withheld. */
export function aiDeploymentCardCompanies(pieces: AiDeploymentCardPieces, language: 'en' | 'fr' | 'de' | 'es'): string | null {
  if (pieces.companies === null) return null;
  return pieces.shared ? AI_SHARED_DEPLOYMENT_WORDS[language] : pieces.companies.join(', ');
}
