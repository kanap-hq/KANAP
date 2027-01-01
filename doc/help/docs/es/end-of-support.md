# Fin de soporte

El informe Fin de soporte lista lo que ha llegado, o llega pronto, al fin de su soporte, y lo que afecta cada elemento: los servidores que lo ejecutan y las aplicaciones que dependen de él. También nombra los proyectos, las solicitudes y las tareas que se ocupan de cada vencimiento, y permite asignarlos o crearlos. Una segunda lista muestra los datos que faltan y que impiden al informe responder.

Ábralo desde **Panorama IT > Fin de soporte**, en el grupo **Seguridad y riesgos**. Necesita `infrastructure:reader`. Las columnas, las filas y las opciones de filtro relativas a las aplicaciones solo aparecen si también puede leer las aplicaciones. Lo que se ocupa de cada vencimiento tiene sus propios derechos (consulte [Gestionado por](#gestionado-por)).

## Vencimientos

La lista **Vencimientos** muestra una fila por elemento cuyo soporte ha terminado, o termina dentro del horizonte.

Lo que vigila el informe:

| Tipo | Lo que termina | De dónde viene la fecha |
|---|---|---|
| **Tecnología** | Una versión en uso en un servidor en servicio, o declarada por una aplicación en servicio | El fin del soporte estándar y extendido de la versión, en la [tecnología](technologies.md#resumen) |
| **Sistema operativo** | Una versión de un sistema operativo en uso en un servidor en servicio | El fin del soporte estándar y extendido de la versión, en la tecnología de la familia **Sistema operativo** |
| **Aplicación** | Una aplicación en servicio | Su fecha de fin de soporte. Sin fecha, el fin de soporte más próximo de su [software seguido](applications.md#tracked-software), con esa versión en la columna **Versión** |
| **Hardware** | Un activo físico en servicio | Su fin de vida o el fin de su contrato de soporte, indicado en la columna **Versión** |

Quedan fuera los activos retirados, las aplicaciones desactivadas y las versiones que nadie usa. También las [utilidades](utilities.md): sus fines de soporte aparecen en sus propias fichas.

**Horizonte**, encima de la lista: 6, 12, 24 o 36 meses. 12 meses por defecto.

**Columnas**: **Tipo**, **Elemento** (su referencia y su nombre), **Versión**, **Fecha de fin**, **Estado**, **Gestionado por**, **Servidores** y **Aplicaciones** (cuántos afecta cada elemento). **Elegir columnas** añade **Soporte extendido hasta**, **Nombres de servidores**, **Nombres de aplicaciones**, **Último fin planificado** (la fecha más tardía entre lo que se ocupa del vencimiento) y **Servidores no cubiertos** (sus nombres).

**Ordenar, filtrar y buscar** funcionan como en todas las listas: haga clic en un encabezado para ordenar, use el campo situado debajo para filtrar y el cuadro de búsqueda para encontrar un elemento por su nombre, su versión o su referencia.

- **Tipo** y **Estado**: marque uno o varios valores.
- **Gestionado por**: marque uno o varios de los valores **Nada previsto**, **Solicitud en curso**, **Termina demasiado tarde**, **Previsto**, **No visible para usted** y **Servidores no cubiertos**.
- **Fecha de fin** ordena y filtra según la fecha que muestra la columna.
- **Nombres de servidores**, **Nombres de aplicaciones** y **Servidores no cubiertos** se pueden filtrar. Estas columnas no se ordenan.

La dirección de la página conserva el horizonte, la búsqueda, los filtros y el orden. Cópiela para compartir la lista.

**Estado**:

- **Sin soporte**: todas las fechas de fin han pasado.
- **Soporte extendido**: el soporte estándar ha terminado, el soporte extendido sigue vigente. **Fecha de fin** indica el fin del soporte estándar. Pase el ratón sobre el estado, o abra la fila, para ver hasta cuándo sigue el soporte extendido.
- **Termina pronto**: el soporte termina dentro del horizonte.

**Lo que afecta un elemento**: haga clic en una fila para abrir un panel a la derecha, con los servidores y las aplicaciones que hay detrás de sus contadores, así como los proyectos, las solicitudes y las tareas que se ocupan de ella. Cada nombre abre su ficha. El nombre de la parte superior abre la del elemento. Cierre el panel para volver a la lista donde la dejó.

- Una versión de tecnología afecta a los servidores en los que está instalada, y a las aplicaciones que la declaran o están alojadas en un servidor que la lleva (incluidas las máquinas virtuales de dicho servidor).
- Un sistema operativo afecta a los servidores que usan esa versión, a las aplicaciones desplegadas en ellos y en lo que contienen, y a las aplicaciones que lo declaran en su pestaña **Operaciones**. El enlace de la parte superior de su panel abre la tecnología.
- Un hardware afecta a sus servidores, a lo que contienen y a las aplicaciones desplegadas en todos ellos. El propio hardware no es uno de sus servidores.
- Una aplicación afecta a los servidores en los que está desplegada. En un clúster, son el clúster y sus miembros en servicio.

Los servidores de una tecnología o de un sistema operativo se cuentan como en la columna **Servidores** de la [lista de tecnologías](technologies.md): los servidores en servicio en los que está instalada la versión, sin los clústeres. Los servidores de un hardware son los activos que lleva, sin los clústeres. Las aplicaciones de un clúster siguen contando.

### Gestionado por

La columna **Gestionado por** muestra lo que se ocupa de cada vencimiento: proyectos, solicitudes y tareas. Usted mismo los asigna, porque un proyecto vinculado a una tecnología no dice por qué está vinculado ni a qué versión se refiere.

Qué elegir:

- **Una tarea**: para un trabajo sencillo.
- **Una solicitud**: cuando el trabajo debe pasar por la aprobación y la hoja de ruta.
- **Un proyecto**: cuando el trabajo ya está decidido.

**Asignar**: haga clic en **+** en la columna o en el panel y, después, haga una de estas dos cosas:

- busque entre los proyectos, las solicitudes y las tareas abiertos, por nombre o referencia, y elija uno;
- o elija **Nueva tarea**, **Nueva solicitud** o **Nuevo proyecto** debajo de la lista. El nombre es, por ejemplo, «Fin de soporte: PostgreSQL 14», o el texto que haya escrito.

**Crear**: se abre una ventana ya rellenada, y basta un clic en **Crear**:

- El nombre y la fecha. Cámbielos si lo necesita.
- **Servidores** y **Aplicaciones**: lo que el elemento afecta, todo marcado. Desmarque lo que este proyecto, esta solicitud o esta tarea no trata. La casilla situada encima de cada lista marca o desmarca toda la lista.

Lo que usted crea queda vinculado a los servidores y las aplicaciones que siguen marcados, y asignado al vencimiento.

La fecha propuesta es la del vencimiento cuando aún no ha llegado: la fecha de vencimiento de una tarea, la fecha de entrega objetivo de una solicitud, la fecha límite de un proyecto. Durante el soporte extendido, es el fin del soporte extendido.

Asigne tantos como necesite, de cualquier tipo: por ejemplo, un proyecto para los servidores de producción y una tarea para el último servidor de pruebas. La asignación vale solo para este vencimiento: otra versión de la misma tecnología, o la otra fecha del mismo hardware, conserva las suyas.

**Las conversiones se siguen por usted**: cuando una solicitud asignada se aprueba y se [convierte en proyecto](portfolio-requests.md#convertir-una-solicitud-en-proyecto), el proyecto la sustituye en el informe, con la mención «Procede de REQ-12». Si la solicitud está vinculada a varios proyectos, aparecen todos. Una tarea [convertida en solicitud](tasks.md#convertir-una-tarea-en-solicitud) se sigue de la misma manera. No tiene que asignar nada de nuevo.

La columna nombra la ficha que se ocupa del vencimiento, o las cuenta por tipo cuando hay varias. Pase el ratón sobre ella para ver sus nombres y sus fechas.

**Lo que dice la columna**:

- **Nada previsto**: nada abierto se ocupa del vencimiento.
- **Solicitud en curso**: solo se ocupan de él solicitudes, y ninguna se ha convertido todavía.
- **Termina demasiado tarde**: al menos uno de ellos termina después del fin de soporte. La fecha que se lee es el fin planificado de un proyecto, la fecha de entrega objetivo de una solicitud o la fecha de vencimiento de una tarea. Cuenta el último en terminar. Mientras el soporte extendido sigue vigente, la fecha comparada es el fin del soporte extendido. Un elemento que ya está sin soporte nunca lleva esta mención.
- **Previsto**: un proyecto o una tarea se ocupa de él, y ninguna fecha es demasiado tardía.

Un proyecto o una tarea que se ha completado o cancelado ya no cuenta, ni tampoco una solicitud rechazada. Si esa solicitud procedía de una tarea aún abierta, la tarea vuelve a contar. Cuando no queda nada más abierto, la fila vuelve a **Nada previsto** mientras el elemento siga en uso.

**Servidores no cubiertos**: para una tecnología o un sistema operativo, Kadratis compara los servidores de la fila con los vinculados a los proyectos, las solicitudes y las tareas que se ocupan de ella. Cuando algún servidor no está vinculado a ninguno, la columna dice cuántos, por ejemplo «2 servidores no cubiertos». Para cubrirlos:

- vincúlelos a uno de los proyectos, solicitudes o tareas ya asignados: abra la fila y haga clic en el icono de vínculo al final de su línea. Los servidores y las aplicaciones que aún faltan aparecen marcados en la ventana; los ya vinculados se quedan como están;
- o asigne o cree para ellos otro proyecto, otra solicitud u otra tarea.

Los vínculos añadidos o quitados en la página del proyecto, la solicitud o la tarea también cuentan. Lo que no puede leer cuenta igualmente. Una aplicación y un hardware se tratan como un todo: no se cuenta ningún servidor para ellos.

**Abra la fila** para ver:

- **Gestionado por**: cada proyecto, solicitud o tarea con su estado, su fecha y, para una tecnología o un sistema operativo, a cuántos de los servidores está vinculado, por ejemplo «3 de 8 servidores». El icono de vínculo le vincula más servidores y aplicaciones. La cruz al final de la línea lo quita. Para un proyecto que procede de una solicitud, la cruz quita la solicitud.
- **Otros proyectos y solicitudes vinculados**: los vinculados al elemento, o a los servidores contados en la fila, por otra razón. En el caso de los servidores, la línea dice a cuántos. No cuentan en la columna. Si uno de ellos se ocupa del vencimiento, haga clic en **Asignar** en su línea.
- **Servidores**: los que nada cubre llevan la mención **No cubierto**.

**Vínculos con el elemento**: asignar también vincula el proyecto, la solicitud o la tarea a la aplicación o al activo. Para una tecnología o un sistema operativo, solo un proyecto se vincula a la tecnología. Al quitar la asignación, ese vínculo se mantiene. Quitar el vínculo en la pestaña **Relaciones** no quita nada del vencimiento.

**Derechos**:

- Para ver aquí los proyectos, las solicitudes o las tareas, necesita el derecho de leerlos todos, cada tipo por separado: `portfolio_projects:reader`, `portfolio_requests:reader` o `tasks:reader`. Un Business Contributor, que solo lee aquello en lo que participa, no lo tiene.
- Lo que no puede leer se cuenta sin su nombre, por ejemplo «2 elementos a los que no tiene acceso». El estado de la fila se basa entonces en lo que puede leer. Si no puede leer nada de lo asignado, es **No visible para usted**.
- Si no puede leer ninguno de los tres tipos, la columna y su filtro no aparecen.
- Para asignar o quitar, también necesita `infrastructure:member`, o `applications:member` para una aplicación. Para crear desde la fila, necesita además el derecho de crear ese tipo de ficha. Para vincular más servidores, necesita el derecho de modificar ese proyecto, esa solicitud o esa tarea.

Asignar y quitar aparecen en el historial del elemento y en el del proyecto, la solicitud o la tarea.

## Datos que faltan

La lista **Datos que faltan** muestra las fichas que hay que completar para que los vencimientos sean correctos. Se ordena y se filtra por **Dato que falta**, **Ficha**, **Vinculado a** y **Versión**; **Elegir columnas** añade **Tipo de ficha**. Haga clic en una fila para abrir la ficha.

| Dato que falta | Qué significa |
|---|---|
| **Aplicación alojada sin servidor** | Una aplicación alojada en sus instalaciones o en una nube privada no tiene ningún servidor en un despliegue en servicio |
| **Máquina virtual sin host** | Ningún activo contiene esta máquina virtual |
| **Tecnología local en ningún servidor** | Una tecnología cuyo tipo de alojamiento es local (Local, Colocation) no se ejecuta en ningún servidor |
| **Tecnología sin tipo de alojamiento de la configuración del panorama IT** | El tipo de alojamiento de la tecnología ya no está en la lista **Tipos de alojamiento** de la configuración. Elija otro en la tecnología |
| **Servidor de base de datos sin tecnología de base de datos** | Un servidor tiene un rol de base de datos para una aplicación, pero no lleva ninguna tecnología de la familia **Base de datos** |
| **Aplicación con SSO sin tecnología de identidad** | Una aplicación usa SSO y no tiene ninguna tecnología de la familia **Directorio e identidad** |
| **Vínculo de tecnología sin versión** | Un servidor o una aplicación usa una tecnología sin indicar qué versión |
| **Versión en uso sin fecha de fin de soporte** | El informe no puede saber cuándo termina esta versión |

Las filas sobre aplicaciones requieren el derecho de leer las aplicaciones.

## Exportación

**Exportar** descarga la lista en pantalla como archivo CSV o Excel: las filas que dejan su horizonte, sus filtros y su búsqueda, en el orden de la lista y con las columnas que usted ve. Los encabezados siguen el idioma de su pantalla, y en el archivo Excel las fechas son fechas reales y se añade una hoja **Parámetros** con los filtros. **Elemento** y **Ficha** dan dos columnas cada uno: la referencia y el nombre. **Gestionado por** da cuatro columnas: **Gestionado por: referencias**, **Gestionado por: nombres**, **No visible para usted** (cuántos más no puede leer) y **Gestión** (el estado). El botón aparece atenuado hasta que la lista en pantalla se ha cargado. Consulte [Archivos CSV y Excel](csv-files.md).

## Preguntar al asistente

[Kad](ai-assistant.md) lee las dos listas, **Vencimientos** y **Datos que faltan**, con los mismos derechos que el informe. Nombra cada elemento por su referencia (`APP-4`, `AST-12`, `TEC-3`) y lee un horizonte a la vez: 6, 12, 24 o 36 meses. Kad lista los vencimientos 30 a la vez y puede leer las páginas siguientes; sus recuentos y totales cubren todos los vencimientos. Cuando usted no puede leer las aplicaciones, Kad dice que dejó fuera las filas de las aplicaciones.

Kad también lee lo que se ocupa de cada vencimiento: los proyectos, las solicitudes y las tareas, sus referencias y sus nombres, el estado del vencimiento y los servidores no cubiertos. Nombra aparte los otros proyectos y solicitudes vinculados. Puede filtrar y contar los vencimientos según ese criterio. Avisa cuando algunos quedan fuera de sus derechos.

Con su aprobación, Kad asigna un proyecto, una solicitud o una tarea a un vencimiento o los quita, con los mismos derechos que en la página.

Kad también puede añadir versiones de tecnología y corregir sus fechas de soporte, con su aprobación. El fin de soporte de una aplicación es un campo de la aplicación: Kad lo cambia como cambia la aplicación, con los derechos de la página [Aplicaciones](applications.md).

Pregunte, por ejemplo: «¿Qué aplicaciones llegan al fin de soporte en los próximos seis meses?», «Vencimientos de fin de soporte de los próximos doce meses por tipo», «¿Qué fines de soporte no tienen nada previsto?», «¿Qué servidores no cubre ningún proyecto ni ninguna tarea?», «Asigna PRJ-12 al fin de soporte de PostgreSQL 14», «¿Qué fichas hay que completar para el informe de fin de soporte?», «La versión 16 de PostgreSQL termina su soporte el 31/12/2028» o «Borra la fecha de fin del soporte extendido de la versión 14 de TEC-3».

## Consejos

- **Resuelva primero los datos que faltan**: un servidor sin sus tecnologías, o una versión sin fecha, nunca aparece en los vencimientos.
- **Mire a 24 meses**: ponga **Horizonte** en 24 meses y **Gestionado por** en **Nada previsto**. La lista muestra los elementos que aún necesitan una decisión, a tiempo para prever un presupuesto. Cree la tarea, la solicitud o el proyecto desde la fila.
- **Use el catálogo**: las tecnologías añadidas desde el catálogo llegan con sus fechas de fin de soporte. Proceden de endoflife.date o, para los productos que mantiene Kadratis, de las páginas oficiales del editor (consulte [Versiones del catálogo](technologies.md#versiones-del-catalogo)).
