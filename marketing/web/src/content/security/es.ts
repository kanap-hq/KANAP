import type { SecurityContent } from './types';

const content: SecurityContent = {
  meta: {
    title: 'Seguridad y confianza',
    description: 'Dónde alojamos sus datos, cómo supervisamos Kadratis Cloud compartido y hacemos las copias de seguridad, y qué opciones tiene en la nube dedicada o en sus servidores.',
  },
  header: {
    eyebrow: 'Seguridad y confianza',
    title: '¿Dónde se alojan sus datos?',
    lead: 'Nos encargamos de operar Kadratis Cloud. La ubicación de la producción y el destino de las copias de seguridad dependen del plan. Si aloja Kadratis en sus servidores, usted decide ambos.',
  },
  hosting: {
    production: 'Producción',
    backups: 'Copias de seguridad',
    shared: {
      title: 'Kadratis Cloud compartido',
      support: 'Soporte estándar',
      production: 'Hetzner en Núremberg, Alemania. Los espacios de trabajo comparten la infraestructura. La base de datos mantiene sus datos separados.',
      backups: 'Cada noche enviamos una copia cifrada a OVHcloud en París, Francia.',
    },
    dedicated: {
      title: 'Kadratis Cloud dedicado',
      support: 'Soporte Enterprise',
      production: 'Una instancia de producción exclusiva para su organización, en Francia por defecto. Se incluye sin coste adicional.',
      backups: 'Enviamos las copias cifradas a su propio almacenamiento compatible con S3 o a Hetzner en Alemania, según prefiera.',
    },
    compare: 'Comparar planes',
    contact: 'Con el soporte Enterprise, el alojamiento en una infraestructura cualificada SecNumCloud tiene un coste adicional. Solicite presupuesto.',
    operations: 'Cómo protegemos Kadratis Cloud compartido',
    practices: [
      {
        title: 'Copias de seguridad diarias',
        body: 'Ciframos la base de datos, los archivos adjuntos y la configuración antes de enviarlos a OVHcloud. Cada copia está protegida contra el borrado durante 30 días. Hetzner también conserva las siete últimas copias diarias del servidor.',
      },
      {
        title: 'Última prueba de restauración el 15 de noviembre de 2026',
        body: 'En un simulacro, restauramos Kadratis en un servidor nuevo del segundo proveedor a partir de la copia nocturna. Comprobamos que la aplicación funcionaba y que los archivos adjuntos estaban presentes.',
      },
      {
        title: 'Supervisión externa',
        body: 'Cada dos minutos, un servicio independiente comprueba que la aplicación responde y puede acceder a la base de datos. También recibimos una alerta si falta una copia de seguridad prevista.',
      },
      {
        title: 'Actualizaciones y protección de la red',
        body: 'El sistema operativo aplica los parches de seguridad automáticamente. Probamos cada versión de Kadratis antes de pasarla a producción. Cloudflare protege el tráfico hacia la aplicación y gestiona la terminación TLS.',
      },
    ],
  },
  overview: {
    title: 'Principios',
    intro: 'El código fuente es público. Puede revisar los controles de acceso y exportar sus datos en cualquier modalidad de alojamiento.',
    pillars: [
      {
        title: 'Transparente por defecto',
        body: 'Todo el código fuente está en GitHub bajo AGPL v3. Su equipo de seguridad lo lee, lo audita o lo bifurca. Nada queda oculto tras binarios propietarios.',
      },
      {
        title: 'Aislado por diseño',
        body: 'El row-level security de la propia base de datos impone el aislamiento de tenants en cada consulta que ejecuta la aplicación.',
      },
      {
        title: 'Exportable, siempre',
        body: 'Sus datos son suyos. Exportación CSV en las listas principales, exportación de documentos a PDF, DOCX y ODT. Sin tasa de extracción.',
      },
    ],
  },
  tenancy: {
    title: 'Aislamiento de tenants',
    body:
      'Kadratis es multi-tenant a nivel de base de datos. Cada fila de cada tabla compartida lleva un `tenant_id`, y las políticas de Row-Level Security de PostgreSQL imponen el filtro en cada lectura y escritura. La política es parte del esquema de la base de datos, así que se aplica a cada consulta de la aplicación.',
    bullets: [
      'Políticas RLS de PostgreSQL en cada tabla que contiene datos de tenant, todas forzadas',
      'Filtrado por `tenant_id` aplicado a nivel de base de datos, no solo en la app',
      'El tenant actual se fija al inicio de cada transacción de base de datos, y las políticas lo leen',
      'El rol de base de datos de la aplicación no tiene derechos de superusuario ni de omisión, y la aplicación se niega a arrancar si los tuviera',
      'Una tabla con datos de tenant sin su política de aislamiento hace fallar las pruebas de CI',
      'Pruebas de aislamiento de tenants en cada ejecución de CI',
    ],
  },
  dataProtection: {
    title: 'Protección de datos',
    body:
      'Prácticas estándar, aplicadas con rigor. Hash robusto de contraseñas, secretos cifrados, tokens con hash y HTTPS en cada conexión a la nube.',
    bullets: [
      'Las conexiones a Kadratis Cloud utilizan HTTPS. En sus servidores, usted configura TLS con sus propios certificados',
      'Hash de contraseñas con Argon2id (64 MiB de memoria) y salts por usuario',
      'Secretos gestionados vía entorno, no incluidos en el código',
      'Sus propias claves de proveedor de IA y credenciales de integración (GLPI, Netbox) cifradas en reposo con AES-256-GCM',
      'Tokens MCP y tokens de renovación de sesión almacenados con hash, y revocables',
      'Token de acceso en memoria en el navegador, token de renovación en una cookie HttpOnly',
    ],
  },
  access: {
    title: 'Control de acceso',
    body:
      'Permisos granulares por módulo, por rol. Cada feature gate y cada consulta de entidad respeta la misma matriz RBAC, incluidos Kad y MCP.',
    bullets: [
      'Niveles lector, colaborador, miembro y administrador por módulo',
      'Rol de administrador a nivel del espacio de trabajo, separado de los administradores de módulo',
      'SSO vía Microsoft Entra ID o su servidor OpenID Connect, tanto en nube como en autoalojado',
      'Autenticación local con contraseña usando Argon2 + flujos opcionales de restablecimiento de contraseña',
      'Los intentos de inicio de sesión se limitan por dirección IP: 60 solicitudes de inicio de sesión con contraseña y 60 solicitudes de inicio de sesión con Microsoft por minuto. Tras 5 intentos fallidos de contraseña en una cuenta desde una dirección IP en 15 minutos, esa dirección espera 15 minutos antes de volver a intentarlo con esa cuenta. Detrás de un proxy inverso, los límites cuentan la dirección IP de cada usuario',
      'Los tokens de sesión solo se aceptan con el único algoritmo de firma con el que Kadratis los emite',
      'Kad y MCP aplican el mismo RBAC que la interfaz, sin escalada de privilegios',
      'Tokens API ligados a usuarios individuales, revocables en cualquier momento',
    ],
  },
  audit: {
    title: 'Registro de auditoría',
    body:
      'Cada cambio relevante queda registrado, y también los inicios de sesión y las exportaciones. Los administradores ven quién cambió qué y cuándo, quién inició sesión o no lo logró, y quién exportó datos.',
    bullets: [
      'Cronología de actividad por entidad (tareas, proyectos, documentos, etc.)',
      'Altas, modificaciones y desactivaciones registradas con el usuario, la marca de tiempo y los valores de antes y después',
      'Cambios de roles y permisos registrados con quién los hizo y los valores de antes y después',
      'Inicios de sesión, inicios fallidos, cierres de sesión, renovaciones de sesión rechazadas, restablecimientos de contraseña e inicios con Microsoft registrados con la dirección IP y el navegador. Las contraseñas y los tokens nunca se escriben en el registro',
      'Exportaciones generadas por el servidor registradas con quién exportó qué',
      'Eventos de acceso y de sesión conservados 365 días',
      'Los administradores consultan y filtran el registro de auditoría en la app, y lo exportan a CSV en un formato fijo que las herramientas de recopilación de registros leen tal cual (hasta 100 000 entradas por archivo)',
      'Los cambios hechos con Kad se registran en el mismo registro, con su origen. Los agentes llevan su propio historial de actividad, con las fuentes que utilizó cada agente',
    ],
  },
  agentGovernance: {
    title: 'Gobernanza de agentes',
    body:
      'Los agentes actúan bajo los mismos controles que todo lo demás, más límites específicos del trabajo autónomo. Cada acción de un agente queda registrada y acotada a lo que usted permitió, y puede detener un agente en cualquier momento. Cada agente empieza con todos sus tipos de acción sujetos a su aprobación. Usted decide cuándo un tipo se ejecuta de forma automática, con el historial del agente (propuestas revisadas, tasa de aceptación, días de actividad) a la vista junto a esa decisión.',
    bullets: [
      'Los agentes actúan solo a través de operaciones definidas, sin acceso directo a la base de datos ni al shell',
      'Cada agente acotado a las operaciones que usted permite. Quién puede configurar los agentes o revisar su trabajo sigue los mismos roles que el resto de la aplicación',
      'Cada acción del agente registrada en el historial de actividad del agente, conservado 30 días por defecto y configurable de 7 a 90 días',
      'Las respuestas llevan las fuentes que utilizó el agente, para que una decisión se pueda comprobar',
      'Pause cualquier agente de inmediato, uno a uno o todos a la vez',
      'Los límites de gasto por agente mantienen acotado el coste de operación',
      'Las funciones de IA están desactivadas por defecto. En la nube, el modelo integrado no recibe ningún dato hasta que el espacio de trabajo haya aceptado su proveedor y su lugar de tratamiento, ambos indicados en la aplicación. Un administrador los confirma, y se pide una nueva confirmación si cambia cualquiera de los dos. Puede usar su propio proveedor de modelos en su lugar',
    ],
  },
  supplyChain: {
    title: 'Cadena de suministro de software',
    body:
      'Kadratis se compila a partir del código fuente público, y la compilación se comprueba en cada cambio. Puede verificar lo que se entrega.',
    bullets: [
      'La imagen de la API que se ejecuta contiene solo la aplicación compilada y sus dependencias de producción, sin código fuente ni herramientas de desarrollo',
      'Los contenedores se ejecutan con privilegios reducidos: la API corre como usuario sin privilegios, y los contenedores renuncian a las capacidades de Linux que no necesitan y no pueden obtener otras nuevas',
      'El contenedor web envía las cabeceras de seguridad estándar (Content Security Policy, X-Frame-Options y otras) y no anuncia su versión de nginx',
      'Las imágenes base están fijadas a un digest concreto. Las actualizaciones llegan como pull requests que pasan las mismas comprobaciones que cualquier otro cambio',
      'Cada versión publicada incluye un inventario de componentes (CycloneDX) del backend, el frontend y el sitio web, la lista de paquetes de la imagen de la API y un archivo de avisos de terceros',
      'Las licencias de las dependencias de producción se comprueban en cada fusión, y una dependencia sin licencia o con una licencia no aceptada bloquea la fusión',
      'Las acciones de CI están fijadas a hashes de commit completos, y el token de los workflows es de solo lectura por defecto',
    ],
  },
  deployment: {
    title: 'Autoalojamiento',
    body: 'Usted elige y gestiona su infraestructura. Tanto el soporte estándar como el soporte Enterprise están disponibles para instalaciones en sus servidores.',
    bullets: [
      'El código fuente completo es público, y usted lo ejecuta con Docker Compose o Kubernetes, con las imágenes publicadas o las que usted construya',
      'Ninguna llamada saliente obligatoria para las funciones básicas, así que Kadratis puede funcionar sin acceso a internet',
      'Usted decide dónde se ejecuta y cómo se respalda',
      'Las funciones de IA usan solo el proveedor de modelos que configura su administrador',
      'Al arrancar, Kadratis avisa cuando el secreto de firma es corto o la contraseña del primer administrador sigue siendo un valor de ejemplo o es demasiado corta',
      'La salud de los contenedores API y web aparece en la salida de docker ps, y los registros de Docker se limitan a unos 50 MB por contenedor',
    ],
  },
  disclosure: {
    title: 'Divulgación responsable',
    body:
      'Si encuentra un problema de seguridad, queremos saberlo. Infórmenos en privado, de preferencia mediante el reporte privado de vulnerabilidades de GitHub, o por correo. Denos un plazo razonable para corregirlo y le daremos crédito en el aviso, salvo que prefiera permanecer anónimo.',
    emailLabel: 'security@kadratis.com',
    email: 'security@kadratis.com',
  },
  cta: {
    title: '¿Preguntas sobre seguridad?',
    body: 'Compartimos con gusto detalles de arquitectura, repasamos un modelo de amenazas con su equipo de seguridad.',
    primary: 'Hablar con nosotros',
    secondary: 'Autoaloje y audite el código',
  },
};

export default content;
