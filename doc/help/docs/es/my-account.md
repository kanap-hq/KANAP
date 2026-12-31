# Mi cuenta

Mi cuenta reúne su propia configuración: su perfil, su contraseña, las notificaciones por correo electrónico que recibe, la apariencia de la aplicación y las aplicaciones conectadas a su cuenta. Lo que cambie aquí solo se aplica a usted.

## Dónde encontrarla

- Ruta en la interfaz: haga clic en su avatar (arriba a la derecha) y luego en **Mi cuenta**
- Ruta: `/settings`, con una dirección por pestaña:
    - `/settings/profile` (predeterminada): **Perfil**
    - `/settings/security`: **Seguridad**, visible cuando su cuenta tiene una contraseña propia
    - `/settings/notifications`: **Notificaciones**
    - `/settings/appearance`: **Apariencia**
    - `/settings/connected-apps`: **Aplicaciones conectadas**, visible cuando se ofrece MCP y usted tiene acceso MCP (véase [Aplicaciones conectadas](connected-apps.md))

La dirección de una pestaña a la que no tiene acceso abre **Perfil**.

## Perfil

Su información personal:

- **Correo electrónico**, de solo lectura
- **Nombre** / **Apellido**
- **Cargo**
- **Teléfono profesional** / **Teléfono móvil**
- **Idioma**: el idioma de la interfaz, o **Detección automática (navegador)**

Cada campo se guarda solo: un texto tras una breve pausa o al salir del campo, el idioma en cuanto lo elige. El estado arriba a la derecha de la sección indica **Guardando…** y luego **Guardado**. Un valor que el servidor rechaza muestra su motivo bajo el campo, y el campo vuelve a mostrar el valor guardado.

Cuando su organización inicia sesión con Microsoft Entra ID y su cuenta procede de su directorio, el directorio escribe su nombre y apellido, su cargo y sus teléfonos. Estos campos son de solo lectura, con un icono que indica **Gestionado por su directorio de Microsoft**, incluso cuando el directorio deja alguno vacío. Cámbielos en su directorio de Microsoft: Kadratis toma los nuevos valores en su próximo inicio de sesión. El idioma lo sigue eligiendo usted.

Si su cuenta no tiene nombre ni apellido, una pequeña ventana se los pide tras iniciar sesión. **Más tarde** la oculta en este navegador. Puede cambiar ambos aquí en cualquier momento.

## Seguridad

Cambie la contraseña con la que inicia sesión. La pestaña aparece cuando su cuenta tiene una contraseña propia, también en una cuenta vinculada a Microsoft o a OpenID Connect. Funciona tanto si el envío de correo está configurado en su instalación como si no.

1. Escriba su **Contraseña actual**
2. Escriba la **Nueva contraseña**, de al menos 8 caracteres, y vuelva a escribirla en **Confirmar la nueva contraseña**
3. Haga clic en **Cambiar la contraseña**

Cuando el cambio se completa, los campos se vacían y aparece **Contraseña cambiada.** junto al botón. Sus otros dispositivos se desconectan en un plazo de 15 minutos; este dispositivo sigue conectado. Un enlace de restablecimiento de contraseña o de invitación que se le envió antes del cambio deja de funcionar. Las aplicaciones conectadas y las claves API siguen activas: para cortarlas, use [Aplicaciones conectadas](connected-apps.md).

Un rechazo aparece bajo su campo y conserva lo que escribió:

- la contraseña actual no es correcta
- la nueva contraseña tiene menos de 8 caracteres
- la nueva contraseña es la actual
- las dos nuevas contraseñas no coinciden

Tras cinco contraseñas actuales incorrectas en 15 minutos, el cambio se rechaza durante 15 minutos. El inicio de sesión no se ve afectado.

Cada cambio y cada contraseña actual rechazada se anotan en el [Registro de auditoría](audit-log.md), sin la contraseña.

## Notificaciones

Controle qué notificaciones por correo electrónico recibe.

**Conmutador principal**: Active o desactive todas las notificaciones por correo electrónico con el interruptor **Notificaciones por correo electrónico** en la parte superior. Está desactivado hasta que usted lo active: nadie recibe un correo que no haya pedido.

**Categorías por módulo** (cada una con su propio conmutador de activar/desactivar):

| Módulo | Categorías de notificación |
|--------|----------------------------|
| **Portafolio** | Cambios de estado, cuando se le añade a un equipo, cambios de equipo en elementos que usted dirige, comentarios |
| **Tareas** | Asignación (como asignado, solicitante o visor), cambios de estado, comentarios |
| **Presupuesto** | Alertas de vencimiento, cambios de estado, comentarios |
| **Tecnologías** | Vulnerabilidades encontradas en las tecnologías, y en el software seguido de las aplicaciones, de las que usted es responsable de TI: a partir de la gravedad definida para el espacio de trabajo, o con explotación conocida. Se muestra cuando se siguen las vulnerabilidades |

Las **Alertas de vencimiento** envían un correo a los responsables de un contrato, de una línea OPEX o de una línea CAPEX 30, 14, 7 y 1 día(s) antes de sus fechas: la próxima fecha límite de rescisión de un contrato, el fin de un contrato que no se renovará (el fin de su periodo, o su fin de validez si llega antes), el fin de validez de una línea OPEX o CAPEX. Un contrato con renovación tácita no recibe aviso del fin de cada periodo. Solo las reciben los responsables que activaron las notificaciones de Presupuesto y las **Alertas de vencimiento**. La comprobación se ejecuta cada día a las 08:00 UTC. Cada recordatorio se envía una sola vez al día a cada destinatario, aunque la comprobación vuelva a ejecutarse ese día, por ejemplo tras un reinicio.

Las **Notificaciones de tecnologías** envían un correo a los responsables de TI de una tecnología sobre sus nuevas vulnerabilidades, y a los de una aplicación sobre las de su [software seguido](applications.md#tracked-software), tras la comprobación que las encuentra. Un administrador elige la gravedad más baja que se envía en la [Configuración del panorama IT](it-ops-settings.md#vulnerabilities): **Alta** por defecto. La misma configuración designa a las personas a las que se avisa cuando no hay responsable. Consulte [Vulnerabilidades](vulnerabilities.md#notificaciones-por-correo-electronico) para saber qué se anuncia.

**Correo de revisión semanal**: Reciba un resumen periódico de su actividad y elementos próximos. Configure:
- **Día de la semana** (p. ej., Lunes)
- **Hora** (hora en su zona horaria)
- **Zona horaria**

Utilice el botón **Vista previa del correo** para enviarse un correo de prueba y verificar el formato. Una semana sin novedades no envía ningún correo, y la vista previa lo indica.

Cada cambio se guarda en cuanto activa o desactiva un interruptor o cambia una selección. El estado en la parte superior derecha de la página indica **Guardando…** y después **Guardado**. Un cambio que el servidor rechaza muestra el motivo en la parte superior de la pestaña, y el interruptor o la lista vuelve a mostrar el valor guardado.

## Apariencia

Elija **Claro**, **Oscuro** o **Sistema** (sigue a su dispositivo). La elección se aplica al instante, en este navegador.

## Aplicaciones conectadas

Las aplicaciones conectadas a su cuenta y sus claves API, cada una con el botón que la corta. **Crear clave** crea una clave API para un cliente MCP. Consulte [Aplicaciones conectadas](connected-apps.md).

## Acerca de Kadratis

Abra **Acerca de Kadratis** desde el menú de usuario, bajo **Cerrar sesión**. La entrada del menú también muestra la versión. La ventana muestra:

- La versión y el despliegue (nube o instalación local)
- En la nube, durante una prueba, los días restantes, con un enlace **Elegir un plan** para los administradores de facturación
- Durante una prueba, el recorrido elegido en la primera apertura, con **Cambiar**, y **Mostrar los primeros pasos** cuando el mosaico de los primeros pasos está oculto. Véase [Mi panel de control](my-dashboard.md#trial-first-steps)
- Enlaces a las notas de esta versión, la documentación, kadratis.com y el código fuente (licencia AGPL-3.0)
- En instalación local, un enlace a la guía de actualización

**Soporte** indica dónde obtener ayuda:

- En la nube, el soporte por correo está incluido. La dirección del soporte abre un correo que ya contiene la versión, el espacio de trabajo, el despliegue y su navegador. **Copiar la información para el soporte** copia la misma información, para pegarla en un mensaje.
- En instalación local, si tiene un contrato de soporte, escriba a la misma dirección, con el mismo correo prellenado y el mismo botón de copia. Si no, haga su pregunta en GitHub Discussions o informe de un problema en GitHub Issues. Un último enlace lleva a la oferta de soporte.
