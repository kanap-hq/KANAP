# Planificación del portafolio

La Planificación del portafolio muestra cuándo pueden terminarse realmente sus proyectos con las personas de que dispone. Se abre en la **Hoja de ruta**, calculada a partir del esfuerzo restante de cada proyecto, las personas asignadas a él y su disponibilidad. El **Cronograma** le permite mover las fechas de los proyectos a mano, y el **Generador anterior** conserva la antigua herramienta de programación hasta que la hoja de ruta la sustituya.

## Primeros pasos

Navegue a **Portafolio > Planificación**.

**Permisos**:
- Necesita `portfolio_planning:reader` y `portfolio_projects:reader` para abrir la página, la hoja de ruta y el cronograma. Con la planificación sola, la página indica qué derecho falta y no muestra nada más.
- Con `portfolio_reports:reader`, la hoja de ruta nombra a las personas: la carga de cada persona, el recurso crítico de cada proyecto, el panel de una persona. Sin él, la carga se muestra por equipo, incluso para un equipo de una sola persona.
- Si solo consulta los proyectos en los que participa, la hoja de ruta muestra los demás proyectos como **Proyecto que usted no puede consultar**: sus fechas y su carga siguen contando, pero su nombre, su referencia y su prioridad permanecen ocultos. `portfolio_reports:reader` levanta esa máscara, ya que los informes ya nombran cada proyecto.
- Necesita `portfolio_reports:reader` para el generador anterior.
- Necesita `portfolio_projects:contributor` para arrastrar las fechas de los proyectos en el cronograma y aplicar las fechas generadas.
- Necesita `portfolio_projects:member` para cambiar el trabajo en equipo de un proyecto.
- Quien pueda abrir la hoja de ruta puede iniciar una simulación. Para validarla necesita tanto `portfolio_planning:admin` como `portfolio_projects:member`.

Si no ve Planificación en el menú, solicite a su administrador que le otorgue el acceso requerido.

---

## Vistas de planificación

Use el selector en la parte superior de la página:
- **Hoja de ruta** (por defecto): la hoja de ruta calculada, sus indicadores y sus paneles
- **Cronograma**: planificación manual de fechas en el diagrama Gantt
- **Generador anterior**: la antigua simulación de programación, con aplicación selectiva

La vista forma parte de la dirección de la página, por lo que el botón Atrás del navegador vuelve a la vista anterior.

---

## Hoja de ruta

### Los cuatro indicadores

Una fila de cuatro bloques resume la hoja de ruta:
- **Proyectos con retraso**: cuántos proyectos tienen un fin calculado posterior a su fin planificado, sobre los proyectos que tienen un fin, y el más tardío de ellos.
- **Recursos críticos**: las personas cuya carga fija el fin de los proyectos con retraso, empezando por las que afectan a más proyectos. Haga clic en un nombre para abrir el panel de esa persona. Sin los informes del portafolio, los equipos.
- **Fin de la hoja de ruta**: el fin calculado más tardío y los proyectos cuya fecha límite se incumple.
- **Por completar**: lo que le falta al cálculo, como proyectos sin esfuerzo, proyectos con solo su responsable asignado, proyectos sin nadie asignado, personas sin perfil de colaborador y disponibilidades con el valor por defecto. Haga clic para abrir la lista en un panel lateral.

### Parámetros y versión

Al abrir la página, los tres parámetros son de solo lectura. Se muestran **Proyectos simultáneos por persona** (1, 2 o 3), **Permitir poner un proyecto en pausa** (para dejar pasar proyectos mejor clasificados) y **Contar el esfuerzo de negocio**. Cuando el esfuerzo de negocio no se cuenta, los días que quedan fuera se muestran al lado. La línea de versión nombra la versión vigente, o indica que todavía no se ha validado ninguna. Elija **Simulación** para cambiar los parámetros.

### Simular un plan

Al abrir la hoja de ruta, los proyectos que aún no han comenzado pueden empezar como pronto en la fecha de inicio prevista. **Simulación** permite adelantarlos. Se mantienen las dependencias, las fechas límite y las restricciones de inicio. Puede probar varios planes sin modificar los proyectos. El resumen indica cuántos proyectos terminan antes, después o en la misma semana y cuántas fechas límite se cumplen.

- Arrastre un proyecto para cambiar su posición o sitúe el foco en su fila y pulse **Alt + ↑** o **Alt + ↓**. Las fechas se vuelven a calcular. La línea bajo cada barra muestra las fechas previstas para que pueda compararlas.
- Para probar el plan sin un proyecto, empiece a arrastrar su fila. Suéltela en la zona **Retirar de la simulación** que aparece encima del tablero. También puede usar el botón del mismo nombre en el panel del proyecto. Para recuperarlo, seleccione **Volver a incluir** encima del tablero.
- Cambie los parámetros o elija **Comparar** para ver el efecto de cada uno en el fin de la hoja de ruta, la duración media de los proyectos, las fechas límite cumplidas, los proyectos en pausa y la capacidad sin utilizar mientras hay trabajo pendiente. En cada comparación solo varía un parámetro.

Para probar otra fecha, seleccione un proyecto e introduzca una **Fecha límite de prueba** en su panel. Compruebe qué proyectos se retrasan. Puede probar una fecha a la vez. **Quitar la fecha de prueba** recupera la fecha del proyecto y permite volver a validar el plan.

Elija **Copiar mi enlace de simulación** para volver a abrir la simulación con la misma cuenta. Reincorpore primero los proyectos que haya quitado. El enlace funciona mientras sus permisos lo permitan y se mantengan la semana, la versión y el resultado del cálculo.

**Volver a las fechas previstas** descarta la simulación. Para conservar el plan, vuelva a incluir todos los proyectos retirados, elija **Validar** y confirme. Se actualizan las fechas previstas de todo el portafolio. La simulación pasa a ser la versión vigente de la hoja de ruta. Cuando vuelva a abrirla, el cálculo usará el orden de los proyectos y los tres parámetros de la simulación. Los proyectos ya iniciados conservan su inicio previsto, salvo si es posterior al fin propuesto. Los proyectos sin inicio calculado conservan sus fechas. Si se calcula un inicio pero no un fin, la validación borra la fecha de fin prevista.

Si ha cambiado la semana, la versión o las fechas calculadas, repita la simulación y revise el resultado antes de validar.

### Simular una solicitud

Elija **Simular una solicitud** y busque por nombre o referencia. También puede usar el icono de la hoja de ruta en la solicitud. Necesita permiso de lectura sobre esa solicitud. Quedan excluidas las solicitudes convertidas o rechazadas.

La solicitud se incorpora según su puntuación de prioridad, con sus responsables, equipo y dependencias de proyectos. El esfuerzo corresponde al punto medio de cada intervalo o a 1,5 veces el umbral si el intervalo es abierto. Por ejemplo, una estimación de 10 a 20 días da 15 días. La fecha objetivo de entrega permite comprobar la semana de entrega sin cambiar la prioridad.

En **Esfuerzo de la solicitud**, revise los días de TI y negocio. Si puede leer los informes de cartera, añada o quite colaboradores y ajuste sus porcentajes. El resto se reparte entre los demás colaboradores. **Repartir a partes iguales** elimina el reparto manual. **Restablecer** recupera los valores de la solicitud.

Elija **Añadir a la simulación** aunque falte un equipo. Si un equipo tiene días sin asignar, se puede planificar el trabajo del otro. La fecha de fin queda pendiente. Si no hay colaboradores, la solicitud aparece en **Por completar**. Los días de negocio solo afectan a las fechas cuando la hoja de ruta los tiene en cuenta.

Use **Ajustar el esfuerzo** para revisar la simulación. La solicitud se mantiene sin cambios. Elija **Retirar la solicitud** antes de validar el plan. La simulación no crea ningún proyecto.

### El tablero

Los proyectos se listan por puesto, con su prioridad y el desvío entre el fin calculado y el fin planificado. Cada barra muestra las semanas de trabajo, las semanas en que un proyecto está aplazado o en pausa (trazo fino), las fechas planificadas (una línea bajo la barra) y la fecha límite (un rombo, relleno cuando se incumple). Las barras rayadas marcan un proyecto con retraso. Bajo los proyectos, la banda de carga muestra la carga de cada equipo sobre su capacidad por semana, y la de cada persona cuando usted consulta los informes del portafolio. Cambie entre **Semanas** y **Meses** con el selector de escala.

### Consultar las versiones guardadas

Tras la primera validación, abre **Versiones** en la hoja de ruta. Elige una versión para consultar el orden, los parámetros y las fechas guardadas de los proyectos que aún puedes consultar. **Antes de la primera validación** muestra las fechas previstas originales. Un guion indica que la versión no guardó ninguna fecha para ese proyecto.

**Finales aplazados** muestra los proyectos cuya fecha de fin prevista hoy es posterior a la guardada. Ambas fechas deben estar disponibles. El filtro solo afecta a la tabla.

**Simular desde esta versión** recupera el orden completo y los parámetros con los proyectos y la disponibilidad actuales. Revisa las nuevas fechas antes de validar. Kad también puede enumerar las versiones e identificar los proyectos cuya fecha de fin prevista se ha retrasado desde la validación.

### Paneles laterales

Haga clic en un proyecto, una persona o el indicador **Por completar** para abrir el panel de propiedades a la derecha de la página, como en la página de un registro. El tablero ocupa el ancho restante y sigue en uso: haga clic en otra fila para explicarla. Arrastre el borde del panel para ensancharlo; el ancho se conserva. Cierre el panel con su pestaña, su cruz o con **Esc**.

- **Por qué esta fecha** (un proyecto): puesto, prioridad (**—** cuando el proyecto no tiene), estado, modo de trabajo en equipo, inicio, primera semana de trabajo y fin; su recurso crítico, con los días que le quedan por hacer y sus días por semana; las semanas en que fue aplazado o puesto en pausa, y por qué proyectos; la espera entre el inicio y la primera semana de trabajo; si fue atendido primero; su fecha límite, cumplida o incumplida (un proyecto sin fin calculado la incumple), y lo que le falta; su fin planificado, cumplido o con un número de semanas de retraso; los proyectos que espera; y la carga de cada persona en él. El nombre del proyecto lleva al proyecto. Sin los informes del portafolio, el recurso crítico es un equipo.
- **Persona** (con los informes del portafolio): disponibilidad en días por semana, los proyectos en los que trabaja la persona con sus días y la fecha en que termina su trabajo en cada uno, la semana a partir de la cual vuelve a estar libre más de la mitad de su disponibilidad, y cada proyecto del que es el recurso crítico, con los que tienen retraso marcados **(con retraso)**. Los proyectos en los que la persona no trabaja aparecen atenuados en el tablero mientras está seleccionada. Sin los informes del portafolio, una fila de equipo solo se pliega y se despliega.
- **Por completar**: una línea por tipo de carencia, con los proyectos o las personas afectados. Un proyecto sin esfuerzo lleva a su pestaña **Esfuerzo**, un proyecto sin personas asignadas a su equipo, y una disponibilidad con el valor por defecto al colaborador (cuando usted puede abrir los colaboradores). Junto a una persona sin perfil de colaborador, **Crear** abre la página de colaboradores con su diálogo de alta sobre esa persona, si usted puede añadir colaboradores. Los proyectos que usted no puede consultar aparecen como un recuento.

### Abrir la hoja de ruta desde un proyecto o un colaborador

El icono de la hoja de ruta en el encabezado de un proyecto o de un colaborador abre esta página con ese registro seleccionado y su panel abierto. Cuando el proyecto no está en la hoja de ruta, la página lo indica, y el motivo cuando está en pausa o no se ha calculado (sin esfuerzo, por ejemplo).

---

## Modo Cronograma

Use el modo Cronograma para ediciones directas de planificación.

### Qué puede hacer
- Ver proyectos, dependencias y hitos opcionales
- Filtrar por una o varias categorías y uno o varios estados
- Elegir ventana de tiempo: 1 mes, 3 meses, 6 meses o 1 año
- Moverse hacia atrás/adelante en el tiempo o restablecer a **Hoy**
- Arrastrar barras de proyecto para actualizar las fechas planificadas de inicio y fin. Esto requiere `portfolio_projects:contributor`. Con `portfolio_projects:reader`, las barras permanecen en su sitio y un doble clic abre el proyecto.

### Comportamiento de visualización
- El gráfico se centra alrededor de hoy con aproximadamente **25% pasado / 75% futuro** al restablecer al período actual.
- Los hitos se muestran pero no son arrastrables.

---

## Generador anterior

El generador anterior calcula las fechas propuestas del proyecto a partir del alcance seleccionado y los parámetros de planificación.

### Controles del escenario
- **Fecha de inicio**
- **Estados** (predeterminado: Lista de espera, Planificado, En progreso, En pruebas)
- **Modo de capacidad**: Teórica o Histórica
- **Límite de paralelismo**: máximo de proyectos concurrentes por colaborador
- **Modo de optimización**: Enfocado en prioridad o Enfocado en completitud
- **Recalcular proyectos ya programados** (habilitado por defecto)
- **Penalización por cambio de contexto** y **tolerancia de cambio de contexto**

**Importante**: cuando **Recalcular proyectos ya programados** está habilitado, los proyectos que ya tienen fechas planificadas pueden moverse en el escenario generado.

### Pestaña Programación

Después de la generación, la pestaña Programación muestra las fechas propuestas del proyecto.

- Los títulos de proyecto son clicables y abren la pestaña **Esfuerzo** del proyecto.
- Las casillas de verificación definen el alcance del escenario.
- Los filtros **Categoría**, **Línea** y **Origen** acotan la visualización Gantt de la hoja de ruta sin cambiar la programación generada. Cada uno admite uno o varios valores.
- Deseleccionar un proyecto regenera inmediatamente el escenario:
  - el proyecto deseleccionado se excluye completamente,
  - ya no consume ninguna capacidad en cuellos de botella/ocupación/programación.
- **Seleccionar visibles** / **Borrar selección visible** solo actúan sobre proyectos actualmente visibles en la vista previa Gantt filtrada.
- Los proyectos no programables se listan con un motivo.

### Pestaña Cuellos de botella

Muestra colaboradores clasificados por impacto en la fecha de fin de la hoja de ruta (`impactDays`) usando re-ejecuciones de sensibilidad.
- Cada fila de colaborador tiene una flecha de expandir/contraer para abrir una tabla desglosada por proyecto.
- El desglose incluye solo proyectos del escenario generado actual donde el colaborador tiene asignación.
- El desglose se ordena por fecha de inicio del proyecto y muestra:
  - Nombre del proyecto
  - Fecha de inicio del proyecto
  - Fecha de fin del proyecto
  - Contribución total (días)
  - Tiempo ya dedicado (días)
- `Contribución total` y `Tiempo ya dedicado` se derivan de la carga generada del colaborador más el progreso de ejecución del proyecto.

### Pestaña Ocupación

Muestra mapas de calor de ocupación semanal:
- Vista por colaborador: una fila por colaborador, agrupada por equipo, con columnas de semana ISO
- Vista por equipo: una fila por equipo, con columnas de semana ISO
- Las etiquetas de equipo se muestran como celdas combinadas de múltiples filas en la vista por colaborador para evitar repetición
- Cada celda muestra la ocupación semanal redondeada (%) con intensidad de color de acento basada en la carga
- **Exportar la tabla** ofrece **CSV** y **Excel (.xlsx)** para el escenario en pantalla. El CSV contiene la vista en pantalla, colaboradores o equipos. El archivo Excel contiene las dos, una hoja cada una, con la ocupación en porcentajes, y una hoja **Parámetros**. **Exportar la ocupación a PNG** guarda el mapa de calor como imagen

### Comportamiento de la vista previa Gantt

El Gantt de la hoja de ruta es de solo lectura y:
- mantiene la misma lógica de visualización 25/75 centrada en hoy que el modo Cronograma,
- se extiende automáticamente lo suficiente en el futuro para alcanzar la última fecha de completitud programada,
- muestra cada barra de proyecto con su progreso de ejecución actual,
- se dimensiona verticalmente automáticamente basándose en las filas visibles para que escenarios más grandes puedan mostrar muchos proyectos sin scroll vertical interno.

---

## Aplicar fechas generadas

Haga clic en **Aplicar fechas** para escribir las fechas planificadas generadas en los proyectos seleccionados.

### Reglas de aplicación
- Solo los proyectos seleccionados que actualmente son visibles en la vista previa Gantt de la hoja de ruta se aplican.
- La aplicación es **transaccional** (todo o nada):
  - si un proyecto falla la validación, no se actualiza ninguna fecha de proyecto.

---

## Comportamiento de proyectos iniciados

Para proyectos ya iniciados en el pasado:
- la fecha de inicio histórica se preserva (`Inicio real`, o respaldo de `Inicio planificado` elegible),
- la programación usa el trabajo restante desde hoy en adelante para calcular la fecha de fin proyectada.

Esto mantiene el contexto del cronograma histórico mientras se recalcula una completitud realista.

---

## Razones comunes de no programabilidad

- **Sin esfuerzo restante**
- **Sin colaboradores**
- **Capacidad de colaborador faltante**
- **Fecha de bloqueo faltante**
- **Dependencia cíclica**
- **Capacidad insuficiente**

Si los proyectos no son programables, verifique las asignaciones de colaboradores, la disponibilidad de colaboradores, los datos de dependencias y el alcance de estados.

---

## Cómo funciona el generador anterior

El generador anterior simula la ejecución del proyecto semana a semana. Cada semana decide qué proyectos reciben trabajo y cuánto esfuerzo quema cada colaborador. La simulación se ejecuta desde la **Fecha de inicio** en adelante hasta que todos los proyectos se completan o se alcanza el límite del horizonte.

### Capacidad

Cada colaborador tiene una capacidad mensual (configurada en **Colaboradores**). El programador la convierte a un valor semanal: `mensual * 12 / 52`.

- El **modo teórico** usa la capacidad configurada directamente.
- El **modo histórico** usa datos reales de seguimiento de tiempo de meses recientes como línea base de capacidad.

### Reservas

Los proyectos que **no se recalculan** (cuando **Recalcular proyectos ya programados** está desactivado, o proyectos con bloqueos externos) mantienen sus fechas planificadas existentes. Sus cargas de colaboradores se comprometen previamente en el libro de capacidad antes de que comience la programación de candidatos. Esto significa que los proyectos reservados consumen tiempo de colaborador en las semanas que abarcan, reduciendo la disponibilidad para otros proyectos.

### Dependencias

Un proyecto no puede comenzar hasta que todos sus predecesores de dependencia hayan terminado. Si un predecesor es un candidato en la ejecución actual, el proyecto dependiente espera hasta que pase la fecha de fin calculada del predecesor. Si un predecesor está fuera del conjunto de candidatos (p. ej., excluido o en un estado diferente), se usa su fecha de fin planificada/real conocida.

### Clasificación de proyectos

Cada semana, los proyectos listos (no bloqueados, no completados) se ordenan para determinar la prioridad de programación. La clasificación depende del **Modo de optimización**.

El modo **Enfocado en prioridad** clasifica por **prioridad efectiva** (mayor primero):

- **Proyectos iniciados** (ya recibieron trabajo en una semana anterior): prioridad efectiva = `min(100, puntuaciónPrioridad + 5 * semanasDesdeInicio)`. Un proyecto iniciado gana 5 puntos de prioridad por semana de trabajo activo, hasta un máximo de 100. Esto asegura que los proyectos en curso suban constantemente en prioridad para que se terminen.
- **Proyectos en espera** (listos pero aún no iniciados): prioridad efectiva = `min(90, puntuaciónPrioridad + semanasEsperando)`. Cada semana que un proyecto listo espera sin recibir trabajo, gana 1 punto de prioridad, hasta 90. Esto previene el agotamiento indefinido pero un proyecto en espera nunca puede superar a un proyecto iniciado con prioridad moderada.
- **Otros proyectos** (aún no listos): usan su `puntuaciónPrioridad` bruta tal cual.

El modo **Enfocado en completitud** clasifica por **semanas de cuello de botella** (menor primero), luego `puntuaciónPrioridad` bruta (mayor primero). Las semanas de cuello de botella estiman cuántas semanas tomaría un proyecto si fuera el único proyecto programado, basándose en su colaborador más restringido. Este modo prioriza proyectos rápidos de completar.

**Desempates** (ambos modos): profundidad de dependencia descendente (los proyectos que bloquean más trabajo descendente van primero), luego ID de proyecto lexicográfico para determinismo.

### Regla de continuidad

Antes de considerar nuevos inicios de proyecto cada semana, el programador preasigna colaboradores a sus **proyectos en curso**. Un colaborador está "continuando" un proyecto si:

- El proyecto ya ha comenzado (recibió trabajo en una semana anterior).
- El proyecto está listo (no bloqueado por una dependencia).
- El colaborador tiene esfuerzo restante en él.
- El colaborador ya ha trabajado en él previamente.

Los proyectos en curso se procesan en orden de clasificación (mayor prioridad primero). Cada continuación preasignada consume una ranura de paralelización para ese colaborador.

**Efecto**: con **Límite de paralelismo = 1**, un colaborador trabajando en un proyecto debe terminarlo (o esperar a que se desbloquee) antes de iniciar algo nuevo. Con límites más altos, el trabajo en curso llena ranuras primero y las ranuras restantes quedan disponibles para nuevos proyectos.

La regla de continuidad se aplica a los dos valores del trabajo en equipo, pero la verificación de viabilidad difiere:

- **Juntos**: todos los colaboradores que continúan en un proyecto deben tener ranuras libres para que el proyecto sea preseleccionado como un todo.
- **Cada uno por su cuenta**: cada colaborador que continúa es preseleccionado individualmente si tiene una ranura libre.

### Trabajo en equipo { #teamwork }

El ajuste **Trabajo en equipo** de cada proyecto, en su pestaña **Esfuerzo**, controla cómo el programador selecciona el proyecto y distribuye su trabajo cada semana.

#### Juntos (predeterminado)

Todos los colaboradores asignados a un proyecto deben tener una ranura de paralelización libre **y** capacidad disponible para que el proyecto sea seleccionado. Si incluso un colaborador está totalmente ocupado, todo el proyecto espera.

El trabajo se quema **proporcionalmente**: todos los colaboradores avanzan al ritmo del colaborador más restringido. Si el Colaborador A tiene 4 días disponibles y el Colaborador B tiene 1 día, el proyecto avanza a un ritmo limitado por la disponibilidad del Colaborador B. Esto mantiene a todos los colaboradores sincronizados pero significa que la capacidad disponible de los colaboradores más rápidos queda sin usar en ese proyecto.

Use **Juntos** cuando los proyectos genuinamente requieren que todos los miembros del equipo trabajen al mismo paso (p. ej., fases de desarrollo estrechamente acopladas, talleres o entregables conjuntos).

#### Cada uno por su cuenta

Un proyecto se selecciona si **cualquier** colaborador tiene una ranura de paralelización libre y capacidad disponible. Los colaboradores trabajan **independientemente**: cada uno quema esfuerzo a su propio ritmo, hasta su capacidad semanal disponible. Un proyecto puede avanzar incluso si algunos de sus colaboradores están ocupados con otro trabajo.

Este modo incluye una **protección de inicio mínimo** para nuevos proyectos: un proyecto solo comienza si la quema total esperada entre todos los colaboradores viables es al menos 0.5 días esa semana. Esto previene fechas de inicio optimistamente tempranas por quemas de goteo mínimas. La protección no se aplica a continuaciones (los proyectos ya iniciados siguen adelante vía la regla de continuidad independientemente de la capacidad semanal).

Use **Cada uno por su cuenta** cuando los colaboradores pueden trabajar en sus porciones independientemente, lo cual es típico para la mayoría de proyectos IT donde diferentes miembros del equipo manejan tareas separadas.

### Límite de paralelización

El **Límite de paralelismo** controla cuántos proyectos candidatos puede trabajar simultáneamente un solo colaborador en una semana dada. Las reservas (proyectos precomprometidos) también consumen ranuras.

Con un límite de 1, cada colaborador trabaja en como máximo un proyecto candidato por semana. Con un límite de 2 o 3, los colaboradores pueden dividir su tiempo entre múltiples proyectos.

### Penalización por cambio de contexto

Cuando un colaborador trabaja en más de un proyecto candidato en la misma semana (concurrencia > umbral de tolerancia), su capacidad efectiva se reduce por el porcentaje de **Penalización por cambio de contexto** por cada proyecto adicional más allá del conteo de tolerancia.

- **Penalización por cambio de contexto**: el porcentaje de capacidad perdida por proyecto concurrente adicional (predeterminado 10%).
- **Tolerancia de cambio de contexto**: el número de proyectos concurrentes antes de que la penalización entre en efecto (predeterminado 1).

Por ejemplo, con penalización del 10% y tolerancia de 1: trabajar en 2 proyectos cuesta 10% de capacidad, 3 proyectos cuesta 20%.

### Análisis de sensibilidad (cuellos de botella)

Después de la ejecución principal de programación, el programador re-ejecuta la simulación múltiples veces, cada vez dando a un colaborador +20% de capacidad mensual extra. La diferencia entre la fecha de fin de la hoja de ruta original y la fecha de fin de cada variante mide el **impacto en el cronograma** de ese colaborador. Los colaboradores se clasifican por este impacto en la pestaña **Cuellos de botella**.

Esto ayuda a identificar qué colaboradores son las mayores restricciones de programación. Añadir capacidad a colaboradores de alto impacto (mediante contratación, reasignación o reducción de carga de trabajo) mejoraría más el cronograma general del portafolio.
