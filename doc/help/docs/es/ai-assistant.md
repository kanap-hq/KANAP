# Kad

Kad es el asistente de chat integrado de Kadratis. Está conectado a los mismos datos con los que ya trabaja (aplicaciones, activos, tecnologías, incidentes, proyectos, solicitudes, tareas, contratos, documentos de la base de conocimiento y datos maestros), para que pueda hacer preguntas en lenguaje sencillo en lugar de hacer clic por varias pantallas para encontrar una respuesta.

Kad no reemplaza al resto de la aplicación. Es una forma más rápida de resumir contexto, localizar registros, redactar texto o preparar cambios. Las operaciones sensibles siempre se muestran como vistas previas que debe aprobar antes de que se escriba nada de vuelta en Kadratis.

!!! note "Kad frente a Agentes IA"
    Kad es el asistente interactivo que **usted** dirige: usted pregunta, él responde y usted aprueba los cambios de uno en uno. Los **Agentes IA** son distintos: son ayudantes autónomos que vigilan su centro de servicios y proponen o gestionan el trabajo con tickets por su cuenta, dentro de los límites de aprobación que usted defina. Consulte [Agentes IA: vista general](agents-overview.md).

## Dónde encontrarlo

- Módulo: **Kad** (navegación superior)
- Ruta: `/ai`
- Permiso: `ai_chat:reader` le permite abrir el espacio de trabajo del chat e iniciar conversaciones
- Indicador de funcionalidad: requiere que la superficie de chat esté habilitada en su instancia. Si está desactivada, el espacio de trabajo muestra un aviso en lugar de la interfaz del chat.

El espacio de trabajo también está disponible para los administradores con `ai_chat:admin`, que pueden ver y moderar todo lo que hacen los usuarios habituales.

### Antes de aceptar el modelo incluido { #included-model-acceptance }

En el servicio alojado, Kad puede funcionar con el modelo incluido de Kadratis. Antes, un administrador acepta el proveedor y el lugar donde trata los datos. Los nuevos espacios de trabajo en prueba empiezan en este estado, con Kad desactivado.

Hasta entonces, la página de Kad se abre con normalidad, con sus sugerencias. Una casilla ocupa el lugar del campo de mensaje: *Acepto que {proveedor} ({lugar}) trate mis preguntas y los datos a los que se refieren para las respuestas de Kad. No se usan para entrenar sus modelos.*, seguida de *Otro modelo o desactivación: Administración › Kad*.

- Un administrador de la configuración de Kad marca la casilla. Esto activa Kad y registra la aceptación, con quién y cuándo. A continuación aparece el campo de mensaje.
- Las demás personas leen *Kad espera a que un administrador lo active.*

Los administradores también pueden aceptar en la página [Configuración de Kad](ai-settings.md#confirmar-el-modelo-incluido-de-kanap). Las organizaciones que usan un modelo propio nunca ven esta casilla.

!!! note "Chat desactivado"
    Cuando un administrador desactiva el chat en **Administración › Kad**, una persona que puede usar el chat sigue abriendo esta página, y la entrada Kad permanece en la navegación superior. La página dice *Kad está desactivado para este espacio de trabajo.* Un administrador del asistente también ve *Actívelo en Administración › Kad*, que abre la configuración de Kad. Las demás personas ven *Pida a un administrador que lo active.* Una persona sin el permiso de chat ve la página de acceso denegado. Mientras el modelo incluido espera su aceptación, la página muestra en su lugar la casilla de aceptación, incluso con el chat desactivado: véase [Antes de aceptar el modelo incluido](#included-model-acceptance).

## Iniciar una conversación

Cuando abre Kad por primera vez, llega a una pantalla de bienvenida con:

- Un breve eslogan ("Kad está listo") y una descripción de lo que puede preguntar
- Una sección **Para comenzar** con ejemplos de preguntas en los que puede hacer clic para enviarlos
- El cuadro de redacción en la parte inferior, listo para aceptar su primer mensaje

Haga clic en cualquier sugerencia para enviarla directamente o, en el caso de las preguntas que contienen un marcador `@`, colocar la sugerencia en el cuadro de redacción para que pueda terminarla.

Cuando se eligió un recorrido para el espacio de trabajo en su primera apertura, durante la prueba, las sugerencias empiezan por sus dos preguntas, entre las que usted puede leer, y luego las habituales, cinco como máximo:

| Recorrido | Preguntas |
|---|---|
| Presupuesto de TI | *¿Cuáles son las principales oportunidades de ahorro en el OPEX de TI?*, *¿Qué líneas presupuestarias no tienen responsable?* |
| Mapa del SI | *¿Qué tecnologías llegan al fin de soporte en los próximos seis meses?*, *¿Qué aplicaciones críticas no tienen plan de recuperación?* |
| Portafolio | *¿Qué proyectos superan su presupuesto?*, *¿Qué solicitudes esperan una decisión?* |

Escriba un mensaje y pulse **Intro** para enviarlo. **Mayús+Intro** inserta un salto de línea. El botón de enviar se desactiva cuando no hay nada que enviar y se transforma en un botón rojo **Detener** mientras Kad responde.

## La lista de conversaciones

La barra lateral izquierda muestra sus conversaciones anteriores. Use el icono de menú en la parte superior izquierda del área de chat para contraerla o expandirla.

La lista contiene:

- Un botón **Nueva conversación** en la parte superior
- Un campo de búsqueda que aparece en cuanto tiene al menos una conversación
- Conversaciones agrupadas por fecha: **Hoy**, **Ayer**, **Últimos 7 días**, **Más antiguo**

Cada fila muestra el título de la conversación (o **Sin título** cuando aún no se ha definido ninguno). Pase el cursor por encima de una fila o sitúe el foco en ella para mostrar:

- Un icono de lápiz: **Renombrar** la conversación. Haga doble clic en el título para hacer lo mismo.
- Un icono de papelera: **Eliminar** la conversación. La conversación y sus mensajes se eliminan. Esta acción no se puede deshacer. Si elimina la conversación que tiene abierta en ese momento, Kad cambia a un chat vacío nuevo.

La búsqueda filtra la lista por título a medida que escribe. El cambio de nombre y la eliminación se guardan de inmediato.

## Escribir un mensaje

El cuadro de redacción es el principal punto de control del espacio de trabajo. Admite:

- Texto de varias líneas, hasta 10 filas visibles antes de que se desplace
- Adjuntos: imágenes (PNG, JPG, GIF, WEBP) y hojas de cálculo (.xlsx, CSV)
- Menciones con `@` de registros de Kadratis
- Un recordatorio de atajos de teclado ("Intro para enviar · Mayús+Intro para nueva línea")

### Adjuntar imágenes y hojas de cálculo

Puede adjuntar imágenes (PNG, JPG, GIF, WEBP) y hojas de cálculo: libros de Excel (.xlsx) y archivos CSV. Hay tres maneras de añadirlos:

- Haga clic en el icono de clip (**Adjuntar un archivo**) y seleccione archivos de su ordenador
- Arrastre y suelte archivos sobre el cuadro de redacción (una superposición de ayuda confirma la zona de destino)
- Pegue un archivo directamente desde el portapapeles

Cada imagen pendiente aparece como una miniatura encima del texto. Cada hoja de cálculo pendiente aparece como un pequeño mosaico con su nombre y su tamaño. Haga clic en la pequeña **X** para quitar uno. Un mensaje admite hasta 8 adjuntos, entre imágenes y hojas de cálculo. Una vez alcanzado el límite, el clip se desactiva hasta que quite o envíe los adjuntos actuales.

Las imágenes se cargan junto con su mensaje para que Kad pueda describirlas, compararlas o extraer detalles.

Kadratis lee una hoja de cálculo cuando usted envía el mensaje:

- Un archivo puede tener hasta 5 MB y 20 000 filas. Solo se lee la primera hoja de un libro.
- Un archivo que no se puede leer (dañado, vacío, formato .xls antiguo, demasiado grande) se rechaza de inmediato, con el motivo. El mensaje no se envía.
- Kad recibe un resumen del archivo: los encabezados de columna, el tipo de cada columna (texto, número o fecha), las diez primeras filas con su número de línea en su archivo, y el número de filas. Para un archivo más largo, recibe también los valores que se repiten en las columnas de texto, como proveedores o categorías, dentro de un límite. Puede describir el archivo, decir qué contiene cada columna y detectar problemas en las primeras filas. No ve las demás celdas de las filas posteriores a las diez primeras.
- El resumen queda adjunto al mensaje durante el resto de la conversación.

### Importar una hoja de cálculo

Adjunte una hoja de cálculo y pida a Kad que la importe en una lista de Kadratis: aplicaciones, activos, proyectos, solicitudes, tareas, incidentes, líneas presupuestarias, contratos, proveedores, contactos, empresas, departamentos, centros de coste, cuentas, valores de dimensiones analíticas, procesos de negocio, calendarios laborales, o los vínculos de las tecnologías con los servidores y las aplicaciones. Necesita el derecho de importar en esa lista. Sin él, Kad nombra el derecho que le falta, con las palabras de **Administración › Roles**, y no prepara ninguna vista previa. Tampoco crea las filas de su archivo una por una. Un registro que usted describe por escrito se crea como de costumbre. Con ese derecho, Kad relaciona las columnas de su archivo con las columnas de la importación de la lista y muestra una vista previa:

- Cada columna de la importación, con la columna del archivo que lee (o un mismo valor para todas las filas), la confianza de Kad y cuántos valores leyó. Después, los valores que no pudo leer, las columnas del archivo que deja fuera, lo que supuso y las primeras filas tal como se importarán. En un archivo de tareas, la columna **Responsable** indica la persona asignada, salvo que el archivo tenga también una columna **Asignado a**.
- La **Comprobación de la importación**: la misma comprobación que la importación de la lista. Cuenta las filas que se crearán y las que se actualizarán, nombra cada registro que una fila actualiza por la línea de su archivo y su referencia, con cada valor que cambia, antes y después, y lista los errores y las advertencias con los números de línea de su archivo.
- Para las líneas de presupuesto y las aplicaciones, una fila nueva que se parece a una línea o a una aplicación que usted puede leer se descarta por defecto. La vista previa lista estas filas en **Se parece a una línea existente** o **Se parece a una aplicación existente**, como la importación de la lista: elija **Crear de todos modos**, o **Actualizar BL-12** o **Actualizar APP-12**, para una fila o para todas. Cada referencia abre su registro, y Kad menciona estas filas antes de que apruebe. Vea [Filas que se parecen a una línea existente](budget-file.md#lookalike-lines) y [Filas que se parecen a una aplicación existente](applications.md#lookalike-applications).
- Cuando el archivo no crea ni cambia nada, por ejemplo un archivo ya importado o un archivo cuyas filas se descartan todas, la vista previa indica «Nada que importar.» y **Aprobar** no está disponible. La vista previa sigue abierta: aún puede elegir **Crear de todos modos** en una fila descartada.
- Cuando la comprobación encuentra errores, **Aprobar** no está disponible y **Aprobar todas** deja fuera la vista previa. Diga a Kad qué significa un valor, o corrija su archivo y adjúntelo de nuevo. Kad prepara una nueva vista previa, que sustituye a la anterior.
- **Aprobar** ejecuta la importación con sus propios derechos, como lo haría la importación de la lista. El derecho es el que pide esa importación, tal como lo nombra **Administración › Roles**: por ejemplo **Administrador** en **Aplicaciones** para importar aplicaciones, **Colaborador** en **Incidentes** para importar incidentes. La vista previa muestra después lo que se creó y se actualizó. La pestaña **Historial** de cada registro creado o actualizado muestra el cambio como hecho por Kad para usted.
- Cada importación encuentra los registros que su archivo nombra como lo hace la importación de la lista, por ejemplo un proveedor escrito con otros acentos. Vea [Nombres de registros](csv-files.md#names-of-records). Un archivo de presupuesto también asocia un valor de una dimensión recomendada escrito en otro idioma. Kad puede proponer un registro existente para un nombre que su archivo escribe de otro modo. La comprobación acepta la propuesta solo si el registro existe y usted puede leerlo. La comprobación muestra las asociaciones bajo **N valores asociados**, con **Deshacer** en cada una, y marca con **Propuesto por Kad** un registro que la comprobación no habría encontrado sola. Un valor que la comprobación asocia por sí misma, por ejemplo `Logiciel` para `Software`, aparece como una asociación de la comprobación, aunque Kad haya propuesto el mismo registro. Una propuesta que la comprobación no acepta aparece como rechazada. Vea también [Comprobar y después cargar](budget-file.md#comprobar-y-despues-cargar).
- Cuando tiene el derecho de crear proveedores (**Miembro** en **Proveedores**), la vista previa muestra la casilla **Crear los proveedores que faltan**, marcada al abrirse. La comprobación lista los proveedores que crea la aprobación. Con la casilla desmarcada, o sin ese derecho, un proveedor que falta es un error. Una línea nueva sin empresa la paga la empresa de su centro de coste, o la única empresa del espacio de trabajo.
- Cada elección que hace en una vista previa vuelve a comprobar el archivo y da una nueva vista previa en el mismo lugar: una asociación que deshace, o **Crear de todos modos** o **Actualizar** en una fila descartada. La nueva vista previa ya no tiene **Suposiciones**: Kad las escribió antes de su elección. En un archivo de presupuesto, una columna cuya asociación deshace pierde la nota de Kad, que vuelve con **Volver a asociar**.
- En todas las importaciones, una celda vacía o una columna que falta en su archivo conserva el valor guardado en un registro que el archivo actualiza, y `-` lo borra, como en la importación de la lista. En las aplicaciones, los activos, los proyectos, las solicitudes, las tareas y los incidentes, un nombre que Kadratis no encuentra también conserva el valor guardado, con un aviso. Excepto para las líneas presupuestarias, Kad lee cada columna de su archivo que leería la importación de la lista, salvo que usted le pida dejarla de lado. Pida a Kad que borre un valor y él escribe `-` por usted. La comprobación cuenta los valores que borra la aprobación, por ejemplo «Se borrarán 3 valores». Vea [Celdas vacías y `-`](csv-files.md#empty-cells-and-clearing).
- Para las empresas, los departamentos, los proveedores y los contactos, una columna de referencias tal como la escribe su exportación (`COMP-12`, `DEPT-4`, `SUP-12`, `CTCT-4`) designa el registro que actualiza cada fila, como en la importación de la lista. La comprobación lista cada registro que se renombrará o pasará a otra empresa, y cada contacto que cambiará de dirección de correo electrónico. Cuando un valor de esa columna no lleva el prefijo, como en una columna de números de fila, Kad no lee ninguno de sus valores y empareja las filas por nombre, o los contactos por correo electrónico.
- Para los contratos, una columna de referencias (`CTR-12`) designa del mismo modo el contrato que cada fila actualiza. La verificación señala cada contrato que cambiará de nombre o pasará a otro proveedor. Sin el prefijo, Kad empareja las filas por nombre y proveedor.
- Para los incidentes, la columna **Ref.** de una exportación (`INC-12`) designa el incidente que actualiza cada fila, de modo que un registro exportado e importado de nuevo no crea ningún incidente. Sin el prefijo, Kad no lee ninguno de sus valores y cada fila crea un incidente. Una referencia que no designa ningún incidente que usted pueda ver rechaza la fila, como en la importación de la lista.
- Las horas de un archivo de incidentes se leen en la zona horaria que indica el encabezado de su columna, tal como lo escribe la exportación (`Detectado (Europe/Paris)`). Un encabezado que no indica ninguna se lee en su propia zona horaria, y la vista previa lo dice en **Suposiciones**.
- Para las tecnologías de los servidores y de las aplicaciones, un servidor, una aplicación o una tecnología solo se designa por su referencia con su prefijo (`AST-12`, `APP-3`, `TEC-5`). En una columna de números de fila, Kad no lee ninguno de los valores y encuentra cada registro por su nombre.
- Cuando una columna de direcciones de correo recibe una columna de nombres de personas, la vista previa lo dice una sola vez: «Esta columna contiene nombres: la importación espera direcciones». Dé a Kad las direcciones de esas personas o pídale que deje la columna vacía. La importación encuentra a las personas únicamente por su dirección.
- Una lista que su archivo reparte en varias columnas, por ejemplo tres columnas **Etiquetas**, rellena una sola columna de la importación. Kad reúne los valores de cada fila en el orden del archivo, cada uno una sola vez. Esto vale para las columnas que admiten varios valores: las etiquetas de una tarea, los alias y los clústeres de un activo, los métodos de acceso, la residencia de los datos, las empresas, los departamentos y los despliegues de una aplicación, y las unidades esperadas de una cuenta.
- El botón **Descargar el archivo (.xlsx)**, junto a **Rechazar**, da el archivo que Kad preparó, en .xlsx con el formato de la importación de la lista: las columnas de la importación, sus valores tal como los lee la importación (códigos de lista, fechas), una fila por cada fila de su archivo. Puede completarlo e importarlo con el botón **Importar** de la lista. El [Registro de auditoría](audit-log.md) anota cada descarga, como cualquier exportación.
- En las líneas presupuestarias, cada fila del archivo crea una nueva línea, salvo las filas descartadas o elegidas para actualizar la línea a la que se parecen. En las aplicaciones, una fila que crearía una aplicación sigue las mismas elecciones.
- El [Registro de auditoría](audit-log.md) anota cada importación hecha con Kad, con el nombre del archivo y los recuentos, bajo el origen **Asistente de IA**.
- El modelo de IA solo recibe el resumen del archivo (encabezados, tipos de columna, diez primeras filas, valores que se repiten en las columnas de texto) y los recuentos de la comprobación, con el código y la columna de cada error. Para las líneas de presupuesto recibe también los valores de las dimensiones del espacio de trabajo, los números de línea y las referencias de las filas que se parecen a líneas existentes, y los valores que la comprobación asoció o no pudo asociar, con los nombres más parecidos del espacio de trabajo. Para las aplicaciones recibe los números de línea y las referencias de las filas que se parecen a aplicaciones existentes. Para todas las listas salvo las líneas de presupuesto, recibe el número de línea, la referencia y el nombre de cada registro que una fila actualiza, y los nombres de las columnas que cambian. Las demás celdas y los mensajes de la importación se quedan en la vista previa.

### Mencionar registros con `@`

Escribir `@` abre el **selector de menciones** encima del cuadro de redacción. Le permite hacer referencia a cualquier registro de Kadratis al que tenga acceso, con dos modos complementarios:

- **Prefijo de tipo**: códigos cortos que corresponden a una única familia de entidades. Ejemplos:
  - `@T-5`: tarea con la referencia T-5
  - `@DOC`: documentos de la base de conocimiento recientes
  - `@APP backup`: aplicaciones que coinciden con "backup"
  - `@BL-12`: la línea presupuestaria con la referencia BL-12. `@BL` solo lista líneas presupuestarias de ambos tipos. Los antiguos números siguen funcionando: `@OPX-12` o `@CPX-3` encuentra su línea
  - `@SUP-3`, `@COMP-1`, `@CTCT-2`, `@DEPT-4`, `@CTR-2`: el proveedor, la empresa, el contacto, el departamento o el contrato con esa referencia
  - `@MEM-4`: el colaborador con esa referencia. `@MEM` solo lista los colaboradores
  - `@PRJ`, `@REQ`, `@INC`, `@TEC`, `@AST`, `@CONN`, `@INT`, `@LOC`, `@CTR`, `@COMP`, `@CTCT`, `@DEPT`, `@SUP`, `@BP`
- **Texto simple**: cualquier otra cosa (`@payroll`, `@server-2`) ejecuta una búsqueda entre tipos ordenada por relevancia. También encuentra las líneas presupuestarias por el nombre de sus valores analíticos.

Use las teclas de flecha para desplazarse por las sugerencias, **Intro** o **Tab** para confirmar y **Escape** para cerrar el selector. Los resultados se agrupan por tipo de entidad (Conocimiento, Tareas, Proyectos, Aplicaciones, Activos, Contratos, etc.) para que pueda distinguir de un vistazo qué tipo de registro va a insertar.

Cuando confirma una sugerencia, el cuadro de redacción sigue mostrando una etiqueta legible (`@DOC-152`, `@SAP S/4HANA`). Cuando se envía el mensaje, cada mención se expande en un enlace real que Kad puede seguir hasta el registro de origen.

### Editar o regenerar un mensaje

Pase el cursor sobre cualquiera de sus mensajes anteriores para obtener acciones a nivel de mensaje:

- **Copiar**: copia el texto del mensaje al portapapeles
- **Editar**: vuelve a abrir el mensaje en un editor en línea; al guardar se envía la nueva versión y se trunca todo lo que vino después (la conversación se vuelve a ejecutar desde ese punto)
- **Regenerar** (en las respuestas del asistente): pide a Kad que produzca otra respuesta a la misma pregunta

Editar es la herramienta adecuada cuando se da cuenta de que su pregunta anterior no era clara. Regenerar es la herramienta adecuada cuando la pregunta estaba bien pero la respuesta no.

## Cómo responde Kad

Kad va mostrando su respuesta carácter a carácter. Mientras la genera:

- El cuadro de redacción sigue disponible para que pueda preparar una pregunta de seguimiento
- El botón de enviar muestra un icono rojo **Detener**. Al hacer clic se cancela la respuesta en curso
- Aparece un pequeño indicador "Usando herramientas…" cuando Kad busca en Kadratis, obtiene un documento o ejecuta otra llamada a herramienta
- El número y el tipo de herramientas utilizadas se resumen debajo de la respuesta una vez completada

Cuando termina la generación, el foco vuelve al cuadro de redacción para que pueda continuar la conversación sin recurrir al ratón.

Las imágenes almacenadas en Kadratis, como los archivos adjuntos, se muestran con normalidad. Una imagen alojada en otro sitio web no se carga por sí sola, ni en una respuesta, ni en sus propios mensajes, ni en la vista previa de un cambio propuesto. Aparece como un enlace con un icono de imagen: haga clic en él para abrir la imagen en una pestaña nueva. No se envía ninguna solicitud a ese sitio hasta que usted hace clic.

### Llamadas a herramientas { #tool-calls }

Kad usa un pequeño conjunto de herramientas internas para responder preguntas: `Search all`, `Search knowledge`, `Get document`, `Get entity context` y algunas otras. Cada llamada a herramienta aparece como una línea compacta debajo del mensaje ("ha usado Buscar todo · 8 resultados"). Normalmente no necesita leer los detalles de las herramientas, pero están ahí si quiere ver exactamente en qué registros se basó la respuesta.

Cuando pregunta dónde se define un ajuste, Kad lo busca primero entre las páginas de configuración (`Buscar un parámetro`). Da la página con su ruta de menú en su idioma, y dice si puede abrirla y cambiar sus parámetros. Si puede abrirla, enlaza la página. Si no, nombra la página, el derecho que necesita y que lo concede un administrador de su espacio de trabajo, sin enlace a la página. Un ajuste de la instalación que el operador de la plataforma gestiona fuera de su organización se indica como tal, sin pantalla. Cuando ninguna página de configuración nombra el ajuste que pregunta, Kad dice que no lo ha encontrado, y puede citar una página sobre el mismo tema como pista. Buscar un ajuste no cambia nada. Si le pide cambiar un ajuste para el que no tiene ninguna acción, Kad le da la página donde puede hacerlo.

Cuando pregunta cómo hacer algo en Kadratis, por ejemplo los pasos de una página de configuración o de una tarea, Kad lee el manual de usuario de su versión de Kadratis, en su idioma (`Explorar el manual de usuario`, `Leer el manual de usuario`). Describe las pantallas como lo hace el manual y enlaza la sección que ha leído en doc.kadratis.com. Cuando la pregunta no se refiere claramente a una pantalla de Kadratis, por ejemplo cómo vaciar una cola de impresión, Kad busca también en los documentos de su espacio que usted puede leer y cita el que responde.

`Search all` encuentra las líneas presupuestarias por el nombre de sus valores analíticos e indica a Kad qué valores tiene cada línea. Kad nombra una línea presupuestaria por su referencia `BL-12`, y sus enlaces abren la línea. Un número solo, como 21, designa `BL-21`. Los antiguos números siguen funcionando: `OPX-12` o `CPX-3` encuentra su línea.

Kad lee las líneas OPEX y CAPEX juntas. Una pregunta que no nombra ninguno de los dos tipos abarca ambos, y Kad puede filtrar o agrupar las líneas por tipo.

Kad lista y lee las tecnologías para los usuarios que pueden leer la infraestructura. Puede filtrarlas por familia, editor, versión, responsable, fin de soporte, número de servidores o falta de identificador de vulnerabilidad, y leer las versiones, los servidores, las aplicaciones, los responsables, los contactos de soporte, los enlaces web y el ajuste de las alertas de vulnerabilidad de una tecnología. Nombra la entrada del catálogo a la que se parece una tecnología introducida a mano, y los vínculos que pueden pasar a una versión del catálogo. También lee las dos vistas del informe [Fin de soporte](end-of-support.md#preguntar-al-asistente), así como la versión y las fechas de cada aplicación. Si se le pregunta por un servidor, una aplicación o una tecnología por su nombre, sin su referencia, también lee los registros relacionados. Pregunte, por ejemplo: «¿Qué tecnologías no tienen responsable de TI?» Los asistentes conectados por MCP obtienen las mismas respuestas.

Cuando se siguen las vulnerabilidades, Kad también lista, cuenta y lee las vulnerabilidades, para los usuarios que leen la infraestructura. Un elemento es una CVE en una versión de una tecnología, como en la página [Vulnerabilidades](vulnerabilities.md). Kad puede filtrarlas por gravedad, explotación, estado, alertas, tecnología, fecha de publicación, activo o aplicación. También puede conservar las tecnologías en uso en el parque, o las filas que ya no coinciden. Las cuenta por gravedad, por tecnología o por versión, en filas y en CVE distintas, como la página: «117 filas (112 CVE)». Salvo que pida otra cosa, Kad conserva las vulnerabilidades por revisar que están en las alertas, como la página. También dice cuándo leyó Kadratis la NVD, CVE.org y las correcciones anunciadas por los editores por última vez, y si la última lectura falló. Para una tecnología, solo dice que no hay ninguna vulnerabilidad conocida después de una búsqueda que se completó. Si no, da el motivo, por ejemplo que la tecnología no tiene identificador. También lee las vulnerabilidades publicadas de las versiones sin uso. Los servidores y las aplicaciones que alcanza una vulnerabilidad siguen los vínculos directos, como los cuenta la página (consulte [Lo que Kadratis cuenta](vulnerabilities.md#what-kanap-counts)). En los activos y las aplicaciones, Kad lee cuántas vulnerabilidades quedan por revisar y cuántas son críticas o altas. También dice qué actualizar primero, como la pestaña [Por actualizar](vulnerabilities.md#to-update): la versión a la que pasar y cuántas vulnerabilidades corrige. Dice dónde falta un número exacto y qué vulnerabilidades podría aclarar, y compara dos fichas de la misma versión, CVE por CVE. Pregunte, por ejemplo: «¿Qué aplicaciones críticas están afectadas por una CVE explotada?» o «¿Qué deberíamos actualizar primero?» Los asistentes conectados por MCP obtienen las mismas respuestas.

Kad lista, cuenta y lee los incidentes. Los filtra por activo, aplicación o tecnología, los agrupa por registro vinculado o por mes y lee el tiempo de resolución. Un incidente restringido que usted no puede ver no aparece en ninguna parte. Consulte [Preguntar al asistente](incidents.md#preguntar-al-asistente).

Kad lee los contratos como los muestra la lista de [Contratos](contracts.md): el estado del periodo en curso (por decidir, en curso, renovado, termina sin renovación, vencido), el próximo vencimiento y la fecha límite de rescisión, con el plazo de decisión de su espacio de trabajo y las decisiones de renovación ya registradas. También lee lo que cubre un contrato: sus aplicaciones, activos, tecnologías y líneas presupuestarias. Pregunte, por ejemplo: «¿Qué contratos están por decidir y qué aplicaciones cubren?» o «¿Qué contratos cubren APP-8?» Los asistentes conectados por MCP obtienen las mismas respuestas.

Kad lee las interfaces por instancia, tal como se muestran en la pestaña **Instancias** de cada interfaz. Puede filtrar y contar las interfaces de una lista por el entorno de sus instancias o por los entornos que estas utilizan realmente. Por ejemplo, puede buscar instancias de QA que usan despliegues de producción. En el detalle de una interfaz, Kad lee cada instancia flujo por flujo. Indica los dos despliegues, las diferencias entre entornos, los trabajos con su lugar, sus parámetros y los mensajes vinculados, así como las conexiones de red si tiene acceso de lectura a Infraestructura. También lee el contenido de las reglas de mapeo y encuentra una interfaz por el nombre de uno de sus trabajos. Las direcciones de origen y destino y la URL de supervisión de un trabajo no se le transmiten: consúltelas en la ventana del trabajo, en la pestaña **Instancias**. Los asistentes conectados a través de MCP obtienen las mismas respuestas.

Kad nombra un registro por su referencia, como `APP-8`, `BL-14` o `COMP-3`, o por su nombre cuando no tiene, como un proceso de negocio. La referencia o el nombre lleva a la página del registro cuando usted puede abrirla. También puede pedirle un registro por su referencia, por ejemplo «Muéstrame COMP-3.»

Kad nombra un contrato por su referencia, como `CTR-5`, con un enlace a su página cuando usted puede leer los contratos.

Para una tarea de renovación, indique a Kad la referencia del contrato y la fecha deseada para el recordatorio. Compruebe ambos datos en la tarjeta de aprobación. Tras su aprobación, la tarea aparece en el contrato con esa fecha de vencimiento.

Kad nombra un registro vinculado al que usted consulta solo si puede leer su módulo, como la página del registro: las aplicaciones de un proyecto requieren las aplicaciones, sus activos la infraestructura, sus procesos de negocio los procesos de negocio, sus solicitudes de origen las solicitudes. Un Business Contributor solo obtiene los proyectos, solicitudes y aplicaciones en los que participa. Los servidores en los que se ejecuta una aplicación son la excepción: vienen con la aplicación, como en su pestaña **Despliegues**. Si se le pregunta por una persona, Kad da lo que le muestra la lista de usuarios: un administrador de usuarios obtiene el perfil completo, los demás el nombre, el correo electrónico y el estado. Los asistentes conectados por MCP obtienen las mismas respuestas.

Un administrador de usuarios con acceso a todos los datos lee con Kad lo que muestran **Administración › Roles** y **Administración › Acceso a los datos**. Un lector de la organización con acceso a todos los datos también lee los roles. Kad lista los roles, el número de personas de cada uno y los derechos que da cada rol, con las palabras de la pantalla Roles. Indica quién está limitado a qué empresas, centros de coste o grupos, en Lectura o en Edición, quién está limitado sin ningún nodo y quién ve una empresa. La lista de usuarios incluye también todos los roles de una persona y su acceso. Pregunte, por ejemplo: «¿Quién está limitado a Alpha Spain, y con qué acceso?» o «¿Qué roles dan el nivel Administrador en presupuesto?» Una persona cuyo propio acceso está limitado no lee estos datos, aunque sea administradora de usuarios, y Kad lo indica. Kad no cambia nada de esto: el acceso a los datos de una persona, sus roles, los derechos de un rol y la creación o desactivación de una persona se quedan en las pantallas de **Administración**. Los asistentes conectados por MCP obtienen las mismas respuestas.

Kad lee el [historial](record-history.md) de un registro, tal como lo muestra su pestaña **Historial**, para cualquier persona que pueda abrir el registro. Pregunte, por ejemplo: «¿Quién cambió los importes de BL-12?» Un registro sin pestaña Historial no tiene historial en Kadratis: Kad lo indica y no reconstruye ninguno a partir de otros datos. El historial de una persona o de un rol lo lee un administrador de usuarios con acceso a todos los datos, tal como lo muestran la pestaña **Historial** de la ventana del usuario y el botón **Historial** de la página Roles. Los asistentes conectados por MCP obtienen las mismas respuestas.

Cuando Kad suma importes presupuestarios, una línea cuya moneda no tiene tipo de cambio para el año queda excluida de la suma. Kad indica entonces qué monedas y años ha excluido. Los asistentes conectados por MCP reciben la misma respuesta.

Kad lee las cifras de personal del informe [Coste por ETC](reports.md#coste-por-etc) para cada año y columna presupuestaria: el coste y los ETC de las líneas en personas o días, el coste de las líneas con precio diario y los días que compran. Kadratis calcula el coste por ETC y la tarifa diaria media por proveedor, empresa, centro de coste o cualquier otra agrupación, como hace el informe, y Kad los cita. Pregunte, por ejemplo: "¿Cuáles son los ETC externos y la tarifa diaria media por proveedor en 2026?" Cuando usted no nombra ni OPEX ni CAPEX, Kad responde para ambos tipos. Los asistentes conectados por MCP reciben las mismas respuestas.

Kad también da las cifras de otros informes presupuestarios. Con derecho de lectura sobre las cuentas, totaliza el presupuesto por cuenta de consolidación, como el informe [Cuentas de consolidación](reports.md#cuentas-de-consolidacion). Sin ese derecho, Kad dice que hace falta el derecho sobre las cuentas. Mide varias columnas o años en una misma respuesta y añade una segunda agrupación, por ejemplo el presupuesto, la revisión y el aterrizaje previsto de cada empresa, o cada proveedor a lo largo de tres años. Encuentra los mayores aumentos o disminuciones entre dos columnas, 10 por defecto, como el informe [Top aumento / disminución](reports.md#top-aumento-disminucion). Da los ETC mes a mes con la media y el mes más alto, como [Plantilla por mes](reports.md#plantilla-por-mes). Pregunte, por ejemplo: "¿Qué líneas suben más del presupuesto 2026 a la revisión?" o "¿Cuál es el presupuesto de cada proveedor en 2025, 2026 y 2027?" Kad lee todas las líneas presupuestarias, mientras que los informes leen las líneas aún activas el 1 de enero del año anterior al primer año mostrado, así que una línea terminada antes puede hacer que una cifra difiera del informe. Los asistentes conectados por MCP reciben las mismas respuestas.

Kad lee los parámetros **Introducción por cantidad y precio** y **Unidades esperadas** de una cuenta, y nombra las unidades como la pestaña **Presupuesto**. Con el derecho de modificar las cuentas, los cambia tras su aprobación. Encuentra las líneas presupuestarias cuya columna **Por verificar** contiene **Cantidad y precio**, **Cuenta fuera del plan de la empresa**, **Run o build** o **Valores vinculados**, y dice para una línea qué cuenta espera una introducción por cantidad y precio y qué columnas están por verificar, a qué plan contable pertenece su cuenta y qué plan usa su empresa pagadora, o qué valor propone lo que la línea no contiene. Los asistentes conectados por MCP reciben las mismas respuestas.

Con derecho de lectura sobre Informes, Kad lee el contracargo tal como lo muestran los informes [Contracargo global](reports.md#contracargo-global) y [Contracargo por empresa](reports.md#contracargo-por-empresa): el importe imputado a cada empresa y departamento beneficiarios, lo que paga cada empresa, el neto, las ratios por usuario y sobre la facturación, y las líneas imputadas a una empresa. Cuando usted no nombra ni OPEX ni CAPEX, cubre ambos tipos. Kad repite los avisos del informe, como una línea que no pudo repartir, una línea sin empresa pagadora o un importe sin tipo de cambio. Cuando su acceso a los datos está limitado, las cifras cubren las líneas que usted puede leer, sin el total del grupo, y Kad lista las líneas imputadas a una empresa solo para las empresas de su acceso. Los asistentes conectados por MCP reciben las mismas respuestas.

Kad lee cuatro clases de datos de referencia, tal como los muestran sus pantallas. No modifica ninguna.

- **Centros de coste**, con derecho de lectura sobre los centros de coste: el árbol de grupos de centros y centros de coste, la empresa y el responsable del presupuesto de cada nodo, y el número de líneas OPEX y CAPEX que lo usan. Kad lista todos los nodos bajo un grupo, en todos los niveles, o solo los nodos situados justo debajo.
- **Calendarios laborales**, con derecho de lectura sobre los calendarios laborales: los días laborables de un año, mes a mes, y los festivos de un calendario estándar. Kadratis calcula el total del año y Kad lo cita. Un país sin calendario en su espacio de trabajo no tiene ninguno, y Kad no calcula sus días.
- **Dimensiones analíticas**, con derecho de lectura sobre la analítica: la configuración de cada dimensión (los tipos de línea a los que se aplica, si un valor es obligatorio, si cualquiera puede añadir un valor), su número de valores y las líneas que la usan. Una dimensión obligatoria solo cuenta como obligatoria mientras está activada.
- **Tipos de cambio y moneda de reporting**, con derecho de lectura sobre el presupuesto: la moneda de reporting, la moneda por defecto, las monedas permitidas, el tipo de cada moneda para cada año con su fuente, los tipos introducidos a mano y los tipos que faltan.

Un tipo de cambio es el importe en la moneda de reporting por 1 unidad de la moneda. En un espacio de trabajo que informa en euros, un tipo de 0,89 para USD significa 1 USD = 0,89 EUR. Kadratis calcula el tipo inverso y el tipo entre otras dos monedas, por ejemplo de USD a CHF, y Kad los cita.

Sin el derecho que pide una clase de datos de referencia, Kad nombra el derecho que falta. Cuando su acceso a los datos está limitado, usted lee todos los datos de referencia, como en las pantallas. Solo los recuentos de líneas presupuestarias cubren su acceso, y las monedas listadas con sus tipos son las de las líneas y contratos que usted puede leer.

Kad lee el historial de un centro de coste, un calendario o una dimensión, tal como lo muestra su pestaña **Historial**. `Search all` encuentra un centro de coste, un calendario o una dimensión por su código o su nombre. No busca los tipos de cambio: Kad los lista en su lugar.

Pregunte, por ejemplo: «¿Qué centros de coste dependen de Group IT?», «¿Quién es el responsable del presupuesto de FR-TRV-600?», «¿Cuántos días laborables tiene Francia en 2026?», «¿Qué dimensiones son obligatorias?» o «¿Cuál es el tipo del USD para 2026?» Los asistentes conectados por MCP reciben las mismas respuestas.

Con el derecho de lectura sobre la configuración del portafolio, Kad lee los colaboradores tal como los muestra **Portafolio › Colaboradores**: la persona, su puesto, su equipo, su responsable y su tipo de contrato, su disponibilidad en días al mes y por semana, sus competencias con su nivel, su clasificación por defecto, sus notas y los días de proyecto registrados. Kad encuentra un colaborador por su referencia, como `MEM-4`, o por su nombre. Kad solo nombra la empresa por defecto de un colaborador si usted puede leer las empresas. Si puede consultar el portafolio sin tener acceso a su configuración, puede pedir a Kad el historial de su propia ficha de colaborador. Pregunte, por ejemplo: «¿Quién es MEM-4?» o «¿Qué colaboradores son expertos en SAP?» Los asistentes conectados por MCP reciben las mismas respuestas.

Pregunte a Kad o a un asistente conectado por MCP «¿Qué proyectos podrían terminar con retraso?» o «¿Cuándo tendrá libre el equipo de Infraestructura la mitad de su capacidad?». Las respuestas se basan en la [hoja de ruta del portafolio](portfolio-planning.md) tal como aparece al abrir la página. Incluyen las fechas de fin calculadas, los plazos incumplidos y los proyectos que ocupan al equipo en una semana concreta. La fecha de disponibilidad corresponde a la primera semana a partir de la cual la carga prevista se mantiene en la mitad o menos de la capacidad reservada a los proyectos. Necesita acceso de lectura a la planificación y a los proyectos. Para ver los nombres de las personas o consultar la carga de una de ellas, también necesita acceso de lectura a los informes del portafolio.

Pregunte «¿Por qué termina PRJ-5 en esa fecha?» para conocer las dependencias, los proyectos prioritarios o los límites de capacidad semanal que influyen en la previsión. Con «¿Qué falta por completar en la hoja de ruta?» puede localizar las estimaciones que faltan, el trabajo sin asignar y las fichas de colaboradores que conviene revisar. También puede preguntar qué versión está vigente, cuándo se validó y qué parámetros utiliza. Si aún no se ha validado ninguna versión, Kad indica los parámetros actuales.

Kad lee el coste de un proyecto o de una solicitud tal como se lo muestra la pestaña **Costes** (vea [Costes](portfolio-projects.md#costs)): la estimación, el realizado y el aterrizaje previsto por ejercicio, las líneas presupuestarias vinculadas con su parte, y los costes introducidos. En un proyecto, también lee el presupuesto, la desviación y sus causas. Un presupuesto que aún no está congelado se indica como no congelado, sin desviación. Sin el derecho **Costes del portafolio**, Kad indica que el coste no se puede leer con sus derechos, y da el esfuerzo en días. Con el nivel **Lector**, da los totales y el tiempo por tipo de contrato, e indica que el coste de cada persona requiere el nivel **Lector detallado**. A partir de **Lector detallado**, también da cada persona con su coste diario. Cuando su acceso a los datos está limitado, las líneas fuera de su acceso cuentan en un solo importe, sin su nombre ni su referencia. Kad no lee ni cambia el coste diario de un tipo de contrato ni el de un perfil de colaborador (vea [Configuración del portafolio](portfolio-settings.md#daily-cost)). Pregunte, por ejemplo: «¿Cuál es el aterrizaje previsto de PRJ-5?» o «¿Por qué PRJ-5 supera su presupuesto?» Los asistentes conectados por MCP reciben las mismas respuestas.


Con el nivel **Miembro** en los costes del portafolio, Kad fija la parte de una línea presupuestaria vinculada para un ejercicio, en porcentaje, en importe, o como línea completa. También puede vaciar el año, que toma entonces el último porcentaje de un año anterior: la vista previa indica cuál (vea [Líneas presupuestarias](portfolio-projects.md#lineas-presupuestarias)). También añade un coste introducido, con su etiqueta, su valor de la dimensión **Tipo de coste** y un importe por ejercicio. Cada cambio llega como una vista previa que usted aprueba. Pregunte, por ejemplo: «Fija la parte de BL-12 en PRJ-5 al 30 % en 2026.» Kad vincula una línea presupuestaria a un proyecto o a una solicitud con los demás vínculos del registro (vea más abajo). Congelar el presupuesto o volver a congelarlo, cambiar o eliminar un coste introducido, marcar los miembros que cubre una línea y los costes diarios se quedan en la pestaña **Costes**. Los asistentes conectados por MCP solo leen.

Los totales vienen de Kadratis. Una lista de líneas presupuestarias o de contratos llega con el total de todos los registros que coinciden, todas las páginas incluidas, y con el total de los registros listados, así que Kad cita uno de los dos o pide una suma a Kadratis. Si usted pide las diez líneas más grandes y su total, Kad da el total de esas diez líneas. Cuando su acceso a los datos está limitado a algunas empresas o centros de coste, Kad indica que sus recuentos y totales cubren su acceso, y no los presenta como el total del espacio de trabajo.

Cuando Kad prueba un valor de filtro que un campo no admite, por ejemplo «activa» para el estado de una aplicación (que es «activado» o «desactivado»), Kadratis lo rechaza y lista los valores aceptados. Kad vuelve entonces a buscar con el valor correcto.

Cuando usted pide un cambio que su rol no permite, Kad nombra el derecho que le falta, por ejemplo «necesita el derecho de modificar los proyectos». Un administrador lo añade a su rol.

Para los valores de las listas de [Configuración del Panorama IT](it-ops-settings.md), como la categoría o los métodos de acceso de una aplicación, el tipo de un servidor, el protocolo de una conexión o el rol de un servidor en un despliegue, Kad acepta el nombre que se muestra en pantalla, en inglés, francés, alemán o español, o el código. Rechaza un valor con **Dejar de proponer** marcado, salvo si el registro ya lo tiene, como hace su página. También rechaza un valor desconocido y lista los valores permitidos.

Kad solo hace los cambios que sus pantallas le permiten hacer, en los registros a los que puede llegar desde ellas. Con el derecho de contribuir a los proyectos, puede pedir a Kad que cambie el propósito de un proyecto y sus vínculos con aplicaciones, activos, líneas presupuestarias y procesos de negocio. El derecho de contribuir a las solicitudes cubre los mismos vínculos en las solicitudes. Un Business Contributor solo hace estos cambios en los proyectos y solicitudes en los que participa. Vincular un registro requiere el derecho de leer su módulo, y vincular un proceso de negocio el nivel Miembro en los procesos de negocio. Cambiar el nombre de un proyecto o sus demás campos requiere el derecho de modificar los proyectos, como en la página del proyecto. Cuando Kad añade o quita un vínculo, como un contacto, una aplicación o un enlace web, la pestaña **Historial** de cada registro afectado muestra el cambio como cuando usted lo hace en la pantalla, con Kad para usted como autor.

Con el nivel Colaborador en los incidentes, Kad registra un incidente, cambia sus campos, hace avanzar su estado hasta Cerrado, añade notas al diario y vincula activos, aplicaciones y tecnologías. Con el nivel Miembro en las tareas, crea una tarea de seguimiento en un incidente. Con el nivel Administrador en los incidentes, reabre o cancela un incidente, con un motivo, y activa o desactiva su restricción. El cierre congela el incidente. Su eliminación se queda en su pantalla. Consulte [Preguntar al asistente](incidents.md#preguntar-al-asistente).

Con el nivel Miembro en Conocimiento, Kad crea un documento, cambia su texto y sus propiedades, lo vincula a registros y lo publica. En un documento publicado, un cambio del título, del resumen o del texto espera en los cambios sin publicar: el texto publicado sigue igual hasta que usted publique el documento o apruebe su publicación por Kad. Vea [Conocimiento](knowledge.md).

Con el nivel Miembro en la infraestructura, Kad crea una tecnología, la adopta del catálogo de Kadratis, la crea a partir de un nombre publicado en CVE.org o completa una tecnología introducida a mano vinculándola a su producto, del catálogo o de CVE.org. Para una entrada del catálogo que ya está en sus tecnologías, aunque se haya renombrado, Kad no prepara una segunda tecnología: nombra la suya con su referencia y su nombre actual, y ofrece abrirla o modificarla. Cambia sus campos, añade versiones y cambia sus fechas, la vincula a aplicaciones y servidores, pasa los vínculos de una versión introducida a mano a la versión del catálogo, añade o quita sus responsables, sus contactos de soporte y sus enlaces web, y activa o desactiva sus alertas de vulnerabilidad, para toda la tecnología o para una versión. Vincular una aplicación también requiere el derecho de leer las aplicaciones. Añadir un contacto de soporte requiere el derecho de leer los contactos. Pida a Kad que deshaga un cambio que hizo en la conversación: prepara una vista previa que restablece lo anterior. La creación o la adopción de una tecnología y el movimiento de vínculos a una versión del catálogo no se pueden deshacer, y una versión añadida de paso se queda. La eliminación de una tecnología o de una versión, los archivos adjuntos, los identificadores de vulnerabilidad y el nuevo cotejo de las vulnerabilidades (**Actualizar**) se quedan en las pantallas. Consulte [Preguntar al asistente](technologies.md#preguntar-al-asistente).

Kad también lee las [utilidades](utilities.md) y el [software seguido](applications.md#tracked-software) de las aplicaciones y, con su aprobación, crea, modifica y elimina una utilidad, vincula una utilidad a su producto, cambia el tipo de una ficha, elige el software seguido de una aplicación y le une una tecnología o una utilidad que es el mismo producto. Cuando una aplicación y una tecnología tienen el mismo nombre, pregunta cuál. Tres de estos cambios no se pueden deshacer: una aplicación que deja su software seguido, una unión, y una aplicación cambiada a tecnología o a utilidad.

Con el mismo nivel, cuando se siguen las vulnerabilidades, Kad cambia el estado de las vulnerabilidades a **Por revisar**, **Tratada** o **No afectada**, con una nota si usted la da. Nombre una CVE para cambiar todas sus filas, añada una tecnología, o una tecnología y una versión, para acotar, o describa las filas con los filtros de la página. Un cambio abarca 5000 filas como máximo, como en la página. La vista previa dice cuántas filas y CVE cambian. **Aceptada** no es un estado: Kad propone **Tratada** con una nota, o **No afectada**. Pida a Kad que deshaga el cambio en la conversación. Pregunte, por ejemplo: «Marca CVE-2024-3094 como no afectada en TEC-3, el paquete no está instalado». Consulte [Preguntar al asistente](vulnerabilities.md#preguntar-al-asistente).

Con el nivel **Miembro** en Aplicaciones, puede pedir a Kad que añada, modifique o quite [instancias](interfaces.md#instances) y sus flujos. Puede mover una instancia a otro entorno y conservar sus despliegues. La vista previa muestra los cambios en las reglas de mapeo aplicables y las diferencias entre entornos.

Con el mismo nivel, Kad añade un [trabajo](interfaces.md#jobs) a una interfaz, lo modifica o lo quita, y vincula o desvincula un mensaje. El cambio de un trabajo se aplica a todas las interfaces que lo usan, y la vista previa las indica. Kad no puede deshacer estos cambios: pida uno nuevo.

Si va a cambiar una ruta, indique a Kad qué hacer con las reglas de mapeo asociadas a los flujos anteriores. Revise las eliminaciones en la tarjeta de aprobación. Los asistentes conectados a través de MCP solo tienen acceso de lectura.

Cuando Kad crea una línea presupuestaria, pregunta si la línea es OPEX o CAPEX si usted no lo ha dicho. No cambia el tipo de una línea existente: use **Cambiar el tipo...** en el espacio de trabajo de la línea (consulte [Cambiar el tipo](budget-lines.md#cambiar-el-tipo)). Kad solo define el contrato de las líneas OPEX. Una línea CAPEX llega a sus contratos mediante los vínculos de su pestaña **Relaciones**.

Kad solo escribe totales. Cuando la cuenta de una línea espera una introducción por cantidad y precio, sus vistas previas sobre el presupuesto avisan antes de la aprobación de que la línea quedará por verificar, en **Por verificar**: los importes de una línea, una nueva línea con importes, un cambio de cuenta o de fin de validez, y una modificación en bloque. Cuando la cuenta también espera unidades, el aviso las nombra. Un cambio de cuenta también avisa para una columna construida a partir de líneas de cálculo sin ninguna en esas unidades. Complete las líneas de cantidad y precio en la pestaña **Presupuesto** de la línea. Vea [Cuando la cuenta espera una introducción por cantidad y precio](budget-lines.md#quantity-and-price-expected).

### Modificar registros en bloque { #changing-records-in-bulk }

Kad modifica un campo en muchas líneas presupuestarias o aplicaciones a la vez, como **Modificar la selección** en la lista. Necesita el mismo derecho: el nivel Miembro en el presupuesto, o en las aplicaciones. Designe los registros con un filtro de la lista, como un proveedor o un centro de coste, o con sus referencias (`BL-3`, `APP-7`). Use uno u otro en una solicitud. Dos registros que toman el mismo valor bastan: Kad prepara una sola vista previa para todo el cambio. Un filtro toma los registros activados, salvo que nombre un estado. Las aplicaciones retiradas quedan fuera, salvo que nombre un ciclo de vida.

- En las líneas presupuestarias: el centro de coste, la cuenta, la empresa pagadora, el proveedor, el responsable de TI, el responsable de negocio, run o build, o el valor de una dimensión.
- En las aplicaciones: los responsables de negocio o los responsables IT (las personas que nombre sustituyen a las del rol), la categoría, el ciclo de vida, la criticidad de negocio o la criticidad cibernética.

Pida, por ejemplo: "Pasa las líneas del proveedor Acme al centro de coste IT-01" o "Haz a Claire Martin responsable IT de APP-3 y APP-7".

La vista previa muestra los registros afectados, el campo y su nuevo valor, cuántos registros cambian, cuántos ya tienen este valor y cuántos se rechazan, con el motivo. En las líneas presupuestarias, también indica cuántas líneas aparecerán en la columna **Por verificar**, por ejemplo «Por verificar: 3», y lo repite tras la aprobación. Lista cada registro que modifica, hasta 200: su referencia, que abre el registro, su nombre, su valor antes y su valor después. Por encima de diez registros, el enlace bajo la lista muestra los demás. Los registros que usted no puede modificar no están en la lista: la vista previa los cuenta, con el motivo.

Cada registro de la lista tiene una casilla. Desmárquela para excluir el registro. El registro sigue en la lista, y puede marcarlo de nuevo. El recuento sobre la lista sigue cada cambio, por ejemplo «2 conservadas de 3». Si desde la vista previa han entrado más registros en la selección y esta listaría más de 200, las casillas dejan de funcionar: pida una nueva vista previa a Kad. **Aprobar** aplica el cambio a los registros conservados. Cuando todos los registros están excluidos, no hay nada que aprobar y la vista previa lo indica.

Por encima de 200 registros, la vista previa da el recuento y los primeros registros por su referencia, sin casillas. Kad propone acotar la selección.

Tras la aprobación, la lista sigue en la vista previa y marca cada registro como **Modificada**, **No modificada** o **Excluida**. Un cambio no se puede deshacer. La pestaña **Historial** de cada registro lo muestra como hecho por Kad para usted.

Kad rechaza un cambio:

- Cuando la solicitud no designa ningún registro, o nombra un filtro y referencias a la vez
- Cuando no encuentra el valor o la persona que nombra
- Por encima de 5000 registros. Acote el filtro
- Que vaciaría la cuenta, la empresa pagadora, una dimensión obligatoria, la categoría o el ciclo de vida

Si la lista cambia entre la vista previa y su aprobación, la vista previa falla y no se modifica nada. Esto incluye un registro que no está en la lista y que el cambio modificaría ahora. Pida una nueva a Kad. Mientras otra operación de presupuesto está en curso, la vista previa sigue abierta: apruébela de nuevo cuando esa operación haya terminado. Los asistentes conectados por MCP solo leen.

### Eliminar un registro { #deleting-a-record }

Kad elimina un registro cada vez: una tarea, un contacto, una ubicación, un documento, una línea presupuestaria (OPEX o CAPEX), una conexión o una interfaz. Cada eliminación llega como una vista previa que usted aprueba. Una eliminación no se puede deshacer.

La vista previa lista lo que se va con el registro, como los comentarios, los registros de tiempo, los adjuntos, las versiones y los vínculos. Solo nombra lo que usted puede leer y cuenta el resto entre los demás vínculos. Si el registro cambia entre la vista previa y su aprobación, Kadratis rechaza la eliminación. Pídala de nuevo a Kad para obtener una vista previa nueva.

En una conversación, solo una eliminación espera su aprobación a la vez. Cuando usted pide eliminar varios registros, Kad los prepara uno tras otro.

Kad necesita el nivel que pide la pantalla:

| Registro | Nivel |
|---|---|
| Tarea | Administrador de las tareas |
| Contacto | Administrador de los contactos |
| Ubicación | Miembro de las ubicaciones |
| Documento | Administrador de conocimiento, con el derecho de escribir en su biblioteca |
| Línea presupuestaria | Administrador del presupuesto |
| Conexión | Miembro de la infraestructura |
| [Utilidad](utilities.md) | Administrador de la infraestructura |
| Interfaz | Administrador de las aplicaciones |

Cuando su acceso a los datos está limitado a algunas empresas o centros de coste, Kad no elimina contactos ni líneas presupuestarias, como las pantallas.

Kad rechaza lo que las pantallas rechazan:

- Una tarea que una solicitud nombra como su origen
- Una línea presupuestaria con importes en una columna congelada
- Una interfaz con instancias, salvo que usted pida eliminarlas con ella
- Un documento integrado en un registro. Se va cuando se elimina su registro.

Los demás registros, como las aplicaciones, los activos, los contratos, los proyectos, las solicitudes, los incidentes y las tecnologías, se eliminan en sus pantallas. Kad lo dice e indica la pantalla. Los asistentes conectados por MCP solo leen.

### Lo que Kad no lee { #what-plaid-does-not-read }

Kad no lee:

- El registro de auditoría (**Administración › Registro de auditoría**)
- Los agentes IA

Cuando una pregunta toca uno de estos elementos, Kad dice que no puede leerlo y nombra la pantalla que lo muestra, como la nombran sus menús en el idioma de su perfil. Una búsqueda sin resultado indica a Kad lo que no ha buscado, para que la respuesta no afirme que el registro no existe. Lo mismo ocurre con un campo: el contexto de un registro incluye sus campos principales, y Kad lee el registro completo antes de decir que un campo está vacío. Los asistentes conectados por MCP obtienen las mismas respuestas.

## Artefactos y vistas previas

Algunas respuestas incluyen material adicional que no encaja de forma natural dentro del hilo de chat. Kadratis los llama **artefactos**.

Casos habituales:

- Un bloque largo de texto o markdown que Kad preparó para usted
- Una comparación **Antes / Después** en paralelo de un registro que Kad quiere actualizar
- Un borrador de importación o conjunto de cambios que requiere su aprobación

Los artefactos se abren en un panel lateral a la derecha del espacio de trabajo. El panel se puede mostrar u ocultar haciendo clic en el botón de pestaña **Artefactos** en el borde derecho de la pantalla.

El panel se abre automáticamente cuando:

- Llega una vista previa larga durante una respuesta en streaming
- Una vista previa pendiente necesita su decisión (estas siempre abren el panel, ya que debe actuar sobre ellas)

Para las vistas previas de cambios pendientes, el panel ofrece dos botones:

- **Aprobar**: confirma el cambio y permite que Kad lo aplique
- **Rechazar**: cancela el cambio. Kad indica que el cambio se ha rechazado y no prepara nada en su lugar. Si su solicitud pedía varios cambios, continúa con los demás.

Cuando hay varias vistas previas pendientes, **Aprobar todas** y **Rechazar todas** actúan sobre todas a la vez.

Una vista previa, y el mensaje que Kad escribe después de que usted la apruebe o la rechace, están en el idioma de su perfil (el de su navegador si su perfil no fija ninguno), con los nombres de campo y los valores de las pantallas. Una línea presupuestaria pedida con un importe llega como una sola vista previa: una sola aprobación crea la línea, su versión presupuestaria del año y el importe.

Cuando usted pide un cambio que Kad no puede hacer, como eliminar un proyecto o volver a lanzar el cotejo de las vulnerabilidades, Kad lo dice e indica la pantalla donde puede hacerlo. No prepara ningún otro cambio en su lugar.

Nada que modifique los datos de Kadratis se aplica de forma silenciosa. La vista previa es la barrera de control.

## Indicadores de uso

Encima del cuadro de redacción, un pequeño indicador muestra cuánto queda del volumen mensual incluido:

- **Uso integrado**: cuando Kad funciona con el modelo incluido de Kadratis en lugar de con uno de los modelos propios de su organización, esto muestra cuántos mensajes quedan en el mes actual y la fecha en la que se restablece la cuota. Un administrador ha confirmado ese modelo antes (consulte [Configuración de Kad](ai-settings.md#confirmar-el-modelo-incluido-de-kanap)). Cuando se alcanza el límite, el cuadro de redacción se desactiva y un texto de ayuda invita a los administradores a cambiar a un modelo propio; consulte [Modelos IA](ai-models.md).

Las personas que pueden abrir **Administración > Kad** ven también una barra fina bajo el cuadro de redacción, cuando la conversación tiene al menos un intercambio. **Volumen procesado** suma los tokens de entrada y de salida de cada mensaje de esta conversación. Cada pregunta reenvía los mensajes anteriores, de modo que el volumen crece más rápido que el número de turnos. **Contexto de la última solicitud** es la entrada de la última pregunta. La barra muestra también los tokens de entrada y los tokens de salida de la conversación.

## Consejos

- **Use prefijos para mayor precisión**: `@T-`, `@DOC-`, `@PRJ-`, `@REQ-`, `@INC-`, `@TEC-`, `@COMP-`, `@DEPT-`, `@SUP-`, `@CTCT-` corresponden directamente a las referencias nativas de Kadratis. Son la forma más rápida de apuntar Kad a un registro concreto y sobreviven al copiar y pegar porque son idénticos a lo que ve en el resto de la aplicación.
- **También los contratos**: `@CTR-` señala un contrato a Kad del mismo modo, por ejemplo `@CTR-5`.
- **Inicie una nueva conversación por tema**: mantener las preguntas no relacionadas en conversaciones separadas reduce la ventana de contexto, acelera las respuestas y disminuye el gasto en tokens. La lista de conversaciones está agrupada por fecha para que pueda encontrarlas de nuevo con facilidad.
- **Apruebe y rechace con criterio**: las vistas previas son lo único que se interpone entre Kad y sus datos reales. Tómese el segundo extra para leer la comparación antes de hacer clic en **Aprobar**.
- **Detenga en lugar de esperar**: si Kad toma un camino equivocado a mitad de la generación, pulse el botón **Detener** en lugar de esperar a que termine. Ahorrará tokens y su siguiente mensaje puede corregir el rumbo.
- **Suelte las imágenes directamente**: arrastrar una captura de pantalla sobre el cuadro de redacción es más rápido que el selector de archivos, y pegar desde el portapapeles también funciona. Úselo al describir un problema de interfaz o al pedir a Kad que lea un gráfico.
