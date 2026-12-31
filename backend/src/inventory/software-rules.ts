import type { RecordKind } from '../technologies/software-kind';

/**
 * The rules Kadratis ships to read a software of an inventory: which product a package or a name is,
 * and which are not products. They are data, read in this order, the first that answers wins; the
 * spec runs the `examples` of each one, and checks that every catalog key exists.
 *
 * A rule names a product only when the name leaves no doubt: a doubt is a question (`ask`), because a
 * wrong link is worse than one more question. A set aside software stays listed, with its reason, and
 * a person may bring it back.
 */
export type SoftwareRuleOutcome =
  | { catalog: string }
  | { set_aside: 'system_component' | 'built_in_app' | 'update' | 'library' | 'operating_system' }
  /** The product CVE.org publishes under a name the list of programs does not write; without the CVE.org list, the names decide. */
  | { cve: { vendor: string; product: string } }
  /** The client of a product, under the name of its server: on Windows it is the client, elsewhere a question. */
  | { client: { name: string; editor: string } };

export type SoftwareRule = {
  /** On the name in lower case: the package's, or the software's without version, architecture and language. */
  name: RegExp;
  /** Its publisher's first words, in lower case, when the name alone is common. */
  publisher?: RegExp;
  outcome: SoftwareRuleOutcome;
  examples: readonly string[];
};

const product = (catalog: string, name: RegExp, ...examples: string[]): SoftwareRule => ({ name, outcome: { catalog }, examples });

const client = (name: RegExp, editor: string, target: string, ...examples: string[]): SoftwareRule => ({ name, outcome: { client: { name: target, editor } }, examples });

/** A tool whose publisher is its author on a machine, and the project on CVE.org. */
const tool = (vendor: string, project: string, name: RegExp, publisher: RegExp, ...examples: string[]): SoftwareRule => ({ name, publisher, outcome: { cve: { vendor, product: project } }, examples });

/** Packages of a distribution that are a product of their own. Every other package is set aside. */
export const PACKAGE_RULES: readonly SoftwareRule[] = [
  product('apache-http-server', /^(?:apache2|httpd)$/, 'apache2', 'httpd'),
  product('nginx', /^nginx(?:-core|-full|-light|-extras)?$/, 'nginx', 'nginx-light'),
  product('php', /^(?:php(?:\d+(?:\.\d+)?)?(?:-fpm)?|libapache2-mod-php\d+(?:\.\d+)?)$/, 'php8.3', 'php', 'php8.3-fpm', 'libapache2-mod-php8.3'),
  product('python', /^python3\.\d+$/, 'python3.12'),
  product('openssl', /^openssl$/, 'openssl'),
  product('openssh', /^openssh-server$/, 'openssh-server'),
  product('mariadb', /^mariadb(?:\d+)?-server(?:-\d+(?:\.\d+)?)?$/, 'mariadb-server', 'mariadb-server-10.6'),
  product('mysql', /^mysql(?:-community)?-server(?:-\d+(?:\.\d+)?)?$/, 'mysql-server-8.0', 'mysql-community-server'),
  product('postgresql', /^postgresql(?:-\d+(?:\.\d+)?|\d*-server)$/, 'postgresql-16', 'postgresql16-server', 'postgresql-server'),
  product('mongodb', /^mongodb(?:-org)?-server$/, 'mongodb-org-server'),
  product('redis', /^redis(?:-server)?$/, 'redis-server', 'redis'),
  product('valkey', /^valkey(?:-server)?$/, 'valkey'),
  product('memcached', /^memcached$/, 'memcached'),
  product('elasticsearch', /^elasticsearch$/, 'elasticsearch'),
  product('kibana', /^kibana$/, 'kibana'),
  product('logstash', /^logstash$/, 'logstash'),
  product('opensearch', /^opensearch$/, 'opensearch'),
  product('influxdb', /^influxdb2?$/, 'influxdb2'),
  product('docker-engine', /^(?:docker-ce|docker\.io|moby-engine)$/, 'docker-ce', 'docker.io'),
  product('containerd', /^containerd(?:\.io)?$/, 'containerd.io'),
  product('podman', /^podman$/, 'podman'),
  product('tomcat', /^tomcat(?:\d+)?$/, 'tomcat10'),
  product('nodejs', /^nodejs(?:\d+)?$/, 'nodejs'),
  product('ruby', /^ruby\d+\.\d+$/, 'ruby3.2'),
  product('haproxy', /^haproxy$/, 'haproxy'),
  product('squid', /^squid$/, 'squid'),
  product('varnish', /^varnish$/, 'varnish'),
  product('caddy', /^caddy$/, 'caddy'),
  product('proftpd', /^proftpd(?:-core|-basic)?$/, 'proftpd-core'),
  product('bind-9', /^bind9?$/, 'bind9', 'bind'),
  product('isc-dhcp', /^(?:isc-dhcp-server|dhcp-server)$/, 'isc-dhcp-server'),
  product('openvpn', /^openvpn$/, 'openvpn'),
  product('postfix', /^postfix$/, 'postfix'),
  product('exim', /^exim4?(?:-daemon-light|-daemon-heavy)?$/, 'exim4-daemon-light'),
  product('dovecot', /^dovecot(?:-core)?$/, 'dovecot-core'),
  product('samba', /^samba$/, 'samba'),
  product('clamav', /^clamav-daemon$/, 'clamav-daemon'),
  product('rabbitmq', /^rabbitmq-server$/, 'rabbitmq-server'),
  product('grafana', /^grafana(?:-enterprise)?$/, 'grafana'),
  product('prometheus', /^prometheus$/, 'prometheus'),
  product('telegraf', /^telegraf$/, 'telegraf'),
  product('zabbix', /^zabbix-(?:server|proxy)-(?:mysql|pgsql|sqlite3)$/, 'zabbix-server-mysql'),
  product('gitlab', /^gitlab-(?:ce|ee)$/, 'gitlab-ce'),
  product('gitlab-runner', /^gitlab-runner$/, 'gitlab-runner'),
  product('gitea', /^gitea$/, 'gitea'),
  product('jenkins', /^jenkins$/, 'jenkins'),
  product('ansible', /^ansible$/, 'ansible'),
  product('ansible-core', /^ansible-core$/, 'ansible-core'),
  product('puppet', /^puppetserver$/, 'puppetserver'),
  product('hashicorp-vault', /^vault$/, 'vault'),
  product('consul', /^consul$/, 'consul'),
  product('nomad', /^nomad$/, 'nomad'),
  product('etcd', /^etcd(?:-server)?$/, 'etcd-server'),
  product('kubernetes', /^kubelet$/, 'kubelet'),
  product('proxmox-ve', /^pve-manager$/, 'pve-manager'),
  product('ceph', /^ceph-osd$/, 'ceph-osd'),
  { name: /^(?:apache-)?netbeans$/, outcome: { cve: { vendor: 'Apache Software Foundation', product: 'Apache NetBeans' } }, examples: ['netbeans'] },
  { name: /^glpi-agent$/, outcome: { cve: { vendor: 'GLPI Project', product: 'GLPI Agent' } }, examples: ['glpi-agent'] },
];

const MICROSOFT = /^microsoft\b/;

/** The product a name is the package of: a file or a connector may give `docker-ce` and not say that it is a package. */
export function packagedProduct(name: string): string | null {
  const outcome = ruleFor(PACKAGE_RULES, name, null)?.outcome;
  return outcome && 'catalog' in outcome ? outcome.catalog : null;
}

/** Software that is not a package: Windows programs, and what was installed by hand on a Linux server. */
export const SOFTWARE_RULES: readonly SoftwareRule[] = [
  // The system itself: a server says it in its own field.
  {
    name: /^(?:microsoft )?windows (?:\d+|server(?! (?:update|backup|migration|essentials connector))|vista|xp)\b|^(?:ubuntu|debian(?: gnu\/linux)?|red hat enterprise linux|rocky linux|almalinux|centos(?: linux| stream)?|suse linux enterprise server|oracle linux server|fedora linux)(?: \d.*| lts)?$/,
    outcome: { set_aside: 'operating_system' },
    examples: ['Microsoft Windows 11 Pro', 'Windows Server 2022 Standard', 'Ubuntu 24.04.4 LTS', 'Debian GNU/Linux'],
  },
  // Patches.
  {
    name: /^(?:kb\d{6,}|(?:security |cumulative |feature )?update for |hotfix |service pack \d|(?:security )?intelligence update)|\(kb\d{6,}\)/,
    outcome: { set_aside: 'update' },
    examples: ['KB5034441', 'Security Update for Microsoft Windows (KB5034441)', 'Update for Windows 10 for x64-based Systems (KB4023057)'],
  },
  // What comes with a product and is not one.
  {
    name: /visual c\+\+|^microsoft edge (?:webview2|update)|^google update|^mozilla maintenance service$|^microsoft update health tools|^windows driver package|windows application compatibility|^mstsc-[0-9a-f-]+$|click-to-run|^internet explorer\b|add-in for microsoft office|^microsoft teams meeting add-in/,
    outcome: { set_aside: 'system_component' },
    examples: ['Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.38.33135', 'Microsoft Edge WebView2 Runtime', 'Mozilla Maintenance Service', 'Internet Explorer (64bit)', 'Office 16 Click-to-Run Licensing Component'],
  },
  {
    name: /^microsoft sql server .*(?:setup|rsfx|t-sql|management objects|common files|database engine|native client|clr types|batch parser|shared|xevent|connection info)|^sql server(?: \d{4})? .*(?:common files|database engine|connection info|shared|xevent|dmf|batch parser|client tools|management studio language)|^microsoft (?:odbc driver|ole db driver|vss writer|system clr types)|^browser for sql server/,
    outcome: { set_aside: 'library' },
    examples: ['Microsoft SQL Server 2019 Setup (English)', 'SQL Server 2019 Database Engine Services', 'Microsoft ODBC Driver 17 for SQL Server', 'Browser for SQL Server 2019'],
  },
  {
    name: /^microsoft \.net (?:host|apphost|toolset|standard|targeting|sdk)|\.net framework .*(?:targeting pack|sdk|multi-targeting)|\btargeting pack\b|^windows (?:sdk|software development kit)/,
    outcome: { set_aside: 'library' },
    examples: ['Microsoft .NET Host FX Resolver - 8.0.1 (x64)', 'Microsoft .NET Framework 4.8 Targeting Pack', 'Windows SDK AddOn'],
  },
  { name: /^docker-(?:ce-cli|ce-rootless-extras|buildx-plugin|compose-plugin|model-plugin|scan-plugin)$/, outcome: { set_aside: 'library' }, examples: ['docker-ce-cli', 'Docker|docker-buildx-plugin'] },
  // Applications shipped with Windows that the source did not mark as such.
  {
    name: /^(?:photos|copilot|outlook for windows|microsoft edge for game bar|microsoft windows [a-z]+|microsoftcorporationii\..+|microsoftwindows\..+|microsoft\.[a-z0-9]+(?:\..+)?)$/,
    publisher: MICROSOFT,
    outcome: { set_aside: 'built_in_app' },
    examples: ['Microsoft Corporation|Photos', 'Microsoft Corporation|MicrosoftCorporationII.QuickAssist', 'Microsoft Corporation|Outlook for Windows'],
  },
  // Products whose name in the list of programs is not the catalog's.
  { name: /^microsoft sql server(?: \d{4}(?: r2)?)?(?: \((?:64|32)-bit\))?$/, publisher: MICROSOFT, outcome: { catalog: 'mssqlserver' }, examples: ['Microsoft Corporation|Microsoft SQL Server 2019 (64-bit)', 'Microsoft Corporation|Microsoft SQL Server 2017'] },
  { name: /^(?:microsoft \.net runtime|microsoft windows desktop runtime|microsoft asp\.net core|microsoft \.net core runtime)(?: shared framework)?$/, publisher: MICROSOFT, outcome: { catalog: 'dotnet' }, examples: ['Microsoft Corporation|Microsoft .NET Runtime - 8.0.1 (x64)', 'Microsoft Corporation|Microsoft Windows Desktop Runtime - 8.0.1 (x64)'] },
  { name: /^veeam backup (?:&|and) replication(?: server)?$/, publisher: /^veeam\b/, outcome: { catalog: 'veeam-backup-and-replication' }, examples: ['Veeam Software Group GmbH|Veeam Backup & Replication'] },
  { name: /^(?:apache )?tomcat(?: \d+(?:\.\d+)?)?$/, publisher: /^(?:the )?apache\b/, outcome: { catalog: 'tomcat' }, examples: ['The Apache Software Foundation|Apache Tomcat 9.0 (remove only)', 'The Apache Software Foundation|Apache Tomcat'] },
  // CVE.org keeps the bare name for the Edge that ended in 2021.
  { name: /^microsoft edge$/, publisher: MICROSOFT, outcome: { catalog: 'microsoft-edge' }, examples: ['Microsoft Corporation|Microsoft Edge'] },
  { name: /^7-?zip(?: \(x64 edition\))?$/, publisher: /^igor pavlov\b/, outcome: { catalog: '7-zip' }, examples: ['Igor Pavlov|7-Zip 23.01 (x64)', 'Igor Pavlov|7-Zip 24.09 (x64 edition)'] },
  // An edition of Office is Office: the year says which one. The subscription has its own product.
  {
    name: /^microsoft office (?:ltsc )?(?:(?:standard|profess?ion(?:al|nel)(?: plus)?|home (?:and|&) (?:business|student)) )?(?:2013|2016|2019|2021|2024)$/,
    publisher: MICROSOFT,
    outcome: { catalog: 'microsoft-office' },
    examples: ['Microsoft Corporation|Microsoft Office LTSC Standard 2021 - fr-fr', 'Microsoft Corporation|Microsoft Office Professional Plus 2016', 'Microsoft Corporation|Microsoft Office Home and Business 2021 - en-us'],
  },
  {
    name: /^(?:microsoft (?:365(?: apps\b.*)?|office 365(?: proplus)?)|(?:applications|aplicaciones de) microsoft 365\b.*)$/,
    publisher: MICROSOFT,
    outcome: { catalog: 'microsoft-365-apps' },
    examples: ['Microsoft Corporation|Microsoft 365 Apps for enterprise - fr-fr', 'Microsoft Corporation|Microsoft 365 Apps for business - en-us', 'Microsoft Corporation|Microsoft Office 365 ProPlus - en-us', 'Microsoft Corporation|Aplicaciones de Microsoft 365 para empresas - es-es'],
  },
  tool('PuTTY', 'PuTTY', /^putty$/, /^simon tatham\b/, 'Simon Tatham|PuTTY release 0.76 (64-bit)'),
  tool('filezilla-project', 'FileZilla Client', /^filezilla(?: client)?$/, /^tim kosse\b/, 'Tim Kosse|FileZilla 3.62.2', 'Tim Kosse|FileZilla Client 3.62.2'),
  tool('KeePass', 'KeePass', /^keepass(?: password safe)?$/, /^dominik reichl\b/, 'Dominik Reichl|KeePass Password Safe 2.53'),
  tool('IrfanView', 'IrfanView', /^irfanview$/, /^irfan skiljan\b/, 'Irfan Skiljan|IrfanView 4.60 (64-bit)'),
  tool('PeaZip', 'PeaZip', /^peazip$/, /^giorgio tani\b/, 'Giorgio Tani|PeaZip 9.0.0 (WIN64)'),
  tool('Heidisql', 'HeidiSQL', /^heidisql$/, /^ansgar becker\b/, 'Ansgar Becker|HeidiSQL 12.5.0.6677'),
  tool('sumatrapdfreader', 'sumatrapdf', /^sumatrapdf$/, /^krzysztof kowalczyk\b/, 'Krzysztof Kowalczyk|SumatraPDF'),
  tool('MRemoteNG', 'MRemoteNG', /^mremoteng$/, /^next generation software\b/, 'Next Generation Software|mRemoteNG'),
  // The program of a workstation has the name of the server it talks to: two products, only one with the server's flaws.
  client(/^nextcloud$/, 'Nextcloud', 'Nextcloud Desktop', 'Nextcloud GmbH|Nextcloud'),
  client(/^owncloud$/, 'ownCloud', 'ownCloud Desktop', 'ownCloud GmbH|ownCloud'),
  client(/^seafile$/, 'Seafile', 'Seafile Client', 'Seafile Ltd.|Seafile'),
  client(/^mattermost$/, 'Mattermost', 'Mattermost Desktop', 'Mattermost, Inc.|Mattermost'),
  client(/^rocket\.chat$/, 'Rocket.Chat', 'Rocket.Chat Desktop', 'Rocket.Chat Support|Rocket.Chat'),
  client(/^zulip$/, 'Zulip', 'Zulip Desktop', 'Kandra Labs, Inc.|Zulip'),
  client(/^bitwarden$/, 'Bitwarden', 'Bitwarden Desktop', 'Bitwarden Inc.|Bitwarden'),
  client(/^zimbra$/, 'Zimbra', 'Zimbra Desktop', 'Zimbra'),
  client(/^jitsi(?: meet)?$/, '8x8', 'Jitsi Meet Desktop', '8x8 Inc.|Jitsi Meet'),
  { name: /^zabbix[- ]agent ?2$/, outcome: { cve: { vendor: 'Zabbix', product: 'Zabbix agent 2 (MSI packages)' } }, examples: ['Zabbix SIA|Zabbix Agent 2 (64-bit)'] },
  { name: /^zabbix[- ]agent$/, outcome: { cve: { vendor: 'Zabbix', product: 'Zabbix agent (MSI packages)' } }, examples: ['Zabbix SIA|Zabbix Agent (64-bit)'] },
  { name: /^crowdstrike windows sensor$/, publisher: /^crowdstrike\b/, outcome: { cve: { vendor: 'CrowdStrike', product: 'Falcon sensor for Windows' } }, examples: ['CrowdStrike, Inc.|CrowdStrike Windows Sensor'] },
  { name: /^glpi[- ]agent$/, outcome: { cve: { vendor: 'GLPI Project', product: 'GLPI Agent' } }, examples: ['GLPI Agent 1.7'] },
];

/** The rule that answers for a name, if one does. */
export function ruleFor(rules: readonly SoftwareRule[], name: string, publisher: string | null): SoftwareRule | null {
  const key = name.toLowerCase();
  const brand = (publisher ?? '').toLowerCase().trim();
  return rules.find((rule) => rule.name.test(key) && (!rule.publisher || rule.publisher.test(brand))) ?? null;
}

/** The names of CVE.org the rules lead to. */
export const RULED_CVE_PRODUCTS: readonly string[] = [...PACKAGE_RULES, ...SOFTWARE_RULES].flatMap(({ outcome }) => ('cve' in outcome && outcome.cve ? [outcome.cve.product] : []));

/** `open`: the rule reads one word of the name, which places a product and does not say that it is known. */
export type TypeRule = { /** On the name of the product, in lower case. */ name: RegExp; type: RecordKind; examples: readonly string[]; open?: boolean };
const utility = (name: RegExp, ...examples: string[]): TypeRule => ({ name, type: 'utility', examples });
const utilityByWord = (name: RegExp, ...examples: string[]): TypeRule => ({ ...utility(name, ...examples), open: true });

/** What a product is before its place in the catalog says it: what one installs on a server to work on it, and no application depends on. */
export const TYPE_RULES: readonly TypeRule[] = [
  // The agents, first: the one of a monitoring platform is not the platform.
  utilityByWord(/\bagent\b/, 'GLPI Agent', 'Zabbix Agent 2', 'Veeam Agent for Microsoft Windows', 'Cortex XDR agent'),
  utility(/^(?:vmware tools|open-vm-tools|qemu guest agent|virtio-win.*|.*guest additions)$/, 'VMware Tools', 'open-vm-tools', 'Oracle VM VirtualBox Guest Additions'),
  utility(/^microsoft defender antivirus$/, 'Microsoft Defender Antivirus'),
  // Browsers.
  utility(/^(?:google )?chrome\b|^chromium$|^(?:mozilla )?firefox\b|^microsoft edge\b|^(?:brave|vivaldi|opera)(?: browser| stable)?$|^(?:(?:windows|microsoft) )?internet explorer\b/, 'Google Chrome', 'Chrome', 'Mozilla Firefox ESR', 'Microsoft Edge', 'Microsoft Edge (Chromium-based)', 'Brave', 'Internet Explorer 11'),
  // Office tools, mail and messaging.
  utility(/^(?:microsoft )?office(?: |$)(?!.*(?:web apps|online) server)|^microsoft 365\b|^microsoft (?:outlook|word|excel|powerpoint|access|visio|project|onenote|onedrive|teams)\b(?!.*server)/, 'Microsoft Office LTSC Standard 2021', 'Microsoft 365 Apps for enterprise', 'Microsoft OneDrive', 'Microsoft Teams', 'Microsoft Visio Professional'),
  utility(/^(?:libreoffice|(?:apache )?openoffice|onlyoffice desktop editors|onedrive)\b/, 'LibreOffice', 'Apache OpenOffice', 'ONLYOFFICE Desktop Editors'),
  utility(/^(?:mozilla )?thunderbird\b|^(?:slack|zoom|zoom workplace|zoom client.*|cisco webex.*|webex)$/, 'Mozilla Thunderbird', 'Zoom Workplace', 'Slack'),
  utility(/^(?:adobe )?(?:acrobat|reader)\b|^foxit\b.*(?:reader|editor)|^pdf24\b|^sumatrapdf$|^pdfcreator$/, 'Adobe Acrobat Reader', 'Adobe Acrobat (64-bit)', 'Foxit PDF Reader', 'PDFCreator'),
  // Administration tools.
  utility(/^(?:putty|kitty|winscp|filezilla(?: client)?|mobaxterm|mremoteng|remote desktop manager|remote desktop connection manager|teamviewer|anydesk|(?:tight|real|ultra)?vnc(?: (?:viewer|server))?|rustdesk)$/, 'PuTTY', 'WinSCP', 'FileZilla', 'mRemoteNG', 'TeamViewer', 'TightVNC'),
  utility(/^(?:notepad\+\+|7-?zip|winrar|peazip|keepass(?:xc)?|vlc(?: media player)?|greenshot|irfanview|treesize\b.*|windirstat|everything|sysinternals\b.*|process explorer|cpu-z|crystaldiskinfo|rufus)$/, 'Notepad++', '7-Zip', 'KeePass', 'KeePassXC', 'VLC media player', 'TreeSize Free'),
  utility(/^(?:wireshark|npcap\b.*|winpcap|nmap|advanced ip scanner|iperf3?|curl|wget|winget|microsoft visual studio code|visual studio code|git|tortoise(?:git|svn)|postman)$/, 'Wireshark', 'Npcap OEM', 'Nmap', 'Microsoft Visual Studio Code', 'Git', 'TortoiseGit'),
  utility(/^(?:pgadmin(?: \d+)?|dbeaver\b.*|heidisql|mysql workbench|(?:microsoft )?sql server management studio|azure data studio|sql developer|robo 3t|mongodb compass)$/, 'pgAdmin', 'pgAdmin 4', 'DBeaver', 'HeidiSQL', 'SQL Server Management Studio', 'MySQL Workbench'),
  // The client of a product is never its server.
  utilityByWord(/\b(?:client|viewer|desktop)$/, 'Nextcloud Desktop', 'Seafile Client', 'Docker Desktop', 'UltraVNC Viewer'),
];

/** The type of a product by its name, when a shipped rule says it. */
export const typeRuleFor = (name: string): TypeRule | null => TYPE_RULES.find((rule) => rule.name.test(name.trim().toLowerCase())) ?? null;

/** Whether the shipped rules know this name as that of a common utility: nothing to ask, even when no publisher of vulnerabilities names it. */
export const isKnownUtility = (name: string): boolean => {
  const rule = typeRuleFor(name);
  return rule?.type === 'utility' && !rule.open;
};
