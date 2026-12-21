import type { OfferContent } from './types';

const content: OfferContent = {
  meta: {
    title: 'Offre et tarifs',
    description: 'Comparez le logiciel libre, le support standard et le support Entreprise. Auto-hébergement, Kadratis Cloud mutualisé ou dédié, sans frais par utilisateur ni par société.',
  },
  header: {
    eyebrow: 'Offre et tarifs',
    title: 'Un même logiciel, trois niveaux de service',
    lead: 'Toutes les fonctionnalités sont incluses, sans limite d’utilisateurs ni de sociétés. Hébergez Kadratis chez vous ou confiez-nous son exploitation.',
  },

  levels: [
    {
      title: 'Vous êtes autonome',
      name: 'Auto-hébergé',
      badge: 'Open source',
      price: '0 €',
      subPrice: 'Gratuit à vie',
      groups: [
        {
          features: [
            'Toutes les fonctionnalités, sans plafond',
            'Utilisateurs illimités',
            'Kad et agents inclus, sans verrou fonctionnel sur l\'IA',
            'Apportez votre propre clé LLM pour Kad et les agents',
            'Vos données restent sur votre infrastructure',
            'Déploiement Docker Compose en quelques minutes',
            'Open source sous licence AGPL v3',
            'Support communautaire via GitHub issues',
          ],
        },
      ],
      action: { label: 'Déployer depuis GitHub', href: 'https://github.com/kanap-hq/kanap' },
    },
    {
      title: 'L’équipe Kadratis vous accompagne',
      name: 'Support standard',
      badge: 'Sur vos serveurs ou en cloud mutualisé',
      price: '2 490 €',
      period: 'HT/an',
      subPrice: 'Le même tarif annuel pour les deux formules.',
      groups: [
        {
          headline: 'Support prioritaire par e-mail pour la production',
          lines: [
            'En cas d’incident bloquant, l’équipe Kadratis vous répond sous un jour ouvré.',
            'Chaque version est couverte pendant 90 jours.',
          ],
        },
        {
          features: [
            'Souscription en ligne.',
            'Plus de 20 % de remise sur le conseil.',
            { label: 'En cloud mutualisé, hébergement en Allemagne et sauvegardes chiffrées en France.', href: '/security#cloud' },
            'Avec votre propre clé, les messages Kad sont illimités.',
            'Votre abonnement soutient le projet open source.',
          ],
        },
      ],
      hosting: {
        question: 'Qui héberge Kadratis ?',
        selfHosted: {
          title: 'Vous, sur vos serveurs',
          description: 'Nous vous aidons à installer et à mettre à jour Kadratis.',
          subscribe: 'Souscrire au support',
        },
        cloud: {
          title: 'Nous, sur Kadratis Cloud mutualisé',
          monthly: 'Également disponible à 249 € HT/mois',
          description: 'Nous hébergeons, mettons à jour et sauvegardons Kadratis pour vous.',
          messages: '1 500 messages Kad par mois inclus.',
          trial: 'Essayer le cloud gratuitement',
        },
      },
    },
    {
      title: 'L’équipe Kadratis s’engage à vos côtés',
      name: 'Support Entreprise',
      badge: 'Sur site ou cloud dédié, avec engagements de service',
      price: '12 490 €',
      period: 'HT/an',
      subPrice: 'Tarif unique, suivi personnalisé',
      groups: [
        {
          features: [
            'Point trimestriel sur les engagements de support, les prochaines versions et vos priorités d’évolution',
            { label: 'Une note de mise à jour rédigée spécifiquement pour votre installation', highlight: true },
          ],
        },
        {
          headline: 'Un contrat adapté à votre organisation',
          lines: ['Délais en cas d’incident bloquant'],
          deadlines: [
            { label: 'Prise en charge garantie', time: '4 heures ouvrées' },
            { label: 'Objectif de contournement', time: '1 jour ouvré' },
            { label: 'Objectif de correctif', time: '5 jours ouvrés' },
          ],
        },
        {
          features: [
            'Tout ce qui est inclus dans le support standard',
            'Production et recette couvertes',
            'Escalade par téléphone et diagnostic en visioconférence pour les urgences',
            'Mises à jour à votre rythme, versions couvertes un an',
          ],
        },
      ],
      hosting: {
        question: 'Qui héberge Kadratis ?',
        selfHosted: {
          title: 'Vous, sur vos serveurs',
          description: 'Nous adaptons nos engagements de service à votre installation.',
        },
        cloud: {
          title: 'Nous, sur Kadratis Cloud dédié',
          description: 'Une instance de production vous est réservée, en France par défaut, sans supplément.',
          href: '/security#dedicated',
          backups: 'Sauvegardes chiffrées chez un autre hébergeur ou sur votre propre infrastructure.',
          messages: '10 000 messages Kad par mois inclus.',
        },
      },
      action: { label: 'Nous contacter', href: '/contact' },
      note: { label: 'L’hébergement sur une infrastructure qualifiée SecNumCloud est une option payante sur devis.', href: '/contact' },
    },
  ],
  comparison: 'Dès le support standard, vous bénéficiez d’un accès prioritaire à l’équipe Kadratis. Avec le support Entreprise, nous adaptons nos engagements à votre organisation et à votre rythme de mise à jour.',

  openSourceBanner: {
    title: 'Véritablement open source, AGPL v3',
    body:
      'Tout le code source de Kadratis est sur GitHub. Lisez-le, auditez-le, étendez-le, contribuez. L\'AGPL v3 garantit que le code reste ouvert, pour tout le monde. Pas de fork propriétaire, pas d\'enfermement.',
    linkLabel: 'Lire la licence',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  services: {
    title: 'Expertise et conseil à votre rythme',
    intro: 'Kadratis est conçu pour une adoption autonome. Si vous voulez aller plus vite, les offres payantes incluent le support prioritaire et un tarif de conseil réduit.',
    support: {
      title: 'Support prioritaire',
      subtitle: 'Inclus avec tout plan payant',
      body: 'Votre équipe échange directement avec la nôtre par écrit. Le support Entreprise ajoute l’escalade téléphonique et le diagnostic en visioconférence pour les urgences.',
      items: [
        'Bugs, erreurs, incidents, problèmes d\'accès',
        'Aide à l\'installation auto-hébergée',
        'Questions « est-ce le comportement attendu ? »',
        'Clarifications rapides',
      ],
    },
    consulting: {
      title: 'Conseil',
      subtitle: 'Payant · facturé à la journée',
      body: 'Assuré par un DSI expérimenté, qui connaît vos enjeux de l\'intérieur. Aide optionnelle pour tirer plus de valeur de Kadratis : appels programmés, travail approfondi, advisory, fonctionnalités développées pour vous. Tarif : 1 150 € la journée, 900 € pour les clients sous contrat de support ou d\'hébergement.',
      items: [
        'Installation, configuration, onboarding, formation',
        'Conception de workflows et bonnes pratiques',
        'Advisory CIO sur votre modèle de gouvernance IT',
        'Développement de fonctionnalités spécifiques à vos besoins',
        'Les appels de conseil se planifient à l’avance',
      ],
    },
  },

  pilot: {
    title: 'Pilote accompagné',
    subtitle: '2 900 € forfait',
    body: 'Un engagement qui lance votre équipe sur Kadratis : nous l\'installons avec vous, importons vos données, formons vos équipes et laissons votre premier agent au travail.',
    items: [
      'Installation sur vos serveurs, ou mise en place hébergée',
      'Nous vous aidons à importer vos premières données clés',
      'Formation et onboarding de votre équipe',
      'Configuration de Kad et des agents',
      'Mise en place des intégrations (Entra ID, Claude ou ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Contactez-nous',
    ctaHref: '/contact',
    note: 'Nous le cadrons ensemble lors d\'un appel de 30 minutes.',
  },

  supportInvoice: {
    title: 'Demander votre facture',
    eyebrow: 'Support standard sur vos serveurs',
    body:
      'Nous vous enverrons la facture annuelle à l’adresse de facturation indiquée. Dès réception du paiement, votre équipe bénéficie du support standard pour son installation.',
    companyLabel: 'Nom de l’entreprise',
    contactLabel: 'Nom du contact',
    billingEmailLabel: 'Email de facturation',
    countryLabel: 'Pays',
    vatLabel: 'Numéro de TVA',
    vatHelpEu: 'Obligatoire pour une entreprise de l’Union européenne.',
    address1Label: 'Adresse ligne 1',
    address2Label: 'Adresse ligne 2 (facultatif)',
    cityLabel: 'Ville',
    postalCodeLabel: 'Code postal',
    termsAccept: 'J’accepte les',
    termsLink: 'conditions générales de vente',
    captchaLabel: 'Vérification de sécurité',
    submitLabel: 'Demander la facture',
    submittingLabel: 'Préparation de la demande de facture...',
    requiredHint: 'Les champs marqués * sont obligatoires.',
    doneTitle: 'Facture demandée',
    doneSent: 'Nous avons envoyé la facture {number} à {email}.',
    doneSentNoNumber: 'Nous avons envoyé la facture à {email}.',
    doneOpen: 'Vous pouvez aussi l’ouvrir dès maintenant.',
    successLinkLabel: 'Ouvrir la facture',
    doneClose: 'Fermer',
    errorGeneric: 'Impossible d’envoyer la demande de facture. Réessayez ou contactez contact@kadratis.com.',
    errorRequired: 'Veuillez remplir tous les champs obligatoires.',
    errorVatRequired: 'Saisissez votre numéro de TVA. Il est obligatoire pour une entreprise de l’Union européenne.',
    errorVatInvalid: 'Ce numéro de TVA ne correspond pas au format du pays choisi.',
    errorTerms: 'Acceptez les conditions générales de vente pour demander la facture.',
    closeLabel: 'Fermer le formulaire',
  },

  faqTeaser: {
    title: 'Questions fréquentes',
    body: 'Licence, auto-hébergement, cloud, Kad, support et facturation. Toutes nos réponses.',
    ctaLabel: 'Lire la FAQ',
  },

  cta: {
    title: 'Prêt à démarrer ?',
    body:
      'Déployez Kadratis vous-même gratuitement, ou essayez la version hébergée si vous voulez nous confier l\'exploitation.',
    primary: 'Déployer gratuitement',
    secondary: 'Essayer le cloud hébergé',
  },
};

export default content;
