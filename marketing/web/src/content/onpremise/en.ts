import type { OnPremContent } from './types';

const content: OnPremContent = {
  meta: {
    title: 'Self-host Kadratis, the first-class citizen',
    description:
      'Run Kadratis on your own infrastructure, under AGPL v3. Full platform including AI agents, unlimited users, and you decide where your data goes. Deploy in minutes with Docker Compose.',
  },

  header: {
    eyebrow: 'Self-hosting · first-class citizen',
    title: 'Run Kadratis yourself.\nOwn every layer.',
    lead: 'Open source under AGPL v3. Deploy to your infrastructure, own your data, update on your cadence. The full platform, unlimited users, every feature, on your terms.',
    primaryCta: 'Deploy from GitHub',
    primaryHref: 'https://github.com/kanap-hq/kanap',
    secondaryCta: 'Read install docs',
    secondaryHref: 'https://doc.kadratis.com/on-premise/',
  },

  why: {
    eyebrow: 'Why self-host',
    title: 'Control, compliance, and no strings attached.',
    intro:
      'Self-hosting Kadratis is not a stripped-down tier. It\'s the full platform, with the full feature set, free of charge. These are the reasons teams pick it first.',
    pillars: [
      {
        title: 'Your data stays put',
        body: 'Budget figures, supplier contracts, IT landscape, everything. On your servers, in your network. No third-party data processor to trust with your governance data, except the services you choose to connect, such as an AI model provider or an email relay. The agent runtime and its actions run there too, which matters when an auditor asks.',
      },
      {
        title: 'Compliance-ready',
        body: 'Row-level security isolates tenants. Argon2 password hashing. An audit log of changes, sign-ins and exports, with a CSV export your log tools read as is. HTTPS with certificates you control. Your VPC, your backups, your SOC.',
      },
      {
        title: 'Air-gap friendly',
        body: 'Docker Compose deployment runs in restricted networks. You download the published images or build them from the public source. Once installed, they make no mandatory outbound calls for core functions.',
      },
      {
        title: 'Your cadence',
        body: 'Kadratis publishes a version about once a month. Read its release notes, test the upgrade and apply it in your change window. Pin a precise version if you need to. No forced updates, no surprise downtime.',
      },
    ],
  },

  license: {
    title: 'AGPL v3: openness without compromise',
    body:
      'Kadratis is released under the GNU Affero General Public License v3. You get every classic open source freedom: use it, read it, modify it, distribute it. The copyleft provision means anyone who runs a modified version as a service must share their changes, which is how the project stays genuinely open.',
    bullets: [
      'Use it commercially, internally, or externally, no royalty, no seat count',
      'Read and audit the full source, nothing hidden',
      'Modify and extend, the code is yours to shape',
      'Contribute back, your improvements benefit the whole community',
    ],
    linkLabel: 'Read the AGPL v3 license',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  deploy: {
    eyebrow: 'Install in minutes',
    title: 'One prompt.\nUnder twenty minutes.',
    intro:
      'A coding AI agent reads our documentation, installs every dependency, and configures the whole stack (Docker, PostgreSQL, RustFS, nginx and a TLS certificate) on a clean Ubuntu server. You paste one prompt, confirm the steps, and log in.',
    steps: [
      {
        title: 'Prepare a clean server',
        body: 'A freshly provisioned Ubuntu 26.04 LTS server (24.04 works too) with at least 4 GB of RAM, sudo access and outbound internet access during the installation. You also need the name your users will open and its certificate: Let’s Encrypt for a public name, or one from your internal authority. Install your AI coding agent on the server (Claude Code, Codex or similar).',
      },
      {
        title: 'Grant temporary passwordless sudo',
        body: 'So the agent isn\'t prompted for your password on every step. You\'ll revert this at the end.',
        code: 'echo "$USER ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/90-install-nopasswd',
      },
      {
        title: 'Paste the install prompt',
        body: 'Open your agent and paste the prompt template from our docs. Fill in the Kadratis address, your administrator email, the type of certificate and, optionally, your email transport (Resend or SMTP). The agent follows the installation example of the manual: it installs Docker, PostgreSQL and the RustFS storage, clones Kadratis into /opt/kanap on the stable branch (always the latest published version), generates the secrets, downloads the images and starts the containers. It then configures nginx and TLS and checks the result. The agent asks for confirmation before running commands.',
      },
      {
        title: 'Sign in and harden',
        body: 'Log in at your hostname with the generated admin credentials, change the password, then remove the temporary passwordless sudo entry. Done. The full install log is saved at ~/kanap-install.md.',
      },
    ],
    docsCtaLabel: 'AI-assisted install guide',
    docsHref: 'https://doc.kadratis.com/on-premise/installation-ai/',
    manualOption: {
      label: 'Prefer full control?',
      title: 'Manual install: your stack, your way.',
      body: 'Bring your own PostgreSQL, S3-compatible storage and reverse proxy. Run on any Docker-capable Linux, or on your Kubernetes cluster with our Helm chart. Slot Kadratis into the architecture you already operate, with the configuration that fits your environment. Same platform, same code, every decision in your hands.',
      ctaLabel: 'Manual install guide',
      ctaHref: 'https://doc.kadratis.com/on-premise/installation/',
    },
  },

  requirements: {
    title: 'What you\'ll need',
    intro: 'Modest requirements for a platform that runs the whole IT department.',
    items: [
      { label: 'OS', value: 'Any Linux with Docker (Ubuntu 24.04+, Debian 12+, RHEL 9+ recommended)' },
      { label: 'CPU', value: '2 vCPU minimum · 4+ recommended for 50+ users' },
      { label: 'RAM', value: '4 GB minimum · 8 GB recommended when PostgreSQL runs on the same server' },
      { label: 'Storage', value: '10 GB minimum for the platform + whatever your data grows to, plus S3-compatible object storage' },
      { label: 'Database', value: 'PostgreSQL 16+ with citext, pgcrypto, uuid-ossp, pg_trgm and unaccent (you provide it)' },
      { label: 'Network', value: 'HTTPS terminator (your choice, nginx, Traefik, cloud LB)' },
      { label: 'Outbound (optional)', value: 'FX rate APIs (World Bank, exchangerate-api.com) · LLM provider for Kad and agents · Microsoft Entra for SSO · Resend or your SMTP relay for email · Web search provider · Vulnerability and end-of-support sources, if enabled' },
    ],
  },

  operations: {
    title: 'Operating Kadratis',
    intro: 'Built to run like any other internal service.',
    items: [
      {
        title: 'Updates on your schedule',
        body: 'The stable branch always points to the latest published version. To upgrade, read the new changelog entries (those marked "Action required" first), take a backup, then pull stable and download the new images. Pin a precise version by its tag, and roll back to the previous tag with your pre-upgrade backup. Migrations run on boot, idempotent by design.',
      },
      {
        title: 'Backups with your own tools',
        body: 'Standard PostgreSQL and file storage. Back them up with the pipeline you already run.',
      },
      {
        title: 'Observability you already have',
        body: 'Containers write logs to stdout (capped at about 50 MB each) and show their health in docker ps. The API exposes a health endpoint. Point your existing stack at them (Prometheus, Loki, Datadog, whatever you already run).',
      },
      {
        title: 'Branding included',
        body: 'Upload your logo, set your primary color. The admin branding page works the same in self-hosted as in cloud.',
      },
      {
        title: 'SSO via Entra ID or OpenID Connect',
        body: 'Enterprise SSO is part of the core platform. Connect Microsoft Entra ID, or your own OpenID Connect server, such as Keycloak.',
      },
      {
        title: 'Kad and agents, your way',
        body: 'Bring your own LLM key for both Kad and your agents, OpenAI, Anthropic, Ollama, or any OpenAI-compatible endpoint. The agent runtime and its actions run inside your own deployment. The only content that leaves is what you send to the provider you chose, plus short web search queries if you turn web search on.',
      },
    ],
  },

  support: {
    title: 'Which support level fits your installation?',
    body: 'Self-hosting is free. Add support while keeping your infrastructure.',
    bullets: [
      'Standard support costs €2,490 a year excluding VAT. Get priority email support for production, a response to blocking incidents within one business day and 90 days of coverage per version.',
      'Enterprise support costs €12,490 a year excluding VAT. It includes standard installation and covers production and user acceptance testing. We start work on blocking incidents within 4 business hours, support versions for one year and write release notes for your installation.',
    ],
    ctaLabel: 'Compare support plans',
    ctaHref: '/offer',
  },

  cta: {
    title: 'Ready to self-host?',
    body: 'Clone the repo, check out the stable branch and bring up the stack in under twenty minutes. No account required, no trial countdown, just open source.',
    primary: 'Deploy from GitHub',
    secondary: 'Talk to us',
  },
};

export default content;
