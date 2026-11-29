# Administración

La sección de Administración proporciona acceso a la gestión de usuarios, configuración de roles, facturación, ajustes de autenticación, controles de personalización y el registro de auditoría, que también registra los accesos y las exportaciones. Estas páginas normalmente están restringidas a los administradores.

## Dónde encontrarla

Navegue a **Administración** desde el menú principal para acceder al centro de administración.

**Permisos**: Las distintas páginas de administración requieren permisos diferentes:
- Empresas, Departamentos, Proveedores, Cuentas: `{recurso}:reader` para ver
- Usuarios y acceso: `users:reader` para ver, `users:admin` para gestionar
- Roles: `users:admin` para ver y editar
- Registro de auditoría: Requiere `organization:reader` y acceso a todos los datos
- Acceso a los datos: Requiere `users:admin` y acceso a todos los datos (vea [Acceso a los datos](data-access.md))
- Facturación: Requiere el rol de administrador de facturación
- Autenticación: `organization:reader` para ver; cada acción requiere `organization:admin`, `users:admin` y acceso a todos los datos (con flag de funcionalidad; requiere SSO habilitado). Vea [Autenticación](authentication.md)
- Personalización: `organization:reader` para ver, `organization:admin` para modificar (solo host del espacio de trabajo; accesible desde la barra lateral)
- Datos de ejemplo: Requiere el rol de administrador (solo espacios de trabajo en la nube; accesible desde la barra lateral)

El permiso Usuarios abarca las personas y los roles. Autenticación, Personalización y el Registro de auditoría siguen el permiso Organización: un rol con `users:admin` y sin el permiso Organización no los ve en el menú Administración ni puede abrirlos. Organización en el nivel Lector basta por sí sola para mostrar el menú Administración con estas páginas.

---

## Centro de Administración

La página principal de Administración proporciona acceso rápido a las funciones administrativas principales:

| Tarjeta | Descripción | Permiso requerido |
|---------|-------------|-------------------|
| **Empresas** | Gestionar empresas y métricas anuales | `companies:reader` |
| **Departamentos** | Gestionar departamentos y plantilla | `departments:reader` |
| **Proveedores** | Gestionar proveedores y contactos | `suppliers:reader` |
| **Cuentas** | Gestionar códigos contables | `accounts:reader` |
| **Usuarios y acceso** | Gestionar usuarios y roles | `users:reader` |
| **Roles** | Definir permisos de roles | `users:admin` |
| **Registro de auditoría** | Consultar el historial de cambios, los accesos y las exportaciones | `organization:reader` |
| **Facturación** | Plan y facturas | Administrador de facturación |

Autenticación, Personalización y Datos de ejemplo están disponibles desde la navegación lateral pero no aparecen en la página principal del centro de Administración.

---

## Personalización

Utilice **Administración > Personalización** para aplicar la identidad de su empresa en Kadratis.

- Ruta: `/admin/branding`
- Permiso: `organization:reader` para ver, `organization:admin` para modificar. Un lector ve los mismos campos, en gris, sin ningún botón
- Alcance: solo hosts de espacio de trabajo (no disponible en el host de administración de la plataforma)

La Personalización le permite:
- Subir o eliminar el logotipo de su espacio de trabajo
- Controlar si el logotipo se muestra en modo oscuro
- Configurar colores primarios separados para los modos claro y oscuro
- Restablecer toda la personalización a los valores predeterminados

Para instrucciones detalladas paso a paso, consulte: [Personalización](branding.md)

---

## Datos de ejemplo

Use **Administración › Datos de ejemplo** para llenar un espacio de trabajo vacío con Fromage & Co, una quesería ficticia, y para borrar después todo el espacio de trabajo.

- Ruta: `/admin/sample-data`
- Quién: los usuarios con el rol Administrador
- Alcance: solo espacios de trabajo en la nube

Para el contenido del conjunto, lo que el borrado elimina y conserva, y el banner de la página de inicio, consulte: [Datos de ejemplo](sample-data.md)

---

## Configuración

La página de Configuración le permite gestionar su perfil personal y sus preferencias de notificación. Acceda a ella desde el menú de usuario (avatar superior derecho) o navegue a `/settings`.

La página tiene estas pestañas, cada una con su propia URL:
- `/settings/profile` (predeterminada): Pestaña de Perfil
- `/settings/notifications`: Pestaña de Notificaciones
- `/settings/appearance`: Pestaña de Apariencia
- `/settings/connected-apps`: Pestaña de Aplicaciones conectadas, visible cuando se ofrece la API MCP (véase [Aplicaciones conectadas](connected-apps.md))
- `/settings/about`: Pestaña Acerca de

### Perfil

Edite su información personal:
- **Nombre** / **Apellido**
- **Puesto de trabajo**
- **Teléfono profesional** / **Teléfono móvil**

Si su organización utiliza Microsoft Entra ID (SSO), algunos campos pueden estar sincronizados desde Entra y no pueden editarse en Kadratis.

Si su cuenta no tiene nombre ni apellido, una pequeña ventana se los pide tras iniciar sesión. **Más tarde** la oculta en este navegador. Puede cambiar ambos aquí en cualquier momento.

### Notificaciones

Controle qué notificaciones por correo electrónico recibe.

**Conmutador principal**: Active o desactive todas las notificaciones por correo electrónico con el interruptor **Notificaciones por correo electrónico** en la parte superior.

**Categorías por espacio de trabajo** (cada una con su propio conmutador de activar/desactivar):

| Espacio de trabajo | Categorías de notificación |
|---------------------|----------------------------|
| **Portafolio** | Cambios de estado, cuando se le añade a un equipo, cambios de equipo en elementos que usted dirige, comentarios |
| **Tareas** | Asignación (como asignado, solicitante o visor), cambios de estado, comentarios |
| **Presupuesto** | Alertas de vencimiento, cambios de estado, comentarios |
| **Tecnologías** | Vulnerabilidades críticas o altas encontradas en las tecnologías de las que usted es responsable de TI. Se muestra cuando se siguen las vulnerabilidades |

Las **Alertas de vencimiento** envían un correo a los responsables de un contrato, de una línea OPEX o de una línea CAPEX 30, 14, 7 y 1 día(s) antes de sus fechas: la próxima fecha límite de rescisión de un contrato, el fin de un contrato que no se renovará (el fin de su periodo, o su fin de validez si llega antes), el fin de validez de una línea OPEX o CAPEX. Un contrato con renovación tácita no recibe aviso del fin de cada periodo. Solo las reciben los responsables que activaron las notificaciones de Presupuesto y las **Alertas de vencimiento**. La comprobación se ejecuta cada día a las 08:00 UTC. Cada recordatorio se envía una sola vez al día a cada destinatario, aunque la comprobación vuelva a ejecutarse ese día, por ejemplo tras un reinicio.

Las **Notificaciones de tecnologías** envían un correo a los responsables de TI de una tecnología sobre sus nuevas vulnerabilidades críticas o altas, tras la comprobación que las encuentra. Consulte [Vulnerabilidades](vulnerabilities.md#notificaciones-por-correo-electronico) para saber qué se anuncia.

**Correo electrónico de revisión semanal**: Reciba un resumen periódico de su actividad y elementos próximos. Configure:
- **Día de la semana** (p. ej., Lunes)
- **Hora** (hora en su zona horaria)
- **Zona horaria**

Utilice el botón **Vista previa del correo** para enviarse un correo de prueba y verificar el formato. Una semana sin novedades no envía ningún correo, y la vista previa lo indica.

Todos los cambios se guardan automáticamente al activar/desactivar interruptores o cambiar selecciones.

### Acerca de Kadratis

Abra **Acerca de Kadratis** desde el menú de usuario, bajo **Cerrar sesión**. La entrada del menú también muestra la versión. La pestaña **Acerca de** de esta página muestra el mismo contenido:

- La versión y el despliegue (nube o instalación local)
- En la nube, durante una prueba, los días restantes, con un enlace **Elegir un plan** para los administradores de facturación
- Durante una prueba, el recorrido elegido en la primera apertura, con **Cambiar**, y **Mostrar los primeros pasos** cuando el mosaico de los primeros pasos está oculto. Véase [Mi panel de control](my-dashboard.md#trial-first-steps)
- Enlaces a las notas de esta versión, la documentación, kadratis.com y el código fuente (licencia AGPL-3.0)
- En instalación local, un enlace a la guía de actualización

**Soporte** indica dónde obtener ayuda:

- En la nube, el soporte por correo está incluido. La dirección del soporte abre un correo que ya contiene la versión, el espacio de trabajo, el despliegue y su navegador. **Copiar la información para el soporte** copia la misma información, para pegarla en un mensaje.
- En instalación local, si tiene un contrato de soporte, escriba a la misma dirección, con el mismo correo prellenado y el mismo botón de copia. Si no, haga su pregunta en GitHub Discussions o informe de un problema en GitHub Issues. Un último enlace lleva a la oferta de soporte.

---

## Consejos

  - **Duplique roles integrados**: En lugar de crear roles desde cero, duplique un rol integrado y ajuste los permisos. Esto ahorra tiempo y garantiza que no omita recursos importantes.
  - **Use múltiples roles para mayor flexibilidad**: Asigne a los usuarios múltiples roles para combinar permisos, por ejemplo, un rol de "Lector de finanzas" más un rol de "Gestor de proyectos".
  - **Utilice SSO**: Si tiene Microsoft 365, conecte Entra ID para facilitar la gestión de usuarios y la sincronización automática de perfiles.
  - **Desactive, no elimine**: Cuando alguien se va, desactive su cuenta para preservar el historial de auditoría.
  - **Revise los permisos periódicamente**: Audite los permisos de los roles de forma regular para mantener el principio de mínimo privilegio.
