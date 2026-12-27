# Roles

Defina qué puede hacer cada rol en todo Kadratis.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta: **Administración → Roles**
- Ruta URL: `/admin/roles`
- Permiso: `users:admin`, para abrir la página y para modificar los roles; `organization:reader` con acceso a todos los datos, para abrirla en solo lectura

## Cómo funcionan los roles

Cada rol tiene niveles de permiso para diferentes recursos:
- **Ninguno**: Sin acceso a este recurso
- **Lector**: Solo lectura
- **Colaborador**: Ver y editar elementos existentes, añadir comentarios y adjuntos, pero no puede crear nuevos elementos de nivel superior. El editor de roles ofrece este nivel en la mayoría de los recursos (no en Conocimiento, configuración de IA, chat de Kad, acceso MCP, Organización ni configuración del panorama IT). Los proyectos del portafolio, los incidentes y los agentes IA lo usan hoy. En Costes del portafolio, este nivel se llama **Lector detallado**. En todos los demás recursos, los cambios exigen el nivel Miembro, así que un Colaborador tiene allí acceso de Lector.
- **Miembro**: Ver, crear y editar
- **Administrador**: Acceso completo incluyendo eliminación

## Grupos de permisos

Los recursos están organizados en grupos para facilitar la gestión:

**Presupuesto y Finanzas**
| Recurso | Qué controla |
|---------|--------------|
| `budget` | Líneas presupuestarias, OPEX y CAPEX |
| `budget_ops` | **Configuración y operaciones del presupuesto**, incluida la configuración de monedas |
| `contracts` | Contratos con proveedores |
| `analytics` | Dimensiones analíticas |
| `reporting` | Acceso a informes |

El recurso Presupuesto cubre por igual las líneas OPEX y CAPEX. Un rol que antes tenía niveles distintos en OPEX y CAPEX conserva el más alto de los dos en Presupuesto.

Los nombres del proveedor, de las empresas y de los departamentos que lleva una línea presupuestaria que usted puede leer siguen siendo legibles, aunque su rol no pueda abrir esas listas.

**Gestión del Portafolio**
| Recurso | Qué controla |
|---------|--------------|
| `portfolio_requests` | Solicitudes del portafolio |
| `portfolio_projects` | Proyectos del portafolio |
| `portfolio_planning` | Planificación del portafolio |
| `portfolio_reports` | Informes del portafolio |
| `portfolio_settings` | Configuración del portafolio |
| `portfolio_costs` | **Costes del portafolio**: el coste de los proyectos y las solicitudes (tiempo, líneas presupuestarias, costes introducidos), y los costes diarios |

**Costes del portafolio** da el coste de los proyectos y las solicitudes: su tiempo, sus líneas presupuestarias y los costes introducidos a mano. Sus niveles:

- **Lector**: la pestaña **Costes** de proyectos y solicitudes: el tiempo por tipo de contrato, las líneas presupuestarias con su parte, los costes introducidos y los totales, y en un proyecto su presupuesto y la desviación. Ninguna persona y ningún coste diario.
- **Lector detallado**: la misma pestaña, persona por persona con el coste diario de cada una, y los miembros que cubre cada línea presupuestaria. Los costes diarios se pueden leer en la configuración del portafolio, en los perfiles de colaborador, en el historial de los registros y en el registro de auditoría.
- **Miembro**: además fija la parte de las líneas presupuestarias, los miembros que cubren y los costes introducidos, y congela el presupuesto de un proyecto ya iniciado. Vincular o desvincular una línea presupuestaria desde la pestaña **Costes** requiere además una lectura del presupuesto, sobre una línea dentro de su acceso a los datos.
- **Administrador**: además vuelve a congelar el presupuesto de un proyecto, y fija los costes diarios de los tipos de contrato y de los colaboradores.

El derecho se aplica a los proyectos y solicitudes que usted ya puede abrir. Nombra las líneas presupuestarias con su parte sin ningún derecho sobre el presupuesto; su proveedor solo se muestra a las personas que leen el presupuesto. Sin él, la pestaña **Costes** está oculta y el esfuerzo se muestra en días. **Lector** es una vista simplificada: con los días de cada persona, legibles en la pestaña **Esfuerzo**, sus importes permiten deducir un coste diario. Para que una persona no lea ningún coste, no le dé ningún nivel de este derecho.

**Panorama IT**
| Recurso | Qué controla |
|---------|--------------|
| `applications` | Aplicaciones |
| `infrastructure` | Servidores e infraestructura |
| `locations` | Datos maestros de ubicaciones |
| `settings` | Solo la **configuración del panorama IT**. Lector o Administrador |

**Datos maestros**
| Recurso | Qué controla |
|---------|--------------|
| `companies` | Datos maestros de empresas |
| `departments` | Datos maestros de departamentos |
| `cost_centers` | Centros de coste y sus grupos |
| `working_day_profiles` | Calendarios laborales, para las líneas con precio por día |
| `suppliers` | Datos maestros de proveedores |
| `contacts` | Directorio de contactos |
| `accounts` | Plan de cuentas |
| `business_processes` | Catálogo de procesos de negocio |

**Tareas**
| Recurso | Qué controla |
|---------|--------------|
| `tasks` | Gestión de tareas |

**Conocimiento**
| Recurso | Qué controla |
|---------|--------------|
| `knowledge` | Artículos de la base de conocimiento |

El recurso Conocimiento admite los niveles Lector, Miembro y Administrador (Colaborador no está disponible para este recurso).

**Administración**
| Recurso | Qué controla |
|---------|--------------|
| `users` | Gestión de usuarios y roles |
| `organization` | **Organización**: Autenticación, Personalización y el Registro de auditoría. Lector o Administrador |
| `billing` | Facturación y suscripción |

Organización y Configuración del panorama IT tienen dos niveles, Lector y Administrador. Un rol que tenía Miembro en la configuración del panorama IT muestra Lector, con el mismo acceso que antes.

## Tipos de roles

Los roles se clasifican según cómo pueden modificarse:

| Etiqueta | Descripción |
|----------|-------------|
| **Sistema** | No puede modificarse. Administrador tiene acceso completo; Contacto es solo para entradas del directorio. |
| **Integrado** | Roles preconfigurados que proporcionan patrones de acceso estándar. No se pueden modificar directamente; utilice **Duplicar** para crear una copia personalizable. |
| _(sin etiqueta)_ | Roles personalizados que usted crea. Totalmente editables. |

## Roles integrados

Kadratis incluye roles preconfigurados organizados por área funcional:

**Presupuesto**: Administrador de presupuesto, Miembro de presupuesto, Lector de presupuesto
**Portafolio**: Administrador de portafolio, Miembro de portafolio, Lector de portafolio, **Colaborador de negocio**
**Panorama IT**: Administrador de panorama IT, Miembro de panorama IT, Lector de panorama IT
**Datos maestros**: Administrador de datos maestros, Miembro de datos maestros, Lector de datos maestros
**Tareas**: Administrador de tareas, Miembro de tareas, Lector de tareas
**Costes del portafolio**: Administrador de costes del portafolio, Miembro de costes del portafolio, Lector detallado de costes del portafolio, Lector de costes del portafolio

Nadie recibe un rol de Costes del portafolio por defecto. El rol Administrador tiene el nivel Administrador en Costes del portafolio.

### El rol de Colaborador de negocio

El rol de **Colaborador de negocio** está diseñado para partes interesadas del negocio que participan en el proceso del portafolio sin privilegios completos de gestión de proyectos. Un Colaborador de negocio puede:

- **Enviar y gestionar solicitudes del portafolio** (acceso completo de miembro a solicitudes)
- **Editar proyectos existentes**: actualizar campos, añadir comentarios, subir adjuntos, gestionar fases, hitos, dependencias y entradas de tiempo
- **Crear y trabajar en tareas del proyecto**: añadir tareas a proyectos, registrar tiempo y publicar comentarios
- **Ver usuarios, empresas, departamentos y contactos** para selecciones en desplegables

Un Colaborador de negocio **no puede**:
- Crear nuevos proyectos (requiere nivel Miembro en proyectos del portafolio)
- Convertir solicitudes en proyectos (requiere nivel Miembro)
- Importar y exportar (requiere nivel Administrador)

Este rol cubre la brecha entre el acceso de solo lectura (Lector) y la gestión completa de proyectos (Miembro), permitiendo a los usuarios de negocio contribuir activamente sin la capacidad de crear nuevos proyectos.

En la hoja de ruta de la página de [planificación](portfolio-planning.md), que también requiere Planificación del portafolio, un Colaborador de negocio ve sin su nombre los proyectos en los que no participa. Con el nivel Lector en Informes del portafolio, todos los proyectos aparecen allí con su nombre, como en los informes. La carga de cada persona también requiere Informes del portafolio; sin este derecho, la hoja de ruta muestra la carga de cada equipo, sea cual sea su tamaño.

## El rol de Contacto

El rol de **Contacto** es un rol especial del sistema para usuarios que aparecen en listas desplegables pero no necesitan iniciar sesión. Usos comunes:

- Solicitantes o patrocinadores que solo necesitan ser referenciados, no usuarios activos
- Partes interesadas externas listadas con fines de seguimiento
- Entradas de marcador de posición para la estructura organizacional

**Usuarios con rol de Contacto:**
- No pueden iniciar sesión en Kadratis
- No cuentan en el total de usuarios habilitados
- No reciben notificaciones por correo electrónico (incluso si están asignados a proyectos/tareas)
- Pueden ser seleccionados en desplegables de usuario (p. ej., como patrocinador del proyecto)

Si alguien con el rol de Contacto necesita usar activamente Kadratis, cambie su rol a un rol regular (p. ej., Lector, Miembro) e invítelo.

Hay una excepción: la persona creada automáticamente en su primer inicio de sesión con Microsoft u OpenID Connect también tiene el rol de Contacto. Puede iniciar sesión, pero solo llega a la página de acceso pendiente hasta que le asigne un rol. La cuadrícula la muestra como **Acceso pendiente**.

## Gestión de roles

La página de Roles tiene un diseño de dos paneles:
- **Panel izquierdo**: Lista de todos los roles con etiquetas indicando el tipo y un conteo de usuarios para cada rol
- **Panel derecho**: Detalles y permisos del rol seleccionado

**Acciones**:
- **Nuevo rol**: Crear un rol personalizado desde cero. La ventana pide su nombre y una descripción opcional. Un rol nuevo o renombrado no puede llevar el nombre de otro rol, ni un nombre que la página muestra para un rol del sistema o integrado, en cualquiera de sus idiomas.
- **Duplicar**: Copiar un rol existente (incluyendo roles integrados) como punto de partida. La ventana pide el nombre de la copia. No disponible para roles de Sistema ni, sin el rol Administrador, para un rol por encima de sus derechos.
- **Eliminar**: Eliminar un rol personalizado. Un rol asignado a usuarios no se puede eliminar: asígneles primero otro rol. La ventana lo indica antes de cualquier confirmación.
- **Historial**: Los cambios hechos al rol, derecho por derecho. Se muestra a las personas con acceso a todos los datos. Vea [Historial de los registros](record-history.md).

Los cambios se guardan a medida que los hace: un derecho cuando elige su nivel, el nombre y la descripción cuando sale del campo. El estado junto a las acciones indica cuándo se ha guardado el cambio. Un cambio rechazado muestra su motivo bajo su campo.

Sin el rol Administrador, un nivel por encima de sus derechos aparece en gris, salvo que el rol ya lo otorgue. No puede bajar el derecho Usuarios de un rol que tiene cuando ningún otro de sus roles le da la administración de usuarios: pídaselo a otro administrador.

Contactos no ofrece el nivel Ninguno mientras Proveedores esté en Colaborador o superior, ya que los contactos de los proveedores vienen con ellos.

Una persona que lee la organización, con acceso a todos los datos, abre la página en solo lectura: los roles, el número de personas en cada uno y sus derechos, sin ninguna acción.

Un administrador de usuarios, o un lector de la organización, con acceso a todos los datos también puede preguntar a [Kad](ai-assistant.md#tool-calls) por los roles, su número de usuarios y sus derechos. Los cambios se quedan en esta página.

## Crear un rol personalizado

1. Haga clic en **Nuevo rol**
2. Introduzca un nombre y, si lo desea, una descripción
3. Haga clic en **Crear**
4. Configure los niveles de permiso para cada grupo de recursos. Cada nivel se guarda en cuanto lo elige.

**Consejo**: Comience duplicando un rol integrado que se aproxime a lo que necesita, y luego ajuste los permisos.

Cada cambio en un rol (creación, cambio de nombre, permisos, eliminación) queda registrado en el [Registro de auditoría](audit-log.md), con la persona que lo hizo y los valores antes y después.
