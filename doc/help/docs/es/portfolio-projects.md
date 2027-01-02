# Proyectos del portafolio

Los Proyectos del portafolio son los espacios de trabajo de ejecución para las iniciativas aprobadas. Es donde se planifica la entrega, se hace seguimiento del progreso, se mide la carga de trabajo, se coordinan las tareas y se conecta el conocimiento específico del proyecto con el resto de Kadratis.

Los proyectos suelen provenir de solicitudes aprobadas, pero también pueden crearse directamente como proyectos **Fast-track** o **Legacy** cuando la etapa de solicitud no forma parte del proceso.

Para la secuenciación a nivel de portafolio y el trabajo de hoja de ruta, use [Planificación del portafolio](portfolio-planning.md). El área de Proyectos sirve para ejecutar el trabajo una vez que existe un proyecto.

## Dónde encontrarlo

- Módulo: **Portafolio**
- Ruta: **Portafolio > Proyectos**

## Permisos

- `portfolio_projects:reader`: abrir la lista y ver los espacios de trabajo de proyecto
- `portfolio_projects:contributor`: actualizar el documento gestionado **Propósito**, cambiar las fechas planificadas, registrar tiempo en el proyecto (entradas de gastos generales del proyecto y entradas en tareas del proyecto) y mantener los registros vinculados, los enlaces y los archivos de la pestaña **Relaciones** (las dependencias requieren `portfolio_projects:member`)
- `portfolio_projects:member`: crear proyectos y gestionar datos del proyecto, estado, equipo, relaciones, cronograma, esfuerzo, tareas, evaluación, comentarios y decisiones
- `portfolio_projects:admin`: incluye las capacidades del nivel miembro y también puede importar y exportar, guardar sobrescrituras de prioridad y mantener entradas de tiempo de gastos generales de otros usuarios
- `portfolio_costs:reader`: ver la pestaña [Costes](#costs) de los proyectos que puede abrir
- `portfolio_costs:member`: fijar la parte de las líneas presupuestarias, los miembros que cubren y los costes introducidos en la pestaña **Costes**, y congelar el presupuesto de un proyecto ya iniciado. Vincular y desvincular allí una línea presupuestaria requiere además `budget:reader`
- `portfolio_costs:admin`: además, volver a congelar el presupuesto de un proyecto
- La visualización del conocimiento también requiere acceso a Conocimiento
- Crear o vincular conocimiento independiente también requiere un rol de creación en Conocimiento

Si Proyectos no aparece en la navegación, solicite acceso a un administrador.

## Trabajar con la lista

La lista de proyectos está diseñada para responder rápidamente a dos preguntas: "¿qué debería preocuparme?" y "¿qué se está moviendo?".

**Selector de alcance**

- **Mis proyectos** muestra los proyectos donde está explícitamente involucrado como patrocinador, responsable o colaborador
- **Proyectos de mi equipo** amplía esa vista a proyectos que involucran a miembros de su equipo de portafolio
- **Todos los proyectos** elimina el filtro de involucración
- Si no está asignado a un equipo de portafolio, el alcance de equipo no está disponible
- La lista se abre en **Todos los proyectos**. Su preferencia de alcance se recuerda, de modo que la lista vuelve como la dejó

**Columnas predeterminadas**

| Columna | Qué muestra |
|---------|-------------|
| **#** | Número de referencia (p. ej., PRJ-42). Haga clic para abrir el espacio de trabajo |
| **Nombre del proyecto** | El nombre del proyecto |
| **Prioridad** | Puntuación de prioridad calculada |
| **Estado** | Estado de ejecución actual con un punto de color |
| **Origen** | Solicitud, Fast-track o Legacy |
| **Avance** | Progreso de ejecución como barra |
| **Origen** | Clasificación de origen del portafolio |
| **Categoría** | Categoría del portafolio |
| **Línea** | Línea del portafolio |
| **Empresa** | Clasificación de empresa |
| **Inicio** | Fecha de inicio planificada |
| **Fin** | Fecha de fin planificada. No puede ser anterior al inicio, ni en el proyecto ni en sus fases |
| **Creado** | Fecha de creación |

**Columnas adicionales** (ocultas por defecto):

- **Última modificación**: Cuándo se actualizó por última vez el proyecto

**Comportamiento predeterminado**

- Los proyectos se ordenan por puntuación de prioridad a menos que cambie la ordenación
- Los proyectos en estado **Completado** están ocultos por defecto
- La búsqueda funciona en el contenido de texto
- Los filtros de estado, origen, fuente, categoría, línea y empresa están disponibles directamente en la cuadrícula

**Administración masiva**

- **Nuevo proyecto** está disponible con `portfolio_projects:member`
- **Importar** y **Exportar** están disponibles para los administradores

Abrir un proyecto desde la lista preserva el contexto actual de la lista. El espacio de trabajo del proyecto utiliza el mismo contexto para la navegación **Anterior** y **Siguiente**, de modo que pueda revisar un conjunto filtrado sin perder su lugar.

## Crear un proyecto { #creating-a-project }

La creación directa de proyectos es para trabajo que debe entrar en ejecución sin un registro de solicitud separado.

1. Haga clic en **Nuevo proyecto**. La página del proyecto se abre en **Resumen** con un título vacío en el encabezado. El resto de la página aparece atenuado.
2. Escriba el nombre del proyecto.
3. Pulse Intro o Tab, o haga clic en **Crear**. Kadratis crea el proyecto de inmediato, con el origen **Fast-track**. Su referencia (`PRJ-12`) aparece y se abren todas las pestañas.

Complete después el panel de propiedades y el **Propósito**. El nombre solo se edita en el encabezado. Pulsar Escape en el título, hacer clic en **Cancelar** o salir de la página no crea nada, aunque ya haya escrito un nombre.

Un proyecto creado así puede pasar de **Fast-track** a **Histórico** y viceversa en el panel de propiedades. Un proyecto convertido desde una solicitud conserva el origen **Solicitud** y su vinculación de fuente.

Use **Fast-track** para trabajo que se introduce genuinamente directo en la entrega. Use **Histórico** para trabajo que ya existe fuera del historial normal de captación. Esa distinción afecta a los informes y hace que el análisis posterior del portafolio sea mucho menos confuso.

### Crear o cancelar { #cancelling-a-creation }

Mientras el proyecto se está creando, su encabezado muestra **Crear** y **Cancelar**. Permanecen hasta que salga del proyecto. **Ctrl+S** funciona como el botón mostrado.

- **Crear** funciona como Intro: crea el proyecto y lo deja abierto, con su referencia. Con el título vacío, el título pide uno
- Una vez creado el proyecto, **Crear** pasa a ser **Listo**. **Listo** guarda lo que está escribiendo y le lleva de vuelta al punto de partida: la lista o la pantalla anterior
- **Cancelar** cierra sin conservar nada. En un proyecto ya creado, lo elimina. Si introdujo algo más que el nombre, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin ningún derecho de eliminación
- En cuanto otra persona ha hecho algún cambio o un comentario, o hay otro registro vinculado, **Cancelar** se rechaza: cambie su estado a **Cancelado** en su lugar

**Cancelar** es la única forma de eliminar un proyecto. Una vez que sale del proyecto, este permanece: cambie su estado a **Cancelado** si no sigue adelante. Un proyecto vinculado a una solicitud no se puede eliminar. La referencia de un proyecto cancelado no se reutiliza.

## Modelo mental del espacio de trabajo

El espacio de trabajo del proyecto tiene dos capas:

- El **área de contenido principal** para las pestañas operativas: **Resumen**, **Tareas**, **Cronograma**, **Esfuerzo**, **Costes** (con el derecho Costes del portafolio), **Evaluación**, **Relaciones**, **Conocimiento** e **Historial** (los cambios del proyecto, vea [Historial de los registros](record-history.md))
- Un panel persistente de **Propiedades** en el borde derecho para las propiedades principales, la asignación de equipo y las solicitudes de origen

Abra o cierre el panel de propiedades usando la pestaña vertical en el borde derecho.

Para proyectos existentes, el panel de propiedades se comporta como un panel de propiedades en vivo: los cambios allí se guardan inmediatamente. El contenido de la pestaña principal sigue el flujo habitual de **Guardar** / **Restablecer** cuando esa pestaña contiene cambios en borrador. Si cambia de pestaña o pasa al proyecto anterior o siguiente con cambios sin guardar en el espacio de trabajo, Kadratis pregunta si guardar primero.

## Encabezado y metadatos

El encabezado del espacio de trabajo es una franja de control, no decoración.

- Un chip de referencia copiable **PRJ-...**
- El título del proyecto (haga clic para editar cuando tenga derechos de gestión)
- Una fila de metadatos compacta: **Estado**, **Puntuación**, **Avance**, **Responsable IT**, **Fin planificado** y **Origen** (o la referencia de la solicitud de origen para proyectos de origen-solicitud)
- **Anterior** y **Siguiente** se mueven por el conjunto de resultados de la lista actual, no por todos los proyectos del sistema
- El icono de la hoja de ruta abre **Planificación** con este proyecto seleccionado en la hoja de ruta y su panel «Por qué esta fecha» abierto. Aparece cuando usted puede consultar la planificación y los proyectos, para un proyecto que no está terminado ni cancelado
- **Compartir** envía por correo la URL actual del proyecto con un mensaje opcional
- **Crear** (luego **Listo**) y **Cancelar**, mientras el proyecto se está creando. Consulte [Crear o cancelar](#cancelling-a-creation)

Enviar un enlace no concede acceso. Solo comparte la ubicación. Los permisos permanecen exactamente como estaban antes de enviar el correo.

Cambiar el estado desde la franja de metadatos abre un diálogo de cambio de estado para que la transición pueda registrarse correctamente. Es ahí donde puede registrar el cambio como una decisión formal, capturar el contexto y almacenar la justificación con la transición en lugar de dejarla desaparecer en la memoria de los pasillos.

El flujo de trabajo está intencionalmente controlado:

- **Lista de espera** puede pasar a **Planificado**, **En pausa** o **Cancelado**
- **Planificado** puede pasar a **En curso**, **En pausa** o **Cancelado**
- **En curso** puede pasar a **En pruebas**, **Completado**, **En pausa** o **Cancelado**
- **En pruebas** puede volver a **En curso**, o avanzar a **Completado**, **En pausa** o **Cancelado**
- **En pausa** puede volver a **Lista de espera**, **Planificado** o **En curso**, o ser **Cancelado**
- **Completado** y **Cancelado** son estados terminales

## Panel de propiedades

Trate el panel de propiedades como la tarjeta de identidad persistente del proyecto. Está agrupado en tres secciones.

### Propiedades principales

- Estado
- Origen: **Fast-track** o **Histórico** para un proyecto creado directamente. Un proyecto convertido desde una solicitud conserva el origen **Solicitud**
- Origen, Categoría, Línea
- Empresa, Departamento

Estos campos impulsan los informes, el filtrado y el contexto predeterminado del portafolio. Las elecciones de clasificación son especialmente importantes porque afectan a dónde aparece el proyecto en el análisis cruzado del portafolio.

Las fechas del proyecto están en la pestaña [Cronograma](#timeline), y su **Trabajo en equipo** en la pestaña [Esfuerzo](#effort).

Una línea pertenece a su categoría y un departamento a su empresa, en esta página, en las importaciones y con Kad: una línea indicada sola aporta su categoría, y una línea de otra categoría se rechaza, al igual que un departamento de otra empresa. Cambiar solo la categoría vacía una línea de otra categoría, y cambiar solo la empresa vacía un departamento de otra empresa.

### Equipo

La asignación de equipo vive en el panel para que permanezca disponible mientras trabaja en el cronograma, esfuerzo o tareas.

- **Patrocinador de negocio** / **Patrocinador IT** capturan la responsabilidad ejecutiva
- **Responsable de negocio** / **Responsable IT** identifican el liderazgo del día a día
- **Colaboradores de negocio** / **Colaboradores IT** definen el equipo de trabajo más amplio

Estas asignaciones hacen más que rellenar casillas:

- determinan qué aparece en **Mis proyectos** y **Proyectos de mi equipo**
- alimentan el contexto del proyecto en resumen e informes
- definen quién está disponible para la asignación de esfuerzo en la pestaña **Esfuerzo**

Si los responsables y colaboradores son incorrectos, su planificación de esfuerzo también será incorrecta.

### Solicitudes de origen

Una lista de solo lectura de los registros de solicitud que produjeron el proyecto. Haga clic en una entrada para navegar al espacio de trabajo de la solicitud de origen.

Las mismas solicitudes aparecen también en la pestaña **Relaciones**, junto con las dependencias, las líneas presupuestarias, aplicaciones, activos, tecnologías y procesos de negocio vinculados, y los enlaces y archivos del proyecto.

## Resumen

La pestaña **Resumen** es la cabina del proyecto. Está pensada para responder al estado actual del proyecto en una sola pasada, no para duplicar cada campo en el panel de propiedades.

### Propósito

La sección **Propósito** es un documento gestionado del proyecto, no un campo de notas desechable.

- úselo para el resumen narrativo del proyecto: intención, resultado esperado, límites del alcance y cualquier encuadre que deba viajar con el proyecto
- los cambios en el propósito siguen el flujo de **Guardar** / **Restablecer** del espacio de trabajo
- los colaboradores pueden actualizar el Propósito incluso cuando no pueden gestionar el resto del proyecto

Esta separación es deliberada. Permite que la propiedad narrativa sea más amplia que la administración estructural del proyecto.

El editor de Propósito incluye importación y exportación de documentos:

- **Importar** acepta un archivo `.docx` y lo convierte al formato markdown interno. Si el Propósito ya tiene contenido, Kadratis pide confirmación antes de reemplazarlo.
- **Exportar** le permite descargar el Propósito actual como PDF, DOCX u ODT.

Estas herramientas son útiles cuando un resumen de proyecto se origina en Word o cuando las partes interesadas necesitan una copia con formato fuera de Kadratis.

El documento gestionado de Propósito es diferente de la pestaña **Conocimiento**:

- **Propósito** es el resumen embebido, propiedad del proyecto
- **Conocimiento** es para documentos independientes que pueden necesitar su propio ciclo de vida, reutilización o relaciones

### Actividad

Debajo de Propósito, la pestaña Resumen incluye el flujo de actividad del proyecto: los comentarios para discusión, notas contextuales y decisiones formales.

Los cambios del proyecto están en la pestaña **Historial**: cambios de estado, ediciones de campos, cambios de equipo y relaciones, ediciones del documento Objetivo, y la entrada de creación (quién creó el proyecto y cuándo).

Los usuarios con `portfolio_projects:member` pueden añadir y editar comentarios del proyecto. Los comentarios también pueden registrarse como decisiones formales, con un resultado y un cambio de estado opcional. Use eso cuando la propia discusión cambie el rumbo del proyecto.

Las imágenes pueden incluirse en los comentarios de actividad cuando la evidencia visual sea útil: bocetos de arquitectura, capturas de pantalla o evidencia de revisión.

Use la pestaña **Historial** cuando necesite saber qué cambió. Use los comentarios cuando necesite saber por qué.

## Tareas

La pestaña **Tareas** es la cola de ejecución del proyecto. La insignia de la pestaña muestra el número de tareas del proyecto.

- las tareas creadas aquí se vinculan al proyecto automáticamente
- **Añadir tarea** se ofrece a las personas que crean tareas (`tasks:member`) y contribuyen al proyecto (`portfolio_projects:contributor`). Un Colaborador de negocio solo contribuye a los proyectos en los que participa.
- las tareas también pueden crearse desde una fase del cronograma, lo que las vincula tanto al proyecto como a la fase seleccionada
- los filtros **Estado** y **Fase** admiten cada uno uno o varios valores; **Activas (no completadas)**, al principio de la lista de estados, marca de una vez los cuatro estados no terminados
- la pestaña se abre con todos los estados y todas las fases

Esta pestaña es para gestionar tareas vinculadas al proyecto en contexto, no para reemplazar el espacio de trabajo completo de tareas. Abrir una tarea le lleva a su propio espacio de trabajo, donde continúa el detalle específico de la tarea y el registro de tiempo.

Desde una perspectiva de proyecto, la consecuencia importante es esta: el estado de la tarea y el tiempo de la tarea no están aislados. Retroalimentan a Resumen y Esfuerzo, así que las tareas descuidadas hacen que toda la imagen del proyecto sea menos fiable.

## Cronograma { #timeline }

La pestaña **Cronograma** es donde la estructura de entrega se hace explícita.

### Planificación

La parte superior de la pestaña dibuja las fechas del proyecto en una línea, sobre los meses que abarcan. Una leyenda debajo nombra cada marca.

- La barra muestra el proyecto tal como está. Antes de empezar, va del inicio planificado al fin planificado. Una vez empezado, su parte ya vivida es oscura: del inicio real a hoy, o al fin real cuando el proyecto ha terminado. La parte por venir conserva el color de lo planificado, hasta el fin planificado.
- Después de la **Fecha límite**, la barra aparece rayada y el rombo de la fecha límite se rellena. Pase el cursor por el rombo para ver qué fecha compara la cronología con la fecha límite. La hoja de ruta utiliza el fin que calcula, que puede diferir del fin planificado.
- Una línea fina bajo la barra muestra las fechas previstas al lanzamiento (vea más abajo).
- Un corchete marca la fecha **No antes de**, y una línea vertical marca el día de hoy.

Una fecha sin definir no dibuja nada. Señale una marca para leer sus fechas.

Debajo de la línea, edite **Inicio planificado**, **Fin planificado**, **No antes de** y **Fecha límite**. **No antes de** es el primer día en que el proyecto puede empezar. **Fecha límite** es la fecha en que debe estar terminado. Una fecha «No antes de» posterior a la fecha límite se rechaza. Estos campos requieren `portfolio_projects:member`; las demás personas pueden leerlos.

### Fechas reales y de lanzamiento

La parte inferior de la pestaña muestra estas líneas:

- **Real**: fechas capturadas por eventos de ejecución (cuando el proyecto pasó a En curso y cuando alcanzó Completado). Solo lectura en el espacio de trabajo.
- **Previsto al lanzamiento**: las fechas planificadas tal como estaban cuando el proyecto pasó a **En curso**, con el día de ese paso. La columna **Desviación del fin** compara el fin planificado con este, como `N d de retraso` o `N d de adelanto`.
- **Hoja de ruta**: el inicio y el fin que la hoja de ruta calcula hoy para el proyecto, y en **Desviación del fin** su fin frente al fin planificado. Aparece cuando usted puede consultar la planificación y los proyectos y la hoja de ruta calcula el proyecto. La etiqueta abre la hoja de ruta con el proyecto seleccionado.

Al validar la hoja de ruta, las fases y los hitos conservan sus fechas. Un aviso junto al nombre señala una fecha anterior al inicio previsto del proyecto o posterior a su fin previsto. Un hito sin fecha objetivo toma el fin de la fase vinculada.

### Fases

Los proyectos pueden empezar con una plantilla de fases o un plan de fases totalmente personalizado.

- si aún no existen fases, elija una plantilla y haga clic en **Aplicar plantilla** para crear la estructura inicial
- una vez que existen fases, pueden reordenarse (arrastre el controlador), renombrarse, fecharse y gestionarse en estado
- cada fila de fase incluye una casilla de hito; marcarla crea un hito de finalización de fase para esa fase
- cada fase tiene un atajo para crear una tarea ya vinculada a esa fase y proyecto
- **Añadir fase** añade una nueva fase vacía
- **Reemplazar con plantilla** reconstruye la estructura de fases a partir de una plantilla. Úselo solo cuando realmente quiera decir "empezar de nuevo el modelo de fases"

El modelo de fases afecta a más que el cronograma:

- la fase activa aparece de vuelta en Resumen y la barra de metadatos
- las tareas vinculadas a fases heredan el contexto de entrega inmediatamente
- los hitos de fase proporcionan marcadores de finalización sin crear un esquema de seguimiento separado

### Hitos

Los hitos independientes viven en su propia sección debajo de las fases. Use **+ Añadir hito** para crearlos. Cada hito tiene un nombre, fecha objetivo, estado y (cuando se activa desde una fase) un vínculo a la fase que representa.

Los hitos de finalización de fase siguen a la fase a la que están adjuntos. Los hitos independientes son para puntos de control que deben existir fuera de la estructura de fases.

### Vistas de Tabla y Gantt

Encima de la lista de fases, alterne entre las vistas **Tabla** y **Gantt**:

- use la vista **Tabla** cuando esté dando forma a la estructura
- use la vista **Gantt** cuando necesite ver solapamiento, secuenciación y distribución de fechas

Solo las fases con fechas de inicio y fin utilizables aparecen significativamente en el Gantt. Si las fechas son vagas, el gráfico será igualmente vago. En la vista Gantt, puede arrastrar las barras de fase para ajustar las fechas de inicio/fin (con permiso de gestión).

## Esfuerzo { #effort }

La pestaña **Esfuerzo** combina el progreso de ejecución, la planificación de carga de trabajo y el consumo de tiempo real. Esa combinación importa porque un proyecto que reporta 80% de progreso con 20% del esfuerzo consumido no es necesariamente eficiente; puede simplemente estar mal estimado.

### Avance y carga de trabajo

- **Avance** es la señal global de finalización del proyecto
- **Consumo de carga de trabajo** compara el esfuerzo real con el esfuerzo planificado

Mantenga estos dos números alineados con la realidad. Si el progreso avanza sin esfuerzo correspondiente, o el esfuerzo se acumula sin movimiento de entrega, la discrepancia generalmente le está diciendo algo importante sobre el alcance, la estimación o la disciplina de informes.

### Esfuerzo estimado y asignaciones

La pestaña **Esfuerzo** separa el esfuerzo estimado en:

- **Esfuerzo IT**
- **Esfuerzo de negocio**

Cada lado puede asignarse entre el responsable y los colaboradores relevantes. Las asignaciones dependen del equipo configurado en el panel de propiedades, así que los cambios de equipo también tienen consecuencias de planificación aquí.

**Trabajo en equipo**, encima de la asignación, indica cómo se reparten el trabajo los colaboradores: con **Juntos**, el valor por defecto de un proyecto nuevo, trabajan en él al mismo tiempo; con **Cada uno por su cuenta**, cada uno trabaja en su parte cuando está disponible. La hoja de ruta respeta esta opción (consulte [Planificación del portafolio](portfolio-planning.md#teamwork)). Requiere `portfolio_projects:member`.

### Esfuerzo real y registro de tiempo

El esfuerzo real se calcula a partir de dos fuentes:

- **Gastos generales del proyecto**: tiempo registrado directamente en el proyecto
- **Tiempo de tareas**: tiempo registrado desde las tareas del proyecto

El registro de tiempo fusiona ambos en una sola vista e identifica la fuente para cada entrada. Esto es intencional: el esfuerzo del proyecto debe entenderse como toda la huella de entrega, no como una pelea entre "trabajo de proyecto" y "trabajo de tareas".

Consecuencias importantes:

- el tiempo de tareas contribuye al esfuerzo real del proyecto automáticamente
- el tiempo de tareas es visible aquí pero debe corregirse en el espacio de trabajo de la tarea
- las entradas de gastos generales del proyecto se mantienen desde la pestaña Esfuerzo
- los colaboradores pueden mantener sus propias entradas de gastos generales del proyecto
- los administradores pueden mantener entradas de gastos generales del proyecto entre usuarios

### Esfuerzo de línea base

Cuando el proyecto pasa a **En curso**, Kadratis captura los valores de esfuerzo de línea base. Los cambios posteriores se muestran como variación contra esa línea base, lo cual es útil para distinguir las actualizaciones normales de entrega del aumento silencioso del alcance.

## Costes { #costs }

La pestaña **Costes** muestra lo que cuesta el proyecto, en la moneda de reporting. Aparece para las personas con el derecho **Costes del portafolio** (vea [Roles](roles.md)). El coste tiene tres fuentes: el tiempo del equipo, las líneas presupuestarias vinculadas al proyecto y los costes introducidos a mano. Tres importes, por ejercicio fiscal:

- **Estimación**: el esfuerzo estimado al coste diario de cada persona, más la parte de las líneas presupuestarias y los costes introducidos
- **Realizado**: el tiempo registrado en el proyecto y sus tareas, por el coste diario de quien lo registró. Ocho horas cuentan como un día. Las compras no se siguen: las líneas presupuestarias y los costes introducidos no suman nada aquí
- **Coste final previsto**: el coste del tiempo una vez hecho el trabajo, más la parte de las líneas presupuestarias y los costes introducidos. El tiempo registrado consume primero la estimación: el coste final previsto del tiempo de una persona solo supera su estimación cuando su tiempo registrado la supera

El [presupuesto y la desviación](#cost-budget) de la parte superior abarcan todo el proyecto. Elija un ejercicio para filtrar la tabla. **Todo el proyecto** reúne todos los ejercicios.

Los importes se calculan cada vez que se abre la pestaña. Cambie un coste diario o revise una línea presupuestaria y los importes lo siguen, años anteriores incluidos.

### El presupuesto y la desviación { #cost-budget }

El presupuesto se congela la primera vez que el proyecto pasa a **En curso**, al mismo tiempo que el esfuerzo de línea base. Guarda la estimación de ese día: el tiempo, las líneas presupuestarias con su parte y los costes introducidos. Un nuevo coste diario o una línea revisada mueven después el coste final previsto, y el presupuesto se mantiene. El icono de información junto al presupuesto indica la fecha, quién lo congeló y cómo:


- **Congelado al pasar por primera vez a En curso**: por el cambio de estado
- **Congelado manualmente**: un proyecto ya iniciado no tenía presupuesto
- **Congelado de nuevo**: un administrador de los costes lo sustituyó

Un proyecto sin presupuesto lo congela en su próximo paso a **En curso**, sea cual sea su estado anterior. Un proyecto con presupuesto lo conserva en todos los cambios de estado posteriores. Si tiene acceso a los costes, la confirmación indica cuándo la estimación actual pasará a ser el presupuesto y avisa si hay días estimados que contarán como cero.

En la vista detallada, despliegue **Días no valorados** para conocer los motivos y acceder, según sus permisos, a la ficha o al reparto del esfuerzo. Si no hay líneas presupuestarias activas en su ámbito, puede crear una en otra pestaña si tiene permiso. Queda vinculada al proyecto.

Mientras el presupuesto no esté congelado, la banda muestra la estimación de hoy seguida de **(no congelado)**, y ninguna desviación. El icono de información junto a ella indica por qué: el proyecto aún no ha pasado a **En curso**, ya estaba iniciado antes de que el presupuesto pudiera congelarse (por ejemplo, un proyecto importado en curso) o terminó sin presupuesto. Con el nivel **Miembro** en Costes del portafolio, **Congelar el presupuesto** congela la estimación de hoy. No se pierde nada, así que no se pide confirmación. El botón aparece en un proyecto en curso, en pruebas o en pausa.

Con el nivel **Administrador**, la flecha junto al presupuesto lo vuelve a congelar, tras una breve confirmación, en los mismos estados. El nuevo presupuesto sustituye al anterior, que se queda en el **Historial**. Las fechas y el esfuerzo de línea base no cambian.

Un icono de advertencia junto al presupuesto indica que no pudo contarlo todo el día en que se congeló: una línea presupuestaria sin tipo de cambio, o días estimados sin coste diario, contaron como 0. Su información emergente indica cuál. Vuelva a congelar el presupuesto cuando el tipo de cambio o el coste diario estén definidos.

La **Desviación del presupuesto** compara el coste final previsto con el presupuesto congelado. Seleccione el importe para ver las causas. Cada fila compara un coste con su presupuesto inicial.

- una línea presupuestaria, por su referencia y su nombre
- un coste introducido, por su etiqueta
- el tiempo de un tipo de contrato, o de cada persona a partir del nivel **Lector detallado**. El nivel **Lector** nunca ve a una persona
- las líneas fuera de su acceso, reunidas en una sola causa con su número
- una persona eliminada después aparece como **Persona eliminada**

Una causa marcada como **nuevo** no estaba en el presupuesto; una marcada como **retirado** ya no está en el coste. Las causas suman la desviación. La lista muestra cada una con su presupuesto, su coste final previsto y su importe con signo, de mayor a menor.

**Otras desviaciones** agrupa los aumentos y las reducciones inferiores al 0,1 % del presupuesto congelado de cada partida. Las partidas nuevas y las de presupuesto cero se muestran por separado. Despliegue el grupo para ver los importes individuales en lugar de la suma.

El presupuesto conserva la moneda de reporting del día en que se congeló. Si su organización cambia después de moneda de reporting, el presupuesto se muestra en su propia moneda y un aviso ocupa el lugar de la desviación: nunca se comparan dos monedas. Vuelva a congelar el presupuesto para comparar en la nueva moneda.

Una solicitud no tiene presupuesto: su pestaña **Costes** muestra solo la estimación.

### El resumen

**Equipo** agrupa los costes por tipo de contrato para los lectores. A partir del nivel Lector detallado aparece una fila por persona. Despliegue su nombre para ver los días previstos y registrados, la tarifa diaria y el saldo de cada contrato individual tras descontar el tiempo.

**Otros gastos** reúne los costes introducidos y las líneas presupuestarias sin asignación individual visible. El saldo de un contrato compartido se cuenta una sola vez. Las líneas fuera de su acceso aparecen como un importe global.

El coste diario de una persona es el que figura en su perfil de colaborador o, si no tiene, el de su tipo de contrato (vea [Configuración del portafolio](portfolio-settings.md#daily-cost)). Para el tiempo registrado de un miembro cubierto, el precio de la línea elegida en su lista **Tarifa** va primero (vea [Miembros cubiertos por una línea](#miembros-cubiertos-por-una-linea)). La estimación se reparte por igual entre las fechas previstas, desde el inicio previsto hasta el fin previsto. Lo que queda de la estimación una vez contado el tiempo registrado se reparte desde hoy (o desde el inicio previsto, si es posterior) hasta el fin previsto.

### Líneas presupuestarias

Seleccione una referencia en **Origen** para ver la parte del proyecto, el tiempo descontado y el importe contabilizado por ejercicio. La deducción puede incluir tiempo de otro ejercicio. Si tiene acceso al presupuesto, también puede ver el proveedor y abrir la línea presupuestaria.

La columna leída se elige en [Columnas presupuestarias](budget-operations.md#columnas-presupuestarias). Por defecto es la columna por defecto del presupuesto, y sigue a esa columna cuando cambia. Los importes están en la moneda de reporting. Un icono de advertencia señala un año sin tipo de cambio para la moneda de la línea: ese importe no se cuenta.

Una línea cuenta entera mientras no se introduzca una parte, y los años anteriores a la primera parte siguen enteros. La parte se introduce por año, en porcentaje o en importe, y ambos se muestran juntos: escribir uno calcula el otro. Se conserva el último valor que usted escribió:

- **Un porcentaje** sigue a la línea: revise la línea y el coste del proyecto cambia con ella. También cuenta para los años siguientes que no tienen su propia parte
- **Un importe** queda fijo, pase lo que pase con la línea. Solo cambia su año: los años siguientes conservan el porcentaje que tenían

Un año sin parte toma el último porcentaje introducido para un año anterior. Por ejemplo, con un 5 % para 2026 y nada para 2027, el proyecto cuenta también el 5 % de la línea en 2027. La ventana de la parte muestra este porcentaje en gris, y el icono de información junto al año indica de qué año viene. Si después introduce un importe para 2026 o para 2027, los demás años conservan su 5 %.

Vacíe el campo para tomar de nuevo ese porcentaje anterior. Para contar la línea entera a partir de un año, introduzca 100 %. Un año en el que la línea no tiene importe cuenta cero, incluso con una parte en importe.

Una línea que nombra el proyecto en el archivo de presupuesto cuenta entera. Un icono de información lo indica, y su parte no se puede cambiar aquí: cambie el archivo de presupuesto.

Con el nivel **Miembro** en Costes del portafolio y una lectura del presupuesto, **Vincular una línea presupuestaria** añade una línea que usted puede leer en el presupuesto, y la cruz de una fila la quita. Es el mismo vínculo que en la pestaña **Relaciones**, que muestra el cambio al instante.

### Miembros cubiertos por una línea

Un contratista externo a menudo se paga mediante una línea presupuestaria, mientras registra tiempo en el proyecto. Para no contar a esa persona dos veces, marque en la ventana de la parte las personas que cubre una línea. La ventana lista cada persona del equipo del proyecto (los responsables y los miembros del equipo), con su tipo de contrato.

Para una persona cubierta:

- cuando tiene un coste diario para el ejercicio, su tiempo se valora en su propia fila de tiempo como el de cualquier otra persona (estimación, realizado y coste final previsto), y la línea presupuestaria solo cuenta el resto de su parte: su parte menos la estimación de la persona, nunca por debajo de cero. Lo que un ejercicio de la línea no puede descontar se descuenta de sus otros ejercicios, empezando por el más cercano. La tabla **Líneas presupuestarias** sigue mostrando la parte entera
- sin coste diario para el ejercicio, su estimación y su trabajo restante no suman nada: la línea cuenta en su lugar, y su tiempo registrado se queda en el realizado
- cuando varias líneas cubren a la misma persona, su tiempo se descuenta de una sola: la línea de su tarifa elegida o, si no, la primera línea vinculada

En la ventana de la parte, cada miembro cubierto recibe también una lista **Tarifa**. Conserve el coste de su perfil de colaborador, o elija una línea de cantidad y precio de la línea presupuestaria con precio por día (vea [Cantidad y precio](budget-lines.md#cantidad-y-precio)). Su tiempo registrado se valora entonces al precio de esa línea, para cada ejercicio. Si esa línea no se encuentra en un ejercicio, su tiempo toma su propio coste diario, después el de su tipo de contrato, y el aviso junto a su nombre muestra la tarifa aplicada aunque solo haya días previstos en ese ejercicio. Un miembro solo tiene una tarifa elegida por proyecto: otra línea vinculada no puede darle una segunda. Si la línea se encuentra pero su moneda no tiene tipo de cambio para el ejercicio, su tiempo no se valora.

Si una persona deja el equipo, vuelve a aplicarse su propia tarifa diaria.

### Comparar los días financiados con la carga

En **Origen**, abra la línea presupuestaria de una persona. Las diferencias comparan los días previstos y registrados con los presupuestados para el proyecto en cada ejercicio. Un valor positivo indica un exceso. Despliegue **Importes** para ver cuánto añade la línea al coste del proyecto una vez contabilizado el tiempo de la persona.

- **Ajustar la carga** toma los días financiados para todo el proyecto. Si la cobertura es parcial, indique el total de la persona, incluido el trabajo fuera del periodo. Revise su carga y el total del equipo antes de confirmar. El reparto pasa a ser manual. Las demás personas conservan sus días. El próximo cálculo de la hoja de ruta utiliza la nueva carga.
- **Ajustar el presupuesto** cambia la parte del proyecto para un ejercicio. Elija el año y los días previstos o registrados. Revise el importe antes de confirmar. Se necesita una tarifa diaria conocida y saldo suficiente. Se mantienen el contrato, los demás proyectos y los tiempos registrados.

La comparación requiere acceso al proyecto, al detalle de costes y al presupuesto. Cada acción requiere el permiso correspondiente para modificar la carga o los costes.

### Costes introducidos

Use **Añadir** para vincular una línea presupuestaria o introducir un coste. Un coste introducido sirve para lo que no es ni tiempo ni una línea presupuestaria, por ejemplo una formación pagada por otro departamento. Tiene una etiqueta, un valor de la dimensión **Tipo de coste** (cuando su organización la tiene) y un importe por ejercicio fiscal. La ventana ofrece los años del proyecto; un botón con el año siguiente en su nombre, por ejemplo **Añadir 2028**, añade un año más. Un importe vacío deja fuera su año.

### Quién ve y cambia qué

- **Lector**: el resumen, las líneas presupuestarias con su parte, los costes introducidos y los totales. Ninguna persona y ningún coste diario
- **Lector detallado**: además, las personas, sus costes diarios y los miembros que cubre cada línea
- **Miembro**: además cambia las partes, los miembros cubiertos y los costes introducidos, y congela el presupuesto de un proyecto ya iniciado. Vincular y desvincular una línea requiere además una lectura del presupuesto, y solo se ofrecen las líneas que usted puede leer
- **Administrador**: además vuelve a congelar el presupuesto y fija los costes diarios (vea [Configuración del portafolio](portfolio-settings.md#daily-cost))

No necesita ningún derecho sobre el presupuesto para leer las líneas con su parte: la pestaña **Costes** las nombra para cada lector de los costes. Con un acceso a los datos limitado, las líneas fuera de su acceso se quedan en su propia fila, y el total sigue completo. El presupuesto contiene todas las líneas, incluso cuando una persona con acceso a los datos limitado pasa el proyecto a **En curso**, y cada lector lo ve enmascarado de la misma forma.

Los cambios de partes, de miembros cubiertos y de costes introducidos aparecen en la pestaña **Historial**, para las personas que tienen el nivel correspondiente. Cada presupuesto congelado aparece también allí, con la forma en que se congeló y su total. Cuando una solicitud se convierte en proyecto, sus vínculos con sus partes y sus costes introducidos pasan al proyecto. Solo se trasladan los vínculos que puede leer la persona que convierte.

Kad, el asistente, lee estos costes tal como se los muestra la pestaña, y con el nivel **Miembro** fija una parte o añade un coste introducido tras su aprobación (vea [Kad](ai-assistant.md#tool-calls)).

## Evaluación

La pestaña **Evaluación** mantiene la entrega ligada a la priorización.

- para proyectos de origen-solicitud, la solicitud de origen permanece visible como referencia de evaluación
- para proyectos fast-track y legacy, la evaluación se mantiene directamente en el proyecto
- los usuarios con `portfolio_projects:member` pueden revisar o actualizar la evaluación; guardar una sobrescritura de prioridad requiere `portfolio_projects:admin`

La puntuación de prioridad resultante importa fuera de esta pestaña:

- aparece en el encabezado del proyecto
- es visible en la lista
- afecta a cómo se clasifican los proyectos cuando la lista se ordena por prioridad

Si la evaluación se desvía de la realidad de la entrega, las discusiones del portafolio se vuelven más difíciles de lo necesario.

## Relaciones

La pestaña **Relaciones** reúne los vínculos que explican cómo encaja el proyecto en el resto del portafolio: primero las dependencias, después una tabla por tipo de registro vinculado y, por último, los enlaces y archivos. La insignia de la pestaña cuenta las dependencias, los registros vinculados que usted ve, los enlaces web y los archivos.

### Dependencias

Haga seguimiento de las dependencias de entrega con otras solicitudes o proyectos. Use el campo de búsqueda para encontrar y añadir un elemento relacionado; elimine los enlaces que ya no quiera con el icono de eliminar del chip.

Las dependencias son operativas, no cosméticas. Dan forma a cómo deben interpretarse los retrasos y la secuenciación.

### Registros vinculados

Debajo de las dependencias, cada tipo de registro tiene su propia tabla. Haga clic en una fila para abrir el registro.

| Sección | Columnas |
|---|---|
| **Líneas presupuestarias** | Referencia (`BL-4`), nombre, tipo (OPEX o CAPEX), proveedor, importe del año en la columna presupuestaria por defecto. Una fila de total aparece a partir de dos líneas |
| **Aplicaciones** | Referencia (`APP-3`), nombre, ciclo de vida, criticidad de negocio |
| **Activos** | Referencia (`AST-12`), nombre, tipo, entorno, estado |
| **Tecnologías** | Referencia (`TEC-5`), nombre, familia, editor |
| **Procesos de negocio** | Nombre, responsable del proceso. Pase el cursor sobre el nombre de un subproceso para ver su ruta desde lo alto del árbol |
| **Solicitudes de origen** | Referencia (`REQ-2`), nombre, estado. Solo lectura: la conversión de una solicitud en este proyecto escribe este vínculo |

Una sección no aparece si usted no puede leer su módulo: las líneas presupuestarias requieren el presupuesto, las aplicaciones las aplicaciones, los activos y las tecnologías la infraestructura, los procesos de negocio los procesos de negocio, las solicitudes de origen las solicitudes. Un Colaborador de negocio solo ve las aplicaciones y las solicitudes en las que participa. Una línea presupuestaria o un proceso desactivado, o una aplicación o un activo desactivado o retirado, sigue en la lista con el nombre atenuado.

**Añadir y quitar vínculos** (`portfolio_projects:contributor`): **Añadir**, a la derecha de una sección, abre una búsqueda bajo el botón. Escriba un nombre o una referencia y elija un resultado: el vínculo se guarda al instante. Para quitar un vínculo, pase el cursor sobre la fila y haga clic en la cruz al final. No hay confirmación, y quitar un vínculo no elimina nada más. Vincular una tecnología requiere también poder leer la infraestructura. Vincular un proceso de negocio requiere también `business_processes:member`. Los lectores ven las tablas en solo lectura.

Convertir una solicitud en proyecto copia los procesos de negocio de la solicitud en el proyecto. A partir de ahí, las dos listas son independientes: quitar un proceso del proyecto lo deja en la solicitud.

Los vínculos con líneas presupuestarias, aplicaciones, activos y procesos de negocio quedan registrados en la pestaña **Historial** del proyecto.

### Enlaces y archivos

**Enlaces y archivos** cierra la pestaña: los enlaces web del proyecto y sus archivos, una fila cada uno con su nombre, el dominio del enlace o el tamaño del archivo, y la fecha en que se añadió. Haga clic en un enlace para abrirlo en una pestaña nueva, o en un archivo para descargarlo. Con `portfolio_projects:contributor`:

- **Añadir enlace** abre un diálogo para una URL y un nombre opcional; el enlace se guarda al instante. Para cambiar un enlace, pase el cursor sobre su fila y haga clic en el lápiz.
- **Adjuntar archivo** abre el selector de archivos. También puede soltar archivos sobre la sección.
- Para quitar un enlace o un archivo, pase el cursor sobre la fila y haga clic en la cruz. Quitar un enlace muestra un mensaje y ofrece **Deshacer**, que vuelve a crear el enlace. Eliminar un archivo pide una confirmación antes.

## Conocimiento

La pestaña **Conocimiento** conecta el proyecto a documentos independientes de la base de conocimiento. La insignia de la pestaña muestra el conteo de documentos de conocimiento relacionados.

Distingue entre:

- **documentos vinculados**: documentos directamente adjuntos al proyecto
- **documentos relacionados**: documentos descubiertos a través de otras entidades vinculadas como solicitudes de origen, dependencias o elementos conectados

Esta distinción importa:

- los enlaces directos representan documentación que el proyecto explícitamente posee o usa
- los enlaces relacionados proporcionan contexto sin pretender que todo pertenece directamente al proyecto

Dependiendo de sus permisos de Conocimiento, puede:

- crear un nuevo documento en blanco ya vinculado al proyecto
- crear un documento vinculado desde una plantilla
- vincular un documento existente
- desvincular documentos vinculados directamente
- abrir cualquier documento vinculado o relacionado en Conocimiento

Si puede abrir el proyecto pero no tiene derechos de visualización de Conocimiento, Kadratis le dirá que existe conocimiento sin exponer el contenido del documento. Ese es el comportamiento esperado, no una pestaña rota.

## Importación y exportación CSV

**Exportar** e **Importar** están disponibles desde la página de lista para administradores.

### Exportar

El archivo contiene los proyectos que muestra la lista, con sus filtros, su búsqueda y su orden. **Formato**: **CSV** o **Excel (.xlsx)**, elegido en el diálogo y recordado por su navegador. El libro contiene las mismas columnas que el CSV en una hoja, con los números y las fechas como valores que Excel puede ordenar y filtrar. La importación lee los dos; en un libro, lee la primera hoja. Consulte [Archivos CSV y Excel](csv-files.md).

**Columnas**: el archivo empieza por `id` y `reference` (`PRJ-12`), y después las columnas siguen el espacio de trabajo, pestaña por pestaña. La importación ignora `reference`. Cuando varios proyectos tienen el nombre de una fila, la columna `id` elige uno.

Las exportaciones admiten:

- **Exportación completa**
- **Enriquecimiento de datos**
- **Selección personalizada**

Use **Enriquecimiento de datos** cuando desee exportar, ajustar campos seleccionados externamente y volver a importar el resultado en Kadratis con el mínimo drama.

### Importar

Las importaciones están diseñadas para cambios masivos controlados:

- descargue primero una plantilla cuando necesite la estructura correcta, o un ejemplo para ver proyectos de ejemplo y los valores que admite cada columna ([Archivos de ejemplo](csv-files.md#example-files))
- valide antes de importar
- elija si el archivo crea proyectos, los actualiza o ambas cosas
- en un proyecto que el archivo actualiza, una celda vacía conserva el valor guardado, y `-` lo borra, incluido el `purpose`. `-` no puede borrar el origen: la fila se rechaza. Vea [Celdas vacías y `-`](csv-files.md#empty-cells-and-clearing)
- las columnas `deadline`, `not_before` y `scheduling_mode` contienen la fecha límite, la fecha «No antes de» y el trabajo en equipo (`collaborative` para Juntos, `independent` para Cada uno por su cuenta, o el nombre en cualquiera de los cuatro idiomas). Una fila nueva sin trabajo en equipo trabaja Juntos. Una fila cuya fecha «No antes de» es posterior a su fecha límite se rechaza
- una fila nueva sin procedencia se guarda como Histórico. Una fila nueva cuya procedencia es `standard` se rechaza: la procedencia Solicitud proviene de la conversión de una solicitud. Un proyecto que ya tiene esa procedencia la conserva cuando el archivo actualiza la fila

La importación masiva es útil para mantenimiento del portafolio a gran escala, pero no es un atajo a la gobernanza del proyecto. La planificación de fases, las tareas, el conocimiento y el control continuo de entrega siguen perteneciendo al espacio de trabajo.

## Enviar un enlace

Use **Compartir** desde el encabezado del espacio de trabajo para enviar por correo un enlace directo del proyecto a destinatarios internos o externos.

- puede enviarlo a usuarios de la plataforma o a cualquier dirección de correo
- puede incluir un mensaje opcional
- el enlace copiado o enviado por correo apunta directamente al espacio de trabajo del proyecto

De nuevo, enviar un enlace no concede acceso. Solo evita que la gente tenga que buscar el proyecto por sí misma.

## Orientación práctica

- Use el panel de propiedades para datos estructurales que deben permanecer visibles mientras trabaja.
- Use **Resumen** para la narrativa del proyecto, la actividad más reciente y la imagen operativa de alto nivel.
- Use **Cronograma** para definir la estructura de entrega antes de que crezca el volumen de tareas.
- Use **Esfuerzo** regularmente, de lo contrario la variación de esfuerzo llega como una sorpresa aunque los datos ya le estuvieran avisando.
- Use **Conocimiento** para documentación reutilizable o gobernada, no como una segunda copia del resumen del Propósito.
- Use **Importar** en el editor de Propósito cuando un resumen de proyecto ya existe como documento Word, en lugar de reformatearlo a mano.
