import { environmentLabel } from './applicationEnvironments';

/**
 * The pieces of a deployment's label, as every reader of the server sends them beside the
 * environment (`deployment: { name, companies, shared, alone }`). `companies` is null when the
 * person may not read companies.
 */
export type DeploymentLabelPieces = {
  environment: string;
  name?: string | null;
  companies?: Array<{ id?: string; name: string }> | null;
  shared?: boolean;
  /** The only deployment of its environment: the environment is the whole label. */
  alone?: boolean;
};

export type DeploymentLabelText = {
  /** The label as shown: at most two companies, then "+n". */
  text: string;
  /** The whole label, every company named, when `text` is shortened; else null. */
  full: string | null;
};

/** Companies shown before "+n". */
const SHOWN_COMPANIES = 2;

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The label of a deployment, the one way every screen names it: the environment alone when it is
 * the only deployment of its environment; else the environment, its name and its companies by
 * name ("Prod · Europe · Fromage & Co SA"), or "all companies" for a shared one. Beyond two
 * companies the text keeps the first two and "+n", and `full` names them all (for a tooltip).
 * `environment` replaces the environment's own name (a screen that writes it otherwise).
 */
export function deploymentLabel(
  t: Translate,
  deployment: DeploymentLabelPieces,
  environment: string = environmentLabel((key) => t(`it:${key}`), deployment.environment),
): DeploymentLabelText {
  if (deployment.alone) return { text: environment, full: null };
  const name = deployment.name?.trim() || null;
  const companies = deployment.shared
    ? null
    : [...(deployment.companies ?? [])].map((company) => company.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const join = (pieces: Array<string | null>) => pieces.filter(Boolean).join(' · ');
  if (deployment.shared) {
    return { text: join([environment, name, t('it:components.deploymentLabel.allCompanies')]), full: null };
  }
  if (!companies || companies.length <= SHOWN_COMPANIES) {
    return { text: join([environment, name, companies?.join(', ') || null]), full: null };
  }
  const shown = `${companies.slice(0, SHOWN_COMPANIES).join(', ')} +${companies.length - SHOWN_COMPANIES}`;
  return { text: join([environment, name, shown]), full: join([environment, name, companies.join(', ')]) };
}

/** The whole label as text, every company named: for a list option, a sentence, a history line. */
export function deploymentLabelFull(t: Translate, deployment: DeploymentLabelPieces, environment?: string): string {
  const label = deploymentLabel(t, deployment, environment);
  return label.full ?? label.text;
}
