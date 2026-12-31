import type { FaqContent } from './types';

const content: FaqContent = {
  meta: {
    title: 'FAQ',
    description: 'Logiciel libre, support standard et support Entreprise, tarifs, essai, hébergement, sauvegardes et facturation de Kadratis.',
  },
  header: {
    eyebrow: 'FAQ',
    title: 'Questions fréquentes.',
    lead:
      'Tout ce que vous devez savoir sur Kadratis, licence, tarifs, hébergement, Kad et les agents. Si vous ne trouvez pas votre réponse, écrivez-nous.',
  },
  groups: [
    {
      label: 'Licence et open source',
      items: [
        {
          q: 'Sous quelle licence est Kadratis ?',
          a: 'Kadratis est publié sous licence <a href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener" target="_blank">AGPL v3</a>, une licence open source largement reconnue et approuvée par l\'OSI. Vous pouvez librement utiliser, modifier et distribuer le logiciel. La clause copyleft de l\'AGPL garantit que quiconque exécute une version modifiée en tant que service doit partager ses changements. Cela protège la communauté et maintient Kadratis réellement ouvert.',
        },
        {
          q: 'Puis-je utiliser Kadratis commercialement ?',
          a: 'Oui. Usage interne, commercial, SaaS externe, tout est permis. La clause copyleft n\'oblige à partager vos modifications que si vous exécutez une version modifiée comme service réseau. Un usage purement interne ne déclenche aucune obligation.',
        },
        {
          q: 'Puis-je contribuer à Kadratis ?',
          a: 'Oui, avec plaisir. Tout le code source est sur <a href="https://github.com/kanap-hq/kanap" rel="noopener" target="_blank">GitHub</a>. Issues, pull requests et discussions sont les bienvenues. Consultez CONTRIBUTING.md pour les conventions.',
        },
      ],
    },
    {
      label: 'Cloud et essai',
      items: [
        {
          q: 'Comment fonctionne l\'essai gratuit ?',
          a: "Kadratis Cloud mutualisé commence par un essai gratuit de 14 jours, sans carte bancaire, avec toutes les fonctionnalités. Vous démarrez avec des données d'exemple ou avec un espace vide ; trois parcours guidés vous font découvrir le budget, la cartographie et les projets, et Kad peut vous aider à importer vos données. Vous pouvez aussi planifier depuis votre espace un appel découverte de trente minutes.",
        },
        {
          q: 'Que se passe-t-il à la fin de mon essai ?',
          a: 'Votre espace reste consultable et exportable pendant trente jours après l’essai. Vous pouvez le réactiver depuis la page Facturation. Sans souscription, il est supprimé de la plateforme à l’issue de ces trente jours. Les copies de sauvegarde suivent leur propre durée de conservation.',
        },
        {
          q: "Qu'est-ce que l'appel découverte ?",
          a: "Un appel de trente minutes en visioconférence, gratuit et sans engagement, à planifier quand vous le voulez depuis votre espace d'essai. Nous regardons votre situation, vos objectifs et ce que Kadratis peut y apporter.",
        },
        {
          q: 'Quelle est la différence entre cloud et auto-hébergé ?',
          a: 'En auto-hébergement, vous gérez l’infrastructure, les mises à jour et les sauvegardes. Avec Kadratis Cloud, nous nous en chargeons. Le cloud mutualisé inclut le support standard. Le support Entreprise couvre votre installation sur site ou inclut une instance de production dédiée.',
        },
        {
          q: 'Où sont hébergées mes données et mes sauvegardes ?',
          a: 'Le cloud mutualisé fonctionne en Allemagne, avec une sauvegarde chiffrée chaque nuit en France. Le cloud dédié est hébergé en France par défaut. Pour les sauvegardes chiffrées du cloud dédié, vous choisissez votre propre stockage compatible S3 ou Hetzner en Allemagne. <a href="/fr/security#cloud">Hébergement et sécurité</a>',
        },
        {
          q: 'Comment suivre la disponibilité de Kadratis Cloud ?',
          a: 'Consultez la <a href="https://status.kadratis.com/">page d’état du service</a> pour suivre la disponibilité du cloud mutualisé et du site public.',
        },
      ],
    },
    {
      label: 'Support standard et support Entreprise',
      items: [
        {
          q: 'Que comprend le support standard ?',
          a: 'Le support standard coûte 2 490 € HT par an, sur vos serveurs ou avec Kadratis Cloud mutualisé. Le paiement mensuel à 249 € HT est réservé au cloud mutualisé. Il couvre la production, avec assistance prioritaire par e-mail et couverture des versions pendant 90 jours. En cas d’incident bloquant, l’équipe répond sous un jour ouvré. Écrivez à <a href="mailto:support@kadratis.com">support@kadratis.com</a>.',
        },
        {
          q: 'Que change le support Entreprise ?',
          a: 'Pour 12 490 € HT par an, votre contrat couvre la production et la recette, sur site ou en cloud dédié. L’installation standard est comprise. En cloud dédié, nous livrons votre instance. Sur site, nous guidons votre équipe jusqu’à la mise en service, sur une machine virtuelle dédiée, selon la <a href="https://doc.kadratis.com/fr/on-premise/installation-example/">procédure recommandée</a>. Les autres architectures, la reprise de données et la formation font l’objet d’une prestation à part. Les versions sont couvertes un an. Une note de mise à jour est rédigée pour votre installation. Chaque trimestre, nous faisons le point sur les engagements de support, les prochaines versions et vos priorités d’évolution. Vos demandes d’évolution sont étudiées et traitées en priorité. L’hébergement sur une infrastructure qualifiée SecNumCloud est une option payante sur devis.',
        },
        {
          q: 'Comment un incident bloquant est-il traité en Entreprise ?',
          a: 'Nous nous engageons à prendre en charge l’incident sous 4 heures ouvrées. Nos objectifs sont de proposer un contournement sous 1 jour ouvré et un correctif sous 5 jours ouvrés. Vous pouvez aussi demander une escalade par téléphone et un diagnostic en visioconférence.',
        },
      ],
    },
    {
      label: 'Facturation',
      items: [
        {
          q: 'Puis-je payer par facture ?',
          a: 'Le support standard se souscrit en ligne. Pour les abonnements annuels en euros de plus de 1 000 €, vous pouvez régler par virement à 30 jours sur facture. Pour le support Entreprise, <a href="/fr/contact">contactez-nous</a> afin de définir votre contrat.',
        },
        {
          q: 'Puis-je passer de l\'auto-hébergement au cloud hébergé ?',
          a: 'Oui. Kadratis est le même produit dans les deux modes. Contactez-nous si vous voulez passer de l\'auto-hébergement au cloud hébergé, ou si vous avez besoin d\'un export pour opérer la plateforme vous-même.',
        },
        {
          q: 'Puis-je annuler mon abonnement ?',
          a: 'Pour le cloud mutualisé, vous pouvez résilier depuis la page Facturation. L’abonnement reste actif jusqu’à la fin de la période en cours. Pour le support Entreprise, les modalités sont précisées dans votre contrat.',
        },
      ],
    },
    {
      label: 'Kad (assistant IA)',
      items: [
        {
          q: 'Quelle est la différence entre les messages Kad inclus et Bring Your Own Key ?',
          a: 'Kadratis Cloud mutualisé inclut 1 500 messages Kad par mois, avec un modèle que nous avons choisi et testé avec Kadratis. Avec le support Entreprise, Kadratis Cloud dédié en inclut 10 000 par mois. Pour des réponses encore plus performantes, l\'option Bring Your Own Key vous permet de connecter les modèles de pointe d\'OpenAI, Anthropic ou de tout fournisseur compatible. BYOK vous laisse aussi choisir le fournisseur qui traite vos requêtes, et supprime toute limite de messages.',
        },
        {
          q: 'Comment puis-je contrôler Kad ?',
          a: 'Au niveau de l\'espace de travail, un administrateur active ou désactive Kad, et la recherche web et MCP s\'activent ou se désactivent séparément. Au niveau utilisateur, les permissions par rôle décident qui peut utiliser Kad et quels modules il peut lire. Faire une modification demande le niveau membre sur Kad et sur le module, et chaque modification est présentée en aperçu que l\'utilisateur confirme. L\'accès MCP est en lecture seule. Le RBAC est toujours appliqué, Kad ne voit jamais plus que ce qui est permis à l\'utilisateur.',
        },
        {
          q: 'Comment connecter Claude ou un autre assistant IA à Kadratis ?',
          a: 'Par le serveur MCP de Kadratis, en lecture seule, de deux façons. Claude, Claude Desktop et Claude Code se connectent sans clé : collez votre adresse Kadratis comme connecteur personnalisé, connectez-vous avec votre compte Kadratis et cliquez sur Autoriser. Chaque personne lit alors avec ses propres droits. Les autres assistants, comme Cursor ou vos scripts, utilisent une clé API créée par un administrateur. Sur une installation auto-hébergée, la connexion sans clé depuis Claude et Claude Desktop demande que Kadratis soit joignable depuis Internet en HTTPS. Claude Code et les clés API fonctionnent aussi sur un réseau interne.',
        },
      ],
    },
    {
      label: 'Agents (automatisation IA)',
      items: [
        {
          q: 'Les agents sont-ils autonomes ?',
          a: "Oui, par conception. Un agent démarre supervisé : il propose des actions et vous les passez en revue. À mesure que Kadratis mesure la fréquence à laquelle il voit juste, vous lui accordez plus d'autonomie, jusqu'à ce qu'il traite le travail courant seul et ne remonte que ce qui exige une personne. Vous décidez jusqu'où cela va.",
        },
        {
          q: "Comment contrôler ce qu'un agent peut faire ?",
          a: "Vous définissez le niveau d'autonomie de chaque agent et le limitez aux opérations que vous autorisez. Les agents n'agissent qu'à travers des opérations définies, sans accès direct à la base de données ni au shell. Chaque action est enregistrée, vous pouvez mettre n'importe quel agent en pause immédiatement, et vous pouvez plafonner ce qu'un agent dépense pour le LLM.",
        },
        {
          q: 'Puis-je confier un vrai travail à un agent ?',
          a: "C'est précisément le rôle des contrôles. Un agent raisonne sur vos propres données IT plutôt que de deviner, cite les sources qu'il a utilisées et enregistre chaque action dans son historique d'activité. Il gagne en autonomie en faisant ses preuves sur des tâches réelles, et vous pouvez l'arrêter à tout moment.",
        },
        {
          q: "Avec quels outils les agents travaillent-ils aujourd'hui ?",
          a: "Aujourd'hui, un centre de services. Un agent autonome traite un vrai centre de services en production, ce qui valide le modèle. Le runtime est conçu pour piloter d'autres systèmes, supervision, virtualisation, annuaires et plus encore, chacun derrière un connecteur.",
        },
        {
          q: 'Puis-je écrire mon propre agent ou connecteur ?',
          a: "Oui. Le code est ouvert, et le raisonnement d'un agent est tenu séparé de la façon dont il dialogue avec un outil donné. Vous pouvez écrire un connecteur pour le système dont vous avez besoin, ou modifier le fonctionnement d'un agent, puisque vous disposez de tout le code source. Si vous préférez que nous construisions un connecteur, contactez-nous.",
        },
        {
          q: 'Les agents sont-ils inclus dans la version open source gratuite ?',
          a: "Oui. Les agents font partie du produit open source sous AGPL v3, sans verrou fonctionnel sur l'IA. Vous apportez votre propre clé LLM, comme avec Kad. Auto-hébergez toute la plateforme gratuitement, agents compris.",
        },
        {
          q: "Combien coûte l'exécution des agents ?",
          a: "Les agents utilisent un LLM, vous apportez donc votre propre clé et payez votre fournisseur pour ce qu'ils consomment. Kadratis en lui-même est gratuit à auto-héberger. Vous gardez le coût prévisible avec un plafond de dépense par agent.",
        },
        {
          q: 'Les actions des agents restent-elles sur mes propres serveurs ?',
          a: "Sur un déploiement auto-hébergé, oui. Le moteur des agents et leurs actions se déroulent au sein de votre propre déploiement. Le seul contenu de tickets et de documents qui en sort est ce que l'agent envoie au fournisseur LLM que vous choisissez, et rien si vous faites tourner le modèle sur vos propres serveurs. Si vous activez la recherche web, de courtes requêtes partent vers le fournisseur de recherche, sans les références d'éléments, les identifiants ni les adresses e-mail.",
        },
      ],
    },
  ],
  cta: {
    title: 'Encore des questions ?',
    body: 'Écrivez-nous, nous lisons chaque message.',
    primary: 'Nous contacter',
    secondary: 'Essai gratuit',
  },
};

export default content;
