import type { OnPremContent } from './types';

const content: OnPremContent = {
  meta: {
    title: 'Autoaloje Kadratis, ciudadano de primera clase',
    description:
      'Ejecute Kadratis en su propia infraestructura, bajo AGPL v3. Plataforma completa, incluidos los agentes de IA, usuarios ilimitados, y usted decide adónde van sus datos. Despliegue en minutos con Docker Compose.',
  },

  header: {
    eyebrow: 'Autoalojado · ciudadano de primera clase',
    title: 'Ejecute Kadratis usted mismo.\nSea dueño de cada capa.',
    lead: 'Open source bajo AGPL v3. Despliegue en su infraestructura, sea dueño de sus datos, actualice a su ritmo. La plataforma completa, usuarios ilimitados, todas las funcionalidades, en sus términos.',
    primaryCta: 'Desplegar desde GitHub',
    primaryHref: 'https://github.com/kanap-hq/kanap',
    secondaryCta: 'Leer la documentación de instalación',
    secondaryHref: 'https://doc.kadratis.com/on-premise/',
  },

  why: {
    eyebrow: 'Por qué autoalojar',
    title: 'Control, cumplimiento y sin ataduras.',
    intro:
      'Autoalojar Kadratis no es una versión recortada. Es la plataforma completa, con todas las funcionalidades, sin coste. Estos son los motivos por los que los equipos la eligen primero.',
    pillars: [
      {
        title: 'Sus datos se quedan donde están',
        body: 'Cifras de presupuesto, contratos de proveedores, panorama IT, todo. En sus servidores, en su red. Ningún encargado de tratamiento externo al que confiar sus datos de gobernanza, salvo los servicios que decida conectar, como un proveedor de modelos de IA o un relé de correo. El motor de los agentes y sus acciones también se ejecutan ahí, lo que importa cuando un auditor pregunta.',
      },
      {
        title: 'Listo para cumplimiento',
        body: 'El row-level security aísla los tenants. Hash de contraseñas con Argon2. Un registro de auditoría de cambios, accesos y exportaciones, con una exportación CSV que sus herramientas de logs leen tal cual. HTTPS con certificados que usted controla. Su VPC, sus copias de seguridad, su SOC.',
      },
      {
        title: 'Compatible con air-gap',
        body: 'El despliegue con Docker Compose se ejecuta en redes restringidas. Usted descarga las imágenes publicadas o las construye desde el código fuente público. Una vez instaladas, no hacen llamadas salientes obligatorias para las funciones básicas.',
      },
      {
        title: 'Su ritmo',
        body: 'Kadratis publica una versión aproximadamente una vez al mes. Lea sus notas de versión, pruebe la actualización y aplíquela en su ventana de cambios. Fije una versión concreta si lo necesita. Sin actualizaciones forzadas, sin caídas sorpresa.',
      },
    ],
  },

  license: {
    title: 'AGPL v3: apertura sin concesiones',
    body:
      'Kadratis se publica bajo la GNU Affero General Public License v3. Obtiene todas las libertades clásicas del open source: usarlo, leerlo, modificarlo, distribuirlo. La cláusula copyleft significa que quien ejecute una versión modificada como servicio debe compartir sus cambios, que es como el proyecto se mantiene realmente abierto.',
    bullets: [
      'Úsela comercialmente, internamente o externamente, sin regalías, sin recuento de asientos',
      'Lea y audite el código completo, nada oculto',
      'Modifique y amplíe, el código es suyo para moldearlo',
      'Contribuya de vuelta, sus mejoras benefician a toda la comunidad',
    ],
    linkLabel: 'Leer la licencia AGPL v3',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  deploy: {
    eyebrow: 'Instalación en minutos',
    title: 'Un solo prompt.\nMenos de veinte minutos.',
    intro:
      "Un agente de IA de programación lee nuestra documentación, instala todas las dependencias y configura toda la pila (Docker, PostgreSQL, RustFS, nginx y certificado TLS) sobre un servidor Ubuntu limpio. Usted pega un prompt, confirma los pasos e inicia sesión.",
    steps: [
      {
        title: 'Preparar un servidor limpio',
        body: 'Un servidor Ubuntu 26.04 LTS recién aprovisionado (la versión 24.04 también sirve), con al menos 4 GB de RAM, acceso sudo y acceso a Internet saliente durante la instalación. Prevea también el nombre con el que sus usuarios abrirán Kadratis y su certificado: Let’s Encrypt para un nombre público, o el de su autoridad interna. Instale su agente de IA de programación en el servidor (Claude Code, Codex o equivalente).',
      },
      {
        title: 'Conceder sudo sin contraseña temporalmente',
        body: 'Para que el agente no le pida la contraseña en cada paso. Lo revertirá al final.',
        code: 'echo "$USER ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/90-install-nopasswd',
      },
      {
        title: 'Pegar el prompt de instalación',
        body: 'Abra su agente y pegue la plantilla de prompt de nuestra documentación. Indique la dirección de Kadratis, su correo de administrador, el tipo de certificado y, de forma opcional, su transporte de correo (Resend o SMTP). El agente sigue el ejemplo de instalación del manual: instala Docker, PostgreSQL y el almacenamiento RustFS, clona Kadratis en /opt/kanap en la rama stable (siempre la última versión publicada), genera los secretos, descarga las imágenes y arranca los contenedores. Después configura nginx y TLS y comprueba el resultado. El agente pide confirmación antes de ejecutar comandos.',
      },
      {
        title: 'Iniciar sesión y reforzar',
        body: 'Inicie sesión en su hostname con las credenciales de administrador generadas, cambie la contraseña y elimine la entrada temporal de sudo sin contraseña. Listo. El log completo de instalación queda guardado en ~/kanap-install.md.',
      },
    ],
    docsCtaLabel: 'Guía de instalación asistida por IA',
    docsHref: 'https://doc.kadratis.com/on-premise/installation-ai/',
    manualOption: {
      label: '¿Prefiere el control total?',
      title: 'Instalación manual: su stack, a su manera.',
      body: 'Traiga su propio PostgreSQL, su almacenamiento compatible con S3 y su reverse proxy. Ejecútelo en cualquier Linux con Docker, o en su clúster de Kubernetes con nuestro chart de Helm. Encaje Kadratis en la arquitectura que ya opera, con la configuración que se ajusta a su entorno. Misma plataforma, mismo código, cada decisión en sus manos.',
      ctaLabel: 'Guía de instalación manual',
      ctaHref: 'https://doc.kadratis.com/on-premise/installation/',
    },
  },

  requirements: {
    title: 'Lo que necesitará',
    intro: 'Requisitos modestos para una plataforma que hace funcionar todo el departamento de TI.',
    items: [
      { label: 'SO', value: 'Cualquier Linux con Docker (Ubuntu 24.04+, Debian 12+, RHEL 9+ recomendados)' },
      { label: 'CPU', value: '2 vCPU mínimo · 4+ recomendadas para 50+ usuarios' },
      { label: 'RAM', value: '4 GB mínimo · 8 GB recomendados si PostgreSQL está en el mismo servidor' },
      { label: 'Almacenamiento', value: '10 GB mínimo para la plataforma + lo que crezcan sus datos, más almacenamiento de objetos compatible con S3' },
      { label: 'Base de datos', value: 'PostgreSQL 16+ con citext, pgcrypto, uuid-ossp, pg_trgm y unaccent (lo aporta usted)' },
      { label: 'Red', value: 'Terminador HTTPS (a su elección, nginx, Traefik, LB en nube)' },
      { label: 'Saliente (opcional)', value: 'API de tipos de cambio (Banco Mundial, exchangerate-api.com) · proveedor de LLM para Kad y los agentes · Microsoft Entra para SSO · Resend o su relé SMTP para el correo · proveedor de búsqueda web · fuentes de vulnerabilidades y de fin de soporte, si están activadas' },
    ],
  },

  operations: {
    title: 'Operar Kadratis',
    intro: 'Pensado para operarse como cualquier otro servicio interno.',
    items: [
      {
        title: 'Actualizaciones en su calendario',
        body: 'La rama stable apunta siempre a la última versión publicada. Para actualizar, lea las nuevas entradas del changelog (primero las marcadas "Action required"), haga una copia de seguridad, luego haga pull de stable y descargue las nuevas imágenes. Fije una versión concreta por su tag y vuelva al tag anterior con la copia de seguridad hecha antes de la actualización. Las migraciones se ejecutan al arranque, idempotentes por diseño.',
      },
      {
        title: 'Copias de seguridad con sus propias herramientas',
        body: 'PostgreSQL y almacenamiento de archivos estándar. Cópielos con el pipeline que ya utiliza.',
      },
      {
        title: 'La observabilidad que ya tiene',
        body: 'Los contenedores escriben sus logs en stdout (limitados a unos 50 MB cada uno) y muestran su salud en docker ps. La API expone un endpoint de salud. Apunte su stack existente a ellos (Prometheus, Loki, Datadog, lo que ya ejecute).',
      },
      {
        title: 'Branding incluido',
        body: 'Suba su logo, ajuste su color primario. La página de branding de administración funciona igual en autoalojado que en nube.',
      },
      {
        title: 'SSO vía Entra ID u OpenID Connect',
        body: 'El SSO empresarial es parte de la plataforma central. Conecte Microsoft Entra ID o su propio servidor OpenID Connect, por ejemplo Keycloak.',
      },
      {
        title: 'Kad y agentes, a su manera',
        body: 'Use su propia clave LLM tanto para Kad como para sus agentes, OpenAI, Anthropic, Ollama o cualquier endpoint compatible con OpenAI. El motor de los agentes y sus acciones se ejecutan dentro de su propio despliegue. El único contenido que sale es lo que usted envía al proveedor que eligió, más consultas breves de búsqueda web si activa la búsqueda web.',
      },
    ],
  },

  support: {
    title: '¿Qué soporte necesita su instalación?',
    body: 'Alojar Kadratis en sus servidores es gratuito. Puede contratar soporte y mantener su infraestructura.',
    bullets: [
      'Soporte estándar por 2 490 € al año sin IVA. Atención prioritaria por correo para producción, respuesta en un día laborable ante incidencias bloqueantes y 90 días de cobertura por versión.',
      'Soporte Enterprise por 12 490 € al año sin IVA, con la instalación estándar incluida. Cubrimos producción y pruebas de aceptación. Atendemos las incidencias bloqueantes en un máximo de 4 horas laborables, cubrimos cada versión durante un año y redactamos una nota de actualización para su instalación.',
    ],
    ctaLabel: 'Comparar planes de soporte',
    ctaHref: '/offer',
  },

  cta: {
    title: '¿Listo para autoalojar?',
    body: 'Clone el repo, cambie a la rama stable y levante la pila en menos de veinte minutos. Sin cuenta, sin cuenta atrás de prueba, solo open source.',
    primary: 'Desplegar desde GitHub',
    secondary: 'Hablar con nosotros',
  },
};

export default content;
