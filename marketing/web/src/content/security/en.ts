import type { SecurityContent } from './types';

const content: SecurityContent = {
  meta: {
    title: 'Security and trust',
    description: 'Where we host your data, how we monitor and back up shared Kadratis Cloud, and your options for dedicated cloud or self-hosting.',
  },
  header: {
    eyebrow: 'Security and trust',
    title: 'Where is your data hosted?',
    lead: 'We operate Kadratis Cloud for you. Your plan determines where production runs and where backups go. When you self-host, you control both.',
  },
  hosting: {
    production: 'Production',
    backups: 'Backups',
    shared: {
      title: 'Shared Kadratis Cloud',
      support: 'Standard support',
      production: 'Hetzner in Nuremberg, Germany. Workspaces share the infrastructure. The database keeps their data separate.',
      backups: 'Every night, we send an encrypted copy to OVHcloud in Paris, France.',
    },
    dedicated: {
      title: 'Dedicated Kadratis Cloud',
      support: 'Enterprise support',
      production: 'A production instance exclusively for your organization, hosted in France by default and included at no extra charge.',
      backups: 'We send encrypted backups to your own S3-compatible storage or to Hetzner in Germany, whichever you prefer.',
    },
    compare: 'Compare plans',
    contact: 'With Enterprise support, hosting on SecNumCloud-qualified infrastructure costs extra. Request a quote.',
    operations: 'How we protect shared Kadratis Cloud',
    practices: [
      {
        title: 'Daily backups',
        body: 'We encrypt the database, attachments and configuration before sending them to OVHcloud. Each copy is protected from deletion for 30 days. Hetzner also keeps the seven most recent daily server backups.',
      },
      {
        title: 'Last restore test on November 15, 2026',
        body: 'In a recovery exercise, we restored Kadratis on a new server at our second provider using the overnight backup. We checked that the application worked and the attachments were present.',
      },
      {
        title: 'External monitoring',
        body: 'Every two minutes an independent service checks that the application responds and can access the database. We also receive an alert if an expected backup is missing.',
      },
      {
        title: 'Updates and network protection',
        body: 'The operating system applies security patches automatically. We test every Kadratis release before deploying it. Cloudflare protects traffic to the application and handles TLS termination.',
      },
    ],
  },
  overview: {
    title: 'Principles',
    intro: 'The source code is public. You can review access controls and export your data wherever you run Kadratis.',
    pillars: [
      {
        title: 'Transparent by default',
        body: 'The full source is on GitHub under AGPL v3. Your security team reads it, audits it, or forks it. Nothing is hidden behind proprietary binaries.',
      },
      {
        title: 'Isolated by design',
        body: 'Row-level security in the database itself enforces tenant isolation on every query the application runs.',
      },
      {
        title: 'Exportable, always',
        body: 'Your data is yours. CSV export on the main lists, document export to PDF, DOCX and ODT. No extraction tax.',
      },
    ],
  },
  tenancy: {
    title: 'Tenant isolation',
    body:
      'Kadratis is multi-tenant at the database level. Every row in every shared table carries a `tenant_id`, and PostgreSQL Row-Level Security policies enforce the filter on every read and write. The policy is part of the database schema, so it applies to every query the application runs.',
    bullets: [
      'PostgreSQL RLS policies on every table that holds tenant data, all forced',
      '`tenant_id` filtering enforced at the database level, not just in the app',
      'The current tenant is set at the start of every database transaction, and the policies read it',
      'The application database role has no superuser or bypass rights, and the application refuses to start otherwise',
      'A table that holds tenant data without its isolation policy fails the CI tests',
      'Tenant isolation tests on every CI run',
    ],
  },
  dataProtection: {
    title: 'Data protection',
    body:
      'Standard practices, applied rigorously. Strong password hashing, encrypted secrets, hashed tokens, and HTTPS on every cloud connection.',
    bullets: [
      'Kadratis Cloud connections use HTTPS. When self-hosting, you configure TLS with your own certificates',
      'Argon2id password hashing (64 MiB memory cost) with per-user salts',
      'Secrets stored via environment, not checked into source',
      'Your own AI provider keys and integration credentials (GLPI, Netbox) encrypted at rest with AES-256-GCM',
      'MCP tokens and session refresh tokens stored hashed, and revocable',
      'Access tokens held in memory in the browser, refresh tokens in an HttpOnly cookie',
    ],
  },
  access: {
    title: 'Access control',
    body:
      'Fine-grained permissions per module, per role. Every feature gate and every entity query honours the same RBAC matrix, including Kad and MCP.',
    bullets: [
      'Reader, contributor, member and admin levels per module',
      'Workspace-level admin role separate from module admins',
      'SSO via Microsoft Entra ID or your OpenID Connect server, on both cloud and self-hosted',
      'Local password authentication with Argon2 + optional password reset flows',
      'Sign-in attempts are limited per IP address: 60 password sign-in requests and 60 Microsoft sign-in requests per minute. After 5 failed password attempts on one account from one IP address within 15 minutes, that address waits 15 minutes before it can try that account again. Behind a reverse proxy, the limits count each user\'s own IP address',
      'Session tokens are accepted only in the one signing algorithm Kadratis issues them with',
      'Kad and MCP enforce the same RBAC as the UI, no privilege escalation',
      'API tokens scoped to individual users, revocable at any time',
    ],
  },
  audit: {
    title: 'Audit trail',
    body:
      'Every meaningful change is recorded, and so are sign-ins and exports. Administrators see who changed what and when, who signed in or failed to, and who exported data.',
    bullets: [
      'Per-entity activity timeline (tasks, projects, documents, etc.)',
      'Create, update and disable actions logged with the user, the timestamp, and before and after values',
      'Role and permission changes recorded with who made them and the values before and after',
      'Sign-ins, failed sign-ins, sign-outs, refused session renewals, password resets and Microsoft sign-ins recorded with the IP address and the browser. Passwords and tokens are never written to the log',
      'Exports produced by the server recorded with who exported what',
      'Sign-in and session events kept for 365 days',
      'Administrators browse and filter the audit log in the app, and export it to CSV in one fixed format that log collection tools read as is (up to 100,000 entries per file)',
      'Changes made through Kad are logged in the same trail, with their source. Agents keep their own activity history, with the sources each agent used',
    ],
  },
  agentGovernance: {
    title: 'Agent governance',
    body:
      'Agents act under the same controls as everything else, plus limits specific to autonomous work. Every agent action is recorded and scoped to what you allowed, and you can stop an agent at any moment. Every agent starts with each type of action waiting for your approval. You choose when a type runs automatically, with the agent\'s track record (reviewed proposals, acceptance rate, days of activity) shown beside the choice.',
    bullets: [
      'Agents act only through defined operations, with no raw database or shell access',
      'Each agent scoped to the operations you allow. Who can configure agents or review their work follows the same roles as the rest of the application',
      'Every agent action recorded in the agent\'s activity history, kept 30 days by default and configurable from 7 to 90 days',
      'Answers carry the sources the agent used, so a decision can be checked',
      'Pause any agent immediately, one at a time or across the board',
      'Per-agent spend caps keep running cost bounded',
      'AI features are off by default. On the cloud, the built-in model receives no data until the workspace has accepted its provider and processing location, both named in the application. An administrator confirms them, and a new confirmation is asked if either changes. You can use your own model provider instead',
    ],
  },
  supplyChain: {
    title: 'Software supply chain',
    body:
      'Kadratis is built from public source, and the build is checked on every change. You can verify what ships.',
    bullets: [
      'The API image that runs holds the compiled application and its production dependencies only, without sources or development tools',
      'Containers run with reduced privileges: the API runs as an unprivileged user, and containers drop the Linux capabilities they do not need and cannot gain new ones',
      'The web container sends standard security headers (Content Security Policy, X-Frame-Options and others) and does not announce its nginx version',
      'Base images are pinned to a fixed digest. Updates arrive as pull requests that go through the same checks as any other change',
      'Each published version comes with a component inventory (CycloneDX) of the backend, the frontend and the website, the list of packages in the API image, and a third-party notices file',
      'The licenses of production dependencies are checked on every merge, and a dependency with a missing or unaccepted license blocks the merge',
      'CI actions are pinned to full commit hashes, and the workflow token is read-only by default',
    ],
  },
  deployment: {
    title: 'Self-hosting',
    body: 'You choose and run the infrastructure. Standard support and Enterprise support are both available for self-hosted installations.',
    bullets: [
      'The full source is public, and you run it yourself with Docker Compose or Kubernetes, from the published images or your own builds',
      'No mandatory outbound calls for core functions, so Kadratis can run without internet access',
      'You choose where it runs and how it is backed up',
      'AI features use only the model provider your administrator configures',
      'At start-up, Kadratis warns when the signing secret is short or the first administrator password is still an example value or too short',
      'The health of the API and web containers shows in the docker ps output, and Docker logs are capped at about 50 MB per container',
    ],
  },
  disclosure: {
    title: 'Responsible disclosure',
    body:
      'If you find a security issue, we want to know. Report it privately, preferably through GitHub private vulnerability reporting, or by email. Give us a reasonable window to fix, and we\'ll credit you in the advisory unless you prefer to stay anonymous.',
    emailLabel: 'security@kadratis.com',
    email: 'security@kadratis.com',
  },
  cta: {
    title: 'Questions about security?',
    body: 'We\'re happy to share architecture details and walk through a threat model with your security team.',
    primary: 'Talk to us',
    secondary: 'Self-host and audit the code',
  },
};

export default content;
