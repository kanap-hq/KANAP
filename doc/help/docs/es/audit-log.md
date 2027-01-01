# Registro de auditoría

La página de Registro de auditoría conserva el historial de los cambios de datos y de los eventos de seguridad de su espacio de trabajo. Le permite ver quién cambió qué y cuándo, quién inició sesión, quién exportó datos y quién envió el enlace de un registro.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta: **Administración → Registro de auditoría**
- Ruta URL: `/admin/audit-logs`
- Permiso: `organization:reader` y acceso a todos los datos. Una persona con acceso a los datos limitado no ve el Registro de auditoría, sean cuales sean sus roles.
- El registro es de solo lectura. Puede consultarlo, filtrarlo y exportarlo, pero no editar ni eliminar entradas.

## Qué se registra

**Cambios de datos**: creación, actualización, eliminación y desactivación de registros, con el usuario, la hora y los valores antes y después. Guardar un registro sin cambiar nada no escribe ninguna fila. Un documento guardado en Conocimiento genera una nueva revisión cada vez, así que cada guardado escribe su fila. Una contraseña o un secreto reemplazado escribe su fila, que indica que se reemplazó. Su valor no se escribe en el registro. Un guardado que solo cambia una lista que se mantiene con el registro (los protocolos o servidores de una conexión, las aplicaciones middleware de una interfaz, los colaboradores, clasificaciones o relaciones de un documento) escribe su fila, que nombra la lista que cambió.

**Cambios de roles**: creación, cambio de nombre y eliminación de un rol, y cada cambio de sus permisos.

**Cambios de acceso a los datos** (tabla **Acceso a los datos**): el modo y los nodos de una persona antes y después, con el origen **Pantalla** o **Importación**. Vea [Acceso a los datos](data-access.md#audit-log).

**Eventos de acceso y de sesión** (tabla **Acceso y sesiones**):

| Evento | Se registra cuando |
|--------|--------------------|
| **Inicio de sesión** | Alguien inicia sesión |
| **Inicio de sesión fallido** | Se rechaza un inicio de sesión. El **motivo** indica la causa, por ejemplo contraseña incorrecta, cuenta deshabilitada o ninguna cuenta con esta dirección |
| **Cierre de sesión** | Alguien cierra sesión |
| **Renovación de sesión rechazada** | No se pudo renovar la sesión, por ejemplo porque caducó |
| **Restablecimiento de contraseña solicitado** / **Restablecimiento de contraseña completado** | Alguien pide un enlace de restablecimiento y luego define una contraseña nueva con él. Si no se pudo enviar el correo electrónico con el enlace, el **motivo** lo indica |
| **Contraseña cambiada** / **Cambio de contraseña rechazado** | Alguien cambia su propia contraseña en **Mi cuenta** → **Seguridad**, o el cambio se rechaza por su contraseña actual. Tras cinco rechazos en 15 minutos, el **motivo** indica **Demasiados intentos** y el cambio queda bloqueado durante 15 minutos |
| **Inicio de sesión único** / **Inicio de sesión único fallido** | Un inicio de sesión mediante Microsoft Entra ID u OpenID Connect se completa o falla |
| **Confirmación de vinculación de cuenta solicitada** | Un inicio de sesión único encontró una cuenta existente con la misma dirección de correo y se le envió un enlace de confirmación. Cuando el correo no pudo enviarse, el **Motivo** lo indica |

**Exportaciones** (tabla **Exportación**): cada archivo que Kadratis genera a partir de sus datos: exportaciones de listas e informes en CSV o Excel, documentos e informes PDF. La fila indica qué se exportó y quién lo hizo. Sus detalles dan el formato, los parámetros de la exportación (filtros, búsqueda, orden, año, etc.) y, para un archivo de filas, el número de filas escritas. Un parámetro que Kadratis no sabe nombrar aparece en **Otros parámetros**, tal como se envió. Un filtro de columna que Kadratis no puede leer por completo aparece tal como se envió, después del nombre de la columna. La exportación del propio registro de auditoría también se registra.

**Importaciones** (tabla **Importación**): cada archivo cargado mediante una importación: las listas, el archivo de presupuesto, los usuarios y el acceso a los datos. La fila indica qué lista se importó y quién lo hizo: la persona, o Kad para esa persona cuando la importación se aprobó en el chat de IA. Sus detalles dan el nombre del archivo y el número de filas creadas, actualizadas y sin cambios. Comprobar un archivo sin cargarlo no escribe ninguna fila.

**Envíos de enlace** (tabla **Envío de enlace**): cada enlace enviado desde un registro con **Enviar enlace**. La fila, con la acción **Enlace enviado**, nombra el registro y la persona que envió el enlace. Sus detalles dan **Destinatarios**: el número de personas a las que se envió el correo. Las direcciones de los destinatarios y el mensaje no se escriben en el registro de auditoría. Un envío rechazado no escribe ninguna fila.

Las filas de acceso, de sesión, de exportación y de envío de enlace guardan además la **dirección IP** desde la que llegó la solicitud y el **navegador** utilizado. Abra la fila para leerlos en las filas **Dirección IP** y **Navegador** de su tabla. Detrás de un proxy inverso, es la dirección IP de la propia persona, siempre que el proxy la transmita (on-premise: consulte el [ejemplo de proxy inverso](on-premise/installation.md#reverse-proxy-example-nginx)).

Las contraseñas, los enlaces de acceso y los tokens nunca se escriben en el registro. Cuando alguien intenta iniciar sesión con una dirección de correo electrónico que no tiene cuenta, la fila muestra **Cuenta desconocida** y no conserva la dirección escrita.

## Cuánto tiempo se conservan las entradas

Los eventos de acceso y de sesión se eliminan después de **365 días** por defecto; la instalación define esta conservación en su página [Seguridad](security.md). Los cambios de datos, los cambios de roles, las exportaciones, las importaciones y los envíos de enlace se conservan sin límite de tiempo.

## Qué puede hacer

- Buscar por la tabla (su nombre tal como aparece en su idioma, por ejemplo **Proveedores**), acción y actor (correo/nombre)
- Filtrar por:
  - Fecha
  - Tabla. **Configuración** reúne los cambios hechos en las páginas de configuración, que cada página también muestra con su botón **Historial** (vea [Historial de registros](record-history.md#settings-pages)). Los usuarios, los roles y el acceso a los datos conservan sus propios valores
  - Acción
  - Origen (`user`, `system`, `webhook`)
- Abrir cualquier fila para ver los detalles completos:
  - Chips de metadatos (fecha, tabla, acción, origen, motivo de un evento de acceso, registro, usuario). En una exportación o una importación, la lista sustituye a la tabla. El origen nombra también un inventario, el catálogo de tecnologías o el directorio cuando el cambio procede de ellos.
  - El registro en el encabezado: su referencia de negocio y su nombre (por ejemplo `SUP-25 Adobe` o `APP-12 Atlas`), o el que se conozca de los dos (para una conexión de integración, el sistema al que se conecta). Una fila que pertenece a otro registro, como los roles de una persona o la fase de un proyecto, nombra ese registro. Cuando no se conoce nada, el encabezado no tiene línea de registro
  - Una tabla de los campos: **Campo**, **Antes** y **Después** para una modificación, **Campo** y **Valor** para cualquier otra entrada. Los nombres de los campos aparecen en su idioma cuando se conocen. Las fechas, los valores sí/no y las personas se muestran de forma legible. Un registro vinculado (un proveedor, un origen, una empresa) muestra su referencia y su nombre cuando usted puede leer su módulo, **Registro eliminado** cuando ya no existe, y **Identificador** en los demás casos, con el valor en una información emergente. Los campos técnicos como `id`, `tenant_id` y `updated_at` se omiten
  - Los parámetros se leen en una línea por valor, con las partes del nombre unidas por `›` (por ejemplo **Etiquetas › Presupuesto** para una columna del presupuesto). Una modificación muestra solo los valores que cambiaron. En una lista como la configuración de IT, un valor añadido o eliminado muestra un guion en el otro lado. Un campo que contiene una lista de entradas (los nombres de CVE de una tecnología, las líneas valoradas de una columna) muestra una entrada por línea
  - Los importes mensuales, los repartos, los responsables y los vínculos de un registro se leen como en la pestaña **Historial** del registro: el registro al que pertenecen y luego una línea por cambio (por ejemplo **Presupuesto**, 100,00 y luego 250,00, para un mes de 2026). Un registro vinculado cuyo módulo usted no puede leer muestra su tipo sin su nombre
  - **Ver datos sin formato** muestra el JSON completo antes y después
  - **Cerrar** o `Escape` cierra los detalles
- Exportar el registro a un CSV comprimido en ZIP o a Excel (véase más abajo)

## Columnas

**Columnas predeterminadas**:
- **Fecha**: Cuándo ocurrió el cambio o el evento
- **Tabla**: El tipo de registro afectado, con su nombre en la aplicación (por ejemplo **Proveedores** o **Enlaces de contrato**). El filtro y el detalle muestran los mismos nombres. Los eventos de acceso y de sesión muestran **Acceso y sesiones**, y una exportación muestra qué se exportó (por ejemplo **Proveedores**)
- **Acción**: El tipo de cambio o de evento (crear, actualizar, eliminar, desactivar, restaurar, inicio de sesión, exportación, enlace enviado, etc.). **Restaurar** marca una columna presupuestaria devuelta a sus valores de apertura desde la pestaña Presupuesto de una línea
- **Origen**: Quién o qué desencadenó el cambio (usuario, sistema, webhook)
- **Usuario**: Nombre del usuario que realizó el cambio, o su correo si no tiene nombre. Muestra "Sistema" o "Webhook" para orígenes no humanos, y "Cuenta desconocida" para un intento de acceso con una dirección desconocida.

**Columnas adicionales** (mediante el selector de columnas):
- **ID de registro**: Identificador del registro afectado
- **ID de usuario**: UUID del usuario que actuó
- **Nombre de usuario**: Nombre visible del usuario que actuó
- **Ref. de origen**: De dónde viene el cambio, cuando lo hizo una sincronización o un inventario (por ejemplo, el directorio de Microsoft Entra), o motivo de un acceso rechazado. La referencia técnica figura en la exportación
- **ID de espacio de trabajo**: El espacio de trabajo al que pertenece esta entrada

## Paginación

- La cuadrícula utiliza paginación explícita con **100 filas por página**.
- Los filtros y la búsqueda se aplican a todo el conjunto de datos, no solo a la página actual.

## Exportar

Haga clic en **Exportar** en la parte superior de la página y elija **CSV (comprimido en ZIP)** o **Excel (.xlsx)** para descargar el registro como archivo. Su navegador recuerda la elección para la próxima exportación.

- El archivo contiene las entradas que coinciden con los filtros, la búsqueda y el orden que se muestran en pantalla. Quite los filtros para exportar todo el registro.
- **CSV (comprimido en ZIP)** contiene todas las entradas coincidentes, sea cual sea su número, las más recientes primero de forma predeterminada. La descarga es un archivo ZIP con un único archivo CSV. Un registro grande tarda más: mantenga la página abierta hasta que llegue el archivo.
- **Excel** contiene como máximo **100 000 entradas**. Cuando hay más, Kadratis le avisa de que el archivo termina ahí. Exporte el CSV comprimido en ZIP para obtenerlas todas.
- Solo puede iniciar unas pocas exportaciones por minuto. Si vuelve a hacer clic demasiado pronto, Kadratis le pide que espere un minuto.
- La exportación queda registrada en el registro, como cualquier otra exportación.

El archivo CSV tiene siempre el mismo formato, sea cual sea su idioma, para que una herramienta de recopilación de registros pueda leerlo sin configuración:

- separado por comas, en UTF-8 sin marca de orden de bytes;
- nombres de columna en inglés: `date`, `action`, `table`, `record_id`, `user`, `source`, `source_ref`, `ip`, `user_agent`, `before`, `after`;
- códigos de acciones y tablas en inglés (por ejemplo `login_failed`), tal como se almacenan;
- fechas en formato ISO 8601, en UTC (por ejemplo `2026-10-09T14:32:05.000Z`);
- las columnas `before` y `after` como JSON compacto.

Si Excel usa el punto y coma como separador de listas en su equipo (habitual con la configuración regional española o francesa), no haga doble clic sobre el archivo CSV una vez extraído. Use **Datos > Desde texto o CSV**, elija UTF-8 como origen del archivo y la coma como delimitador, o exporte en Excel.

El archivo Excel contiene las mismas columnas y los mismos valores en una hoja, todos como texto: las fechas conservan su forma ISO 8601, con la hora.

## Quién puede ver qué

Los valores **Antes** y **Después** contienen el registro completo tal como se guardó, incluidos datos personales como nombres, correos y números de teléfono. La pantalla de detalle y el archivo exportado muestran los mismos valores, y ambos requieren `organization:reader`: el nivel Lector de Organización muestra todo el registro, datos personales incluidos. Los hashes de contraseña y los secretos de la autenticación multifactor nunca se escriben en el registro. Trate un archivo exportado como el propio registro: guárdelo con el mismo cuidado.

## Comprender el origen y el actor

- **Origen = user**: cambio iniciado por una acción de usuario autenticado. Los eventos de acceso, de sesión y de exportación también usan este origen.
- **Origen = webhook**: cambio iniciado por un webhook externo (por ejemplo, eventos de sincronización de facturación). La columna `source_ref` de la exportación contiene la referencia del evento de origen.
- **Origen = system**: proceso interno de la plataforma sin un actor de usuario directo.

Si una cuenta de usuario ya no es resoluble en el contexto actual, la columna de Usuario puede mostrar un UUID alternativo (`Desconocido (xxxx...)`) en lugar de un nombre.
