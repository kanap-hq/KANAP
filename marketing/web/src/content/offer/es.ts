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
      name: 'Autoalojado',
      badge: 'Open source',
      target: 'Usuarios ilimitados · espacios de trabajo ilimitados',
      price: '0 €',
      subPrice: 'Gratis para siempre',
      groups: [
        {
          features: [
            'Funcionalidad completa, sin límites',
            'Kad y agentes incluidos, sin feature gate de IA',
            'Su propia clave LLM para Kad y agentes',
            'Sus datos permanecen en su infraestructura',
            'Despliegue con Docker Compose en minutos',
            'Open source bajo AGPL v3',
            'Soporte comunitario vía GitHub issues',
          ],
          action: { label: 'Desplegar desde GitHub', href: 'https://github.com/kanap-hq/kanap' },
        },
      ],
    },
    {
      title: 'El equipo de Kadratis le acompaña',
      name: 'Soporte estándar',
      badge: 'En sus servidores o en la nube compartida',
      price: '2 490 €',
      period: 'sin IVA/año',
      subPrice: 'El mismo precio anual para ambas modalidades.',
      standard: {
        priority: 'Soporte prioritario por correo para producción',
        response: 'Si una incidencia bloquea la producción, el equipo de Kadratis le responde en un día laborable.',
        versions: 'Cubrimos cada versión durante 90 días.',
        question: '¿Quién aloja Kadratis?',
        selfHosted: {
          title: 'Usted, en sus servidores',
          description: 'Le ayudamos a instalar y actualizar Kadratis.',
          subscribe: 'Contratar soporte',
        },
        cloud: {
          title: 'Nosotros, en Kadratis Cloud compartido',
          monthly: 'También disponible por 249 € al mes sin IVA',
          description: 'Nos encargamos del alojamiento, las actualizaciones y las copias de seguridad de Kadratis.',
          messages: 'Incluye 1 500 mensajes de Kad al mes.',
          trial: 'Probar Kadratis Cloud gratis',
        },
        more: {
          title: 'Otras ventajas y condiciones',
          items: [
            'Todas las funciones, sin límite de usuarios ni de empresas.',
            'Más del 20 % de descuento en consultoría.',
            'Su suscripción contribuye a financiar el proyecto de código abierto.',
            { label: 'Nube compartida con alojamiento en Alemania y copias cifradas en Francia.', href: '/security#cloud' },
            'Con su propia clave, los mensajes de Kad son ilimitados.',
            { label: 'Suscripción en línea según las condiciones generales de Kadratis.', href: '/sales' },
          ],
        },
      },
    },
    {
      title: 'El equipo de Kadratis se compromete con usted',
      name: 'Soporte Enterprise',
      badge: 'En sus servidores o en nube dedicada con compromisos de servicio',
      price: '12 490 €',
      period: 'sin IVA/año',
      subPrice: 'Precio único, usuarios y empresas ilimitados',
      groups: [
        {
          features: [
            'Todo lo incluido en el soporte estándar',
            'Contrato adaptado a su organización con compromisos de servicio específicos para su instalación',
            'Cobertura de producción y del entorno de pruebas de aceptación',
            'En caso de incidencia bloqueante, comenzamos a atenderla en un máximo de 4 horas laborables. Nuestro objetivo es ofrecer una solución provisional en 1 día laborable y una corrección en 5 días laborables',
            'Escalado telefónico y diagnóstico por videollamada en casos urgentes',
            'Actualizaciones a su ritmo, con un año de cobertura por versión',
            { label: 'Una nota de actualización redactada específicamente para su instalación', highlight: true },
            'Reunión trimestral sobre nuestros compromisos de soporte, las próximas versiones y sus prioridades de desarrollo',
          ],
          action: { label: 'Contactar', href: '/contact' },
        },
        {
          title: 'Kadratis Cloud dedicado incluido',
          features: [
            { label: 'Una instancia de producción exclusiva para su organización, sin coste adicional y alojada por defecto en Francia', href: '/security#dedicated' },
            'Copias de seguridad cifradas con otro proveedor o en su propia infraestructura',
            '10 000 mensajes de Kad al mes incluidos',
          ],
        },
      ],
      note: { label: 'El alojamiento en una infraestructura cualificada SecNumCloud tiene un coste adicional. Solicite presupuesto.', href: '/contact' },
    },
  ],
  comparison: 'El soporte estándar le da acceso prioritario al equipo de Kadratis. Con el soporte Enterprise adaptamos nuestros compromisos a su organización y a su ritmo de actualización.',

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
    eyebrow: 'Soporte estándar en sus servidores',
    body:
      'Enviaremos la factura anual a su correo de facturación. En cuanto recibamos el pago, su equipo dispondrá de soporte estándar para su instalación.',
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
