import type { OfferContent } from './types';

const content: OfferContent = {
  meta: {
    title: 'Planes y precios',
    description: 'Compare el software libre, el soporte estándar y el soporte Enterprise. Alojamiento propio o Kadratis Cloud compartido o dedicado, sin coste por usuario ni por empresa.',
  },
  header: {
    eyebrow: 'Planes y precios',
    title: 'Un mismo software, tres niveles de servicio',
    lead: 'Todas las funciones están incluidas, sin límite de usuarios ni de empresas. Aloje Kadratis en sus servidores o deje la gestión en nuestras manos.',
  },

  levels: [
    {
      title: 'Usted trabaja con autonomía',
      plans: [
        {
          name: 'Autoalojado',
          badge: 'Open source',
          target: 'Usuarios ilimitados · espacios de trabajo ilimitados',
          price: '0 €',
          period: '',
          subPrice: 'Gratis para siempre',
          features: [
            'Funcionalidad completa, sin límites',
            'Kad y agentes incluidos, sin feature gate de IA',
            'Su propia clave LLM para Kad y agentes',
            'Sus datos permanecen en su infraestructura',
            'Despliegue con Docker Compose en minutos',
            'Open source bajo AGPL v3',
            'Soporte comunitario vía GitHub issues',
          ],
          ctaLabel: 'Desplegar desde GitHub',
          ctaHref: 'https://github.com/kanap-hq/kanap',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Nuestro equipo le responde',
      plans: [
        {
          name: 'Soporte autoalojado',
          badge: 'Soporte estándar',
          target: 'Usuarios ilimitados · espacios de trabajo ilimitados',
          price: '2 490 €',
          period: '/año',
          subPrice: 'Facturación anual',
          features: [
            'Todo lo de Autoalojado',
            { label: 'Suscripción en línea según las condiciones generales de Kadratis', href: '/sales' },
            'Soporte prioritario por correo para producción',
            'Si una incidencia bloquea la producción, respondemos en un día laborable',
            'Ayuda con la instalación y las actualizaciones',
            'Cobertura de versiones durante 90 días',
            'Más del 20 % de descuento en consultoría',
            'Apoya el proyecto open source',
          ],
          ctaLabel: 'Suscribirse',
          ctaHref: '#support-invoice',
          ctaVariant: 'primary',
        },
        {
          name: 'Kadratis Cloud',
          badge: 'Nube compartida · soporte estándar',
          target: 'Usuarios ilimitados',
          price: '249 €',
          period: '/mes',
          subPrice: 'o 2 490 €/año (2 meses gratis)',
          features: [
            'Todo lo de Autoalojado',
            'Alojamos, actualizamos y respaldamos Kadratis por usted',
            { label: 'Alojamiento en Alemania y copias cifradas en Francia', href: '/security#cloud' },
            '1 500 mensajes Kad/mes incluidos, o su propia clave, sin límite',
            'Soporte estándar con atención prioritaria por correo',
            'Más del 20 % de descuento en consultoría',
            'Apoya el proyecto open source',
          ],
          ctaLabel: 'Empezar prueba gratuita',
          ctaHref: '/trial/start',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Asumimos compromisos',
      plans: [
        {
          name: 'Soporte Enterprise',
          badge: 'En sus servidores o en nube dedicada con compromisos de servicio',
          highlight: 'Una nota de actualización redactada para su instalación',
          price: '12 490 €',
          period: 'sin IVA/año',
          subPrice: 'Precio único, usuarios y empresas ilimitados',
          featured: true,
          features: [
            'Todo lo incluido en el soporte estándar',
            'Contrato adaptado a su organización con compromisos de servicio específicos para su instalación',
            'Cobertura de producción y del entorno de pruebas de aceptación',
            'En caso de incidencia bloqueante, comenzamos a atenderla en un máximo de 4 horas laborables. Nuestro objetivo es ofrecer una solución provisional en 1 día laborable y una corrección en 5 días laborables',
            'Escalado telefónico y diagnóstico por videollamada en casos urgentes',
            'Actualizaciones a su ritmo, con un año de cobertura por versión',
            'Reunión trimestral sobre plazos cumplidos, próximas versiones y mejoras que priorizamos con usted',
            { label: 'Kadratis Cloud dedicado sin coste adicional. Una instancia de producción de tamaño estándar exclusiva para su organización, en Francia por defecto', href: '/security#dedicated' },
            { label: 'Contáctenos para el alojamiento en un servicio de infraestructura cualificado SecNumCloud', href: '/contact' },
          ],
          ctaLabel: 'Contactar',
          ctaHref: '/contact',
          ctaVariant: 'primary',
        },
      ],
    },
  ],
  comparison: 'El soporte estándar se contrata según nuestras condiciones. El soporte Enterprise se adapta a las suyas.',

  openSourceBanner: {
    title: 'Realmente open source, AGPL v3',
    body:
      'Todo el código fuente de Kadratis está en GitHub. Léalo, audítelo, amplíelo, contribuya de vuelta. AGPL v3 garantiza que el código siga abierto, para todos. Sin forks propietarios, sin bloqueo.',
    linkLabel: 'Leer la licencia',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  services: {
    title: 'Experiencia y asesoría a su ritmo',
    intro: 'Kadratis está diseñado para una adopción autoservicio. Si quiere ir más rápido, los planes de pago incluyen soporte prioritario y una tarifa de consultoría reducida.',
    support: {
      title: 'Soporte prioritario',
      subtitle: 'Incluido con cualquier plan de pago',
      body: 'Su equipo se comunica directamente con el nuestro por escrito. El soporte Enterprise añade escalado telefónico y diagnóstico por videollamada para urgencias.',
      items: [
        'Bugs, errores, caídas, problemas de acceso',
        'Ayuda con la instalación on-prem',
        'Preguntas «¿es el comportamiento esperado?»',
        'Aclaraciones rápidas',
      ],
    },
    consulting: {
      title: 'Consultoría',
      subtitle: 'De pago · facturada por jornada',
      body: 'A cargo de un CIO experimentado, que conoce sus retos desde dentro. Ayuda opcional para sacar más valor de Kadratis: llamadas programadas, trabajo más profundo, asesoramiento, funcionalidades a medida. Tarifa: 1 150 € la jornada, 900 € para clientes con contrato de soporte o alojamiento.',
      items: [
        'Instalación, configuración, onboarding, formación',
        'Diseño de flujos de trabajo y buenas prácticas',
        'Asesoramiento a CIO sobre su modelo de gobernanza de TI',
        'Desarrollo de funcionalidades específicas para sus necesidades',
        'Llamadas de consultoría programadas',
      ],
    },
  },

  pilot: {
    title: 'Piloto guiado',
    subtitle: '2 900 € precio fijo',
    body: 'Un compromiso que pone a su equipo en marcha con Kadratis: lo instalamos con usted, traemos sus datos, formamos a su gente y su primer agente queda trabajando.',
    items: [
      'Instalación en sus servidores, o puesta en marcha alojada',
      'Le ayudamos a importar sus primeros datos clave',
      'Formación y onboarding de su equipo',
      'Configuración de Kad y de los agentes',
      'Puesta en marcha de las integraciones (Entra ID, Claude o ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Contáctenos',
    ctaHref: '/contact',
    note: 'Lo definimos juntos en una llamada de 30 minutos.',
  },

  supportInvoice: {
    title: 'Solicite su factura',
    eyebrow: 'Soporte autoalojado',
    body:
      'Crearemos su factura anual de Soporte autoalojado y la enviaremos a su email de facturación. Tras el pago, obtiene acceso a los servicios de soporte profesional.',
    companyLabel: 'Nombre de la empresa',
    contactLabel: 'Nombre del contacto',
    billingEmailLabel: 'Email de facturación',
    countryLabel: 'País',
    vatLabel: 'NIF-IVA',
    vatHelpEu: 'Obligatorio para una empresa de la Unión Europea.',
    address1Label: 'Dirección línea 1',
    address2Label: 'Dirección línea 2 (opcional)',
    cityLabel: 'Ciudad',
    postalCodeLabel: 'Código postal',
    termsAccept: 'Acepto las',
    termsLink: 'condiciones generales de venta',
    captchaLabel: 'Verificación de seguridad',
    submitLabel: 'Solicitar factura',
    submittingLabel: 'Preparando la solicitud de factura...',
    requiredHint: 'Los campos marcados con * son obligatorios.',
    doneTitle: 'Factura solicitada',
    doneSent: 'Hemos enviado la factura {number} a {email}.',
    doneSentNoNumber: 'Hemos enviado la factura a {email}.',
    doneOpen: 'También puede abrirla ahora.',
    successLinkLabel: 'Abrir factura',
    doneClose: 'Cerrar',
    errorGeneric: 'No pudimos enviar su solicitud de factura. Inténtelo de nuevo o contacte con contact@kadratis.com.',
    errorRequired: 'Complete todos los campos obligatorios.',
    errorVatRequired: 'Introduzca su NIF-IVA. Es obligatorio para una empresa de la Unión Europea.',
    errorVatInvalid: 'Este NIF-IVA no corresponde al formato del país seleccionado.',
    errorTerms: 'Acepte las condiciones generales de venta para solicitar la factura.',
    closeLabel: 'Cerrar formulario',
  },

  faqTeaser: {
    title: 'Preguntas frecuentes',
    body: 'Licencia, autoalojamiento, nube, Kad, soporte y facturación. Todo respondido.',
    ctaLabel: 'Leer las FAQ',
  },

  cta: {
    title: '¿Listo para empezar?',
    body:
      'Despliegue Kadratis usted mismo gratis, o pruebe la versión alojada si quiere que la operemos nosotros.',
    primary: 'Desplegar gratis',
    secondary: 'Probar nube alojada',
  },
};

export default content;
