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
  /** The only deployment of its environment: its label leaves out its companies (never its name). */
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
 * The label of a deployment, the one way every screen names it: the environment and its name when
 * it has one ("Prod · Europe"); when the environment holds several, its companies by name too
 * ("Prod · Europe · Fromage & Co SA"), or "all companies" for a shared one. A name entered is
 * always read. Beyond two
 * companies the text keeps the first two and "+n", and `full` names them all (for a tooltip).
 * `environment` replaces the environment's own name (a screen that writes it otherwise).
 */
export function deploymentLabel(
  t: Translate,
  deployment: DeploymentLabelPieces,
  environment: string = environmentLabel((key) => t(`it:${key}`), deployment.environment),
): DeploymentLabelText {
  const name = deployment.name?.trim() || null;
  const join = (pieces: Array<string | null>) => pieces.filter(Boolean).join(' · ');
  if (deployment.alone) return { text: join([environment, name]), full: null };
  if (deployment.shared) {
    return { text: join([environment, name, t('it:components.deploymentLabel.allCompanies')]), full: null };
  }
  const companies = deploymentCompaniesText(deployment);
  return {
    text: join([environment, name, companies?.text ?? null]),
    full: companies?.full ? join([environment, name, companies.full]) : null,
  };
}

/**
 * A deployment's companies by name, sorted: at most two, then "+n", and `full` names them all when
 * the text is shortened. Null when it names none (shared) or the person may not read companies.
 */
export function deploymentCompaniesText(deployment: Pick<DeploymentLabelPieces, 'companies'>): DeploymentLabelText | null {
  const companies = [...(deployment.companies ?? [])].map((company) => company.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  if (companies.length === 0) return null;
  if (companies.length <= SHOWN_COMPANIES) return { text: companies.join(', '), full: null };
  return {
    text: `${companies.slice(0, SHOWN_COMPANIES).join(', ')} +${companies.length - SHOWN_COMPANIES}`,
    full: companies.join(', '),
  };
}

/** The whole label as text, every company named: for a list option, a sentence, a history line. */
export function deploymentLabelFull(t: Translate, deployment: DeploymentLabelPieces, environment?: string): string {
  const label = deploymentLabel(t, deployment, environment);
  return label.full ?? label.text;
}

/** The label says more than the environment: several deployments in it, or a name entered. */
export function deploymentLabelNamesMore(deployment: Pick<DeploymentLabelPieces, 'name' | 'alone'> | null | undefined): boolean {
  return !!deployment && (!deployment.alone || !!deployment.name?.trim());
}
