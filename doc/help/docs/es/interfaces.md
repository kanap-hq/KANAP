# Interfaces

Las interfaces documentan los flujos lógicos de datos entre sus aplicaciones. Cada interfaz representa una integración de negocio (qué datos se intercambian y por qué), independientemente de cómo se implemente. El espacio de trabajo le permite describir la interfaz, dibujar sus flujos, documentar cómo funcionan en cada entorno mediante sus instancias, precisar los mensajes y el mapeo de sus campos, y vincular interfaces, documentos y archivos adjuntos relacionados.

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

Busque una aplicación, la etiqueta de un flujo, el nombre de un trabajo, el título de una regla de mapeo o un campo mapeado. Cada interfaz aparece una sola vez. Para ver o modificar enlaces de red necesita permiso de lectura en Infraestructura. Kadratis vuelve a comprobar sus permisos al confirmar el cambio.

**Columnas predeterminadas**:

- **Referencia**: La referencia que asigna Kadratis (`INT-4`)
- **Nombre**: Nombre de la interfaz
- **Entornos** muestra con puntos de colores los entornos en los que la interfaz tiene una instancia (p. ej., PROD, QA, DEV)
- **App de origen** y **App de destino** muestran todas las aplicaciones de origen y de destino.
- **Tipo de ruta** muestra ambos tipos cuando unos flujos son directos y otros pasan por middleware. La interfaz aparece con cualquiera de los dos filtros.
- **Middleware** muestra las aplicaciones intermedias en orden alfabético.
- **Patrón** y **Formato** reúnen los valores de todos los tramos. Pase el cursor sobre la celda para ver la lista completa.
- **Empresas**: Las empresas para las que funcionan sus instancias, en todos los entornos. **Todo el grupo** sustituye a una lista que nombraría todas las empresas en uso. Una interfaz sin instancia en uso muestra las empresas a las que podría servir (consulte [Empresas de una interfaz](#companies-of-an-interface))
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
- **Tramos** indica el número de tramos configurados en sus instancias
- **Instancias** indica cuántas instancias tiene
- **Medias interfaces** indica cuántas [medias interfaces](#half-interfaces) utilizan sus tramos

Los puntos de **Entornos** y los cuatro recuentos siguen los filtros **Entorno** y **Despliegues** situados encima de la cuadrícula. Pase el cursor sobre el encabezado de un recuento para ver los detalles o haga clic en él para ordenar la lista.

**Filtrado**:

- Búsqueda rápida por nombre, referencia, código de interfaz o finalidad empresarial
- Filtros de columna en las columnas de texto
- En **Middleware**, seleccione una o varias aplicaciones. Cada interfaz que utiliza al menos una de ellas aparece una sola vez. La referencia (`APP-7`) distingue las aplicaciones con el mismo nombre. Seleccione **Sin middleware** para buscar interfaces sin middleware asignado. Combine este filtro con **Tipo de ruta** para acotar los resultados.
- En **Patrón** o **Formato** basta con que coincida uno de los valores seleccionados. Al combinar REST y XML, encontrará las interfaces que utilizan ambos, aunque sea en tramos distintos. Cada interfaz aparece una sola vez.
- **Empresas** y **Restringida a** filtran por empresa. **Ninguna** encuentra las interfaces sin empresa
- **Empresa fuera de las aplicaciones** filtra por **Sí** para encontrar las restricciones que revisar
- **Ciclo de vida**, **Criticidad**, **Proceso de negocio**, **Tipo de interfaz**, **Categoría de datos** y **Contiene PII** usan filtros de casillas, así que puede elegir varios valores a la vez. Los filtros **Criticidad**, **Tipo de interfaz** y **Categoría de datos** ofrecen también **(Vacío)** para las interfaces sin valor

Encima de la cuadrícula, dos filtros se aplican a las [instancias](#instances) de las interfaces. La cruz los borra.

- **Entorno** es el entorno de la instancia (**Todos** por defecto)
- **Despliegues** se refiere al lugar donde están los despliegues de la instancia (**Todos** por defecto)
    - **Fuera del entorno de la instancia** encuentra, por ejemplo, una instancia de QA que lee datos de un origen de producción
    - **Entre dos entornos** encuentra una instancia con un tramo que va de un entorno a otro
    - **Al menos uno en Prod**, y lo mismo para cada entorno, encuentra las instancias que usan allí un despliegue

Una misma instancia debe cumplir los dos filtros. Por ejemplo, elija **QA** en **Entorno** y **Al menos uno en Prod** en **Despliegues** para buscar pruebas que utilizan sistemas de producción. Una interfaz con una instancia de producción independiente solo aparece si su instancia de QA también utiliza producción. El [Mapa de interfaces](interface-map.md) y la pestaña **Tramos** de una aplicación middleware tienen los mismos filtros.

**Ordenación**:

- **Criticidad** se ordena por gravedad, en el orden de los niveles de [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Las interfaces sin valor van al final

**Acciones**:

- **Añadir interfaz**: Crear una nueva interfaz (requiere `applications:member`)
- **Duplicar interfaz**: Crear una copia de una interfaz seleccionada (requiere `applications:member`). Seleccione exactamente una fila para activar esta acción. Un diálogo le permite elegir si copiar las instancias, y si la copia se hace para una empresa; consulte [Copiar interfaces](#copiar-interfaces) más abajo.
- **Eliminar** quita las interfaces seleccionadas (requiere `applications:admin`). Antes de la confirmación, la ventana muestra como conservadas las interfaces que tienen instancias. Marque **Eliminar también las instancias** para eliminarlas con sus instancias; sus conexiones se conservan. El mensaje nombra después las interfaces eliminadas y las conservadas, con el motivo.
- **Importar** y **Exportar** permiten leer y generar el [archivo de interfaces](#the-interface-file)

### Por media interfaz

Elija **Por media interfaz** encima de la cuadrícula para agrupar los resultados por tramo compartido. Despliegue un grupo para ver las interfaces que lo utilizan. **Sin media interfaz** agrupa las demás. Elija **Por interfaz** para volver a la lista. Ambas vistas utilizan la misma búsqueda, los mismos filtros de columna, **Entorno** y **Despliegues**.

**Ver las N en la lista** vuelve a la lista filtrada por esa media interfaz. El filtro se muestra como una etiqueta con el texto **Media interfaz** seguido del nombre y un botón para borrarlo. Al abrir una interfaz desde un grupo, las flechas de anterior y siguiente de su ficha permiten recorrer las interfaces de ese grupo.

---

## El archivo de interfaces { #the-interface-file }

El archivo de interfaces puede ser un CSV o un libro de Excel de una sola hoja. Cada fila describe una interfaz, un tramo, una media interfaz, una configuración compartida, una instancia, un tramo configurado en una instancia o un vínculo a una conexión de red. La columna `row_type` identifica el tipo de fila. Los nombres de las columnas se mantienen en inglés en todos los idiomas. Para los valores de las listas de configuración, el archivo utiliza códigos. En una interfaz, `interface_type` y `data_category` son opcionales.

Con el nivel Lector en Aplicaciones, use **Exportar** para descargar los resultados en CSV o Excel. La exportación respeta la búsqueda, los filtros de columna, **Entorno**, **Despliegues** y el filtro por media interfaz. Incluye los tramos, las instancias con sus configuraciones, las medias interfaces y las configuraciones compartidas. Para incluir los vínculos a conexiones de red y los servidores que ejecutan trabajos necesita acceso de lectura a Infraestructura. Un mensaje le avisa si se han omitido.

Los intercambios sencillos conservan el formato habitual. Si una instancia utiliza varias veces el mismo tramo, por ejemplo, Kadratis añade filas para describir los vínculos entre los pasos. La columna `file_version` indica entonces 2. Puede comprobar este archivo en el mismo espacio de trabajo. Conserve todas las filas, columnas y referencias en una sola hoja. Con el editor ampliado puede cambiar el estado de un uso, la configuración de un tratamiento privado o la selección de una entrada existente. Revise el informe antes de cargar los cambios. Kadratis calcula el estado de la instancia a partir de sus usos.

Para trasladar todo el espacio de trabajo con las asignaciones de campos, pida al administrador que transfiera el entorno completo con el historial de auditoría.

Con el nivel Miembro en Aplicaciones, haga clic en **Importar** y seleccione un archivo o arrástrelo a **Importar el archivo de interfaces**. Si el archivo contiene vínculos a conexiones de red o servidores que ejecutan trabajos, también necesita acceso de lectura a Infraestructura.

1. Revise el informe. Enumera los registros que se crearán o actualizarán y explica por qué se han rechazado ciertas filas. **Por confirmar** señala las filas que utilizan un despliegue fuera del entorno de su instancia. También muestra a cuántas otras interfaces afecta un cambio en una media interfaz o en una configuración compartida.
2. Haga clic en **Cargar** o, si el informe indica cambios que requieren confirmación, en **Confirmar y cargar**.

Puede importar hasta 100 interfaces por archivo. Una sola fila rechazada impide importar todo el archivo. Cargar dos veces los mismos datos no genera duplicados. Los registros que se omiten del archivo se conservan. Si los datos cambian tras la comprobación, revise el informe actualizado antes de volver a cargarlos.

Exporte algunas interfaces sencillas para usarlas como plantilla.

---

## El espacio de trabajo de Interfaces

Haga clic en cualquier fila para abrir el espacio de trabajo. Edite el nombre en el encabezado y las propiedades de la interfaz en el panel derecho. Tres de sus seis pestañas describen el intercambio, de la idea al detalle:

- **Flujo** dibuja los flujos lógicos: las entradas, las salidas y lo que lleva los datos entre ellas
- **Instancias** documenta cómo funcionan esos flujos en cada entorno: despliegues, trabajos, direcciones y conexiones de red
- **Mapeo de datos** precisa los mensajes que circulan y los campos que contienen

**Vista general** contiene la especificación, **Relaciones** los vínculos con otros registros e **Historial** los [cambios del registro](record-history.md).

**Valores que ya no se proponen**: el tipo de interfaz, la categoría de datos, el ciclo de vida, la criticidad, la clasificación de datos, y el estado y el modo de autenticación de una instancia ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las interfaces y las instancias que ya lo tienen, que lo conservan al guardarse. Los demás no pueden tomarlo, ni en esta página ni a través de Kad. En la pestaña **Flujo**, un disparador, un patrón o un formato que ya no se propone sigue disponible mientras un tramo de la interfaz lo tenga.

El encabezado ofrece **Ver en el mapa**, **Crear una serie** (consulte [Crear una serie](#creating-a-series)) y **Eliminar**, el icono de papelera con el nombre en la información emergente (`applications:admin`). La confirmación realiza la misma comprobación que **Eliminar** en la lista e indica que la acción no se puede deshacer. Si la interfaz tiene instancias, lo indica y ofrece **Eliminar también las instancias**. Marque esta opción para habilitar la eliminación. Se eliminan la interfaz y sus instancias, y se conservan las conexiones. Después se vuelve a abrir la lista.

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

Por ejemplo, SAP usado por A, B y C que envía a Salesforce usado por A y B sirve a A y B. Una aplicación de A que envía a una aplicación de B sirve a A y B. Las empresas siguen los cambios de las dos aplicaciones. El campo **Empresas** tiene entonces **Automático** marcado, seguido de estas empresas. Está marcado de forma predeterminada. Cuando se sirve a todas las empresas en uso del espacio de trabajo, las pantallas indican **Todo el grupo** en lugar de enumerarlas.

**Restringir una interfaz**: cuando las mismas dos aplicaciones intercambian datos distintos para cada empresa, cree una interfaz por empresa y marque sus empresas en el campo **Empresas**. Marcar una empresa desmarca **Automático** y restringe la interfaz a las empresas marcadas. El campo solo ofrece las empresas de las aplicaciones de origen y de destino. Vuelva a marcar **Automático**, o desmarque la última empresa, para volver a las empresas calculadas. Cambiar un origen o un destino se rechaza cuando la restricción nombra una empresa que ya no pertenecería a ninguna aplicación de origen o de destino.

Si los datos son los mismos y solo varían los despliegues según la empresa, conserve una sola interfaz y cree una [instancia](#instances) por empresa.

Una empresa de la restricción que ya no pertenece a ninguna aplicación de origen o de destino lleva un icono de advertencia. Desmárquela para quitarla. El filtro **Empresa fuera de las aplicaciones** de la lista encuentra estas interfaces.

Cuando se quita una empresa de una aplicación, las interfaces restringidas a ella la pierden, o se eliminan cuando era su única empresa. La ficha de la aplicación las lista antes de guardar nada. Consulte [Quitar una empresa](applications.md#removing-a-company).

**Empresas e instancias**. Cada tramo de una instancia une despliegues que prestan servicio a alguna empresa de esa instancia. Se tienen en cuenta las empresas a las que está restringida la instancia o, si no hay restricción, las empresas de la interfaz (consulte [Instancias](#instances)). Al cambiar las empresas de una interfaz, puede que un despliegue ya no preste servicio a ninguna de las empresas de la instancia o que la restricción de una instancia incluya una empresa que la interfaz ya no tiene. En el primer caso se retira el tramo de su instancia y en el segundo se quita la empresa de la instancia. Antes de guardar, una ventana muestra las instancias afectadas, los tramos que se quedan sin instancia y las conexiones que pierden su interfaz. Se rechaza todo cambio que deje sin empresas la restricción de una instancia. Consulte [Quitar una empresa](applications.md#removing-a-company).

---

### Vista general

La pestaña Vista general contiene la **Especificación**, un documento de texto enriquecido gestionado donde describe la interfaz de principio a fin: contexto de negocio, alcance, contrato, ejemplos. Es el documento narrativo principal de la interfaz.

**Consejo**: Use esta pestaña como su única fuente de verdad para la prosa. Las reglas de mapeo y los tramos técnicos viven en las pestañas dedicadas a continuación; mantenga este documento centrado en la intención, el alcance y el resumen legible para humanos.

---

### Flujo { #flow }

Al crear una interfaz, elija las aplicaciones de origen y destino y la ruta. Para una ruta a través de middleware, seleccione las aplicaciones que transportan los datos. La lista muestra las aplicaciones marcadas como ETL o middleware.

Después de guardar, siga la línea de izquierda a derecha. Sitúe el puntero sobre una salida o selecciónela con el teclado para resaltar las entradas que la alimentan. Un middleware puede enviar datos sin transformarlos.

Los flujos directos se agrupan. Cada aplicación aparece una vez en cada lado, con un cuadro **Directo** entre los orígenes y los destinos que alimentan. Si SAP envía datos a Formación, Credenciales y Ausencias, el diagrama muestra una entrada y tres salidas. Los destinos comparten un cuadro solo cuando los alimentan los mismos orígenes. Cuando varios flujos con etiquetas diferentes comparten una tarjeta, esta muestra sus etiquetas, al igual que el campo **Flujo**.

El origen, el cuadro y el destino abren la misma ventana. Cuando el cuadro contiene varios flujos, elija el que desea ver en **Flujo**, en la parte superior de la ventana.

En la ventana de una entrada, una salida, un middleware o un flujo directo existente, cada campo se guarda solo: una selección al instante, un texto al salir del campo. La ventana permanece abierta hasta que pulse **Cerrar**. Si un cambio elimina también parámetros de instancias o afecta a reglas de mapeo, Kadratis pide antes una confirmación. **Volver** restablece los campos.

Para añadir un origen, pulse **+** junto a **Entradas**. Para añadir un destino, pulse **+** junto a **Salidas**. Al añadir uno, o al cambiar entre **Directo** y **Vía middleware**, pulse **Guardar** para aplicar sus elecciones.

- Con **Directo**, el **+** de las salidas pide la aplicación de destino y una o varias aplicaciones de origen. El de las entradas pide la aplicación de origen y una o varias aplicaciones de destino. Si la interfaz tiene un solo origen o un solo destino, Kadratis lo propone. Cada par de aplicaciones tiene su propio flujo. En un flujo directo, una regla de mapeo lee los campos de un solo origen. Para combinar campos de varios orígenes en una misma regla, use un middleware.
- Con **Vía middleware**, una entrada nueva va del origen al middleware y una salida nueva del middleware al destino. Si la interfaz tiene una sola salida detrás del middleware, una nueva entrada se abre en **Vía middleware** y alimenta esa salida, aunque otras entradas ya la alimenten. Si hay varias salidas, la ventana las muestra: marque las que alimenta la nueva entrada.

Elija el middleware en **Flujo**. Si la interfaz ya utiliza uno solo, Kadratis lo preselecciona. En **Instancias**, elija uno de sus despliegues. En un flujo existente, **Según la instancia** indica que cada instancia puede usar un middleware distinto.

Abra una entrada para elegir sus salidas o una salida para elegir sus entradas. Para quitar una conexión que una regla activa necesita, edite primero la regla en **Mapeo de datos**.

Puede elegir **Directo** desde una entrada existente si es la única que alimenta una salida independiente. Si hay varias salidas posibles, elija la que desea cambiar. La entrada sigue disponible a través del middleware.

Para quitar una entrada, una salida o un flujo directo, ábralo y pulse **Quitar**. Antes de confirmar, la ventana muestra las configuraciones, los vínculos de red y las instancias vacías que se eliminan con él, los mensajes sin destino y las reglas de mapeo que leen la entrada retirada. Los mensajes y sus reglas se conservan en **Mapeo de datos**. En las reglas indicadas, vuelva a elegir la entrada: el campo muestra **Por definir** hasta entonces. Cuando un cuadro contiene varios flujos directos, solo se quita el elegido en **Flujo**. La última entrada y la última salida no tienen el botón **Quitar**: elimine la interfaz en su lugar.

Abra el middleware o el flujo directo para ver los mensajes enviados a este destino. Elija **Crear un mensaje**, escriba un nombre y pulse **Crear y vincular**. Con **Vincular un mensaje** puede añadir uno existente. **Desvincular** conserva el mensaje y todas sus reglas en **Mapeo de datos**. Pulse **Ver mapeo** junto a un mensaje para abrirlo. En el diagrama, un icono de mensaje en el cuadro central indica que hay mensajes vinculados. Sitúe el puntero sobre él para ver la lista, o púlselo para abrir el primero en **Mapeo de datos**.

#### Cambiar la ruta { #changing-the-route }

Para cambiar una sola entrega, abra su destino. Elija **Directo** o un middleware y compruebe las entradas que alimentan ese destino. Por ejemplo, al cambiar la ruta a Formación se conservan las entregas de Credenciales y Ausencias. Revise las reglas y los despliegues afectados antes de confirmar.

Al cambiar el tipo de ruta, el origen, el destino o el middleware, puede aparecer una vista previa. Kadratis exige confirmación siempre que el cambio elimine una instancia o la configuración de un tramo, o afecte a una regla de mapeo asociada a un tramo que desaparece. La vista previa muestra los siguientes datos.

- Las instancias y las configuraciones que se eliminan, o el mensaje **No se elimina nada. Las instancias y sus configuraciones se conservan.**
- Las conexiones de red que se quedan sin vínculo con ninguna interfaz
- Los tramos que se sustituyen por los de la nueva ruta, con su tipo de disparador, patrón, formato y nombre de trabajo
- Las reglas de mapeo limitadas a un tramo que desaparece. Elija para cada una un tramo de la nueva ruta o **Eliminar la regla**. Use **Para cada regla sin elección** y **Aplicar** para asignar la misma opción a todas las demás
- Lo que impide el cambio, por ejemplo, un despliegue que no pertenece a la nueva aplicación o una media interfaz incompatible con las nuevas aplicaciones

Si se abre la vista previa, nada se guarda hasta que confirme. Los cambios sin vista previa se guardan de inmediato. Si vuelve atrás sin confirmar, la interfaz se conserva tal como estaba.

---

### Instancias { #instances }

Una instancia es una forma en que funciona la interfaz: en un entorno, con sus despliegues, sus trabajos y sus direcciones. Cada instancia tiene su propio diagrama. Pulse su nombre para contraerlo o expandirlo. Un enlace desde el [mapa de interfaces](interface-map.md) le lleva a la instancia correspondiente. El encabezado indica su entorno. Una instancia de QA puede leer un despliegue de producción.

Abra el origen o el destino que desea configurar. En un flujo directo, el origen, el cuadro y el destino abren la misma ventana. En **Direcciones, formato y red**, elija el desencadenador, el patrón y el formato de este tramo en esta instancia. Por ejemplo, puede recibir CSV y enviar XML. El navegador recuerda si dejó la sección abierta o cerrada.

La ventana de un tramo existente guarda cada campo por sí sola, como en [Flujo](#flow), y se cierra con **Cerrar**. Un cambio de mayor alcance, por ejemplo en una configuración compartida, pide antes una confirmación.

**Pendiente** indica que falta un tramo. Ábralo para elegir los despliegues. Si la instancia no necesita ese tramo, elija **Excluir de esta instancia**. Los tramos **Fuera del alcance** no intervienen en el cálculo del estado ni de las empresas atendidas.

##### Orígenes y destinos { #sources-and-destinations }

Una instancia puede usar varios despliegues de una misma aplicación, por ejemplo los dos despliegues de producción de un sistema de fábrica. Pulse **+** junto a **Entradas** (**Añadir un origen**) o a **Salidas** (**Añadir un destino**) y elija el despliegue, su estado y, si lo conoce, su trabajo. Kadratis lo conecta a todos los flujos que su aplicación ya tiene en esta instancia. El **+** está presente mientras quede un despliegue libre en el entorno de la instancia.

Vía un middleware, un destino lee todos los despliegues de cada uno de sus orígenes: **Recibe datos de** indica **Todos los despliegues**. Elija uno o varios despliegues para leer solo esos.

##### Trabajos { #jobs }

Introduzca el **Nombre del trabajo** y, en **Se ejecuta en**, la aplicación o el servidor que lo ejecuta. El trabajo es opcional.

- **Directo**: introduzca el trabajo una sola vez para todos los flujos del cuadro. Cada flujo conserva sus despliegues, su estado, sus mensajes, sus direcciones y sus conexiones de red. Los flujos con nombres de trabajo diferentes se dibujan por separado, cada uno con su origen y sus destinos. Lo mismo ocurre con un mismo nombre de trabajo que se ejecuta en lugares distintos. Los flujos sin nombre de trabajo siguen agrupados con los demás mientras solo se conozca un nombre de trabajo.
- **Middleware**: un único cuadro muestra el middleware y los destinos que alimenta. Su ventana muestra los trabajos que ejecuta. **Se ejecuta en** ofrece primero el middleware, los orígenes que lo alimentan y los destinos que alimenta. **Añadir un trabajo** agrega otro a continuación: los trabajos se ejecutan en el orden mostrado. Describa el cálculo en **Mapeo de datos**.
- **Origen o destino detrás de un middleware**: su ventana muestra su propio trabajo y los trabajos del middleware que se ejecutan en su despliegue. **Añadir un trabajo** agrega un trabajo del middleware que se ejecuta allí.

Cuando un cuadro alimenta varios destinos, **Se aplica a** indica si el trabajo sirve a todos o **Solo este flujo**. El campo está disponible en cuanto se introduce un nombre de trabajo. Para separar un destino, ábralo, elija **Solo este flujo** e introduzca otro nombre de trabajo. La flecha al final de un trabajo abre sus detalles. La cruz lo quita.

Un pequeño icono de terminal señala la aplicación o el middleware donde se ejecutan trabajos. Cuando un trabajo directo se ejecuta fuera de las aplicaciones dibujadas, o cuando no se ha indicado el lugar, el icono está en el cuadro central. Sitúe el puntero sobre él para ver los nombres de los trabajos, y el lugar si está fuera del diagrama. Púlselo para abrir la ventana que los muestra.

Dos instancias de un mismo entorno pueden usar los mismos despliegues para las mismas empresas, siempre que algo las distinga, casi siempre el nombre del trabajo. Si un cambio las dejara duplicadas, por ejemplo al vaciar un nombre de trabajo, Kadratis lo rechaza e indica las dos instancias. Asigne otro trabajo a una de las dos o elimine una.

##### Mensajes de una instancia { #instance-messages }

El middleware y el flujo directo usan los mensajes de **Flujo**. En cuanto añada o quite un mensaje aquí, esta instancia tendrá su propia lista para ese destino. Si quita el último mensaje, la lista permanecerá vacía. Elija **Volver a la del flujo** para volver a seguir los cambios del flujo. El icono de mensaje del cuadro central muestra la lista de mensajes de esta instancia. Los cambios en las reglas afectan a todas las rutas que usan el mensaje.

#### Medias interfaces { #half-interfaces }

Una media interfaz es una extracción o una carga compartida por varias interfaces con la misma aplicación de negocio, el mismo middleware y el mismo sentido. Proporciona valores predeterminados para cada instancia. Sus [configuraciones compartidas](#shared-configurations) contienen los despliegues y los valores técnicos. Cada instancia puede tener su propio desencadenador y patrón.

En **Flujo**, abra la entrada o salida y pulse el nombre de la media interfaz para ver su aplicación, middleware, usos e historial. Para eliminar una media interfaz o una configuración sin uso, abra la [pestaña Tramos del middleware](applications.md#legs). Necesita el nivel Administrador en Aplicaciones.

Una media interfaz se crea mediante una [serie](#creating-a-series) con **Compartir el tramo común**, mediante el [archivo de interfaces](#the-interface-file) o con Kad. Para que un mismo trabajo sirva a varias interfaces, abra la entrada o la salida en **Instancias** y elija **Reutilizar procesamiento**. El botón aparece cuando otra instancia ya tiene un procesamiento entre los mismos despliegues y con el mismo formato.

Cuando un tramo usa una media interfaz, la ventana de la entrada o la salida ofrece dos acciones con `applications:member`.

- **Modificar para todas** permite cambiar el nombre y los cuatro valores de la media interfaz. La vista previa enumera las interfaces y las instancias afectadas. Confirme con **Guardar para todas**
- **Hacer independiente** da al tramo su propia copia de los valores actuales, en cada instancia que utilizaba una configuración compartida. Los vínculos a conexiones de red se copian también. Las demás interfaces siguen utilizando la media interfaz

#### Añadir o modificar una instancia { #environments }

Con el permiso `applications:member`, elija **Añadir una instancia** y rellene la ventana.

1. **Entorno**: la lista ofrece los entornos donde están desplegadas las aplicaciones de la interfaz.
2. **Estado**: se aplica a la instancia y a todos sus tramos. Después puede modificar cada tramo en su propia ventana.
3. **Nombre** y la restricción a determinadas empresas son opcionales.
4. Elija los despliegues de origen y de destino, y el del middleware si lo hay. Si solo hay un despliegue compatible en ese entorno, aparece preseleccionado. Elija expresamente los despliegues de otros entornos. En los flujos directos, elija un despliegue por aplicación de origen y uno por destino. Puede completar más tarde los tramos pendientes.
5. **Nombre del trabajo** y **Se ejecuta en**: busque el lugar donde se ejecuta el trabajo. La lista empieza por los despliegues que el trabajo lee o alimenta. Siguen las demás aplicaciones desplegadas (un planificador, por ejemplo) y después los servidores (para una tarea programada, por ejemplo). Para elegir o ver un servidor necesita acceso a Infraestructura. Sin ese acceso, el campo indica que el servidor está oculto y no puede modificarlo. Un servidor no se puede eliminar mientras se ejecute un trabajo en él. Si la instancia tiene varios trabajos, abra **Trabajos** para rellenar cada uno.

Para una puesta en marcha conjunta, pulse **Añadir un destino** junto al primer destino y elija cada despliegue adicional. Para iniciar cada centro por separado, cree una instancia por centro.

La instancia está activa en cuanto uno de sus tramos está activo. Su estado se vuelve a calcular al modificar o retirar un tramo. Las empresas atendidas dependen de los despliegues. Una restricción reduce el alcance. Una segunda instancia en el mismo entorno requiere otros despliegues, otras empresas u otro trabajo. Un nombre o un estado diferente no basta.

A la derecha de la cabecera de una instancia, dos iconos permiten editarla o eliminarla. **Editar** cambia su entorno, su nombre y su restricción. Un entorno nuevo conserva los despliegues: revise las diferencias entre entornos y las reglas de mapeo que empiezan o dejan de aplicarse. Al retirar el último tramo también se elimina la instancia.

#### Despliegues y conexiones de red

Abra un origen o un destino para consultar los despliegues, el trabajo, la autenticación, las direcciones, el desencadenante, la supervisión y las notas. Un aviso naranja señala un despliegue fuera del entorno o del ámbito de empresas previsto. Un eslabón roto naranja indica un tramo activo sin conexión de red. Abra el icono para ver las conexiones. Se requiere acceso a Infraestructura. Al quitar el vínculo, la [conexión](connections.md) permanece en el registro.

Para vincular una conexión, pulse **Añadir** en las conexiones de red de la ventana del tramo. La lista ofrece primero las conexiones en las que interviene un servidor del despliegue de origen o de destino. Desmarque **Solo los servidores de estos despliegues** para verlas todas. Si estos servidores no tienen ninguna conexión que ofrecer, la lista muestra todas las conexiones desde el principio.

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
3. Elija si copiar las instancias (**Copiar las instancias**):
   - **Sin las instancias**: la copia incluye solo la definición de la interfaz, los tramos, los responsables y los metadatos
   - **Con las instancias**: la copia incluye también las instancias y todo lo configurado en ellas. Revise la descripción de la copia antes de confirmar.
4. Si lo necesita, elija una empresa en **Para una empresa** (vea más abajo). **No, conservar sus empresas** es el valor por defecto

Los grupos y las reglas de mapeo conservan su orden. Las asignaciones de campos, las condiciones y los lugares de procesamiento se refieren a los pasos correspondientes de la copia. Para elegir una empresa necesita permiso de lectura de empresas. Si la interfaz cambia antes de confirmar, revise las opciones de copia actualizadas.

Una copia con las instancias conserva sus despliegues, su configuración, sus estados, sus exclusiones y sus vínculos a conexiones de red. Es independiente del original.

**Para una empresa**: úselo cuando las mismas dos aplicaciones intercambian los mismos datos para otra empresa, en otros despliegues. El campo ofrece las empresas del origen y del destino, y aparece cuando tienen alguna. La copia se restringe a la empresa elegida. Cada tramo copiado pasa, lado por lado, al despliegue que sirve a la empresa en su entorno: entre los que la sirven, el que tiene menos empresas. Se queda en un despliegue compartido por todo el grupo cuando ningún otro sirve a la empresa de forma más específica. Un lado cuya aplicación no usa la empresa conserva su despliegue, igual que los del middleware.

Si marca **Copiar las instancias** y elige una empresa, **Instancias que copiar** muestra todas las instancias de la interfaz, marcadas por defecto. Desmarque las que desee excluir. Antes de confirmar, revise en el diálogo los tramos, instancia por instancia.

- Los tramos que se copian a los despliegues de la empresa, cada uno con sus dos despliegues
- Los tramos que no se copian y el motivo. En uno de los extremos hay varios despliegues igualmente adecuados para la empresa o ninguno que le preste servicio
- **Ninguno de sus tramos se puede copiar: esta instancia no se crea.**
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
| Instancias y su configuración | Opcional |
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
4. En una ruta vía middleware, **Compartir el tramo común** permite usar la misma media interfaz en toda la serie. Si el tramo era privado, solo las instancias reutilizadas por la serie reciben una configuración compartida. Sus vínculos a conexiones de red pasan a ella. Si el tramo ya se compartía, sus configuraciones privadas siguen siendo privadas
5. **Verificar** muestra la vista previa fila por fila. Revise la interfaz que se crea o completa, cada nueva instancia y sus tramos con sus entornos reales y sus diferencias, lo que falta por completar y el alcance del tramo compartido. Confirme con **Crear N interfaces** o **Completar las interfaces**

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
| Instancias | Opcional (despliegues sin cambios, o los de la empresa elegida) | Opcional (despliegues mapeados a la nueva app) |
| Ciclo de vida | Preservado | Restablecido a Propuesto |
| Sufijo de nombre | " - copia" | " (nueva versión)" |

---

## Preguntar al asistente

Pregunte a Kad qué instancias tiene una interfaz, en qué entornos están y qué despliegues utilizan, tramo por tramo.

Kad también lee los trabajos: su nombre, su horario, su modo de autenticación y sus notas, así como la aplicación o el servidor que los ejecuta. Lee además el contenido de las reglas de mapeo. Pregunte, por ejemplo: «¿Qué interfaz ejecuta el trabajo Pedidos nocturnos?» o «¿Qué reglas de INT-12 tienen una condición?»

Cuando Kad lee una interfaz o su historial, no recibe las direcciones de origen y destino ni la URL de supervisión. Le indica que las consulte en la pestaña **Instancias**.

[Kad](ai-assistant.md) lee el tipo de cada interfaz y puede encontrar interfaces por tipo. También lee sus empresas, calculadas o restringidas. Puede restringir una interfaz a algunas empresas, o quitar la restricción, como una vista previa que usted aprueba. Cuando el cambio retira tramos de instancias, la vista previa los lista, y la aprobación los comprueba de nuevo. Ese cambio no se puede deshacer: cambie de nuevo las empresas con una nueva vista previa.

Kad puede mover una instancia a otro entorno sin cambiar sus despliegues. Puede compartir la configuración de una instancia en una media interfaz o preparar una serie para crear o completar interfaces. Revise la vista previa y apruebe el cambio. También puede pedir a Kad que cambie una ruta. Indíquele qué reglas de mapeo debe trasladar a un nuevo tramo y cuáles debe eliminar. Antes de aprobar, revise las instancias, las configuraciones y los vínculos a conexiones de red afectados.

Pida a Kad que cambie el estado de un solo uso. Si el mismo tramo se utiliza varias veces, pida a Kad la lista de usos de la instancia e indique el número deseado. Revise los despliegues y el estado propuesto antes de aprobar el cambio.

---

## Consejos

- **Documente primero el "por qué"**: Use la **Especificación** de la pestaña Vista general para capturar la intención antes de sumergirse en tramos e instancias.
- **Use el panel lateral desde cualquier pestaña**: Responsables, criticidad, indicador PII y el resto persisten inmediatamente, de modo que puede actualizarlos mientras revisa reglas o instancias.
- **Una interfaz, varios entornos**. Use una sola interfaz con una instancia por entorno. Añada más instancias cuando las sedes o las empresas utilicen sus propios despliegues.
- **Comparta lo que tengan en común**: si un mismo trabajo sirve a varias interfaces, elija **Reutilizar procesamiento** en **Instancias**. Al crear una serie, **Compartir el tramo común** asigna la misma media interfaz a todas sus interfaces.
- **Agrupe sus reglas de mapeo**: Para interfaces con más de un puñado de campos, organice las reglas en grupos de mapeo (Cabecera, Líneas de detalle, Pie, etc.). Hace que la revisión y el análisis de impacto sean mucho más fáciles.
- **Mantenga el middleware explícito**: Si los datos fluyen a través de middleware, defina el tipo de ruta como **Vía middleware** en la pestaña Flujo y elija las aplicaciones middleware. El Mapa de interfaces renderizará entonces la ruta de datos real.
- **Duplique las interfaces similares**. Para crear una interfaz parecida a otra, use **Duplicar interfaz** y modifique lo que cambie. Si hay un emisor y varios destinatarios, use **Crear una serie**.
- **Vincule cada origen y cada destino a su conexión de red**, en **Instancias**, para poder seguir la ruta desde la interfaz de negocio hasta la conexión de red.
