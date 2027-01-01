# Interfaces

Las interfaces documentan los flujos lógicos de datos entre sus aplicaciones. Cada interfaz representa una integración de negocio (qué datos se intercambian y por qué), independientemente de cómo se implemente. El espacio de trabajo le permite describir la interfaz, dibujar sus flujos, documentar cómo funcionan en cada entorno mediante sus instancias, precisar los mensajes y el mapeo de sus campos, y vincular interfaces, documentos y archivos adjuntos relacionados.

## Primeros pasos

Navegue a **Panorama IT > Interfaces** para ver su registro de integraciones. Haga clic en **Añadir interfaz** para crear una nueva entrada, o abra una existente para editarla.

**Añadir interfaz** abre la página de la interfaz en la pestaña **Flujo**, donde están sus campos obligatorios:

- El título: un nombre descriptivo para la integración
- **Aplicación de origen** y **Aplicación de destino**, en la pestaña **Flujo**

Puede rellenarlos en cualquier orden. No se guarda nada hasta que los tres estén rellenados. En cuanto lo están, Kadratis crea la interfaz con todo lo que contiene el borrador y le asigna su referencia (`INT-4`). La página pasa a la interfaz, y **Instancias**, **Mapeo de datos**, **Relaciones** e **Historial** se abren.

**Consejo**. Defina pronto el **Tipo de ruta**. Determina qué flujos se generan automáticamente y qué aparece en las pestañas Flujo y Instancias.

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
- **Patrón** y **Formato** reúnen los valores que usan sus instancias en todos los flujos. Quedan vacíos mientras nadie elija un valor. Pase el cursor sobre la celda para ver la lista completa.
- **Empresas**: Las empresas para las que funcionan sus instancias, en todos los entornos. **Todo el grupo** sustituye a una lista que nombraría todas las empresas en uso. Una interfaz sin instancia en uso muestra las empresas a las que podría servir (consulte [Empresas de una interfaz](#companies-of-an-interface))
- **Ciclo de vida**: Estado actual
- **Criticidad**: Importancia para el negocio
- **Creado**: Cuándo se creó el registro

**Columnas adicionales** (mediante el selector de columnas):

- **Proceso de negocio**: Proceso de negocio vinculado. Sin lectura de los procesos de negocio, una interfaz que tiene uno muestra **Valor que no puede ver**, y la columna no tiene filtro ni orden
- **Código de interfaz**: Su propio código corto, si lo ha definido
- **Tipo de interfaz**: Su propia clasificación de la interfaz
- **Categoría de datos**: Tipo de datos transferidos
- **Contiene PII**: Si la interfaz maneja datos personales
- **Restringida a**: Las empresas a las que la interfaz está restringida, cuando lo está
- **Empresa fuera de las aplicaciones**: **Sí** cuando la restricción nombra una empresa de ninguna de las dos aplicaciones
- **Cobertura de entorno** indica en cuántos entornos tiene una instancia la interfaz
- **Flujos** indica el número de flujos configurados en sus instancias
- **Instancias** indica cuántas instancias tiene

Los puntos de **Entornos** y los tres recuentos siguen los filtros **Entorno** y **Despliegues** situados encima de la cuadrícula. Pase el cursor sobre el encabezado de un recuento para ver los detalles o haga clic en él para ordenar la lista.

**Filtrado**:

- Búsqueda rápida por nombre, referencia, código de interfaz, finalidad empresarial, aplicación, middleware, trabajo o mensaje
- Filtros de columna en las columnas de texto
- En **Middleware**, seleccione una o varias aplicaciones. Cada interfaz que utiliza al menos una de ellas aparece una sola vez. La referencia (`APP-7`) distingue las aplicaciones con el mismo nombre. Seleccione **Sin middleware** para buscar interfaces sin middleware asignado. Combine este filtro con **Tipo de ruta** para acotar los resultados.
- En **Patrón** o **Formato** basta con que coincida uno de los valores seleccionados. Al combinar REST y XML, encontrará las interfaces que utilizan ambos, aunque sea en flujos distintos. Cada interfaz aparece una sola vez.
- **Empresas** y **Restringida a** filtran por empresa. **Ninguna** encuentra las interfaces sin empresa
- **Empresa fuera de las aplicaciones** filtra por **Sí** para encontrar las restricciones que revisar
- **Ciclo de vida**, **Criticidad**, **Proceso de negocio**, **Tipo de interfaz**, **Categoría de datos** y **Contiene PII** usan filtros de casillas, así que puede elegir varios valores a la vez. Los filtros **Criticidad**, **Tipo de interfaz** y **Categoría de datos** ofrecen también **(Vacío)** para las interfaces sin valor

Encima de la cuadrícula, dos filtros se aplican a las [instancias](#instances) de las interfaces. La cruz los borra.

- **Entorno** es el entorno de la instancia (**Todos** por defecto)
- **Despliegues** se refiere al lugar donde están los despliegues de la instancia (**Todos** por defecto)
    - **Al menos uno fuera del entorno de la instancia** encuentra, por ejemplo, una instancia de QA que lee datos de un origen de producción
    - **Flujo entre dos entornos** encuentra una instancia con un flujo que va de un entorno a otro
    - **Al menos uno en Prod**, y lo mismo para cada entorno, encuentra las instancias que usan allí un despliegue

Una misma instancia debe cumplir los dos filtros. Por ejemplo, elija **QA** en **Entorno** y **Al menos uno en Prod** en **Despliegues** para buscar pruebas que utilizan sistemas de producción. Una interfaz con una instancia de producción independiente solo aparece si su instancia de QA también utiliza producción. El [Mapa de interfaces](interface-map.md) tiene los mismos filtros.

**Ordenación**:

- **Criticidad** se ordena por gravedad, en el orden de los niveles de [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Las interfaces sin valor van al final

**Acciones**:

- **Añadir interfaz**: Crear una nueva interfaz (requiere `applications:member`)
- **Duplicar interfaz**: Crear una copia de una interfaz seleccionada (requiere `applications:member`). Seleccione exactamente una fila para activar esta acción. Un diálogo le permite elegir si copiar las instancias, y si la copia se hace para una empresa; consulte [Copiar interfaces](#copiar-interfaces) más abajo.
- **Eliminar** quita las interfaces seleccionadas (requiere `applications:admin`). Antes de la confirmación, la ventana muestra como conservadas las interfaces que tienen instancias. Marque **Eliminar también las instancias** para eliminarlas con sus instancias; sus conexiones se conservan. El mensaje nombra después las interfaces eliminadas y las conservadas, con el motivo.
- **Importar** y **Exportar** permiten leer y generar el [archivo de interfaces](#the-interface-file)

---

## El archivo de interfaces { #the-interface-file }

El archivo de interfaces puede ser un CSV o un libro de Excel de una sola hoja. Cada fila describe una interfaz, un flujo (`leg`), una instancia, un trabajo, un flujo configurado en una instancia o un vínculo a una conexión de red. La columna `row_type` identifica el tipo de fila. Los nombres de las columnas se mantienen en inglés en todos los idiomas. Para los valores de las listas de configuración, el archivo utiliza códigos. En una interfaz, `interface_type` y `data_category` son opcionales.

Cada trabajo tiene una sola fila (`job`), sea cual sea el número de flujos que lo usan. Contiene su nombre, el lugar donde se ejecuta (`runs_on`) y sus parámetros. En la fila de un flujo configurado en una instancia (`usage`), la columna `jobs` indica sus trabajos en orden: escriba el `ref` de sus filas, separados por `|`. El archivo no incluye los vínculos entre los trabajos y los mensajes, y la importación conserva los que existen.

Con el nivel Lector en Aplicaciones, use **Exportar** para descargar los resultados en CSV o Excel. La exportación respeta la búsqueda, los filtros de columna, **Entorno** y **Despliegues**. Incluye los flujos y las instancias con sus trabajos. Para incluir los vínculos a conexiones de red y los servidores que ejecutan trabajos necesita acceso de lectura a Infraestructura. Un mensaje le avisa si se han omitido.

Los intercambios sencillos conservan el formato habitual. Si una instancia utiliza varias veces el mismo flujo, por ejemplo, Kadratis añade filas para describir los vínculos entre los pasos. La columna `file_version` indica entonces 2. Puede comprobar este archivo en el mismo espacio de trabajo. Conserve todas las filas, columnas y referencias en una sola hoja. Con el editor ampliado puede cambiar el estado de un uso, los parámetros de un trabajo, los trabajos de un uso o la selección de una entrada existente. Revise el informe antes de cargar los cambios. Kadratis calcula el estado de la instancia a partir de sus usos.

Para trasladar todo el espacio de trabajo con las asignaciones de campos, pida al administrador que transfiera el entorno completo con el historial de auditoría.

Con el nivel Miembro en Aplicaciones, haga clic en **Importar** y seleccione un archivo o arrástrelo a **Importar el archivo de interfaces**. Si el archivo contiene vínculos a conexiones de red o servidores que ejecutan trabajos, también necesita acceso de lectura a Infraestructura.

1. Revise el informe. Enumera los registros que se crearán o actualizarán y explica por qué se han rechazado ciertas filas. **Por confirmar** señala las filas que utilizan un despliegue fuera del entorno de su instancia, los trabajos cuyos parámetros o vínculos con mensajes se eliminarían y las demás interfaces afectadas por el cambio de un trabajo.
2. Haga clic en **Cargar** o, si el informe indica cambios que requieren confirmación, en **Confirmar y cargar**.

Puede importar hasta 100 interfaces por archivo. Una sola fila rechazada impide importar todo el archivo. Cargar dos veces los mismos datos no genera duplicados. Los registros que se omiten del archivo se conservan. Si los datos cambian tras la comprobación, revise el informe actualizado antes de volver a cargarlos. Se rechaza un archivo exportado antes de que los trabajos tuvieran sus propias filas: exporte de nuevo las interfaces.

El diálogo de importación ofrece dos archivos para empezar. **Descargar plantilla** da solo las columnas. **Descargar un ejemplo** da un libro de Excel con una interfaz completa: dos flujos a través de un middleware, una instancia para cada una de las dos empresas y un trabajo que comparten. Su hoja **Notas** indica qué admite cada columna y en qué tipos de fila. Las referencias, como `APP-11`, son las de los datos de ejemplo de Fromage & Co: sustitúyalas por las suyas. También puede exportar algunas de sus propias interfaces.

---

## El espacio de trabajo de Interfaces

Haga clic en cualquier fila para abrir el espacio de trabajo. Edite el nombre en el encabezado y las propiedades de la interfaz en el panel derecho. Tres de sus seis pestañas describen el intercambio, de la idea al detalle:

- **Flujo** dibuja los flujos lógicos: las entradas, las salidas y lo que lleva los datos entre ellas
- **Instancias** documenta cómo funcionan esos flujos en cada entorno: despliegues, trabajos y conexiones de red
- **Mapeo de datos** precisa los mensajes que circulan y los campos que contienen

**Vista general** contiene la especificación, **Relaciones** los vínculos con otros registros e **Historial** los [cambios del registro](record-history.md).

**Valores que ya no se proponen**: el tipo de interfaz, la categoría de datos, el ciclo de vida, la criticidad, la clasificación de datos, el estado de una instancia, y el tipo de disparador, el patrón, el formato de salida y el modo de autenticación de un trabajo ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las interfaces, las instancias y los trabajos que ya lo tienen, que lo conservan al guardarse. Los demás no pueden tomarlo, ni en esta página ni a través de Kad.

El encabezado ofrece **Ver en el mapa** y **Eliminar**, el icono de papelera con el nombre en la información emergente (`applications:admin`). La confirmación realiza la misma comprobación que **Eliminar** en la lista e indica que la acción no se puede deshacer. Si la interfaz tiene instancias, lo indica y ofrece **Eliminar también las instancias**. Marque esta opción para habilitar la eliminación. Se eliminan la interfaz y sus instancias, y se conservan las conexiones. Después se vuelve a abrir la lista.

### Propiedades de la interfaz (panel lateral)

El panel lateral permanece visible en cada pestaña. Haga clic en su pestaña **Propiedades** para plegarlo o desplegarlo. Arrastre su borde izquierdo para ensancharlo; un doble clic en ese borde le devuelve su anchura habitual, y su navegador recuerda la anchura elegida. Contiene tres grupos de campos:

**Identificación**:

- **Referencia**: Asignada por Kadratis, de solo lectura
- **Código de interfaz**: Su propio código corto
- **Empresas**: Las empresas a las que sirve la interfaz. Consulte [Empresas de una interfaz](#companies-of-an-interface)
- **Proceso de negocio**: Vínculo a un proceso de negocio de los datos maestros. Elegirlo requiere la lectura de los procesos de negocio: sin ella, el campo muestra **Valor que no puede ver** cuando hay un proceso definido, y al guardar la interfaz ese proceso se conserva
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

Por ejemplo, SAP usado por A, B y C que envía a Salesforce usado por A y B sirve a A y B. Una aplicación de A que envía a una aplicación de B sirve a A y B. Las empresas siguen los cambios de las dos aplicaciones. El campo **Empresas** tiene entonces **Automático** marcado, seguido de estas empresas. Está marcado de forma predeterminada. Cuando se sirve a todas las empresas en uso del espacio de trabajo, las pantallas indican **Todo el grupo** en lugar de enumerarlas. Cuando sus instancias funcionan para otras empresas, un icono de información junto al campo las nombra: son las que muestran la lista y el mapa.

**Restringir una interfaz**: cuando las mismas dos aplicaciones intercambian datos distintos para cada empresa, cree una interfaz por empresa y marque sus empresas en el campo **Empresas**. Marcar una empresa desmarca **Automático** y restringe la interfaz a las empresas marcadas. El campo solo ofrece las empresas de las aplicaciones de origen y de destino. Vuelva a marcar **Automático**, o desmarque la última empresa, para volver a las empresas calculadas. Cambiar un origen o un destino se rechaza cuando la restricción nombra una empresa que ya no pertenecería a ninguna aplicación de origen o de destino.

Si los datos son los mismos y solo varían los despliegues según la empresa, conserve una sola interfaz y cree una [instancia](#instances) por empresa.

Una empresa de la restricción que ya no pertenece a ninguna aplicación de origen o de destino lleva un icono de advertencia. Desmárquela para quitarla. El filtro **Empresa fuera de las aplicaciones** de la lista encuentra estas interfaces.

Cuando se quita una empresa de una aplicación, las interfaces restringidas a ella la pierden, o se eliminan cuando era su única empresa. La ficha de la aplicación las lista antes de guardar nada. Consulte [Quitar una empresa](applications.md#removing-a-company).

**Empresas e instancias**. Cada flujo de una instancia une despliegues que prestan servicio a alguna empresa de esa instancia. Se tienen en cuenta las empresas a las que está restringida la instancia o, si no hay restricción, las empresas de la interfaz (consulte [Instancias](#instances)). Al cambiar las empresas de una interfaz, puede que un despliegue ya no preste servicio a ninguna de las empresas de la instancia o que la restricción de una instancia incluya una empresa que la interfaz ya no tiene. En el primer caso se retira el flujo de su instancia y en el segundo se quita la empresa de la instancia. Antes de guardar, una ventana muestra las instancias afectadas, los flujos que se quedan sin instancia y las conexiones que pierden su interfaz. Se rechaza todo cambio que deje sin empresas la restricción de una instancia. Consulte [Quitar una empresa](applications.md#removing-a-company).

---

### Vista general

La pestaña Vista general contiene la **Especificación**, un documento de texto enriquecido gestionado donde describe la interfaz de principio a fin: contexto de negocio, alcance, contrato, ejemplos. Es el documento narrativo principal de la interfaz.

**Consejo**: Use esta pestaña como su única fuente de verdad para la prosa. Las reglas de mapeo y los flujos técnicos viven en las pestañas dedicadas a continuación; mantenga este documento centrado en la intención, el alcance y el resumen legible para humanos.

---

### Flujo { #flow }

Al crear una interfaz, elija las aplicaciones de origen y destino y la ruta. Para una ruta a través de middleware, seleccione las aplicaciones que transportan los datos. La lista muestra las aplicaciones marcadas como ETL o middleware.

Después de guardar, siga la línea de izquierda a derecha. Sitúe el puntero sobre una salida o selecciónela con el teclado para resaltar las entradas que la alimentan. Un middleware puede enviar datos sin transformarlos.

Los flujos directos se agrupan. Cada aplicación aparece una vez en cada lado, con un cuadro **Directo** entre los orígenes y los destinos que alimentan. Si SAP envía datos a Formación, Credenciales y Ausencias, el diagrama muestra una entrada y tres salidas. Los destinos comparten un cuadro solo cuando los alimentan los mismos orígenes. Cuando varios flujos con etiquetas diferentes comparten una tarjeta, esta muestra sus etiquetas, al igual que el campo **Flujo**.

El origen, el cuadro y el destino abren la misma ventana. Cuando el cuadro contiene varios flujos, elija el que desea ver en **Flujo**, en la parte superior de la ventana.

En la ventana de una entrada, una salida, un middleware o un flujo directo existente, cada campo se guarda solo: una selección al instante, un texto al salir del campo. La ventana permanece abierta hasta que pulse **Cerrar**. Si un cambio elimina también parámetros de instancias o afecta a reglas de mapeo, Kadratis pide antes una confirmación. **Volver** restablece los campos.

Para añadir un origen, pulse **+** junto a **Entradas**. Para añadir un destino, pulse **+** junto a **Salidas**. Al añadir uno, o al cambiar entre **Directo** y **Vía middleware**, pulse **Guardar** para aplicar sus elecciones.

- Con **Directo**, el **+** de las salidas pide la aplicación de destino y una o varias aplicaciones de origen. El de las entradas pide la aplicación de origen y una o varias aplicaciones de destino. Si la interfaz tiene un solo origen o un solo destino, Kadratis lo propone. Cada par de aplicaciones tiene su propio flujo. En un flujo directo, una regla de mapeo lee los campos de un solo origen. Para combinar campos de varios orígenes en una misma regla, use un middleware.
- Con **Vía middleware**, una entrada nueva va del origen al middleware y una salida nueva del middleware al destino. Si la interfaz ya tiene una salida detrás del middleware, una nueva entrada se abre en **Vía middleware** y alimenta todas las salidas. Una nueva salida toma todas las entradas de su middleware. Desmarque lo que no corresponda.

Elija el middleware en **Flujo**. Si la interfaz ya utiliza uno solo, Kadratis lo preselecciona. En **Instancias**, elija uno de sus despliegues. En un flujo existente, **Según la instancia** indica que cada instancia puede usar un middleware distinto.

Abra una entrada para elegir sus salidas o una salida para elegir sus entradas. Para quitar una conexión que una regla activa necesita, edite primero la regla en **Mapeo de datos**.

Puede elegir **Directo** desde una entrada, una salida o el cuadro del middleware cuando una sola entrada alimenta la salida. Desde una entrada que alimenta varias salidas, elija la que desea cambiar. La entrada sale del flujo, salvo que alimente otra salida. Kadratis pide una confirmación solo cuando hay instancias con una configuración en este flujo: habrá que rehacerla.

Para quitar una entrada, una salida o un flujo directo, ábralo y pulse **Quitar**. Antes de confirmar, la ventana muestra las configuraciones, los vínculos de red y las instancias vacías que se eliminan con él, los mensajes sin destino y las reglas de mapeo que leen la entrada retirada. Los mensajes y sus reglas se conservan en **Mapeo de datos**. En las reglas indicadas, vuelva a elegir la entrada: el campo muestra **Por definir** hasta entonces. Cuando un cuadro contiene varios flujos directos, solo se quita el elegido en **Flujo**. La última entrada y la última salida no tienen el botón **Quitar**: elimine la interfaz en su lugar.

Abra el middleware o el flujo directo para ver los mensajes enviados a este destino. Elija **Crear un mensaje**, escriba un nombre y pulse **Crear y vincular**. Con **Vincular un mensaje** puede añadir uno existente. **Desvincular** conserva el mensaje y todas sus reglas en **Mapeo de datos**. Pulse **Ver mapeo** junto a un mensaje para abrirlo. En el diagrama, un icono de mensaje en el cuadro central indica que hay mensajes vinculados. Sitúe el puntero sobre él para ver la lista, o púlselo para abrir el primero en **Mapeo de datos**.

#### Cambiar la ruta { #changing-the-route }

Para cambiar una sola entrega, abra su destino. Elija **Directo** o un middleware y compruebe las entradas que alimentan ese destino. Por ejemplo, al cambiar la ruta a Formación se conservan las entregas de Credenciales y Ausencias. Revise las reglas y los despliegues afectados antes de confirmar.

Al cambiar el tipo de ruta, el origen, el destino o el middleware, puede aparecer una vista previa. Kadratis exige confirmación siempre que el cambio elimine una instancia o la configuración de un flujo, o afecte a una regla de mapeo asociada a un flujo que desaparece. La vista previa muestra los siguientes datos.

- Las instancias y las configuraciones que se eliminan, o el mensaje **No se elimina nada. Las instancias y sus configuraciones se conservan.**
- Las conexiones de red que se quedan sin vínculo con ninguna interfaz
- Los flujos que se sustituyen por los de la nueva ruta, con su tipo de disparador, patrón, formato y nombre de trabajo
- Las reglas de mapeo limitadas a un flujo que desaparece. Elija para cada una un flujo de la nueva ruta o **Eliminar la regla**. Use **Para cada regla sin elección** y **Aplicar** para asignar la misma opción a todas las demás
- Lo que impide el cambio, por ejemplo, un despliegue que no pertenece a la nueva aplicación

Si se abre la vista previa, nada se guarda hasta que confirme. Los cambios sin vista previa se guardan de inmediato. Si vuelve atrás sin confirmar, la interfaz se conserva tal como estaba.

---

### Instancias { #instances }

Una instancia es una forma en que funciona la interfaz: en un entorno, con sus despliegues y sus trabajos. Cada instancia tiene su propio diagrama. Pulse su nombre para contraerlo o expandirlo. Un enlace desde el [mapa de interfaces](interface-map.md) le lleva a la instancia correspondiente. El encabezado indica su entorno. Una instancia de QA puede leer un despliegue de producción.

Abra el origen o el destino que desea configurar. En un flujo directo, el origen, el cuadro y el destino abren la misma ventana. Contiene los despliegues, el estado, los [trabajos](#jobs) y las conexiones de red de este flujo en esta instancia.

La ventana de un flujo existente guarda cada campo por sí sola, como en [Flujo](#flow), y se cierra con **Cerrar**. Un cambio de mayor alcance, por ejemplo la elección de un despliegue de otro entorno, pide antes una confirmación.

**Pendiente** indica que falta un flujo. Ábralo para elegir los despliegues. Si la instancia no necesita ese flujo, elija **Excluir de esta instancia**. Los flujos **Fuera del alcance** no intervienen en el cálculo del estado ni de las empresas atendidas.

##### Orígenes y destinos { #sources-and-destinations }

Una instancia puede usar varios despliegues de una misma aplicación, por ejemplo los dos despliegues de producción de un sistema de fábrica. Pulse **+** junto a **Entradas** (**Añadir un origen**) o a **Salidas** (**Añadir un destino**) y elija el despliegue, su estado y, si lo conoce, su trabajo. Kadratis lo conecta a todos los flujos que su aplicación ya tiene en esta instancia. El **+** está presente mientras quede un despliegue libre en el entorno de la instancia.

Vía un middleware, un destino lee todos los despliegues de cada uno de sus orígenes: **Recibe datos de** indica **Todos los despliegues**. Elija uno o varios despliegues para leer solo esos.

##### Trabajos { #jobs }

Un trabajo es un nombre y el lugar donde se ejecuta: un despliegue o un servidor. Tiene sus propios parámetros técnicos, y varios flujos e interfaces pueden compartirlo. El trabajo es opcional.

Introduzca el **Nombre del trabajo** y, en **Se ejecuta en**, la aplicación o el servidor que lo ejecuta. Mientras escribe el nombre, Kadratis propone los trabajos existentes, cada uno con su lugar y las interfaces que lo usan. Los trabajos vinculados a los despliegues del cuadro aparecen primero, con su propio título. Escriba un nombre, un lugar o la referencia de una interfaz (`INT-33`) para encontrar uno. Elija uno para vincularlo con sus parámetros. Si escribe el nombre y el lugar de un trabajo existente, Kadratis vincula ese trabajo. Un nombre sin lugar crea un trabajo nuevo, salvo que elija uno de la lista.

**Añadir un trabajo** agrega otro, en todas las ventanas. Los trabajos se ejecutan uno tras otro, en el orden mostrado.

- **Origen o destino**: un trabajo añadido aquí pertenece a este flujo. Un trabajo nuevo recibe la función **Extracción** en un origen y **Carga** en un destino. Detrás de un middleware, la ventana muestra también los trabajos del middleware que se ejecutan en este despliegue.
- **Directo**: introduzca los trabajos una sola vez para todos los flujos del cuadro. Cada flujo conserva sus despliegues, su estado, sus mensajes y sus conexiones de red. Los flujos que no tienen ningún trabajo en común se dibujan por separado, cada uno con su origen y sus destinos. Los flujos sin trabajo siguen agrupados con los demás mientras el cuadro no se divida.
- **Middleware**: un único cuadro muestra el middleware y los destinos que alimenta. Su ventana muestra los trabajos que ejecuta, y los trabajos de sus orígenes y destinos que se ejecutan fuera de su propio despliegue. **Se ejecuta en** ofrece primero el middleware, los orígenes que lo alimentan y los destinos que alimenta. Describa el cálculo en **Mapeo de datos**.

Cuando un cuadro alimenta varios destinos, **Se aplica a** indica si los trabajos sirven a todos o **Solo este flujo**. El campo está disponible en cuanto se introduce un trabajo. Un flujo sin trabajo muestra un nombre vacío, aunque los demás flujos de su cuadro tengan uno. Para separar un destino, ábralo, elija **Solo este flujo** e introduzca otro trabajo: los demás flujos conservan el suyo.

En estas ventanas puede cambiar el nombre o el lugar de un trabajo. Si otra interfaz usa el trabajo, la interfaz abierta recibe su propio trabajo, con los mismos parámetros y vínculos con mensajes, y las demás interfaces conservan el suyo. En caso contrario, cambia el propio trabajo. Para cambiar el nombre de un trabajo en todas sus interfaces, use [su ventana](#job-window).

La cruz quita un trabajo del flujo. Al quitar o sustituir un trabajo, Kadratis pide confirmación cuando se perderían parámetros o vínculos con mensajes. Un trabajo que ya no usa ningún flujo se elimina.

Un pequeño icono de terminal señala la aplicación o el middleware donde se ejecutan trabajos. Cuando un trabajo directo se ejecuta fuera de las aplicaciones dibujadas, o cuando no se ha indicado el lugar, el icono está en el cuadro central. Sitúe el puntero sobre él para ver los nombres de los trabajos, y el lugar si está fuera del diagrama. Púlselo para abrir la ventana que los muestra.

Dos instancias de un mismo entorno pueden usar los mismos despliegues para las mismas empresas, siempre que algo las distinga, casi siempre el trabajo. Si un cambio las dejara duplicadas, por ejemplo al quitar un trabajo, Kadratis lo rechaza e indica las dos instancias. Asigne otro trabajo a una de las dos o elimine una.

##### La ventana de un trabajo { #job-window }

La flecha al final de un trabajo abre su ventana. Bajo el título, **Usado por** indica las interfaces que usan el trabajo. Cada campo se guarda por sí solo y se aplica a todas ellas.

- **Nombre del trabajo** y **Se ejecuta en**: se rechazan un nombre y un lugar que ya tiene otro trabajo
- **Función**: **Extracción**, **Transformación**, **Carga**, una o varias
- **Tipo de disparador**, **Detalles del disparador**, **Patrón** y **Formato de salida**. El primer trabajo de un flujo toma el tipo de disparador, el patrón y el formato de ese flujo, si los tiene
- **Modo de autenticación** y **URL de supervisión**
- **Direcciones de origen** y **Direcciones de destino**: una dirección por línea
- **Notas**

**Mensajes en INT-4** muestra los mensajes de la interfaz abierta que trata este trabajo. Use **Vincular un mensaje** para añadir uno, **Desvincular** para quitarlo y **Ver mapeo** para abrir sus reglas. Usted elige cada vínculo.

##### Mensajes de una instancia { #instance-messages }

El middleware y el flujo directo usan los mensajes de **Flujo**. En cuanto añada o quite un mensaje aquí, esta instancia tendrá su propia lista para ese destino. Si quita el último mensaje, la lista permanecerá vacía. Elija **Volver a la del flujo** para volver a seguir los cambios del flujo. El icono de mensaje del cuadro central muestra la lista de mensajes de esta instancia. Los cambios en las reglas afectan a todos los flujos que usan el mensaje.

#### Añadir o modificar una instancia { #environments }

Con el permiso `applications:member`, elija **Añadir una instancia** y rellene la ventana.

1. **Entorno**: la lista ofrece los entornos donde están desplegadas las aplicaciones de la interfaz.
2. **Estado**: se aplica a la instancia y a todos sus flujos. Después puede modificar cada flujo en su propia ventana.
3. **Nombre** y la restricción a determinadas empresas son opcionales.
4. Elija los despliegues de origen y de destino, y el del middleware si lo hay. Si solo hay un despliegue compatible en ese entorno, aparece preseleccionado. Elija expresamente los despliegues de otros entornos. Cuando una aplicación no tiene despliegue en ese entorno, **+ Crear el despliegue …** lo añade desde la lista. En los flujos directos, elija un despliegue por aplicación de origen y uno por destino. Puede completar más tarde los flujos pendientes.
5. **Nombre del trabajo** y **Se ejecuta en**: elija un trabajo existente, o escriba un nombre nuevo y busque el lugar donde se ejecuta el trabajo (consulte [Trabajos](#jobs)). La lista de lugares empieza por los despliegues que el trabajo lee o alimenta. Siguen las demás aplicaciones desplegadas (un planificador, por ejemplo) y después los servidores (para una tarea programada, por ejemplo). Para elegir o ver un servidor necesita acceso a Infraestructura. Sin ese acceso, el campo indica que el servidor está oculto y no puede modificarlo. Un servidor no se puede eliminar mientras se ejecute un trabajo en él. Si la instancia tiene varios trabajos, abra **Trabajos** para rellenar cada uno.

Para una puesta en marcha conjunta, pulse **Añadir un destino** junto al primer destino y elija cada despliegue adicional. Para iniciar cada centro por separado, cree una instancia por centro.

La instancia está activa en cuanto uno de sus flujos está activo. Su estado se vuelve a calcular al modificar o retirar un flujo. Las empresas atendidas dependen de los despliegues. Una restricción reduce el alcance. Una segunda instancia en el mismo entorno requiere otros despliegues, otras empresas u otro trabajo. Un nombre o un estado diferente no basta.

A la derecha de la cabecera de una instancia, dos iconos permiten editarla o eliminarla. **Editar** cambia su entorno, su nombre y su restricción. Un entorno nuevo conserva los despliegues: revise las diferencias entre entornos y las reglas de mapeo que empiezan o dejan de aplicarse. Al retirar el último flujo también se elimina la instancia.

#### Despliegues y conexiones de red

Abra un origen o un destino para consultar sus despliegues, su estado, sus trabajos y sus conexiones de red. Un aviso naranja señala un despliegue fuera del entorno o del ámbito de empresas previsto. Un eslabón roto naranja indica un flujo activo sin conexión de red. Abra el icono para ver las conexiones. Se requiere acceso a Infraestructura. Al quitar el vínculo, la [conexión](connections.md) permanece en el registro.

Para vincular una conexión, pulse **Añadir** en las conexiones de red de la ventana del flujo. La lista ofrece primero las conexiones en las que interviene un servidor del despliegue de origen o de destino. Desmarque **Solo los servidores de estos despliegues** para verlas todas. Si estos servidores no tienen ninguna conexión que ofrecer, la lista muestra todas las conexiones desde el principio.

---

### Mapeo de datos { #data-mapping }

Un mensaje representa un tipo de intercambio, por ejemplo, un pedido o una cancelación. Cada mensaje tiene sus propios grupos y reglas. Seleccione un mensaje en la banda situada encima de las reglas o pulse **Crear un mensaje**. Puede elegir el destino ahora o vincular el mensaje más adelante en **Flujo**. Un mismo mensaje puede tener varios destinos. La línea bajo la banda indica el mensaje abierto y sus destinos. Use el lápiz para cambiarle el nombre y la papelera para eliminarlo. Al eliminar un mensaje, se eliminan sus reglas y se quita de todos los flujos a los que estaba vinculado. Si contiene reglas, la ventana muestra primero lo que pierde cada salida: el número de reglas, las instancias afectadas y las entradas que deja de recibir. Si algunas reglas no indican su salida, solo se muestra el número total de reglas. Con o sin reglas, indica los grupos que usted añadió, que se eliminan con el mensaje, y los trabajos que dejan de estar vinculados a él. Los propios trabajos y los despliegues se conservan. El botón indica **Eliminar de todos modos** cuando el mensaje tiene reglas, grupos añadidos o vínculos con flujos o trabajos, y **Eliminar** en los demás casos.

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
   - **Sin las instancias**: la copia incluye solo la definición de la interfaz, los flujos, los responsables y los metadatos
   - **Con las instancias**: la copia incluye también las instancias y todo lo configurado en ellas. Revise la descripción de la copia antes de confirmar.
4. En **Empresas de la copia**, conserve **Las mismas que el original** o reserve la copia para una empresa (vea más abajo)

Los grupos y las reglas de mapeo conservan su orden. Las asignaciones de campos, las condiciones y los lugares de procesamiento se refieren a los pasos correspondientes de la copia. Para elegir una empresa necesita permiso de lectura de empresas. Si la interfaz cambia antes de confirmar, revise las opciones de copia actualizadas.

Una copia con las instancias conserva sus despliegues, sus estados, sus exclusiones y sus vínculos a conexiones de red. Usa los mismos trabajos que el original: el cambio de un trabajo compartido se aplica a los dos. Cuando la copia sustituye el despliegue donde se ejecuta un trabajo, usa el trabajo del mismo nombre en el nuevo despliegue, o lo crea con los mismos parámetros. Los vínculos de los trabajos con mensajes apuntan a los mensajes de la copia.

**Una copia para una empresa**: úsela cuando las mismas dos aplicaciones intercambian los mismos datos para otra empresa, en otros despliegues. El campo ofrece las empresas del origen y del destino, y aparece cuando tienen alguna. La copia se restringe a la empresa elegida. Cada flujo copiado pasa, lado por lado, al despliegue que sirve a la empresa en su entorno: entre los que la sirven, el que tiene menos empresas. Se queda en un despliegue compartido por todo el grupo cuando ningún otro sirve a la empresa de forma más específica. Un lado cuya aplicación no usa la empresa conserva su despliegue, igual que los del middleware.

Si marca **Copiar las instancias** y elige una empresa, **Instancias que copiar** muestra todas las instancias de la interfaz, marcadas por defecto. Desmarque las que desee excluir. Antes de confirmar, revise en el diálogo los flujos, instancia por instancia.

- Los flujos que se copian a los despliegues de la empresa, cada uno con sus dos despliegues
- Los flujos que no se copian y el motivo. En uno de los extremos hay varios despliegues igualmente adecuados para la empresa o ninguno que le preste servicio
- **Ninguno de sus flujos se puede copiar: esta instancia no se crea.**
- **No copiado (fuera de la selección)** indica las instancias que ha desmarcado

**Qué se copia**:

| Datos | Copiado |
|-------|---------|
| Definición de la interfaz (nombre, apps, tipo de ruta) | Sí |
| Flujos (extract / transform / load / direct) | Sí |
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
| Sufijo de nombre | " - copia" | " (nueva versión)", en su idioma |

---

## Preguntar al asistente

Pregunte a Kad qué instancias tiene una interfaz, en qué entornos están y qué despliegues utilizan, flujo por flujo.

Kad también lee los trabajos: su nombre, la aplicación o el servidor que los ejecuta, sus parámetros, los mensajes vinculados a ellos y las demás interfaces que los usan. Lee además el contenido de las reglas de mapeo. Pregunte, por ejemplo: «¿Qué interfaz ejecuta el trabajo Pedidos nocturnos?» o «¿Qué reglas de INT-12 tienen una condición?»

Cuando Kad lee una interfaz o su historial, no recibe las direcciones de origen y destino ni la URL de supervisión. Le indica que las consulte en la ventana del trabajo, en la pestaña **Instancias**.

Kad prepara los cambios de los trabajos como vistas previas que usted aprueba: añadir un trabajo, nuevo o ya usado por una interfaz, modificarlo, quitarlo, y vincular o desvincular un mensaje. Un cambio se aplica a todas las interfaces que usan el trabajo, y la vista previa las indica. También puede pedir otro nombre u otro lugar para una sola interfaz. Kad no puede deshacer estos cambios: pida uno nuevo.

[Kad](ai-assistant.md) lee el tipo de cada interfaz y puede encontrar interfaces por tipo. También lee sus empresas, calculadas o restringidas. Puede restringir una interfaz a algunas empresas, o quitar la restricción, como una vista previa que usted aprueba. Cuando el cambio retira flujos de instancias, la vista previa los lista, y la aprobación los comprueba de nuevo. Ese cambio no se puede deshacer: cambie de nuevo las empresas con una nueva vista previa.

Kad puede mover una instancia a otro entorno sin cambiar sus despliegues. Revise la vista previa y apruebe el cambio. También puede pedir a Kad que cambie una ruta. Indíquele qué reglas de mapeo debe trasladar a un nuevo flujo y cuáles debe eliminar. Antes de aprobar, revise las instancias, las configuraciones y los vínculos a conexiones de red afectados.

Pida a Kad que cambie el estado de un solo uso. Si el mismo flujo se utiliza varias veces, pida a Kad la lista de usos de la instancia e indique el número deseado. Revise los despliegues y el estado propuesto antes de aprobar el cambio.

---

## Consejos

- **Documente primero el "por qué"**: Use la **Especificación** de la pestaña Vista general para capturar la intención antes de sumergirse en flujos e instancias.
- **Use el panel lateral desde cualquier pestaña**: Responsables, criticidad, indicador PII y el resto persisten inmediatamente, de modo que puede actualizarlos mientras revisa reglas o instancias.
- **Una interfaz, varios entornos**. Use una sola interfaz con una instancia por entorno. Añada más instancias cuando las sedes o las empresas utilicen sus propios despliegues.
- **Agrupe sus reglas de mapeo**: Para interfaces con más de un puñado de campos, organice las reglas en grupos de mapeo (Cabecera, Líneas de detalle, Pie, etc.). Hace que la revisión y el análisis de impacto sean mucho más fáciles.
- **Mantenga el middleware explícito**: Si los datos fluyen a través de middleware, defina el tipo de ruta como **Vía middleware** en la pestaña Flujo y elija las aplicaciones middleware. El Mapa de interfaces renderizará entonces la ruta de datos real.
- **Duplique las interfaces similares**. Para crear una interfaz parecida a otra, use **Duplicar interfaz** y modifique lo que cambie. Si hay un emisor y varios destinatarios, conserve una sola interfaz y añada cada destino en **Flujo**, con **+** junto a **Salidas**.
- **Vincule cada origen y cada destino a su conexión de red**, en **Instancias**, para poder seguir la ruta desde la interfaz de negocio hasta la conexión de red.
