# Dónde se ajusta cada parámetro

Los parámetros se ajustan en cuatro niveles:

- **Mi cuenta**: lo que solo le concierne a usted, como su perfil y sus notificaciones.
- **Módulos**: los parámetros de un módulo, bajo su propio menú, como las columnas presupuestarias o los criterios de evaluación del portafolio.
- **Administración**: lo que vale para toda la organización, como los usuarios, los roles y la autenticación.
- **Instalación**: lo que vale para la propia instalación, como el correo electrónico y las tareas programadas. En sus propios servidores, los ajusta el rol Administrador con acceso a todos los datos. En el servicio en la nube, lo hace el operador del servicio.

La página [Toda la configuración](all-settings.md) de la aplicación lleva a las mismas páginas, filtradas según sus derechos. Las tablas siguientes indican, para cada página, su ruta de menú, los ajustes que contiene, el derecho necesario para modificarlos y la página de este manual que la describe.

## Mi cuenta

| Página | Menú | Ajustes | Derecho para modificarlos | Manual |
|---|---|---|---|---|
| **Perfil** | Mi cuenta | Nombre · Apellido · Cargo · Teléfono profesional · Teléfono móvil · Idioma | Cualquier persona con sesión iniciada | [Mi cuenta > Perfil](my-account.md#perfil) |
| **Seguridad** | Mi cuenta | Contraseña actual · Nueva contraseña · Confirmar la nueva contraseña · Cambiar la contraseña | Una cuenta con contraseña propia | [Mi cuenta > Seguridad](my-account.md#seguridad) |
| **Notificaciones** | Mi cuenta | Notificaciones por correo electrónico · Notificaciones de tareas · Notificaciones del portafolio · Notificaciones presupuestarias · Alertas de vencimiento | Cualquier persona con sesión iniciada | [Mi cuenta > Notificaciones](my-account.md#notificaciones) |
| **Apariencia** | Mi cuenta | Claro · Oscuro · Sistema | Cualquier persona con sesión iniciada | [Mi cuenta > Apariencia](my-account.md#apariencia) |
| **Aplicaciones conectadas** | Mi cuenta | Aplicaciones conectadas · Claves API · Desconectar · Revocar | MCP IA: Lector | [Aplicaciones conectadas](connected-apps.md) |
| **Personalizar la página de inicio** |  | Añadir un mosaico · Ocultar el mosaico · Opciones del mosaico · Ocultar la sección | Cualquier persona con sesión iniciada | [Mi panel de control > Mosaicos del panel](my-dashboard.md#mosaicos-del-panel) |

## Módulos

| Página | Menú | Ajustes | Derecho para modificarlos | Manual |
|---|---|---|---|---|
| **Configuración** | Gestión presupuestaria | Configuración · Operaciones | (Configuración y operaciones del presupuesto: Administrador o Presupuesto: Administrador o ((Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Empresas: Administrador o Departamentos: Administrador))) y acceso a todos los datos | [Configuración del presupuesto](budget-operations.md) |
| **Monedas** | Gestión presupuestaria > Configuración | Moneda de reporting · Moneda predeterminada · Monedas permitidas · Tipos de cambio | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Monedas](currencies.md) |
| **Columnas presupuestarias** | Gestión presupuestaria > Configuración | Nombre · Visible · Sigue el reparto y las líneas · Por defecto | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Columnas presupuestarias](budget-operations.md#columnas-presupuestarias) |
| **Método de asignación por defecto** | Gestión presupuestaria > Configuración | Método por defecto · Ámbito de las sociedades · Sociedades · Ejercicio | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Método de asignación por defecto](budget-operations.md#metodo-de-asignacion-por-defecto) |
| **Congelar / descongelar datos** | Gestión presupuestaria > Configuración | Columna · Descongelar ambas · Congelar ambas · Congelado | Configuración y operaciones del presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Congelar / descongelar datos](budget-operations.md#congelar-descongelar-datos) |
| **Copiar columnas presupuestarias** | Gestión presupuestaria > Configuración | Importes · Asignaciones · Columna de destino · Año de destino | Presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Copiar columnas presupuestarias](budget-operations.md#copiar-columnas-presupuestarias) |
| **Vaciar una columna presupuestaria** | Gestión presupuestaria > Configuración | Columna presupuestaria · Año · Vaciar la columna | Presupuesto: Administrador y acceso a todos los datos | [Configuración del presupuesto > Vaciar una columna presupuestaria](budget-operations.md#restablecer-columna-presupuestaria) |
| **Congelar datos maestros** | Gestión presupuestaria > Configuración | Indicadores de empresas · Indicadores de departamentos · Empresas · Departamentos | (Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Configuración y operaciones del presupuesto: Administrador o Empresas: Administrador o Departamentos: Administrador) y acceso a todos los datos | [Congelar datos maestros y copiar indicadores anuales > Congelar datos maestros](master-data-operations.md#congelar-datos-maestros) |
| **Copiar indicadores anuales** | Gestión presupuestaria > Configuración | Año de origen · Año de destino · Indicadores de la empresa · Fuentes de datos | (Presupuesto: Lector o Configuración y operaciones del presupuesto: Lector) y (Configuración y operaciones del presupuesto: Administrador o Empresas: Administrador o Departamentos: Administrador) y acceso a todos los datos | [Congelar datos maestros y copiar indicadores anuales > Copiar indicadores anuales](master-data-operations.md#copiar-indicadores-anuales) |
| **Configuración de contratos** | Gestión presupuestaria > Contratos | Plazo de decisión antes de la fecha límite de rescisión (días) · Configuración · Configuración de contratos | Contratos: Administrador y acceso a todos los datos | [Contratos > Plazo de decisión](contracts.md#plazo-de-decision) |
| **Configuración del panorama IT** | Panorama IT > Configuración | Clasificaciones y continuidad · Criticidad de negocio · Criticidad cibernética · Confidencialidad de los datos · Olas de recuperación · Proveedores cloud · Tipos de alojamiento · Zonas de administración · Tipos de activo · Tipos de conexión · Dominios · Entidades · Tipos de dirección IP · Zonas de red · Roles de servidor · Subredes · Familias de tecnologías · Métodos de acceso · Categorías de aplicación · Patrones de integración · Modos de autenticación de interfaz · Categorías de datos de interfaz · Formatos de datos de interfaz · Protocolos de interfaz · Tipos de disparador de interfaz · Estados del ciclo de vida · Categorías de incidente | Configuración del panorama IT: Administrador | [Configuración del panorama IT](it-ops-settings.md) |
| **Netbox** | Panorama IT > Configuración | Clústeres · Sitio de Netbox · Rol de Netbox · Plataforma de Netbox · Sincronizar ahora | Infraestructura: Administrador | [Sincronización con Netbox](netbox.md) |
| **Criterios de evaluación** | Portafolio > Configuración | Las solicitudes obligatorias obtienen automáticamente 100 puntos · Criterios de evaluación · Añadir criterio · Peso · Invertido | Configuración de portafolio: Administrador | [Configuración del portafolio > Criterios de evaluación](portfolio-settings.md#criterios-de-evaluacion) |
| **Competencias** | Portafolio > Configuración | Añadir competencia · Añadir los valores predeterminados · Nombre de la competencia · Categoría | Configuración de portafolio: Administrador | [Configuración del portafolio > Competencias](portfolio-settings.md#competencias) |
| **Plantillas de fase** | Portafolio > Configuración | Añadir plantilla · Fases · Nombre de la plantilla · Hito | Configuración de portafolio: Administrador | [Configuración del portafolio > Plantillas de fases](portfolio-settings.md#plantillas-de-fases) |
| **Clasificación** | Portafolio > Configuración | Orígenes · Categorías y líneas · Tipos de tarea | Configuración de portafolio: Administrador | [Configuración del portafolio > Clasificación](portfolio-settings.md#clasificacion) |
| **Equipos** | Portafolio > Configuración | Añadir equipo · Añadir los valores predeterminados · Miembros · Crear equipo | Configuración de portafolio: Administrador | [Configuración del portafolio > Equipos](portfolio-settings.md#equipos) |
| **Tipos de contrato** | Portafolio > Configuración | Añadir tipo de contrato · Añadir los valores predeterminados · Colaboradores · Crear tipo de contrato | Configuración de portafolio: Administrador | [Configuración del portafolio > Tipos de contrato](portfolio-settings.md#tipos-de-contrato) |
| **Contexto compartido** | Agentes IA | Perfiles · Descripción · Nombre · Líneas de contexto | Agentes IA ofrecidos por la instalación y Agentes IA: Lector y (Agentes IA: Administrador o Configuración IA: Administrador) | [Agentes IA: contexto compartido](agents-shared-context.md) |
| **Configuración** | Agentes IA > Vista general | Objetivo · Segmentación · Capacidades · Fuentes de conocimiento y web · Configuración operativa · Modelo IA | Agentes IA ofrecidos por la instalación y Agentes IA: Lector y (Agentes IA: Administrador o Configuración IA: Administrador) | [Agentes IA: vista general](agents-overview.md) |
| **Gestionar tipos** | Base de conocimiento | Nombre · Descripción · Orden · Dejar de proponer · Predeterminado | Base de conocimiento: Administrador | [Base de conocimiento > Plantillas y tipos de documento](knowledge.md#plantillas-y-tipos-de-documento) |
| **Gestionar biblioteca** | Base de conocimiento | Nombre de la biblioteca · Propietario · Acceso restringido | Base de conocimiento: Lector y el derecho de gestionar la biblioteca, otorgado en cada biblioteca | [Base de conocimiento > Bibliotecas](knowledge.md#bibliotecas) |

## Administración

| Página | Menú | Ajustes | Derecho para modificarlos | Manual |
|---|---|---|---|---|
| **Usuarios** | Administración | Invitar · Importar CSV · Desactivar · Tipo de cuenta · Acceso | Usuarios: Administrador | [Usuarios](users.md) |
| **Roles** | Administración | Nombre del rol · Descripción · Nuevo rol · Duplicar | Usuarios: Administrador | [Roles](roles.md) |
| **Acceso a los datos** | Administración | Persona · Nodos · Roles · Importar CSV | Usuarios: Administrador y acceso a todos los datos | [Acceso a los datos](data-access.md) |
| **Registro de auditoría** | Administración | Usuario · Acción · Tabla · Antes · Después | Organización: Lector y acceso a todos los datos | [Registro de auditoría](audit-log.md) |
| **Facturación** (solo en la nube) | Administración | Cambiar plan · Gestionar el pago · Número de IVA · Información de facturación | Facturación: Lector y (el rol Administrador o Facturación: Administrador) | [Facturación](billing.md) |
| **Autenticación** | Administración | Microsoft Entra ID · ID de directorio (inquilino) · Conectar · Probar inicio de sesión · Sincronizar ahora · Sincronización diaria · Aplicación de Microsoft Entra (instalación) · Id. de aplicación (cliente) (instalación) | Organización: Administrador y Usuarios: Administrador y acceso a todos los datos | [Autenticación](authentication.md) |
| **Personalización** | Administración | Colores primarios · Color primario modo claro · Color primario modo oscuro · Subir logo · Usar el nombre del espacio de trabajo · Usar el logo del modo claro | Organización: Administrador | [Personalización](branding.md) |
| **Datos de ejemplo** (solo en la nube) | Administración | Cargar datos de ejemplo · Borrar todo y empezar de cero · Estado | El rol Administrador | [Datos de ejemplo](sample-data.md) |
| **Modelos IA** | Administración > Inteligencia artificial | Modelo · Predeterminado · Precio entrada / M tokens · Clave API | Configuración IA: Administrador | [Modelos IA](ai-models.md) |
| **Kad** | Administración > Inteligencia artificial | Modelo utilizado por Kad · Habilitar chat · Habilitar MCP · Búsqueda web · Retención de conversaciones (días) · Vida útil máxima de la clave (días) · Clave de búsqueda web (instalación) · Longitud máxima de una respuesta de Kad (tokens) (instalación) | Configuración IA: Administrador | [Configuración de Kad](ai-settings.md) |
| **Uso y costes** | Administración > Inteligencia artificial | Uso de tokens · Usuarios activos (30d) · Coste por agente · Agentes este mes | Configuración IA: Administrador | [Uso y costes](ai-usage.md) |
| **Integraciones** | Administración > Integraciones | Integración GLPI · URL de GLPI · Token de aplicación · Token de usuario · Monitorización: PRTG · Dirección del servidor · Clave API · Inventario de Netbox | Configuración IA: Administrador o Infraestructura: Administrador | [Integraciones](integrations.md) |

## Instalación

| Página | Menú | Ajustes | Derecho para modificarlos | Manual |
|---|---|---|---|---|
| **Correo electrónico** | Administración > Instalación | Servidor SMTP · Resend · Dirección del servidor · Puerto · TLS implícito · Nombre de usuario · Remitente · Clave de API | El rol Administrador y acceso a todos los datos | [Correo electrónico](email.md) |
| **Seguridad** | Administración > Instalación | Sesiones y enlaces · Inactividad antes del cierre de sesión · Enlace de restablecimiento de contraseña · Enlace de invitación · Conservación · Eventos de inicio de sesión | El rol Administrador y acceso a todos los datos | [Seguridad](security.md) |
| **Fuentes externas** | Administración > Instalación | Vulnerabilidades (NVD, CISA, EPSS, ENISA) · Lista publicada de CVE (CVE.org) · Catálogo de tecnologías (endoflife.date) · Clave de API de la NVD | El rol Administrador y acceso a todos los datos | [Fuentes externas](external-feeds.md) |
| **Tareas programadas** | Administración > Instalación | Programación · Habilitada · Última ejecución · Ejecutar ahora | El rol Administrador y acceso a todos los datos | [Tareas programadas](scheduled-tasks.md) |
| **Archivo de configuración** | Administración > Instalación | Definido en el archivo · Introducido en pantalla · Valor por defecto · Filtrar las variables | El rol Administrador y acceso a todos los datos | [Archivo de configuración](on-premise/configuration-file.md) |

El host de la plataforma del servicio en la nube tiene sus propias páginas, que usa el operador del servicio. No figuran aquí.
