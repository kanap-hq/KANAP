# Seguridad

La página Seguridad define cuánto dura una sesión sin actividad, cuánto tiempo siguen siendo válidos los enlaces que Kadratis envía por correo y cuánto tiempo se conservan los eventos de inicio de sesión en el registro de auditoría.

## Dónde encontrarlo

- Módulo: **Administración**
- Ruta: **Administración → Instalación → Seguridad**
- Ruta: `/admin/installation/security`
- Acceso: en una instalación local, el rol **Administrador** con acceso a todos los datos; en el servicio alojado, el administrador de la plataforma, en el host de la plataforma. Cualquier otra persona ve la página de acceso denegado.

En el servicio alojado, las duraciones se aplican a todos los espacios de trabajo de la plataforma.

## Sesiones y enlaces

Cada duración es un número entero y una unidad: minutos, horas o días. Un campo vacío usa el valor predeterminado, que se muestra en gris. Una duración se guarda al salir del campo (el número y su unidad juntos) o al pulsar **Intro**, sin reiniciar. **Escape** descarta un cambio aún no guardado.

| Ajuste | Qué define | Predeterminado | Permitido |
|--------|------------|----------------|-----------|
| **Inactividad antes del cierre de sesión** | Cuánto tiempo sigue abierta una sesión sin actividad. Pasado ese tiempo, la persona vuelve a iniciar sesión. | 4 horas | De 15 minutos a 30 días |
| **Enlace de restablecimiento de contraseña** | Cuánto tiempo sigue siendo válido un enlace para elegir una nueva contraseña. La misma duración se aplica al enlace que confirma la vinculación de una cuenta de inicio de sesión único a una cuenta existente. | 1 hora | De 5 minutos a 7 días |
| **Enlace de invitación** | Cuánto tiempo sigue siendo válido el enlace para definir una contraseña en una invitación. | 7 días | De 1 hora a 30 días |

Un valor fuera de estos límites se rechaza bajo el campo y no se guarda.

Defina una inactividad más larga que la duración del token de acceso (`JWT_ACCESS_TOKEN_TTL`, 15 minutos por defecto). Con una inactividad más corta, una sesión puede terminar antes de que el navegador la renueve, incluso mientras la persona trabaja.

### Qué hace un cambio

Una nueva duración se aplica a los enlaces enviados después y a cada sesión en su próxima renovación. Nada de lo que ya está abierto o enviado cambia:

- Un enlace ya enviado conserva la duración con la que se envió. El correo que lo contiene indica esa duración.
- Una sesión en uso toma la nueva inactividad en su próxima renovación, dentro de la duración del token de acceso. Una sesión ya inactiva conserva su plazo.
- El cambio no cierra ninguna sesión.

## Conservación

**Eventos de inicio de sesión** define cuánto tiempo permanecen los eventos de inicio de sesión y de sesión (inicio de sesión, inicio de sesión fallido, cierre de sesión, restablecimiento de contraseña) en el [registro de auditoría](audit-log.md). El valor predeterminado es 365 días; el intervalo permitido va de 30 a 3650 días. Las demás entradas del registro de auditoría, incluido el cambio de este ajuste, no se ven afectadas.

El campo se guarda al salir de él. Una conservación más corta que la que se aplica pide primero una confirmación: los eventos más antiguos que la nueva conservación se eliminan la noche siguiente, mediante la tarea `auth-event-retention` (consulte [Tareas programadas](scheduled-tasks.md)), y no se pueden recuperar. **Cancelar** o **Escape** conserva el valor guardado. Una conservación más larga se guarda sin confirmación y no recupera nada de lo ya eliminado.

## Parámetros del archivo de configuración

El archivo de configuración prevalece. Cuando define `JWT_REFRESH_TOKEN_TTL`, `PASSWORD_RESET_TTL` o `INVITE_LINK_TTL`, el campo correspondiente muestra el valor del archivo, bloqueado, con **Definido en el archivo de configuración**. Un valor que ninguna unidad contiene de forma exacta se muestra en segundos. Para definirlo en esta página, quite la línea del archivo y reinicie Kadratis. Un valor que el archivo define pero que Kadratis no puede leer (`0`, una duración negativa, un formato desconocido) se ignora: el campo lo indica, se aplica el valor definido en esta página o el predeterminado, y la API escribe una advertencia `[CONFIG]` al arrancar. Las variables se describen en [Configuración on-premise](on-premise/configuration.md#opcional-avanzado).

La conservación de los eventos de inicio de sesión no tiene variable en el archivo.

## Lo que sigue en el archivo de configuración

- La duración del token de acceso (`JWT_ACCESS_TOKEN_TTL`).
- En el servicio alojado, el CAPTCHA de los formularios públicos (`CAPTCHA_MODE` y las claves de Turnstile).
- Los días que se guarda una conversación de Kad que ha superado su conservación antes de eliminarla (`AI_RETENTION_PURGE_GRACE_DAYS`).

## Auditoría

Cada cambio se registra en el registro de auditoría, con los parámetros cambiados: las duraciones en segundos, la conservación en días. Una confirmación cancelada no registra nada.
