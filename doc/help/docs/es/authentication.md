# Autenticación

Elija cómo inician sesión las personas en su espacio de trabajo con su cuenta de empresa. Esta página existe en todos los espacios de trabajo, en la nube y on-premise. No es accesible desde el host de administración de la plataforma.

Hay dos tipos de proveedor disponibles:

- **[Microsoft Entra ID](#microsoft-entra-id)**: inicio de sesión con cuentas de Microsoft, y una sincronización diaria del directorio.
- **[OpenID Connect](#openid-connect)**: inicio de sesión con su propio servidor, por ejemplo Keycloak.

Un espacio de trabajo usa uno solo a la vez. Para cambiar, desconecte el primero y active después el otro. Las contraseñas siguen siendo válidas con cualquiera de los dos.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta: **Administración → Autenticación**
- Ruta URL: `/admin/auth`
- Permiso: `organization:reader` para ver. Cada acción requiere `organization:admin`, `users:admin` y acceso a todos los datos

Organización en el nivel Lector o Administrador muestra la conexión, los resultados de la sincronización, los botones y el interruptor, inactivos. **Desconectar** y **Sincronizar ahora** solo aparecen a las personas con `users:admin` y acceso a todos los datos. Las acciones cambian las cuentas de todo el espacio de trabajo, o llevan a una sincronización que lo hace: una conexión a otro directorio, seguida de la sincronización, desactiva las cuentas vinculadas que ese directorio no conoce. **Conectar**, **Reconectar**, **Probar inicio de sesión**, **Conceder acceso en Microsoft Entra**, **Sincronizar ahora**, el interruptor bajo **Sincronización del directorio**, **Desconectar** y todas las acciones de la tarjeta **OpenID Connect** requieren Organización en el nivel Administrador, `users:admin` y acceso a todos los datos.

En una instalación on-premise, la tarjeta **Aplicación de Microsoft Entra** aparece debajo para el Administrador con acceso a todos los datos, que gestiona la instalación. Nadie más la ve. Mientras no haya nada definido en ella, la tarjeta muestra **Sin configurar** y el botón **Configurar**.

## Microsoft Entra ID

Conecte Kadratis a su inquilino de Microsoft Entra ID para SSO:

1. Haga clic en **Conectar**
2. Inicie sesión con una cuenta de administrador de Microsoft
3. Conceda los permisos solicitados
4. Los usuarios ahora pueden iniciar sesión con sus cuentas de Microsoft

## Estado del SSO

La tarjeta **Microsoft Entra ID** muestra su estado a la derecha:

- **Conectado a Contoso (contoso.com) desde el 12 nov 26**: el nombre del directorio de Microsoft, el dominio de la cuenta que estableció la conexión, y el día en que se estableció. Sin el nombre (Microsoft no lo dio), la línea da el dominio; **Reconectar** lo completa. Para una conexión establecida antes de que Kadratis los guardara, la línea solo da lo que se conoce, hasta **Conectado** solo. La tarjeta también muestra el **ID de directorio (inquilino)**, de solo lectura.
- **No conectado**: nadie inicia sesión con Microsoft.
- **No conectado: este espacio de trabajo inicia sesión con Keycloak**: OpenID Connect está activado, con el nombre que usted le dio. **Conectar** queda inactivo hasta que lo desconecte.
- **La aplicación de Microsoft de esta instalación no está configurada**: la instalación no tiene aplicación de Microsoft, o le falta alguno de sus cuatro valores (consulte [La aplicación de Microsoft de la instalación](#la-aplicacion-de-microsoft-de-la-instalacion)). El inicio de sesión con Microsoft y la sincronización del directorio se detienen. Un espacio de trabajo conectado conserva **Desconectar** como única acción.

## La aplicación de Microsoft de la instalación

En una instalación on-premise, la tarjeta **Aplicación de Microsoft Entra** contiene la aplicación que su organización registró en Microsoft Entra para Kadratis. Todos los espacios de trabajo de la instalación inician sesión a través de ella. Los pasos para registrarla están en [SSO con Microsoft Entra](on-premise/sso-entra.md).

| Campo | Dónde encontrar el valor |
|-------|--------------------------|
| **Id. de aplicación (cliente)** | Centro de administración de Microsoft Entra, **Registros de aplicaciones**, su aplicación, página **Información general**. |
| **Secreto de cliente** | **Certificados y secretos** de la aplicación. Copie la columna **Valor**, que solo se muestra al crear el secreto. |
| **Autoridad** | `https://login.microsoftonline.com/` seguido del **Id. de directorio (inquilino)** de la página **Información general** de la aplicación. |
| **URI de redirección** | La dirección que se registra en la aplicación, en **Autenticación**, plataforma **Web**. Si se deja vacío, Kadratis usa la dirección de la instalación seguida de `/api/auth/entra/callback`, mostrada en gris en el campo. |

**Guardar** escribe los cuatro valores y los aplica al momento: el botón **Iniciar sesión con Microsoft**, el menú y la tarjeta **Microsoft Entra ID** se actualizan sin reinicio. El inicio de sesión con Microsoft funciona cuando se conocen los cuatro. El secreto de cliente no se vuelve a mostrar: un secreto guardado se muestra como puntos con **Reemplazar**. Se conserva para la autoridad con la que se introdujo, así que una nueva autoridad lo vuelve a pedir. Para quitar la aplicación, vacíe todos los campos, elija **Guardar** y confirme.

**Probar** comprueba los valores de la tarjeta, guardados o no, y no guarda nada:

- Cuando la autoridad nombra su directorio, Kadratis pide a Microsoft un token de la aplicación. Así se comprueban juntos el id. y el secreto. Una línea verde indica **Microsoft emitió un token para la aplicación**.
- Con `organizations` o `common` en lugar del directorio, Kadratis solo lee la autoridad. El secreto se comprueba en el primer inicio de sesión.
- Si falla, la tarjeta indica el motivo (por ejemplo **El secreto de cliente ha caducado**), seguido del mensaje de Microsoft.

Kadratis almacena el secreto cifrado con `SETTINGS_ENCRYPTION_SECRET`. Sin esa variable en el archivo de configuración, la tarjeta no puede guardar un secreto y lo indica bajo el campo. Si la clave de cifrado cambia, el secreto guardado deja de poder leerse y la tarjeta lo vuelve a pedir.

El archivo de configuración prevalece. En cuanto define una de las variables `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` o `ENTRA_REDIRECT_URI`, la tarjeta muestra los valores del archivo, bloqueados, y nombra las variables que faltan en el archivo. **Probar** sigue funcionando. Para definir los valores en esta página, quite esas líneas del archivo y reinicie Kadratis.

Cada guardado aparece en el historial de la página y en el registro de auditoría, sin el secreto.

## Acciones

Estas acciones están en la tarjeta **Microsoft Entra ID**. Las de la otra tarjeta están en [OpenID Connect](#openid-connect).

| Acción | Descripción |
|--------|-------------|
| **Conectar** | Iniciar el flujo de configuración de Microsoft Entra |
| **Reconectar** | Volver a ejecutar el flujo de configuración (se muestra cuando ya está conectado) |
| **Probar inicio de sesión** | Iniciar sesión con su cuenta de Microsoft para comprobar la conexión (se muestra cuando está conectado) |
| **Desconectar** | Elimina la conexión. Cada cuenta vinculada pasa a ser una cuenta local. Consulte [Desconexión](#desconexion) |

Mientras el espacio de trabajo no está conectado, **Iniciar sesión con Microsoft** en la página de inicio de sesión aparece atenuado, con **El inicio de sesión con Microsoft no está configurado para este espacio de trabajo.** al pasar el cursor. Una instalación sin inicio de sesión con Microsoft no muestra este botón. Cuando OpenID Connect está activado, su botón ocupa este lugar.

## Desconexión

**Desconectar** abre una confirmación con dos números: las cuentas que conservan su contraseña, y las cuentas que no tienen y crearán una con **Contraseña olvidada** en la página de inicio de sesión. No se les envía ningún correo. En una instalación sin correo, la segunda línea indica que un administrador define su contraseña, como se describe en [Restablecimiento de contraseña](on-premise/operations.md#restablecimiento-de-contrasena). Si su propia cuenta no tiene contraseña, la confirmación le pide una (al menos 8 caracteres).

La confirmación es la misma para Microsoft Entra ID y para OpenID Connect. Tras la desconexión, cada cuenta vinculada es una cuenta local: conserva la contraseña que tiene, y su historial registra el cambio. Las sesiones ya abiertas siguen abiertas. Con Microsoft Entra ID, la sincronización diaria del directorio se detiene y ya no modifica estas cuentas. Con OpenID Connect, se eliminan los parámetros y el secreto de cliente.

Si vuelve a conectar el espacio de trabajo más adelante, las cuentas existentes se vinculan de nuevo como se describe en [Inicio de sesión inmediato con Microsoft](users.md#inicio-de-sesion-inmediato-con-microsoft) e [Inicio de sesión con OpenID Connect](users.md#inicio-de-sesion-con-openid-connect).

## Sincronización diaria del directorio

Esta parte de la tarjeta **Microsoft Entra ID** aparece una vez conectado el inicio de sesión único. Cada noche a las 03:00 hora del servidor, Kadratis actualiza nombres, cargos, teléfonos, departamentos y empresas desde Microsoft Entra, actualiza el responsable de las personas que son colaboradores, y desactiva las cuentas eliminadas o desactivadas en el directorio. El último administrador activo del espacio de trabajo sigue activo, aunque el directorio lo haya eliminado o desactivado: su cuenta pasa a ser una cuenta local y recupera el acceso con **Contraseña olvidada** en la página de inicio de sesión.

Los departamentos y las empresas se comparan por nombre con los registros que ya existen en Kadratis. No se crea nada automáticamente. Los valores vacíos del directorio nunca borran lo que ya está almacenado en Kadratis.

La sincronización necesita una aprobación única por parte de un administrador de Microsoft Entra. Hasta que se otorgue, el bloque muestra **Aún no autorizado. Un administrador de Microsoft Entra debe conceder a Kadratis permiso para leer los usuarios del directorio.**

| Estado o acción | Qué significa |
|-----------------|---------------|
| **Aún no autorizado...** | Ningún administrador de Microsoft Entra ha aprobado la sincronización, o falta el permiso requerido en el registro de aplicación. |
| **Conceder acceso en Microsoft Entra** | Le lleva a la página de aprobación de Microsoft. Se muestra mientras la sincronización no está autorizada. Vuelve con **Acceso concedido. La primera sincronización está en curso.** |
| **Última sincronización {fecha}: N cuentas actualizadas, N desactivadas.** | Resultado de la última ejecución correcta. |
| **Cuenta mantenida activa (último administrador): {nombre}** | El directorio eliminó o desactivó a esta persona. Su cuenta sigue activa porque es el último administrador activo del espacio de trabajo, y pasa a ser una cuenta local: **Contraseña olvidada** en la página de inicio de sesión le envía un enlace para definir una contraseña. Las sincronizaciones siguientes ya no modifican esta cuenta. |
| **La última sincronización falló: {mensaje}** | La última ejecución no se completó. El mensaje proviene de Microsoft. |
| **Sincronizar ahora** | Ejecuta la sincronización de inmediato en lugar de esperar a esta noche. Informa **Sincronización completada: N cuentas actualizadas, N desactivadas.** |
| **Ya hay una sincronización en curso.** | Otra sincronización del espacio de trabajo está en curso (la nocturna, o una iniciada por otro administrador). **Sincronizar ahora** no hace nada; vuelva a intentarlo cuando haya terminado. |
| El interruptor bajo **Sincronización del directorio** | Activa o desactiva la sincronización diaria. Activada por defecto; se guarda solo. Desactivada, no se ejecuta ninguna sincronización para el espacio de trabajo: ni la nocturna, ni la primera tras la aprobación, y **Sincronizar ahora** queda inactivo. El inicio de sesión con Microsoft sigue funcionando. La línea de estado muestra entonces **La sincronización diaria está desactivada. El inicio de sesión con Microsoft sigue funcionando.** Cada cambio aparece en el historial de la página. |

Los pasos de configuración del registro de aplicación de Entra están en [SSO con Microsoft Entra](on-premise/sso-entra.md).

## OpenID Connect

La tarjeta **OpenID Connect** conecta su propio servidor. Los pasos, desde Keycloak hasta el primer inicio de sesión, están en [SSO con OpenID Connect](on-premise/sso-openid-connect.md). **Guía de configuración** en la tarjeta abre la misma página.

1. Haga clic en **Configurar**, copie la **Dirección de retorno** y regístrela en su servidor.
2. Rellene **Nombre que muestra el botón**, **Dirección del servidor**, **ID de cliente** y **Secreto de cliente**.
3. Haga clic en **Guardar y probar**, e inicie sesión en su servidor con su propia cuenta. La prueba no crea ninguna cuenta y deja su sesión como está.
4. Haga clic en **Activar**. El botón **Iniciar sesión con** seguido del nombre aparece en la página de inicio de sesión.

La tarjeta muestra su estado a la derecha:

| Estado | Qué significa |
|--------|---------------|
| **Sin configurar** | No hay parámetros guardados. |
| **Sin configurar: este espacio de trabajo inicia sesión con Microsoft** | El espacio de trabajo inicia sesión con Microsoft. Puede preparar los parámetros y probarlos: **Activar** espera a que se desconecte Microsoft Entra ID. |
| **Guardado, aún sin probar** | Los parámetros están guardados y esperan una prueba. |
| **Probado, sin activar** | **Activar** está disponible. |
| **Probado. Desconecte Microsoft Entra ID para activarlo** | Los parámetros están listos, y el espacio de trabajo sigue iniciando sesión con Microsoft. |
| **Activado: las personas pueden iniciar sesión con Keycloak** | El botón está en la página de inicio de sesión, con el nombre que usted dio. |
| **Inicio de sesión cerrado hasta que los parámetros modificados superen una prueba** | Los parámetros cambiaron después de activar el inicio de sesión. Se abre de nuevo por sí solo en cuanto una prueba sale bien. |
| **La última prueba falló** | La tarjeta da la causa y lo que hay que hacer. |

**Quitar** elimina parámetros que no están activados. **Desconectar** detiene el inicio de sesión y convierte en locales las cuentas vinculadas. Consulte [Desconexión](#desconexion).

Con OpenID Connect no hay sincronización del directorio: los nombres siguen siendo editables en Kadratis, y a quien se marcha se le desactiva en **[Usuarios](users.md)**.

## Límites de inicio de sesión

Kadratis limita las solicitudes de inicio de sesión repetidas:

- **Inicio de sesión con contraseña**: 60 solicitudes por minuto desde la misma dirección IP. Tras 5 intentos fallidos en una cuenta desde la misma dirección IP en 15 minutos, esa cuenta no puede iniciar sesión desde esa dirección durante 15 minutos. La misma cuenta puede seguir iniciando sesión desde otra dirección, y las demás cuentas desde la misma dirección. Un inicio de sesión correcto pone el contador a cero.
- **Inicio de sesión con Microsoft u OpenID Connect**: 60 solicitudes por minuto desde la misma dirección IP.

Los límites por dirección son altos porque el personal de una misma organización suele acceder a Kadratis desde la misma dirección de salida. Cuando se alcanza un límite por dirección, la persona espera un minuto y vuelve a intentarlo. Detrás de un proxy inverso, Kadratis cuenta la dirección IP de cada persona, siempre que el proxy la transmita.

Los inicios de sesión y los inicios de sesión fallidos aparecen en el [Registro de auditoría](audit-log.md). Cuando 5 intentos fallidos bloquean una cuenta desde una dirección, se registra un inicio de sesión fallido con el motivo **Demasiados intentos de inicio de sesión**. Restablecer la contraseña con **Contraseña olvidada** levanta el bloqueo de inmediato. Los intentos rechazados durante los 15 minutos siguientes no se registran, como tampoco las solicitudes bloqueadas por un límite por dirección.
