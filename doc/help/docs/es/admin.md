# Administración

El módulo **Administración** reúne las páginas con las que dirige su organización en Kadratis: las personas y sus roles, el acceso a los datos, el registro de auditoría, la facturación, el inicio de sesión y la personalización. Según sus permisos y su instalación, también reúne la configuración de IA, las integraciones y las páginas de la instalación. Cada página tiene su propio capítulo en este manual, que se enumera a continuación en el orden del menú.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta URL: `/admin` abre la primera página del menú que usted puede abrir
- El menú muestra solo las páginas que usted puede abrir. Cuando no puede abrir ninguna, el módulo **Administración** no aparece
- **Toda la configuración** es la última entrada del menú, aparte, debajo de las demás secciones

**Permisos**:
- Usuarios: `users:admin`
- Roles: `users:admin` para ver y modificar; `organization:reader` con acceso a todos los datos para ver
- Acceso a los datos: `users:admin` y acceso a todos los datos
- Registro de auditoría: `organization:reader` y acceso a todos los datos
- Facturación: `billing:reader` para ver; cada cambio requiere `billing:admin` o el rol Administrador
- Autenticación: `organization:reader` para ver; cada acción requiere `organization:admin`, `users:admin` y acceso a todos los datos
- Personalización: `organization:reader` para ver, `organization:admin` para modificar
- Datos de ejemplo: el rol Administrador
- Modelos IA, Configuración de Kad y Uso y costes: `ai_settings:admin`
- Integraciones: `ai_settings:admin` o `infrastructure:admin`
- Instalación: en una instalación local, el rol Administrador con acceso a todos los datos; en el servicio en la nube, el administrador de la plataforma, en el host de la plataforma
- Toda la configuración: toda persona que haya iniciado sesión

El permiso Usuarios abarca las personas y los roles. Autenticación, Personalización y el Registro de auditoría siguen el permiso Organización: un rol con `users:admin` y sin el permiso Organización no los ve en el menú **Administración** ni puede abrirlos. Organización en el nivel Lector basta por sí sola para mostrar el menú **Administración** con estas páginas. Con acceso a todos los datos, también abre Roles, en solo lectura.

**Nube e instalación local**: Facturación y Datos de ejemplo solo existen en el servicio en la nube. La sección Instalación aparece en una instalación local; en el servicio en la nube, se encuentra en el host de la plataforma.

---

## Usuarios { #usuarios-y-acceso }

Cree, invite, desactive y elimine a las personas que usan Kadratis, asígneles sus roles, e importe o exporte la lista de usuarios. Consulte [Usuarios](users.md).

## Roles

Defina lo que puede hacer cada rol, módulo por módulo, y duplique un rol integrado para crear el suyo. Consulte [Roles](roles.md).

## Acceso a los datos

Limite a una persona al presupuesto y a los contratos de ciertas empresas o centros de coste. Consulte [Acceso a los datos](data-access.md).

## Registro de auditoría

Consulte los cambios de datos, los accesos, las exportaciones y las importaciones de su espacio de trabajo, y exporte el registro. El valor **Configuración** del filtro **Tabla** reúne los cambios hechos en las páginas de configuración. Consulte [Registro de auditoría](audit-log.md).

## Facturación

Siga su suscripción, elija o cambie su plan, mantenga su información de facturación y descargue sus facturas. Consulte [Facturación](billing.md).

## Autenticación

Configure el inicio de sesión único con Microsoft Entra ID o con su propio servidor OpenID Connect, y siga la sincronización diaria del directorio de Microsoft. Consulte [Autenticación](authentication.md).

---

## Personalización

Utilice **Administración → Personalización** para aplicar la identidad de su empresa en Kadratis.

- Ruta: `/admin/branding`
- Permiso: `organization:reader` para ver, `organization:admin` para modificar. Un lector ve los mismos campos, en gris, sin ningún botón
- Alcance: solo hosts de espacio de trabajo (no disponible en el host de administración de la plataforma)

La Personalización le permite:
- Subir o eliminar el logotipo de su espacio de trabajo
- Controlar si el logotipo se muestra en modo oscuro
- Mostrar el nombre del espacio de trabajo en lugar de cualquier logotipo (**Usar el nombre del espacio de trabajo**)
- Configurar colores primarios separados para los modos claro y oscuro
- Restablecer toda la personalización a los valores predeterminados

Para instrucciones detalladas paso a paso, consulte: [Personalización](branding.md)

---

## Datos de ejemplo

Use **Administración → Datos de ejemplo** para llenar un espacio de trabajo vacío con Fromage & Co, una quesería ficticia, y para borrar después todo el espacio de trabajo.

- Ruta: `/admin/sample-data`
- Quién: los usuarios con el rol Administrador
- Alcance: solo espacios de trabajo en la nube

Para el contenido del conjunto, lo que el borrado elimina y conserva, y el banner de la página de inicio, consulte: [Datos de ejemplo](sample-data.md)

---

## Inteligencia artificial

La sección **Inteligencia artificial** del menú reúne tres páginas, para los administradores de la configuración de IA cuando las funcionalidades de IA están activadas en su espacio de trabajo:

- [Modelos IA](ai-models.md): los modelos IA que su organización puede usar, sus claves y sus precios, y el modelo predeterminado
- [Configuración de Kad](ai-settings.md): el modelo que usa Kad, las funcionalidades del chat, el tiempo de conservación de las conversaciones y las claves MCP
- [Uso y costes](ai-usage.md): el uso y el coste de la IA en el chat y los agentes

## Integraciones

Conecte Kadratis a su centro de servicios GLPI, a su monitorización y a su inventario Netbox. Consulte [Integraciones](integrations.md).

## Instalación

La sección **Instalación** reúne las páginas de la propia instalación, como las [Tareas programadas](scheduled-tasks.md). En una instalación local, el Administrador las configura aquí. En el servicio en la nube, el administrador de la plataforma las configura en el host de la plataforma.

## Toda la configuración

Todas las páginas de configuración que usted puede abrir, en una sola pantalla: su cuenta, la configuración de cada módulo y la administración de su organización. Consulte [Toda la configuración](all-settings.md).

---

## Mi cuenta

Su propia configuración (perfil, contraseña, notificaciones, apariencia, aplicaciones conectadas) está en la página **Mi cuenta** del menú de usuario. Consulte [Mi cuenta](my-account.md).

---

## Consejos

  - **Duplique roles integrados**: En lugar de crear roles desde cero, duplique un rol integrado y ajuste los permisos. Esto ahorra tiempo y garantiza que no omita recursos importantes.
  - **Use múltiples roles para mayor flexibilidad**: Asigne a los usuarios múltiples roles para combinar permisos, por ejemplo, un rol de "Lector de finanzas" más un rol de "Gestor de proyectos".
  - **Utilice SSO**: Si tiene Microsoft 365, conecte Entra ID para facilitar la gestión de usuarios y la sincronización automática de perfiles. Con su propio servidor OpenID Connect, por ejemplo Keycloak, las personas inician sesión con su cuenta de empresa.
  - **Desactive, no elimine**: Cuando alguien se va, desactive su cuenta para preservar el historial de auditoría.
  - **Revise los permisos periódicamente**: Audite los permisos de los roles de forma regular para mantener el principio de mínimo privilegio.
