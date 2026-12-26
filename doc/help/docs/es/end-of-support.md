# Fin de soporte

El informe Fin de soporte lista lo que ha llegado, o llega pronto, al fin de su soporte, y lo que afecta cada elemento: los servidores que lo ejecutan y las aplicaciones que dependen de él. También nombra los proyectos que se ocupan de cada vencimiento, y permite asignar o crear uno. Una segunda vista lista los datos que faltan y que impiden al informe responder.

Ábralo desde **Panorama IT > Fin de soporte**, en el grupo **Operaciones**. Necesita `infrastructure:reader`. Las columnas y las filas de aplicaciones solo aparecen si también puede leer las aplicaciones. Los proyectos requieren el derecho de leer todos los proyectos (consulte [Proyectos](#proyectos)).

## Vencimientos

La vista **Vencimientos** muestra una fila por elemento cuyo soporte ha terminado, o termina dentro del horizonte.

Lo que vigila el informe:

| Tipo | Lo que termina | De dónde viene la fecha |
|---|---|---|
| **Tecnología** | Una versión en uso en un servidor en servicio, o declarada por una aplicación en servicio | El fin del soporte estándar y extendido de la versión, en la [tecnología](technologies.md#resumen) |
| **Sistema operativo** | Una versión de un sistema operativo en uso en un servidor en servicio | El fin del soporte estándar y extendido de la versión, en la tecnología de la familia **Sistema operativo** |
| **Aplicación** | Una aplicación en servicio | Su fecha de fin de soporte |
| **Hardware** | Un activo físico en servicio | Su fin de vida o el fin de su contrato de soporte, indicado en la columna **Versión** |

Quedan fuera los activos retirados, las aplicaciones desactivadas y las versiones que nadie usa.

**Filtros**:

- **Tipo**: marque uno o varios de los cuatro tipos. **Todos los tipos** quita el filtro.
- **Horizonte**: 6, 12, 24 o 36 meses. 12 meses por defecto.
- **Proyecto**: marque **Sin proyecto**, **Termina demasiado tarde** o ambos. **Todos** quita el filtro.

**Columnas**: **Tipo**, **Elemento** (abre la ficha), **Versión**, **Fecha de fin**, **Estado**, **Proyecto**, **Servidores** y **Aplicaciones** (cuántos afecta cada elemento).

**Estado**:

- **Sin soporte**: todas las fechas de fin han pasado.
- **Soporte extendido**: el soporte estándar ha terminado, el soporte extendido sigue vigente. **Fecha de fin** indica el fin del soporte estándar, y el estado dice hasta cuándo sigue el soporte extendido.
- **Termina pronto**: el soporte termina dentro del horizonte.

**Lo que afecta un elemento**: haga clic en una fila para desplegar los servidores y las aplicaciones que hay detrás de sus contadores, así como sus proyectos. Cada nombre abre su ficha.

- Una versión de tecnología afecta a los servidores en los que está instalada, y a las aplicaciones que la declaran o están alojadas en un servidor que la lleva (incluidas las máquinas virtuales de dicho servidor).
- Un sistema operativo afecta a los servidores que usan esa versión, a las aplicaciones desplegadas en ellos y en lo que contienen, y a las aplicaciones que lo declaran en su pestaña **Operaciones**. Su fila abre la tecnología.
- Un hardware afecta a sus servidores, a lo que contienen y a las aplicaciones desplegadas en todos ellos. El propio hardware no es uno de sus servidores.
- Una aplicación afecta a los servidores en los que está desplegada. En un clúster, son el clúster y sus miembros en servicio.

Los servidores de una tecnología o de un sistema operativo se cuentan como en la columna **Servidores** de la [lista de tecnologías](technologies.md): los servidores en servicio en los que está instalada la versión, sin los clústeres. Los servidores de un hardware son los activos que lleva, sin los clústeres. Las aplicaciones de un clúster siguen contando.

### Proyectos

La columna **Proyecto** muestra los proyectos abiertos asignados a cada vencimiento: los que se ocupan de él. Usted mismo los asigna, porque un proyecto vinculado a una tecnología no dice por qué está vinculado ni a qué versión se refiere. Un proyecto está abierto mientras su estado no sea **Completado** o **Cancelado**: un proyecto **En pausa** sigue contando.

**Asignar un proyecto**: haga clic en **+** en la columna **Proyecto** y, después, haga una de estas dos cosas:

- elija un proyecto abierto de la lista, por su nombre o su referencia;
- o elija **Crear el proyecto**, la última línea de la lista. Kadratis propone un nombre, por ejemplo «Fin de soporte: PostgreSQL 14». Escriba otro si lo prefiere. El proyecto toma sus valores predeterminados de clasificación, y la fecha de fin de la fila como fecha límite cuando esa fecha aún no ha llegado. Durante el soporte extendido, la fecha límite es el fin del soporte extendido.

Asigne tantos proyectos como necesite: por ejemplo, uno para los servidores de producción y otro para los demás. La asignación vale solo para este vencimiento: otra versión de la misma tecnología, o la otra fecha del mismo hardware, conserva sus propios proyectos. El proyecto también aparece en la pestaña **Relaciones** del elemento.

**Quitar un proyecto**: despliegue la fila y haga clic en la cruz al final de la línea del proyecto. El proyecto sigue vinculado al elemento. Del mismo modo, quitar el vínculo en la pestaña **Relaciones** no quita el proyecto del vencimiento.

Lo que dice la columna:

- **Un solo proyecto**: su referencia y su nombre. Haga clic en él para abrir el proyecto.
- **Varios proyectos**: su número, por ejemplo «3 proyectos».
- **Sin proyecto**: no hay ningún proyecto abierto asignado. Un vencimiento cuyos proyectos están todos completados o cancelados vuelve aquí mientras el elemento siga en uso.
- **Termina demasiado tarde**: al menos un proyecto asignado tiene un fin planificado posterior al fin de soporte. El vencimiento se cumple cuando todos los proyectos han terminado, así que cuenta el último en terminar. Mientras el soporte extendido sigue vigente, la fecha comparada es el fin del soporte extendido. Pase el cursor sobre la mención para leer los fines planificados. Un elemento que ya está sin soporte nunca lleva esta mención.

Kadratis no sabe qué servidores cubre cada proyecto. Para una tecnología o un sistema operativo, la columna **Servidores** muestra el avance: baja a medida que los servidores dejan la versión.

Despliegue la fila para ver:

- **Proyectos asignados**: cada proyecto con su estado y su fin planificado.
- **Otros proyectos vinculados**: los proyectos abiertos vinculados al elemento sin estar asignados a este vencimiento. Para una tecnología o un sistema operativo, la lista incluye los vinculados a los servidores contados en la fila, y dice a cuántos, por ejemplo «4 de 6 servidores». No cuentan en la columna **Proyecto**. Si uno de ellos se ocupa del vencimiento, haga clic en **Asignar** en su línea.

El presupuesto se lee en el proyecto, en su pestaña [Costes](portfolio-projects.md#costs).

La columna, el filtro y la lista de proyectos requieren `portfolio_projects:reader`. Un Business Contributor, que solo lee los proyectos en los que participa, no los ve. Para asignar o quitar un proyecto, también necesita `infrastructure:member`, o `applications:member` para una aplicación. Para crear uno desde la fila, necesita además `portfolio_projects:member`.

Cada cambio aparece en el historial del elemento y en el del proyecto.

## Datos que faltan

La vista **Datos que faltan** lista las fichas que hay que completar para que los vencimientos sean correctos. Haga clic en una fila para abrir la ficha.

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

## Exportación e impresión

**Exportar la tabla** descarga la lista en pantalla como archivo CSV o Excel: los vencimientos con el horizonte, el tipo y el filtro de proyecto actuales, o los datos que faltan. Los encabezados siguen el idioma de su pantalla, y en el archivo Excel las fechas son fechas reales y se añade una hoja **Parámetros**. Si ve la columna **Proyecto**, los vencimientos terminan con cuatro columnas más: **Referencias de proyectos**, **Nombres de proyectos**, **Último fin planificado** y **Estado del proyecto** (**Sin proyecto**, **Termina demasiado tarde** o **Proyecto asignado**). Contienen los proyectos asignados. Consulte [Informes](reports.md#export-options). **Imprimir / Guardar como PDF** imprime el informe.

## Preguntar al asistente

[Kad](ai-assistant.md) lee las dos vistas, **Vencimientos** y **Datos que faltan**, con los mismos derechos que el informe. Nombra cada elemento por su referencia (`APP-4`, `AST-12`, `TEC-3`) y lee un horizonte a la vez: 6, 12, 24 o 36 meses. Kad lista los vencimientos 30 a la vez y puede leer las páginas siguientes; sus recuentos y totales cubren todos los vencimientos. Cuando usted no puede leer las aplicaciones, Kad dice que dejó fuera las filas de las aplicaciones.

Kad también lee los proyectos abiertos asignados a cada vencimiento: su número, sus referencias y sus nombres, y si no hay ninguno o si alguno termina demasiado tarde. Nombra aparte los otros proyectos vinculados. Puede filtrar y contar los vencimientos según ese criterio. Lee el estado y el fin planificado en el propio proyecto. Cuando usted no puede leer todos los proyectos, Kad dice que no conoce los proyectos de los vencimientos.

Con su aprobación, Kad asigna un proyecto a un vencimiento o lo quita, con los mismos derechos que en la página.

Kad también puede añadir versiones de tecnología y corregir sus fechas de soporte, con su aprobación. El fin de soporte de una aplicación es un campo de la aplicación: Kad lo cambia como cambia la aplicación, con los derechos de la página [Aplicaciones](applications.md).

Pregunte, por ejemplo: «¿Qué aplicaciones llegan al fin de soporte en los próximos seis meses?», «Vencimientos de fin de soporte de los próximos doce meses por tipo», «¿Qué vencimientos de fin de soporte de los próximos 24 meses no tienen proyecto?», «Asigna PRJ-12 al fin de soporte de PostgreSQL 14», «¿Qué fichas hay que completar para el informe de fin de soporte?», «La versión 16 de PostgreSQL termina su soporte el 31/12/2028» o «Borra la fecha de fin del soporte extendido de la versión 14 de TEC-3».

## Consejos

- **Resuelva primero los datos que faltan**: un servidor sin sus tecnologías, o una versión sin fecha, nunca aparece en los vencimientos.
- **Mire a 24 meses**: ponga **Horizonte** en 24 meses y **Proyecto** en **Sin proyecto**. La lista muestra los elementos que aún necesitan un proyecto, a tiempo para prever su presupuesto. Créelo desde la fila.
- **Use el catálogo**: las tecnologías añadidas desde el catálogo llegan con sus fechas de fin de soporte. Proceden de endoflife.date o, para los productos que mantiene Kadratis, de las páginas oficiales del editor (consulte [Versiones del catálogo](technologies.md#versiones-del-catalogo)).
