# Dónde se ajusta cada parámetro

Los parámetros se ajustan en cuatro niveles:

- **Mi cuenta**: lo que solo le concierne a usted, como su perfil y sus notificaciones.
- **Módulos**: los parámetros de un módulo, bajo su propio menú, como las columnas presupuestarias o los criterios de evaluación del portafolio.
- **Administración**: lo que vale para toda la organización, como los usuarios, los roles y la autenticación.
- **Instalación**: lo que vale para la propia instalación, como el correo electrónico y las tareas programadas. En sus propios servidores, los ajusta el rol Administrador con acceso a todos los datos. En el servicio en la nube, lo hace el operador del servicio.

La página [Toda la configuración](all-settings.md) de la aplicación lleva a las mismas páginas, filtradas según sus derechos. Las tablas siguientes indican, para cada página, su ruta de menú, los parámetros que contiene, el derecho necesario para modificarlos y la página de este manual que la describe.

## Mi cuenta

| Página | Configuración | Derecho para modificarlos | Manual |
|---|---|---|---|
| Mi cuenta > **Perfil** | Nombre · Apellido · Cargo · Teléfono profesional · Teléfono móvil · Idioma | Cualquier persona con sesión iniciada | [Mi cuenta > Perfil](my-account.md#perfil) |
| Mi cuenta > **Seguridad** | Contraseña actual · Nueva contraseña · Confirmar la nueva contraseña · Cambiar la contraseña | Una cuenta con contraseña propia | [Mi cuenta > Seguridad](my-account.md#seguridad) |
| Mi cuenta > **Notificaciones** | Notificaciones por correo electrónico · Notificaciones de tareas · Notificaciones del portafolio · Notificaciones presupuestarias · Alertas de vencimiento | Cualquier persona con sesión iniciada | [Mi cuenta > Notificaciones](my-account.md#notificaciones) |
| Mi cuenta > **Apariencia** | Claro · Oscuro · Sistema | Cualquier persona con sesión iniciada | [Mi cuenta > Apariencia](my-account.md#apariencia) |
| Mi cuenta > **Aplicaciones conectadas** | Aplicaciones conectadas · Claves API · Desconectar · Revocar | MCP IA: Lector | [Aplicaciones conectadas](connected-apps.md) |
| Mi cuenta > **Personalizar la página de inicio** | Añadir un mosaico · Ocultar el mosaico · Opciones del mosaico · Ocultar la sección | Cualquier persona con sesión iniciada | [Mi panel de control > Mosaicos del panel](my-dashboard.md#mosaicos-del-panel) |

## Módulos

| Página | Configuración | Derecho para modificarlos | Manual |
|---|---|---|---|
| Presupuesto > **Configuración** | Configuración · Operaciones | (Configuración y operaciones del presupuesto: Administrador o Presupuesto: Administrador o ((Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Empresas: Administrador o Departamentos: Administrador))) y acceso a todos los datos | [Configuración del presupuesto](budget-operations.md) |
| Presupuesto > Configuración > **Monedas** | Moneda de reporting · Moneda predeterminada · Monedas permitidas · Tipos de cambio | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Monedas](currencies.md) |
| Presupuesto > Configuración > **Columnas presupuestarias** | Nombre · Visible · Sigue el reparto y las líneas · Por defecto | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Columnas presupuestarias](budget-operations.md#columnas-presupuestarias) |
| Presupuesto > Configuración > **Método de asignación por defecto** | Método por defecto · Ámbito de las sociedades · Sociedades · Ejercicio | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Método de asignación por defecto](budget-operations.md#metodo-de-asignacion-por-defecto) |
| Presupuesto > Configuración > **Congelar / descongelar datos** | Columna · Descongelar ambas · Congelar ambas · Congelado | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Congelar / descongelar datos](budget-operations.md#congelar-descongelar-datos) |
| Presupuesto > Configuración > **Copiar columnas presupuestarias** | Importes · Asignaciones · Columna de destino · Año de destino | Presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Copiar columnas presupuestarias](budget-operations.md#copiar-columnas-presupuestarias) |
| Presupuesto > Configuración > **Vaciar una columna presupuestaria** | Columna presupuestaria · Año · Vaciar la columna | Presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Vaciar una columna presupuestaria](budget-operations.md#restablecer-columna-presupuestaria) |
| Presupuesto > Configuración > **Congelar datos maestros** | Indicadores de empresas · Indicadores de departamentos · Empresas · Departamentos | (Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Configuración y operaciones del presupuesto: Administrador o Empresas: Administrador o Departamentos: Administrador) y acceso a todos los datos | [Congelar datos maestros y copiar indicadores anuales > Congelar datos maestros](master-data-operations.md#congelar-datos-maestros) |
| Presupuesto > Configuración > **Copiar indicadores anuales** | Año de origen · Año de destino · Indicadores de la empresa · Fuentes de datos | (Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Configuración y operaciones del presupuesto: Administrador o Empresas: Administrador o Departamentos: Administrador) y acceso a todos los datos | [Congelar datos maestros y copiar indicadores anuales > Copiar indicadores anuales](master-data-operations.md#copiar-indicadores-anuales) |
| Presupuesto > Contratos > **Configuración de contratos** | Plazo de decisión antes de la fecha límite de rescisión (días) · Configuración · Configuración de contratos | Contratos: Administrador y acceso a todos los datos | [Contratos > Plazo de decisión](contracts.md#plazo-de-decision) |
| Panorama IT > Configuración > **Configuración del panorama IT** | Clasificaciones y continuidad · Criticidad de negocio · Criticidad cibernética · Confidencialidad de los datos · Olas de recuperación · Proveedores cloud · Tipos de alojamiento · Zonas de administración · Tipos de activo · Tipos de conexión · Dominios · Entidades · Tipos de dirección IP · Zonas de red · Roles de servidor · Subredes · Familias de tecnologías · Métodos de acceso · Categorías de aplicación · Patrones de integración · Modos de autenticación de interfaz · Tipos de interfaz · Categorías de datos de interfaz · Formatos de datos de interfaz · Protocolos de interfaz · Tipos de disparador de interfaz · Estados del ciclo de vida · Categorías de incidente | Configuración del panorama IT: Administrador | [Configuración del panorama IT](it-ops-settings.md) |
| Panorama IT > Configuración > **Vulnerabilidades** | Sistemas operativos · Registrar las utilidades leídas en el inventario · Incluir las utilidades en las alertas de vulnerabilidad · Notificaciones por correo electrónico · Gravedad · Vulnerabilidades por confirmar · Avisar cuando no hay responsable · Kad comprueba cada importación | Configuración del panorama IT: Administrador | [Configuración del panorama IT](it-ops-settings.md) |
| Panorama IT > Configuración > **Netbox** | Clústeres · Sitio de Netbox · Rol de Netbox · Plataforma de Netbox · Sincronizar ahora | Infraestructura: Administrador | [Sincronización con Netbox](netbox.md) |
| Panorama IT > Configuración > **GLPI** | Lugar en GLPI · Ubicación · Lugares de GLPI | Infraestructura: Administrador | [Importación del inventario](inventory-import.md) |
| Portafolio > Configuración > **Criterios de evaluación** | Las solicitudes obligatorias obtienen automáticamente 100 puntos · Criterios de evaluación · Añadir criterio · Peso · Invertido | Configuración de portafolio: Administrador | [Configuración del portafolio > Criterios de evaluación](portfolio-settings.md#criterios-de-evaluacion) |
| Portafolio > Configuración > **Competencias** | Añadir competencia · Añadir los valores predeterminados · Nombre de la competencia · Categoría | Configuración de portafolio: Administrador | [Configuración del portafolio > Competencias](portfolio-settings.md#competencias) |
| Portafolio > Configuración > **Plantillas de fase** | Añadir plantilla · Fases · Nombre de la plantilla · Hito | Configuración de portafolio: Administrador | [Configuración del portafolio > Plantillas de fases](portfolio-settings.md#plantillas-de-fases) |
| Portafolio > Configuración > **Clasificación** | Orígenes · Categorías y líneas · Tipos de tarea | Configuración de portafolio: Administrador | [Configuración del portafolio > Clasificación](portfolio-settings.md#clasificacion) |
| Portafolio > Configuración > **Equipos** | Añadir equipo · Añadir los valores predeterminados · Miembros · Crear equipo | Configuración de portafolio: Administrador | [Configuración del portafolio > Equipos](portfolio-settings.md#equipos) |
| Portafolio > Configuración > **Tipos de contrato** | Añadir tipo de contrato · Añadir los valores predeterminados · Colaboradores · Crear tipo de contrato · Coste diario | Configuración de portafolio: Administrador o (Configuración de portafolio: Lector y Costes del portafolio: Administrador) | [Configuración del portafolio > Tipos de contrato](portfolio-settings.md#tipos-de-contrato) |
| Agentes IA > **Contexto compartido** | Perfiles · Descripción · Nombre · Líneas de contexto | Agentes IA ofrecidos por la instalación y Agentes IA: Lector y (Agentes IA: Administrador o Configuración IA: Administrador) | [Agentes IA: contexto compartido](agents-shared-context.md) |
| Agentes IA > Vista general > **Configuración de los agentes IA** | Objetivo · Segmentación · Capacidades · Fuentes de conocimiento y web · Configuración operativa · Modelo IA | Agentes IA ofrecidos por la instalación y Agentes IA: Lector y (Agentes IA: Administrador o Configuración IA: Administrador) | [Agentes IA: vista general](agents-overview.md) |
| Conocimiento > **Gestionar tipos** | Nombre · Descripción · Orden · Dejar de proponer · Predeterminado | Conocimiento: Administrador | [Conocimiento > Plantillas y tipos de documento](knowledge.md#plantillas-y-tipos-de-documento) |
| Conocimiento > **Gestionar biblioteca** | Nombre de la biblioteca · Propietario · Modo de acceso | Conocimiento: Lector y el derecho de gestionar la biblioteca, otorgado en cada biblioteca | [Conocimiento > Bibliotecas](knowledge.md#bibliotecas) |

## Administración

| Página | Configuración | Derecho para modificarlos | Manual |
|---|---|---|---|
| Administración > **Usuarios** | Invitar · Importar CSV · Desactivar · Tipo de cuenta · Acceso | Usuarios: Administrador | [Usuarios](users.md) |
| Administración > **Roles** | Nombre del rol · Descripción · Nuevo rol · Duplicar | Usuarios: Administrador | [Roles](roles.md) |
| Administración > **Acceso a los datos** | Persona · Nodos · Roles · Importar CSV | Usuarios: Administrador y acceso a todos los datos | [Acceso a los datos](data-access.md) |
| Administración > **Registro de auditoría** | Usuario · Acción · Tabla · Antes · Después | Organización: Lector y acceso a todos los datos | [Registro de auditoría](audit-log.md) |
| Administración > **Facturación** (solo en la nube) | Cambiar plan · Gestionar el pago · Número de IVA · Información de facturación | Facturación: Lector y (el rol Administrador o Facturación: Administrador) | [Facturación](billing.md) |
| Administración > **Autenticación** | Microsoft Entra ID · Conectar · Sincronizar ahora · Sincronización diaria · Aplicación de Microsoft Entra (instalación) · Id. de aplicación (cliente) (instalación) · OpenID Connect · Probar inicio de sesión | Organización: Administrador y Usuarios: Administrador y acceso a todos los datos | [Autenticación](authentication.md) |
| Administración > **Personalización** | Colores primarios · Color primario modo claro · Color primario modo oscuro · Subir logo · Logo del modo claro · Logo del modo oscuro · Usar el nombre del espacio de trabajo · Usar el logo del modo claro | Organización: Administrador | [Personalización](branding.md) |
| Administración > **Datos de ejemplo** (solo en la nube) | Cargar datos de ejemplo · Borrar todo y empezar de cero · Estado | El rol Administrador | [Datos de ejemplo](sample-data.md) |
| Administración > Inteligencia artificial > **Modelos IA** | Modelo · Predeterminado · Precio entrada / M tokens · Clave API | Configuración IA: Administrador | [Modelos IA](ai-models.md) |
| Administración > Inteligencia artificial > **Kad** | Modelo utilizado por Kad · Habilitar chat · Habilitar MCP · Búsqueda web · Retención de conversaciones (días) · Vida útil máxima de la clave (días) · Clave de búsqueda web (instalación) · Longitud máxima de una respuesta de Kad (tokens) (instalación) | Configuración IA: Administrador | [Configuración de Kad](ai-settings.md) |
| Administración > Inteligencia artificial > **Uso y costes** | Uso de tokens · Usuarios activos (30d) · Coste por agente · Agentes este mes | Configuración IA: Administrador | [Uso y costes](ai-usage.md) |
| Administración > Integraciones > **Integraciones** | Integración GLPI · URL de GLPI · Token de aplicación · Token de usuario · Monitorización: PRTG · Dirección del servidor · Clave API · Inventario de Netbox | Configuración IA: Administrador o Infraestructura: Administrador | [Integraciones](integrations.md) |

## Instalación

| Página | Configuración | Derecho para modificarlos | Manual |
|---|---|---|---|
| Administración > Instalación > **Correo electrónico** | Servidor SMTP · Resend · Dirección del servidor · Puerto · TLS implícito · Nombre de usuario · Remitente · Clave de API | El rol Administrador y acceso a todos los datos | [Correo electrónico](email.md) |
| Administración > Instalación > **Seguridad** | Sesiones y enlaces · Inactividad antes del cierre de sesión · Enlace de restablecimiento de contraseña · Enlace de invitación · Conservación · Eventos de inicio de sesión | El rol Administrador y acceso a todos los datos | [Seguridad](security.md) |
| Administración > Instalación > **Fuentes externas** | Vulnerabilidades (NVD, CISA, EPSS, ENISA) · Lista publicada de CVE (CVE.org) · Correcciones anunciadas por los editores, de Kadratis (CC BY-SA 4.0) · Paquetes Linux · Catálogo de tecnologías (endoflife.date) · Clave de API de la NVD | El rol Administrador y acceso a todos los datos | [Fuentes externas](external-feeds.md) |
| Administración > Instalación > **Tareas programadas** | Programación · Habilitada · Última ejecución · Ejecutar ahora | El rol Administrador y acceso a todos los datos | [Tareas programadas](scheduled-tasks.md) |
| Administración > Instalación > **Archivo de configuración** | Definido en el archivo · Introducido en pantalla · Valor por defecto · Filtrar las variables | El rol Administrador y acceso a todos los datos | [Archivo de configuración](on-premise/configuration-file.md) |

El host de la plataforma del servicio en la nube tiene sus propias páginas, que usa el operador del servicio. No figuran aquí.
