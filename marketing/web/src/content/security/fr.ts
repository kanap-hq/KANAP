import type { SecurityContent } from './types';

const content: SecurityContent = {
  meta: {
    title: 'Sécurité et confiance',
    description: 'Où Kadratis héberge vos données, comment le cloud mutualisé est sauvegardé et surveillé, et ce que vous choisissez avec le cloud dédié ou l’auto-hébergement.',
  },
  header: {
    eyebrow: 'Sécurité et confiance',
    title: 'Où sont hébergées vos données ?',
    lead: 'Avec Kadratis Cloud, nous gérons l’exploitation. Le lieu de production et la destination des sauvegardes dépendent de la formule choisie. En auto-hébergement, vous gardez la main sur les deux.',
  },
  hosting: {
    production: 'Production',
    backups: 'Sauvegardes',
    shared: {
      title: 'Kadratis Cloud mutualisé',
      support: 'Support standard',
      production: 'Hetzner à Nuremberg, en Allemagne. Les espaces de travail partagent l’infrastructure. La base de données isole leurs données.',
      backups: 'Chaque nuit, une copie chiffrée est envoyée chez OVHcloud à Paris, en France.',
    },
    dedicated: {
      title: 'Kadratis Cloud dédié',
      support: 'Support Entreprise',
      production: 'Une instance de production réservée à votre organisation, hébergée en France par défaut. Elle est incluse sans supplément.',
      backups: 'Nous envoyons vos sauvegardes chiffrées vers votre propre stockage compatible S3 ou chez Hetzner en Allemagne, selon votre choix.',
    },
    compare: 'Comparer les offres',
    contact: 'Avec le support Entreprise, l’hébergement sur une infrastructure qualifiée SecNumCloud est une option payante sur devis.',
    operations: 'Comment nous protégeons le cloud mutualisé',
    practices: [
      {
        title: 'Sauvegardes quotidiennes',
        body: 'Nous chiffrons la base de données, les pièces jointes et la configuration avant l’envoi à OVHcloud. Chaque copie est protégée contre la suppression pendant 30 jours. Hetzner conserve aussi les sept dernières sauvegardes quotidiennes du serveur.',
      },
      {
        title: 'Dernier test de restauration le 15 novembre 2026',
        body: 'Lors d’un exercice, nous avons rétabli Kadratis chez le second hébergeur sur un serveur neuf, à partir de la sauvegarde de la nuit. Nous avons vérifié le fonctionnement de l’application et la présence des pièces jointes.',
      },
      {
        title: 'Supervision externe',
        body: 'Toutes les deux minutes, un service indépendant vérifie que l’application répond et accède à la base de données. Une alerte nous signale aussi toute sauvegarde attendue qui manque.',
      },
      {
        title: 'Mises à jour et protection réseau',
        body: 'Les correctifs de sécurité du système sont appliqués automatiquement. Nous testons les nouvelles versions de Kadratis avant leur mise en production. Cloudflare protège le trafic vers l’application et assure la terminaison TLS.',
      },
    ],
  },
  overview: {
    title: 'Principes',
    intro: 'Le code source est public. Vous pouvez vérifier les contrôles d’accès et exporter vos données, quel que soit votre mode d’hébergement.',
    pillars: [
      {
        title: 'Transparent par défaut',
        body: "Tout le code source est sur GitHub sous AGPL v3. Votre équipe sécurité le lit, l'audite ou le fork. Rien n'est caché derrière des binaires propriétaires.",
      },
      {
        title: 'Isolé par conception',
        body: "La row-level security de la base de données elle-même impose l'isolation des tenants à chaque requête que l'application exécute.",
      },
      {
        title: 'Toujours exportable',
        body: "Vos données sont à vous. Export CSV sur les listes principales, export documents en PDF, DOCX et ODT. Aucune taxe d'extraction.",
      },
    ],
  },
  tenancy: {
    title: 'Isolation des tenants',
    body:
      "Kadratis est multi-tenant au niveau base de données. Chaque ligne de chaque table partagée porte un `tenant_id`, et les policies PostgreSQL Row-Level Security appliquent le filtre sur chaque lecture et écriture. La policy fait partie du schéma de la base de données : elle s'applique à chaque requête de l'application.",
    bullets: [
      'Policies PostgreSQL RLS sur chaque table qui contient des données de tenant, toutes forcées',
      "Filtrage `tenant_id` imposé au niveau base de données, pas juste dans l'app",
      'Le tenant courant est posé au début de chaque transaction de base de données, et les policies le lisent',
      "Le rôle de base de données de l'application n'a ni droit superutilisateur ni droit de contournement, et l'application refuse de démarrer sinon",
      "Une table de données de tenant sans sa policy d'isolation fait échouer les tests de CI",
      "Tests d'isolation des tenants à chaque exécution CI",
    ],
  },
  dataProtection: {
    title: 'Protection des données',
    body:
      'Pratiques standards, appliquées rigoureusement. Hachage robuste des mots de passe, secrets chiffrés, jetons hachés et HTTPS sur chaque connexion au cloud.',
    bullets: [
      'Les connexions à Kadratis Cloud utilisent HTTPS. En auto-hébergement, vous configurez TLS avec vos propres certificats',
      'Hachage Argon2id des mots de passe (64 Mio de mémoire) avec sels par utilisateur',
      "Secrets stockés via l'environnement, jamais dans le code",
      "Vos propres clés de fournisseur IA et identifiants d'intégration (GLPI, Netbox) chiffrés au repos en AES-256-GCM",
      "Jetons MCP et jetons de rafraîchissement de session stockés hachés, et révocables",
      "Jeton d'accès conservé en mémoire dans le navigateur, jeton de rafraîchissement dans un cookie HttpOnly",
    ],
  },
  access: {
    title: "Contrôle d'accès",
    body:
      "Permissions fines par module, par rôle. Chaque feature gate et chaque requête d'entité respecte la même matrice RBAC, y compris Kad et MCP.",
    bullets: [
      'Niveaux lecteur, contributeur, membre et administrateur par module',
      'Rôle d\'administrateur de l\'espace de travail, distinct des administrateurs de module',
      'SSO via Microsoft Entra ID ou votre serveur OpenID Connect, en cloud et auto-hébergé',
      'Authentification locale par mot de passe avec Argon2 + flux optionnel de réinitialisation',
      "Les tentatives de connexion sont limitées par adresse IP : 60 demandes de connexion par mot de passe et 60 demandes de connexion Microsoft par minute. Après 5 échecs de mot de passe sur un compte depuis une adresse IP en 15 minutes, cette adresse attend 15 minutes avant de pouvoir réessayer ce compte. Derrière un reverse proxy, les limites comptent l'adresse IP de chaque utilisateur",
      "Les jetons de session ne sont acceptés que dans l'unique algorithme de signature avec lequel Kadratis les émet",
      "Kad et MCP appliquent le même RBAC que l'UI, pas d'escalade de privilèges",
      'Tokens API limités aux utilisateurs individuels, révocables à tout moment',
    ],
  },
  audit: {
    title: "Journal d'audit",
    body:
      "Chaque modification significative est enregistrée, tout comme les connexions et les exports. Les administrateurs voient qui a changé quoi et quand, qui s'est connecté ou a échoué à le faire, et qui a exporté des données.",
    bullets: [
      "Chronologie d'activité par entité (tâches, projets, documents, etc.)",
      "Créations, modifications et désactivations enregistrées avec l'utilisateur, l'horodatage et les valeurs avant et après",
      "Modifications de rôles et d'autorisations enregistrées avec leur auteur et les valeurs avant et après",
      "Connexions, échecs de connexion, déconnexions, renouvellements de session refusés, réinitialisations de mot de passe et connexions Microsoft enregistrés avec l'adresse IP et le navigateur. Les mots de passe et les jetons ne sont jamais écrits dans le journal",
      'Exports produits par le serveur enregistrés avec qui a exporté quoi',
      'Événements de connexion et de session conservés 365 jours',
      "Les administrateurs consultent et filtrent le journal d'audit dans l'app, et l'exportent en CSV dans un format fixe que les outils de collecte de journaux lisent tel quel (jusqu'à 100 000 entrées par fichier)",
      "Les modifications faites via Kad sont enregistrées dans le même journal, avec leur origine. Les agents ont leur propre historique d'activité, avec les sources utilisées par chaque agent",
    ],
  },
  agentGovernance: {
    title: 'Gouvernance des agents',
    body:
      "Les agents agissent sous les mêmes contrôles que tout le reste, plus des limites propres au travail autonome. Chaque action d'agent est enregistrée et limitée à ce que vous avez autorisé, et vous pouvez arrêter un agent à tout moment. Chaque agent démarre avec tous ses types d'action soumis à votre approbation. Vous décidez quand un type passe en automatique, avec le bilan de l'agent (propositions examinées, taux d'acceptation, jours d'activité) affiché à côté du choix.",
    bullets: [
      "Les agents n'agissent qu'à travers des opérations définies, sans accès direct à la base de données ni au shell",
      "Chaque agent limité aux opérations que vous autorisez. Qui peut configurer les agents ou examiner leur travail suit les mêmes rôles que le reste de l'application",
      "Chaque action d'agent enregistrée dans l'historique d'activité de l'agent, conservé 30 jours par défaut et réglable de 7 à 90 jours",
      "Les réponses portent les sources utilisées par l'agent, pour qu'une décision puisse être vérifiée",
      "Mettez n'importe quel agent en pause immédiatement, un par un ou tous à la fois",
      'Des plafonds de dépense par agent maintiennent le coût de fonctionnement borné',
      "Les fonctions d'IA sont désactivées par défaut. Dans le cloud, le modèle intégré ne reçoit aucune donnée tant que l'espace de travail n'a pas accepté son fournisseur et son lieu de traitement, tous deux indiqués dans l'application. Un administrateur les confirme, et une nouvelle confirmation est demandée si l'un des deux change. Vous pouvez utiliser votre propre fournisseur de modèle à la place",
    ],
  },
  supplyChain: {
    title: "Chaîne d'approvisionnement logicielle",
    body:
      'Kadratis est construit à partir du code source public, et sa construction est contrôlée à chaque modification. Vous pouvez vérifier ce qui est livré.',
    bullets: [
      "L'image de l'API qui s'exécute contient seulement l'application compilée et ses dépendances de production, sans sources ni outils de développement",
      "Les conteneurs tournent avec des privilèges réduits : l'API s'exécute sous un utilisateur sans privilège, et les conteneurs abandonnent les capacités Linux dont ils n'ont pas besoin sans pouvoir en acquérir de nouvelles",
      "Le conteneur web envoie les en-têtes de sécurité standard (Content Security Policy, X-Frame-Options et d'autres) et n'annonce pas sa version de nginx",
      'Les images de base sont épinglées sur un condensat (digest) fixe. Les mises à jour arrivent sous forme de pull requests qui passent les mêmes contrôles que toute autre modification',
      "Chaque version publiée est accompagnée d'un inventaire des composants (CycloneDX) du backend, du frontend et du site web, de la liste des paquets de l'image de l'API et d'un fichier de notices tierces",
      "Les licences des dépendances de production sont vérifiées à chaque fusion, et une dépendance sans licence ou avec une licence non acceptée bloque la fusion",
      'Les actions de CI sont épinglées sur des hachages de commit complets, et le jeton des workflows est en lecture seule par défaut',
    ],
  },
  deployment: {
    title: 'Auto-hébergement',
    body: 'Vous choisissez l’infrastructure et assurez l’exploitation. Le support standard et le support Entreprise sont tous deux disponibles sur site.',
    bullets: [
      "Le code source complet est public, et vous l'exécutez vous-même avec Docker Compose ou Kubernetes, à partir des images publiées ou construites par vos soins",
      "Aucun appel sortant obligatoire pour les fonctions de base, Kadratis peut donc tourner sans accès internet",
      "Vous choisissez où il tourne et comment il est sauvegardé",
      "Les fonctions d'IA n'utilisent que le fournisseur de modèle configuré par votre administrateur",
      "Au démarrage, Kadratis avertit quand le secret de signature est court ou que le mot de passe du premier administrateur est encore une valeur d'exemple ou trop court",
      'La santé des conteneurs API et web apparaît dans la sortie de docker ps, et les journaux Docker sont plafonnés à environ 50 Mo par conteneur',
    ],
  },
  disclosure: {
    title: 'Divulgation responsable',
    body:
      "Si vous trouvez un problème de sécurité, nous voulons le savoir. Signalez-le en privé, de préférence via le signalement privé de vulnérabilités de GitHub, ou par email. Laissez-nous un délai raisonnable pour corriger, et nous vous créditerons dans l'avis sauf si vous préférez rester anonyme.",
    emailLabel: 'security@kadratis.com',
    email: 'security@kadratis.com',
  },
  cta: {
    title: 'Des questions sur la sécurité ?',
    body: "Nous partageons volontiers les détails d'architecture et passons en revue un modèle de menaces avec votre équipe sécurité.",
    primary: 'Parlons-en',
    secondary: 'Auto-hébergez et auditez le code',
  },
};

export default content;
