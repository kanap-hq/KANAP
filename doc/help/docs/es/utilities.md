# Utilidades

Una utilidad es una herramienta común instalada en sus servidores, como un navegador, 7-Zip, Notepad++ o un agente de copia de seguridad. Nadie la gestiona como una aplicación, y nada depende de ella. Aun así puede tener vulnerabilidades: conviene saber qué servidores la tienen y en qué versión.

La lista Utilidades mantiene estas herramientas aparte de sus aplicaciones y de sus tecnologías.

## Dónde encontrarla

- Ruta: **Panorama IT > Utilidades**, en el grupo **Aplicaciones**, debajo de **Aplicaciones**
- Dirección: `/it/utilities`
- Permisos:

| Acción | Permiso |
|---|---|
| Ver la lista y las fichas, exportar | `infrastructure:reader` |
| Crear, modificar, cambiar de tipo | `infrastructure:member` |
| Eliminar | `infrastructure:admin` |

[Cambiar de tipo](#change-type) desde una aplicación o hacia ella requiere más derechos.

## Los tres tipos { #three-types }

Cada software de Kadratis tiene uno de estos tres tipos:

| Tipo | Cómo elegir |
|---|---|
| **Aplicación** | Sus equipos la usan y usted la gestiona: responsables, presupuesto, despliegues. |
| **Tecnología** | Otras aplicaciones dependen de ella: base de datos, servidor web, lenguaje. |
| **Utilidad** | Una herramienta común, instalada en sus servidores: para registrar y vigilar, nada más. |

Los tres tipos comparten la misma base: versiones, servidores, fines de soporte y vulnerabilidades. Se diferencian en lo que usted gestiona alrededor:

| | Aplicación | Tecnología | Utilidad |
|---|---|---|---|
| **Versiones, servidores, fines de soporte, vulnerabilidades** | Sí, por su [software seguido](applications.md#tracked-software) | Sí | Sí |
| **Responsables, contratos, líneas presupuestarias** | Sí | Sí | No |
| **Entornos y despliegues** | Sí | No | No |
| **Alertas de vulnerabilidad por defecto** | Activadas | Activadas, salvo sistemas operativos y servicios en la nube | Desactivadas |

Usted elige el tipo al crear la ficha. La [importación del inventario](inventory-import.md) propone uno para cada software que encuentra. Si la elección resulta equivocada, [cambie de tipo](#change-type): las versiones, los servidores y las vulnerabilidades se conservan.

## La lista { #list }

Cada fila es una utilidad, con su referencia (`UTI-12`).

| Columna | Qué muestra |
|---|---|
| **Referencia** | La referencia de la utilidad |
| **Nombre** | El nombre. Haga clic en él para abrir la ficha |
| **Editor** | El editor, con un filtro. Cuando se siguen las vulnerabilidades, haga clic en él para abrir la página [Vulnerabilidades](vulnerabilities.md) sobre los productos de ese editor |
| **Versiones** | La versión, o el número de versiones cuando hay varias, por ejemplo «3 versiones». Pase el cursor por encima para ver cada versión con sus servidores |
| **Servidores** | El número de servidores que la tienen |
| **Vulnerabilidades** | Las vulnerabilidades por revisar que están en sus alertas. **Sin identificador** significa que no se puede buscar ninguna vulnerabilidad. Presente cuando se siguen las vulnerabilidades |

La columna **Vulnerabilidades** queda vacía mientras la utilidad está fuera de las alertas, que es lo que ocurre por defecto. Consulte [Vulnerabilidades y alertas](#alerts).

La búsqueda abarca el nombre, el editor y la referencia.

**Acciones**:

- **Nueva utilidad** (`infrastructure:member`): crea una utilidad. Consulte [Crear una utilidad](#create).
- **Exportar** (`infrastructure:reader`): descarga la lista en un archivo CSV o Excel, con sus filtros, hasta 10 000 filas. El archivo dice también si cada utilidad está en las alertas.
- **Cambiar de tipo** (`infrastructure:member`): cambia el tipo de las utilidades marcadas. Consulte [Cambiar de tipo](#change-type).
- **Eliminar** las filas seleccionadas (`infrastructure:admin`): la confirmación cuenta lo que se va con ellas, como los vínculos con servidores. Una eliminación no se puede deshacer.

## Crear una utilidad { #create }

La mayoría de las utilidades vienen de la [importación del inventario](inventory-import.md), con sus versiones y sus servidores. Para añadir una a mano, haga clic en **Nueva utilidad** y escriba su nombre.

- **Es un producto publicado**: **Productos conocidos** muestra hasta cinco bajo el nombre. Haga clic en uno para crear la utilidad con su editor, sus identificadores y, si es un producto del catálogo, sus versiones. Un producto que ya tiene muestra su referencia, y un clic lo abre.
- **No está en la lista**: indique su nombre, y después su editor si lo conoce.

Un nombre es único entre sus tecnologías y sus utilidades juntas. Cuando el nombre ya existe, Kadratis lo dice: abra la ficha existente y cambie su tipo si hace falta.

## La ficha de una utilidad { #record }

La ficha ocupa una sola página. Su cabecera lleva el nombre, la referencia (haga clic en ella para copiarla), el botón **Historial**, **Cambiar de tipo** y la papelera para los administradores de la infraestructura. Las flechas abren la utilidad anterior y la siguiente de la lista. El **Editor** está en el panel de propiedades.

La página muestra después, de arriba abajo:

- **Versiones**: cada versión en uso, con sus fines de soporte y su interruptor de alerta. **Proponer versiones** ofrece versiones publicadas para marcar.
- **Servidores**: los servidores que tienen la utilidad, con la versión de cada uno.
- **Vulnerabilidades**: las vulnerabilidades encontradas para esas versiones. Presente cuando se siguen las vulnerabilidades.
- **Identificadores de vulnerabilidad**: los identificadores de producto CPE y los nombres de CVE.org con los que Kadratis busca las vulnerabilidades. El grupo está plegado, y su título dice lo que contiene.
- **Notas**: texto libre.

Estas secciones funcionan como en una tecnología: consulte [Tecnologías](technologies.md). Cuando la utilidad no tiene ningún producto vinculado, la parte superior de la página propone productos de nombre parecido o una búsqueda. Consulte [Vincular una tecnología a su producto](technologies.md#known-product).

Una utilidad no tiene responsables, contactos de soporte, contratos, líneas presupuestarias, proyectos, enlaces ni documentos. Si una de sus utilidades los necesita, cámbiela a tecnología o a aplicación.

El fin de soporte de una utilidad aparece en su ficha. El informe [Fin de soporte](end-of-support.md) deja fuera las utilidades.

## Vulnerabilidades y alertas { #alerts }

Kadratis busca las vulnerabilidades de sus utilidades como las de sus tecnologías. Por defecto, las utilidades están fuera de las alertas de vulnerabilidad: sus vulnerabilidades no suman nada en los recuentos, las insignias ni el panel de control. Puede leerlas en cualquier momento:

- en la ficha de la utilidad
- en la página [Vulnerabilidades](vulnerabilities.md): marque **Utilidad** en la columna **Tipo**. Cuando ninguna utilidad está en sus alertas, la página lo dice y ofrece **Mostrar todo**.

Para seguirlas más de cerca, tiene dos opciones:

- **Todas las utilidades**: active **Incluir las utilidades en las alertas de vulnerabilidad** en la [configuración del panorama IT](it-ops-settings.md#vulnerabilities).
- **Una utilidad, o una versión**: use los interruptores de la sección **Versiones** de su ficha. Su elección se mantiene cuando cambia la opción general.

No sale ningún correo por una utilidad, aunque esté en las alertas: los correos van a los responsables de TI, y una utilidad no tiene ninguno. Para recibir correos sobre una herramienta, cámbiela a tecnología e indique su responsable de TI.

## Cambiar de tipo { #change-type }

**Cambiar de tipo** está en la cabecera de una aplicación, de una tecnología y de una utilidad, y encima de las tres listas para las fichas marcadas, hasta 200 a la vez.

| Cambio | Permiso |
|---|---|
| Entre tecnología y utilidad | `infrastructure:member` |
| Hacia una aplicación | `infrastructure:member` y `applications:member` |
| Desde una aplicación | `infrastructure:member` y `applications:admin` |

Elija el nuevo tipo. Antes de que confirme, la ventana dice lo que se conserva, lo que pasa a la nueva ficha, lo que ya no aparece y lo que se pierde. Cuando cambia varias fichas, las que no pueden cambiar conservan su tipo, con el motivo, y las demás cambian.

Se conservan las versiones, los servidores, las vulnerabilidades con sus decisiones y el historial. La ficha toma una referencia nueva, y los enlaces a la antigua abren la nueva ficha. Una [unión](#merge) conserva menos: vea más abajo. El cambio queda escrito en el historial. La [importación del inventario](inventory-import.md) sigue a la ficha: la próxima la actualiza con su nuevo tipo.

### Entre tecnología y utilidad

El número se conserva: `TEC-29` pasa a ser `UTI-29`. No se borra nada.

- **De tecnología a utilidad**: la familia, el tipo de alojamiento, la descripción, la criticidad, los campos de recuperación, las notas de soporte, los responsables, los contactos de soporte, los contratos, las líneas presupuestarias, los proyectos, los enlaces y los documentos ya no aparecen. Vuelven si la ficha vuelve a ser una tecnología.
- **De utilidad a tecnología**: elija una familia si la ficha nunca tuvo una. Lo demás se completa en la tecnología.

Una aplicación que declara el software conserva su vínculo con él.

### Hacia una aplicación { #to-application }

Kadratis crea una aplicación, y la ficha pasa a ser su [software seguido](applications.md#tracked-software).

- La descripción, las notas, el ciclo de vida, los responsables, los contactos de soporte, los contratos, las líneas presupuestarias, los proyectos, los enlaces, los documentos y los incidentes pasan a la aplicación.
- Kadratis crea un despliegue por cada entorno de sus servidores.
- Le queda por completar la criticidad y las empresas, y los responsables cuando no había ninguno.
- La familia, el tipo de alojamiento y el reemplazo de una tecnología ya no aparecen.
- Las tecnologías que indicaban esta como su reemplazo ya no tienen ninguno. **Deshacer** no recupera ese vínculo.

Cuando **una aplicación ya tiene este nombre** y no sigue ningún software, Kadratis no crea ninguna: la ficha pasa a ser el software seguido de esa aplicación. La ventana la nombra.

- La aplicación conserva sus propios campos. La descripción, las notas y los valores de recuperación de la ficha ya no aparecen.
- Los responsables, los contratos, los incidentes y los demás vínculos de la ficha se añaden a los de la aplicación.
- Los servidores donde aún no está se unen al despliegue de su entorno. Kadratis crea los despliegues que faltan.
- **Este cambio no se puede deshacer.**

#### Unir el mismo producto { #merge }

Cuando una aplicación ya sigue el mismo producto, la ficha se une a su software seguido. Haga clic en **Unir** en el [software seguido](applications.md#tracked-software) de la aplicación, o use **Cambiar de tipo** en la ficha. Kadratis reconoce el mismo producto por su entrada del catálogo, por un identificador común o por su nombre.

- **Las versiones, los servidores y las vulnerabilidades** se ponen en común. Un servidor que tenía dos veces la misma versión conserva una sola línea, con su número exacto.
- **Las decisiones**: donde la aplicación ya tiene una sobre una vulnerabilidad, se queda. En las demás, se conserva la de la ficha.
- **La aplicación** conserva sus propios campos. Los responsables, los contactos de soporte, los contratos, las líneas presupuestarias, los proyectos, los enlaces, los documentos y los incidentes de la ficha pasan a ella.
- **Los servidores en los que aún no está** se unen al despliegue de su entorno. Kadratis crea los despliegues que faltan.
- **Lo que se pierde**: el historial de la ficha, y sus decisiones donde la aplicación tenía las suyas. Cuando la aplicación ya había tomado otra ficha, los enlaces antiguos a esta dejan de funcionar: la línea **Referencia** de la ventana lo dice.
- **Una unión no se puede deshacer.**

### Desde una aplicación

La aplicación se elimina, y su software pasa a ser una tecnología o una utilidad. **Este cambio no se puede deshacer.** La ventana lo dice primero.

- **Lo que pasa a la nueva ficha**: los responsables, contactos de soporte, contratos, líneas presupuestarias, proyectos, enlaces, documentos e incidentes. En una utilidad se conservan sin mostrarse, y los incidentes mantienen su vínculo con ella.
- **El nombre**: la nueva ficha toma el nombre del software seguido, o el de la aplicación cuando no hay ninguno.
- **Las versiones**: el software seguido conserva sus versiones. Cuando no se conoce ninguna, o cuando la aplicación no tenía software seguido, la versión escrita en la aplicación se registra en los servidores de sus despliegues activos.
- **Lo que se pierde**: despliegues y entornos, pertenencia a una suite, predecesora y sucesoras, residencia de datos, las empresas y los departamentos que la usan, enlaces sin dirección, vínculos de conocimiento, tareas y solicitudes vinculadas, procesos de negocio, contenedores, las tecnologías de las que depende, y los campos propios de las aplicaciones (criticidad, categoría, usuarios, modos de acceso, datos personales).
- **Los documentos gestionados** permanecen en su biblioteca, entre los documentos sin clasificar.
- **Hacia una tecnología**: elija una familia. El tipo de alojamiento viene de las ubicaciones de los servidores, si no **Local**. Sin servidores, es el de la aplicación, si no **SaaS**. Puede cambiarlo después.

Varias aplicaciones pueden seguir el mismo software:

- **Las cambia juntas**: pasan a ser una sola ficha, con el nombre del software seguido. La ventana lo dice en la línea **Una sola ficha**.
- **Solo cambia algunas**: las demás siguen siendo aplicaciones. Conservan su vínculo con el software y lo declaran desde entonces.

### Cuando el cambio se rechaza { #refusals }

La ventana da el motivo. Una ficha conserva su tipo en estos casos:

- **Sistema operativo**: sigue siendo una tecnología.
- **Nombre o producto del catálogo ya usado** por una ficha del nuevo tipo.
- **Aplicación con este nombre que sigue otro software**, hacia una aplicación: haga clic primero en **Quitar** junto a su software seguido, o elimine la ficha.
- **Tecnología o utilidad que declaran aplicaciones**, hacia una aplicación: quite primero esos vínculos.
- **Notas demasiado largas para juntarlas**, en una unión: la ventana las nombra. Acorte una y vuelva a intentarlo.
- **Aplicación usada por interfaces**: es origen, destino o middleware de una interfaz, o hay flujos de interfaz que pasan por sus despliegues.
- **Suite** que contiene aplicaciones.
- **Contrato o línea presupuestaria que usted no ve**, vinculado a la ficha, cuando el cambio parte de una aplicación o lleva a ella. Pida a alguien que lo vea que haga el cambio.
- **Valor que la nueva ficha no admite**, o **archivos que faltan** en el almacenamiento.

### Deshacer

Después del cambio, el mensaje ofrece **Deshacer** durante unos segundos. No lo ofrece cuando se eliminó una aplicación, cuando la ficha se unió a una aplicación, ni después de un cambio a aplicación si usted no tiene derecho a eliminar aplicaciones. Entre tecnología y utilidad, también puede volver al tipo anterior en cualquier momento.

## Dejar de registrar las utilidades { #stop }

Si no quiere seguir estas herramientas, desactive su registro. Necesita el derecho de administrar la configuración del panorama IT (`settings:admin`). Hay dos maneras:

- En la [importación del inventario](inventory-import.md#utilities), **Dejar de registrar las utilidades**, en el grupo **Utilidades**. El botón aparece cuando se siguen las vulnerabilidades.
- En la [configuración del panorama IT](it-ops-settings.md#vulnerabilities), el interruptor **Registrar las utilidades leídas en el inventario**.

Las próximas importaciones dejan entonces de lado las utilidades nuevas. Las que ya tiene se conservan, y las importaciones mantienen al día sus versiones. Para quitarlas, selecciónelas en la lista y elimínelas.

Para conservar una sola herramienta dejada de lado, use **Retomar** en la importación. Para volver a registrarlas todas, use **Volver a registrar las utilidades** en la importación, o vuelva a activar el interruptor.

## Preguntar al asistente

[Kad](ai-assistant.md) lee las utilidades y, con su aprobación, las crea, las modifica, las elimina, las vincula a su producto, cambia el tipo de una ficha y la une a la aplicación que sigue el mismo producto. Pregunte, por ejemplo: «¿Qué servidores tienen 7-Zip, y en qué versión?» o «Cambia TEC-29 a utilidad.» Cuando una aplicación y una tecnología tienen el mismo nombre, Kad pregunta cuál. Como en la pantalla, una unión no se puede deshacer, ni tampoco cambiar una aplicación a tecnología o a utilidad.

## Consejos

- **Pregúntese qué fallaría**: si una aplicación se detiene sin él, el software es una tecnología. Si nadie lo nota, es una utilidad.
- **Empiece sin las alertas**: las herramientas comunes tienen muchas vulnerabilidades. Active las alertas de las pocas utilidades que llevan sus servidores expuestos.
