# Usuarios

Gestione quién puede acceder a Kadratis y qué puede hacer.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta: **Administración → Usuarios**
- Ruta URL: `/admin/users`
- Permiso: `users:admin`, para abrir la página y para modificar a las personas

## La cuadrícula de usuarios

**Columnas predeterminadas**:
- **Apellido** / **Nombre**: Nombre del usuario
- **Correo electrónico**: Correo de inicio de sesión
- **Cargo**: Su cargo en la organización
- **Estado**: Un punto de color con el estado de la cuenta. Vea más abajo.
- **Último inicio de sesión**: Cuándo inició sesión la persona por última vez, o **Nunca**
- **Roles**: todos los roles asignados al usuario
- **Tipo de cuenta**: **Local** para las cuentas que inician sesión con correo y contraseña, **Microsoft Entra** para las que inician sesión con Microsoft, **OpenID Connect** para las que inician sesión con su propio servidor
- **Empresa** / **Departamento**: Asignación organizacional del usuario

**Columnas adicionales** (mediante el selector de columnas):
- **Teléfono de empresa** / **Teléfono móvil**: Números de contacto
- **MFA habilitado**: Si la autenticación multifactor está activa
- **Creado**: Cuándo se creó el usuario

En cuanto el acceso a los datos de alguien está limitado, una columna **Acceso** muestra el acceso de cada persona: **Todos los datos**, los nombres de sus nodos, o **Ninguno**. Vea [Acceso a los datos](data-access.md).

**Valores de estado**:

| Estado | Significado |
|--------|-------------|
| **Activado** | La cuenta puede iniciar sesión y usar Kadratis. |
| **Desactivado** | La cuenta se conserva con todo su historial, pero no puede iniciar sesión. |
| **Invitado** | Se envió una invitación y la persona todavía no ha iniciado sesión. |
| **Acceso pendiente** | La persona puede iniciar sesión pero no tiene ningún rol, así que no puede abrir nada. Asígnele un rol para darle acceso. |
| **Contacto** | Solo una entrada del directorio. La persona no inicia sesión. |

La cuadrícula muestra por defecto los usuarios **Activos**. Utilice el conmutador **Mostrar** para alternar entre **Todos**, **Activos**, **Invitados** y **Desactivados**.

## Acciones de gestión de usuarios

Acciones de la barra de herramientas:

| Acción | Descripción | Permiso |
|--------|-------------|---------|
| **Nuevo** | Crear un nuevo usuario | `users:admin` |
| **Importar** | Importación masiva de usuarios desde un archivo CSV o un libro de Excel | `users:admin` |
| **Exportar** | Exportar la lista de usuarios a CSV o Excel | `users:admin` |
| **Invitar** | Enviar invitaciones a los usuarios seleccionados. Consulte [Invitaciones](#invitaciones). | `users:admin` |
| **Desactivar** | Desactivar los usuarios seleccionados. Se cierra su sesión de inmediato. | `users:admin` |
| **Eliminar** | Eliminar permanentemente los usuarios seleccionados. Su propia cuenta se conserva: la confirmación lo indica antes de eliminar nada. Para conservar el historial de un usuario y bloquear su acceso, desactívelo en su lugar | `users:admin` |

La página se abre con `users:admin`, que también da todas las acciones anteriores y las acciones de fila siguientes.

Acciones de fila, desde el menú al final de cada fila:

| Acción | Descripción |
|--------|-------------|
| **Editar** | Abrir el usuario para editarlo. Hacer clic en la fila tiene el mismo efecto. |
| **Activar** / **Desactivar** | Activar o desactivar la cuenta. Al desactivarla se cierra la sesión de la persona de inmediato. |
| **Enviar invitación** | Enviar por correo una invitación. Consulte [Invitaciones](#invitaciones). Oculta para las cuentas vinculadas a Microsoft o a OpenID Connect. |
| **Enviar restablecimiento de contraseña** | Enviar por correo un enlace de restablecimiento de contraseña. Se muestra solo para cuentas locales activadas. |
| **Desvincular de Microsoft** | Convierte una cuenta de Microsoft Entra en local, tras una confirmación: inicia sesión con su contraseña, o crea una con **Contraseña olvidada**. Para una cuenta vinculada a la cuenta de Microsoft equivocada. Se muestra para las cuentas de Microsoft Entra. |
| **Desvincular del inicio de sesión único** | Lo mismo para una cuenta vinculada a OpenID Connect. |
| **Acceso a los datos** | Abre el usuario en la pestaña **Acceso a los datos**. Se muestra a las personas con acceso a todos los datos, en las filas de otras personas. |
| **Eliminar** | Eliminar el usuario permanentemente. Los registros en los que trabajó se conservan, sin él. No puede eliminar su propia cuenta. Para bloquear el acceso de una persona y conservar la cuenta, desactívela en su lugar. |

Sin el rol Administrador, no modifica a ninguna persona que tenga más derechos que usted (un Administrador, o un nivel superior al suyo en un módulo): su menú ofrece **Ver** y **Enviar restablecimiento de contraseña**, su ventana de usuario se abre en solo lectura y su fila no se puede seleccionar. En los roles de un usuario, un rol por encima de sus derechos aparece en gris, salvo que la persona ya lo tenga.

Con acceso a todos los datos, la ventana de usuario tiene también una pestaña **Historial**: los cambios hechos a la persona, a sus roles y a su acceso a los datos. Vea [Historial de los registros](record-history.md).

## Archivo CSV de usuarios

**Exportar** descarga la lista de usuarios como archivo CSV o libro de Excel. **Importar** vuelve a leer un archivo. El diálogo de importación incluye también **Descargar plantilla**: un archivo solo con los encabezados.

Las columnas:

| Columna | Contenido |
|---|---|
| `email` | Obligatoria. La búsqueda ignora mayúsculas y minúsculas. Si varias personas tienen esa dirección, se rechaza la fila. |
| `first_name`, `last_name` | El nombre de la persona |
| `role` | El rol que se asignará. Una persona nueva sin rol recibe el rol **Contact**. En una persona que ya tiene un rol, sustituye el rol principal: el anterior y sus permisos desaparecen, los roles adicionales se conservan. **Contact** quita todos los roles |
| `company_name` | La empresa, por su nombre. Opcional |
| `department_name` | El departamento, por su nombre, en la empresa de la fila. Una fila que cambia la empresa borra el departamento, salvo si nombra uno |
| `status` | `contact`, `invited`, `enabled` o `disabled`. Una persona nueva sin estado recibe `contact` |

Solo `email` es obligatoria, y una columna que el archivo omite nunca se escribe. En una persona que el espacio de trabajo ya tiene, una celda vacía conserva el valor guardado, incluidos el rol y el estado: una fila sin ellos no cambia el acceso de nadie. `-` borra el nombre, los apellidos, la empresa y el departamento. `-` no puede borrar el correo, el rol ni el estado: la fila se rechaza. Vea [Celdas vacías y `-`](csv-files.md#empty-cells-and-clearing).

Cuando su espacio de trabajo inicia sesión con Microsoft Entra ID, el directorio escribe los nombres de sus cuentas. Una fila que da a una de ellas otro nombre o apellido se rechaza, y el archivo no carga nada hasta que usted la corrija. Una fila que conserva los nombres aplica el resto.

La carga crea un rol que el archivo nombra y que su espacio de trabajo no tiene, con una descripción por defecto. La verificación lo lista y no crea nada: un archivo que solo comprueba no cambia ningún rol. Un nombre que aparece dos veces en el archivo se conserva una vez, gana la primera fila. Escriba un rol del sistema o integrado con el nombre que muestra la página, en cualquiera de sus idiomas: `Lector de panorama IT` e `IT Landscape Reader` nombran el mismo rol. Si su espacio de trabajo ya no tiene ese rol integrado, la fila se rechaza.

El archivo no contiene ninguna fecha ni ningún importe. Una importación no define ninguna contraseña: un usuario nuevo inicia sesión tras una invitación o un restablecimiento de contraseña.

Consulte [Archivos CSV y Excel](csv-files.md) para los formatos, la codificación, el separador y los dos pasos de importación.

## Crear un usuario

1. Haga clic en **Nuevo**
2. Complete los campos obligatorios:
   - **Correo electrónico**: Dirección de correo de inicio de sesión (debe ser única)
3. Campos opcionales:
   - **Nombre** / **Apellido**: Nombre del usuario
   - **Puesto de trabajo**: Su cargo en la organización
   - **Teléfono profesional** / **Teléfono móvil**: Números de contacto
   - **Roles**: Asignar uno o más roles (determina los permisos)
   - **Empresa** / **Departamento**: Asignación organizacional
   - **Habilitado**: Si el usuario puede iniciar sesión
4. Haga clic en **Guardar**, o en **Guardar e invitar** para enviar también la invitación. Consulte [Invitaciones](#invitaciones).

Cuando modifica un usuario, la ventana tiene dos pestañas: **Identidad**, con los campos anteriores y los roles, y **Acceso a los datos**, que limita a la persona a una parte del presupuesto y de los contratos. Un solo **Guardar** escribe ambas. La pestaña **Acceso a los datos** se muestra a las personas con acceso a todos los datos, en las cuentas de los demás. Vea [Acceso a los datos](data-access.md).

## Invitaciones

**Enviar invitación**, **Invitar** y **Guardar e invitar** envían a la persona una invitación por correo, tras una confirmación.

Una persona puede enviar hasta 500 invitaciones por hora. En la nube, un espacio de trabajo puede enviar hasta 1.000. Cuando se alcanza el límite, **Invitar** indica cuántas personas se han invitado y nombra a las demás. Siguen seleccionadas: haga clic de nuevo en **Invitar** una hora más tarde.

En un espacio de trabajo sin inicio de sesión único, la invitación contiene un enlace para definir una contraseña. El enlace es válido durante 7 días por defecto; una nueva invitación envía un enlace nuevo.

En un espacio de trabajo donde [Microsoft Entra ID](authentication.md#microsoft-entra-id) está conectado, u [OpenID Connect](authentication.md#openid-connect) activado, la confirmación también pregunta cómo iniciará sesión la persona:

| Opción | La invitación |
|--------|----------------|
| **Con Microsoft** (predeterminado) | Pide a la persona que abra el espacio de trabajo y elija **Iniciar sesión con Microsoft**. No contiene ningún enlace de contraseña. Su primer inicio de sesión con Microsoft vincula la cuenta a su identidad de Microsoft y la activa. |
| **Con Keycloak** (predeterminado, con el nombre dado a su servidor OpenID Connect) | Lo mismo con su propio servidor: la persona elige su botón en la página de inicio de sesión. |
| **Con una contraseña** | Contiene el enlace para definir una contraseña, válido durante 7 días por defecto, como en un espacio de trabajo sin inicio de sesión único. Para personas ajenas a su directorio, como consultores. |

La cuenta muestra **Invitado** hasta el primer inicio de sesión de la persona. Lo mismo ocurre con una cuenta creada como **Habilitada**, cuando se invita a la persona a usar el inicio de sesión único, no tiene contraseña y nunca ha iniciado sesión. Un enlace de restablecimiento de contraseña, enviado con **Enviar restablecimiento de contraseña** o desde la página de inicio de sesión, sigue siendo válido durante 1 hora por defecto. La instalación define ambas duraciones en su página [Seguridad](security.md). Cambiar la dirección de correo de la persona anula los enlaces enviados a la anterior: envíe un enlace nuevo a la nueva dirección.

Solo un acceso es válido a la vez: una invitación **Con Microsoft** o con su propio servidor anula los enlaces de contraseña enviados antes a la persona, tanto el enlace de una invitación con contraseña como un enlace de restablecimiento de contraseña. Un enlace anulado se rechaza, igual que un enlace caducado.

## Asignación de múltiples roles

Se pueden asignar múltiples roles a los usuarios. Sus permisos efectivos son la combinación de todos los roles asignados: si cualquier rol otorga acceso a un recurso, el usuario tiene ese acceso.

Quitar todos los roles no elimina la cuenta. El usuario pasa al rol de sistema **Contacto**, se queda sin acceso y aparece como **Acceso pendiente** en la cuadrícula. No puede quitarse su propio último rol, así que no puede bloquearse a sí mismo.

## Usuarios habilitados y deshabilitados

Su suscripción incluye **usuarios ilimitados**. El interruptor **Habilitado** determina quién puede iniciar sesión:
- **Usuarios habilitados**: Pueden iniciar sesión y usar Kadratis
- **Usuarios deshabilitados**: Conservan sus datos pero ya no pueden iniciar sesión
- Active o desactive el interruptor **Habilitado** al editar un usuario para controlar el acceso

## Usuarios gestionados por Microsoft Entra

Las cuentas con el tipo de cuenta **Microsoft Entra** pertenecen a su directorio. Su perfil se actualiza desde Entra en dos momentos:

- **En cada inicio de sesión**, desde el perfil de Microsoft de la propia persona
- **Cada noche**, mediante la sincronización diaria del directorio, si un administrador de Microsoft Entra la ha aprobado. Consulte [Autenticación](authentication.md).

Ambos actualizan los mismos campos: nombre, apellido, cargo, teléfono de empresa, teléfono móvil, y el departamento y la empresa, comparados por nombre con los registros que ya existen en Kadratis. Los valores vacíos del directorio nunca borran lo que está almacenado en Kadratis.

Las personas que también son colaboradores reciben además su **Responsable** desde el directorio, con la sincronización nocturna. Kadratis relaciona el responsable declarado en Entra con su cuenta de Kadratis y lo escribe en la ficha del colaborador, donde el campo pasa a ser de solo lectura. Un responsable que todavía no tiene cuenta de Kadratis se recupera en una sincronización posterior. Consulte [Colaboradores](portfolio-team-members.md).

Al editar uno de estos usuarios, los campos de correo, nombre, cargo y teléfono están bloqueados, con la nota:

> Este usuario es gestionado por Microsoft Entra ID y no puede ser editado aquí. Última sincronización desde Microsoft Entra: {fecha}

Aún puede gestionar sus roles, empresa, departamento y el interruptor Habilitado.

A una cuenta de Microsoft Entra no se le puede enviar una invitación ni un restablecimiento de contraseña. Una contraseña que tenía antes de vincularse sigue siendo válida. **Desvincular de Microsoft** en el menú de la fila la convierte de nuevo en una cuenta local.

Si alguien es eliminado de su directorio, o su cuenta del directorio es desactivada, la sincronización nocturna desactiva su cuenta de Kadratis. Se cierra su sesión de inmediato y sus datos se conservan.

## Inicio de sesión inmediato con Microsoft

Cuando el inicio de sesión único está conectado, una persona que inicia sesión con Microsoft por primera vez obtiene automáticamente una cuenta de Kadratis. Si ya existe una cuenta con la misma dirección de correo, Kadratis envía en su lugar un enlace de confirmación a esa dirección. El correo indica la cuenta de Microsoft que lo solicitó, y otro inicio de sesión en los 5 minutos siguientes no envía un enlace nuevo. La cuenta se vincula a la identidad de Microsoft cuando la persona confirma desde ese enlace, dentro de la duración de un enlace de restablecimiento de contraseña (1 hora por defecto), y conserva su contraseña. Una cuenta con el estado **Invitado** que aún no tiene contraseña se vincula en su primer inicio de sesión con Microsoft, sin enlace de confirmación, y se activa. Otra cuenta con el estado **Invitado** se activa en su siguiente inicio de sesión con Microsoft. Una cuenta ya vinculada a otra identidad de Microsoft conserva ese vínculo. Sin servicio de correo, una cuenta existente no puede vincularse de esta forma.

Una cuenta nueva empieza con el rol de sistema **Contacto** y sin permisos. La persona ve una página que dice:

> Su cuenta aún no tiene acceso. Pida a su administrador que le conceda acceso.

Los administradores reciben un correo cuando esto ocurre. Para dar acceso a la persona, abra **Administración → Usuarios**, búsquela con el estado **Acceso pendiente** y asígnele un rol.
## Inicio de sesión con OpenID Connect

Cuando [OpenID Connect](authentication.md#openid-connect) está activado, los primeros inicios de sesión siguen las mismas reglas: una persona nueva recibe una cuenta con el rol **Contacto**, una cuenta existente se vincula tras una confirmación por correo, y una cuenta **Invitado** sin contraseña se vincula de inmediato.

Tres puntos difieren de Microsoft Entra:

- Kadratis toma del servidor solo el nombre y los apellidos, cuando la cuenta no los tiene. Todos los campos siguen siendo editables aquí.
- No hay sincronización nocturna. Cuando alguien se marcha, desactive su cuenta en Kadratis.
- Una cuenta vinculada a la persona equivocada, o a una cuenta que se ha vuelto a crear en el servidor, se libera con **Desvincular del inicio de sesión único**.

A una cuenta vinculada no se le puede enviar una invitación ni un restablecimiento de contraseña. Una contraseña que tenía antes de vincularse sigue siendo válida. Consulte [Qué ocurre con las cuentas](on-premise/sso-openid-connect.md#accounts).
