import type { OnPremContent } from './types';

const content: OnPremContent = {
  meta: {
    title: 'Auto-héberger Kadratis, l\'approche prioritaire',
    description:
      'Exécutez Kadratis sur votre infrastructure, sous AGPL v3. Plateforme complète incluant les agents IA, utilisateurs illimités, et vous décidez où vont vos données. Déploiement en quelques minutes avec Docker Compose.',
  },

  header: {
    eyebrow: 'Auto-hébergement · approche prioritaire',
    title: 'Hébergez Kadratis vous-même.\nMaîtrisez chaque couche.',
    lead: 'Open source sous AGPL v3. Déployez sur votre infrastructure, gardez vos données, mettez à jour à votre rythme. La plateforme complète, utilisateurs illimités, toutes les fonctionnalités, selon vos conditions.',
    primaryCta: 'Déployer depuis GitHub',
    primaryHref: 'https://github.com/kanap-hq/kanap',
    secondaryCta: 'Lire la doc d\'installation',
    secondaryHref: 'https://doc.kadratis.com/on-premise/',
  },

  why: {
    eyebrow: 'Pourquoi s\'auto-héberger',
    title: 'Contrôle, conformité, aucune contrepartie.',
    intro:
      'S\'auto-héberger Kadratis n\'est pas un palier dégradé. C\'est la plateforme complète, avec toutes les fonctionnalités, gratuitement. Voici les raisons pour lesquelles les équipes la choisissent en premier.',
    pillars: [
      {
        title: 'Vos données restent à la maison',
        body: "Budgets, contrats fournisseurs, cartographie IT, tout. Sur vos serveurs, dans votre réseau. Aucun sous-traitant à qui confier vos données de gouvernance, hormis les services que vous choisissez de connecter, comme un fournisseur de modèle IA ou un relais email. Le moteur des agents et leurs actions s'y exécutent aussi, ce qui compte quand un auditeur pose la question.",
      },
      {
        title: 'Prêt pour la conformité',
        body: 'Row-level security isole les tenants. Hash de mot de passe Argon2. Un journal d\'audit des modifications, des connexions et des exports, avec un export CSV que vos outils de journaux lisent tel quel. HTTPS avec des certificats que vous maîtrisez. Votre VPC, vos sauvegardes, votre SOC.',
      },
      {
        title: 'Compatible air-gap',
        body: 'Déploiement Docker Compose en réseau restreint. Vous téléchargez les images publiées ou les construisez depuis le code source public. Une fois installées, elles ne font aucun appel sortant obligatoire pour les fonctions centrales.',
      },
      {
        title: 'Votre cadence',
        body: 'Kadratis publie une version environ une fois par mois. Lisez ses notes de version, testez la mise à jour et appliquez-la dans votre fenêtre de changement. Figez une version précise si besoin. Aucune mise à jour forcée, aucune coupure surprise.',
      },
    ],
  },

  license: {
    title: 'AGPL v3 : l\'ouverture sans compromis',
    body:
      'Kadratis est publié sous licence GNU Affero General Public License v3. Toutes les libertés open source classiques : l\'utiliser, le lire, le modifier, le distribuer. Le copyleft garantit que quiconque exécute une version modifiée en tant que service doit partager ses changements, c\'est ainsi que le projet reste réellement ouvert.',
    bullets: [
      'Usage commercial, interne ou externe, aucune redevance, aucun décompte de sièges',
      'Lecture et audit du code complet, rien de caché',
      'Modification et extension, le code vous appartient',
      'Contribution, vos améliorations profitent à toute la communauté',
    ],
    linkLabel: 'Lire la licence AGPL v3',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  deploy: {
    eyebrow: 'Installation en quelques minutes',
    title: 'Une seule invite.\nMoins de vingt minutes.',
    intro:
      "Un agent IA de codage lit notre documentation, installe toutes les dépendances et configure toute la pile (Docker, PostgreSQL, RustFS, nginx et certificat TLS) sur un serveur Ubuntu vierge. Vous collez une invite, vous validez chaque étape, vous vous connectez.",
    steps: [
      {
        title: 'Préparer un serveur vierge',
        body: 'Un serveur Ubuntu 26.04 LTS fraîchement provisionné (la version 24.04 convient aussi), avec au moins 4 Go de RAM, un accès sudo et un accès Internet sortant pendant l’installation. Prévoyez aussi le nom sous lequel vos utilisateurs ouvriront Kadratis et son certificat : Let’s Encrypt pour un nom public, ou celui de votre autorité interne. Installez votre agent IA de codage sur le serveur (Claude Code, Codex ou équivalent).',
      },
      {
        title: 'Activer temporairement sudo sans mot de passe',
        body: 'Pour que l\'agent ne vous demande pas votre mot de passe à chaque étape. Vous reviendrez en arrière à la fin.',
        code: 'echo "$USER ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/90-install-nopasswd',
      },
      {
        title: 'Coller l\'invite d\'installation',
        body: 'Ouvrez votre agent et collez le modèle d’invite de notre documentation. Renseignez l’adresse de Kadratis, votre e-mail d’administrateur, le type de certificat et, en option, votre transport d’e-mail (Resend ou SMTP). L’agent suit l’exemple d’installation du manuel : il installe Docker, PostgreSQL et le stockage RustFS, clone Kadratis dans /opt/kanap sur la branche stable (toujours la dernière version publiée), génère les secrets, télécharge les images et démarre les conteneurs. Il configure ensuite nginx et TLS, puis vérifie le résultat. L’agent demande votre confirmation avant d’exécuter des commandes.',
      },
      {
        title: 'Se connecter et durcir',
        body: 'Connectez-vous à votre nom de domaine avec les identifiants admin générés, changez le mot de passe, puis retirez l\'entrée sudo sans mot de passe temporaire. Terminé. Le journal d\'installation complet est sauvegardé dans ~/kanap-install.md.',
      },
    ],
    docsCtaLabel: 'Guide d\'installation assistée par IA',
    docsHref: 'https://doc.kadratis.com/on-premise/installation-ai/',
    manualOption: {
      label: 'Vous préférez tout maîtriser ?',
      title: 'Installation manuelle : votre stack, à votre main.',
      body: 'Apportez votre PostgreSQL, votre stockage compatible S3 et votre reverse proxy. Hébergez-la sur n\'importe quel Linux compatible Docker, ou sur votre cluster Kubernetes avec notre chart Helm. Intégrez Kadratis dans l\'architecture que vous opérez déjà, avec la configuration qui correspond à votre environnement. Même plateforme, même code, chaque décision entre vos mains.',
      ctaLabel: 'Guide d\'installation manuelle',
      ctaHref: 'https://doc.kadratis.com/on-premise/installation/',
    },
  },

  requirements: {
    title: 'Ce qu\'il vous faut',
    intro: 'Exigences modestes pour une plateforme qui pilote toute la DSI.',
    items: [
      { label: 'OS', value: 'Tout Linux avec Docker (Ubuntu 24.04+, Debian 12+, RHEL 9+ recommandés)' },
      { label: 'CPU', value: '2 vCPU minimum · 4+ recommandés pour 50+ utilisateurs' },
      { label: 'RAM', value: '4 Go minimum · 8 Go recommandés si PostgreSQL est sur le même serveur' },
      { label: 'Stockage', value: '10 Go minimum pour la plateforme + la croissance de vos données, plus un stockage objet compatible S3' },
      { label: 'Base de données', value: 'PostgreSQL 16+ avec citext, pgcrypto, uuid-ossp, pg_trgm et unaccent (à fournir)' },
      { label: 'Réseau', value: 'Terminateur HTTPS de votre choix, nginx, Traefik, LB cloud' },
      { label: 'Sortant (optionnel)', value: 'API de taux de change (World Bank, exchangerate-api.com) · fournisseur LLM pour Kad et les agents · Microsoft Entra pour le SSO · Resend ou votre relais SMTP pour l\'email · fournisseur de recherche web · sources de vulnérabilités et de fins de support, si activées' },
    ],
  },

  operations: {
    title: 'Opérer Kadratis',
    intro: 'Conçu pour s\'opérer comme n\'importe quel service interne.',
    items: [
      {
        title: 'Mises à jour à votre rythme',
        body: 'La branche stable pointe toujours sur la dernière version publiée. Pour mettre à jour, lisez les nouvelles entrées du changelog (celles marquées « Action required » d\'abord), sauvegardez, puis récupérez stable et téléchargez les nouvelles images. Figez une version précise par son tag, et revenez au tag précédent avec la sauvegarde faite avant la mise à jour. Migrations au démarrage, idempotentes par conception.',
      },
      {
        title: 'Des sauvegardes avec vos propres outils',
        body: 'PostgreSQL et stockage de fichiers standard. Sauvegardez-les avec le pipeline que vous exploitez déjà.',
      },
      {
        title: 'L\'observabilité que vous avez déjà',
        body: 'Les conteneurs écrivent leurs logs sur stdout (plafonnés à environ 50 Mo chacun) et affichent leur santé dans docker ps. L\'API expose un endpoint de santé. Pointez votre stack existant dessus (Prometheus, Loki, Datadog, ce que vous avez déjà).',
      },
      {
        title: 'Branding inclus',
        body: 'Téléchargez votre logo, réglez votre couleur primaire. La page admin de branding fonctionne en auto-hébergé comme en cloud.',
      },
      {
        title: 'SSO via Entra ID ou OpenID Connect',
        body: "Le SSO entreprise fait partie de la plateforme. Connectez Microsoft Entra ID, ou votre propre serveur OpenID Connect, par exemple Keycloak.",
      },
      {
        title: 'Kad et agents, à votre façon',
        body: "Apportez votre propre clé LLM pour Kad comme pour vos agents, OpenAI, Anthropic, Ollama, ou tout endpoint compatible OpenAI. Le moteur des agents et leurs actions s'exécutent au sein de votre propre déploiement. Le seul contenu qui en sort est ce que vous envoyez au fournisseur que vous avez choisi, plus de courtes requêtes de recherche web si vous activez la recherche web.",
      },
    ],
  },

  support: {
    title: 'Quel support pour votre installation ?',
    body: 'L’auto-hébergement est gratuit. Vous pouvez souscrire un support sans changer d’infrastructure.',
    bullets: [
      'Support standard à 2 490 € HT par an. Assistance prioritaire par e-mail pour la production, réponse sous un jour ouvré en cas d’incident bloquant et couverture des versions pendant 90 jours.',
      'Support Entreprise à 12 490 € HT par an. Installation standard comprise, production et recette couvertes, prise en charge d’un incident bloquant sous 4 heures ouvrées, versions couvertes un an et note de mise à jour propre à votre installation.',
    ],
    ctaLabel: 'Voir les offres de support',
    ctaHref: '/offer',
  },

  cta: {
    title: 'Prêt à auto-héberger ?',
    body: 'Clonez le dépôt sur la branche stable et lancez la pile en moins de vingt minutes. Pas de compte requis, pas de compte à rebours, juste de l\'open source.',
    primary: 'Déployer depuis GitHub',
    secondary: 'Nous contacter',
  },
};

export default content;
