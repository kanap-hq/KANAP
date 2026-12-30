# Importación del inventario

La importación del inventario lleva a sus fichas el software de sus servidores, con las versiones exactas. Sus vulnerabilidades se comparan entonces con lo que de verdad se ejecuta en cada servidor: un fallo ya corregido en un servidor deja de contar en él.

El inventario viene de un archivo, de GLPI o de Netbox, en una misma pantalla que funciona igual para los tres:

1. Kadratis lee la fuente y reconoce lo que puede.
2. **Su respuesta** le pregunta por el resto, con palabras sencillas.
3. **Lo que va a cambiar** enumera lo que está listo.
4. **Actualizar Kadratis** lo escribe.

Sus fichas solo cambian con este botón. Hay una excepción: la actualización automática de GLPI o de Netbox, una vez que usted la activa.

## Dónde encontrarla

- Ruta: **Panorama IT > Importación del inventario**, en el grupo **Infraestructura**, debajo de **Activos**
- Dirección: `/it/inventory`
- Permiso: `infrastructure:admin`, para ver la página y para todo lo que permite. Para vincular software a una de sus aplicaciones, también necesita `applications:member`. Para dejar de registrar las utilidades o volver a registrarlas, necesita `settings:admin`.

Una aplicación que no puede leer aparece como «Una aplicación que no puede ver». Esa fila la responde alguien que pueda verla.

## Las fuentes

- **Archivo**: un archivo CSV o Excel, exportado de cualquier herramienta de inventario o rellenado a mano. Indica los servidores y su software.
- **GLPI**: los ordenadores de un GLPI conectado y su software, leídos directamente. Vea [GLPI](#glpi) más abajo.
- **Netbox**: los equipos y las máquinas virtuales de un Netbox conectado. Vea [Netbox](#netbox) más abajo.

Cuando GLPI o Netbox está conectado, una opción en la parte superior de la página permite pasar de una fuente a otra. La página se abre en la última fuente que eligió, en el mismo navegador. Cada una tiene sus propias preguntas y sus propios cambios, y **Actualizar Kadratis** escribe los de la fuente mostrada. La línea bajo el título da la fecha de la última lectura, con el número de servidores y de programas.

## Cargar un archivo

1. Haga clic en **Descargar plantilla** para obtener un archivo vacío con los títulos de columna correctos y rellénelo. También puede usar la exportación de su propia herramienta.
2. Si el archivo cubre todo su parque, marque antes **Señalar los servidores que faltan en este archivo**: el archivo se lee en cuanto usted lo entrega.
3. Suelte el archivo en la página, o haga clic en **Elegir un archivo**.

Kadratis lee el archivo de inmediato y muestra sus preguntas y lo que va a cambiar. Si rechaza el archivo, no se carga nada: el motivo aparece ahí mismo, con la fila afectada. Corrija el archivo y entréguelo de nuevo.

Para cargar otro más tarde, haga clic en **Otro archivo**. **Volver a la lista** regresa a la página sin cargar nada.

Un archivo contiene como máximo 20 MB y 200.000 filas. Divida un archivo más grande en varios y deje **Señalar los servidores que faltan en este archivo** sin marcar en cada uno.

### Columnas

Escriba una fila por software y servidor. Solo la columna **Servidor** es obligatoria. Una fila sin software añade únicamente el servidor.

| Columna | Qué introducir |
|--------|---------------|
| **Servidor** | El nombre del servidor. |
| **ID del servidor** | Su identificador en su herramienta de inventario. Permite reconocer el servidor de un archivo a otro, incluso si cambia de nombre. |
| **Nombre completo (FQDN)** | Por ejemplo, `srv-app-01.example.com`. Permite reconocer el servidor cuando no hay identificador. |
| **Número de serie** | La forma más segura de encontrar el servidor entre sus activos. |
| **Tipo de máquina** | Por ejemplo, `servidor` o `portátil`. Distingue los equipos de usuario. Las máquinas con Windows 10 y 11 son equipos de usuario, diga lo que diga esta columna. |
| **Ubicación** | Dónde está el servidor. Se reconoce el nombre de una de sus ubicaciones. Para otro nombre, Kadratis le pregunta una sola vez qué ubicación es. |
| **Sistema operativo**, **Versión del sistema**, **Compilación del sistema** | El sistema operativo del servidor, con su número exacto. En Linux, la compilación es el kernel en ejecución, tal como lo da `uname -r`. |
| **Editor**, **Software (nombre)**, **Versión** | Lo que está instalado, tal como lo escribe su herramienta. Indique el número de versión completo: con él se comparan las vulnerabilidades. Un texto como `latest` o `installed` no es un número de versión: vea [Versiones sin número](#versiones-sin-numero). |
| **Formato del paquete** | Para un paquete de Linux: `deb`, `rpm` o `apk`. Con él, y si el archivo contiene todos los paquetes del servidor, los [paquetes Linux](vulnerabilities.md#linux-packages) se examinan uno por uno. |
| **Componente** | `sistema`, `integrada` o `actualización` para una parte del sistema operativo. Deje la celda vacía para un programa. |

Los títulos se aceptan en inglés, francés, alemán y español, con o sin mayúsculas, acentos y espacios. Lo que describe el servidor puede figurar en cualquiera de sus filas.

Puede cargar la exportación de otra herramienta tal como está. Solo su columna de nombres de servidores debe titularse **Servidor**. Las columnas que Kadratis no conoce se dejan fuera, y la página las nombra después de la lectura. Cuando dos columnas tienen el mismo título, se lee la primera.

### Versiones sin número

Una herramienta escribe a veces una palabra como `latest` o `installed` en lugar de un número. Kadratis no crea ninguna versión para ello, y la fila lo indica: «latest: no es un número de versión, se ignora». `n/a`, `unknown`, `none` y similares cuentan como una celda vacía, y la fila no muestra ninguna versión.

En ambos casos, la versión y el número exacto que ya están en la ficha se conservan. Un servidor que no tenía el software lo recibe con una versión desconocida.

Cuando una versión de su tecnología tiene un nombre sin cifras, como `XP`, se reconoce por ese nombre. Un servidor cuya ficha ya tiene un número de versión conserva ese número.

### Los servidores que faltan en el archivo

Marque **Señalar los servidores que faltan en este archivo** cuando el archivo cubra todo su parque. Para cada servidor ya leído que no esté en él, Kadratis le pregunta entonces si hay que retirar su ficha. Deje la casilla vacía para un archivo parcial: los servidores que no menciona se quedan como están.

La casilla solo se refiere a los servidores. Para un servidor presente en el archivo, sus filas indican siempre todo su software: Kadratis le pregunta por lo que un nuevo archivo ya no indica para él.

La importación no elimina ningún servidor, esté o no marcada la casilla.

## Su respuesta { #your-input }

**Su respuesta** contiene solo lo que Kadratis no sabe. Primero van los servidores, después el software, empezando por el más vulnerable, y después las [diferencias](#diferencias). Cada fila es una pregunta, con el motivo por el que se plantea y sus respuestas en botones. Haga clic en el nombre de un servidor o de un software para ver sus detalles y las decisiones ya tomadas. Un número de programas o de servidores abre su lista.

Sin respuesta, la fila espera. Todo lo demás se puede escribir, y usted puede responder otro día. Sus respuestas se guardan a medida que las da y se conservan para las próximas importaciones y las próximas versiones.

### Servidores

Kadratis busca cada servidor entre sus activos por el número de serie, después por el nombre completo y después por el nombre.

- **Encuentra uno, sin contradicción**: el servidor está listo, en **Lo que va a cambiar**.
- **No encuentra nada parecido**: el servidor se propone como nuevo, también en **Lo que va a cambiar**.
- **Tiene una duda**, como otro número de serie, una ficha retirada o dos máquinas con el mismo nombre: le pregunta. Responda que sí, o elija **Servidor nuevo**, **Otra cosa**, **Ya está en Kadratis…** o **Ignorar**.

El software de un servidor que espera una respuesta espera con él.

### Software

Kadratis da a cada software uno de los [tres tipos](utilities.md#three-types): aplicación, tecnología o utilidad. Un producto del catálogo es una tecnología. Los agentes, los navegadores, las herramientas de oficina y de administración son utilidades. Un software con el nombre de una de sus aplicaciones se une a esa aplicación. La importación no crea ninguna tecnología ni utilidad con el nombre de una de sus aplicaciones, salvo si usted lo elige.

Kadratis solo le pregunta por el software que no sabe situar:

- **Cuando tiene un producto que proponer**, le pide que lo confirme.
- **Cuando no conoce el nombre**, pregunta «¿Una utilidad?». **Sí, una utilidad** crea una.
- **Otra cosa** abre las demás propuestas y una búsqueda en sus tecnologías, sus utilidades, sus aplicaciones, el catálogo y los nombres de CVE.org. Ahí también puede crear una tecnología, una aplicación o una utilidad. Para darle otro nombre, escriba primero ese nombre. Una aplicación nueva recibe un despliegue en el entorno de cada servidor que tiene el software, y requiere el permiso `applications:member`.
- **Ignorar**: deja el software de lado, ahora y en las próximas importaciones.

### Diferencias

Cuando el inventario y una ficha no dicen lo mismo, es una pregunta como las demás. Lo que introdujo una persona se conserva hasta que usted decida otra cosa.

| Qué difiere | Sus respuestas |
|--------------|--------------|
| Una versión, un sistema operativo, un nombre, un número de serie, una dirección IP, un rack | **Tomar 13.2.9** corrige la ficha. **Conservar 13.2.1** la deja como está. Para un valor largo, los botones muestran **Tomar el inventario** y **Conservar**. |
| Un software que el inventario ya no lee en un servidor, o que ya no sigue | **Quitar** lo elimina del servidor en Kadratis. Vuelve si una importación lo lee de nuevo. **Conservar** lo deja. |
| Un software o un sistema operativo que alguien quitó de la ficha y que el inventario todavía lee | **Volver a poner** o **Dejar quitado**. |
| Un servidor que el inventario ya no lee | **Retirar la ficha** le da el ciclo de vida Retirado y no elimina nada. **Conservar** deja la ficha como está. |
| La aplicación del software no tiene despliegue en el entorno del servidor, o tiene varios | Elija el **Despliegue** y después **Confirmar**. O **Ignorar**. |
| Hay varias respuestas posibles, como dos números exactos que se contradicen, o el valor corresponde a otra fuente como Netbox | **Abrir la ficha** para resolverlo ahí, o **Conservar**. |

**¿En qué despliegue está este servidor?** El menú muestra los despliegues en servicio de la aplicación y después un despliegue nuevo para cada entorno que no tiene ninguno. **Otro despliegue…** crea uno junto a los demás, por ejemplo un segundo despliegue de producción para una empresa: indique su entorno, su nombre y sus empresas. Las empresas propuestas son las de la aplicación. Kadratis selecciona el único despliegue de la aplicación, o uno nuevo en el entorno del servidor. Cámbielo si hace falta. Cuando la aplicación tiene exactamente un despliegue en ese entorno, Kadratis no pregunta nada: la línea del software lo muestra en **Lo que va a cambiar**, y puede cambiarlo ahí. Si el despliegue elegido ya no está en servicio en el momento de la actualización, la pregunta vuelve. Cuando varios servidores plantean la misma pregunta para una aplicación, marque **También para los demás servidores en este caso** para responder una sola vez.

Cuando toma el inventario, la ficha cambia en la próxima actualización. Hasta entonces, la fila está en **Fichas actualizadas**. Una vez que ha tomado una versión, las próximas importaciones la mantienen al día.

Cuando conserva su ficha, la pregunta solo vuelve si el inventario o su ficha dice otra cosa.

### La comprobación de Kad { #kad }

Cuando su espacio de trabajo tiene el asistente, Kad recorre las preguntas después de cada importación. Esperan a que termine, y una línea indica cuántas quedan. **Ver las preguntas sin esperar** las muestra de inmediato.

Lo que Kad resuelve pasa a **Lo que va a cambiar** o a lo que se deja de lado, con la marca «Kad» y su motivo. No se escribe nada antes de **Actualizar Kadratis**, y usted puede corregir cualquiera de sus respuestas.

Elige entre las propuestas de una fila, o deja de lado un componente cuyo nombre dice lo que es, como un controlador, una actualización o una biblioteca. Comprueba cada elección dos veces. Cuando queda una duda, como otro editor o una máquina que puede ser de prueba, sugiere una respuesta: la pregunta se queda, con la marca «Kad» y su motivo. **Aceptar las 6 sugerencias de Kad** las acepta todas juntas. Sin sugerencia, la pregunta indica qué falta. También propone el tipo de un software, con su motivo.

Algunas decisiones son siempre de usted:

- crear un servidor cuando una ficha se le parece;
- un vínculo que podría fusionar dos servidores;
- un entorno de ejecución como Java, que tiene sus propias vulnerabilidades;
- lo que una persona ya ha decidido o retomado.

Si Kad se para antes de terminar, la página indica por qué, y **Dejar que Kad compruebe** lo pone de nuevo en marcha. Cuando ha alcanzado su límite del día, sigue por sí solo al día siguiente. Cuando se agotan los mensajes incluidos del mes, sigue en cuanto vuelve a haber mensajes. Con el modelo de IA incluido, sus comprobaciones usan los [mensajes incluidos](ai-models.md) del espacio de trabajo, compartidos con el asistente. Para que solo compruebe cuando usted lo pida, desactive **Kad comprueba cada importación** en la [Configuración del panorama IT](it-ops-settings.md#vulnerabilities). Una comprobación en curso que nadie ha pedido se detiene entonces.

El modelo de IA recibe el editor, el nombre, las versiones y los sistemas de un software, así como sus propuestas. Para un servidor, recibe el nombre completo de la máquina, dominio incluido, su sistema, y el nombre y el sistema de las fichas a las que puede corresponder. Nunca recibe una dirección ni un número de serie.

## Lo que va a cambiar

**Lo que va a cambiar** contiene todo lo que escribe la próxima actualización. Corrija una fila si hace falta:

- **Servidores nuevos**: cada uno tiene un tipo, un entorno y una ubicación, propuestos según el inventario, sus últimas elecciones y sus demás servidores. Una ubicación que cree aquí se escribe con el resto, cuando haga clic en **Actualizar Kadratis**. Cámbielos en la fila, o para todos los servidores nuevos en la fila **Para todos**. **Modificar** vincula el servidor con una ficha que ya tiene. **Ignorar** lo deja de lado, con su software.
- **Servidores que ya están en Kadratis**: la ficha reconocida para cada servidor, y por qué.
- **Fichas actualizadas**: un sistema operativo o un número exacto nuevo en un servidor que ya tiene, las diferencias en las que usted tomó el inventario, y las tecnologías y utilidades por completar.
- **Aplicaciones**, **Tecnologías** y **Utilidades**: en qué se convierte cada software, con los servidores donde está. Consulte [El tipo de cada software](#utilities). Una aplicación nueva muestra también los entornos de sus despliegues. Una aplicación que ya tiene muestra el despliegue al que van sus servidores nuevos: haga clic en él para elegir otro. **Otro despliegue…** permite también elegir cuáles de esos servidores van ahí.

Una tecnología o una utilidad introducida a mano sin identificador se completa en la próxima actualización, cuando Kadratis está seguro del producto: el mismo nombre, y ningún otro editor. La fila indica, por ejemplo, «Por completar: editor Grafana Labs, identificadores de Grafana». Su nombre se conserva, y los identificadores que usted quitó no vuelven. La actualización automática de GLPI no completa estas fichas.

**Modificar** corrige lo que Kadratis o Kad ha encontrado. **Deshacer** anula su propia respuesta.

Cuando modifica o ignora un software ya escrito en sus servidores, sus vínculos se quedan. Kadratis le pregunta entonces si hay que quitarlos.

### El tipo de cada software { #utilities }

Un software que crea la actualización tiene un menú para su tipo: **Aplicación nueva**, **Tecnología nueva** o **Utilidad nueva**. Kadratis propone uno. Cámbielo antes de actualizar, y la importación recuerda su elección.

Un software que se une a una de sus aplicaciones pasa a ser su [software seguido](applications.md#tracked-software). La actualización vincula el servidor con la aplicación y registra la versión. Necesita el permiso `applications:member`.

Después de **Quitar** en el software seguido de una aplicación, la importación continúa sus despliegues, y no le sigue ningún software hasta que alguien elige uno. Después de un cambio de software, la importación siguiente escribe las versiones en el nuevo.

Si no quiere registrar las utilidades, haga clic en **Dejar de registrar las utilidades** en el grupo **Utilidades**. Necesita el derecho de administrar la configuración del panorama IT (`settings:admin`), y el botón aparece cuando se siguen las vulnerabilidades. Las utilidades nuevas se dejan entonces de lado, en **Utilidades, que usted no registra**. Las que ya tiene siguen al día. **Retomar** registra una sola, y **Volver a registrar las utilidades** las recupera todas.

Después de la actualización, **Ver las utilidades** abre su lista. Consulte [Utilidades](utilities.md).

### Lo que se deja de lado

**Ver lo que se deja de lado (128)**, al final de la página, muestra lo que no se escribirá, agrupado por motivo. Kadratis deja de lado por sí solo los componentes del sistema, las aplicaciones incluidas en él, las actualizaciones, las bibliotecas, los paquetes habituales de las distribuciones de Linux y los equipos de usuario. Solo lee los equipos de usuario que ya tienen una ficha en sus activos.

**Equipos de usuario**: una máquina con Windows 10 u 11 es un equipo de usuario. La línea bajo el título los cuenta, por ejemplo «3 equipos Windows 11 apartados», con **Retomar**. Úselo cuando algunas de estas máquinas hacen de servidores: entonces se leen como las demás. Por encima de 200, su software llega con la lectura siguiente.

Lo que se deja de lado sigue así en las próximas importaciones, sea cual sea su versión, hasta que usted haga clic en **Retomar**. En una fila que Kadratis dejó de lado por sí solo, usted elige entonces qué es. Un componente que Kad dejó de lado se vuelve a examinar cuando una importación encuentra un producto que podría ser.

Las fichas que usted conservó como estaban también aparecen aquí. **Retomar** vuelve a plantear la pregunta.

## Actualizar Kadratis

**Actualizar Kadratis (42)** indica el número de filas listas. Un clic las escribe todas. Después, una línea indica lo que se ha hecho y cuántas preguntas quedan pendientes, y **Ver el detalle** abre el **Informe de la importación**. Cuando no hay nada que escribir, el botón no aparece.

Si el inventario ha cambiado mientras tanto, no se escribe nada. La página muestra la nueva lista: revísela y haga clic de nuevo.

Puede actualizar tantas veces como quiera. Después, la página [Vulnerabilidades](vulnerabilities.md) compara la versión exacta de cada servidor. Un servidor Linux que incluye todos sus paquetes se compara con los avisos de su distribución: consulte [Paquetes Linux](vulnerabilities.md#linux-packages).

Lo que un inventario aporta por primera vez no envía ningún correo. Una vulnerabilidad publicada más tarde se anuncia como de costumbre.

### Números exactos

Cuando una persona dejó vacío un número exacto, la actualización lo completa, y las siguientes lo mantienen al día. Nunca sobrescribe un número introducido por una persona.

Por ejemplo, usted introdujo Grafana 13.2 en un servidor, sin su número exacto, y el inventario lee 13.2.9. La fila indica «Número exacto por completar: 13.2.9».

- Solo se escribe el número. La versión, la nota y el autor del vínculo se conservan, y el historial del servidor indica qué importación completó el número.
- En cuanto usted cambia o vacía el número, es suyo. Una importación ya no lo escribe, y Kadratis le pregunta cuando lee otro.
- Cuando dos campos o dos inventarios dicen más o menos del mismo número, se conserva el más preciso. Una lectura posterior menos precisa no lo quita. Esto importa en Windows, donde la última parte es el nivel de parche: `10.0.20348.2402` se conserva cuando una lectura dice solo `10.0.20348`.
- Cuando un servidor Windows se lee con dos niveles de parche que se contradicen, como `10.0.20348.2402` y `10.0.20348.2966`, Kadratis no toma ninguno y le pide que introduzca el correcto en la ficha. Si usted ya introdujo uno de los dos, no pregunta nada.
- Cuando retoma el software o el servidor, un número completado por una importación se vacía de nuevo. Uno que usted introdujo se conserva.
- En un vínculo que usted introdujo, la actualización automática de GLPI espera a que usted mismo haya actualizado una vez. Después, mantiene el número al día por sí sola.

### Filas rechazadas

Una ficha puede rechazar un cambio, por ejemplo porque su ubicación se ha eliminado o porque su nombre ya está en uso. El resto se escribe igualmente. El informe nombra cada fila rechazada con el motivo, y la fila vuelve a ser una pregunta. Un sistema operativo rechazado se intenta de nuevo en la próxima actualización.

### Historial

El botón **Historial**, arriba a la derecha de la página para un archivo y para GLPI, muestra los archivos cargados, las lecturas de GLPI y los cambios aplicados, con la fecha y la persona. **Mostrar los detalles** abre el informe completo.

## La próxima importación

Entregue un nuevo archivo, o vuelva a leer GLPI, cuando quiera versiones al día. Solo lo nuevo requiere su atención:

- Un sistema operativo o un software actualizado que ya tiene pasa directamente a **Lo que va a cambiar**.
- Un software desaparecido, o una versión distinta de la que introdujo una persona, es una pregunta.
- Una tecnología que usted quitó de un servidor solo vuelve si responde **Volver a poner**.
- Lo que usted dejó de lado sigue así.

## GLPI

La vista **GLPI** lee el inventario que sus agentes de GLPI ya envían. No se escribe nada en GLPI.

### Activarlo

1. En **Administración > Integraciones**, conecte GLPI: su dirección y un token de usuario. Es la misma conexión que para los tickets, y el inventario se lee aunque la importación de tickets esté desactivada.
2. Active **Leer el inventario de software** y guarde.
3. En la importación del inventario, abra la vista **GLPI** y haga clic en **Leer ahora**. La línea bajo el título da la fecha de la lectura y lo que ha encontrado.

En Kadratis, la tarjeta de GLPI requiere el permiso `ai_settings:admin`, y sus dos opciones de inventario requieren `infrastructure:admin`.

En GLPI, la cuenta necesita el derecho de leer los ordenadores y el software, en todas las entidades. Cuando no ve todos los ordenadores, la página lo indica, y los servidores que no ve no se señalan como desaparecidos.

### Ubicaciones

GLPI da un lugar a cada ordenador, por ejemplo `Francia > Lyon > Sala 2`. Kadratis busca una de sus ubicaciones con el mismo nombre, empezando por el más preciso: `Sala 2`, luego `Lyon`, luego `Francia`.

- **El nombre se encuentra**: el servidor nuevo recibe esa ubicación.
- **El nombre no se encuentra**: Kadratis le hace una sola pregunta, sea cual sea el número de servidores en ese lugar. Elija una ubicación o cree una: se escribe con el resto cuando haga clic en **Actualizar Kadratis**. Una casilla da la misma respuesta a los demás lugares vecinos, por ejemplo a todas las salas de un edificio.
- **GLPI no da ningún lugar**: el servidor nuevo recibe la propuesta habitual, con la indicación **Sin lugar en GLPI**.

Para un servidor que ya tiene ficha, otra ubicación es una diferencia: se muestran los dos valores y nada cambia sin su respuesta. Una casilla da la misma respuesta a todos los servidores en el mismo caso.

Sus respuestas se guardan en **Panorama IT > Configuración**, en la pestaña **GLPI**, junto a **Netbox**. El botón **Correspondencias** de la vista **GLPI** la abre. La tabla muestra los lugares de GLPI, el número de servidores y la ubicación de cada uno. Cambie una fila cuando quiera: los servidores nuevos la siguen de inmediato, y las fichas que ya existen pasan a ser diferencias en la importación. Antes de la primera lectura, la pestaña ofrece **Leer ahora**.

En GLPI, la cuenta necesita el derecho de leer los lugares. Sin él, los servidores se leen sin lugar.

### Actualización automática

Active **Actualizar automáticamente** para que GLPI se lea cada 6 horas. Empieza después de una primera lectura iniciada por una persona. Los servidores ya escritos se mantienen al día: su sistema operativo y el software ya escrito en al menos un servidor. Cuando una aplicación se encuentra en otro de estos servidores, Kadratis pone ese servidor en el único despliegue de su entorno, o en el que usted eligió aquí. Los servidores nuevos, el software nuevo y las diferencias le esperan en la página, igual que un sistema operativo que todavía no está entre sus tecnologías.

### Cuando GLPI cambia

- **Un ordenador añadido de nuevo.** GLPI le da un número nuevo. Kadratis lo reconoce por su número de serie, o por su nombre cuando no tiene, y conserva su ficha. Los detalles del servidor muestran el cambio en **Decisiones**.
- **Otra dirección de GLPI.** Léala una vez usted mismo. Los servidores se reconocen de la misma manera. Los demás se leen como servidores nuevos, y Kadratis le pregunta por los que la nueva dirección no tiene. No se escribe nada automáticamente hasta que usted revise los servidores y los confirme aquí una vez, con **Actualizar Kadratis**, o con **Confirmar estos servidores** cuando no hay nada que escribir.
- **Una lectura que falla.** Sus fichas se quedan como están. Una lectura admite como máximo 20 minutos, 200 MB y 300.000 filas por tabla de GLPI (los equipos de usuario y su software también cuentan).

### GLPI y Netbox juntos

Cada uno aporta lo que mejor conoce:

| Información | Netbox y GLPI conocen el servidor | Solo GLPI lo conoce |
|-------------|--------------------------------------|---------------------|
| Nombre, tipo, ubicación, rack, número de serie, dirección IP | Netbox | GLPI rellena lo que está vacío (nombre de host, número de serie, dirección IP, rack). Otra ubicación es una diferencia. |
| Sistema operativo y su versión | GLPI | GLPI |
| Software | GLPI | GLPI |
| Lo que ha introducido una persona | Se conserva (la actualización completa un número exacto vacío) | Se conserva (la actualización completa un número exacto vacío) |

- Un servidor que Netbox no tiene muestra **Netbox no lo conoce.**
- Cuando un servidor desaparece de uno de los dos, Kadratis le pregunta por él. Puede retirar su ficha cuando el otro tampoco lo vea.
- Cuando GLPI se desconecta, se desactiva la lectura de su inventario o ninguna lectura ha tenido éxito en siete días, Netbox vuelve a dar el sistema operativo en su próxima sincronización.

## Netbox

La vista **Netbox** contiene los equipos y las máquinas virtuales de su Netbox. Funciona de la misma manera, con algunas diferencias:

- **Volver a leer Netbox** actualiza la página. **Correspondencias** abre la configuración que indica qué roles y qué sitios se importan.
- **Ignorar** y **Conservar** se guardan de inmediato: no cambian ningún activo. Vincular, crear y retirar esperan a **Actualizar Kadratis**, en la pestaña abierta del navegador. Si cierra la pestaña, se pierden.
- Un inventario grande se trata por partes de 500 objetos. La parte siguiente aparece después de la actualización.
- Cuando la sincronización automática está activada, la ejecución horaria escribe lo que no plantea ninguna duda. El resto le espera aquí.

Las reglas de correspondencia y los campos que rellena Netbox están en [Sincronización con Netbox](netbox.md).
