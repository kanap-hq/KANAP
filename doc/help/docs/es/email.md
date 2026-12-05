# Correo electrónico

La página Correo electrónico define cómo envía Kadratis sus mensajes: invitaciones, restablecimientos de contraseña, notificaciones y resúmenes. En una instalación local, usted elige entre su propio servidor SMTP y Resend. En el servicio alojado, la página contiene la cuenta de Resend de la plataforma.

## Dónde encontrarlo

- Módulo: **Administración**
- Ruta: **Administración → Instalación → Correo electrónico**
- Ruta: `/admin/installation/email`
- Acceso: en una instalación local, el rol **Administrador** con acceso a todos los datos; en el servicio alojado, el administrador de la plataforma, en el host de la plataforma. Cualquier otra persona ve la página de acceso denegado.

## Elegir cómo se envía el correo

En una instalación local, **Enviar mediante** ofrece **Servidor SMTP** y **Resend**. La tarjeta del proveedor elegido aparece debajo. Nada cambia hasta que guarda esa tarjeta: al guardarla, pasa también a ser el proveedor que envía.

Cuando no hay nada elegido y el archivo de configuración no define ninguno de los dos proveedores, Kadratis no envía ningún correo. Las invitaciones y los restablecimientos de contraseña no envían entonces nada: consulte [Restablecimiento de contraseña](on-premise/operations.md#restablecimiento-de-contrasena) para la alternativa.

La elección se oculta cuando el archivo de configuración define las variables de correo: entonces elige el archivo (consulte [Parámetros del archivo de configuración](#parametros-del-archivo-de-configuracion)).

## La tarjeta Servidor SMTP

Solo en instalaciones locales. Los campos:

- **Dirección del servidor**: el nombre de host de su servidor de correo o relay.
- **Puerto**: normalmente `587`, o `465` con TLS implícito. Vacío significa `587`.
- **TLS implícito**: activado para el puerto `465`. Desactivado para `587` y `25`: la conexión pasa entonces a TLS cuando el servidor lo ofrece. Sigue al puerto; solo se conserva un modo contrario al puerto.
- **Nombre de usuario** y **Contraseña**: la cuenta que el servidor acepta para enviar. Deje ambos vacíos para un relay que confía en el servidor de Kadratis sin inicio de sesión. Una contraseña necesita un nombre de usuario; vaciar el nombre de usuario elimina la contraseña guardada.
- **Remitente**: la dirección desde la que salen los mensajes, con la forma `Nombre <dirección>`. Su servidor de correo debe permitirla.

Cada campo tiene una ayuda emergente que indica dónde encontrar su valor.

La contraseña guardada nunca se muestra. **Reemplazar** abre el campo para una nueva; **Escape** o **Cancelar** conserva la contraseña guardada. Una contraseña guardada solo va al servidor para el que se introdujo: cuando cambia la dirección del servidor, el puerto o el modo TLS, la página vacía el campo de la contraseña y le pide que la introduzca de nuevo antes de guardar.

Para quitar el servidor SMTP, vacíe **Dirección del servidor** y elija **Guardar**, y después **Quitar** en la confirmación. Se eliminan la dirección, el nombre de usuario, la contraseña y el remitente, la tarjeta vuelve a **Nunca probado**, y no se envía ningún correo hasta que se configure otro envío.

## La tarjeta Resend

- **Clave de API**: en su cuenta de Resend, página API Keys. Basta con una clave con acceso de envío.
- **Remitente**: una dirección de un dominio verificado en su cuenta de Resend (página Domains). Sin ella, el correo sale de una dirección de Kadratis.

La clave guardada nunca se muestra. **Reemplazar** abre el campo para una nueva, y **Escape** o **Cancelar** conserva la clave guardada. Para quitar la clave, elija **Reemplazar**, deje el campo vacío, elija **Guardar** y después **Quitar** en la confirmación: no se envía ningún correo por Resend hasta que se configure una clave. El remitente se mantiene.

## Probar

**Probar** envía un mensaje a su propia dirección de inicio de sesión, con los valores de la tarjeta, escritos o guardados. Una prueba no guarda nada, así que puede probar una contraseña nueva antes de guardarla. Cada persona puede hacer cinco pruebas en diez minutos.

Una línea verde indica que el mensaje salió: revise su buzón. Cuando el archivo de configuración define `EMAIL_OVERRIDE`, el mensaje va en su lugar a esa dirección de sustitución, y la línea verde lo indica. Cuando la prueba falla, la tarjeta indica el motivo, por ejemplo:

- No se encuentra la dirección del servidor.
- El servidor rechazó la conexión o no responde en este puerto.
- El certificado del servidor no es reconocido (consulte [Certificados de una autoridad interna](on-premise/configuration.md#opcional-certificados-de-una-autoridad-interna)).
- El servidor rechazó el nombre de usuario o la contraseña.
- El servidor rechazó la dirección del remitente.
- Resend rechazó la clave de API, o el dominio del remitente no está verificado en Resend.

Cuando su dirección de inicio de sesión está en un dominio de ejemplo (uno que termina en `.example`), la prueba no envía nada y lo indica.

## Guardar

**Guardar** escribe la tarjeta y la aplica de inmediato: el siguiente mensaje usa la nueva configuración, sin reinicio. Cada guardado queda anotado en el registro de auditoría, sin la contraseña ni la clave.

## Parámetros del archivo de configuración

El archivo de configuración tiene prioridad. En cuanto define una de las variables SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`), toda la tarjeta Servidor SMTP se lee del archivo y se muestra bloqueada. Lo mismo ocurre con la tarjeta Resend con `RESEND_API_KEY` y `RESEND_FROM_EMAIL`. Una tarjeta bloqueada muestra lo que le falta al archivo, por ejemplo un remitente, y **Probar** sigue funcionando en ella. Para definir los valores en esta página, quite esas líneas del archivo y reinicie Kadratis. Las variables se describen en [Configuración local](on-premise/configuration.md#opcional-correo-con-smtp-solo-single-tenant-on-premise).

## La clave de cifrado

Kadratis guarda la contraseña SMTP y la clave de Resend cifradas con `SETTINGS_ENCRYPTION_SECRET`. Sin esa variable en el archivo de configuración, la página no puede guardar una contraseña ni una clave, y lo indica bajo el campo; los demás campos se guardan igualmente y **Probar** sigue funcionando. Una contraseña o una clave guardada se vuelve ilegible si cambia la clave de cifrado: la tarjeta pide entonces introducirla de nuevo. Una clave de Resend ilegible también se puede quitar: deje su campo vacío, elija **Guardar** y después **Quitar**. Consulte [Opcional: funciones de IA](on-premise/configuration.md#opcional-funciones-de-ia) para la variable.
