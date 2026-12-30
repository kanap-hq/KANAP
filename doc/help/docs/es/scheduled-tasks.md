# Tareas programadas

La página Tareas programadas lista cada trabajo recurrente en segundo plano que Kadratis ejecuta en una programación cron: limpiezas, sincronizaciones periódicas, correos de resumen, aplicación de retención, etc. Desde aquí puede pausar un trabajo, cambiar cuándo se ejecuta, dispararlo bajo demanda e inspeccionar el historial de cada ejecución reciente.

## Dónde encontrarlo

- Módulo: **Administración**
- Ruta: **Administración → Instalación → Tareas programadas**
- Ruta: `/admin/installation/scheduled-tasks` (la antigua dirección `/admin/scheduled-tasks` lleva allí)
- Acceso: en una instalación local, el rol **Administrador** con acceso a todos los datos; en el servicio alojado, el administrador de la plataforma, en el host de la plataforma. Cualquier otra persona ve la página de acceso denegado.

## La lista de tareas

La página es una única tabla que se actualiza automáticamente cada 15 segundos, de modo que puede dejarla abierta mientras observa cómo se completa un trabajo.

**Columnas**:

- **Nombre**: el identificador interno de la tarea (por ejemplo `purge-stale-conversations`), con debajo un breve resumen de lo que hace la tarea
- **Programación**: la expresión cron, en un campo editable. Los patrones comunes se muestran en lenguaje claro bajo el campo ("Diariamente a las 3 AM", "Cada 15 minutos", "Domingos a las 4 AM").
- **Habilitada**: activa o desactiva la tarea sin cambiar la programación
- **Última ejecución**: cuándo se inició la tarea por última vez, con debajo la duración de esa ejecución (`ms`, `s` o `m` según la duración)
- **Estado**: indicador de color para la última ejecución: **Éxito**, **Fallida**, **En ejecución** o **Nunca ejecutada**
- **Acciones**: controles por fila (vea más abajo)

Los cambios se guardan solos. La parte superior de la página indica **Guardando…** y luego **Guardado**, o **No guardado** cuando se rechazó un cambio.

### Editar una programación

Escriba una expresión cron estándar de 5 campos (`minuto hora día-del-mes mes día-de-la-semana`) en el campo **Programación**.

- La programación se guarda un momento después de terminar de escribir, al salir del campo o al pulsar **Enter**.
- Una expresión que el servidor rechaza no se guarda: el motivo aparece bajo el campo, que vuelve a mostrar la programación anterior. La tarea sigue ejecutándose según esta.
- Un campo vacío no se guarda.

Cuando la expresión coincide con un patrón conocido, la etiqueta en lenguaje claro aparece bajo el campo.

### Habilitar y deshabilitar una tarea

Mueva el conmutador **Habilitada** para pausar o reanudar una tarea. Las tareas deshabilitadas dejan de ejecutarse en la programación cron pero aún pueden activarse manualmente desde la columna Acciones. Si el cambio no puede guardarse, el conmutador vuelve a su posición anterior y el motivo aparece bajo el nombre de la tarea.

### Ejecutar una tarea bajo demanda

La acción **Ejecutar ahora** (icono de reproducción) activa la tarea inmediatamente, independientemente de la programación. Aparece una confirmación en la parte inferior de la pantalla y la fila se actualiza en cuanto la ejecución empieza y termina. Si la tarea no puede iniciarse, el motivo aparece encima de la tabla.

Este es el control adecuado para:

- Validar una corrección que acaba de desplegar
- Forzar una sincronización tras una importación de datos
- Hacer una prueba rápida de un trabajo antes de volver a habilitarlo

### Ver el historial de ejecuciones

La acción **Ver historial** (icono de reloj) abre un diálogo con las ejecuciones recientes de esa tarea.

Cada fila de ejecución muestra:

- **Iniciado**: cuándo comenzó la ejecución
- **Estado**: Éxito, Fallida o En ejecución
- **Duración**: cuánto duró la ejecución
- **Detalles**: un breve resumen estructurado en caso de éxito, o el mensaje de error en caso de fallo. Los mensajes de error largos se truncan en la tabla; el texto completo se preserva en el registro subyacente.

Aparece paginación bajo la lista cuando hay más de 20 ejecuciones. **Cerrar**, el icono X de su encabezado o **Escape** cierra el diálogo.

## Tareas de las fuentes externas

La tarea `vulnerability-feed` (la NVD, la lista CVE.org y las correcciones anunciadas por los editores) y la tarea `vulnerability-signals` (CISA, ENISA y EPSS) aparecen siempre en la lista, también en una instalación local. Mientras las vulnerabilidades están desactivadas en [Fuentes externas](external-feeds.md), una ejecución de cualquiera de las dos, programada o con **Ejecutar ahora**, termina al momento como correcta, con un detalle que indica que la fuente de vulnerabilidades está desactivada, y no lee nada.

## Consejos

- **Pause antes de depurar**: cuando una tarea se comporta mal, deshabilítela primero para que deje de re-ejecutarse mientras investiga. Use **Ejecutar ahora** para probar correcciones sin esperar al siguiente tic programado.
- **Lea los detalles de la ejecución**: los fallos a menudo incluyen suficiente contexto (conteos de registros, mensajes de error) para apuntar a la causa raíz sin tener que sumergirse en los registros del servidor. Abra el historial de ejecuciones antes de hacer SSH a un servidor.
- **Use comprobaciones en lenguaje claro**: si una etiqueta de programación no coincide con lo que espera, la expresión cron probablemente esté mal. La traducción amistosa solo se activa para patrones conocidos, así que una etiqueta poco familiar es una útil comprobación de cordura sobre lo que ha tecleado.
