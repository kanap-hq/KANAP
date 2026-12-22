# Interfaces

Las interfaces documentan los flujos lógicos de datos entre sus aplicaciones. Cada interfaz representa una integración de negocio (qué datos se intercambian y por qué), independientemente de cómo se implemente. El espacio de trabajo le permite describir la interfaz, definir los tramos por los que circulan los datos, configurarla en cada entorno mediante sus instancias, registrar las reglas de mapeo de campos y vincular interfaces, documentos y archivos adjuntos relacionados.

## Primeros pasos

Navegue a **Panorama IT > Interfaces** para ver su registro de integraciones. Haga clic en **Añadir interfaz** para crear una nueva entrada, o abra una existente para editarla.

**Añadir interfaz** abre la página de la interfaz en la pestaña **Flujo**, donde están sus campos obligatorios:

- El título: un nombre descriptivo para la integración
- **Aplicación de origen** y **Aplicación de destino**, en la pestaña **Flujo**

Puede rellenarlos en cualquier orden. No se guarda nada hasta que los tres estén rellenados. En cuanto lo están, Kadratis crea la interfaz con todo lo que contiene el borrador y le asigna su referencia (`INT-4`). La página pasa a la interfaz, y **Instancias**, **Mapeo de datos**, **Relaciones** e **Historial** se abren.

**Consejo**. Defina pronto el **Tipo de ruta**. Determina qué tramos se generan automáticamente y qué aparece en las pestañas Flujo y Instancias.

### Crear o cancelar { #cancelling-a-creation }

Mientras la interfaz se está creando, su encabezado muestra **Crear** y **Cancelar**. Permanecen hasta que salga de la interfaz. **Ctrl+S** funciona como el botón mostrado.

- **Crear** guarda la interfaz cuando el borrador está completo y la deja abierta. Si todavía falta algo, un título vacío muestra su mensaje, la etiqueta de cada campo que falta se pone en rojo con un icono de alerta, y el título o el primer campo que falta recibe el foco
- Una vez creada la interfaz, **Crear** pasa a ser **Listo**. **Listo** guarda lo que está escribiendo y le devuelve al punto de partida
- **Cancelar** elimina la interfaz. Si añadió algo después de su creación, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin el derecho a eliminar interfaces
- En cuanto otra persona ha hecho algún cambio, o hay otro registro vinculado, **Cancelar** se rechaza

Si sale de la interfaz de otra forma (el menú, la flecha de retroceso), se conserva: está completa.

Antes de que se cree la interfaz, **Cancelar**, la flecha de retroceso o Escape en el título salen sin guardar. Cuando el borrador contiene algo, una confirmación pregunta antes de descartarlo. Un enlace del menú pregunta lo mismo.

---

## Trabajar con la lista { #working-with-the-list }

Busque una aplicación, la etiqueta de un flujo, el título de una regla de mapeo o un campo mapeado. Cada interfaz aparece una sola vez. Para ver o modificar enlaces de red necesita permiso de lectura en Infraestructura. Kadratis vuelve a comprobar sus permisos al confirmar el cambio.

**Columnas predeterminadas**:

- **Referencia**: La referencia que asigna Kadratis (`INT-4`)
- **Nombre**: Nombre de la interfaz
- **Entornos** muestra con puntos de colores los entornos en los que la interfaz tiene una instancia (p. ej., PROD, QA, DEV)
- **App de origen** y **App de destino** muestran todas las aplicaciones de origen y de destino.
- **Tipo de ruta** muestra ambos tipos cuando unos flujos son directos y otros pasan por middleware. La interfaz aparece con cualquiera de los dos filtros.
- **Middleware** muestra las aplicaciones intermedias en orden alfabético.
- **Patrón** y **Formato** reúnen los valores de todos los tramos. Pase el cursor sobre la celda para ver la lista completa.
- **Empresas**: Las empresas de la interfaz (consulte [Empresas de una interfaz](#companies-of-an-interface))
- **Ciclo de vida**: Estado actual
- **Criticidad**: Importancia para el negocio
- **Creado**: Cuándo se creó el registro

**Columnas adicionales** (mediante el selector de columnas):

- **Proceso de negocio**: Proceso de negocio vinculado
- **Código de interfaz**: Su propio código corto, si lo ha definido
- **Tipo de interfaz**: Su propia clasificación de la interfaz
- **Categoría de datos**: Tipo de datos transferidos
- **Contiene PII**: Si la interfaz maneja datos personales
- **Restringida a**: Las empresas a las que la interfaz está restringida, cuando lo está
- **Empresa fuera de las aplicaciones**: **Sí** cuando la restricción nombra una empresa de ninguna de las dos aplicaciones
- **Cobertura de entorno** indica en cuántos entornos tiene una instancia la interfaz
- **Enlaces** indica el número de enlaces de sus instancias
- **Instancias** indica cuántas instancias tiene
- **Medias interfaces** indica cuántas [medias interfaces](#half-interfaces) utilizan sus tramos

Los puntos de **Entornos** y los cuatro recuentos reflejan los filtros del menú **Instancias**. Pase el cursor sobre el encabezado de un recuento para ver los detalles o haga clic en él para ordenar la lista.

**Filtrado**:

- Búsqueda rápida por nombre, referencia, código de interfaz o finalidad empresarial
- Filtros de columna en las columnas de texto
- En **Middleware**, seleccione una o varias aplicaciones. Cada interfaz que utiliza al menos una de ellas aparece una sola vez. La referencia (`APP-7`) distingue las aplicaciones con el mismo nombre. Seleccione **Sin middleware** para buscar interfaces sin middleware asignado. Combine este filtro con **Tipo de ruta** para acotar los resultados.
- En **Patrón** o **Formato** basta con que coincida uno de los valores seleccionados. Al combinar REST y XML, encontrará las interfaces que utilizan ambos, aunque sea en tramos distintos. Cada interfaz aparece una sola vez.
- **Empresas** y **Restringida a** filtran por empresa. **Ninguna** encuentra las interfaces sin empresa
- **Empresa fuera de las aplicaciones** filtra por **Sí** para encontrar las restricciones que revisar
- **Ciclo de vida**, **Criticidad**, **Proceso de negocio**, **Tipo de interfaz**, **Categoría de datos** y **Contiene PII** usan filtros de casillas, así que puede elegir varios valores a la vez. Los filtros **Criticidad**, **Tipo de interfaz** y **Categoría de datos** ofrecen también **(Vacío)** para las interfaces sin valor

Use **Instancias**, encima de la cuadrícula, para filtrar las interfaces por sus [instancias](#instances). El botón indica el número de filtros activos. Haga clic en la cruz para borrarlos.

- **Entorno de la instancia** permite elegir el entorno de la instancia (**Todos** por defecto)
- **Usa un despliegue de** permite elegir un entorno en el que algún enlace de la instancia utiliza un despliegue (**Indiferente** por defecto)
- **Usa otro entorno que el suyo** muestra las instancias que usan algún despliegue fuera de su entorno, como una instancia de QA que lee datos de un origen de producción
- **Paso entre entornos** muestra las instancias con algún enlace cuyos dos despliegues están en entornos distintos

Una misma instancia debe cumplir todas las condiciones seleccionadas. Por ejemplo, elija **QA** en **Entorno de la instancia** y **Producción** en **Usa un despliegue de** para buscar pruebas que utilizan sistemas de producción. Una interfaz con una instancia de producción independiente solo aparece si su instancia de QA también utiliza producción. El mismo menú filtra el [Mapa de interfaces](interface-map.md) y la pestaña **Tramos** de una aplicación middleware.

**Ordenación**:

- **Criticidad** se ordena por gravedad, en el orden de los niveles de [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Las interfaces sin valor van al final

**Acciones**:

- **Añadir interfaz**: Crear una nueva interfaz (requiere `applications:member`)
- **Duplicar interfaz**: Crear una copia de una interfaz seleccionada (requiere `applications:member`). Seleccione exactamente una fila para activar esta acción. Un diálogo le permite elegir si copiar los enlaces de entorno, y si la copia se hace para una empresa; consulte [Copiar interfaces](#copiar-interfaces) más abajo.
- **Eliminar** quita las interfaces seleccionadas (requiere `applications:admin`). Antes de la confirmación, la ventana muestra como conservadas las interfaces que tienen enlaces, con su número de enlaces. Marque **Eliminar también los enlaces relacionados** para eliminarlas con sus enlaces; sus conexiones se conservan. El mensaje nombra después las interfaces eliminadas y las conservadas, con el motivo.
- **Importar** y **Exportar** permiten leer y generar el [archivo de interfaces](#the-interface-file)

### Por media interfaz

Elija **Por media interfaz** encima de la cuadrícula para agrupar los resultados por tramo compartido. Despliegue un grupo para ver las interfaces que lo utilizan. **Sin media interfaz** agrupa las demás. Elija **Por interfaz** para volver a la lista. Ambas vistas utilizan la misma búsqueda, los mismos filtros de columna y el mismo menú **Instancias**.

**Ver las N en la lista** vuelve a la lista filtrada por esa media interfaz. El filtro se muestra como una etiqueta con el texto **Media interfaz** seguido del nombre y un botón para borrarlo. Al abrir una interfaz desde un grupo, las flechas de anterior y siguiente de su ficha permiten recorrer las interfaces de ese grupo.

---

## El archivo de interfaces { #the-interface-file }

El archivo de interfaces puede ser un CSV o un libro de Excel de una sola hoja. Cada fila describe una interfaz, un tramo, una media interfaz, una configuración compartida, una instancia, un enlace o un vínculo a una conexión de red. La columna `row_type` identifica el tipo de fila. Los nombres de las columnas se mantienen en inglés en todos los idiomas. Para los valores de las listas de configuración, el archivo utiliza códigos. En una interfaz, `interface_type` y `data_category` son opcionales.

Con el nivel Lector en Aplicaciones, use **Exportar** para descargar los resultados en CSV o Excel. La exportación respeta la búsqueda, los filtros de columna, el menú **Instancias** y el filtro por media interfaz. Incluye tramos, instancias, enlaces, medias interfaces y configuraciones compartidas. Para incluir los vínculos a conexiones de red y los servidores que ejecutan trabajos necesita acceso de lectura a Infraestructura. Un mensaje le avisa si se han omitido.

Los intercambios sencillos conservan el formato habitual. Si una instancia utiliza varias veces el mismo tramo, por ejemplo, Kadratis añade filas para describir los vínculos entre los pasos. La columna `file_version` indica entonces 2. Puede comprobar este archivo en el mismo espacio de trabajo. Conserve todas las filas, columnas y referencias en una sola hoja. Con el editor ampliado puede cambiar el estado de un uso, la configuración de un tratamiento privado o la selección de una entrada existente. Revise el informe antes de cargar los cambios. Kadratis calcula el estado de la instancia a partir de sus usos.

Para trasladar todo el espacio de trabajo con las asignaciones de campos, pida al administrador que transfiera el entorno completo con el historial de auditoría.

Con el nivel Miembro en Aplicaciones, haga clic en **Importar** y seleccione un archivo o arrástrelo a **Importar el archivo de interfaces**. Si el archivo contiene vínculos a conexiones de red o servidores que ejecutan trabajos, también necesita acceso de lectura a Infraestructura.

1. Revise el informe. Enumera los registros que se crearán o actualizarán y explica por qué se han rechazado ciertas filas. **Por confirmar** señala los enlaces que utilizan un despliegue fuera del entorno de su instancia. También muestra a cuántas otras interfaces afecta un cambio en una media interfaz o en una configuración compartida.
2. Haga clic en **Cargar** o, si el informe indica cambios que requieren confirmación, en **Confirmar y cargar**.

Puede importar hasta 100 interfaces por archivo. Una sola fila rechazada impide importar todo el archivo. Cargar dos veces los mismos datos no genera duplicados. Los registros que se omiten del archivo se conservan. Si los datos cambian tras la comprobación, revise el informe actualizado antes de volver a cargarlos.

Exporte algunas interfaces sencillas para usarlas como plantilla.

---

## El espacio de trabajo de Interfaces

Haga clic en cualquier fila para abrir el espacio de trabajo. Una de sus seis pestañas es **Historial**, donde puede revisar los [cambios del registro](record-history.md). Edite el nombre en el encabezado y las propiedades de la interfaz en el panel derecho.

**Valores que ya no se proponen**: el tipo de interfaz, la categoría de datos, el ciclo de vida, la criticidad, la clasificación de datos, y el estado y el modo de autenticación de un enlace ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las interfaces y los enlaces que ya lo tienen, que lo conservan al guardarse. Los demás no pueden tomarlo, ni en esta página ni a través de Kad. En la pestaña **Flujo**, un disparador, un patrón o un formato que ya no se propone sigue disponible mientras un tramo de la interfaz lo tenga.

El encabezado ofrece **Ver en el mapa**, **Crear una serie** (consulte [Crear una serie](#creating-a-series)) y **Eliminar**, el icono de papelera con el nombre en la información emergente (`applications:admin`). La confirmación realiza la misma comprobación que **Eliminar** en la lista e indica que la acción no se puede deshacer. Si la interfaz tiene enlaces, los detalla y ofrece **Eliminar también los enlaces relacionados**. Marque esta opción para habilitar la eliminación. Se eliminan la interfaz y sus enlaces, y se conservan las conexiones. Después se vuelve a abrir la lista.

### Propiedades de la interfaz (panel lateral)

El panel lateral permanece visible en cada pestaña. Haga clic en su pestaña **Propiedades** para plegarlo o desplegarlo. Arrastre su borde izquierdo para ensancharlo; un doble clic en ese borde le devuelve su anchura habitual, y su navegador recuerda la anchura elegida. Contiene tres grupos de campos:

**Identificación**:

- **Referencia**: Asignada por Kadratis, de solo lectura
- **Código de interfaz**: Su propio código corto
- **Empresas**: Las empresas a las que sirve la interfaz. Consulte [Empresas de una interfaz](#companies-of-an-interface)
- **Proceso de negocio**: Vínculo a un proceso de negocio de los datos maestros
- **Ciclo de vida**
- **Creado el** y **Actualizado el**: Fechas de solo lectura

**Equipo**:

- **Responsables de negocio**: Partes interesadas del negocio responsables de la integración
- **Responsables de IT**: Miembros del equipo técnico responsables del mantenimiento

**Datos y conformidad**:

- **Tipo de interfaz** (opcional): Su propia clasificación de la interfaz. Sus valores provienen de la lista **Tipos de interfaz** de la [Configuración del Panorama IT](it-ops-settings.md#interface-types)
- **Categoría de datos** (opcional): El tipo de datos transferidos
- **Criticidad**: Importancia para el negocio
- **Clasificación de datos**: Nivel de sensibilidad
- **Contiene PII**: Cuando está activado, aparece un campo **Descripción de PII** para que pueda detallar qué PII está incluido
- **Residencia de los datos**: Países por donde fluyen los datos

Los cambios en los campos del panel lateral se guardan automáticamente, de modo que puede actualizar propiedades desde cualquier pestaña sin cambiar de contexto. Las aplicaciones de origen y destino, el tipo de ruta y el middleware se definen en la pestaña Flujo.

### Empresas de una interfaz { #companies-of-an-interface }

Kadratis reúne las empresas atendidas por cada entrega. Cuando hay un solo origen y un solo destino, tiene en cuenta las dos aplicaciones (consulte [Aplicaciones](applications.md#panel-de-propiedades)):

- las empresas que el origen y el destino tienen en común;
- sin empresa en común, las empresas de ambas.

Por ejemplo, SAP usado por A, B y C que envía a Salesforce usado por A y B sirve a A y B. Una aplicación de A que envía a una aplicación de B sirve a A y B. Las empresas siguen los cambios de las dos aplicaciones. El campo **Empresas** tiene entonces **Automático** marcado, seguido de estas empresas. Está marcado de forma predeterminada.

**Restringir una interfaz**: cuando las mismas dos aplicaciones intercambian datos distintos para cada empresa, cree una interfaz por empresa y marque sus empresas en el campo **Empresas**. Marcar una empresa desmarca **Automático** y restringe la interfaz a las empresas marcadas. El campo solo ofrece las empresas de las aplicaciones de origen y de destino. Vuelva a marcar **Automático**, o desmarque la última empresa, para volver a las empresas calculadas. Cambiar un origen o un destino se rechaza cuando la restricción nombra una empresa que ya no pertenecería a ninguna aplicación de origen o de destino.

Si los datos son los mismos y solo varían los despliegues según la empresa, conserve una sola interfaz y cree una [instancia](#instances) por empresa.

Una empresa de la restricción que ya no pertenece a ninguna aplicación de origen o de destino lleva un icono de advertencia. Desmárquela para quitarla. El filtro **Empresa fuera de las aplicaciones** de la lista encuentra estas interfaces.

Cuando se quita una empresa de una aplicación, las interfaces restringidas a ella la pierden, o se eliminan cuando era su única empresa. La ficha de la aplicación las lista antes de guardar nada. Consulte [Quitar una empresa](applications.md#removing-a-company).

**Empresas y enlaces**. Un enlace une despliegues que prestan servicio a alguna empresa de su instancia. Se tienen en cuenta las empresas a las que está restringida la instancia o, si no hay restricción, las empresas de la interfaz (consulte [Instancias](#instances)). Al cambiar las empresas de una interfaz, puede que un despliegue ya no preste servicio a ninguna de las empresas de la instancia o que la restricción de una instancia incluya una empresa que la interfaz ya no tiene. En el primer caso se elimina el enlace y en el segundo se quita la empresa de la instancia. Antes de guardar, una ventana muestra los cambios, los tramos que se quedan sin enlace y las conexiones que pierden su interfaz. Se rechaza todo cambio que deje sin empresas la restricción de una instancia. Consulte [Quitar una empresa](applications.md#removing-a-company).

---

### Vista general

La pestaña Vista general contiene la **Especificación**, un documento de texto enriquecido gestionado donde describe la interfaz de principio a fin: contexto de negocio, alcance, contrato, ejemplos. Es el documento narrativo principal de la interfaz.

**Consejo**: Use esta pestaña como su única fuente de verdad para la prosa. Las reglas de mapeo y los tramos técnicos viven en las pestañas dedicadas a continuación; mantenga este documento centrado en la intención, el alcance y el resumen legible para humanos.

---

### Flujo { #flow }

Al crear una interfaz, elija las aplicaciones de origen y destino y la ruta. Para una ruta a través de middleware, seleccione las aplicaciones que transportan los datos. La lista muestra las aplicaciones marcadas como ETL o middleware.

Después de guardar, siga la línea de izquierda a derecha. Sitúe el puntero sobre una salida o selecciónela con el teclado para resaltar las entradas que la alimentan. Un middleware puede enviar datos sin transformarlos.

Las transferencias directas se agrupan. Cada aplicación aparece una vez en cada lado, con un cuadro **Directo** entre los orígenes y los destinos que alimentan. Si SAP envía datos a Formación, Credenciales y Ausencias, la cabecera muestra **Entradas (1) → Salidas (3)**. Los destinos comparten un cuadro solo cuando los alimentan los mismos orígenes. Cuando varias transferencias con etiquetas diferentes comparten una tarjeta, esta muestra sus etiquetas, al igual que el campo **Transferencia**.

El origen, el cuadro y el destino abren la misma ventana. Cuando el cuadro contiene varias transferencias, elija la que desea ver en **Transferencia**, en la parte superior de la ventana.

En la ventana de una entrada, una salida, un middleware o una transferencia directa existente, cada campo se guarda solo: una selección al instante, un texto al salir del campo. La ventana permanece abierta hasta que pulse **Cerrar**. Si un cambio elimina también parámetros de instancias o afecta a reglas de mapeo, Kadratis pide antes una confirmación. **Volver** restablece los campos.

Al añadir una entrada o una salida, o al cambiar entre **Directo** y **Vía middleware**, pulse **Guardar** para aplicar sus elecciones.

Para añadir transferencias directas, haga clic en **Salida** y elija **Directo**. Seleccione la aplicación de destino y una o varias aplicaciones de origen. Con **Entrada**, seleccione la aplicación de origen y una o varias aplicaciones de destino. Si la interfaz tiene un solo origen o un solo destino, Kadratis lo propone. Cada par de aplicaciones tiene su propia transferencia. En una transferencia directa, una regla de mapeo lee los campos de un solo origen. Para combinar campos de varios orígenes en una misma regla, use un middleware.

Con **Vía middleware**, **Entrada** añade una transferencia del origen al middleware y **Salida** una del middleware al destino. Si la interfaz tiene una sola salida detrás del middleware, una nueva entrada se abre en **Vía middleware** y alimenta esa salida, aunque otras entradas ya la alimenten. Si hay varias salidas, el cuadro de diálogo las muestra: marque las que alimenta la nueva entrada.

Elija el middleware en **Flujo**. Si la interfaz ya utiliza uno solo, Kadratis lo preselecciona. En **Instancias**, elija uno de sus despliegues. En una transferencia existente, **Según la instancia** indica que cada instancia puede usar un middleware distinto.

Abra una entrada para elegir sus salidas o una salida para elegir sus entradas. Para quitar una conexión que una regla activa necesita, edite primero la regla en **Mapeo de datos**.

Puede elegir **Directo** desde una entrada existente si es la única que alimenta una salida independiente. Si hay varias salidas posibles, elija la que desea cambiar. La entrada sigue disponible a través del middleware.

Para quitar una entrada, una salida o una transferencia directa, ábrala y pulse **Quitar**. Antes de confirmar, la ventana muestra los enlaces, los vínculos de red y las instancias vacías que se eliminan con ella, los mensajes sin destino y las reglas de mapeo que leen la entrada retirada. Los mensajes y sus reglas se conservan en **Mapeo de datos**. En las reglas indicadas, vuelva a elegir la entrada: el campo muestra **Por definir** hasta entonces. Cuando un cuadro contiene varias transferencias directas, solo se quita la elegida en **Transferencia**. La última entrada y la última salida no tienen el botón **Quitar**: elimine la interfaz en su lugar.

Abra el middleware o la transferencia directa para ver los mensajes enviados a este destino. Elija **Crear un mensaje**, escriba un nombre y pulse **Crear y vincular**. Con **Vincular un mensaje** puede añadir uno existente. **Desvincular** conserva el mensaje y todas sus reglas en **Mapeo de datos**. Pulse **Ver mapeo** junto a un mensaje para abrirlo. En el diagrama, un icono de mensaje en el cuadro central indica que hay mensajes vinculados. Sitúe el puntero sobre él para ver la lista, o púlselo para abrir el primero en **Mapeo de datos**.

#### Cambiar la ruta { #changing-the-route }

Para cambiar una sola entrega, abra su destino. Elija una transferencia directa o un middleware y compruebe las entradas que alimentan ese destino. Por ejemplo, al cambiar la ruta a Formación se conservan las entregas de Credenciales y Ausencias. Revise las reglas y los despliegues afectados antes de confirmar.

Al cambiar el tipo de ruta, el origen, el destino o el middleware, puede aparecer una vista previa. Kadratis exige confirmación siempre que el cambio elimine una instancia o un enlace, o afecte a una regla de mapeo asociada a un tramo que desaparece. La vista previa muestra los siguientes datos.

- Las instancias y los enlaces que se eliminan, o el mensaje **No se elimina nada. Las instancias y sus enlaces se conservan.**
- Las conexiones de red que se quedan sin vínculo con ninguna interfaz
- Los tramos que se sustituyen por los de la nueva ruta, con su tipo de disparador, patrón, formato y nombre de trabajo
- Las reglas de mapeo limitadas a un tramo que desaparece. Elija para cada una un tramo de la nueva ruta o **Eliminar la regla**. Use **Para cada regla sin elección** y **Aplicar** para asignar la misma opción a todas las demás
- Lo que impide el cambio, por ejemplo, un despliegue que no pertenece a la nueva aplicación o una media interfaz incompatible con las nuevas aplicaciones

Si se abre la vista previa, nada se guarda hasta que confirme. Los cambios sin vista previa se guardan de inmediato. Si vuelve atrás sin confirmar, la interfaz se conserva tal como estaba.

---

### Instancias { #instances }

Cada instancia tiene su propio diagrama. Pulse su nombre para contraerlo o expandirlo. Un enlace desde el [mapa de interfaces](interface-map.md) le lleva a la instancia correspondiente. El encabezado indica su entorno. Una instancia de QA puede leer un despliegue de producción.

Abra la entrada o la salida que desea configurar. En una transferencia directa, el origen, el cuadro y el destino abren la misma ventana. En **Direcciones, formato y red**, elija el desencadenador, el patrón y el formato de esta transferencia en esta instancia. Por ejemplo, puede recibir CSV y enviar XML. El navegador recuerda si dejó la sección abierta o cerrada.

La ventana de un enlace existente guarda cada campo por sí sola, como en [Flujo](#flow), y se cierra con **Cerrar**. Un cambio de mayor alcance, por ejemplo en una configuración compartida, pide antes una confirmación.

Las transferencias directas se agrupan por despliegue, en torno a un cuadro **Directo**. Introduzca el nombre del trabajo y **Se ejecuta en** una sola vez para todas las transferencias del cuadro. Cada transferencia conserva sus despliegues, su estado, sus mensajes, sus direcciones y sus conexiones de red.

Un pequeño icono de terminal señala la aplicación o el middleware donde se ejecuta un trabajo. Cuando un trabajo se ejecuta fuera de las aplicaciones dibujadas, o cuando no se ha indicado el lugar, el icono está en el cuadro central. Sitúe el puntero sobre él para ver el nombre del trabajo, y el lugar si está fuera del diagrama. Púlselo para abrir el trabajo.

Las transferencias con nombres de trabajo diferentes se dibujan por separado, cada una con su origen y sus destinos. Lo mismo ocurre con un mismo nombre de trabajo que se ejecuta en lugares distintos. Para separar un destino, ábralo, elija **Solo esta transferencia** en **Se aplica a** e introduzca otro nombre de trabajo. Esta opción aparece cuando el grupo ya tiene un nombre de trabajo. Las transferencias sin nombre de trabajo siguen agrupadas con las demás mientras solo se conozca un nombre de trabajo.

Dos instancias de un mismo entorno pueden usar los mismos despliegues para las mismas empresas, siempre que algo las distinga, casi siempre el nombre del trabajo. Si un cambio las dejara duplicadas, por ejemplo al vaciar un nombre de trabajo, Kadratis lo rechaza e indica las dos instancias. Asigne otro trabajo a una de las dos o elimine una.

Abra el middleware para ver las entradas, los trabajos y la salida de esta ruta. Pulse una fila para editarla. Si el middleware ejecuta un trabajo independiente, elija **Añadir un trabajo técnico**. Esta acción añade un paso al flujo. Configúrelo en cada instancia. Describa el cálculo en **Mapeo de datos**.

El middleware y la transferencia directa usan los mensajes de **Flujo**. En cuanto añada o quite un mensaje aquí, esta instancia tendrá su propia lista para ese destino. Si quita el último mensaje, la lista permanecerá vacía. Elija **Volver a la del flujo** para volver a seguir los cambios del flujo. El icono de mensaje del cuadro central muestra la lista de mensajes de esta instancia. Los cambios en las reglas afectan a todas las rutas que usan el mensaje.

**Pendiente** indica que falta una transferencia. Ábrala para elegir los despliegues. Si la instancia no necesita esa transferencia, elija **Excluir de esta instancia**. Las transferencias **Fuera del alcance** no intervienen en el cálculo del estado ni de las empresas atendidas.

#### Medias interfaces { #half-interfaces }

Una media interfaz es una extracción o una carga compartida por varias interfaces con la misma aplicación de negocio, el mismo middleware y el mismo sentido. Proporciona valores predeterminados para cada enlace. Sus [configuraciones compartidas](#shared-configurations) contienen los despliegues y los valores técnicos. Cada enlace puede tener su propio desencadenador y patrón.

En **Flujo**, abra la entrada o salida y pulse el nombre de la media interfaz para ver su aplicación, middleware, usos e historial. Para eliminar una media interfaz o una configuración sin uso, abra la [pestaña Tramos del middleware](applications.md#legs). Necesita el nivel Administrador en Aplicaciones.

Una media interfaz se crea mediante una [serie](#creating-a-series) con **Compartir el tramo común**, mediante el [archivo de interfaces](#the-interface-file) o con Kad. Para que un mismo trabajo sirva a varias interfaces, abra la entrada o la salida en **Instancias** y elija **Reutilizar procesamiento**. El botón aparece cuando otra instancia ya tiene un procesamiento entre los mismos despliegues y con el mismo formato.

Cuando un tramo usa una media interfaz, la ventana de la entrada o la salida ofrece dos acciones con `applications:member`.

- **Modificar para todas** permite cambiar el nombre y los cuatro valores de la media interfaz. La vista previa enumera las interfaces y las instancias afectadas. Confirme con **Guardar para todas**
- **Hacer independiente** permite que el tramo conserve sus valores actuales como propios. Los enlaces que utilizaban una configuración compartida también conservan sus valores y reciben una copia de sus vínculos a conexiones de red. Las demás interfaces siguen utilizando la media interfaz

#### Añadir o modificar una instancia { #environments }

Con el permiso `applications:member`, elija **Añadir una instancia** y rellene la ventana.

1. **Entorno**: la lista ofrece los entornos donde están desplegadas las aplicaciones de la interfaz.
2. **Estado**: se aplica a la instancia y a todas sus transferencias. Después puede modificar cada transferencia en su propia ventana.
3. **Nombre** y la restricción a determinadas empresas son opcionales.
4. Elija los despliegues de origen y de destino, y el del middleware si lo hay. Si solo hay un despliegue compatible en ese entorno, aparece preseleccionado. Elija expresamente los despliegues de otros entornos. En las transferencias directas, elija un despliegue por aplicación de origen y uno por destino. Puede completar más tarde los tramos pendientes.
5. **Nombre del trabajo** y **Se ejecuta en**: busque el lugar donde se ejecuta el trabajo. La lista empieza por los despliegues que el trabajo lee o alimenta. Siguen las demás aplicaciones desplegadas (un planificador, por ejemplo) y después los servidores (para una tarea programada, por ejemplo). Para elegir o ver un servidor necesita acceso a Infraestructura. Sin ese acceso, el campo indica que el servidor está oculto y no puede modificarlo. Un servidor no se puede eliminar mientras se ejecute un trabajo en él. Si la instancia tiene varios trabajos, abra **Trabajos** para rellenar cada uno.

Para una puesta en marcha conjunta, pulse **Añadir un destino** junto al primer destino y elija cada despliegue adicional. Para iniciar cada centro por separado, cree una instancia por centro.

La instancia está activa en cuanto hay una transferencia activa. Su estado se vuelve a calcular al modificar o retirar una transferencia. Las empresas atendidas dependen de los despliegues. Una restricción reduce el alcance. Una segunda instancia en el mismo entorno requiere otra transferencia u otras empresas. Cambiar solo el nombre o el estado deja la transferencia idéntica.

A la derecha de la cabecera de una instancia, tres iconos permiten añadirle una transferencia, modificarla o eliminarla. Una transferencia va de un despliegue de origen a uno de destino, en uno de los tramos de la interfaz. **Añadir una transferencia** agrega otra a la misma instancia, con otro despliegue u otro trabajo. Dos transferencias entre los mismos despliegues tienen cada una su nombre de trabajo. **Editar** cambia el entorno de la instancia, su nombre y su restricción. Un entorno nuevo conserva los despliegues: revise las diferencias entre entornos y las reglas de mapeo que empiezan o dejan de aplicarse. Al retirar la última transferencia también se elimina la instancia.

#### Despliegues y conexiones de red

Abra una transferencia para consultar los despliegues, el trabajo, la autenticación, las direcciones, el desencadenante, la supervisión y las notas. Un aviso naranja señala un despliegue fuera del entorno o del ámbito de empresas previsto. Un eslabón roto naranja indica una transferencia activa sin conexión de red. Abra el icono para ver las conexiones. Se requiere acceso a Infraestructura. Al quitar el vínculo, la [conexión](connections.md) permanece en el registro.

Para vincular una conexión, pulse **Añadir** en las conexiones de red de la transferencia. La lista ofrece primero las conexiones en las que interviene un servidor del despliegue de origen o de destino. Desmarque **Solo los servidores de estos despliegues** para verlas todas. Si estos servidores no tienen ninguna conexión que ofrecer, la lista muestra todas las conexiones desde el principio.

#### Configuraciones compartidas { #shared-configurations }

Cuando Kadratis proponga un resultado existente, compruebe la tarea, el formato, las direcciones y las conexiones de red. Elija ese resultado para reutilizar el tratamiento o pulse **Mantener independiente**. Al volver al formulario se conservan los datos introducidos. Cada uso mantiene su estado.

El cambio de una dirección compartida afecta a todos los usos de la vista previa, incluso fuera del filtro. Para cambiar solo este uso, pulse primero **Hacer independiente**. Se conservan su configuración y los enlaces a las mismas conexiones.

---

### Mapeo de datos { #data-mapping }

Un mensaje representa un tipo de intercambio, por ejemplo, un pedido o una cancelación. Cada mensaje tiene sus propios grupos y reglas. Seleccione un mensaje en la banda situada encima de las reglas o pulse **Crear un mensaje**. Puede elegir el destino ahora o vincular el mensaje más adelante en **Flujo**. Un mismo mensaje puede tener varios destinos. La línea bajo la banda indica el mensaje abierto y sus destinos. Use el lápiz para cambiarle el nombre y la papelera para eliminarlo. Un mensaje que todavía contiene reglas se conserva: elimine primero sus reglas. Al eliminar un mensaje, se quita de todas las rutas a las que estaba vinculado.

Lea cada regla desde el campo de origen hasta el de destino, pasando por la operación. Puede desplegar o contraer cada grupo por separado. Utilice las flechas de la cabecera para ver más reglas.

Busque por título, grupo o campo. Por ejemplo, al buscar `divisa` puede encontrar la divisa del pedido en la cabecera y el mismo campo de origen en cada línea. Borre el texto de búsqueda para volver a ver todas las reglas.

1. Seleccione **+** junto al grupo o **Añadir regla**. Revise los prefijos sugeridos y complete los nombres de los campos. Puede escribir un campo con su estructura, por ejemplo, `pedido.divisa`.
2. Introduzca un título, una operación y los campos de origen y destino. Los tipos de campo son opcionales. Una regla puede leer varios campos o asignar un valor predeterminado sin origen.
3. Abra **Regla de negocio, condición y alcance** para explicar cuándo se aplica la regla, elegir los entornos y registrar su estado. Una selección vacía abarca todos los entornos declarados. **Implementación y ejemplos** contiene notas técnicas y valores de ejemplo.
4. Guarde la regla. Seleccione su fila para editarla. **Duplicar** prepara una regla independiente con los mismos campos y parámetros. Asígnele un título y revise sus campos antes de guardarla.

Utilice **Gestionar grupos** para crear, cambiar el nombre o eliminar un grupo. **Cabecera** y **Línea** son permanentes. Cambie el grupo de una regla para moverla sin cambiar sus campos. Al eliminar un grupo personalizado, sus reglas aparecen en **Sin grupo**.

---

### Relaciones

La pestaña Relaciones muestra de qué depende esta interfaz y qué depende de ella, junto con sus enlaces y archivos. Primero aparecen los documentos de conocimiento vinculados a la interfaz, después las interfaces anteriores, las interfaces posteriores, y los enlaces y archivos. La insignia de la pestaña cuenta las interfaces anteriores y posteriores, y los enlaces y archivos. Los documentos de conocimiento no se cuentan.

**Interfaces anteriores** e **Interfaces posteriores**: una tabla cada una, con la referencia (`INT-4`), el nombre, la aplicación de origen, la aplicación de destino y el ciclo de vida. Haga clic en una fila para abrir la interfaz. Una interfaz retirada sigue en la lista, con su fila en gris. Use estas secciones para documentar un orden, por ejemplo "La sincronización de pedidos debe ejecutarse antes que la sincronización de facturas".

Una dependencia va en un solo sentido. Si añade la interfaz B como anterior a la interfaz A, B aparece como anterior solo en A. A no aparece como posterior en B.

**Añadir y quitar interfaces** (`applications:member`): **Añadir**, a la derecha de una sección, abre una búsqueda de interfaces. Escriba un nombre o una referencia y elija un resultado: el vínculo se guarda al instante. La búsqueda excluye esta interfaz y las interfaces que ya están en la sección. Para quitar un vínculo, pase el cursor sobre la fila y haga clic en la cruz del final. Quitar un vínculo no elimina ninguna de las dos interfaces. Los lectores ven las tablas en solo lectura.

**Enlaces y archivos**: los enlaces web de la interfaz (especificaciones, páginas de documentación, paneles de monitorización) y sus archivos, una fila cada uno con su nombre, el dominio del enlace o el tamaño del archivo, y la fecha en que se añadió. Haga clic en un enlace para abrirlo en una pestaña nueva, o en un archivo para descargarlo. Con `applications:member`:

- **Añadir enlace** abre un diálogo para una URL y un nombre opcional; el enlace se guarda al instante. Para cambiar un enlace, pase el cursor sobre su fila y haga clic en el lápiz.
- **Adjuntar archivo** abre el selector de archivos. También puede soltar archivos en la sección.
- Para quitar un enlace o un archivo, pase el cursor sobre la fila y haga clic en la cruz. Quitar un enlace muestra un mensaje y ofrece **Deshacer**, que vuelve a crear el enlace. Eliminar un archivo pide confirmación antes.

**Consejo**: Adjunte la especificación y los documentos de mapeo a la interfaz, para que las personas que la operan los encuentren en un solo lugar.

---

## Copiar interfaces

Hay tres formas de copiar interfaces en Kadratis.

### Duplicar Interfaz (desde la cuadrícula de Interfaces)

Use esto cuando desee una copia independiente de una interfaz, típicamente para crear una integración similar entre las mismas o diferentes aplicaciones.

1. Seleccione una interfaz en la cuadrícula
2. Haga clic en **Duplicar interfaz**
3. Elija si copiar los enlaces de entorno:
   - **Sin enlaces**: Una copia limpia: solo la definición de la interfaz, los tramos, los responsables y los metadatos
   - **Con enlaces** incluye también las instancias y sus enlaces. Revise la descripción de la copia antes de confirmar.
4. Si lo necesita, elija una empresa en **Para una empresa** (vea más abajo). **No, conservar sus empresas** es el valor por defecto

Los grupos y las reglas de mapeo conservan su orden. Las asignaciones de campos, las condiciones y los lugares de procesamiento se refieren a los pasos correspondientes de la copia. Para elegir una empresa necesita permiso de lectura de empresas. Si la interfaz cambia antes de confirmar, revise las opciones de copia actualizadas.

Una copia con enlaces conserva los despliegues, la configuración, los estados, las exclusiones y los enlaces de red. Es independiente del original.

**Para una empresa**: úselo cuando las mismas dos aplicaciones intercambian los mismos datos para otra empresa, en otros despliegues. El campo ofrece las empresas del origen y del destino, y aparece cuando tienen alguna. La copia se restringe a la empresa elegida. Cada enlace copiado pasa, lado por lado, al despliegue que sirve a la empresa en su entorno: entre los que la sirven, el que tiene menos empresas. Un lado cuya aplicación no usa la empresa conserva su despliegue, igual que los del middleware.

Si marca **Copiar enlaces de entorno** y elige una empresa, **Instancias que copiar** muestra todas las instancias de la interfaz, marcadas por defecto. Desmarque las que desee excluir. Antes de confirmar, revise en el diálogo los resultados de cada instancia.

- Los enlaces que se copian a los despliegues de la empresa, cada uno con su tramo y sus dos despliegues
- Los enlaces que se omiten y el motivo. En uno de los extremos hay varios despliegues igualmente adecuados para la empresa o ninguno que le preste servicio
- **Ninguno de sus enlaces se puede copiar: esta instancia no se crea.**
- **No copiado (fuera de la selección)** indica las instancias que ha desmarcado

**Qué se copia**:

| Datos | Copiado |
|-------|---------|
| Definición de la interfaz (nombre, apps, tipo de ruta) | Sí |
| Tramos (extract / transform / load / direct) | Sí |
| Aplicaciones middleware | Sí |
| Responsables (negocio e IT) | Sí |
| Empresas de la restricción | Sí |
| Dependencias | Sí |
| Identificadores clave | Sí |
| Enlaces a URLs externas | Sí |
| Residencia de datos | Sí |
| Especificación | Sí, con sus imágenes |
| Instancias y enlaces | Opcional |
| Grupos y reglas de mapeo | Sí |
| Adjuntos | No |

La copia recibe su propia referencia. En español, su nombre termina en « - copia ». El código de interfaz conserva el sufijo técnico `-copy`. Un código vacío sigue vacío.

### Crear una serie { #creating-a-series }

Use **Crear una serie** en el encabezado de una interfaz cuando una aplicación envíe los mismos datos a varias aplicaciones o los reciba de varias. La interfaz de partida sirve de modelo. Para utilizar el botón necesita `applications:member`.

Elija un extremo de un flujo. Cada nueva aplicación recibe una copia de la interfaz. Los demás flujos se mantienen. Asigne un nombre a cada copia y elija los nuevos despliegues. Revise la vista previa antes de crear la serie.

Si la ventana pregunta qué aplicaciones envían o reciben datos, siga los pasos de la serie sencilla.

1. En **Esta interfaz**, elija **Alimenta varios destinos** (se mantiene el origen y cambian los destinos) o **Recibe de varios orígenes**
2. En **Aplicaciones del otro lado**, elija las aplicaciones. Se crea una fila por aplicación
3. En **Crear o completar una interfaz**, elija para cada fila una **Nueva interfaz**, con su nombre y un código de negocio opcional, o una interfaz existente con la misma ruta entre las dos aplicaciones. Elija después el despliegue de la aplicación de la fila para cada instancia del modelo. Los despliegues del entorno de la instancia aparecen primero
4. En una ruta vía middleware, **Compartir el tramo común** permite usar la misma media interfaz en toda la serie. Si el tramo era privado, solo los enlaces reutilizados por la serie se convierten en configuraciones compartidas. Sus vínculos a conexiones de red pasan a esas configuraciones. Si el tramo ya se compartía, sus enlaces privados siguen siendo privados
5. **Verificar** muestra la vista previa fila por fila. Revise la interfaz que se crea o completa, cada nueva instancia y sus enlaces con sus entornos reales y sus diferencias, lo que falta por completar y el alcance del tramo compartido. Confirme con **Crear N interfaces** o **Completar las interfaces**

La nueva interfaz toma del modelo la ruta, el middleware, el tipo de interfaz, la categoría de datos, el propósito y el proceso de negocio, la clasificación de datos, los campos de datos personales, los objetos de negocio, los principales casos de uso y las reglas funcionales. Solo el tramo del lado que se mantiene conserva sus valores. La serie no copia puntos de conexión, transformaciones, mapeos, vínculos a conexiones de red ni dependencias. Las instancias que reutilizan una configuración compartida usan directamente sus puntos de conexión y sus vínculos a conexiones de red. Una serie admite hasta 50 filas, 10 instancias por fila y 100 instancias en total.

### Migración de versión (desde el versionado de aplicaciones)

Use esto al actualizar una aplicación a una nueva versión y necesite migrar interfaces a la nueva versión. Consulte [Aplicaciones > Gestión de versiones](applications.md#gestion-de-versiones) para más detalles.

**Diferencias clave respecto a Duplicar**:

| Aspecto | Duplicar | Migración de versión |
|---------|----------|----------------------|
| Propósito | Crear copia independiente | Migrar a nueva versión de la app |
| Referencias de app | Sin cambios | Actualizadas a la nueva versión |
| Referencias de middleware | Sin cambios | Actualizadas si la app es middleware |
| Dependencias | Copiadas | No copiadas |
| Enlaces | Opcional (despliegues sin cambios, o los de la empresa elegida) | Opcional (despliegues mapeados a la nueva app) |
| Ciclo de vida | Preservado | Restablecido a Propuesto |
| Sufijo de nombre | " - copia" | " (nueva versión)" |

---

## Preguntar al asistente

Pregunte a Kad qué instancias tiene una interfaz, en qué entornos están y qué despliegues utilizan sus enlaces, tramo por tramo.

[Kad](ai-assistant.md) lee el tipo de cada interfaz y puede encontrar interfaces por tipo. También lee sus empresas, calculadas o restringidas. Puede restringir una interfaz a algunas empresas, o quitar la restricción, como una vista previa que usted aprueba. Cuando el cambio elimina enlaces, la vista previa los lista, y la aprobación los comprueba de nuevo. Ese cambio no se puede deshacer: cambie de nuevo las empresas con una nueva vista previa.

Kad puede mover una instancia a otro entorno sin cambiar sus despliegues. Puede compartir un enlace guardado en una media interfaz o preparar una serie para crear o completar interfaces. Revise la vista previa y apruebe el cambio. También puede pedir a Kad que cambie una ruta. Indíquele qué reglas de mapeo debe trasladar a un nuevo tramo y cuáles debe eliminar. Antes de aprobar, revise las instancias, los enlaces y los vínculos a conexiones de red afectados.

Pida a Kad que cambie el estado de un solo uso. Si el mismo tramo se utiliza varias veces, pida a Kad la lista de usos de la instancia e indique el número deseado. Revise los despliegues y el estado propuesto antes de aprobar el cambio.

---

## Consejos

- **Documente primero el "por qué"**: Use la **Especificación** de la pestaña Vista general para capturar la intención antes de sumergirse en tramos y enlaces.
- **Use el panel lateral desde cualquier pestaña**: Responsables, criticidad, indicador PII y el resto persisten inmediatamente, de modo que puede actualizarlos mientras revisa reglas o enlaces.
- **Una interfaz, varios entornos**. Use una sola interfaz con una instancia por entorno. Añada más instancias cuando las sedes o las empresas utilicen sus propios despliegues.
- **Comparta lo que tengan en común**: si un mismo trabajo sirve a varias interfaces, elija **Reutilizar procesamiento** en **Instancias**. Al crear una serie, **Compartir el tramo común** asigna la misma media interfaz a todas sus interfaces.
- **Agrupe sus reglas de mapeo**: Para interfaces con más de un puñado de campos, organice las reglas en grupos de mapeo (Cabecera, Líneas de detalle, Pie, etc.). Hace que la revisión y el análisis de impacto sean mucho más fáciles.
- **Mantenga el middleware explícito**: Si los datos fluyen a través de middleware, defina el tipo de ruta como **Vía middleware** en la pestaña Flujo y elija las aplicaciones middleware. El Mapa de interfaces renderizará entonces la ruta de datos real.
- **Duplique las interfaces similares**. Para crear una interfaz parecida a otra, use **Duplicar interfaz** y modifique lo que cambie. Si hay un emisor y varios destinatarios, use **Crear una serie**.
- **Vincule los enlaces a las conexiones de red**. En la ventana de cada enlace, asócielo a su conexión de red para poder seguir la ruta desde la interfaz de negocio hasta la conexión de red.
