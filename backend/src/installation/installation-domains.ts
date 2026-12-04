import { AI_INSTALLATION_DOMAIN } from './ai-installation-settings.domain';
import { EMAIL_INSTALLATION_DOMAIN } from './email-installation-settings.domain';
import { ENTRA_INSTALLATION_DOMAIN } from './entra-installation-settings.domain';
import { FEEDS_INSTALLATION_DOMAIN } from './feeds-installation-settings.domain';
import { InstallationDomain } from './installation-settings';
import { SECURITY_INSTALLATION_DOMAIN } from './security-installation-settings.domain';

/** Every installation settings domain: a new domain is declared in its own file and listed here. */
export const INSTALLATION_DOMAINS: readonly InstallationDomain[] = [
  AI_INSTALLATION_DOMAIN,
  EMAIL_INSTALLATION_DOMAIN,
  SECURITY_INSTALLATION_DOMAIN,
  FEEDS_INSTALLATION_DOMAIN,
  ENTRA_INSTALLATION_DOMAIN,
];

export function installationDomain(name: string): InstallationDomain | null {
  return INSTALLATION_DOMAINS.find((domain) => domain.name === name) ?? null;
}
