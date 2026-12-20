# Interfaces

Las interfaces documentan los flujos lógicos de datos entre sus aplicaciones. Cada interfaz representa una integración de negocio (qué datos se intercambian y por qué), independientemente de cómo se implemente. El espacio de trabajo le permite describir la interfaz, definir los tramos por los que circulan los datos, configurarla en cada entorno mediante sus instancias, registrar las reglas de mapeo de campos y vincular interfaces, documentos y archivos adjuntos relacionados.

## Primeros pasos

Navegue a **Panorama IT > Interfaces** para ver su registro de integraciones. Haga clic en **Añadir interfaz** para crear una nueva entrada, o abra una existente para editarla.

**Añadir interfaz** abre la página de la interfaz en la pestaña **Flujo**, donde están sus campos obligatorios:

- El título: un nombre descriptivo para la integración
- **Aplicación de origen** y **Aplicación de destino**, en la pestaña **Flujo**
- **Categoría de datos**, en el panel de propiedades: el tipo de datos transferidos

Puede rellenarlos en cualquier orden. No se guarda nada hasta que los cuatro estén rellenados. En cuanto lo están, Kadratis crea la interfaz con todo lo que contiene el borrador y le asigna su referencia (`INT-4`). La página pasa a la interfaz, y **Entornos**, **Mapeo de datos**, **Relaciones** e **Historial** se abren.

**Consejo**. Defina pronto el **Tipo de ruta**. Determina qué tramos se generan automáticamente y qué aparece en las pestañas Flujo y Entornos.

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

La cuadrícula de Interfaces muestra su registro de integraciones de un vistazo.

**Columnas predeterminadas**:

- **Referencia**: La referencia que asigna Kadratis (`INT-4`)
- **Nombre**: Nombre de la interfaz
- **Entornos** muestra con puntos de colores los entornos en los que la interfaz tiene una instancia (p. ej., PROD, QA, DEV)
- **App de origen** y **App de destino**: Las aplicaciones conectadas
- **Tipo de ruta** indica si el flujo es directo o pasa por middleware.
- **Middleware** muestra las aplicaciones intermedias en orden alfabético.
- **Patrón** y **Formato** reúnen los valores de todos los tramos. Pase el cursor sobre la celda para ver la lista completa.
- **Empresas**: Las empresas de la interfaz (consulte [Empresas de una interfaz](#companies-of-an-interface))
- **Ciclo de vida**: Estado actual
- **Criticidad**: Importancia para el negocio
- **Creado**: Cuándo se creó el registro

**Columnas adicionales** (mediante el selector de columnas):

- **Proceso de negocio**: Proceso de negocio vinculado
- **Código de interfaz**: Su propio código corto, si lo ha definido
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
- **Ciclo de vida**, **Criticidad**, **Proceso de negocio**, **Categoría de datos** y **Contiene PII** usan filtros de casillas, así que puede elegir varios valores a la vez. El filtro **Criticidad** ofrece también **(Vacío)** para las interfaces sin criticidad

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

El archivo de interfaces puede ser un CSV o un libro de Excel de una sola hoja. Cada fila describe una interfaz, un tramo, una media interfaz, una configuración compartida, una instancia, un enlace o un vínculo a una conexión de red. La columna `row_type` identifica el tipo de fila. Los nombres de las columnas se mantienen en inglés en todos los idiomas. Para los valores de las listas de configuración, el archivo utiliza códigos.

Con el nivel Lector en Aplicaciones, use **Exportar** para descargar los resultados en CSV o Excel. La exportación respeta la búsqueda, los filtros de columna, el menú **Instancias** y el filtro por media interfaz. Incluye tramos, instancias, enlaces, medias interfaces y configuraciones compartidas. Para incluir los vínculos a conexiones de red necesita acceso de lectura a Infraestructura. Un mensaje le avisa si se han omitido.

Con el nivel Miembro en Aplicaciones, haga clic en **Importar** y seleccione un archivo o arrástrelo a **Importar el archivo de interfaces**. Si el archivo contiene vínculos a conexiones de red, también necesita acceso de lectura a Infraestructura.

1. Revise el informe. Enumera los registros que se crearán o actualizarán y explica por qué se han rechazado ciertas filas. **Por confirmar** señala los enlaces que utilizan un despliegue fuera del entorno de su instancia. También muestra a cuántas otras interfaces afecta un cambio en una media interfaz o en una configuración compartida.
2. Haga clic en **Cargar** o, si el informe indica cambios que requieren confirmación, en **Confirmar y cargar**.

Puede importar hasta 100 interfaces por archivo. Una sola fila rechazada impide importar todo el archivo. Cargar dos veces los mismos datos no genera duplicados. Los registros que se omiten del archivo se conservan. Si los datos cambian tras la comprobación, revise el informe actualizado antes de volver a cargarlos.

Exporte unas pocas interfaces para usarlas como plantilla.

---

## El espacio de trabajo de Interfaces

Haga clic en cualquier fila para abrir el espacio de trabajo. Una de sus seis pestañas es **Historial**, donde puede revisar los [cambios del registro](record-history.md). Edite el nombre en el encabezado y las propiedades de la interfaz en el panel derecho.

**Valores que ya no se proponen**: la categoría de datos, el ciclo de vida, la criticidad, la clasificación de datos, y el estado y el modo de autenticación de un enlace ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las interfaces y los enlaces que ya lo tienen, que lo conservan al guardarse. Los demás no pueden tomarlo, ni en esta página ni a través de Kad. En la pestaña **Flujo**, un disparador, un patrón o un formato que ya no se propone sigue disponible mientras un tramo de la interfaz lo tenga.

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

- **Criticidad**: Importancia para el negocio
- **Categoría de datos** (obligatoria): El tipo de datos transferidos
- **Clasificación de datos**: Nivel de sensibilidad
- **Contiene PII**: Cuando está activado, aparece un campo **Descripción de PII** para que pueda detallar qué PII está incluido
- **Residencia de los datos**: Países por donde fluyen los datos

Los cambios en los campos del panel lateral se guardan automáticamente, de modo que puede actualizar propiedades desde cualquier pestaña sin cambiar de contexto. Las aplicaciones de origen y destino, el tipo de ruta y el middleware se definen en la pestaña Flujo.

### Empresas de una interfaz { #companies-of-an-interface }

Kadratis calcula las empresas de una interfaz a partir de sus dos aplicaciones (consulte [Aplicaciones](applications.md#panel-de-propiedades)):

- las empresas que el origen y el destino tienen en común;
- sin empresa en común, las empresas de ambas.

Por ejemplo, SAP usado por A, B y C que envía a Salesforce usado por A y B sirve a A y B. Una aplicación de A que envía a una aplicación de B sirve a A y B. Las empresas siguen los cambios de las dos aplicaciones. El campo **Empresas** tiene entonces **Automático** marcado, seguido de estas empresas. Está marcado de forma predeterminada.

**Restringir una interfaz**: cuando las mismas dos aplicaciones intercambian datos distintos para cada empresa, cree una interfaz por empresa y marque sus empresas en el campo **Empresas**. Marcar una empresa desmarca **Automático** y restringe la interfaz a las empresas marcadas. El campo solo ofrece las empresas del origen y del destino. Vuelva a marcar **Automático**, o desmarque la última empresa, para volver a las empresas calculadas. Cambiar el origen o el destino se rechaza cuando la restricción nombra una empresa de ninguna de las dos nuevas aplicaciones.

Si los datos son los mismos y solo varían los despliegues según la empresa, conserve una sola interfaz y cree una [instancia](#instances) por empresa.

Una empresa de la restricción que ya no es una empresa del origen ni del destino lleva un icono de advertencia. Desmárquela para quitarla. El filtro **Empresa fuera de las aplicaciones** de la lista encuentra estas interfaces.

Cuando se quita una empresa de una aplicación, las interfaces restringidas a ella la pierden, o se eliminan cuando era su única empresa. La ficha de la aplicación las lista antes de guardar nada. Consulte [Quitar una empresa](applications.md#removing-a-company).

**Empresas y enlaces**. Un enlace une despliegues que prestan servicio a alguna empresa de su instancia. Se tienen en cuenta las empresas a las que está restringida la instancia o, si no hay restricción, las empresas de la interfaz (consulte [Entornos](#environments)). Al cambiar las empresas de una interfaz, puede que un despliegue ya no preste servicio a ninguna de las empresas de la instancia o que la restricción de una instancia incluya una empresa que la interfaz ya no tiene. En el primer caso se elimina el enlace y en el segundo se quita la empresa de la instancia. Antes de guardar, una ventana muestra los cambios, los tramos que se quedan sin enlace y las conexiones que pierden su interfaz. Se rechaza todo cambio que deje sin empresas la restricción de una instancia. Consulte [Quitar una empresa](applications.md#removing-a-company).

---

### Vista general

La pestaña Vista general contiene la **Especificación**, un documento de texto enriquecido gestionado donde describe la interfaz de principio a fin: contexto de negocio, alcance, contrato, ejemplos. Es el documento narrativo principal de la interfaz.

**Consejo**: Use esta pestaña como su única fuente de verdad para la prosa. Las reglas de mapeo y los tramos técnicos viven en las pestañas dedicadas a continuación; mantenga este documento centrado en la intención, el alcance y el resumen legible para humanos.

---

### Flujo

La pestaña Flujo define la ruta de la interfaz y, después, los **tramos** compartidos que la componen.

**Flujo lógico**:

- **Aplicación de origen** y **Aplicación de destino** (obligatorias)
- **Tipo de ruta**: Directo o Vía middleware
- **Aplicaciones middleware**: Solo se muestra cuando el tipo de ruta es Vía middleware. La lista se restringe a las aplicaciones marcadas como ETL/middleware.

**Plantilla de tramos**: Los tramos describen lo que hace cada paso en general (la misma definición se aplica en todos los entornos). Para cada tramo puede editar:

- **Tipo de tramo**: Extracción, Transformación, Carga o Directo (definido automáticamente según la ruta de integración)
- **De -> A**: Qué rol maneja cada paso (App de origen, App de destino o Middleware)
- **Tipo de disparador**: Qué inicia este tramo (p. ej., programado, basado en eventos, manual)
- **Patrón**: El patrón de integración (p. ej., lote, tiempo real, pub/sub)
- **Formato**: El formato de datos (p. ej., JSON, XML, CSV, archivo plano)
- **Nombre de trabajo**: Un nombre opcional de trabajo o proceso predeterminado

Si aún no aparecen tramos, seleccione las aplicaciones de origen y destino. Los tramos se generan a partir de **Aplicación de origen**, **Aplicación de destino** y **Tipo de ruta**.

#### Cambiar la ruta { #changing-the-route }

Al cambiar el tipo de ruta, el origen, el destino o el middleware, puede aparecer una vista previa. Kadratis exige confirmación siempre que el cambio elimine una instancia o un enlace, o afecte a una regla de mapeo asociada a un tramo que desaparece. La vista previa muestra los siguientes datos.

- Las instancias y los enlaces que se eliminan, o el mensaje **No se elimina nada. Las instancias y sus enlaces se conservan.**
- Las conexiones de red que se quedan sin vínculo con ninguna interfaz
- Los tramos que se sustituyen por los de la nueva ruta, con su tipo de disparador, patrón, formato y nombre de trabajo
- Las reglas de mapeo limitadas a un tramo que desaparece. Elija para cada una un tramo de la nueva ruta o **Eliminar la regla**. Use **Para cada regla sin elección** y **Aplicar** para asignar la misma opción a todas las demás
- Lo que impide el cambio, por ejemplo, un despliegue que no pertenece a la nueva aplicación o una media interfaz incompatible con las nuevas aplicaciones

Si se abre la vista previa, nada se guarda hasta que confirme. Los cambios sin vista previa se guardan de inmediato. Si pulsa **Cancelar** o la tecla Esc, la interfaz se conserva tal como estaba.

#### Medias interfaces { #half-interfaces }

Una media interfaz es una extracción o una carga que varias interfaces comparten a través del mismo middleware. Coinciden la aplicación de negocio, el middleware y el sentido. El nombre, el tipo de disparador, el patrón, el formato y el nombre de trabajo se definen una sola vez y se aplican a todas las interfaces que la utilizan. En cada entorno, sus [configuraciones compartidas](#shared-configurations) contienen los despliegues y los valores técnicos.

Si un tramo utiliza una media interfaz, debajo del tipo de tramo aparecen **Media interfaz** y su nombre. Los valores son de solo lectura en esta pestaña. Haga clic en el nombre para ver el lado, la aplicación, el middleware, las interfaces e instancias que la utilizan (**Usada por**) y su historial. Para eliminar una media interfaz o una configuración sin uso, abra la [pestaña Tramos del middleware](applications.md#legs). Necesita el nivel Administrador en Aplicaciones.

Con `applications:member`, el menú situado al final de cada tramo ofrece las opciones siguientes.

- **Compartir este tramo** está disponible en una extracción o carga cuando se conocen la aplicación y el middleware. Asigne un nombre a la media interfaz. Si solo hay un middleware, Kadratis propone «aplicación → middleware · interfaz». El tramo conserva sus valores. Confirme con **Compartir**
- **Reutilizar una media interfaz** aparece debajo de un tramo privado cuando existe una media interfaz con el mismo lado, aplicación y middleware. Elija una. La vista previa muestra los valores del tramo que se sustituirán y las instancias de esta interfaz. Confirme con **Reutilizar**
- **Modificar para todas** permite cambiar el nombre y los cuatro valores de un tramo compartido. La vista previa enumera las interfaces y las instancias afectadas. Confirme con **Guardar para todas**
- **Hacer independiente** permite que un tramo compartido conserve sus valores actuales como propios. Los enlaces que utilizaban una configuración compartida también conservan sus valores y reciben una copia de sus vínculos a conexiones de red. Las demás interfaces siguen utilizando la media interfaz

---

### Entornos { #environments }

La pestaña Entornos muestra dónde y cómo funciona la interfaz a través de sus instancias.

#### Instancias { #instances }

Una instancia representa el funcionamiento de la interfaz en un entorno. La mayoría de las interfaces tienen una instancia por entorno, por ejemplo, una en producción y otra en QA. Un mismo entorno puede tener varias instancias si la interfaz funciona en despliegues distintos, por ejemplo, uno para la sede norte y otro para la sede sur, o un despliegue de producción por empresa. Cada instancia tiene los siguientes elementos.

- Su **Entorno**. Sus despliegues pueden estar en otro entorno. Por ejemplo, una instancia de QA puede leer datos de un origen de producción. La pestaña lo indica
- Un **Nombre** opcional. Si el entorno ya tiene una instancia, el nombre es obligatorio para distinguirlas (p. ej., Sede norte). Una instancia sin nombre que es la única de su entorno se identifica por el entorno
- Un **Ciclo de vida** que, por defecto, es el de la interfaz
- Sus **Empresas**. Si no marca ninguna, se incluyen todas las empresas de la interfaz. Si marca algunas, restringe la instancia a las empresas elegidas entre las de la interfaz
- Un enlace como máximo por tramo

Para el mismo entorno y las mismas empresas, Kadratis comprueba la ruta completa al guardar, copiar o importar una instancia. Cambiar solo el nombre o el estado no basta para distinguir dos transferencias idénticas. Para transferencias en paralelo, indique qué cambia, por ejemplo el nombre del trabajo o una dirección.

Cada instancia muestra su nombre, su ciclo de vida, su restricción y los tramos que cubre (**2 de 3 tramos**). Si un tramo termina en un despliegue distinto del que inicia el siguiente, aparece **Ruta discontinua**.

**Vistas**. **Columnas** muestra una columna por instancia, agrupadas por entorno, y una fila por tramo. **Filas** muestra una fila por enlace, con filtros por entorno y empresa. La pestaña se abre en **Columnas** hasta ocho instancias y en **Filas** a partir de nueve. Si abre una instancia desde el [Mapa de interfaces](interface-map.md), la pestaña se abre con esa instancia resaltada.

**Gestión de instancias** (`applications:member`)

- **Añadir una instancia** o **+** en un grupo de entorno abre una ventana. Elija el entorno, el nombre, el ciclo de vida y las empresas. A continuación, elija un tramo y sus dos despliegues. La instancia se crea con un enlace
- El menú de la instancia ofrece **Editar** (nombre, ciclo de vida, empresas), **Añadir un enlace** para cada tramo que aún no cubre, **Añadir una instancia para una empresa**, **Mover a** otro entorno y **Eliminar**
- **Añadir una instancia para una empresa** crea a partir de esta instancia otra en el mismo entorno, restringida a la empresa elegida. Cada enlace pasa al despliegue de esa empresa, igual que en una [copia para una empresa](#copiar-interfaces). La ventana muestra qué se incluye, qué se omite y por qué. Los enlaces nuevos son privados aunque los originales utilicen una configuración compartida
- **Mover a** cambia el entorno de la instancia. Sus enlaces conservan sus despliegues. La vista previa muestra las reglas de mapeo que pasan a aplicarse o dejan de aplicarse y las diferencias entre entornos que aparecen o desaparecen. Confirme con **Mover**
- **Eliminar** quita la instancia con sus enlaces y los vínculos a conexiones de red. La vista previa los enumera e indica qué medias interfaces y configuraciones compartidas se conservan

Si quita el último enlace de una instancia, también se elimina la instancia. La vista previa se lo indica.

#### Celdas y enlaces

Cada celda corresponde a un tramo de una instancia. Un enlace la completa con los dos despliegues que ejecutan el tramo. En la celda se muestran los siguientes datos.

- El estado del enlace o **Enlace faltante**
- Los dos despliegues, cada uno con su aplicación y su [etiqueta](applications.md#deployments)
- **Media interfaz** o **Configuración compartida de** y un nombre, si hay elementos compartidos
- La primera conexión de red y el número de conexiones adicionales (`+2`). Si un enlace **Activo** carece de conexión de red, aparece un icono naranja con el mensaje **Falta la conexión** al pasar el cursor
- Las diferencias entre entornos, en naranja. Los avisos son **Une dos entornos distintos**, **Usa un entorno distinto del de la instancia** y **Producción usada fuera de producción**
- Un icono de advertencia naranja cuando un despliegue no presta servicio a ninguna de las empresas de la interfaz. Al pasar el cursor se indica el lado afectado. Kadratis conserva ese enlace tal como está


**Ventana del enlace**. Haga clic en **+** en una celda vacía o en **Editar** en el menú de una celda. El subtítulo indica el tipo de disparador, el patrón y el formato del tramo. La ventana contiene los siguientes elementos.

- Los dos despliegues, que se eligen según su rol. Se ofrecen los que prestan servicio a alguna empresa de la instancia, primero los del entorno de la instancia. **Ver los otros entornos** muestra los demás. La **Sugerencia** tiene en cuenta los tramos contiguos de la instancia. Pulse **Usar** para aceptarla. Si no hay despliegues disponibles para un extremo, se indica el motivo
- La ruta de la instancia, despliegue por despliegue, con sus diferencias entre entornos
- **Herramienta de integración**, cuando varias aplicaciones middleware pueden ejecutar el tramo
- **Estado** permite elegir entre los [estados del ciclo de vida](it-ops-settings.md#estados-del-ciclo-de-vida). Un enlace nuevo comienza en estado **Propuesto**
- **Modo de autenticación**, **Punto de conexión de origen**, **Punto de conexión de destino**, **Detalles del disparador**, **Nombre de job específico** (sustituye el nombre de trabajo del tramo), **URL de supervisión** y **Notas**
- **Conexiones de red** permite añadir y quitar al instante vínculos a las conexiones del [registro de conexiones](connections.md). Sirven para seguir la ruta desde la interfaz hasta la red. Para consultarlas necesita acceso a Infraestructura

Haga clic en **Guardar** para actualizar el enlace. **Quitar** muestra una vista previa antes de eliminar el enlace y sus vínculos. Las conexiones de red se conservan en el registro. Los lectores pueden consultar los mismos datos en una ventana de solo lectura.

#### Configuraciones compartidas { #shared-configurations }

Una configuración compartida reúne en un solo lugar los datos del enlace de una media interfaz. Incluye los dos despliegues, los valores técnicos (estado, modo de autenticación, puntos de conexión, detalles del disparador, nombre de trabajo, URL de supervisión, notas y herramienta de integración) y las conexiones de red. La utilizan los enlaces de varias interfaces. Basta con modificarla una vez para que el cambio se aplique a todos ellos.

Al compartir un enlace, la configuración conserva el formato de salida y el nombre del trabajo vigentes en ese momento. Estos valores se mantienen si cambia los valores predeterminados de la media interfaz. La lista ofrece las configuraciones compatibles que utiliza otra instancia. Encontrará las configuraciones sin uso en la [pestaña Tramos del middleware](applications.md#legs).

**Ejemplo**. SAP envía un extracto de clientes a la plataforma de integración, que lo entrega al CRM, a la tienda en línea y al almacén de datos. Son tres interfaces con el mismo tramo de extracción. Comparta ese tramo una sola vez como la media interfaz «SAP → Plataforma de integración · Maestro de clientes». En producción, una configuración compartida reúne los despliegues de producción de SAP y de la plataforma, el trabajo de extracción y el punto de conexión. Los enlaces de producción de las tres interfaces utilizan esa configuración. Si cambia el punto de conexión, **Modificar para todas** lo actualiza en las tres interfaces. La vista previa indica cuáles son.

En un tramo que utiliza una media interfaz, dispone de las siguientes opciones.

- La ventana de una celda vacía o privada ofrece **Usar una configuración compartida**. Elija una de las configuraciones compatibles. Aparecen primero las del entorno de la instancia. Cada una muestra su estado y las interfaces, instancias y entornos que la utilizan. La vista previa compara los valores del enlace con los de la configuración e indica qué se perderá, incluidos los vínculos a conexiones de red. Confirme con **Usar** o **Reemplazar**. Si ninguna configuración es adecuada, aparece **Ninguna configuración compartida compatible.**
- Una celda compartida se abre con **Ver**. Su ventana muestra el enlace y las conexiones de red de su configuración. Al añadir o quitar una conexión, verá una vista previa antes de que el cambio se aplique a todos los enlaces que utilizan la configuración
- **Modificar para todas** en el menú de una celda compartida permite cambiar los despliegues y los valores de la configuración. La vista previa enumera las interfaces y las instancias afectadas y sus diferencias entre entornos
- **Hacer independiente** da al enlace su propia copia de los valores y de los vínculos a conexiones de red. Los demás enlaces conservan la configuración. Para quitar un enlace compartido, hágalo independiente primero

Para compartir un enlace privado, guarde los cambios y elija **Compartir esta configuración**. La vista previa indica cuántos vínculos a conexiones de red pasarán a la configuración compartida. Los despliegues, los valores y el estado se conservan. A partir de ese momento, otras instancias pueden utilizar la configuración. También puede crear una configuración compartida mediante [una serie](#creating-a-series), el [archivo de interfaces](#the-interface-file) o [Kad](ai-assistant.md).

---

### Mapeo de datos

La pestaña Mapeo de datos es donde describe cómo los campos de origen se convierten en campos de destino. Está organizada alrededor de dos conceptos:

- Las **reglas de mapeo** describen una única decisión de mapeo: uno o más campos de origen, uno o más campos de destino, una operación (copia directa, transformación, búsqueda, división, fusión, filtro, valor predeterminado o una operación personalizada) y notas opcionales de condición / negocio / middleware.
- Los **grupos de mapeo** son carpetas que organizan las reglas en secciones temáticas (por ejemplo "Cabecera", "Bloque del cliente", "Líneas de detalle", "Pie"). Las reglas pueden asignarse a un grupo o dejarse sin agrupar. Dos grupos base, **Head** e **Item**, están siempre presentes; puede añadir más.

La pestaña trabaja sobre el **conjunto de mapeo predeterminado** de la interfaz. La barra del encabezado muestra el nombre del conjunto, el número de revisión actual, los conteos de reglas y grupos.

**Filtrado de reglas**:

Use el desplegable **Vista de grupo** encima de la tabla de reglas para centrarse en:

- **Todas las reglas** (predeterminado)
- Reglas **Sin agrupar** (con el conteo)
- Un grupo específico (mostrando el orden, el título y el conteo de reglas)

**Gestionar grupos**:

Haga clic en **Gestionar grupos** para abrir el gestor de grupos. Desde ahí puede:

- Añadir un nuevo grupo (título, descripción opcional, orden)
- Editar un grupo existente
- Eliminar un grupo no base (las reglas asignadas a él pasan a Sin agrupar)

Los grupos base **Head** e **Item** pueden seleccionarse pero no editarse ni eliminarse.

**Añadir o editar una regla**:

Haga clic en **Añadir regla** o haga clic en cualquier fila de regla para abrir el panel de regla a la derecha. Campos de la regla:

- **Título de la regla** (obligatorio) y **Clave de regla** opcional (un identificador técnico estable para exportaciones o sistemas posteriores)
- **Grupo**: Asignar a un grupo o dejar Sin agrupar
- **Campo(s) de origen**: Una fila por enlace de origen. Cada fila tiene una **ruta** (p. ej., `origin.customerId`) y un **tipo** opcional (cadena, número, fecha, etc., o cualquier descriptor de texto libre). Use múltiples filas para modelar mapeos 1:N o N:1.
- **Campo(s) de destino**: Misma estructura, una fila por enlace de destino
- **Operación**: Copia directa, Transformación, Búsqueda, División, Fusión, Filtro, Valor predeterminado u **Otra** (con una etiqueta de texto libre)
- **Se aplica al tramo**: Restringir la regla a un tramo específico (p. ej., solo el tramo EXTRACT) o dejar como **Todos los tramos**
- **Entornos** permite limitar la regla a algunos de los entornos en los que la interfaz tiene enlaces o mantener **Todos los entornos declarados**
- **Orden**: Orden de visualización dentro del grupo
- **Condición**: Cuándo se aplica la regla
- **Regla de negocio**: Explicación en lenguaje claro de la lógica de negocio
- **Nota de middleware / transformación**: Notas de implementación para el equipo de middleware o ETL
- **Observaciones**: Cualquier otra cosa que valga la pena anotar

La tabla de mapeo resume cada regla listando los enlaces de origen, una flecha y los enlaces de destino, además de la operación, el grupo al que pertenece y el alcance del tramo. Haga clic en una fila para editarla, o use los iconos de la fila para editar o eliminar.

**Consejo**: Mantenga una regla por decisión lógica en lugar de una regla por campo. Una regla que toma tres campos de origen y produce un campo de destino concatenado es más clara que tres filas casi idénticas, y el campo de operación hace explícita la intención.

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
   - **Con enlaces** (**Copiar enlaces de entorno**) incluye también las instancias y sus enlaces. Cada enlace conserva los despliegues de origen y destino y la herramienta de integración, y comienza en estado **Propuesto**. Los puntos de conexión, la autenticación, los nombres de trabajo y los demás detalles del entorno quedan vacíos
4. Si lo necesita, elija una empresa en **Para una empresa** (vea más abajo). **No, conservar sus empresas** es el valor por defecto

La copia es independiente. Un tramo compartido se convierte en un tramo privado con la misma definición. Todos los enlaces copiados son privados. Se vacían los mismos campos tanto si el enlace original era privado como si era compartido. Cada instancia conserva su nombre, entorno y empresas. Los vínculos a conexiones de red se quedan en la interfaz original.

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
| Grupos y reglas de mapeo | No |
| Adjuntos | No |

La copia recibe su propia referencia. En español, su nombre termina en « - copia ». El código de interfaz conserva el sufijo técnico `-copy`. Un código vacío sigue vacío.

### Crear una serie { #creating-a-series }

Use **Crear una serie** en el encabezado de una interfaz cuando una aplicación envíe los mismos datos a varias aplicaciones o los reciba de varias. La interfaz de partida sirve de modelo. Para utilizar el botón necesita `applications:member` y una interfaz con origen y destino.

1. En **Esta interfaz**, elija **Alimenta varios destinos** (se mantiene el origen y cambian los destinos) o **Recibe de varios orígenes**
2. En **Aplicaciones del otro lado**, elija las aplicaciones. Se crea una fila por aplicación
3. En **Crear o completar una interfaz**, elija para cada fila una **Nueva interfaz**, con su nombre y un código de negocio opcional, o una interfaz existente con la misma ruta entre las dos aplicaciones. Elija después el despliegue de la aplicación de la fila para cada instancia del modelo. Los despliegues del entorno de la instancia aparecen primero
4. En una ruta vía middleware, **Compartir el tramo común** permite usar la misma media interfaz en toda la serie. Si el tramo era privado, solo los enlaces reutilizados por la serie se convierten en configuraciones compartidas. Sus vínculos a conexiones de red pasan a esas configuraciones. Si el tramo ya se compartía, sus enlaces privados siguen siendo privados
5. **Verificar** muestra la vista previa fila por fila. Revise la interfaz que se crea o completa, cada nueva instancia y sus enlaces con sus entornos reales y sus diferencias, lo que falta por completar y el alcance del tramo compartido. Confirme con **Crear N interfaces** o **Completar las interfaces**

La nueva interfaz toma del modelo la ruta, el middleware, la categoría de datos, el propósito y el proceso de negocio, la clasificación de datos, los campos de datos personales, los objetos de negocio, los principales casos de uso y las reglas funcionales. Solo el tramo del lado que se mantiene conserva sus valores. La serie no copia puntos de conexión, transformaciones, mapeos, vínculos a conexiones de red ni dependencias. Las instancias que reutilizan una configuración compartida usan directamente sus puntos de conexión y sus vínculos a conexiones de red. Una serie admite hasta 50 filas, 10 instancias por fila y 100 instancias en total.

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

[Kad](ai-assistant.md) lee las empresas de cada interfaz, calculadas o restringidas. También restringe una interfaz a algunas empresas, o quita la restricción, como una vista previa que usted aprueba. Cuando el cambio elimina enlaces, la vista previa los lista, y la aprobación los comprueba de nuevo. Ese cambio no se puede deshacer: cambie de nuevo las empresas con una nueva vista previa.

Kad puede mover una instancia a otro entorno sin cambiar sus despliegues. Puede compartir un enlace guardado en una media interfaz o preparar una serie para crear o completar interfaces. Revise la vista previa y apruebe el cambio. También puede pedir a Kad que cambie una ruta. Indíquele qué reglas de mapeo debe trasladar a un nuevo tramo y cuáles debe eliminar. Antes de aprobar, revise las instancias, los enlaces y los vínculos a conexiones de red afectados.

---

## Consejos

- **Documente primero el "por qué"**: Use la **Especificación** de la pestaña Vista general para capturar la intención antes de sumergirse en tramos y enlaces.
- **Use el panel lateral desde cualquier pestaña**: Responsables, criticidad, indicador PII y el resto persisten inmediatamente, de modo que puede actualizarlos mientras revisa reglas o enlaces.
- **Una interfaz, varios entornos**. Use una sola interfaz con una instancia por entorno. Añada más instancias cuando las sedes o las empresas utilicen sus propios despliegues.
- **Comparta lo que tengan en común**. Si un middleware recibe el mismo extracto para varias interfaces, comparta ese tramo una sola vez como media interfaz y utilice una configuración compartida por entorno.
- **Agrupe sus reglas de mapeo**: Para interfaces con más de un puñado de campos, organice las reglas en grupos de mapeo (Cabecera, Líneas de detalle, Pie, etc.). Hace que la revisión y el análisis de impacto sean mucho más fáciles.
- **Mantenga el middleware explícito**: Si los datos fluyen a través de middleware, defina el tipo de ruta como **Vía middleware** en la pestaña Flujo y elija las aplicaciones middleware. El Mapa de interfaces renderizará entonces la ruta de datos real.
- **Duplique las interfaces similares**. Para crear una interfaz parecida a otra, use **Duplicar interfaz** y modifique lo que cambie. Si hay un emisor y varios destinatarios, use **Crear una serie**.
- **Vincule los enlaces a las conexiones de red**. En la ventana de cada enlace, asócielo a su conexión de red para poder seguir la ruta desde la interfaz de negocio hasta la conexión de red.
