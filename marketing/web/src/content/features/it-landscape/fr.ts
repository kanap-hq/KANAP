import type { FeatureContent } from '../types';

const content: FeatureContent = {
  meta: {
    title: 'Cartographie IT',
    description:
      'Applications, technologies, interfaces et serveurs en un référentiel. Vulnérabilités et fins de support jusqu\'à l\'application métier. Open source.',
  },
  header: {
    eyebrow: 'Cartographie IT',
    title: 'Documentez tout votre système d\'information.',
    lead: 'Applications, technologies, interfaces et infrastructure en un seul lieu. Suivez les fins de support et les vulnérabilités jusqu\'à l\'application métier, et visualisez votre architecture sur des cartes interactives.',
  },
  sections: [
    {
      title: 'Portefeuille applicatif',
      body: 'Maintenez un inventaire complet de vos applications avec des instances par environnement. Propriété, criticité, conformité et cycle de vie suivis. Lignée de versions maintenue.',
      bullets: [
        'Applications logiques avec instances par environnement (prod, pré-prod, recette, dev)',
        'Suivi de la lignée des versions',
        'Cycle de vie : proposé, actif, déprécié, retiré',
        'Propriété : propriétaires IT et métier, contacts support',
        'Conformité : classe de données, PII, résidence',
      ],
      shotAlt: 'Portefeuille applicatif avec colonnes de cycle de vie',
    },
    {
      title: 'Documentation des interfaces',
      body: 'Documentez les intégrations entre applications avec des définitions métier et techniques. Chaque flux de données est direct ou passe par un middleware. Pour chaque environnement, notez les déploiements concernés et les jobs exécutés, avec leurs adresses et leur authentification.',
      bullets: [
        'Objectif métier, catégorie de données, processus lié',
        'Routes directes ou via middleware',
        'Plusieurs sources et destinations dans une même interface',
        'Instances par environnement, avec leurs jobs et leurs connexions réseau',
        'Définition fonctionnelle : objets métier, cas d\'usage, identifiants',
      ],
      shotAlt: 'Détail d\'interface avec un middleware',
    },
    {
      title: 'Registre d\'infrastructure',
      body: 'Suivez serveurs, emplacements et connexions. Déploiements on-premise et cloud. Documentez la connectivité réseau avec topologies multi-serveurs et routage par couches.',
      bullets: [
        'Registre de serveurs : VMs, bases, files, conteneurs, fonctions',
        'Emplacements : datacenters, régions cloud, zones de disponibilité',
        'Connexions serveur-à-serveur et mesh multi-serveurs',
        'Support clusters avec groupement de membres',
        'Si ce serveur tombe : applications, clusters et processus touchés',
      ],
      shotAlt: 'Registre de serveurs groupé par emplacement',
    },
    {
      title: 'Import de l\'inventaire',
      body: 'Importez vos serveurs, leurs logiciels et leurs versions exactes depuis un fichier ou GLPI. Netbox complète la description des serveurs. Kadratis vous interroge seulement sur ce qu\'il ne reconnaît pas, et vous voyez tout ce qui va changer avant de l\'écrire.',
      bullets: [
        'Fichier CSV ou Excel, GLPI ou Netbox, sur un seul écran',
        'Kad, l\'agent IA, répond aux questions simples ; vous pouvez corriger chaque réponse',
        'Vos saisies restent : en cas d\'écart, vous choisissez la valeur à garder',
        'Applications, technologies et utilitaires, chacun dans sa liste',
        'Mise à jour automatique depuis GLPI toutes les 6 heures, si vous l\'activez',
      ],
      shotAlt: 'Import d\'un inventaire : les questions, puis ce qui va changer',
    },
    {
      title: 'Technologies et fins de support',
      body: 'Les technologies relient vos applications à vos serveurs : bases de données, middleware, systèmes d\'exploitation, annuaires, services cloud. Chacune porte ses versions et leurs dates de fin de support, tenues à jour par le catalogue.',
      bullets: [
        'Catalogue de plus de 480 produits, une technologie créée en un clic',
        'Dates de support suivies sur endoflife.date et chez les éditeurs, avec leur source',
        'Le système d\'exploitation de chaque serveur, avec sa version',
        'Rapport Fins de support : ce qui arrive à échéance et ce que cela touche',
        'Liens avec les serveurs et les applications, importables en CSV',
      ],
      shotAlt: 'Fiche d\'une technologie avec ses versions et leurs dates de fin de support',
    },
    {
      title: 'Vulnérabilités',
      body: 'Kadratis compare les versions installées sur vos serveurs aux vulnérabilités publiées et vous donne les mises à jour à faire, avec les serveurs et les applications métier concernés. Les failles déjà exploitées passent en premier.',
      bullets: [
        'Une ligne par mise à jour : version installée, version à installer, failles corrigées',
        'Sources : NVD, CVE.org, distributions Linux et correctifs annoncés par les éditeurs',
        'Signaux d\'exploitation : catalogues de la CISA et de l\'Union européenne, score EPSS',
        'Paquets des serveurs Linux et des conteneurs comparés aux avis de leur distribution',
        'À traiter, traitée, non concernée : avec une note et le journal d\'audit',
      ],
      shotAlt: 'Page Vulnérabilités, onglet À mettre à jour',
    },
    {
      title: 'Cartes d\'architecture interactives',
      body: "Deux visualisations D3 vous permettent de comprendre votre architecture d'un coup d'œil. Filtrez par environnement, cycle de vie ou nœuds racines. Export SVG ou PNG. Cette cartographie est aussi ce que lisent vos agents, pour savoir quelle application un problème touche, qui en est responsable et son degré de criticité.",
      bullets: [
        'Carte des interfaces : applications comme nœuds, interfaces comme arêtes',
        'Carte des connexions : serveurs et connectivité réseau',
        'Vue métier (sans middleware) et vue technique',
        'Filtrage par profondeur : limiter le graphe à N sauts',
        'Export SVG et PNG en 2x',
      ],
      shotAlt: 'Carte d\'interfaces interactive avec filtres',
    },
  ],
  more: {
    title: 'Plus dans Cartographie IT',
    items: [
      { title: 'Dérivation des risques', body: 'Risque de connexion calculé depuis les interfaces liées. Criticité, classe de données, PII auto-dérivés.' },
      { title: 'Zones d\'administration', body: 'Qui administre quoi, selon le modèle en tiers. Les écarts de cloisonnement entre zones sont signalés.' },
      { title: 'Liens coûts', body: 'Liez applications, serveurs et technologies aux lignes budgétaires et aux contrats. Voyez le vrai coût du portefeuille.' },
      { title: 'Import / export CSV', body: 'Import en masse d\'applications et d\'actifs. Export de l\'inventaire pour analyse.' },
    ],
  },
  crossLinks: {
    label: 'Explorez la plateforme',
    links: [
      { label: 'Agents', href: '/features/agents' },
      { label: 'Kad, Assistant IA', href: '/features/ai' },
      { label: 'Gestion du budget', href: '/features/budget' },
      { label: 'Gestion de portefeuille', href: '/features/portfolio' },
      { label: 'Connaissance', href: '/features/knowledge' },
    ],
  },
  cta: {
    title: 'Prêt à documenter votre SI ?',
    body: 'Auto-hébergez gratuitement, ou essayez le cloud hébergé.',
    primary: 'Déployer gratuitement',
    secondary: 'Essayer le cloud hébergé',
  },
};

export default content;
