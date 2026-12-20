import type { ContactContent } from './types';

const content: ContactContent = {
  meta: {
    title: 'Contacto',
    description: 'Contacte con Kadratis para una demostración, soporte Enterprise, nube dedicada o consultas de despliegue. Respondemos en un día laborable.',
  },
  header: {
    eyebrow: 'Contacto',
    title: 'Nos encantaría saber de usted.',
    lead: 'Cuéntenos su proyecto si desea una demostración, asesoramiento sobre el despliegue o un contrato de soporte Enterprise.',
  },
  responsePromise: 'Respuesta en un día hábil',
  highlightsLabel: 'En qué podemos ayudar',
  highlights: [
    'Demos de producto y orientación en el onboarding',
    'Solicitudes de conectores y agentes (díganos en qué sistema necesita que trabaje un agente)',
    'Coordinación de compras y facturación',
    'Consejo de instalación y actualización en autoalojado',
    'Soporte Enterprise y nube dedicada',
  ],
  form: {
    nameLabel: 'Nombre completo',
    emailLabel: 'Email profesional',
    companyLabel: 'Empresa',
    messageLabel: '¿En qué podemos ayudar?',
    messagePlaceholder: 'Cuéntenos brevemente qué busca.',
    captchaLabel: 'Verificación de seguridad',
    submitLabel: 'Enviar mensaje',
    submitting: 'Enviando…',
    successTitle: 'Mensaje enviado.',
    successBody: 'Le responderemos en un día hábil.',
    errorGeneric: 'Algo ha fallado. Inténtelo de nuevo o escriba directamente a contact@kadratis.com.',
  },
  alternate: {
    label: '¿Prefiere el email directo?',
    email: 'contact@kadratis.com',
  },
};

export default content;
