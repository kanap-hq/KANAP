# Contactos

Los Contactos documentan las personas con las que trabaja: gestores de cuenta de proveedores, ingenieros de soporte, consultores y otras partes interesadas externas. Vincule contactos a proveedores para crear un directorio de contactos de proveedores, y referencíelos desde aplicaciones y ubicaciones para información de soporte.

## Primeros pasos

Navegue a **Datos maestros > Contactos** para ver su directorio de contactos. Haga clic en **Nuevo** para crear su primera entrada.

**Campos obligatorios**:
- **Correo electrónico**: La dirección de correo del contacto (se usa como identificador único)

**Muy recomendados**:
- **Nombre** / **Apellido**: El nombre del contacto
- **Proveedor**: Para qué proveedor trabaja este contacto
- **Tipo de contacto**: El rol del contacto en el proveedor (Comercial, Técnico, Soporte u Otro). Elegir un proveedor lo fija en Comercial; cámbielo si es necesario.

**Opcionales pero útiles**:
- **Puesto de trabajo**: Su cargo o posición
- **Teléfono** / **Móvil**: Números de teléfono, introducidos con un código de país
- **País**: Ubicación (código de país ISO)

**Consejo**: Vincule primero los contactos a los proveedores, luego referencíelos desde aplicaciones y ubicaciones para información de soporte consistente.

---

## Trabajar con la lista

La cuadrícula de Contactos proporciona un directorio buscable de todos los contactos externos. Cada celda de una fila es un enlace clicable que abre la página del contacto.

**Columnas predeterminadas**:
- **Referencia**: La referencia que asigna Kadratis (`CTCT-3`)
- **Apellido** / **Nombre**: Nombre del contacto
- **Proveedor**: El proveedor para el que trabaja
- **Correo electrónico**: Dirección de correo
- **Activo**: Si el contacto está actualmente activo (Sí / No)

**Columnas adicionales** (mediante el selector de columnas):
- **Puesto de trabajo**: Su cargo
- **Teléfono** / **Móvil**: Números de teléfono
- **País**: Ubicación
- **Creado**: Cuándo se creó el registro

**Ordenación predeterminada**: Por apellido, alfabético.

**Búsqueda rápida**: escriba una referencia, como `CTCT-3`, para encontrar ese contacto. Las cifras solas buscan en el texto.

**Filtros de columna**: el filtro **Referencia** acepta `CTCT-3` o `3`.

**Acciones**:
- **Nuevo**: Crear un nuevo contacto (requiere `contacts:member`)
- **Importar**: Importación masiva de contactos (requiere `contacts:admin`)
- **Exportar**: Exportar a un archivo CSV o un libro de Excel (requiere `contacts:admin`)
- **Eliminar seleccionados**: Eliminar los contactos seleccionados (requiere `contacts:admin`). Se quitan de los proveedores, líneas presupuestarias, contratos, aplicaciones, activos, ubicaciones, proyectos y solicitudes que los mencionan; esos elementos se conservan

---

## La página del contacto

Haga clic en una fila para abrir la página del contacto. Cada cambio se guarda solo: no hay botón de guardar. El botón **Historial** de la cabecera abre el historial del contacto en un panel lateral. Vea [Historial de los registros](record-history.md).

**Título**: el nombre del contacto. Haga clic en él para editar el nombre y el apellido uno al lado del otro; el cambio se guarda al salir de los dos campos o al pulsar Intro, y Escape lo cancela. Un contacto sin nombre muestra su correo electrónico en su lugar.

**Referencia**: la referencia del contacto (`CTCT-4`) aparece antes del nombre. Haga clic en ella para copiarla.

**Dirección de la página**: la dirección de la página usa la referencia, por ejemplo `/master-data/contacts/CTCT-4/overview`. La dirección anterior de la página de un contacto la sigue abriendo y se sustituye por la nueva.

**Encabezado**, bajo el nombre:
- **Proveedor**: el proveedor para el que trabaja este contacto, como enlace a su página. Un contacto sin proveedor muestra **Sin proveedor**: haga clic para abrir las propiedades y elegir uno.
- **Tipo de contacto**: el rol del contacto en el proveedor: Comercial, Técnico, Soporte u Otro. Haga clic para elegir otro. Aparece en cuanto el contacto tiene un proveedor.
- **Estado**: **Activo** o **Inactivo**. Haga clic para cambiarlo.
- **Usado en**: cuántos proveedores, líneas presupuestarias, contratos y otros elementos están vinculados al contacto. Haga clic para ir a la sección **Usado en**.

**Propiedades** (el panel de la derecha, que se abre con su pestaña o la tecla `P`):
- **Proveedor**: elija el proveedor en la lista, o escriba su nombre o su referencia (`SUP-12`). Un contacto con proveedor siempre tiene un tipo de contacto: elegir un proveedor para un contacto sin tipo le da **Comercial**, que puede cambiar enseguida. Quitar el proveedor quita también el tipo de contacto.
- **Tipo de contacto**: la misma elección que en el encabezado.
- **Correo electrónico**: obligatorio y único entre sus contactos.
- **Cargo**: su rol o puesto.
- **Teléfono** / **Móvil**: un prefijo y un número. Elija el prefijo en la lista o escríbalo. Si el contacto aún no tiene país, el prefijo lo establece.
- **País**: lista de países con búsqueda.

Los campos de texto se guardan al salir de ellos o al pulsar Intro, las listas en cuanto elige. Un valor que Kadratis no puede aceptar (un correo no válido o que ya usa otro contacto, un teléfono que no es un prefijo seguido de un número de 7 a 15 dígitos en total) muestra su mensaje bajo el campo y no se guarda.

**Notas**: notas libres (hasta 2.000 caracteres), bajo el encabezado. Se guardan un momento después de dejar de escribir y al salir del campo.

Pulse **Escape** o haga clic en el botón de cerrar para volver a la lista.

**Eliminar**, un icono de papelera arriba a la derecha, se muestra a los administradores de contactos (`contacts:admin`). Tras una confirmación, el contacto se elimina y se quita de los proveedores, líneas presupuestarias, contratos, aplicaciones, activos, ubicaciones, proyectos y solicitudes que lo mencionan; esos elementos se conservan. Vuelve a la lista.

### Usado en

La sección **Usado en**, bajo las notas, lista todo aquello a lo que está vinculado el contacto, una lista por tipo, cada una con su número: proveedores, líneas presupuestarias (OPEX y CAPEX, con su referencia `BL-`), contratos (`CTR-`), aplicaciones, activos, ubicaciones, proyectos (`PRJ-`) y solicitudes (`REQ-`). Cada fila muestra el rol del contacto: el tipo de contacto para proveedores, líneas presupuestarias y contratos, el rol escrito en la aplicación, el activo o la ubicación.

Haga clic en una fila para abrir su página. Una lista muestra hasta 50 elementos e indica cuántos hay en total. Solo ve las listas que tiene permiso para leer. Un contacto sin vínculos muestra una línea que lo indica.

### Crear un contacto

Haga clic en **Nuevo** en la lista. Se abre la página del contacto nuevo. Escriba el nombre y los apellidos uno junto al otro en el encabezado, y después el correo electrónico. El contacto se crea en cuanto indica un correo válido: pulse Intro o Tab, pase a otro campo o haga clic en **Crear**. Los números de teléfono también deben ser válidos. Elegir un proveedor fija el tipo de contacto en **Comercial**, que puede cambiar. Un contacto con proveedor necesita un tipo. Todas sus pestañas quedan entonces disponibles, y los demás campos se guardan automáticamente. Pulsar Escape en el nombre, hacer clic en **Cancelar** o salir de la página no crea nada, aunque ya haya escrito un nombre.

Mientras el contacto se está creando, el encabezado muestra **Crear** y **Cancelar** hasta que salga de la página. **Ctrl+S** funciona como el botón mostrado. **Crear** guarda el contacto cuando sus campos obligatorios están indicados y lo deja abierto. Si falta alguno, su etiqueta se pone en rojo con un icono de alerta y el cursor va a él. Una vez creado el contacto, **Crear** pasa a ser **Listo**: guarda lo que está escribiendo y le lleva de vuelta al punto de partida, la lista, la pantalla anterior o el proveedor desde el que empezó. **Cancelar** sale sin conservar nada. En un contacto ya creado, lo elimina. Si introdujo algo más que lo necesario para crearlo, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin el derecho a eliminar contactos. En cuanto otra persona ha hecho algún cambio, u otro registro lo designa como contacto, **Cancelar** se rechaza. Si sale de la página de otra forma, el contacto se conserva.

### Crear un contacto desde un campo de contacto

Allí donde elija un contacto (en un contrato, una línea presupuestaria, una aplicación, un activo, una ubicación, una tecnología o un proveedor), puede crear uno sin salir de la página. La lista termina siempre con una opción de creación. Sin escribir nada, **+ Nuevo contacto** abre un diálogo **Nuevo contacto** vacío. Cuando escribe un nombre que ningún contacto tiene exactamente, **+ Crear el contacto «nombre»** lo abre con el nombre y el apellido rellenados: el texto se corta en el primer espacio, y una sola palabra va al apellido. Escriba el correo electrónico, que es obligatorio, y el **Cargo** si lo conoce. **Crear** crea el contacto y lo elige. **Cancelar** o Escape cierra el diálogo sin crear nada. Un correo electrónico vacío, no válido o ya usado por otro contacto muestra su mensaje bajo el campo, y el diálogo sigue abierto.

Para ello se necesita el mismo derecho que para **Nuevo** en la lista de contactos. Sin ese derecho, una búsqueda que no encuentra a nadie le indica que pida a un administrador de su espacio de trabajo que cree el contacto.

---

## Dónde se usan los contactos

Los contactos aparecen en varios lugares de Kadratis. La sección **Usado en** de la página del contacto los lista todos.

### Contactos de proveedor

Cada proveedor tiene una pestaña de **Contactos** que muestra todos los contactos vinculados a ese proveedor. Puede crear un nuevo contacto directamente desde el espacio de trabajo del proveedor:

1. Abra el espacio de trabajo del proveedor y vaya a la pestaña **Contactos**.
2. Haga clic en **Nuevo contacto** junto a un tipo de contacto.
3. Complete los datos del contacto: el proveedor y el tipo de contacto están prerrellenados.
4. Haga clic en **Crear** y luego en **Listo**: vuelve a la pestaña **Contactos** del proveedor.

En **Añadir existente**, un contacto que crea desde la lista pertenece al proveedor, con el tipo de contacto de esa sección. Consulte [Crear un contacto desde un campo de contacto](#crear-un-contacto-desde-un-campo-de-contacto).

### Soporte de aplicaciones

En el espacio de trabajo de Aplicaciones, la pestaña **Técnico y soporte** referencia contactos para la escalación del soporte.

### Soporte de tecnologías

En el espacio de trabajo de Tecnologías, la pestaña **Operaciones** lista los contactos de soporte de una tecnología. Consulte [Tecnologías](technologies.md#operaciones). En la sección **Usado en** del contacto, una tecnología retirada aparece al final, marcada como **Desactivado**.

### Contactos de ubicación

Las ubicaciones pueden tener contactos de soporte (gestores de instalaciones, contactos del NOC, etc.).

---

## Importación/exportación CSV

La exportación escribe un archivo CSV o un libro de Excel (`.xlsx`): elija en **Formato** en el diálogo. La importación lee los dos. Consulte [Archivos CSV y Excel](csv-files.md).

Gestione contactos de forma masiva usando archivos CSV o libros de Excel.

**Exportar**: Descarga los contactos que muestra la lista con su referencia y sus detalles. Elija **Todo el registro** en el diálogo para todos los contactos.

**Importar**:
- Utilice la **Verificación previa** para validar antes de aplicar
- Puede crear nuevos contactos o actualizar los existentes
- **Emparejamiento por referencia**: una `reference` rellenada (`CTCT-4` o `4`) designa el contacto que la fila actualiza, aunque su correo electrónico haya cambiado. El contacto toma el nombre y el correo electrónico que da la fila. La verificación previa señala cada contacto que cambiará de nombre o de dirección de correo electrónico
- **Emparejamiento por correo electrónico**: cuando `reference` está vacía, o el archivo no tiene esa columna, la fila se empareja por la dirección de correo electrónico
- **Referencia desconocida**: una referencia que su espacio de trabajo no conoce rechaza la fila: «“CTCT-999” no es una referencia de este espacio de trabajo. Deje la celda vacía para importar la fila sin ella.» Es el caso de un archivo exportado desde otro espacio de trabajo
- **Cambio de correo electrónico**: un correo electrónico que ya tiene otro contacto se rechaza, y el mensaje da la referencia de ese contacto: «“ana@acme.example” ya pertenece a CTCT-7.»
- **Correo electrónico válido**: un valor que no es una dirección se rechaza, como en la página del contacto: «“Jean Dupont” no es una dirección de correo electrónico válida.» Una dirección que el contacto ya tiene nunca hace rechazar su fila
- **Una fila por contacto**: dos filas que actualizan el mismo contacto se rechazan: «Esta fila actualiza CTCT-7, como la fila 3. Deje una sola fila por registro.» Dos filas que crean el mismo contacto (mismo correo electrónico, sin distinguir mayúsculas y minúsculas) también se rechazan: «Mismos valores en email que en la fila 3.»

- **Celdas vacías y `-`**: en un contacto que el archivo actualiza, una celda vacía conserva el valor guardado y `-` lo borra. `-` borra los nombres, `job_title`, `phone`, `mobile`, `country` y `notes`. No puede borrar `reference`, `email` ni `active`: la fila se rechaza. Vea [Celdas vacías y `-`](csv-files.md#empty-cells-and-clearing)

**Columnas de proveedor**:
- `supplier_name` define el proveedor del contacto, por su referencia (`SUP-12`) o su nombre. Los nombres se encuentran como se describe en [Nombres de registros](csv-files.md#names-of-records): un nombre encontrado con otros acentos aparece en la verificación, y puede deshacer la asociación. Un nombre que no corresponde a ningún proveedor, o a varios, rechaza la fila. La importación nunca crea un proveedor
- `supplier_role` es el tipo de contacto para ese proveedor: `commercial`, `technical`, `support` u `other`, o la palabra que muestra la página del contacto, en cualquiera de los cuatro idiomas. Si se deja vacía, el contacto conserva su tipo, y un contacto sin tipo recibe **Comercial**, como en la página del contacto
- Un `supplier_name` vacío conserva el proveedor. `-` quita el proveedor y su tipo de contacto. `-` solo en `supplier_role` se rechaza, y también un tipo en un contacto sin proveedor
- Un cambio de proveedor hace lo mismo que elegir el proveedor en la página del contacto
- La exportación y la plantilla incluyen ambas columnas

**Campos obligatorios**: `email`, en un contacto nuevo

**Campos opcionales**: `reference`, `first_name`, `last_name`, `job_title`, `phone`, `mobile`, `country`, `supplier_name`, `supplier_role`, `notes`, `active`

**Notas**:
- Consulte [Archivos CSV y Excel](csv-files.md) para la codificación, el separador y los dos pasos de importación

---

## Consejos

- **Siempre establezca un proveedor**: Vincular contactos a proveedores los hace más fáciles de encontrar y gestionar.
- **Establezca el tipo de contacto**: Una vez vinculado un proveedor, elija si el contacto es Comercial, Técnico, Soporte u Otro. Esto ayuda al consultar contactos desde el espacio de trabajo del proveedor.
- **Use nomenclatura consistente**: Introduzca nombres en un formato consistente (p. ej., siempre "Nombre Apellido").
- **Marque contactos inactivos**: Cuando alguien deja un proveedor, márquelo como inactivo en lugar de eliminarlo. Esto preserva el registro de auditoría.
- **Incluya puestos de trabajo**: Los puestos de trabajo ayudan a identificar el contacto adecuado para diferentes necesidades (ventas vs. soporte vs. gestión de cuenta).
