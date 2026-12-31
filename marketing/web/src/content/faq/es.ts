import type { FaqContent } from './types';

const content: FaqContent = {
  meta: {
    title: 'FAQ',
    description: 'Software libre, soporte estándar y Enterprise, precios, prueba, alojamiento, copias de seguridad y facturación de Kadratis.',
  },
  header: {
    eyebrow: 'FAQ',
    title: 'Preguntas frecuentes.',
    lead:
      'Todo lo que necesita saber sobre Kadratis, licencia, precios, alojamiento, Kad y agentes. Si no encuentra su respuesta, escríbanos.',
  },
  groups: [
    {
      label: 'Licencia y open source',
      items: [
        {
          q: '¿Bajo qué licencia está Kadratis?',
          a: 'Kadratis se publica bajo licencia <a href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener" target="_blank">AGPL v3</a>, una licencia open source ampliamente reconocida y aprobada por la OSI. Puede usar, modificar y distribuir el software libremente. La cláusula copyleft de AGPL garantiza que quien ejecute una versión modificada como servicio debe compartir sus cambios. Esto protege a la comunidad y mantiene Kadratis realmente abierto.',
        },
        {
          q: '¿Puedo usar Kadratis comercialmente?',
          a: 'Sí. Uso interno, uso comercial, SaaS externo, todo está permitido. La cláusula copyleft solo le obliga a compartir modificaciones si ejecuta una versión modificada como servicio en red. El uso puramente interno no genera ninguna obligación.',
        },
        {
          q: '¿Puedo contribuir a Kadratis?',
          a: 'Sí, por favor. Todo el código fuente está en <a href="https://github.com/kanap-hq/kanap" rel="noopener" target="_blank">GitHub</a>. Las issues, las pull requests y los debates son bienvenidos. Consulte CONTRIBUTING.md para conocer las pautas.',
        },
      ],
    },
    {
      label: 'Nube y prueba',
      items: [
        {
          q: '¿Cómo funciona la prueba gratuita?',
          a: "Kadratis Cloud compartido empieza con una prueba gratuita de 14 días, sin tarjeta de crédito y con todas las funcionalidades. Empieza con datos de ejemplo o con un espacio de trabajo vacío; tres recorridos guiados le muestran el presupuesto, el mapa del SI y los proyectos, y Kad puede ayudarle a importar sus datos. También puede programar una llamada de descubrimiento de treinta minutos desde su espacio de trabajo.",
        },
        {
          q: '¿Qué pasa cuando termina mi prueba?',
          a: 'Puede consultar y exportar sus datos durante los 30 días posteriores a la prueba. Para reactivar su espacio de trabajo, suscríbase en Facturación. Sin suscripción, el espacio se elimina de la plataforma al cabo de esos 30 días. Las copias de seguridad tienen su propio plazo de conservación.',
        },
        {
          q: "¿Qué es la llamada de descubrimiento?",
          a: "Una videollamada de treinta minutos, gratuita y sin compromiso, que puede programar cuando quiera desde su espacio de prueba. Revisamos su situación, sus objetivos y lo que Kadratis puede aportarles.",
        },
        {
          q: '¿Cuál es la diferencia entre nube y autoalojado?',
          a: 'En sus servidores, usted gestiona la infraestructura, las actualizaciones y las copias de seguridad. En Kadratis Cloud nos encargamos nosotros. La nube compartida incluye soporte estándar. El soporte Enterprise cubre su instalación o incluye una instancia de producción dedicada.',
        },
        {
          q: '¿Dónde se guardan mis datos y las copias de seguridad?',
          a: 'La nube compartida se aloja en Alemania y cada noche se envía una copia cifrada a Francia. La nube dedicada se aloja por defecto en Francia. Para las copias cifradas de la nube dedicada puede elegir su almacenamiento compatible con S3 o Hetzner en Alemania. <a href="/es/security#cloud">Alojamiento y seguridad</a>',
        },
        {
          q: '¿Cómo consulto la disponibilidad de Kadratis Cloud?',
          a: 'La <a href="https://status.kadratis.com/">página de estado</a> muestra la disponibilidad de la nube compartida y del sitio público.',
        },
      ],
    },
    {
      label: 'Soporte estándar y Enterprise',
      items: [
        {
          q: '¿Qué incluye el soporte estándar?',
          a: 'El soporte estándar cuesta 2 490 € al año sin IVA, tanto en sus servidores como en Kadratis Cloud compartido. Solo la nube compartida ofrece también el pago mensual de 249 € sin IVA. Cubre la producción con atención prioritaria por correo y 90 días de cobertura por versión. En caso de incidencia bloqueante, respondemos en un día laborable. Escriba a <a href="mailto:support@kadratis.com">support@kadratis.com</a>.',
        },
        {
          q: '¿Qué añade el soporte Enterprise?',
          a: 'Por 12 490 € al año sin IVA, el contrato cubre producción y pruebas de aceptación en sus servidores o en la nube dedicada. La instalación estándar está incluida. En la nube dedicada, entregamos su instancia. En sus servidores, guiamos a su equipo hasta la puesta en marcha en una máquina virtual dedicada, según el <a href="https://doc.kadratis.com/es/on-premise/installation-example/">procedimiento recomendado</a>. Las demás arquitecturas, la importación de datos y la formación se presupuestan por separado. Cubrimos cada versión durante un año y redactamos una nota de actualización para su instalación. Cada trimestre revisamos nuestros compromisos de soporte, las próximas versiones y sus prioridades. Estudiamos y tramitamos sus solicitudes de mejora con prioridad. El alojamiento en una infraestructura cualificada SecNumCloud tiene un coste adicional y se presupuesta por separado.',
        },
        {
          q: '¿Cómo se atiende una incidencia bloqueante con el soporte Enterprise?',
          a: 'Nos comprometemos a empezar a atender la incidencia en un máximo de 4 horas laborables. Nuestro objetivo es ofrecer una solución provisional en 1 día laborable y una corrección en 5 días laborables. También puede solicitar un escalado telefónico y un diagnóstico por videollamada.',
        },
      ],
    },
    {
      label: 'Facturación',
      items: [
        {
          q: '¿Puedo pagar por factura?',
          a: 'El soporte estándar se contrata en línea. Las suscripciones anuales en euros superiores a 1 000 € se pueden pagar por transferencia en un plazo de 30 días desde la factura. Para el soporte Enterprise, <a href="/es/contact">contáctenos</a> para definir su contrato.',
        },
        {
          q: '¿Puedo cambiar entre autoalojado y alojado?',
          a: 'Sí. Kadratis es el mismo producto en ambos modos. Contáctenos si quiere pasar de autoalojado a alojado, o si necesita una exportación para operar la plataforma usted mismo.',
        },
        {
          q: '¿Puedo cancelar mi suscripción?',
          a: 'Puede cancelar la suscripción a la nube compartida desde Facturación. Seguirá activa hasta el final del periodo en curso. Las condiciones de cancelación del soporte Enterprise se detallan en su contrato.',
        },
      ],
    },
    {
      label: 'Kad (asistente de IA)',
      items: [
        {
          q: '¿Cuál es la diferencia entre los mensajes Kad incluidos y Bring Your Own Key?',
          a: 'Kadratis Cloud compartido incluye 1 500 mensajes Kad al mes, con un modelo que hemos seleccionado y probado con Kadratis. Kadratis Cloud dedicado con soporte Enterprise incluye 10 000 al mes. Para respuestas aún más capaces, la opción Bring Your Own Key le permite conectar modelos de última generación de OpenAI, Anthropic o cualquier proveedor compatible. BYOK también le permite elegir el proveedor que procesa sus solicitudes y elimina cualquier límite de mensajes.',
        },
        {
          q: '¿Cómo puedo controlar Kad?',
          a: 'A nivel del espacio de trabajo, un administrador activa o desactiva Kad, y la búsqueda web y MCP se activan o desactivan por separado. A nivel de usuario, los permisos por rol deciden quién puede usar Kad y qué módulos puede leer. Hacer un cambio exige el nivel miembro en Kad y en el módulo, y cada cambio se muestra como vista previa que el usuario confirma. El acceso MCP es de solo lectura. El RBAC se aplica siempre, Kad nunca ve más de lo que el usuario tiene permitido.',
        },
        {
          q: '¿Cómo conecto Claude u otro asistente de IA a Kadratis?',
          a: 'A través del servidor MCP de Kadratis, de solo lectura, de dos maneras. Claude, Claude Desktop y Claude Code se conectan sin clave: pegue su dirección de Kadratis como conector personalizado, inicie sesión con su cuenta de Kadratis y haga clic en Autorizar. Cada persona lee entonces con sus propios derechos de acceso. Los demás asistentes, como Cursor o sus propios scripts, usan una clave API creada por un administrador. En una instalación autoalojada, la conexión sin clave desde Claude y Claude Desktop requiere que Kadratis sea accesible desde Internet por HTTPS. Claude Code y las claves API también funcionan en una red interna.',
        },
      ],
    },
    {
      label: 'Agentes (automatización con IA)',
      items: [
        {
          q: '¿Son autónomos los agentes?',
          a: 'Sí, por diseño. Un agente empieza supervisado: propone acciones y usted las revisa. A medida que Kadratis mide con qué frecuencia acierta, usted le concede más autonomía, hasta que gestiona el trabajo rutinario por sí solo y solo escala lo que necesita a una persona. Usted decide hasta dónde llega eso.',
        },
        {
          q: '¿Cómo controlo lo que puede hacer un agente?',
          a: 'Usted define el nivel de autonomía de cada agente y lo acota a las operaciones que permite. Los agentes actúan solo a través de operaciones definidas, sin acceso directo a la base de datos ni al shell. Cada acción queda registrada, puede pausar cualquier agente de inmediato y puede limitar lo que un agente gasta en el LLM.',
        },
        {
          q: '¿Puedo confiar trabajo real a un agente?',
          a: 'Para eso están los controles. Un agente razona sobre sus propios datos de TI en lugar de adivinar, cita las fuentes que utilizó y registra cada acción en su historial de actividad. Gana autonomía demostrándose en tareas reales, y usted puede detenerlo en cualquier momento.',
        },
        {
          q: '¿Con qué herramientas trabajan los agentes hoy?',
          a: 'Hoy, una mesa de servicio. Un agente autónomo trabaja una mesa de servicio real en producción, que es lo que valida el modelo. El runtime está pensado para gobernar otros sistemas, monitorización, virtualización, servicios de directorio y más, cada uno detrás de un conector.',
        },
        {
          q: '¿Puedo escribir mi propio agente o conector?',
          a: 'Sí. El código es abierto, y el razonamiento de un agente se mantiene separado de cómo se comunica con cada herramienta. Puede escribir un conector para el sistema que necesite, o cambiar cómo funciona un agente, porque dispone del código fuente completo. Si prefiere que construyamos un conector, contáctenos.',
        },
        {
          q: '¿Están los agentes incluidos en la versión gratuita open source?',
          a: 'Sí. Los agentes forman parte del producto open source bajo AGPL v3, sin feature gate de IA. Usted aporta su propia clave LLM, el mismo modelo que Kad. Autoaloje la plataforma completa gratis, agentes incluidos.',
        },
        {
          q: '¿Cuánto cuesta ejecutar agentes?',
          a: 'Los agentes usan un LLM, así que usted aporta su propia clave y paga a su proveedor por lo que consumen. Kadratis en sí es gratuito para autoalojar. Mantiene el coste previsible con un límite de gasto por agente.',
        },
        {
          q: '¿Las acciones de los agentes se quedan en mis propios servidores?',
          a: 'En un despliegue autoalojado, sí. El motor de los agentes y sus acciones ocurren dentro de su propio despliegue. El único contenido de tickets y documentos que sale es lo que el agente envía al proveedor de LLM que usted elija, y nada si ejecuta el modelo en sus propios servidores. Si activa la búsqueda web, consultas breves van al proveedor de búsqueda, sin referencias de elementos, identificadores ni direcciones de correo.',
        },
      ],
    },
  ],
  cta: {
    title: '¿Aún tiene dudas?',
    body: 'Escríbanos, leemos cada mensaje.',
    primary: 'Contáctenos',
    secondary: 'Empezar prueba gratuita',
  },
};

export default content;
