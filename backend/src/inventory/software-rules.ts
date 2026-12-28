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
  | { ask: 'agent' | 'client'; cve?: { vendor: string; product: string } };

export type SoftwareRule = {
  /** On the name in lower case: the package's, or the software's without version, architecture and language. */
  name: RegExp;
  /** Its publisher's first words, in lower case, when the name alone is common. */
  publisher?: RegExp;
  outcome: SoftwareRuleOutcome;
  examples: readonly string[];
};

const product = (catalog: string, name: RegExp, ...examples: string[]): SoftwareRule => ({ name, outcome: { catalog }, examples });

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
  { name: /^glpi-agent$/, outcome: { ask: 'agent', cve: { vendor: 'GLPI Project', product: 'GLPI Agent' } }, examples: ['glpi-agent'] },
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
  { name: /^microsoft edge$/, publisher: MICROSOFT, outcome: { cve: { vendor: 'Microsoft', product: 'Microsoft Edge (Chromium-based)' } }, examples: ['Microsoft Corporation|Microsoft Edge'] },
  // The program of a workstation has the name of the server it talks to: two products, only one with the server's flaws.
  { name: /^(?:nextcloud|owncloud|seafile|mattermost|rocket\.chat|zulip|bitwarden|zimbra|jitsi(?: meet)?)$/, outcome: { ask: 'client' }, examples: ['Nextcloud GmbH|Nextcloud', 'Bitwarden Inc.|Bitwarden', '8x8 Inc.|Jitsi Meet'] },
  // The agents of the inventory and of the monitoring: a person says whether to follow them.
  { name: /^glpi[- ]agent$/, outcome: { ask: 'agent', cve: { vendor: 'GLPI Project', product: 'GLPI Agent' } }, examples: ['GLPI Agent 1.7'] },
];

/** The rule that answers for a name, if one does. */
export function ruleFor(rules: readonly SoftwareRule[], name: string, publisher: string | null): SoftwareRule | null {
  const key = name.toLowerCase();
  const brand = (publisher ?? '').toLowerCase().trim();
  return rules.find((rule) => rule.name.test(key) && (!rule.publisher || rule.publisher.test(brand))) ?? null;
}

/** The names of CVE.org the rules lead to. */
export const RULED_CVE_PRODUCTS: readonly string[] = [...PACKAGE_RULES, ...SOFTWARE_RULES].flatMap(({ outcome }) => ('cve' in outcome && outcome.cve ? [outcome.cve.product] : []));
