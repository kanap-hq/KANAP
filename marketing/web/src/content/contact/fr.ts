import type { ContactContent } from './types';

const content: ContactContent = {
  meta: {
    title: 'Contact',
    description: 'Contactez Kadratis pour une démo, le support Entreprise, le cloud dédié ou une question de déploiement. Réponse sous un jour ouvré.',
  },
  header: {
    eyebrow: 'Contact',
    title: 'On a hâte de vous lire.',
    lead: 'Pour une démo, une question sur le déploiement ou un contrat de support Entreprise, parlez-nous de votre projet.',
  },
  responsePromise: 'Réponse sous un jour ouvré',
  highlightsLabel: 'Ce sur quoi nous pouvons aider',
  highlights: [
    'Démos produit et accompagnement à la prise en main',
    "Demandes de connecteurs et d'agents (dites-nous sur quel système vous voulez qu'un agent travaille)",
    'Coordination achats et facturation',
    'Installation et mises à niveau en auto-hébergement',
    'Support Entreprise et cloud dédié',
  ],
  form: {
    nameLabel: 'Nom complet',
    emailLabel: 'Email professionnel',
    companyLabel: 'Entreprise',
    messageLabel: 'Comment pouvons-nous aider ?',
    messagePlaceholder: 'Dites-nous en quelques mots ce que vous cherchez.',
    captchaLabel: 'Vérification de sécurité',
    submitLabel: 'Envoyer le message',
    submitting: 'Envoi…',
    successTitle: 'Message envoyé.',
    successBody: 'Nous vous répondrons sous un jour ouvré.',
    errorGeneric: 'Une erreur est survenue. Réessayez ou écrivez directement à contact@kadratis.com.',
  },
  alternate: {
    label: 'Vous préférez l\'email direct ?',
    email: 'contact@kadratis.com',
  },
};

export default content;
