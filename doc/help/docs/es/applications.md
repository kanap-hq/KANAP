# Aplicaciones

Aplicaciones es su registro central para documentar el panorama de aplicaciones IT. Cubre aplicaciones de negocio, herramientas de productividad, servicios de infraestructura y todo lo intermedio. Utilícelo para hacer seguimiento de la propiedad, despliegues, integraciones, relaciones financieras e información de conformidad en todo su portafolio.

## Categorías de aplicaciones

Cada aplicación o servicio pertenece a una **categoría** que describe su propósito principal. Esta clasificación ayuda a diferentes partes interesadas a filtrar y centrarse en lo que les importa.

| Categoría | Descripción | Ejemplos |
|-----------|-------------|----------|
| **Línea de negocio** | Aplicaciones de negocio principales que soportan procesos de negocio específicos | SAP, Salesforce, Workday, ERP personalizado |
| **Productividad** | Herramientas para el usuario final en el trabajo diario, incluidas utilidades y colaboración | Office 365, Acrobat Reader, Teams, Slack, Chrome |
| **Seguridad** | Herramientas para proteger sistemas, datos y acceso | CrowdStrike, Okta, plataformas SIEM, firewalls |
| **Analítica** | Herramientas de informes, inteligencia de negocio y almacén de datos | Power BI, Tableau, Snowflake |
| **Desarrollo** | Herramientas utilizadas por equipos de desarrollo y DevOps | Python, Git, Jenkins, VS Code, Docker |
| **Integración** | Plataformas que conectan sistemas y mueven datos | MuleSoft, Kafka, pasarelas API, herramientas ETL |
| **Infraestructura** | Servicios fundamentales de los que dependen otros sistemas | PostgreSQL, Redis, Kubernetes, sistemas de almacenamiento |

**Consejos para la clasificación**:
- Elija según el **propósito principal** de la aplicación, no según quién la gestiona
- En caso de duda, pregunte: "¿Para qué se usa principalmente esta herramienta?"
- Las categorías pueden personalizarse en **Panorama IT > Configuración** para coincidir con la terminología de su organización

### Filtrado por parte interesada

Diferentes equipos pueden usar categorías para centrarse en su área de responsabilidad:

| Parte interesada | Filtro sugerido |
|-------------------|-----------------|
| Ciberseguridad | Categoría Seguridad, o alta criticidad en todas las categorías |
| Mesa de servicio | Productividad + Línea de negocio (aplicaciones orientadas al usuario) |
| Infraestructura | Infraestructura + Integración |
| Arquitectura empresarial | Todas las categorías |

---

## Primeros pasos { #getting-started }

Navegue a **Panorama IT > Aplicaciones** para ver su lista. Para crear una aplicación:

1. Haga clic en **Nueva aplicación**. La página de la aplicación se abre con un título vacío en el encabezado. El resto de la página aparece atenuado.
2. Escriba el nombre de la aplicación o servicio, de 200 caracteres como máximo. Consulte [Nombres únicos](#unique-names).
3. Pulse Intro o Tab, o haga clic en **Crear**. Kadratis crea la aplicación de inmediato. Su referencia (`APP-12`) aparece y se abren todas las pestañas.

La nueva aplicación está **Activa**, en la categoría por defecto. Cámbielas en el encabezado y el panel de propiedades, y complete el resto:

- **Categoría**: el propósito principal de esta aplicación (ver categorías arriba)
- **Ciclo de vida**: Activo, Propuesto, Obsoleto, Retirado, o cualquier código personalizado definido en Configuración
- **Proveedor**: el proveedor que proporciona el software (vinculado a sus datos maestros de Proveedores)
- **Editor**: el editor del software (p. ej., Microsoft, SAP, Oracle)
- **Descripción**: qué hace esta aplicación
- **Clasificación**: la **Criticidad de negocio**, la criticidad cibernética, la confidencialidad de los datos y la ola de recuperación se eligen entre los niveles que su organización definió en **Panorama IT > Configuración**. Cada opción muestra la definición del nivel. Permanecen sin definir hasta que usted los seleccione
- **Versión**, **Puesta en marcha**, **Fin de soporte**, **Fecha de retiro**: la versión actual y sus fechas. El **Fin de soporte** y la **Fecha de retiro** no pueden ser anteriores a la **Puesta en marcha**
- **Licencia** y **Notas**: términos de licencia y notas internas de texto libre
- **Puede tener apps hijas**: usar esta aplicación como una "suite" que agrupa otras aplicaciones

Pulsar Escape en el título, hacer clic en **Cancelar** o salir de la página no crea nada, aunque ya haya escrito un nombre. Un nombre que ya usa otra aplicación se rechaza, con un mensaje bajo el título.

### Crear o cancelar { #cancelling-a-creation }

Mientras la aplicación se está creando, su encabezado muestra **Crear** y **Cancelar**. Permanecen hasta que salga de la aplicación. **Ctrl+S** funciona como el botón mostrado.

- **Crear** funciona como Intro: crea la aplicación y la deja abierta, con su referencia. Con el título vacío, el título pide uno
- Una vez creada la aplicación, **Crear** pasa a ser **Listo**. **Listo** guarda lo que está escribiendo y le lleva de vuelta al punto de partida: la lista o la pantalla anterior
- **Cancelar** cierra sin conservar nada. En una aplicación ya creada, la elimina. Si introdujo algo más que el nombre, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin el derecho a eliminar aplicaciones
- En cuanto otra persona ha hecho algún cambio, o hay otro registro vinculado, **Cancelar** se rechaza

Si sale de la aplicación de otra forma, esta se conserva. Elimínela como cualquier otra aplicación. La referencia de una aplicación cancelada no se reutiliza.

### Nombres únicos { #unique-names }

Dos aplicaciones no pueden tener el mismo nombre. La comparación no distingue mayúsculas de minúsculas e ignora los espacios de más, en los extremos o entre dos palabras: `CRM Ventas` y ` crm  ventas ` son el mismo nombre. Si el nombre ya está en uso, el mensaje nombra la aplicación que lo tiene, con su referencia (`APP-12`). La regla se aplica cuando crea, renombra, copia o importa una aplicación, y cuando crea una nueva versión.

Las aplicaciones que ya compartían nombre antes de esta regla siguen siendo editables. Su nombre solo se comprueba cuando cambia.

**Consejo**: Comience documentando sus aplicaciones más críticas. Utilice la pestaña **Despliegues** para capturar qué entornos existen (Prod, QA, Dev) y qué servidores los ejecutan, luego vincule interfaces, contratos y líneas presupuestarias a medida que avance.

**Permisos**:
- Ver: `applications:reader`
- Crear / editar, modificar en bloque: `applications:member`
- Importar / Exportar / Eliminar: `applications:admin`

---

## Trabajar con la lista { #working-with-the-list }

La cuadrícula de Aplicaciones proporciona una vista completa de su portafolio de aplicaciones.

**Filtro de alcance superior (Mostrar)**:
- **Mis aplicaciones**: muestra apps donde usted está listado en el panel de propiedades como **Responsable de negocio** o **Responsable IT**. Se admiten entradas con múltiples responsables.
- **Aplicaciones de mi equipo**: muestra apps donde cualquier miembro de su equipo de Portafolio está listado como Responsable de negocio o Responsable IT. Su propia propiedad también se incluye en este alcance. Deshabilitado si no está asignado a un equipo de Portafolio.
- **Todas las aplicaciones** (predeterminado): muestra la cuadrícula completa de Aplicaciones con el comportamiento predeterminado del filtro de ciclo de vida.
- Su selección se recuerda entre sesiones: al volver a la página se restaura su última elección.

**Columnas predeterminadas**:
- **Nombre**: Nombre de la aplicación, con debajo una línea "Incluida en: {suite}" para una aplicación incluida en una suite
- **Vulnerabilidades por revisar**: las vulnerabilidades aún por revisar en el [software seguido](#tracked-software) de la aplicación, en las tecnologías que declara o que sus servidores de despliegue tienen registradas y, en naranja, cuántas son críticas o altas (`5 · 2`). Vacía para una aplicación desactivada o cuando no queda ninguna. Haga clic para abrir la página [Vulnerabilidades](vulnerabilities.md) filtrada por la aplicación. Presente cuando se siguen las vulnerabilidades. Consulte [Lo que Kadratis cuenta](vulnerabilities.md#what-kanap-counts)
- **Categoría**: El propósito principal de la aplicación
- **Entornos**: Chips de colores que muestran entornos activos (Prod, Pre-prod, QA, Test, Dev, Sandbox). Pase el ratón para ver la URL base y el ciclo de vida.
- **Ciclo de vida**: Estado actual
- **Criticidad de negocio**: Nivel de importancia para el negocio
- **Editor**: Editor del software
- **Empresas**: las empresas que usan la aplicación, o **Todo el grupo**
- **Creado**: Cuándo se creó el registro

Una celda sin valor muestra un guion.

**Ordenación predeterminada**: **Nombre** ascendente (A a Z).

**Columnas adicionales** (mediante el selector de columnas):
- **Suites**: Suites padre a las que pertenece esta aplicación
- **Proveedor**: Nombre del proveedor vinculado
- **Responsables de negocio** / **Responsables IT**: Responsables asignados (truncado, pase el ratón o haga clic para verlos todos)
- **Departamentos**: los departamentos elegidos en la aplicación
- **Usuarios derivados {año}**: los usuarios contados para las empresas y departamentos de la aplicación en el año en curso, o en el año más cercano con datos. Un número de usuarios indicado a mano lo sustituye. La información emergente del encabezado lo explica
- **Alojamiento**: Derivado de las ubicaciones de servidores asignados a los despliegues de la app. Una aplicación en un clúster toma también las ubicaciones de sus miembros
- **Acceso externo**: Si la app es accesible desde internet
- **SSO habilitado** / **MFA habilitado**: Características de autenticación
- **Integración de datos / ETL**: Si la app participa en integraciones de datos
- **Líneas OPEX** / **Líneas CAPEX** / **Contratos**: Gasto y contratos vinculados
- **Componentes**: Aplicaciones hijas (si es una suite)
- **Clase de datos** / **Contiene PII** / **Residencia de datos**: Información de conformidad
- **Criticidad cibernética**, **Ola de recuperación**, **RTO**, **RPO**, **Estado/fecha de revisión**: Campos de clasificación y continuidad

**Progreso de la clasificación**: el mosaico Conformidad de su panel muestra cuántas aplicaciones visibles están revisadas, por revisar o aún tienen campos de clasificación por completar, además de los puntos que requieren acción. Cada cifra abre la lista de aplicaciones filtrada en consecuencia. Consulte [Mi panel](my-dashboard.md#conformidad).

**Filtrado**:
- Búsqueda rápida: coincide con el nombre y editor
- Los filtros de criticidad, criticidad cibernética, clase de datos y ola de recuperación listan sus valores en el orden del catálogo (la más crítica primero, las olas en orden de restauración).
- La mayoría de columnas usan filtros de conjunto de casillas que solo muestran los valores presentes en el conjunto de resultados actual. **Todos** marca todos los valores y **Ninguno** los desmarca todos. El filtro flotante muestra `Todos`, `Ninguno` o `N seleccionados` con una **x** para limpiar.
- **Empresas** y **Departamentos** filtran por sus valores. **Todo el grupo**, en el filtro **Empresas**, encuentra las aplicaciones que usa todo el grupo. Un filtro por una empresa también las encuentra.
- **Proveedor**, **Responsables de negocio**, **Responsables IT** y **Residencia de datos** también filtran por sus valores. Una aplicación se mantiene cuando uno de sus responsables o de sus países está marcado. **Residencia de datos** ofrece una casilla por país, y **(Vacío)** para las aplicaciones que no indican ninguno.
- Un enlace o una lista recordada que lleva un filtro de texto en una de estas cuatro columnas se abre sin él. Un filtro **Igual a** en **Proveedor** que coincide exactamente con un valor de la lista se abre con ese valor, marcado.
- Las aplicaciones retiradas están ocultas por defecto; use el filtro de **Ciclo de vida** para incluir Retiradas.
- **Vulnerabilidades por revisar** filtra por **Con vulnerabilidades graves**, **Con vulnerabilidades** o **Sin**, y ordena por las vulnerabilidades críticas o altas y luego por el total. Las aplicaciones desactivadas van al final y no entran en ningún valor del filtro.

**Acciones**:
- **Nueva aplicación**: Crear una nueva entrada (`applications:member`). Consulte [Primeros pasos](#getting-started)
- **Importar**: Importación masiva desde un archivo CSV o un libro de Excel (`applications:admin`)
- **Exportar**: Exportar las aplicaciones que muestra la lista a un archivo CSV o un libro de Excel (`applications:admin`). Consulte [Opciones de exportación](#export-options).
- **Copiar elemento**: Duplicar la aplicación marcada en la lista, con todas sus relaciones principales (`applications:member`). Consulte [Copiar aplicaciones](#copiar-aplicaciones) para saber qué se copia y qué no.
- **Modificar la selección**: Modificar un campo en todas las aplicaciones seleccionadas a la vez (`applications:member`). Consulte [Modificar aplicaciones en bloque](#changing-applications-in-bulk)
- **Cambiar de tipo**: Cambiar las aplicaciones seleccionadas a tecnologías o a utilidades (`applications:admin` e `infrastructure:member`). Consulte [Cambiar el tipo de una aplicación](#changing-type)
- **Eliminar seleccionadas**: Eliminar aplicaciones seleccionadas (`applications:admin`). Marque las aplicaciones una a una. Esta acción no está disponible si selecciona todas las filas filtradas desde el encabezado. No puede eliminar una aplicación que una interfaz utiliza como origen, destino o middleware. Esta regla también se aplica cuando una instancia de interfaz utiliza uno de sus despliegues, aunque solo sea para ejecutar un trabajo. Desactive la aplicación o modifique las interfaces para que dejen de utilizarla. La ventana de confirmación muestra las aplicaciones que se conservarán y cuántas interfaces utilizan cada aplicación. También indica cuántos despliegues se eliminarán junto con las demás aplicaciones y sus vínculos con otros elementos.

### Modificar aplicaciones en bloque { #changing-applications-in-bulk }

**Seleccionar aplicaciones**: Con el derecho de editar aplicaciones, la lista muestra una casilla delante de cada aplicación. Marque las aplicaciones una a una, o marque la casilla del encabezado de columna para tomar todas las aplicaciones del filtro y la búsqueda actuales, incluidas las que aún no se han cargado. Desmarque una aplicación para dejarla fuera. Cambiar los filtros, la búsqueda o el alcance **Mostrar** vacía la selección. La ordenación la conserva.

**Modificar un campo**:

1. Seleccione las aplicaciones y haga clic en **Modificar la selección** (icono de edición). El icono muestra el número de aplicaciones seleccionadas
2. Elija el **Campo**: **Responsables de negocio**, **Responsables IT**, **Empresas**, **Categoría**, **Ciclo de vida**, **Criticidad de negocio** o **Criticidad cibernética**
3. Elija el **Nuevo valor**. Para los responsables, elija una o varias personas. El diálogo cuenta las aplicaciones: cuántas cambiarán, cuántas ya tienen este valor y cuántas se rechazan. El recuento se repite con cada nuevo valor
4. Haga clic en **Modificar 12 aplicaciones** (con su recuento) para confirmar. La ventana muestra entonces el resultado. Haga clic en **Cerrar** para cerrarla. La lista detrás ya está actualizada

**Responsables**: Las personas elegidas sustituyen a los responsables de ese rol en cada aplicación. El otro rol conserva sus personas: modificar los **Responsables de negocio** deja los **Responsables IT** como estaban.

**Empresas**: Las empresas elegidas, al menos una, sustituyen a las de cada aplicación. Los departamentos de una empresa quitada se van con ella; los de las empresas que se mantienen se quedan. Una retirada que cambiaría interfaces o despliegues de una aplicación se rechaza para esa aplicación: quite la empresa desde su ficha, que muestra lo que se va con ella (consulte [Quitar una empresa](#removing-a-company)).

**Vaciar un campo**: En **Responsables de negocio**, **Responsables IT**, **Criticidad de negocio** y **Criticidad cibernética**, haga clic en **Vaciar el campo** (icono de goma) junto al valor. El valor muestra **Vacío**. En los responsables, el rol queda sin nadie. Las **Empresas**, la **Categoría** y el **Ciclo de vida** no se pueden vaciar.

**Conviene saber**:

- Una modificación abarca como máximo 5000 aplicaciones. Por encima, acote los filtros o seleccione menos aplicaciones
- Si la lista cambia entre el recuento y su confirmación, el diálogo muestra el nuevo recuento. Revíselo y vuelva a confirmar
- Si el recuento falla, haga clic en **Reintentar** junto al mensaje para volver a contar
- **Categoría**, **Ciclo de vida**, **Criticidad de negocio** y **Criticidad cibernética** solo ofrecen los valores que siguen disponibles en **Panorama IT > Configuración**
- Una nueva criticidad de negocio o cibernética pasa una aplicación revisada a **Por revisar**, como en la página de la aplicación
- Cada aplicación modificada tiene su propia entrada en su pestaña **Historial**
- [Kad](ai-assistant.md#changing-records-in-bulk) hace el mismo cambio cuando usted se lo pide en una conversación, con los mismos derechos. Su vista previa lista las aplicaciones que modifica, y usted puede excluir algunas antes de aprobarla

---

## El espacio de trabajo de Aplicaciones

Haga clic en cualquier fila para abrir el espacio de trabajo. El espacio de trabajo tiene un **encabezado** con metadatos rápidos, un **panel de propiedades** a la derecha (la tarjeta de identidad de la aplicación, siempre visible) y un **área de contenido** en el centro que cambia con cada pestaña.

Las pestañas son **Vista general**, **Despliegues**, **Interfaces**, **Operaciones**, **Vulnerabilidades** (cuando se siguen las vulnerabilidades), **Conformidad**, **Relaciones** e **Historial** (los cambios de la aplicación, vea [Historial de los registros](record-history.md)).

**Valores que ya no se proponen**: la categoría, el ciclo de vida, los métodos de acceso y el ciclo de vida de un despliegue ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las aplicaciones que ya lo tienen, que lo conservan al guardarse. Las demás aplicaciones no pueden tomarlo, ni en esta página, ni en masa, ni en una importación CSV, ni a través de Kad.

### Encabezado

El encabezado muestra:
- **Nombre de la aplicación** (editable en línea)
- **Referencia**: identificador corto que puede copiar
- Chip de **Ciclo de vida**: haga clic para cambiar
- Chip de **Criticidad de negocio**: muestra el nivel y abre un menú con los niveles de la organización
- **Vulnerabilidades graves**, por ejemplo «3 graves»: las vulnerabilidades críticas o altas aún por revisar en la aplicación, con el color de la más alta. Un icono de alerta aparece cuando algunas se conocen como explotadas. Haga clic para abrir la página [Vulnerabilidades](vulnerabilities.md) filtrada por la aplicación. Solo se muestra cuando la aplicación tiene alguna
- Chip de **Versión** (si hay versión definida): haga clic para copiar
- Fecha de **Puesta en marcha**
- **Compartir**: copiar un enlace compartible a este espacio de trabajo
- **Nueva versión**: lanzar el asistente de migración de versión (consulte [Gestión de versiones](#gestion-de-versiones))
- **Cambiar de tipo** (`applications:admin` e `infrastructure:member`): consulte [Cambiar el tipo de una aplicación](#changing-type)
- **Crear** (luego **Listo**) y **Cancelar**: visibles mientras la aplicación se está creando, en lugar del botón de cierre. Consulte [Crear o cancelar](#cancelling-a-creation)
- **Eliminar**, un icono de papelera con su nombre en una información emergente (`applications:admin`): una aplicación con interfaces recibe el rechazo y el motivo, solo con Cerrar. Si no, la confirmación nombra la aplicación y cuenta los despliegues eliminados con ella, junto con sus vínculos con otros elementos
- **Anterior / Siguiente**: recorrer la lista filtrada sin volver a la cuadrícula

### Panel de propiedades

El panel es la tarjeta de identidad de la aplicación. Se muestra en cada pestaña y se edita en línea: los cambios se guardan automáticamente.

**Identidad**:
- **Categoría**, **Proveedor**, **Editor**
- **Incluida en**: las suites a las que pertenece esta aplicación. Elija una en **Añadir una suite**: la lista ofrece las aplicaciones que tienen marcada **Puede contener aplicaciones secundarias**. Cada nombre abre la suite. Para quitar una, pase el cursor sobre su nombre y haga clic en la cruz al final. Una suite puede pertenecer a otra suite, pero se rechaza un vínculo que crearía un bucle (por ejemplo, una suite dentro de uno de sus propios componentes)

**Versión y fechas del ciclo de vida**:
- **Versión**. Cuando el [software seguido](#tracked-software) tiene versiones, aparecen aquí y se cambian en esa sección. Debajo, **Versión anterior** abre la aplicación a partir de la cual se creó esta con **Nueva versión**, y **Versión siguiente** abre las aplicaciones creadas a partir de ella. Estos enlaces solo aparecen cuando existen tales aplicaciones
- **Puesta en marcha**, **Fin de soporte**, **Fecha de retiro**. El **Fin de soporte** y la **Fecha de retiro** no pueden ser anteriores a la **Puesta en marcha**. Mientras el **Fin de soporte** está vacío, muestra el más próximo del software seguido. Una fecha que usted escribe lo reemplaza

**Procesos de negocio y responsables**:
- **Procesos de negocio**: los procesos que la aplicación respalda. Cada nombre abre el proceso. Escriba en el campo para buscar y añadir un proceso; pase el cursor sobre un nombre y haga clic en la cruz para quitarlo. Cada cambio se guarda al instante. El proceso muestra el mismo vínculo en su propia sección **Aplicaciones**. Un proceso desactivado sigue en la lista, atenuado. Cambiar la lista requiere también `business_processes:member`; sin permiso de lectura de los procesos de negocio, el campo no aparece.
- **Responsables de negocio**: partes interesadas del negocio responsables de esta aplicación (selección múltiple)
- **Responsables IT**: miembros del equipo IT responsables del soporte técnico (selección múltiple)

Para quitar un responsable, pase el cursor sobre su nombre y haga clic en la cruz al final.

Al quitar un responsable, un proceso de negocio, una suite o un contacto de soporte aparece un mensaje con **Deshacer**, que lo restablece.

**Empresas y departamentos**: quién usa la aplicación.

- **Empresas**: elija una o varias empresas. Cada empresa y cada departamento muestra su referencia, por ejemplo `COMP-3` o `DEPT-4`, junto a su nombre, y escribir la referencia encuentra ese registro.
- **Todo el grupo**, al principio de la lista: la aplicación la usan todas las empresas, incluidas las creadas más adelante. Una aplicación nueva empieza así. La lista muestra entonces todas las empresas marcadas. Desmarque una para elegir todas las demás, incluidas las desactivadas.
- **Todos** y **Ninguno**, debajo de la lista: **Todos** elige todo el grupo. **Ninguno** desmarca todo, para marcar solo las empresas deseadas. Las empresas marcadas después de **Ninguno** se guardan juntas al cerrar la lista. Ambos botones se ocultan durante una búsqueda.
- **Departamentos**: la lista ofrece los departamentos de las empresas elegidas, agrupados por empresa cuando hay varias. Una empresa sin departamento elegido cuenta entera (el campo muestra entonces **Todos los departamentos**). Una empresa con departamentos elegidos cuenta solo por esos departamentos.
- Una aplicación la usa todo el grupo o al menos una empresa. Si desmarca todo y cierra la lista, nada cambia y el campo lo indica. Para sustituir la única empresa, desmárquela, marque otra en la misma lista y cierre la lista.
- El número de usuarios aparece en una línea bajo los departamentos, por ejemplo «250 usuarios». Haga clic en él para abrir el **Método de cálculo**: **Derivado** cuenta los usuarios IT de cada empresa contada entera y la plantilla de cada departamento elegido, en el año en curso o el año más cercano con datos. **Manual** toma el número indicado en **Usuarios manuales**.

Cada cambio se guarda al momento. Un departamento elegido por una aplicación no puede pasar a otra empresa ni eliminarse: el rechazo nombra las aplicaciones.

#### Quitar una empresa { #removing-a-company }

Las interfaces y los despliegues de la aplicación pueden depender de la empresa que usted quita (consulte [Empresas de una interfaz](interfaces.md#companies-of-an-interface) y [Empresas de un despliegue](#deployments)). El cambio no se guarda entonces de inmediato: una ventana lista primero lo que se va con ella.

- Una interfaz restringida también a otras empresas pierde la empresa. Una interfaz cuya única empresa era esta se elimina, con lo que contiene. La ventana lo cuenta, por ejemplo sus flujos, instancias, correspondencias, vínculos y archivos adjuntos.
- Un despliegue reservado también a otras empresas pierde la empresa. Un despliegue cuya única empresa era esta se elimina, con sus asignaciones de servidores y los flujos que lo usan en las instancias de interfaz. La ventana los cuenta. Un despliegue compartido no cambia.
- Si una instancia de interfaz está restringida a esta empresa y a otras, pierde esta empresa. La ventana indica qué empresas conserva.
- Un flujo se retira de una instancia de interfaz cuando su despliegue ya no prestaría servicio a ninguna de las empresas de esa instancia.
- La ventana también indica qué flujos se quedan sin instancia y qué conexiones pierden su interfaz.

La misma ventana se abre cuando usted desmarca una empresa en las **Empresas** de un despliegue, o en las **Empresas** de una interfaz, y ese cambio retira flujos de instancias de interfaz.

Haga clic en **Quitar** para confirmar, o en **Cancelar** para conservar la empresa. Si la lista cambió entretanto, la ventana lo indica y la muestra de nuevo.

**Cuando la retirada está bloqueada**, la ventana lista lo que se iría, indica por qué y solo ofrece **Cerrar**:

- Eliminar una interfaz requiere el nivel Administrador en las aplicaciones. Pida a un administrador de las aplicaciones que la elimine, o cambie antes sus empresas.
- Eliminar un despliegue con sus servidores requiere el nivel Miembro en la infraestructura. Quite antes sus servidores, o pídalo a una persona con ese nivel.
- Un despliegue quedaría con las mismas empresas y el mismo nombre que otro despliegue de su entorno. Cambie el nombre de uno de los dos o elimínelo primero.
- La restricción de una instancia de interfaz se quedaría sin empresas. Quite primero la restricción o la instancia.
- El cambio afecta a las empresas de las instancias de interfaz y sus permisos no le permiten modificarlas.

La modificación masiva y la importación rechazan esa retirada: hágala desde la ficha de la aplicación.

---

### Vista general

La pestaña Vista general es la narrativa de la aplicación. Contiene:

**Descripción**: Una descripción enriquecida de la aplicación. El editor guarda automáticamente mientras escribe. Quien puede modificar la aplicación puede modificar su descripción, sin permiso sobre Conocimiento. La descripción se guarda como documento gestionado en Conocimiento. Su título lleva la referencia y el nombre de la aplicación, en el idioma de la persona que lo creó. Al renombrar la aplicación, en el espacio de trabajo o por una importación, ese título se actualiza. Una importación, la API y Kad escriben esta misma descripción, y la exportación la lee. Cada cambio que hacen se guarda como una versión del documento.

**Notas**: Texto libre, que aparece bajo la descripción solo cuando la aplicación tiene notas (una importación o Kad pueden escribirlas). Se guarda mientras escribe.

**Conexiones**: Un resumen de solo lectura construido a partir de las interfaces de la aplicación. Para apps no middleware muestra dos filas: **Recibe de** y **Envía a**. Para apps ETL/middleware muestra una única fila **Conectado a**. Cada entrada es una píldora clicable que abre la aplicación relacionada; "+ N más en Interfaces" salta a la pestaña Interfaces.

**Conocimiento**: Artículos de conocimiento vinculados. Si tiene `knowledge:member`, puede crear nuevos artículos directamente desde esta sección.

**Soporte**:
- Una tabla de contactos de soporte extraída de sus datos maestros de Contactos. Cada fila muestra el nombre del contacto, correo, teléfono y un rol de texto libre (p. ej., Gestor de cuenta, Soporte N1).
- **Añadir contacto** abre un diálogo para elegir un contacto y definir un rol. Un contacto que aún no existe se puede crear desde la lista. Consulte [Contactos](contacts.md#crear-un-contacto-desde-un-campo-de-contacto).
- **Notas de soporte**: texto libre para los acuerdos de soporte (SLA, vías de escalado, información de guardias).

---

### Despliegues { #deployments }

La pestaña Despliegues documenta dónde se ejecuta realmente la aplicación: un bloque por despliegue, con los servidores asignados a cada uno.

**Entornos**: Producción, Pre-producción, QA, Test, Desarrollo, Sandbox. Un entorno puede contener varios despliegues, por ejemplo una producción por empresa o por región.

**Para cada despliegue puede capturar**:
- **Nombre**: opcional. Distingue los despliegues de un mismo entorno, por ejemplo «Europa» o «Planta de Lyon»
- **Empresas**: las empresas a las que sirve el despliegue (vea más abajo)
- **Ciclo de vida**: el estado de este despliegue (Activo, Propuesto, Obsoleto, Retirado, etc.)
- **URL base**: la URL de acceso de este despliegue
- **SSO habilitado** / **MFA soportado**
- **Notas**

**Añadir despliegue** abre un diálogo con estos campos. Un despliegue nuevo empieza en el primer entorno que aún no tiene ninguno. Dos despliegues del mismo entorno, con las mismas empresas y el mismo nombre, se rechazan: dé un nombre a uno de ellos, u otras empresas. El chip de ciclo de vida en el encabezado de un despliegue también puede cambiarse en línea desde un menú emergente. Un despliegue que todavía tiene servidores o que usa una instancia de interfaz no se puede eliminar. Haga clic en su icono de eliminación para ver qué lo usa todavía: una ventana nombra hasta tres de sus servidores, cuenta los demás y cuenta los flujos de interfaz. Retírelos primero.

Elija el entorno al crear el despliegue. Una vez creado, ni esta pestaña ni Kad permiten cambiarlo. Para trasladar la actividad a otro entorno, cree allí un despliegue y elíjalo en las instancias afectadas, en la [pestaña Instancias](interfaces.md#instances) de cada interfaz. Si cambia el entorno de una instancia de interfaz, sus despliegues se mantienen donde están.

**Empresas de un despliegue**: el campo aparece cuando la aplicación tiene empresas, y solo ofrece esas.

- **Todas las empresas de la aplicación** está marcado por defecto. El despliegue es entonces compartido: sirve a todas las empresas de la aplicación, incluida una empresa añadida más tarde a la aplicación.
- Marcar empresas reserva el despliegue para ellas. Marque de nuevo **Todas las empresas de la aplicación**, o desmarque la última empresa, para compartirlo de nuevo.
- Desmarcar una empresa de la que dependen instancias de interfaz abre la ventana de [Quitar una empresa](#removing-a-company) antes de guardar nada. Lo mismo ocurre con un despliegue compartido reservado a algunas empresas cuando hay instancias que dependen de las demás.

**Encabezado de un despliegue**: cada bloque empieza por el entorno y el nombre del despliegue, su ciclo de vida y luego sus **Empresas**: sus nombres, o **Todas las empresas de la aplicación** para un despliegue compartido. A partir de tres empresas, el encabezado muestra las dos primeras y un número, y su información emergente las nombra todas. Cuando la aplicación no tiene empresas, el encabezado no muestra ninguna. La URL base, el SSO y la MFA están en la ventana de edición del despliegue.

**Etiqueta de un despliegue**: el único despliegue de un entorno se nombra por su entorno y su nombre si lo tiene, por ejemplo «Producción» o «Producción · Europa». Cuando un entorno contiene varios, cada uno se nombra por su entorno, su nombre y sus empresas, por ejemplo «Producción · Europa · Empresa A», o «todas las empresas» para uno compartido. A partir de tres empresas, la etiqueta muestra las dos primeras y un número, y su información emergente las nombra todas. Los servidores, las interfaces, los mapas, el historial y Kad usan la misma etiqueta. En la pestaña Despliegues, las empresas se muestran junto a la etiqueta, en el encabezado.

**Servidores por despliegue**: Cada bloque de despliegue muestra una tabla de servidores asignados:

| Columna | Qué muestra |
|---------|-------------|
| **Servidor** | Nombre del activo (clicable) |
| **Rol** | p. ej., Web, Base de datos, Aplicación (de la lista de roles de servidor en Configuración) |
| **Alojamiento** | Derivado de la ubicación del activo |
| **Desde** | Fecha en que se asignó el servidor a este despliegue |

Haga clic en **Añadir servidor** en el encabezado del despliegue para vincular un activo. El selector lista los clústeres con sus miembros bajo su nombre. La asignación de un clúster llega a sus miembros en servicio: aparecen bajo la fila del clúster, sin acciones. Modifique la asignación en el clúster. Cuando elige un miembro de un clúster, Kadratis pregunta si asignar el clúster o solo este servidor. Consulte [Aplicaciones en un clúster](assets.md#applications-on-a-cluster). Añadir, cambiar o quitar un servidor requiere `applications:member` e `infrastructure:member`.

Cuando la aplicación está asignada directamente a cada miembro en servicio de un clúster, una línea bajo la tabla los nombra, con un botón para asignar la aplicación al clúster (**Asignar a** y su nombre). Tras una confirmación, el clúster toma la asignación y se quitan las asignaciones propias de los miembros. La aplicación sigue entonces disponible mientras un miembro siga activo.

**Consejo**: Documente primero los servidores en **Panorama IT > Activos**, luego vincúlelos aquí. La pestaña Operaciones del activo muestra las mismas asignaciones de forma inversa, en **Aplicaciones alojadas**.

---

### Interfaces

La pestaña Interfaces muestra todas las integraciones en las que participa esta aplicación como origen, destino o middleware. La insignia de la pestaña indica el número de interfaces.

Las filas se agrupan por despliegue de la aplicación. La [etiqueta](#deployments) del despliegue da nombre al grupo. Cada fila corresponde a una instancia de interfaz que usa el despliegue y muestra los siguientes datos.

- **Nombre de la interfaz**. Haga clic en el nombre o en la fila para abrir la interfaz
- **Instancia** muestra el nombre o el entorno y el estado de cada uso. Dos instancias con el mismo nombre tienen filas distintas. Haga clic en una fila para abrir esa instancia.
- **Rol**. Origen, Middleware o Destino
- **Otra aplicación** indica qué aplicaciones envían o reciben datos en esa ruta. Haga clic en un nombre para abrir la aplicación.
- **Vía middleware**. Muestra las aplicaciones middleware de la interfaz, salvo la que está abierta

Al final, en **Sin instancia en esta aplicación**, aparecen las interfaces que no tienen ninguna instancia en esta aplicación.

**Consejo**. Gestione las interfaces desde la página Interfaces. Esta pestaña de solo lectura le permite pasar rápidamente de una aplicación a otra conectada con ella.

---

### Operaciones { #operations }

La pestaña Operaciones muestra cómo acceden los usuarios a la aplicación (**Técnico**) y después las tecnologías de las que depende (**Tecnologías**). Cuando no se siguen las vulnerabilidades, el [software seguido](#tracked-software) está entre las dos.

**Técnico**:
- **Métodos de acceso** (selección múltiple): cómo acceden los usuarios a esta aplicación. Las opciones son configurables en [Configuración del Panorama IT](it-ops-settings.md). Los valores predeterminados incluyen Web, Aplicación instalada localmente, Aplicación móvil, HMI propietario (interfaz industrial), Terminal / CLI, VDI / Escritorio remoto, Kiosk.
- **Acceso externo**: si la aplicación es accesible desde internet
- **Integración de datos / ETL**: si la aplicación participa en pipelines de integración de datos (también activa el modo "middleware" para esta app en las vistas de Interfaces y Conexiones). Active la opción antes de usar la aplicación como middleware. Para desactivarla, quite primero la aplicación de las rutas que la utilizan como middleware
- **Puede tener apps hijas**: convertir esta aplicación en una Suite que agrupa otras aplicaciones. No puede desmarcar la casilla mientras haya aplicaciones incluidas en la suite: quítelas primero de la suite

#### Tecnologías { #application-technologies }

**Tecnologías** lista aquello de lo que depende la aplicación, a partir de dos fuentes que indica la columna **Vínculo**. Columnas: referencia (`TEC-4`), nombre, familia, versiones, vínculo, servidores por los que llega (**Vía**), fin de soporte.

- **Declarada**: alguien vinculó la tecnología a la aplicación, por ejemplo Entra ID para una aplicación cuyos usuarios inician sesión con ella.
- **Alojada**: un servidor de uno de sus despliegues lleva la tecnología, incluido un miembro de un clúster al que está asignada. **Vía** nombra el servidor, y el host cuando la tecnología se ejecuta en el host de una máquina virtual. Los despliegues desactivados no cuentan.

Una tecnología puede ser ambas cosas. Un guion en la columna de versiones indica que la versión no se conoce. La [versión exacta](technologies.md#exact-version) aparece en lugar de la versión cuando está registrada. Lo que declara la aplicación cede ante sus servidores: una declaración sin versión, o sin el número que da un servidor, no se escribe junto a ellos y no añade ninguna vulnerabilidad. **Fin de soporte** da la fecha que da el informe [Fin de soporte](end-of-support.md) para la más urgente de sus versiones: el fin ya superado, o el próximo por llegar. Pasa a naranja a menos de 12 meses de ese fin o cuando solo queda el soporte extendido, y a rojo una vez superados todos los fines. Pase el ratón por encima para ver el estado y el fin del soporte estándar y del soporte extendido. La sección requiere `infrastructure:reader`.

**Añadir una tecnología**: haga clic en **Añadir**, elija la tecnología y luego su versión: una existente, una nueva que usted escribe o **Versión desconocida**. Cuando la aplicación tiene servidores de despliegue en servicio, un último paso propone registrar la tecnología con la misma versión, y la misma versión exacta, en ellos, por ejemplo «Registrar también PHP 8.2 en». Cada servidor muestra sus entornos y sus roles. No hay nada marcado: marque los servidores que la ejecutan y haga clic en **Añadir**. Un servidor que ya lleva la tecnología muestra **Ya registrada** y conserva su propia versión. Un sistema operativo no se propone aquí: regístrelo en la página del servidor. Cerrar la lista no añade nada.

**Cambiar una tecnología declarada**: haga clic en su versión para elegir otra, o para escribir su **Versión exacta** encima de la lista. Cuando ningún servidor de la aplicación lleva una tecnología declarada, el icono de servidor al final de su fila (**Registrar en un servidor**) propone la misma lista de servidores. Una tecnología alojada se cambia en el servidor: haga clic en el servidor en **Vía** para abrir su página.

Para añadir, cambiar o quitar una tecnología declarada, y para registrarla en servidores, necesita `applications:member` e `infrastructure:member`. Una tecnología alojada no tiene cruz: quítela del servidor.

### Vulnerabilidades { #application-vulnerabilities }

Esta pestaña aparece cuando se siguen las vulnerabilidades. Su insignia indica el número de vulnerabilidades distintas por revisar, en las alertas. La pestaña reúne el software que es la aplicación (**Software seguido**), sus vulnerabilidades y después los identificadores de vulnerabilidad del software.

#### Software seguido { #tracked-software }

Una aplicación puede ser un software publicado, como WordPress o Grafana. Cuando usted sigue ese software, sus versiones, sus fines de soporte y sus vulnerabilidades aparecen en la aplicación. Necesita `applications:member` para cambiar esta sección.

**Elegir el software**: cuando el nombre de la aplicación se parece a un software conocido, Kadratis pregunta, por ejemplo «¿Es WordPress, de WordPress Foundation?»

- **Sí, seguirlo** confirma.
- **Otro software**, o **Elegir un software** cuando no hay propuesta, abre una búsqueda en el software que siguen sus demás aplicaciones, el catálogo de Kadratis y los nombres de CVE.org. También puede seguir el nombre que escribe.
- **Desarrollada internamente** dice que la aplicación es suya: ninguna vulnerabilidad se publica a su nombre. **Ya no lo es** lo revierte.

Cuando confirma, la versión escrita en la aplicación se registra en cada uno de sus servidores en servicio que aún no tiene el software, o en la propia aplicación cuando no tiene servidor.

**Identificar el software**: no se busca ninguna vulnerabilidad para un software seguido sin identificador. Cuando se siguen las vulnerabilidades, la sección muestra entonces tres productos como máximo de nombre parecido, del catálogo, de CVE.org y de la NVD. Esta búsqueda no usa IA y no envía nada al exterior.

- **Elegir** da al software los identificadores de ese producto, y empieza la búsqueda de sus vulnerabilidades. **Deshacer**, en el aviso, los retira.
- **Desarrollada internamente** dice que la aplicación es suya. Kadratis le pide confirmación cuando hay versiones registradas, porque se eliminan.
- Cuando ninguno es el correcto, añada los [identificadores](#application-identifiers) a mano, o sustituya el software con **Cambiar**.

**Lo que muestra la sección**: el nombre y el editor del software, las demás aplicaciones que lo siguen (**También lo sigue**), y una línea por versión, con su servidor, el día en que se leyó (**A mano** para una versión que usted escribió), su fin de soporte y sus vulnerabilidades. Una [importación del inventario](inventory-import.md) mantiene al día las versiones.

- **Añadir una versión** registra una versión en un servidor, o sin servidor. La lista ofrece las versiones conocidas, la más reciente primero. También puede escribir otro número. La cruz al final de una línea la quita. Cuando la aplicación deja un servidor, su software también lo deja, salvo si otra aplicación desplegada en él sigue el mismo software. Un servidor fuera de servicio conserva el suyo.
- **Cambiar** reemplaza el software, y **Quitar** lo quita. Ambos le piden confirmación, porque las versiones registradas para esta aplicación también se van. Un servidor compartido con otra aplicación que sigue el mismo software conserva su versión. Después de **Quitar**, la [importación del inventario](inventory-import.md) mantiene al día los despliegues y solo vuelve a seguir un software cuando alguien ha elegido uno. Después de **Cambiar**, la importación siguiente escribe las versiones en el nuevo software.
- **Incluir en las alertas de vulnerabilidad** está activado por defecto. Desactívelo para dejar este software fuera de los recuentos y de los correos. Consulte [Alertas](vulnerabilities.md#alertas). Esta opción vale para todas las aplicaciones que siguen el software. Cuando usted no ve algunas de ellas, su número aparece bajo el interruptor.

Las versiones aparecen entonces en la lista, en la cabecera, en el panel de propiedades y en la exportación. Cuando importa un archivo que exportó, estas versiones se quedan como están.

#### Unir el mismo producto { #merge }

Cuando una tecnología o una utilidad es el mismo producto que el software seguido, una línea lo indica, por ejemplo «UTI-12 Grafana es el mismo producto, en 3 servidores.» **Unir** la incorpora a la aplicación. Necesita `infrastructure:member` y `applications:member`.

Antes de que confirme, la ventana muestra lo que la aplicación recibe, lo que conserva y lo que se pierde. La aplicación conserva sus propios campos, y las versiones, los servidores y las vulnerabilidades se ponen en común. **Una unión no se puede deshacer.** Consulte [Unir el mismo producto](utilities.md#merge) para más detalles.

#### Vulnerabilidades por revisar { #vulnerabilities-to-review }

La sección **Vulnerabilidades** lista las vulnerabilidades aún por revisar en la aplicación, en las alertas. El número junto al título es el de vulnerabilidades distintas por revisar: haga clic en él para abrir la página [Vulnerabilidades](vulnerabilities.md) filtrada por la aplicación. Una línea por software y versión:

| Columna | Qué muestra |
|---|---|
| **Software**, **Versión** | El software y su versión exacta, o su versión cuando no hay ningún número registrado. Con varios números, la celda muestra el primero y cuántos más hay: pase el cursor para leerlos. **Versión no registrada (potencialmente afectada)** cuando no se indica ninguna versión |
| **Servidores** | Los servidores de despliegue que tienen esta tecnología y esta versión registradas en sí mismos. **Declarada** cuando la aplicación la declara y ningún servidor la tiene: haga clic en ella para abrir **Tecnologías**, donde puede quitarla. **Registrar en un servidor** ofrece entonces sus servidores de despliegue, como en **Tecnologías** |
| **Crít.**, **Alta**, **Media**, **Baja**, **S. eval.** | Una columna por gravedad (Crítica, Alta, Media, Baja, Sin evaluar, el nombre completo en una información emergente del encabezado): las vulnerabilidades aún por revisar. Una vulnerabilidad calificada **Ninguna** cuenta con **Baja** |
| **Total** | Las vulnerabilidades distintas aún por revisar en esta línea |

Cuando la aplicación tiene un software seguido, o está desarrollada internamente, las líneas van en dos grupos: **De la aplicación** y **De sus tecnologías**. Elija **Todas** o **Solo la aplicación** junto al título.

**Ver** abre la página [Vulnerabilidades](vulnerabilities.md) filtrada por la aplicación y la tecnología. Cuando no queda nada por revisar, la sección lo dice en una línea. Las vulnerabilidades excluidas de las alertas, como las de un sistema operativo cuya versión exacta no está registrada, no se cuentan: una línea bajo la tabla indica su número, por ejemplo «12 vulnerabilidades excluidas de las alertas», y abre la página Vulnerabilidades con ellas. Mientras la primera lectura de un producto en la NVD, o el cotejo de una tecnología recién registrada en esta aplicación o en uno de sus servidores de despliegue, sigue en curso, la sección muestra «Búsqueda de vulnerabilidades en curso…» y se completa sola. Cuando la búsqueda no se puede completar, la sección lo dice. En una aplicación fuera de servicio, la pestaña indica que sus vulnerabilidades no se cuentan.

Un signo de interrogación junto a una versión indica que falta el número exacto y que algunas vulnerabilidades quizá ya están corregidas. Haga clic en la versión para ir adonde se introduce. Consulte [Número exacto desconocido](vulnerabilities.md#exact-number-unknown).

**Paquetes Linux por actualizar** aparece a continuación cuando la aplicación se ejecuta en servidores Linux cuyos paquetes se examinan, o cuando tiene contenedores: una línea por paquete, con los servidores y contenedores que lo tienen, la versión instalada y la versión a la que pasar. Consulte [Paquetes Linux](vulnerabilities.md#linux-packages).

**Contenedores** enumera las imágenes de contenedor de la aplicación. **Añadir un archivo CycloneDX** (`applications:member`) añade una imagen a partir de la lista de sus componentes. Si la imagen ya está presente, usted elige sustituirla o conservar ambas. Cada línea indica la imagen y su etiqueta, su distribución Linux, cuántos paquetes se examinaron, qué no se examinó y el día del archivo. La papelera al final de una línea elimina el contenedor y lo que se encontró en él. Consulte [Contenedores](vulnerabilities.md#containers).

La sección solo cuenta vínculos directos. Una tecnología que la sección **Tecnologías** muestra a través del host de una máquina virtual no cuenta aquí: cuenta en el host. Consulte [Lo que Kadratis cuenta](vulnerabilities.md#what-kanap-counts). Las utilidades instaladas en sus servidores cuentan en el servidor.

Un usuario que lee las aplicaciones sin leer la infraestructura sigue viendo esta pestaña, la insignia del encabezado y la columna de la lista, para las aplicaciones que puede leer.

#### Identificadores de vulnerabilidad { #application-identifiers }

Cuando la aplicación sigue un software, el grupo **Identificadores de vulnerabilidad** reúne los identificadores CPE y los nombres de CVE.org de ese software. Está plegado, y su título dice lo que contiene. Sin identificador no se puede buscar ninguna vulnerabilidad: **Añadir uno** abre el grupo. Necesita `applications:member` para cambiarlo. El software es compartido: un cambio vale para todas las aplicaciones que lo siguen. Consulte [Identificadores de vulnerabilidad](technologies.md#vulnerability-identifiers).

---

### Conformidad

La pestaña Conformidad captura información de protección de datos y normativa.

**Qué puede editar**:
- **Clase de datos**: nivel de confidencialidad (Público, Interno, Confidencial, Restringido, o cualquier código personalizado definido en Configuración)
- **Última prueba DR**: fecha de la prueba de recuperación ante desastres más reciente
- **Contiene PII**: si la aplicación almacena información de identificación personal
- **Residencia de datos**: países donde se almacenan los datos (selección múltiple, códigos ISO + nombres)

**Consejo**: Las clases de datos son configurables en **Panorama IT > Configuración**. Personalícelas para que coincidan con la política de clasificación de datos de su organización.

---

### Clasificación y continuidad

El área de Conformidad también registra las decisiones de continuidad y clasificación de la aplicación. Los valores ausentes se muestran como **No definido**; Kadratis no sustituye un nivel predeterminado.

La pestaña se organiza en cuatro bloques, en el orden de un análisis de impacto en el negocio.

**Criticidad**:
- La **Criticidad de negocio** se elige entre los niveles definidos por su organización. Cada opción muestra la definición del nivel, normalmente la interrupción que la actividad puede tolerar. El nivel es una referencia estable: renombrar un nivel, cambiar su definición o reordenar el catálogo en Configuración nunca mueve una aplicación a otro nivel.
- La **Criticidad cibernética** se selecciona de forma independiente. El selector muestra la descripción de cada nivel; elija el nivel con las consecuencias plausibles más graves. No confunda la criticidad cibernética con el nivel de riesgo.

**Datos**:
- La **Confidencialidad de los datos** utiliza el catálogo de clases de datos de la organización.
- **Contiene datos personales** y **Residencia de los datos** completan la visión de los datos.
- Los datos personales, la criticidad de negocio y cibernética, y el alojamiento de las instancias deciden también qué cláusulas se esperan en los contratos vinculados a la aplicación. Vea la pestaña **Conformidad** en [Contratos](contracts.md#conformidad).

**Continuidad y recuperación**:
- La **ola de recuperación** indica el orden de restauración; no representa una duración ni una gravedad.
- El **RTO** es el objetivo de tiempo de recuperación. El **RPO** es la pérdida de datos aceptable y puede ser cero. Si el RTO alcanza la duración máxima tolerable de interrupción definida en el nivel de negocio elegido, Kadratis muestra una advertencia y conserva ambos valores.
- Bajo la ola, Kadratis lista las interfaces que vinculan esta aplicación con una aplicación prevista en una ola **posterior** («Intercambio con CRM, prevista en V3»), con un enlace a cada interfaz. Ambas aplicaciones deben estar operativas para que el flujo funcione; el responsable del plan de recuperación decide. Las interfaces retiradas se ignoran, y los usuarios con un alcance restringido de Colaborador de negocio no ven esta lista.
- **Última prueba de recuperación** contiene la fecha de la prueba más reciente. Un enlace abierto desde esta zona utiliza la única sección **Conocimiento** de Vista general y no crea un registro duplicado. Las URL antiguas siguen disponibles en Relaciones.

Pueden aparecer dos indicaciones discretas: datos en el nivel de confidencialidad más alto combinados con la criticidad cibernética más baja, y una aplicación en el nivel de negocio más crítico sin prueba de recuperación en los últimos doce meses. Nunca bloquean nada.

**Revisión**:
- La **Justificación** documenta el razonamiento detrás de los niveles elegidos y en qué se apoya el plan de recuperación.
- La revisión es una marca de tiempo: **Marcar como revisado** registra quién revisó la clasificación y cuándo. Está disponible cuando la criticidad de negocio, la criticidad cibernética, la confidencialidad de los datos, la ola de recuperación y la justificación están presentes.
- La fecha de revisión y el revisor siguen visibles después. Cuando un valor de clasificación, una referencia de recuperación o la residencia de los datos cambia tras la revisión, la pestaña muestra **Modificada desde la revisión** y la lista muestra **Por revisar**. Cambiar el nombre o el editor no le afecta. Cambiar el catálogo en Configuración nunca invalida una revisión.

### Relaciones

La pestaña Relaciones muestra con qué está vinculada esta aplicación: sus líneas presupuestarias, contratos, proyectos, solicitudes, tareas e incidentes, cada uno en su propia tabla, y después sus enlaces y archivos. Las tecnologías están en la pestaña [Operaciones](#operations), los procesos de negocio en el [panel de propiedades](#panel-de-propiedades). Haga clic en una fila para abrir el registro. La insignia de la pestaña cuenta las líneas presupuestarias, contratos, proyectos, solicitudes e incidentes vinculados, así como los enlaces y archivos. Las tareas no se cuentan.

**Componentes** (solo cuando está activado "Puede tener apps hijas"): una tabla que lista las aplicaciones hijas de esta Suite, con su ciclo de vida y criticidad. Haga clic en una fila para abrir el espacio de trabajo del hijo.

**Registros vinculados**, una tabla cada uno:

| Sección | Columnas |
|---|---|
| **Líneas presupuestarias** | Referencia (`BL-12`), nombre, tipo (OPEX o CAPEX), proveedor y el importe del año en curso en su columna presupuestaria por defecto, en la moneda de reporte. Un guion significa que la línea no tiene presupuesto para el año |
| **Contratos** | Referencia (`CTR-3`), nombre, proveedor, fin del periodo en curso, importe anual en la moneda del contrato, renovación (tácita o manual) |
| **Proyectos** | Referencia (`PRJ-7`), nombre, estado, fin previsto |
| **Solicitudes** | Referencia (`REQ-23`), nombre, estado, entrega deseada |
| **Tareas** | Referencia (`T-118`), título, estado, asignado, vencimiento. Solo aparecen las tareas vinculadas a esta aplicación, no las tareas de sus proyectos |
| **Incidentes** | Referencia (`INC-14`), título, severidad, estado, fecha de detección |

Un incidente confidencial solo aparece para las personas que pueden verlo en el registro de incidentes, sin su título.

Las fechas en naranja requieren atención: un contrato cuya decisión de renovación cae dentro de su ventana de decisión de contratos, o una tarea abierta con el vencimiento pasado. Una línea presupuestaria o un contrato desactivado sigue en la lista con el nombre atenuado. Solo ve las secciones de los módulos que puede leer.

A partir de dos filas, las líneas presupuestarias y los contratos terminan con una fila de total. El total de las líneas presupuestarias está en la moneda de reporte. Una línea cuya moneda no tiene tipo de cambio para el año muestra su importe en su propia moneda con una pequeña marca naranja, y el total la excluye. Un aviso de una línea bajo la tabla la indica, por ejemplo «Se excluye 1 línea sin tipo de cambio: USD 2026.» Vea [Tipos manuales](currencies.md#tipos-manuales). Los contratos tienen un total por moneda, sin los contratos desactivados.

**Añadir y quitar vínculos** (`applications:member`): **Añadir**, a la derecha de una sección, abre una búsqueda. Escriba un nombre o una referencia y elija un resultado: el vínculo se guarda al instante. Para quitar un vínculo, pase el cursor sobre la fila y haga clic en la cruz al final. Quitar un vínculo no elimina nada más. Vincular o desvincular un incidente requiere también `incidents:contributor` y queda registrado en el diario del incidente. Un incidente cerrado o cancelado no se puede vincular ni desvincular: reábralo primero.

**Relacionados**: sugerencias de registros que podría vincular, cada una con el motivo de la sugerencia:

- contratos y líneas presupuestarias del proveedor de la aplicación;
- líneas presupuestarias de un contrato vinculado o de un proyecto vinculado;
- proyectos que contienen una tarea vinculada a la aplicación.

Haga clic en **Vincular** para añadir la sugerencia a su sección. La sección no aparece cuando no hay nada que sugerir.

**También relacionado**: una línea bajo las sugerencias cuenta los activos de los despliegues de la aplicación, sus interfaces y sus documentos de conocimiento. Cada número abre la pestaña o la sección correspondiente.

**Enlaces y archivos**: los enlaces web de la aplicación (portales de proveedores, paneles de monitoreo, documentación) y sus archivos, una fila cada uno con su nombre, el dominio del enlace o el tamaño del archivo, y la fecha en que se añadió. Haga clic en un enlace para abrirlo en una pestaña nueva, o en un archivo para descargarlo. Con `applications:member`:

- **Añadir enlace** abre un diálogo para una URL y un nombre opcional; el enlace se guarda al instante. Para cambiar un enlace, pase el cursor sobre su fila y haga clic en el lápiz.
- **Adjuntar archivo** abre el selector de archivos. También puede soltar archivos sobre la sección: se resalta mientras arrastra.
- Para quitar un enlace o un archivo, pase el cursor sobre la fila y haga clic en la cruz. Quitar un enlace muestra un mensaje y ofrece **Deshacer**, que vuelve a crear el enlace. Eliminar un archivo pide una confirmación antes.

---

## Cambiar el tipo de una aplicación { #changing-type }

Algunas fichas se crearon como aplicaciones cuando en realidad son [tecnologías](technologies.md), como un motor de base de datos o un directorio, o [utilidades](utilities.md), como un navegador. **Cambiar de tipo**, en la cabecera o encima de la lista, les da el tipo correcto. Necesita `applications:admin` e `infrastructure:member`.

Las versiones, los servidores y las vulnerabilidades con sus decisiones se conservan. Los responsables, contratos, líneas presupuestarias, proyectos y documentos pasan a la nueva ficha. Los despliegues y los campos propios de las aplicaciones se pierden, y la aplicación se elimina: **este cambio no se puede deshacer**. La ventana lo enumera todo antes de que confirme.

El cambio se rechaza cuando una interfaz usa la aplicación, cuando es una suite que contiene aplicaciones, o cuando hay vinculado un contrato o una línea presupuestaria que usted no ve. Consulte [Cambiar de tipo](utilities.md#change-type) para las reglas completas.

---

## Gestión de versiones

Kadratis ofrece **dos formas de gestionar versiones de aplicaciones**, dependiendo de cómo su organización maneja las actualizaciones:

| Enfoque | Ideal para | Qué sucede |
|---------|------------|------------|
| **Simple** | La mayoría de aplicaciones | Actualice los campos de versión en el panel de propiedades: mismo registro, nuevo número de versión |
| **Sofisticado** | Migraciones mayores | Use **Nueva versión** para crear un nuevo registro de aplicación con seguimiento de linaje. Ejecute las versiones antigua y nueva en paralelo |

### Seguimiento simple de versiones (actualizaciones in situ)

Para la mayoría de aplicaciones (donde actualiza y la versión anterior simplemente desaparece), actualice los campos **Versión**, **Puesta en marcha**, **Fin de soporte** y **Fecha de retiro** en el panel de propiedades. El chip de versión del encabezado y los metadatos de **Puesta en marcha** reflejan lo que defina. Cuando la aplicación tiene un [software seguido](#tracked-software) con versiones, cambie la versión allí.

Este enfoque mantiene todo en un solo registro. Cuando actualiza, modifique los campos de versión y listo. La pestaña **Historial** conserva los valores anteriores.

**Use esto cuando**: las actualizaciones ocurren in situ sin solapamiento: una versión reemplaza a otra.

### Crear una nueva versión (migraciones en paralelo)

Para actualizaciones mayores de aplicaciones donde necesita ejecutar las versiones antigua y nueva en paralelo en diferentes entornos (p. ej., SAP S/4HANA 1909 en Prod mientras 2023 está en QA), utilice **Nueva versión** en el encabezado del espacio de trabajo.

El asistente tiene tres pasos:

1. **Detalles de la versión**: nuevo nombre de la aplicación, etiqueta de versión, fechas de **Puesta en marcha** y **Fin de soporte**. El nombre debe estar libre (consulte [Nombres únicos](#unique-names)), y el **Fin de soporte** no puede ser anterior a la **Puesta en marcha**.
2. **Opciones de copia**: elija qué copiar del origen. Los valores predeterminados se muestran a continuación.
3. **Interfaces**: seleccione qué interfaces migrar a la nueva versión.

Antes de confirmar, compruebe la referencia de la interfaz y las aplicaciones de cada lado. Si cambia una interfaz seleccionada, el asistente vuelve a las opciones de copia. Revise de nuevo la selección. El intento interrumpido no crea ninguna aplicación ni interfaz.

La nueva versión se crea como una aplicación separada con:
- Un ciclo de vida **Propuesto** (listo para configurar antes de la puesta en marcha)
- Un enlace a su predecesor (usado por la línea de tiempo de versiones)
- Datos copiados según sus selecciones
- Interfaces duplicadas apuntando a la nueva versión

Una vez creada, un mensaje indica la referencia de la nueva versión. Las dos aplicaciones quedan entonces enlazadas mediante **Versión anterior** y **Versión siguiente** en el panel de propiedades.

Los valores de clasificación y continuidad se copian, pero la nueva versión empieza con la revisión restablecida y sin copiar la última prueba de recuperación.

### Qué se copia

| Opción | Predeterminado |
|--------|----------------|
| Responsables (negocio e IT) | Activado |
| Empresas | Activado |
| Departamentos | Activado |
| Residencia de datos | Activado |
| Enlaces | Activado |
| Contactos de soporte | Activado |
| Líneas presupuestarias (OPEX + CAPEX, emparejadas) | Activado |
| Contratos | Activado |
| Despliegues | Desactivado |
| Instancias de las interfaces | Desactivado (solo disponible cuando se selecciona Despliegues) |

**Siempre se copia**: la descripción, los procesos de negocio, los métodos de acceso, las casillas **Acceso externo**, **Integración de datos / ETL** y **Puede contener aplicaciones secundarias**, y el número de usuarios indicado a mano. La nueva versión conserva también el mismo [software seguido](#tracked-software), sin sus versiones, o la marca **Desarrollada internamente**.

**No se copia** (debe configurarse de nuevo): pertenencia a suite, adjuntos, las fechas de la aplicación de origen, la última prueba de recuperación, la revisión de la clasificación y las asignaciones de servidores. El asistente los enumera.

### Migración de interfaces

El asistente muestra las interfaces que utilizan esta aplicación como origen, destino o middleware, o para ejecutar un trabajo. Seleccione las que desea copiar. Cada copia apunta a la nueva versión e incluye sus flujos, reglas de mapeo, responsables, empresas, identificadores clave, vínculos, residencia de datos y especificación (texto e imágenes). Un ID de interfaz vacío permanece vacío. Las copias comienzan con el ciclo de vida **Propuesto**. Las interfaces originales siguen vinculadas a la versión anterior.

**Copiar despliegues**: los despliegues copiados conservan su nombre. Con **Empresas** copiadas también, conservan sus empresas. Sin ellas, cada copia es compartida. Cuando dos despliegues de un entorno y un nombre solo difieren por sus empresas, la copia se rechaza: copie las empresas de la aplicación con ellos.

**Copiar las instancias de las interfaces**. Seleccione **Despliegues** e **Instancias de las interfaces** para copiar enteras las instancias de cada interfaz seleccionada, con todos sus flujos a lo largo de la ruta completa. Esto vale para una aplicación de origen, de destino o middleware. Cada instancia conserva su nombre, su entorno, sus empresas, sus exclusiones y sus vínculos a conexiones de red. Usa los mismos [trabajos](interfaces.md#jobs) que el original. Un trabajo que se ejecuta en la aplicación de la que crea una versión se sustituye por el trabajo del mismo nombre en el nuevo despliegue, creado con los mismos parámetros si no existe. Estos parámetros aún describen la versión anterior: revíselos para la nueva. Las instancias copiadas y todos sus flujos comienzan con el estado **Propuesto**. Los flujos en la aplicación de la que crea una versión pasan a sus nuevos despliegues. Los demás despliegues no cambian. Una interfaz que usa la aplicación solo para ejecutar un trabajo aparece en el asistente únicamente si copia las instancias. Cuando una interfaz seleccionada o una de sus instancias está restringida a una empresa, copie también **Empresas**. Sin ellas, la copia se rechaza.

Cada copia tiene sus propios estados y sus propios vínculos a conexiones de red. El cambio de un trabajo que usan las dos interfaces se aplica a ambas.

**Consejo**: Use esto al actualizar su ERP o ETL: migre las interfaces críticas y opcionalmente copie las instancias para obtener una ventaja en la configuración del entorno.

---

## Copiar aplicaciones

Hay dos formas de copiar una aplicación en Kadratis:

### Copiar elemento (desde la cuadrícula de Aplicaciones)

Utilice esto cuando desee crear un duplicado independiente de una aplicación, típicamente para crear una entrada de aplicación similar sin linaje de versiones.

1. Seleccione una aplicación en la cuadrícula
2. Haga clic en **Copiar elemento**
3. El sistema crea una copia con el nombre de la aplicación de origen y un sufijo en el idioma de su pantalla: "CRM (copia)", o "CRM (copy)" en inglés. Si ese nombre ya está en uso, la copia se numera: "CRM (copia 2)", luego "CRM (copia 3)"
4. Se le lleva a la nueva aplicación para hacer cambios

**Qué se copia**: Todos los campos principales (excepto fecha de última prueba DR), incluidos los valores de clasificación y continuidad, responsables, empresas, departamentos, suites, líneas OPEX/CAPEX, contratos, enlaces, residencia de datos y contactos de soporte. La revisión de la copia se restablece. La copia conserva el mismo [software seguido](#tracked-software), o la marca **Desarrollada internamente**.

**Qué NO se copia**: Despliegues, interfaces, asignaciones de servidores, adjuntos, campos de versión (versión, fecha de puesta en marcha, fin de soporte).

### Comparación: Copiar elemento vs Nueva versión

| Aspecto | Copiar elemento | Nueva versión |
|---------|-----------------|---------------------|
| **Propósito** | Duplicado independiente | Sucesor versionado con linaje |
| **Opciones del usuario** | Ninguna (automático) | Asistente de 3 pasos |
| **Linaje** | Sin enlace al predecesor | Establece predecesor |
| **Ciclo de vida** | Preservado | Restablecido a Propuesto |
| **Nombre** | Sufijo "(copia)", numerado si el nombre está en uso | Especificado por el usuario, debe estar libre |

**Relaciones**:

| Relación | Copiar elemento | Nueva versión |
|----------|-----------------|---------------------|
| Responsables (negocio e IT) | Sí | Opcional (predeterminado: sí) |
| Empresas | Sí | Opcional (predeterminado: sí) |
| Departamentos | Sí | Opcional (predeterminado: sí) |
| Residencia de datos | Sí | Opcional (predeterminado: sí) |
| Enlaces | Sí | Opcional (predeterminado: sí) |
| Contactos de soporte | Sí | Opcional (predeterminado: sí) |
| Procesos de negocio | No | Sí |
| Suites (pertenencia) | Sí | No |
| Líneas OPEX | Sí | Opcional (predeterminado: sí) |
| Líneas CAPEX | Sí | Opcional (predeterminado: sí) |
| Contratos | Sí | Opcional (predeterminado: sí) |
| Despliegues | No | Opcional (predeterminado: no) |
| Instancias de las interfaces | No | Opcional (predeterminado: no) |
| Interfaces | No | Seleccionadas por el usuario |
| Asignaciones de servidores | No | No |
| Adjuntos | No | No |

**Campos principales**:

| Campo | Copiar elemento | Nueva versión |
|-------|-----------------|---------------------|
| Descripción | Sí | Sí |
| Métodos de acceso | Sí | Sí |
| ETL habilitado | Sí | Sí |
| Notas de soporte | Sí | Sí |
| Última prueba DR | No | No |
| Campos de versión | No | Especificados por el usuario |
| Sobrescritura de usuarios | Sí | Sí |
| Año de usuarios | Sí | Restablecido al año actual |

---

## Importación/exportación CSV

Mantenga su inventario de aplicaciones a escala usando la importación y exportación. Esta funcionalidad soporta operaciones masivas para carga inicial de datos, actualizaciones periódicas desde sistemas externos y extracción de datos para informes.

### Acceder a las funciones CSV

Desde la lista de Aplicaciones:
- **Exportar**: Descargar aplicaciones a un archivo CSV o un libro de Excel
- **Importar**: Subir un archivo CSV o un libro de Excel para crear o actualizar aplicaciones
- **Descargar plantilla** (desde dentro del diálogo de importación): Obtener un CSV en blanco con los encabezados correctos
- **Descargar un ejemplo** (desde dentro del diálogo de importación): un libro de Excel con aplicaciones de ejemplo y lo que admite cada columna. Consulte [Archivos de ejemplo](csv-files.md#example-files)

**Permisos requeridos**: `applications:admin` para operaciones de importación/exportación.

### Opciones de exportación { #export-options }

**Contenido del archivo**: las aplicaciones que muestra la lista. La exportación sigue los filtros de columna, la búsqueda rápida y la opción **Mostrar** (**Mis aplicaciones**, **Aplicaciones de mi equipo** o **Todas las aplicaciones**). El diálogo indica cuántas aplicaciones contendrá el archivo. Sin filtro de **Ciclo de vida**, las aplicaciones retiradas quedan fuera, como en la lista. Las filas conservan el orden de la lista.

**Formato**: **CSV** o **Excel (.xlsx)**, elegido en el diálogo y recordado por su navegador. El libro contiene las mismas columnas que el CSV en una hoja, con los números y las fechas como valores que Excel puede ordenar y filtrar. La importación lee los dos; en un libro, lee la primera hoja. Consulte [Archivos CSV y Excel](csv-files.md).

**Columnas**: la exportación completa empieza por `id` y la referencia (`APP-12`), y después las columnas siguen el espacio de trabajo, pestaña por pestaña. Sus títulos están en el idioma de su pantalla, y la importación los lee en cualquier idioma. La importación ignora la referencia.

**Idioma de los valores**: los valores de catálogo (categoría, ciclo de vida, criticidad, criticidad cibernética, ola de recuperación, clase de datos, métodos de acceso) y el estado se escriben como los muestra la pantalla, en el idioma de su pantalla: `Active` en inglés, `Activo` en español. Un nombre que su organización dio a un valor en **Panorama IT > Configuración** se mantiene tal cual.

**Presets**:

| Preset | Descripción |
|--------|-------------|
| **Exportación completa (para reimportar)** | Todos los campos, incluidos los valores calculados. Esta es la opción predeterminada. |
| **Enriquecimiento de datos** | Solo los campos que puede editar y volver a importar. |
| **Empresas y despliegues (solo lectura)** | Referencia, aplicación, empresas, departamentos y despliegues. El archivo muestra **Todo el grupo** y nombres como **Prod (Europa) · Norte, Sur**. La importación rechaza esta copia. |

En los archivos para reimportar, `__ALL__` representa a todo el grupo. El icono de ayuda junto a **Descargar plantilla** muestra cómo introducir los [despliegues](#csv-deployments). Si se desconoce una empresa o un departamento, el informe indica su nombre y la fila que debe corregir.

**Exportación de plantilla**: Descarga solo encabezados. Es útil para preparar archivos de importación con la estructura correcta. La plantilla incluye todos los campos importables, con los títulos de las columnas de la exportación en el idioma de su pantalla. Consulte [Archivos CSV y Excel](csv-files.md).

**Selección personalizada**: Elija campos específicos para incluir en su exportación.

### Flujo de trabajo de importación

1. **Prepare su archivo**: un archivo CSV o un libro de Excel (`.xlsx`). Guarde un archivo CSV en UTF-8. Las comas y los puntos y coma funcionan, y también un archivo que Excel guardó como CSV simple (Windows-1252). Descargue una plantilla para asegurar los encabezados correctos. El separador, los importes, las fechas y los sí o no de cada idioma están en [Archivos CSV y Excel](csv-files.md).

2. **Elija la configuración de importación**:
   - **Operación**:
     - `Upsert` (predeterminado): Crear nuevas aplicaciones o actualizar las existentes
     - `Solo actualizar`: Solo modificar aplicaciones existentes, omitir nuevas
     - `Solo insertar`: Solo crear nuevas aplicaciones, omitir existentes

     La operación se aplica también a los responsables y a la residencia de datos: una fila que la operación omite los deja como están.

   Una celda vacía conserva el valor guardado, y `-` lo borra. Vea [Celdas vacías y `-`](csv-files.md#empty-cells-and-clearing) y [Coincidencia y actualizaciones](#coincidencia-y-actualizaciones).

3. **Validar primero**: Haga clic en **Verificación previa** para validar su archivo sin hacer cambios. Revise errores y advertencias.

4. **Aplicar cambios**: Si la validación es correcta, haga clic en **Importar** para confirmar los cambios.

### Comprobaciones de las filas

La verificación previa aplica las mismas reglas que el espacio de trabajo. Una fila se rechaza cuando:

- su nombre supera los 200 caracteres, u otra aplicación ya lo tiene (consulte [Nombres únicos](#unique-names));
- su nombre coincide con dos aplicaciones existentes: añada la columna `id` para elegir una;
- su categoría o su ciclo de vida no coincide con ningún código ni ningún nombre del catálogo;
- un correo de responsable no coincide con ningún usuario;
- una empresa o un departamento es desconocido o está desactivado, un departamento pertenece a una empresa que la fila no elige, o un nombre de departamento es ambiguo (consulte [Empresas y departamentos](#csv-companies-and-departments));
- quitar una empresa cambiaría interfaces o despliegues de la aplicación (consulte [Quitar una empresa](#removing-a-company));
- su celda **Despliegues** no se puede leer, o nombra una empresa que la fila no elige (consulte [Despliegues](#csv-deployments));
- su **Fin de soporte** o su **Fecha de retiro** es anterior a su **Puesta en marcha**;
- `is_suite` vale `no` para una suite que aún contiene aplicaciones.

Un archivo con una sola fila rechazada no carga nada. Consulte [Archivos CSV y Excel](csv-files.md).

### Referencia de campos

La importación lee los nombres técnicos de abajo, y también los títulos de las columnas de la plantilla.

**Campos de visión general**:

| Columna CSV | Descripción | Obligatorio | Notas |
|-------------|-------------|-------------|-------|
| `id` | UUID de la aplicación | No | Para actualizaciones; deje en blanco para nuevas aplicaciones |
| `name` | Nombre de la aplicación | Sí | 200 caracteres como máximo. Sirve para encontrar las aplicaciones existentes |
| `description` | Qué hace la aplicación | No | La descripción de la pestaña **Vista general**. Un texto que la descripción ya contiene no cambia nada |
| `category` | Propósito principal | No | Acepta código o etiqueta de Configuración. Un valor desconocido hace rechazar la fila |
| `supplier_name` | Nombre del proveedor | No | Debe coincidir con un proveedor existente |
| `editor` | Editor del software | No | Texto libre (p. ej., Microsoft, SAP) |
| `criticality` | Criticidad de negocio | No | Acepta código o etiqueta de Configuración; `-` lo borra |
| `lifecycle` | Estado actual | No | Acepta código o etiqueta de Configuración. Un valor desconocido hace rechazar la fila |
| `is_suite` | Puede tener apps hijas | No | `sí` o `no` |

**Campos de versión**:

| Columna CSV | Descripción | Notas |
|-------------|-------------|-------|
| `version` | Versión actual | Texto libre. La exportación da las versiones del [software seguido](#tracked-software) cuando tiene |
| `go_live_date` | Cuándo entró en producción | Formato de fecha: AAAA-MM-DD |
| `end_of_support_date` | Fin del soporte del proveedor | Formato de fecha: AAAA-MM-DD |
| `retired_date` | Fecha de decomisionamiento | Formato de fecha: AAAA-MM-DD |

**Campos técnicos**:

| Columna CSV | Descripción | Notas |
|-------------|-------------|-------|
| `access_methods` | Cómo acceden los usuarios | Códigos o etiquetas separados por comas de Configuración (p. ej., `web,mobile,vdi`) |
| `external_facing` | Accesible desde internet | `sí` o `no` |
| `etl_enabled` | Integración de datos | `sí` o `no` |
| `support_notes` | Información de soporte | Texto libre |
| `licensing` | Términos de licencia | Texto libre |
| `notes` | Notas internas | Texto libre |

**Campos de conformidad**:

| Columna CSV | Descripción | Notas |
|-------------|-------------|-------|
| `data_class` | Clasificación de datos | Acepta código o etiqueta de Configuración |
| `last_dr_test` | Fecha de última prueba DR | Formato de fecha: AAAA-MM-DD |
| `contains_pii` | Almacena datos personales | `sí` o `no` |
| `data_residency` | Países de almacenamiento de datos | Códigos de país ISO separados por comas (p. ej., `FR,DE`). Una celda rellenada reemplaza los países guardados, y `-` los borra |

**Campos de clasificación**:

| Columna CSV | Descripción | Notas |
|------------|-------------|-------|
| `criticality` | Nivel de criticidad de negocio | Código del tenant o etiqueta no ambigua |
| `cyber_criticality` | Nivel de consecuencias cibernéticas | Código del tenant o etiqueta no ambigua |
| `recovery_wave` | Orden de recuperación | Código del tenant o etiqueta no ambigua |
| `rto_minutes` / `rpo_minutes` | Objetivos de recuperación | Minutos enteros; RPO puede ser cero |
| `classification_justification` | Justificación | Texto libre |

`-` borra la criticidad, la criticidad cibernética, la clasificación de datos, la ola de recuperación, el RTO, el RPO, la justificación y la última prueba DR. `contains_pii` no se puede borrar: `-` en esa columna rechaza la fila. Un archivo que todavía usa `__CLEAR__` funciona: se lee como `-`.

**Campos de responsables**:

| Columna CSV | Descripción | Notas |
|-------------|-------------|-------|
| `business_owner_email_1`, `business_owner_email_2`, ... | Correos de responsables de negocio | Deben coincidir con el correo de un usuario existente. Un correo desconocido hace rechazar la fila |
| `it_owner_email_1`, `it_owner_email_2`, ... | Correos de responsables de TI | Deben coincidir con el correo de un usuario existente. Un correo desconocido hace rechazar la fila |

Los responsables de cada tipo siguen sus propias celdas. Cuando todas las celdas de un tipo están vacías, la aplicación conserva sus responsables de ese tipo. Los correos de las celdas son la lista completa de ese tipo y reemplazan los responsables guardados. `-` solo vacía el tipo. Un `-` junto a correos no añade nada.

#### Empresas y departamentos { #csv-companies-and-departments }

| Columna CSV | Descripción | Notas |
|------------|-------------|-------|
| `companies` | Empresas que usan la aplicación | Nombres o referencias (`COMP-4`), separados por `;`. `__ALL__` designa todo el grupo, en todos los idiomas |
| `departments` | Departamentos elegidos | Nombres o referencias (`DEPT-2`), separados por `;`. Un nombre que usan varias empresas se escribe `Departamento · Empresa` |

Una celda vacía conserva el valor guardado. Una aplicación nueva con la celda **Empresas** vacía la usa todo el grupo. `-` vacía **Departamentos**. En **Empresas**, `-` se rechaza para una aplicación existente: nombre una empresa o escriba `__ALL__`. Cuando la celda **Empresas** cambia y la celda **Departamentos** está vacía, los departamentos de las empresas que se mantienen se quedan, y los de las empresas quitadas se van. La exportación escribe cada departamento con su empresa cuando la aplicación tiene varias empresas. En un nombre, `\` conserva el carácter siguiente como texto: escriba `\;` para un `;` y `\\` para un `\`, como hace la exportación.

#### Despliegues { #csv-deployments }

| Columna CSV | Descripción | Notas |
|------------|-------------|-------|
| `deployments` | Los despliegues de la aplicación | Una entrada por despliegue, separadas por `; `. Vea más abajo |

Cada entrada se escribe `entorno/nombre:Empresa 1|Empresa 2`:

- el entorno es su código: `prod`, `pre_prod`, `qa`, `test`, `dev` o `sandbox`;
- `/` y un nombre son opcionales. Un nombre tiene como máximo 200 caracteres;
- `:` y las empresas son opcionales. Las empresas se separan con `|`, por nombre (sin distinguir mayúsculas y minúsculas) o por referencia (`COMP-4`). Sin empresas, el despliegue es compartido;
- en el nombre de un despliegue o de una empresa, `\` conserva el carácter siguiente como texto: escriba `\;`, `\:`, `\/`, `\|` y `\\` para esos caracteres, por ejemplo `prod/EU\:Oeste:Empresa A`.

Por ejemplo, `prod:Empresa A; prod:Empresa B; prod/Grupo; qa` da dos producciones reservadas a una empresa cada una, una producción compartida llamada «Grupo» y un despliegue QA compartido. La exportación escribe primero la producción, con esos caracteres protegidos, para que cualquier nombre se vuelva a importar tal cual.

Al importar:

- Una entrada que coincide con un despliegue por su entorno, su nombre y sus empresas no cambia nada.
- Si no, una entrada con empresas se las da al único despliegue de ese entorno y ese nombre que ninguna otra entrada de la celda nombra. Sin tal despliegue, la entrada crea uno.
- Una entrada sin empresas es un despliegue compartido, que se crea si no existe. Nunca vuelve compartido un despliegue que nombra empresas. Para añadir un despliegue compartido junto a ese despliegue, escriba también este en la celda, con sus empresas.
- La importación nunca elimina un despliegue. Una celda vacía conserva los despliegues, y `-` se rechaza.

Las empresas de una entrada deben ser empresas de la aplicación una vez escrita la fila: nómbrelas primero en `companies`. La fila se rechaza cuando una entrada no se puede leer o está escrita dos veces, cuando un entorno o una empresa es desconocido, cuando una entrada podría cambiar varios despliegues (escriba cada despliegue con sus empresas, o deles nombres), cuando una entrada sin empresas volvería compartido un despliegue que nombra empresas, cuando un nombre es demasiado largo, y cuando un despliegue dejaría de servir a una empresa de la que dependen instancias de interfaz (incluido un despliegue compartido que recibe empresas). Una exportación importada de nuevo tal cual no cambia nada.

**Campos solo de exportación** (incluidos en Exportación completa pero no importables):

| Columna CSV | Descripción |
|-------------|-------------|
| `status` | Activado o desactivado, en el idioma de su pantalla. Se cambia en la propia aplicación |
| `users_mode` | Método de conteo de usuarios (`manual`, `it_users`, `headcount`) |
| `users_year` | Año de referencia para cálculos de usuarios |
| `users_override` | Sobrescritura manual del conteo de usuarios |
| `created_at` | Marca de tiempo de creación del registro |
| `updated_at` | Marca de tiempo de última modificación |
| `vulnerabilities_to_review` | Vulnerabilidades aún por revisar, contadas como en la columna de la lista. Vacía para una aplicación desactivada |
| `severe_vulnerabilities` | De ellas, las críticas o altas. Vacía para una aplicación desactivada |

Las dos columnas de vulnerabilidades no aparecen cuando no se siguen las vulnerabilidades. La importación las ignora.

### Aceptación de etiquetas y códigos

Para campos configurados en **Panorama IT > Configuración**, puede usar tanto el código interno como la etiqueta visible:

| Campo | Ejemplos de códigos | Ejemplos de etiquetas |
|-------|---------------------|----------------------|
| Categoría | `lob`, `productivity`, `security` | `Line-of-business`, `Productivity`, `Security` |
| Ciclo de vida | `active`, `proposed`, `deprecated` | `Active`, `Proposed`, `Deprecated` |
| Clase de datos | `public`, `internal`, `confidential` | `Public`, `Internal`, `Confidential` |

El sistema normaliza automáticamente los valores durante la importación, por lo que `Line-of-business`, `line-of-business` y `lob` se resuelven a la misma categoría. Las etiquetas que muestra la pantalla se aceptan en inglés, francés, alemán y español: `Active`, `Actif`, `Aktiv` y `Activo` designan el mismo ciclo de vida. Un archivo exportado en un idioma se importa por tanto en otro.

Una categoría, un ciclo de vida o un método de acceso con **Dejar de proponer** marcado se rechaza en una fila cuya aplicación no lo tiene ya. El error de la fila lista los valores permitidos.

### Coincidencia y actualizaciones

Las aplicaciones se emparejan por **nombre**, sin distinguir mayúsculas de minúsculas e ignorando los espacios de más. Consulte [Nombres de registros](csv-files.md#names-of-records). Cuando se encuentra una coincidencia, una celda vacía conserva el valor guardado, y `-` lo borra. Las columnas que faltan en el archivo conservan sus valores. El nombre, el `id`, el ciclo de vida, la categoría, `is_suite`, `external_facing`, `etl_enabled`, `contains_pii` y los demás campos obligatorios no se pueden borrar: `-` en ellos rechaza la fila, y el mensaje nombra la columna. Una aplicación nueva recibe los valores predeterminados.

Si incluye la columna `id` con un UUID válido, la coincidencia usa primero el ID, luego el nombre como respaldo. Cuando dos aplicaciones existentes tienen el nombre de una fila, la fila se rechaza: añada la columna `id` para elegir una.

Una fila encontrada por su `id` con otro nombre renombra la aplicación. El nuevo nombre debe estar libre. El título del documento de descripción de la aplicación sigue el nuevo nombre.

**Editor y proveedor**: una fila con un editor (`editor`) y sin proveedor se vincula al proveedor de ese nombre, si existe. La comprobación lista esta asociación con los demás valores asociados, y **Deshacer** la quita. Una aplicación que ya tiene un proveedor lo conserva. `-` en `supplier_name` quita el proveedor, y el editor entonces no vincula ninguno. El editor se queda tal como está escrito. Sin el derecho de leer los proveedores, el editor no vincula ningún proveedor.

### Filas que se parecen a una aplicación existente { #lookalike-applications }

Una fila que crearía una aplicación se descarta por defecto cuando se parece a una aplicación existente. Así una aplicación no se crea dos veces con un nombre apenas distinto. Una fila se parece a una aplicación en dos casos:

- el mismo nombre salvo acentos: `Gestion des depenses` y `Gestion des dépenses`
- un nombre parecido, con el mismo proveedor o el mismo editor

Una fila que encuentra una aplicación por su nombre la sigue actualizando, como antes. Las filas de un mismo archivo no se comparan entre sí. Dos filas con el mismo nombre se rechazan como duplicadas, incluida una fila descartada.

La comprobación lista estas filas en **Se parece a una aplicación existente**, con la aplicación a la que se parece cada una. Señale una fila para ver por qué se encontró. Para cada fila, elija:

- **Descartar**: la fila no se importa. Es la opción por defecto.
- **Crear de todos modos**: la fila se convierte en una nueva aplicación.
- **Actualizar APP-12**: la fila actualiza la aplicación a la que se parece, responsables y residencia de datos incluidos. La aplicación conserva su nombre. Señale la fila para ver las columnas que cambian. «Nada cambia en APP-12» significa que el archivo no cambia ninguno de sus valores.

**Crear todas de todos modos**, **Actualizar todas** y **Descartar todas**, encima de la lista, se aplican a todas las filas. Una elección hecha después en una fila solo cambia esa fila. Cada elección vuelve a comprobar el archivo. Con **Solo añadir los nuevos** (la operación `Solo insertar`), la actualización no se ofrece.

La importación sigue la elección hecha en la comprobación. Cuando la situación de una fila ha cambiado desde entonces, la fila se rechaza y no se importa nada:

- APP-12 ha cambiado (sus valores, sus responsables o la residencia de sus datos), para una fila que la actualiza: «APP-12 ha cambiado desde la comprobación.»
- APP-12 se ha eliminado, para una fila que la actualiza: «La aplicación elegida en la comprobación ya no existe.»
- otra aplicación ha tomado el nombre de una fila que se iba a crear o que actualiza una aplicación: «APP-15 tomó este nombre después de la comprobación.» Una fila descartada sigue descartada, y el resto del archivo se importa.
- una fila que la comprobación habría creado se parece ahora a una aplicación creada desde entonces: «La fila se parece a APP-16 desde la comprobación.»

La ventana vuelve a la comprobación, con la fila rechazada en error. Elija de nuevo para esa fila: la nueva comprobación lee las aplicaciones tal como están ahora.

### Limitaciones

- **Despliegues: solo entorno, nombre y empresas**: los demás campos de un despliegue (ciclo de vida, URL base, SSO, MFA, notas) se indican en la pestaña **Despliegues**
- **Asignaciones de servidores excluidas**: Los enlaces a servidores deben configurarse en la pestaña Despliegues
- **Interfaces excluidas**: Las definiciones de integración no son parte de la importación y exportación
- **Máximo 4 responsables por tipo**: Se pueden importar/exportar hasta 4 responsables de negocio y 4 responsables IT
- **Campos del número de usuarios solo de exportación**: `users_mode`, `users_year` y `users_override` se gestionan en el espacio de trabajo
- **Estado solo de exportación**: Active o desactive una aplicación en su espacio de trabajo

### Solución de problemas

**Error "El archivo no tiene el formato correcto"**: Esto generalmente indica un problema de codificación. Asegúrese de que su CSV esté guardado como **UTF-8**:

- **En LibreOffice**: Al abrir un CSV, seleccione `UTF-8` en el desplegable de Juego de caracteres (no "Japanese (Macintosh)" u otras codificaciones). Al guardar, marque "Editar configuración de filtro" y elija UTF-8.
- **En Excel**: Guardar como > CSV UTF-8 (delimitado por comas).
- **Consejo general**: Si ve caracteres ilegibles (`?¿`, `ï»¿`) al inicio de su archivo, la codificación es incorrecta.

### Ejemplo CSV

```csv
name;category;supplier_name;criticality;lifecycle;go_live_date;external_facing
Salesforce CRM;Line-of-business;Salesforce Inc;Critical;Active;2020-01-15;true
Microsoft 365;Productivity;Microsoft;high;active;2019-06-01;false
Custom ERP;lob;;Moderate;Active;2018-03-20;false
```

---

## Preguntar al asistente

[Kad](ai-assistant.md) lee la versión, la fecha de puesta en servicio, la fecha de fin de soporte y la fecha de retirada de cada aplicación. Filtra, ordena y agrupa las aplicaciones según estas fechas. Su lista conserva las aplicaciones retiradas, mientras que el informe [Fin de soporte](end-of-support.md) solo conserva las que están en servicio.

Kad lee el [software seguido](#tracked-software) de una aplicación, con sus versiones y sus vulnerabilidades. En una vista previa que usted aprueba, elige ese software, deja de seguirlo, indica que la aplicación está desarrollada internamente, o cambia sus versiones y sus alertas. Reemplazar el software o dejar de seguirlo no se puede deshacer, porque se quitan sus versiones. Con su aprobación, también une a la aplicación una tecnología o una utilidad que es el mismo producto. Esto tampoco se puede deshacer.

Kad también declara una tecnología en una aplicación, o la quita, con su versión, su versión exacta y, si usted lo pide, en los servidores de despliegue de la aplicación. Para ello necesita el derecho de leer las aplicaciones y el nivel Miembro en la infraestructura. Un Business Contributor solo lo hace en las aplicaciones en las que participa. Kad no vincula un sistema operativo: indíquelo en la página del servidor. Cada cambio llega como una vista previa que usted aprueba. Cuando pide a Kad que lo deshaga, restablece exactamente lo que cambió. Una versión creada de paso se queda en la tecnología.

Kad lee las empresas y departamentos de una aplicación y los cambia, cada cambio como una vista previa que usted aprueba. También puede elegir **Todo el grupo**. Quitar una empresa de una aplicación que usa todo el grupo conserva las demás. Kad nunca quita la última empresa: indíquele qué empresa la sustituye. Cuando quitar una empresa cambia interfaces o despliegues, su vista previa lista las interfaces y los despliegues que pierden la empresa, los que se eliminan y los flujos retirados de instancias de interfaz. Aprobarla los quita como la ventana de [Quitar una empresa](#removing-a-company). Ese cambio no se puede deshacer: vuelva a añadir la empresa con una nueva vista previa.

Kad define la categoría, el ciclo de vida y los métodos de acceso de una aplicación por su nombre o su código. Rechaza un valor que ya no se propone, salvo si la aplicación ya lo tiene, y lista los valores permitidos.

Con el nivel Miembro en las aplicaciones, Kad crea, modifica y elimina un despliegue, con los campos de la pestaña **Despliegues**, su nombre y sus empresas incluidos, un despliegue por vista previa. La vista previa nombra el despliegue por su etiqueta y muestra cada campo que cambia. Puede nombrar un despliegue como lo diría, por ejemplo «la producción de la empresa A»: Kad toma, entre los despliegues de ese entorno que sirven a la empresa, el que tiene menos empresas. Cuando varios empatan, Kad los lista y le pregunta cuál. Rechaza un despliegue con el mismo entorno, las mismas empresas y el mismo nombre que otro. Eliminar un despliegue que sirve a empresas, o quitarle su última empresa, lo elimina con sus asignaciones de servidores y sus flujos de interfaz: la vista previa los cuenta, y el cambio no se puede deshacer. Un despliegue compartido que todavía usan servidores o instancias de interfaz no se elimina: Kad dice qué quitar primero. Nombrar empresas requiere el derecho de leer las empresas. Cuando un despliegue deja de servir a una empresa de la que dependen instancias de interfaz (incluido un despliegue compartido que recibe empresas), la vista previa lista los flujos retirados, y el cambio no se puede deshacer. Para añadir un servidor, Kad nombra su despliegue de la misma manera.

Pregunte, por ejemplo: «Añade PostgreSQL 16 a CheeseTrack y a sus servidores», «Quita PostgreSQL 14 de CheeseTrack», «¿Qué aplicaciones llegan al fin de soporte en los próximos seis meses?» o «¿Qué aplicaciones declaran PostgreSQL 14?»

---

## Consejos

- **Empiece por las apps críticas**: Documente primero sus aplicaciones críticas para el negocio, luego avance en los niveles de criticidad.
- **Use Suites para agrupar**: Active "Puede tener apps hijas" en la pestaña Operaciones para marcar una aplicación como Suite que agrupa componentes relacionados (p. ej., módulos SAP bajo una Suite SAP).
- **Vincule al gasto temprano**: Conecte líneas OPEX, CAPEX y contratos en la pestaña Relaciones para ver el panorama completo de costes de cada aplicación.
- **Mantenga los despliegues actualizados**: La pestaña Despliegues alimenta los chips de entorno en la lista: manténgala actualizada para una visibilidad precisa.
- **Indique quién usa cada aplicación**: Elija sus empresas y departamentos en el panel de propiedades. El conteo de usuarios se deriva entonces automáticamente y se utiliza en los informes.
- **Aproveche el filtrado por categoría**: Utilice el filtro de columna Categoría para centrarse en tipos específicos de aplicaciones (p. ej., mostrar solo apps de Línea de negocio, o excluir herramientas de Productividad).
- **Adjunte conocimiento temprano**: Vincule runbooks y documentos de arquitectura desde la pestaña Vista general para que el equipo sepa dónde buscar durante los incidentes.
- **Las tareas vienen de la página Tareas**: Para adjuntar una tarea a una aplicación, defina el campo App / Servicio en la propia tarea; aparecerá en Relaciones > Tareas.
