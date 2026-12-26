# Conocimiento

El módulo Conocimiento es el espacio de trabajo de documentos de Kadratis para políticas, procedimientos, notas técnicas, material de referencia y la documentación que necesita mantenerse conectada al trabajo real. Combina la escritura de forma libre con funcionalidades de gobernanza como plantillas, propiedad, revisión, historial de versiones y relaciones con aplicaciones, activos, proyectos, solicitudes y tareas.

A diferencia de un recurso compartido de archivos, el módulo Conocimiento no es solo un lugar para almacenar documentos. La decisión de diseño importante es que cada artículo puede clasificarse, revisarse, versionarse, exportarse y vincularse a objetos operativos en toda la plataforma. Eso facilita encontrar el artículo y le da contexto cuando alguien lo abre desde otro espacio de trabajo.

## Dónde encontrarlo

- Módulo: **Conocimiento**
- Permisos:
  - `knowledge:reader` le permite abrir y leer documentos
  - `knowledge:member` le permite crear, editar, comentar, organizar carpetas y gestionar metadatos de documentos
  - `knowledge:admin` añade administración de bibliotecas y movimientos entre bibliotecas

Si puede leer un documento pero no editarlo, el espacio de trabajo permanece disponible en modo de solo lectura.

## Cómo está organizado el módulo Conocimiento

El módulo Conocimiento se construye en torno a cuatro capas de organización: bibliotecas, carpetas, tipos de documento y relaciones.

### Bibliotecas

Las bibliotecas son los contenedores de más alto nivel. Separan poblaciones de documentos que deben gestionarse de forma diferente.

Patrones típicos:
- Use una biblioteca regular para la base de conocimiento operativa de su equipo.
- Use la biblioteca **Plantillas** para documentos iniciales reutilizables.
- Use la biblioteca **Documentos gestionados** para documentos que se originan en otro espacio de trabajo y siguen estando parcialmente controlados allí.

Consecuencias de la elección de la biblioteca:
- Conocimiento se abre en **Todas las bibliotecas**.
- La biblioteca o la carpeta elegida en el árbol de la izquierda determina qué documentos ve y dónde se crean los documentos nuevos.
- En una biblioteca normal, los documentos se comportan como artículos de conocimiento estándar.
- En **Plantillas**, los documentos publicados se convierten en puntos de partida reutilizables para nuevos artículos y se agrupan por tipo de documento en el selector de plantillas.
- En **Documentos gestionados**, los artículos pueden seguir siendo legibles y editables, pero algunos metadatos están controlados por el espacio de trabajo de origen en lugar de desde el propio módulo Conocimiento.

Cualquier persona con `knowledge:member` puede crear una biblioteca con **Nueva biblioteca**, el icono + situado encima del árbol, y pasa a ser su responsable. **Gestionar biblioteca**, el icono en la fila de la biblioteca, abre su configuración: nombre, responsable, acceso y eliminación. Está disponible para el responsable de la biblioteca y para los administradores. Las bibliotecas integradas no lo tienen.

La biblioteca predeterminada (la primera del árbol) no se puede eliminar. Tampoco una biblioteca integrada, ni la última biblioteca que usted puede usar: cree antes otra.

### Bibliotecas restringidas

Por defecto, cada biblioteca está abierta a cualquier persona con el permiso `knowledge`. Un administrador de biblioteca puede cambiar una biblioteca a acceso **Restringido** desde el diálogo de configuración de la biblioteca. Las bibliotecas restringidas se marcan con un pequeño icono de candado junto a su nombre en el árbol.

En una biblioteca restringida:

- Solo el responsable de la biblioteca, las personas listadas como **Lectores** y las personas listadas como **Escritores** pueden ver la biblioteca y sus documentos.
- Los lectores pueden abrir y leer artículos dentro de la biblioteca pero no pueden editarlos.
- Los escritores pueden leer y editar artículos. Los escritores también necesitan el permiso estándar `knowledge:member` para realmente crear o modificar documentos.
- El responsable siempre puede leer y gestionar la biblioteca.
- Cambiar de **Restringido** de vuelta a **Predeterminado** borra las listas de lectores y escritores. El diálogo pide confirmación antes de descartar la membresía.

Use bibliotecas restringidas para contenido sensible (procedimientos de seguridad, documentos de RRHH, material ejecutivo) donde desee un control de acceso de grano fino dentro del módulo Conocimiento en lugar de depender solo de roles globales.

Las bibliotecas restringidas también limitan lo que un agente de IA puede leer. Cuando un administrador restringe un agente a un conjunto de bibliotecas elegido en su configuración **Fuentes de conocimiento y web**, esa elección se combina con las bibliotecas que el administrador que lo configura ya puede leer: un agente nunca ve más que la persona que lo configuró. Una biblioteca restringida a la que el administrador no puede acceder también permanece invisible para el agente.

### Carpetas

Las carpetas organizan documentos dentro de una biblioteca. No son cosméticas: dan forma a cómo los usuarios navegan por la biblioteca y cómo los equipos mantienen una estructura compartida a lo largo del tiempo.

Comportamiento importante:
- Las carpetas existen dentro de una biblioteca. No se comparten entre bibliotecas.
- Al elegir una carpeta, se muestran sus documentos y los de sus subcarpetas.
- Los iconos de la fila de una carpeta del árbol permiten crear una subcarpeta, renombrar la carpeta o eliminarla. El de la fila de una biblioteca crea una carpeta en su nivel superior. Aparecen en la fila elegida y en la fila que señala con el ratón, en las bibliotecas donde usted puede escribir.
- Las carpetas pueden anidarse para crear una estructura de navegación.
- Eliminar una carpeta no elimina sus documentos. En su lugar, los documentos vuelven a **Sin clasificar**.
- Una carpeta con subcarpetas no se puede eliminar: Kadratis lo indica antes de pedirle confirmación. Mueva o elimine primero sus subcarpetas.

Use carpetas para áreas temáticas estables, no para estados de flujo de trabajo temporales. El estado y el flujo de trabajo ya existen para eso.

### Filtros de alcance

El filtro de alcance de nivel superior cambia qué documentos se listan:

- **Mis documentos** se centra en los documentos que usted posee.
- **Documentos de mi equipo** se centra en los documentos que posee su equipo.
- **Todos los documentos** elimina el alcance de propiedad y muestra la población completa que tiene permitido ver.

Si no está asignado a un equipo, el alcance de equipo no está disponible. La página se abre en **Todos los documentos**, y su última elección de alcance se recuerda, lo cual es conveniente cuando coincide con su modo de trabajo normal y ligeramente confuso cuando olvida que lo cambió ayer.

### Plantillas y tipos de documento

Las plantillas son documentos ordinarios de la base de conocimiento almacenados en la biblioteca **Plantillas** y publicados para su reutilización. Crear un documento a partir de una plantilla copia el contenido publicado de la plantilla en un nuevo artículo y conserva la referencia a la plantilla.

Los tipos de documento importan porque:
- clasifican el artículo para filtrado e informes
- agrupan plantillas en el selector de creación
- ayudan a los lectores a entender qué tipo de documento están abriendo

Un comportamiento sutil pero importante: si un documento se creó a partir de una plantilla y luego cambia su tipo de documento a otro distinto, el vínculo a la plantilla se borra. Eso evita que el artículo finja seguir una plantilla que ya no coincide con él.

Los administradores abren **Gestionar tipos**, el icono en la fila de la biblioteca **Plantillas** del árbol, para cambiar los tipos de documento. Cada cambio se guarda solo, y la parte inferior del diálogo indica cuándo está guardado.

- **Añadir un tipo** añade una fila al final, con el cursor en su nombre. El tipo se crea en cuanto se guarda su nombre; una fila que se deja vacía nunca se crea. Se rechaza un nombre que ya tiene otro tipo.
- El nombre, la descripción y el orden se guardan cuando sale del campo, o un momento después de que deje de escribir. **Dejar de proponer** se guarda al instante: el tipo se mantiene en los documentos que lo tienen y ya no se propone para los nuevos.
- Un tipo integrado conserva su nombre, mostrado con **Integrado**; su descripción y su orden siguen pudiendo cambiarse. Los tipos integrados siempre se proponen, porque Kadratis los usa por sí mismo. El tipo predeterminado lleva la marca **Predeterminado**.
- El icono de eliminar quita sin preguntar un tipo que ningún documento usa. Un tipo que usan documentos no puede eliminarse: Kadratis indica cuántos documentos lo usan y ofrece dejar de proponerlo en su lugar. Los tipos integrados no tienen icono de eliminar.
- **Cerrar** o Escape envía primero lo que aún está en espera. Cuando un cambio se rechaza en ese momento, el diálogo sigue abierto, el campo vuelve a mostrar su valor guardado y el motivo aparece debajo. Un rechazo ya mostrado no retiene nada: **Cerrar** o Escape cierra el diálogo y el valor rechazado se queda atrás.

Cada cambio en un tipo de documento queda registrado en el registro de auditoría.

### Documentos gestionados

Algunos artículos de la base de conocimiento se crean a partir de Solicitudes, Proyectos, Aplicaciones, Activos, Tareas o Incidentes. Estos aparecen como documentos **Integrados**, agrupados en la biblioteca **Documentos gestionados** por el espacio de trabajo del que proceden.

Los documentos gestionados mantienen la experiencia de escritura dentro del módulo Conocimiento, pero el espacio de trabajo de origen sigue controlando parte de sus metadatos. En la práctica, esto significa:
- el estado puede estar controlado por el objeto de origen
- la ubicación de la carpeta puede estar fijada por el espacio de trabajo de origen
- el tipo de documento o la plantilla pueden estar fijados
- las relaciones directas pueden ser de solo lectura en el módulo Conocimiento
- el flujo de trabajo de revisión del módulo Conocimiento no está disponible para estos documentos
- los documentos gestionados no pueden moverse fuera del módulo Conocimiento ni eliminarse de su lista

Esto protege el vínculo entre el documento y el registro operativo que lo posee.

El acceso también sigue al objeto de origen. Quien puede modificar una aplicación, una interfaz, un proyecto o una solicitud puede modificar sus documentos gestionados desde esa ficha, sin permiso sobre Conocimiento. El caso más claro es la carpeta **Incidentes**: una revisión del incidente solo puede abrirla quien tenga derecho a ver ese incidente, sean cuales sean sus permisos sobre Conocimiento; pasa a ser de solo lectura en cuanto el incidente se cierra o se cancela, y desaparece de las listas, la búsqueda, las exportaciones y el asistente para cualquiera excluido de un incidente restringido. Consulte [Incidentes](incidents.md).

## Trabajar con la lista de Conocimiento

La página principal del módulo Conocimiento es un registro de documentos con herramientas de navegación y organización a su alrededor.

### Qué muestra la lista

La cuadrícula predeterminada se centra en la identidad y la gobernanza del documento:

- **Ref**: la referencia permanente `DOC-{número}`
- **Título**
- **Estado**
- **Tipo**
- **Versión**
- **Responsable**
- **Carpeta**
- **Actualizado**

**Columnas adicionales** (ocultas por defecto, disponibles mediante el selector de columnas):
- **Plantilla**: muestra la plantilla a partir de la cual se creó el documento, si la hay
- **Biblioteca**: aparece automáticamente cuando **Todas las bibliotecas** está elegido en el árbol, y puede mostrarse manualmente en otros casos

### Búsqueda, filtros y navegación

El árbol de la izquierda indica dónde está usted. Sigue visible durante una búsqueda, y una de sus filas está elegida:

- **Todas las bibliotecas** muestra todos los documentos que usted puede leer.
- Una biblioteca muestra todos sus documentos, incluidos los de sus carpetas. Al elegir una biblioteca, se abre, y solo hay una abierta a la vez. Su flecha la abre o la cierra sin elegirla.
- **Sin clasificar**, bajo la biblioteca abierta, muestra sus documentos sin carpeta.
- Una carpeta muestra sus documentos y los de sus subcarpetas.

Cuando abre Conocimiento desde el menú, está elegida la primera biblioteca. El título situado encima de la lista indica el lugar elegido y el número de documentos mostrados. En un teléfono, el árbol está encima de la lista: la flecha junto a **Bibliotecas** lo abre y lo cierra.

El campo de búsqueda situado encima de la lista abarca todas las bibliotecas que usted puede leer. En cuanto busca, el árbol pasa a **Todas las bibliotecas**:
- Escriba palabras del título, del resumen o del texto, o una referencia como `DOC-12`. El número solo también funciona. La búsqueda lee el texto publicado: las palabras escritas en cambios sin publicar se encuentran una vez publicadas.
- Elija una biblioteca, **Sin clasificar** o una carpeta en el árbol para conservar solo los resultados que están allí. Su texto permanece en el campo, y al cambiarlo se mantiene su elección.
- Las columnas **Biblioteca** y **Carpeta** indican dónde está archivado cada resultado.
- **Mis documentos**, **Documentos de mi equipo** y los filtros de columna se siguen aplicando.
- Vacíe el campo para volver al lugar donde estaba antes de la búsqueda. Si eligió un lugar durante la búsqueda, permanece en él.

Las columnas **Estado**, **Tipo**, **Responsable**, **Carpeta**, **Plantilla** y **Biblioteca** tienen un filtro con casillas. Al elegir un lugar en el árbol se quitan los filtros de las columnas **Biblioteca** y **Carpeta** y se conservan los demás.

### Mover documentos y carpetas

Para mover un documento, arrástrelo por el controlador situado al principio de su fila y suéltelo en el árbol, sobre una carpeta o sobre **Sin clasificar**. Si hay varios documentos seleccionados, se mueven juntos. También funciona durante una búsqueda y en **Todas las bibliotecas**. El controlador aparece atenuado en un documento que usted no puede mover.

Para mover una carpeta, arrástrela en el árbol sobre otra carpeta. Suéltela sobre **Sin clasificar** o sobre el nombre de su biblioteca para colocarla en el nivel superior.

Para mover a otra biblioteca, suelte el documento o la carpeta sobre el nombre de esa biblioteca, o sobre una de sus carpetas si está abierta. Se abre una ventana para elegir la carpeta de destino y confirmar. Estos movimientos tienen condiciones:
- requieren el permiso `knowledge:admin`
- usted debe poder escribir en ambas bibliotecas
- los documentos gestionados no se pueden mover
- no se puede arrastrar nada hacia la biblioteca **Plantillas** ni fuera de ella
- no se puede mover nada a la biblioteca **Documentos gestionados**

Mover una carpeta cambia el árbol para todas las personas que usan la biblioteca.

### Acciones de la lista

- **Nuevo documento**: crea un documento en blanco en la biblioteca o la carpeta elegida en el árbol. En **Todas las bibliotecas**, va a la primera biblioteca donde usted puede escribir, sin carpeta. La flecha situada al lado también ofrece partir de una plantilla publicada
- **Mover**: mueve los documentos seleccionados a una carpeta o biblioteca diferente
- **Eliminar**: elimina permanentemente los documentos seleccionados (solo administradores; no disponible para documentos gestionados). Antes de eliminar nada, la confirmación enumera los documentos que se conservan, con el motivo
- **Gestionar tipos**: el icono en la fila de la biblioteca **Plantillas** del árbol, para administradores; abre la lista de tipos de documento

## Crear y dar forma a un documento

Los nuevos artículos pueden empezar de dos formas:

- **Documento en blanco**: mejor cuando ya conoce la estructura que necesita
- **Desde plantilla**: mejor cuando el equipo desea secciones, lenguaje o expectativas de revisión coherentes

Cuando crea desde una plantilla, el contenido de la plantilla se copia en el nuevo documento. A partir de ese momento, el nuevo artículo es independiente. Actualizar la plantilla más tarde no reescribe los documentos existentes.

Un documento nuevo se abre con su título por escribir en la parte superior de la página. Pulse Intro o Tab para crear el documento y empezar a escribir su texto. El documento se abre listo para escribir, con la barra de formato, los botones del encabezado y el panel de propiedades. **Crear** funciona como Intro. Una vez creado el documento, **Crear** pasa a ser **Listo**: haga clic en él para guardar y volver al lugar donde empezó, o a la biblioteca. Haga clic en **Cancelar** para eliminar el documento en su lugar. Kadratis pide confirmación primero cuando ha introducido más que el título. **Cancelar** se rechaza en cuanto otra persona ha hecho algún cambio o un comentario, ha pedido su revisión o ha empezado a escribir en él, en cuanto otro documento lo cita, o en cuanto se añade una relación después de su creación, incluso por usted. En cualquier documento que pueda editar, haga clic en el título para cambiarlo. El título de un documento gestionado no se puede cambiar aquí.

La página mantiene el texto en el centro y las propiedades en un panel a la derecha: vea [La página de un documento](#la-pagina-de-un-documento).

Las propiedades principales incluyen:
- **Título**: la etiqueta principal por la que los lectores buscarán y citarán
- **Estado**: el ciclo de vida del artículo
- **Carpeta**: dónde vive el artículo dentro de su biblioteca
- **Tipo**: qué tipo de documento es
- **Basado en plantilla**: el linaje de la plantilla, cuando sea relevante
- **Resumen**: una breve descripción para contexto

Una vez creado el documento, el modelo completo de gobernanza del documento queda disponible. Es entonces cuando puede gestionar colaboradores, clasificaciones, relaciones, comentarios e historial de versiones contra una referencia de documento estable.

### Estado y qué significa

El estado no es decoración. Le dice a los lectores con qué seriedad deben tratar el artículo.

| Estado | Significado | Consecuencia práctica |
|--------|-------------|----------------------|
| **Borrador** | Trabajo en progreso | Adecuado para la autoría e iteración interna |
| **En revisión** | Bajo revisión formal | La edición está bloqueada mientras el flujo de trabajo está activo. Un documento publicado sigue **Publicado** durante su revisión, con **En revisión** al lado |
| **Publicado** | Aprobado para uso normal | Mejor opción para contenido en el que la gente debe confiar |
| **Archivado** | Conservado para registro | Generalmente sigue siendo útil para historial, no para guía activa |
| **Obsoleto** | Reemplazado o ya no válido | Los lectores no deben seguirlo como práctica actual |

Los agentes IA solo leen y citan documentos publicados. Kad lee todos los documentos que usted puede abrir e indica el estado de un documento no publicado que cite. Los cambios que aún no ha publicado siguen su propia regla: vea [Texto publicado y cambios sin publicar](#texto-publicado-y-cambios-sin-publicar).

El módulo Conocimiento permite la publicación directa incluso sin un flujo de trabajo de revisión formal. Eso es útil para material de bajo riesgo, pero también significa que los equipos necesitan disciplina sobre cuándo la revisión es opcional y cuándo debería esperarse.

## Escribir y guardar

Haga clic en el texto y escriba. El título y las propiedades funcionan igual: haga clic en el título, o en un campo del panel de propiedades, y cámbielo. Abrir un documento, hacer clic en él, seleccionar o copiar su texto no cambia nada.

- **El guardado es automático**, un par de segundos después de que deje de escribir. El estado aparece a la derecha del encabezado: **Guardando…**, **Guardado** o **No guardado**. Cuando un guardado se rechaza, el motivo aparece bajo el título.
- **Ctrl+S** (**Cmd+S** en un Mac) guarda enseguida.
- **Cuando sale de la página**, primero se guarda lo pendiente. Si ese guardado se rechaza, la página sigue abierta y muestra el motivo. Tras el botón Atrás del navegador, usted ya está en la otra página: allí un mensaje nombra el documento e indica el motivo.
- **Cuando cierra la ventana** con cambios pendientes, el navegador le pide confirmación.

Puede pegar imágenes en el texto o insertarlas desde la barra de formato. Se conservan con el documento. Una imagen que procede de una dirección web se copia en el documento, de modo que sigue disponible si el original desaparece.

### Cuando varias personas abren el mismo documento

Solo una persona escribe a la vez, y todas las demás pueden leer.

- El documento queda reservado para usted con su primer cambio. Se libera dos minutos después de su último cambio, o cuando sale de él. Su siguiente cambio lo reserva de nuevo, sin nada que pulsar.
- Mientras otra persona escribe, un mensaje bajo el título indica quién. El texto, el título, las propiedades y los vínculos son de solo lectura. La página consulta el documento cada 10 segundos, muestra lo que esa persona ha guardado y le deja escribir de nuevo una vez liberado el documento.
- Una página abierta sigue el documento: un texto guardado o publicado en otro lugar aparece en menos de 10 segundos, o en cuanto usted vuelve a la ventana o hace clic en el texto. Un mensaje junto al texto lo indica cuando se ha sustituido el texto en el que estaba. Si acababa de empezar a escribir, lo escrito se incorpora al último texto, en el mismo lugar. Cuando ese pasaje también ha cambiado, va al final del mismo párrafo, o del más cercano.

### Documentos archivados y obsoletos

El título, el resumen y el texto de un documento archivado u obsoleto son de solo lectura. Sus demás propiedades se pueden seguir cambiando. Para volver a escribir en él, elija otro estado.

## Texto publicado y cambios sin publicar

Un documento nunca publicado se guarda a medida que usted escribe. Todas las personas que pueden abrirlo leen su último texto.

En un documento publicado, el título, el resumen y el texto cambian en dos pasos:

1. Lo que escribe se guarda en un borrador, junto al texto publicado. Bajo el título aparece entonces **Cambios sin publicar**.
2. **Publicar**, en el encabezado, convierte el borrador en el texto publicado y añade una versión.

Hasta que publique:

- Las personas que pueden editar el documento lo abren en el borrador. Leen, editan y exportan ese texto. Durante una revisión, las personas cuya decisión se espera también leen el borrador.
- Las demás leen el texto publicado y no ven **Cambios sin publicar**. Los agentes IA y los documentos nuevos creados desde una plantilla también conservan el texto publicado.
- El resto cambia enseguida para todos: carpeta, tipo, clasificación, colaboradores y relaciones.

**Publicar** está disponible en cuanto hay algo que publicar: un documento con el estado **Borrador** o cambios sin publicar. Kadratis guarda primero lo pendiente, y usted puede seguir escribiendo después. En un documento con el estado **Borrador**, elegir el estado **Publicado** hace lo mismo. **Publicar** no aparece mientras todavía está creando el documento, durante una revisión, mientras otra persona escribe, ni en un documento gestionado, archivado u obsoleto.

**Volver al texto publicado**, bajo el título, retira los cambios sin publicar tras una confirmación. Permanecen en los guardados automáticos de la [pestaña Historial](#pestana-historial).

Si cambia el estado cuando hay cambios sin publicar:

- **Borrador**: los cambios sin publicar pasan a ser el texto del documento, y todas las personas que pueden abrirlo los leen. Lo que escriba después se lee enseguida, hasta la siguiente publicación.
- **Archivado** u **Obsoleto**: los lectores conservan el texto publicado y sus cambios siguen sin publicar. Para publicarlos, elija el estado **Publicado**.

Kadratis le pide que confirme antes de un estado que muestra estos cambios a todos los lectores.

Un documento gestionado no tiene cambios sin publicar: lo que escribe se lee enseguida.

## Importar un documento Word

Puede importar un documento Word (`.docx`) a un artículo existente de la base de conocimiento. **Importar** está en el encabezado cuando puede escribir en el documento. En un documento nuevo, la acción aparece una vez creado el documento.

Cómo funciona:

- Elija **Importar** y seleccione un archivo `.docx` de su ordenador.
- Si el artículo ya tiene contenido, un diálogo de confirmación pregunta si desea reemplazarlo. Elegir **Continuar** sobrescribe el markdown actual con el contenido importado.
- El contenido de Word se convierte a markdown y se carga en el editor. Las imágenes incrustadas en el archivo Word se extraen y se almacenan como adjuntos en línea, de modo que no tiene que volver a subirlas manualmente.
- Lo que acaba de escribir se guarda primero, y el texto que la importación sustituye se conserva como guardado automático.
- El contenido importado se guarda automáticamente, como cualquier otro cambio.

Si otra persona está escribiendo en el documento, la importación se rechaza y un mensaje bajo el título indica quién. Importe el archivo de nuevo cuando el documento esté libre.

Las advertencias de importación (por ejemplo, un formato no soportado que se simplificó durante la conversión) aparecen brevemente como una notificación en la parte inferior de la pantalla.

Use la función de importación al migrar documentos Word existentes a la base de conocimiento. Es más rápida y segura que copiar y pegar, y preserva las imágenes incrustadas automáticamente.

## Formatos de exportación

Los artículos de la base de conocimiento pueden exportarse como:

- **PDF**
- **DOCX**
- **ODT**

**Exportar** está en el encabezado. La exportación está disponible cuando el artículo tiene contenido. Esto es útil cuando:
- un documento necesita circular fuera de Kadratis
- un revisor prefiere marcado en formato Word
- se necesita una instantánea PDF estable para compartir o conservar

La exportación no reemplaza el artículo en vivo. La versión de la base de conocimiento sigue siendo la fuente gobernada, mientras que los archivos exportados son formatos de distribución.

## Generar documentos desde el chat

Si el Asistente IA está habilitado en su Kadratis, puede pedirle que redacte un artículo de la base de conocimiento por usted desde el chat. El asistente prepara una vista previa que usted revisa antes de que se guarde nada. Confirmar la vista previa crea un documento real de la base de conocimiento con el contenido, el tipo, el linaje de plantilla y cualquier relación que haya especificado, exactamente como si lo hubiera escrito usted mismo.

Los documentos generados siguen las mismas reglas de gobernanza que los escritos a mano: propiedad, estado, historial de versiones y flujo de trabajo de revisión, todo se aplica.

Kad también cambia un documento existente, una vez que usted aprueba su vista previa. En un documento publicado, un cambio del título, del resumen o del texto va a los cambios sin publicar, y la vista previa lo indica. Pida a Kad que publique el documento cuando esté listo: una segunda vista previa muestra lo que cambia la publicación, y usted también la aprueba. Kad necesita los derechos que usted necesita en la página. No publica ni un documento gestionado ni un documento en revisión.

Kad lee el texto publicado. Cuando usted puede editar el documento, Kad también lee sus cambios sin publicar y los presenta como un borrador. Los asistentes conectados por MCP leen lo mismo y no cambian nada.

## Colaboradores y flujo de trabajo de revisión

Cada documento puede tener un modelo de colaboradores estructurado:

- **Responsable**: la persona responsable del artículo
- **Autores**: personas que ayudan a mantener el contenido
- **Revisores**: etapa 1, dan su opinión
- **Aprobadores**: etapa 2, su aprobación publica el documento

El responsable importa operativamente. El filtrado por alcance se basa en la propiedad, y un documento sin un responsable claro tiene muchas más probabilidades de convertirse en "material de fondo importante" que nadie actualiza.

### Flujo de trabajo de revisión

El flujo de trabajo de revisión es opcional pero deliberado:

- los revisores trabajan primero
- los aprobadores actúan después de que la etapa de revisión esté completa, y se les avisa en ese momento
- los aprobadores y revisores pueden registrar notas de decisión; una nota es obligatoria para solicitar cambios
- solicitar cambios termina la revisión y devuelve el documento para corregirlo
- la nota de la última solicitud de cambios permanece en el panel de propiedades, con su autor y su fecha, hasta que se solicita la siguiente revisión
- la fecha de la última versión aprobada permanece en el panel de propiedades

Para iniciar una revisión, haga clic en **Solicitar revisión** en el encabezado. Se abre una ventana con los revisores y aprobadores del documento:

- Conserve a las personas que quiere consultar, quite a las demás o añada a alguien.
- Una persona añadida se incorpora al documento con ese rol. Una persona que quita sigue en el documento y no recibe la solicitud.
- Elija al menos a una persona. En una biblioteca restringida, elija a personas que puedan abrir el documento.

Las personas elegidas determinan lo que hace la revisión:

- **Con aprobadores**: cuando todos han aprobado, el documento se publica, con **Validado** bajo su título.
- **Solo con revisores**: cuando todos han aprobado, la revisión termina y no se publica nada. La persona que la solicitó recibe un correo electrónico. El panel de propiedades muestra **Revisión terminada** con las opiniones hasta que se solicita la siguiente revisión.

Durante la revisión, un mensaje bajo el título indica que la edición está deshabilitada, y el panel de propiedades muestra el avance. Las personas cuya decisión se espera escriben allí su nota y hacen clic en **Aprobar** o **Solicitar cambios**. Si el texto ha cambiado desde que lo abrieron, Kadratis les pide primero que lo lean de nuevo. Para detener la revisión y volver al texto, haga clic en **Cancelar revisión y editar** en el encabezado.

Un documento publicado sigue disponible para sus lectores durante su revisión. Su estado sigue siendo **Publicado**, y los lectores y los agentes IA conservan el texto publicado hasta que se publique el nuevo. **En revisión** y el avance se muestran a las personas que pueden editar el documento y a aquellas cuya decisión se espera. Si se solicitan cambios o se cancela la revisión, el documento sigue publicado y conserva sus cambios sin publicar. Un documento que no está publicado vuelve a **Borrador** cuando su revisión termina sin aprobación.

Consecuencias importantes:
- lo que queda por guardar se guarda antes de la solicitud: si un guardado se rechaza, la revisión no se solicita y la página muestra el motivo
- no se puede solicitar una revisión mientras otra persona está escribiendo en el documento
- los documentos archivados y obsoletos no son candidatos para una nueva solicitud de revisión
- los documentos gestionados (integrados) no usan el flujo de trabajo de revisión del módulo Conocimiento
- una vez que comienza la revisión, la edición normal se deshabilita hasta que termina: todas las personas consultadas han aprobado, se solicitan cambios o se cancela la revisión

Esto hace que la revisión tenga sentido. Si los autores pudieran seguir editando el contenido durante la aprobación, el documento aprobado sería un objetivo móvil, lo cual es una espléndida forma de crear discusiones y una pobre forma de crear documentación.

## La página de un documento

El encabezado permanece visible al desplazarse. En un teléfono, se desplaza con la página. A la izquierda, la ruta de navegación indica la biblioteca, las carpetas y la referencia del documento. Haga clic en la biblioteca o en una carpeta para abrir la lista en ella. A la derecha están las acciones:

- **Cuando puede escribir**: **Compartir**, **Importar**, **Exportar**, **Solicitar revisión** cuando es posible una revisión, y **Publicar** cuando hay algo que publicar.
- **Mientras crea el documento**: **Compartir**, **Importar**, **Exportar**, **Cancelar** y **Listo**.
- **Cuando otra persona está escribiendo**: **Compartir** y **Exportar**. Un mensaje bajo el título indica quién escribe.
- **Durante una revisión**: **Compartir** y **Exportar**, y **Cancelar revisión y editar** para las personas que pueden editar el documento.
- **Cuando el documento está archivado u obsoleto**: **Compartir** y **Exportar**.
- **Cuando solo puede leer**: **Compartir** y **Exportar**. **Solo lectura** aparece junto al título. En un documento gestionado, un mensaje bajo el título indica el motivo en su lugar.

Bajo el título, una línea muestra la referencia (haga clic en ella para copiarla), el estado, el número de la última versión, el responsable y la fecha de la última actualización. **Integrado** señala un documento gestionado, y **Validado** un documento cuyo texto actual se aprobó en una revisión. Cuando hay cambios sin publicar y usted puede editar el documento, la línea también muestra **Cambios sin publicar** y **Volver al texto publicado**.

La página tiene cuatro pestañas: **Documento** (el texto), **Relaciones**, **Comentarios** e **Historial**. Puede cambiar de pestaña mientras escribe sin perder nada. Después de abrir un registro desde **Relaciones**, el botón Atrás del navegador vuelve a esa pestaña. En un documento nuevo, **Relaciones** y **Comentarios** se abren una vez creado el documento.

### Texto, formato e índice

La barra de formato está encima del texto en cuanto puede escribir, y permanece visible al desplazarse. Contiene los estilos, las listas, los enlaces, los emojis, las imágenes, las tablas, los bloques de código, los avisos y los separadores. El último botón muestra el texto como fuente Markdown. En un bloque de código, la barra muestra el lenguaje del código.

Escriba `/` en un párrafo vacío para insertar un título, una lista, una tabla, un aviso o un bloque de código. Siga escribiendo para reducir la lista, elija con las flechas e Intro, o pulse Escape para cerrarla.

En una página ancha, **Índice** muestra a la izquierda del texto los tres primeros niveles de títulos, a partir de dos títulos. Haga clic en un título para ir a él. El título que está leyendo aparece marcado.

Con el teclado:

- **Tab** aumenta la sangría de un elemento de lista, y **Mayús+Tab** la reduce. En una tabla, estas teclas pasan a la celda siguiente o anterior. En un párrafo normal, no hacen nada.
- **Escape** sale del texto y va al primer botón del encabezado. **Tab** pasa después a los botones siguientes. Pulse **Escape** de nuevo para volver a la lista.

### Panel de propiedades

El panel de la derecha se abre y se cierra con su pestaña vertical **Propiedades**, o con la tecla P cuando el cursor está fuera de un campo. Kadratis recuerda su elección. Arrastre el borde izquierdo del panel para cambiar su ancho.

Para cambiar una propiedad, haga clic en su campo. Cada cambio se guarda solo. Cuando solo puede leer, las propiedades se muestran como simples valores.

- **Estado, Tipo y Carpeta**
- **Clasificación**: las categorías y los flujos del esquema de clasificación de su organización. Un documento puede tener varios.
- **Basado en plantilla**: la plantilla solo se muestra cuando el documento procede de una, con un enlace a ella.
- **Responsable y Resumen**
- **Autores, Revisores y Aprobadores**: si solo puede leerlos, un rol que nadie ocupa queda oculto.
- **Flujo de trabajo**: durante una revisión, quién la solicitó y cuándo, el avance de cada etapa, las decisiones y sus notas. Tras una solicitud de cambios, la nota permanece aquí con su autor y su fecha hasta que se solicita la siguiente revisión. Tras una revisión sin aprobadores, **Revisión terminada** y las opiniones permanecen del mismo modo. Después vienen la fecha de la última versión aprobada y la actividad reciente. Esta parte solo se muestra durante una revisión, tras una solicitud de cambios o una revisión terminada, o una vez aprobada una versión.
- **Versión**: las tres últimas versiones, con su número, su fecha y su nota. **Historial** abre la lista completa en la pestaña Historial. Esta parte no aparece cuando el documento no tiene ninguna versión.

En un documento gestionado, el registro de origen controla el estado, el tipo, la carpeta y la plantilla: aquí son de solo lectura.

### Pestaña Relaciones

La pestaña Relaciones muestra los registros vinculados al documento, por tipo: aplicaciones, activos, proyectos, solicitudes, tareas e incidentes. Haga clic en un registro para abrirlo.

Para vincular un registro, haga clic en **Añadir** junto a su tipo, busque el registro y elíjalo. Para quitar un vínculo, señale la fila y haga clic en el icono de su extremo: el registro en sí se conserva. Ambos cambios se guardan enseguida. En un documento gestionado, el registro de origen controla los vínculos y son de solo lectura.

Solo ve los tipos de registro que puede leer. La pestaña no aparece si no puede leer ninguno.

### Pestaña Comentarios

La pestaña Comentarios muestra lo que se ha escrito sobre el documento: los comentarios y las notas que acompañan una decisión de revisión. Las versiones y los cambios están en la pestaña Historial. Use comentarios para contexto de revisión, aclaración editorial o justificación de cambios que deben permanecer adjuntos al artículo. En un documento publicado, estas notas solo se muestran a las personas que pueden editarlo y a aquellas cuya decisión se espera.

Puede comentar siempre que tenga derecho a editar el documento y nadie más esté escribiendo en él.

### Pestaña Historial

La pestaña Historial tiene tres partes:

- **Versiones**: cada versión con su número, su fecha y su nota. Todas las personas que pueden abrir el documento las ven.
- **Guardados automáticos**: estados anteriores del texto, con su fecha, su autor si se conoce y lo que causó el guardado. Solo los ven las personas que pueden editar el documento. Esta parte no aparece cuando no hay ninguno, ni en un documento gestionado.
- **Cambios**: quién cambió qué en el documento, y cuándo. Vea [Historial de los registros](record-history.md). Los cambios sin publicar entran en esta lista cuando los publica.

La primera versión es el documento tal como se creó. Después, cada publicación añade una. Un cambio de estado también añade una cuando el título, el resumen o el texto ha cambiado desde la última versión.

Kadratis hace un guardado automático:

- antes del primer cambio del texto, cada vez que alguien empieza a escribir en el documento. Cuando vuelve a su propio texto menos de diez minutos después de un guardado automático, ese guardado basta
- antes de restaurar una versión o un guardado automático
- antes de importar un documento Word
- cuando se solicita una revisión
- cuando vuelve al texto publicado
- cuando una publicación sustituye un texto que ninguna versión contiene

Un texto que la última versión o el último guardado automático ya contiene no se guarda de nuevo. Kadratis conserva los 20 guardados automáticos más recientes de un documento.

**Revertir** recupera el título, el resumen y el texto de una versión o de un guardado automático. El texto sustituido se conserva como guardado automático. En un documento publicado, lo que restaura va a los cambios sin publicar: haga clic en **Publicar** para convertirlo en el texto publicado. En un documento que no está publicado y no tiene cambios sin publicar, pasa a ser la última versión. En un documento gestionado, también pasa a ser la última versión, sin guardado automático. **Revertir** no aparece cuando solo puede leer el texto: durante una revisión, mientras otra persona escribe, y en un documento archivado u obsoleto.

## Relaciones y contexto entre espacios de trabajo

En su pestaña **Relaciones**, un documento puede vincularse directamente con:

- Aplicaciones
- Activos
- Proyectos
- Solicitudes
- Tareas
- Incidentes

Las relaciones no son solo etiquetas. Controlan dónde aparece el documento en otras partes de Kadratis y cómo los usuarios lo descubren desde los espacios de trabajo operativos.

Cada tipo de relación solo se muestra a las personas que pueden leer su módulo: las aplicaciones requieren las aplicaciones, los activos la infraestructura, los proyectos los proyectos, las solicitudes las solicitudes, las tareas las tareas, los incidentes los incidentes. Un tipo que usted no puede leer no aparece en el documento, tampoco en Kad, y guardar el documento deja sus vínculos intactos. Un Business Contributor solo añade los proyectos, solicitudes, aplicaciones y tareas en los que participa.

Consecuencias de añadir relaciones:
- el documento se vuelve más fácil de encontrar desde el objeto vinculado
- los lectores que abren el objeto obtienen documentación contextual sin tener que buscar manualmente
- los informes y la gobernanza alrededor del objeto se vuelven más completos

Consecuencias de relaciones deficientes:
- documentos útiles permanecen invisibles fuera del módulo Conocimiento
- los usuarios crean duplicados porque no pueden encontrar el artículo existente
- el mismo tema empieza a derivar entre múltiples documentos

En los espacios de trabajo relacionados, los paneles de Conocimiento distinguen entre:
- **Documentos vinculados**: directamente adjuntos al objeto
- **Documentos relacionados**: emergen a través del contexto y la procedencia de trabajo conectado

Esa distinción importa. Los enlaces directos expresan una relación intencional. Los documentos relacionados expresan contexto útil, pero no el mismo nivel de propiedad.

## Buenos hábitos operativos

- Use bibliotecas para los límites de gobernanza, carpetas para la navegación y relaciones para el contexto de negocio.
- Mantenga la propiedad actualizada. Un buen artículo con el responsable equivocado suele tener los días contados.
- Use plantillas cuando la coherencia importe entre equipos.
- Use revisión para documentos que impulsan decisiones, controles o procesos repetibles.
- Marque el contenido desactualizado como archivado u obsoleto en lugar de dejar que los lectores adivinen.
- Importe documentos Word al migrar contenido existente a la base de conocimiento en lugar de copiar y pegar, de modo que las imágenes incrustadas se preserven automáticamente.
- Recurra a las bibliotecas restringidas cuando el acceso importe a nivel de biblioteca. No confíe en el diseño de carpetas para ocultar contenido sensible.
