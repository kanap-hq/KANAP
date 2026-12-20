# Planificación del portafolio

La hoja de ruta muestra cuándo pueden terminar los proyectos según el esfuerzo restante y la disponibilidad de las personas. Use **Simulación** para probar otro orden o cambiar la configuración. El **Cronograma** permite mover las fechas a mano.

## Primeros pasos

Navegue a **Portafolio > Planificación**.

**Permisos**:
- Necesita `portfolio_planning:reader` y `portfolio_projects:reader` para abrir la página, la hoja de ruta y el cronograma. Con la planificación sola, la página indica qué derecho falta y no muestra nada más.
- Con `portfolio_reports:reader`, la hoja de ruta nombra a las personas: la carga de cada persona, el recurso crítico de cada proyecto, el panel de una persona. Sin él, la carga se muestra por equipo, incluso para un equipo de una sola persona.
- Si solo consulta los proyectos en los que participa, la hoja de ruta muestra los demás proyectos como **Proyecto que usted no puede consultar**: sus fechas y su carga siguen contando, pero su nombre, su referencia y su prioridad permanecen ocultos. `portfolio_reports:reader` levanta esa máscara, ya que los informes ya nombran cada proyecto.
- Para mover fechas en el cronograma se requiere `portfolio_projects:contributor`.
- Necesita `portfolio_projects:member` para cambiar el trabajo en equipo de un proyecto.
- Quien pueda abrir la hoja de ruta puede iniciar una simulación. Para validarla necesita tanto `portfolio_planning:admin` como `portfolio_projects:member`.

Si no ve Planificación en el menú, solicite a su administrador que le otorgue el acceso requerido.

---

## Vistas de planificación

Use el selector en la parte superior de la página:
- **Hoja de ruta** (por defecto): la hoja de ruta calculada, sus indicadores y sus paneles
- **Cronograma**: planificación manual de fechas en el diagrama Gantt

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

Seleccione un proyecto e introduzca una fecha en **Probar una fecha límite**. Compruebe qué proyectos se retrasan. Puede probar una fecha a la vez. **Borrar fecha** recupera la fecha límite del proyecto y conserva los demás parámetros de la simulación.

Elija **Copiar enlace** para volver a abrir la simulación con la misma cuenta. Reincorpore primero los proyectos que haya quitado. El enlace funciona mientras sus permisos lo permitan y se mantengan la semana, la versión y el resultado del cálculo.

**Volver a las fechas previstas** descarta la simulación. Para conservar el plan, vuelva a incluir todos los proyectos retirados, elija **Validar** y confirme. Se actualizan las fechas previstas de todo el portafolio. La simulación pasa a ser la versión vigente de la hoja de ruta. Cuando vuelva a abrirla, el cálculo usará el orden de los proyectos y los tres parámetros de la simulación. Los proyectos ya iniciados conservan su inicio previsto, salvo si es posterior al fin propuesto. Los proyectos sin inicio calculado conservan sus fechas. Si se calcula un inicio pero no un fin, la validación borra la fecha de fin prevista.

Si ha cambiado la semana, la versión o las fechas calculadas, repita la simulación y revise el resultado antes de validar.

En un solo mensaje puede pedir a Kad que simule una variante y la presente para su aprobación. También puede pegar un enlace personal o responder directamente a una simulación de Kad. En la conversación o en el panel de aprobación, seleccione **Abrir la simulación** para revisar el orden, la configuración y las fechas propuestas en una pestaña nueva. Si rechaza la propuesta, Kad no guarda ninguna versión y las fechas de los proyectos no cambian. Una solicitud simulada, un plazo de prueba o un proyecto retirado impiden la validación. Cambiar el plazo de un proyecto requiere una aprobación aparte.

### Simular una solicitud

Elija **Simular una solicitud** y busque por nombre o referencia. También puede usar el icono de la hoja de ruta en la solicitud. Necesita permiso de lectura sobre esa solicitud. Quedan excluidas las solicitudes convertidas o rechazadas.

La solicitud se incorpora según su puntuación de prioridad, con sus responsables, equipo y dependencias de proyectos. El esfuerzo corresponde al punto medio de cada intervalo o a 1,5 veces el umbral si el intervalo es abierto. Por ejemplo, una estimación de 10 a 20 días da 15 días. La fecha objetivo de entrega permite comprobar la semana de entrega sin cambiar la prioridad.

En **Esfuerzo de la solicitud**, revise los días de TI y negocio. Si puede leer los informes de cartera, añada o quite colaboradores y ajuste sus porcentajes. El resto se reparte entre los demás colaboradores. **Repartir a partes iguales** elimina el reparto manual. **Restablecer** recupera los valores de la solicitud.

Elija **Añadir a la simulación** aunque falte un equipo. Si un equipo tiene días sin asignar, se puede planificar el trabajo del otro. La fecha de fin queda pendiente. Si no hay colaboradores, la solicitud aparece en **Por completar**. Los días de negocio solo afectan a las fechas cuando la hoja de ruta los tiene en cuenta.

Use **Ajustar el esfuerzo** para revisar la simulación. La solicitud se mantiene sin cambios. Elija **Retirar la solicitud** antes de validar el plan. La simulación no crea ningún proyecto.

### El tablero

Los proyectos se listan por puesto, con su prioridad y el desvío entre el fin calculado y el fin planificado. Cada barra muestra las semanas de trabajo, las semanas en que un proyecto está aplazado o en pausa (trazo fino), las fechas planificadas (una línea bajo la barra) y la fecha límite (un rombo, relleno cuando se incumple). Las barras rayadas marcan un proyecto con retraso. Bajo los proyectos, la banda de carga muestra la carga de cada equipo sobre su capacidad por semana, y la de cada persona cuando usted consulta los informes del portafolio. Cambie entre **Semanas** y **Meses** con el selector de escala.

**Prioridad por fecha límite**. Si un proyecto corre el riesgo de incumplir su fecha límite en su puesto habitual, el planificador le asigna tiempo con prioridad. Su puesto se mantiene. Si el tiempo disponible es insuficiente, el diagrama muestra el retraso restante.

### Consultar las versiones guardadas

Tras la primera validación, abre **Versiones** en la hoja de ruta. Elige una versión para consultar el orden, los parámetros y las fechas guardadas de los proyectos que aún puedes consultar. **Antes de la primera validación** muestra las fechas previstas originales. Un guion indica que la versión no guardó ninguna fecha para ese proyecto.

**Finales aplazados** muestra los proyectos cuya fecha de fin prevista hoy es posterior a la guardada. Ambas fechas deben estar disponibles. El filtro solo afecta a la tabla.

**Simular desde esta versión** recupera el orden completo y los parámetros con los proyectos y la disponibilidad actuales. Revisa las nuevas fechas antes de validar. Kad también puede enumerar las versiones e identificar los proyectos cuya fecha de fin prevista se ha retrasado desde la validación.

Pide a Kad que pruebe una fecha límite, adelante un proyecto en el orden, añada una solicitud o cambie un parámetro. Por ejemplo, ¿qué proyectos terminarían más tarde con un solo proyecto por persona a la vez? Kad compara dos simulaciones de la misma semana. Abre el enlace personal para revisar el resultado. La simulación no guarda fechas.

### Paneles laterales

Haga clic en un proyecto, una persona o el indicador **Por completar** para abrir el panel de propiedades a la derecha de la página, como en la página de un registro. El tablero ocupa el ancho restante y sigue en uso: haga clic en otra fila para explicarla. Arrastre el borde del panel para ensancharlo; el ancho se conserva. Cierre el panel con su pestaña, su cruz o con **Esc**.

- **Por qué esta fecha** (un proyecto): puesto, prioridad (**—** cuando el proyecto no tiene), estado, modo de trabajo en equipo, inicio, primera semana de trabajo y fin; su recurso crítico, con los días que le quedan por hacer y sus días por semana; las semanas en que fue aplazado o puesto en pausa, y por qué proyectos; la espera entre el inicio y la primera semana de trabajo; si su fecha límite le da prioridad; su fecha límite, cumplida o incumplida (un proyecto sin fin calculado la incumple), y lo que le falta; su fin planificado, cumplido o con un número de semanas de retraso; los proyectos que espera; y la carga de cada persona en él. El nombre del proyecto lleva al proyecto. Sin los informes del portafolio, el recurso crítico es un equipo.
- **Persona** (con los informes del portafolio): disponibilidad en días por semana, los proyectos en los que trabaja la persona con sus días y la fecha en que termina su trabajo en cada uno, la semana a partir de la cual vuelve a estar libre más de la mitad de su disponibilidad, y cada proyecto del que es el recurso crítico, con los que tienen retraso marcados **(con retraso)**. Los proyectos en los que la persona no trabaja aparecen atenuados en el tablero mientras está seleccionada. Sin los informes del portafolio, una fila de equipo solo se pliega y se despliega.
- **Por completar**: una línea por tipo de carencia, con los proyectos o las personas afectados. Un proyecto sin esfuerzo lleva a su pestaña **Esfuerzo**, un proyecto sin personas asignadas a su equipo, y una disponibilidad con el valor por defecto al colaborador (cuando usted puede abrir los colaboradores). Junto a una persona sin perfil de colaborador, **Crear** abre la página de colaboradores con su diálogo de alta sobre esa persona, si usted puede añadir colaboradores. Los proyectos que usted no puede consultar aparecen como un recuento.

### Abrir la hoja de ruta desde un proyecto o un colaborador

El icono de la hoja de ruta en el encabezado de un proyecto o de un colaborador abre esta página con ese registro seleccionado y su panel abierto. Cuando el proyecto no está en la hoja de ruta, la página lo indica, y el motivo cuando está en pausa o no se ha calculado (sin esfuerzo, por ejemplo).

### Trabajo en equipo { #teamwork }

Cuando trabajan juntos, los colaboradores avanzan a la vez. Cuando trabajan por separado, cada uno empieza su parte en cuanto tiene tiempo.

### Exportar la carga de trabajo

Si puede consultar los informes del portafolio, elija **Exportar la carga de trabajo** junto a la escala de tiempo. Para CSV, elija colaboradores o equipos. Excel incluye ambas hojas y la configuración. Cada lunes encabeza una semana. El porcentaje indica la proporción de días disponibles que se han planificado. Sin capacidad, la celda se deja en blanco. En una simulación, el archivo refleja sus opciones sin guardarlas.

---

## Modo Cronograma

Use el modo Cronograma para ediciones directas de planificación.

### Qué puede hacer
- Ver proyectos, dependencias y hitos opcionales
- Filtrar por una o varias categorías y uno o varios estados
- Elegir ventana de tiempo: 1 mes, 3 meses, 6 meses o 1 año
- Moverse hacia atrás/adelante en el tiempo o restablecer a **Hoy**
- Elija **Exportar como imagen** para obtener un PNG con fecha de todo el período seleccionado. Incluye todos los proyectos filtrados, sus dependencias y los hitos que haya elegido mostrar.
- Arrastrar barras de proyecto para actualizar las fechas planificadas de inicio y fin. Esto requiere `portfolio_projects:contributor`. Con `portfolio_projects:reader`, las barras permanecen en su sitio y un doble clic abre el proyecto.

### Comportamiento de visualización
- El gráfico se centra alrededor de hoy con aproximadamente **25% pasado / 75% futuro** al restablecer al período actual.
- Los hitos se muestran pero no son arrastrables.
