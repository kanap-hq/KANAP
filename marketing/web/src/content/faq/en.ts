import type { FaqContent } from './types';

const content: FaqContent = {
  meta: {
    title: 'FAQ',
    description: 'Free software, standard and Enterprise support, pricing, trial, hosting, backups and billing for Kadratis.',
  },
  header: {
    eyebrow: 'FAQ',
    title: 'Common questions.',
    lead: 'Everything you need to know about Kadratis, licensing, pricing, hosting, Kad and agents. If you don\'t find your answer, write to us.',
  },
  groups: [
    {
      label: 'Licensing & open source',
      items: [
        {
          q: 'What license is Kadratis under?',
          a: 'Kadratis is licensed under <a href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener" target="_blank">AGPL v3</a>, a widely recognised open source license approved by the OSI. You can freely use, modify and distribute the software. The AGPL copyleft clause ensures that anyone running a modified version as a service must share their changes. This protects the community and keeps Kadratis genuinely open.',
        },
        {
          q: 'Can I use Kadratis commercially?',
          a: 'Yes. Internal use, commercial use, external SaaS, all allowed. The copyleft provision only requires you to share modifications if you run a modified version as a network service. Pure internal use does not trigger any obligation.',
        },
        {
          q: 'Can I contribute to Kadratis?',
          a: 'Yes, please. The full source is on <a href="https://github.com/kanap-hq/kanap" rel="noopener" target="_blank">GitHub</a>. Issues, pull requests and discussions are all welcome. See CONTRIBUTING.md for the guidelines.',
        },
      ],
    },
    {
      label: 'Cloud & trial',
      items: [
        {
          q: 'How does the free trial work?',
          a: "Shared Kadratis Cloud starts with a 14-day free trial, no credit card required, with every feature. You start with sample data or with an empty workspace; three guided paths walk you through the budget, the IT landscape map and projects, and Kad can help you import your data. You can also schedule a thirty-minute discovery call from your workspace.",
        },
        {
          q: 'What happens after my trial?',
          a: 'You can view and export your data for 30 days after the trial. A subscription from the Billing page reactivates your workspace. Without one, the workspace is removed from the platform after those 30 days. Backups have their own retention period.',
        },
        {
          q: "What is the discovery call?",
          a: "A thirty-minute video call, free and with no commitment, to schedule whenever you like from your trial workspace. We look at your situation, your goals and what Kadratis can bring to them.",
        },
        {
          q: 'What is the difference between cloud and self-hosted?',
          a: 'When you self-host, you manage infrastructure, updates and backups. With Kadratis Cloud, we take care of them. Shared cloud includes standard support. Enterprise support covers your own installation or includes a dedicated production instance.',
        },
        {
          q: 'Where are my data and backups stored?',
          a: 'Shared cloud runs in Germany, with encrypted backups sent to France every night. Dedicated cloud runs in France by default. Choose your own S3-compatible storage or Hetzner in Germany for encrypted dedicated cloud backups. <a href="/security#cloud">Hosting and security</a>',
        },
        {
          q: 'How can I check Kadratis Cloud availability?',
          a: 'The <a href="https://status.kadratis.com/">service status page</a> shows availability for the shared cloud and the public website.',
        },
      ],
    },
    {
      label: 'Standard and Enterprise support',
      items: [
        {
          q: 'What does standard support include?',
          a: 'Standard support costs €2,490 a year excluding VAT, whether you self-host or choose shared Kadratis Cloud. Only shared cloud also offers monthly billing at €249 excluding VAT. It covers production with priority email support and 90 days of coverage per version. Our team responds to blocking incidents within one business day. Email us at <a href="mailto:support@kadratis.com">support@kadratis.com</a>.',
        },
        {
          q: 'What does Enterprise support add?',
          a: 'For €12,490 a year excluding VAT, your contract covers production and user acceptance testing on your premises or in a dedicated cloud. Standard installation is included. In a dedicated cloud, we deliver your instance. On your own servers, we guide your team through to go-live on a dedicated virtual machine, following the <a href="https://doc.kadratis.com/on-premise/installation-example/">recommended procedure</a>. Other architectures, data import and training are quoted separately. We support each version for one year and write release notes for your installation. We review our support commitments, upcoming releases and your priorities with you every quarter. We review and handle your enhancement requests as a priority. Hosting on SecNumCloud-qualified infrastructure is a paid option quoted separately.',
        },
        {
          q: 'How do you handle blocking incidents under Enterprise support?',
          a: 'We commit to starting work on the incident within 4 business hours. We aim to provide a workaround within 1 business day and a fix within 5 business days. You can also escalate by phone and request a video call for diagnosis.',
        },
      ],
    },
    {
      label: 'Billing',
      items: [
        {
          q: 'Can I pay by invoice?',
          a: 'Sign up for standard support online. Annual subscriptions over €1,000 billed in euros can be paid by bank transfer within 30 days of invoicing. For Enterprise support, <a href="/contact">contact us</a> to discuss your contract.',
        },
        {
          q: 'Can I switch between self-hosted and hosted?',
          a: 'Yes. Kadratis is the same product in both modes. Contact us if you want to move from self-hosted to hosted, or if you need an export to operate the platform yourself.',
        },
        {
          q: 'Can I cancel my subscription?',
          a: 'For shared cloud, cancel anytime from the Billing page. Your subscription stays active until the end of the current billing period. Your Enterprise support contract sets out its cancellation terms.',
        },
      ],
    },
    {
      label: 'Kad (AI assistant)',
      items: [
        {
          q: 'What\'s the difference between included Kad messages and Bring Your Own Key?',
          a: 'Shared Kadratis Cloud includes 1,500 Kad messages a month, with a model we selected and tested with Kadratis. Dedicated Kadratis Cloud with Enterprise support includes 10,000 per month. For even more capable responses, the Bring Your Own Key option lets you connect state-of-the-art models from OpenAI, Anthropic, or any compatible provider. BYOK also lets you choose the provider that processes your prompts, and removes any message limit.',
        },
        {
          q: 'How can I control Kad?',
          a: 'At workspace level, an administrator turns Kad on or off, and web search and MCP can be enabled or disabled separately. At user level, role-based permissions decide who can use Kad and which modules it can read. Making a change needs member level on both Kad and the module, and every change is shown as a preview that the user confirms. MCP access is read-only. RBAC is always enforced, Kad never sees more than the user is allowed to.',
        },
        {
          q: 'How do I connect Claude or another AI assistant to Kadratis?',
          a: 'Through the read-only Kadratis MCP server, in one of two ways. Claude, Claude Desktop and Claude Code connect without a key: paste your Kadratis address as a custom connector, sign in with your Kadratis account and click Allow. Each person then reads with their own access rights. Other assistants, such as Cursor or your own scripts, use an API key created by an administrator. On a self-hosted installation, the key-free connection from Claude and Claude Desktop needs Kadratis reachable from the internet over HTTPS. Claude Code and API keys also work on an internal network.',
        },
      ],
    },
    {
      label: 'Agents (AI automation)',
      items: [
        {
          q: 'Are the agents autonomous?',
          a: 'Yes, by design. An agent starts supervised: it proposes actions and you review them. As Kadratis measures how often it gets things right, you grant it more autonomy, until it handles routine work on its own and only escalates what needs a person. You decide how far that goes.',
        },
        {
          q: 'How do I control what an agent can do?',
          a: 'You set each agent\'s autonomy level and scope it to the operations you allow. Agents act only through defined operations, with no raw database or shell access. Every action is recorded, you can pause any agent immediately, and you can cap what an agent spends on the LLM.',
        },
        {
          q: 'Can I trust an agent with real work?',
          a: 'That is what the controls are for. An agent reasons over your own IT data rather than guessing, cites the sources it used, and records every action in its activity history. It earns autonomy by proving itself on real tasks, and you can stop it at any time.',
        },
        {
          q: 'Which tools do agents work with today?',
          a: 'Today, a service desk. One autonomous agent works a real service desk in production, which is what proves the model. The runtime is built to drive other systems, monitoring, virtualization, directory services and more, each behind a connector.',
        },
        {
          q: 'Can I write my own agent or connector?',
          a: 'Yes. The code is open, and an agent\'s reasoning is kept separate from how it talks to any given tool. You can write a connector for the system you need, or change how an agent works, because you have the full source. If you would rather we build a connector, contact us.',
        },
        {
          q: 'Are agents included in the free open-source version?',
          a: 'Yes. Agents are part of the open-source product under AGPL v3, with no AI feature gate. You bring your own LLM key, the same model as Kad. Self-host the full platform for free, agents included.',
        },
        {
          q: 'What does it cost to run agents?',
          a: 'Agents use an LLM, so you bring your own key and pay your provider for what they use. Kadratis itself is free to self-host. You keep cost predictable with a per-agent spend cap.',
        },
        {
          q: 'Do agent actions stay on my own servers?',
          a: 'On a self-hosted deployment, yes. The agent runtime and its actions happen inside your own deployment. The only ticket and document content that leaves it is what the agent sends to the LLM provider you choose, and nothing if you run the model on your own servers. If you turn on web search, short queries go to the search provider, with item references, identifiers and email addresses removed.',
        },
      ],
    },
  ],
  cta: {
    title: 'Still have questions?',
    body: 'Write to us, we read every message.',
    primary: 'Contact us',
    secondary: 'Start free trial',
  },
};

export default content;
