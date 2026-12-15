import { Controller, Get } from '@nestjs/common';
import { discoveryCallConfig } from '../discovery-call/discovery-call.config';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { Features } from './features';
import { APP_VERSION } from './version';
const SUPPORTED_LOCALES = ['en', 'fr', 'de', 'es'] as const;

@Controller('config')
export class ConfigController {
  @Get('public')
  getPublicConfig() {
    return {
      deploymentMode: Features.DEPLOYMENT_MODE,
      features: {
        billing: Features.STRIPE_BILLING,
        sso: Features.ENTRA_SSO,
        email: Features.EMAIL_ENABLED,
        aiChat: Features.AI_CHAT_ENABLED,
        aiMcp: Features.AI_MCP_ENABLED,
        aiSettings: Features.AI_SETTINGS_ENABLED,
        aiWebSearch: Features.AI_WEB_SEARCH_READY,
        builtinAiProvider: !Features.SINGLE_TENANT,
        // Sample data (Administration > Sample data, home banner): cloud workspaces only.
        sampleData: !Features.SINGLE_TENANT,
        // Living catalog of technologies (endoflife.date): on by default in the cloud, off by default on-premise.
        technologyCatalogSync: Features.TECHNOLOGY_CATALOG_SYNC_ENABLED,
        // Vulnerabilities (NVD feed): on by default in the cloud, off by default on-premise.
        vulnerabilityFeed: Features.VULNERABILITY_FEED_ENABLED,
        // CVE.org names (directory and suggestions). Off when the list or the vulnerability feed is off.
        cveNames: cveListEnabled(),
        // Data imports accept an Excel workbook (.xlsx) as well as a CSV file (IMPORT_XLSX, on by default).
        importXlsx: Features.IMPORT_XLSX,
        // The interface model being built (INTERFACE_TARGET_MODEL, off by default): no screen reads it yet.
        interfaceTargetModel: Features.INTERFACE_TARGET_MODEL,
      },
      // The "Book a discovery call" button of trial workspaces: empty values hide it, always on-premise.
      discoveryCall: (({ url, fallbackEmail }) => ({ url, fallbackEmail }))(discoveryCallConfig()),
      version: APP_VERSION,
      supportedLocales: [...SUPPORTED_LOCALES],
      tenantSlug: Features.SINGLE_TENANT
        ? (process.env.DEFAULT_TENANT_SLUG || 'default').trim()
        : undefined,
    };
  }
}
