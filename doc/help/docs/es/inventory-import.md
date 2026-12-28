# Importación del inventario

La importación del inventario lleva a sus fichas el software de sus servidores, con las versiones exactas. Sus vulnerabilidades se comparan entonces con lo que de verdad se ejecuta en cada servidor: un fallo ya corregido en un servidor deja de contar en él.

El inventario viene de un archivo, de GLPI o de Netbox. Kadratis reconoce por sí solo la mayor parte del software y le pregunta por el resto. Cada pregunta llega una sola vez: su respuesta se conserva para las próximas importaciones y las próximas versiones.

Nada de lo que hace en esta página cambia sus servidores, tecnologías o aplicaciones antes de pulsar **Aplicar**. Hay tres excepciones: **Actualizar**, en **Diferencias**, que primero le muestra qué va a cambiar, **Retirar ya**, en un objeto de Netbox, y la actualización automática de GLPI o de Netbox, una vez que usted la activa.

## Dónde encontrarla

- Ruta: **Panorama IT > Importación del inventario**, en el grupo **Infraestructura**, debajo de **Activos**
- Dirección: `/it/inventory`
- Permiso: `infrastructure:admin`, para ver la página y para todo lo que permite. Para vincular software a una de sus aplicaciones, también necesita `applications:member`.

Una aplicación que no puede leer aparece como «Una aplicación que no puede ver». De esa fila se ocupa alguien que pueda verla.

## Las fuentes

- **Archivo**: un archivo CSV o Excel, exportado de cualquier herramienta de inventario o rellenado a mano. Indica los servidores y su software.
- **GLPI**: los ordenadores de un GLPI conectado y su software, leídos directamente. Vea [GLPI](#glpi) más abajo.
- **Netbox**: los equipos y las máquinas virtuales de un Netbox conectado. Vea [Netbox](#netbox) más abajo.

Cuando GLPI o Netbox está conectado, una opción en la parte superior de la página permite pasar de una fuente a otra. Cada vista tiene sus propias listas, y **Aplicar** escribe lo que muestra la vista. La línea bajo el título da la fecha de la última lectura, con el número de servidores y de instalaciones.

## Cargar un archivo

1. Haga clic en **Cargar un archivo**.
2. Haga clic en **Descargar plantilla** para obtener un archivo vacío con los títulos de columna correctos y rellénelo.
3. Suelte su archivo en la ventana. **Verificación previa** lo lee e indica lo que encuentra, sin cargar nada.
4. Cárguelo. Las listas de la página se rellenan.

Un archivo contiene como máximo 20 MB y 200.000 filas. Cuando una fila tiene un error, no se carga nada y la ventana indica la fila. Divida un archivo más grande en varios y deje **El archivo incluye todos los servidores** sin marcar en cada uno.

### Columnas

Escriba una fila por software y servidor. Solo la columna **Servidor** es obligatoria. Una fila sin software añade únicamente el servidor.

| Columna | Qué introducir |
|--------|---------------|
| **Servidor** | El nombre del servidor. |
| **ID del servidor** | Su identificador en su herramienta de inventario. Permite reconocer el servidor de un archivo a otro, incluso si cambia de nombre. |
| **Nombre completo (FQDN)** | Por ejemplo, `srv-app-01.example.com`. Permite reconocer el servidor cuando no hay identificador. |
| **Número de serie** | La forma más segura de encontrar el servidor entre sus activos. |
| **Tipo de máquina** | Por ejemplo, `servidor` o `portátil`. Distingue los equipos de usuario. |
| **Sistema operativo**, **Versión del sistema**, **Compilación del sistema** | El sistema operativo del servidor, con su número exacto. En Linux, la compilación es el kernel en ejecución, tal como lo da `uname -r`. |
| **Editor**, **Software (nombre)**, **Versión** | Lo que está instalado, tal como lo escribe su herramienta. Indique el número de versión completo: con él se comparan las vulnerabilidades. Un texto como `latest` o `installed` no es un número de versión: vea [Versiones sin número](#versiones-sin-numero). |
| **Formato del paquete** | Para un paquete de Linux: `deb`, `rpm` o `apk`. Con él, y si el archivo contiene todos los paquetes del servidor, los [paquetes Linux](vulnerabilities.md#linux-packages) se examinan uno por uno. |
| **Componente** | `sistema`, `integrada` o `actualización` para una parte del sistema operativo. Deje la celda vacía para un programa. |

Los títulos se aceptan en inglés, francés, alemán y español, con o sin mayúsculas, acentos y espacios. Lo que describe el servidor puede figurar en cualquiera de sus filas.

Puede cargar la exportación de otra herramienta tal como está. Solo su columna de nombres de servidores debe titularse **Servidor**. Las columnas que Kadratis no conoce se dejan fuera, y la verificación las nombra. Cuando dos columnas tienen el mismo título, se lee la primera.

### Versiones sin número

Una herramienta escribe a veces una palabra como `latest` o `installed` en lugar de un número. Kadratis no crea ninguna versión para ello, y la fila lo indica antes de **Aplicar**: «latest: no es un número de versión, se ignora». `n/a`, `unknown`, `none` y similares cuentan como una celda vacía, y la fila no muestra ninguna versión.

En ambos casos, la versión y el número exacto que ya están en la ficha se conservan. Un servidor que no tenía el software lo recibe con una versión desconocida.

Cuando una versión de su tecnología tiene un nombre sin cifras, como `XP`, se reconoce por ese nombre. Un servidor cuya ficha ya tiene un número de versión conserva ese número.

### Los servidores que faltan en el archivo

Marque **Señalar los servidores que faltan en este archivo** cuando el archivo cubra todo su parque. Un servidor ya leído que no esté en él aparece entonces en **Diferencias**, como **Servidor que ya no se lee**. Deje la casilla vacía para un archivo parcial: los servidores que no menciona se quedan como están.

La importación no elimina nada, esté o no marcada la casilla. Un servidor desaparecido conserva su ficha hasta que usted mismo la modifique.

La casilla solo se refiere a los servidores. Para un servidor presente en el archivo, sus filas indican siempre todo su software: lo que un nuevo archivo ya no indica para él aparece en **Diferencias**.

## Las listas

### Por decidir

**Por decidir** contiene aquello de lo que Kadratis no está seguro. Primero van los servidores y después el software, empezando por el más vulnerable. Cada fila muestra lo que ha visto la fuente, una propuesta y el motivo de la pregunta, por ejemplo «Mismo nombre, otro editor.» o «Ninguna ficha con este nombre.»

Haga clic en el nombre de una fila para ver sus servidores, sus versiones y las decisiones ya tomadas.

### Listo

**Listo** contiene lo que escribirá el próximo **Aplicar**: lo que Kadratis ha reconocido con certeza y lo que usted ha aceptado. Todavía puede cambiarlo todo.

### Servidores por actualizar

En **Listo**, **Servidores por actualizar** enumera los servidores que ya tienen una ficha y cuyo sistema operativo es nuevo o ha cambiado, aunque solo sea su número exacto. Cada fila indica lo que contiene la ficha y lo que escribirá **Aplicar**. Un sistema operativo introducido por una persona se queda como está: si es distinto, aparece en **Diferencias**.

### En espera de un servidor

En **Listo**, **En espera de un servidor** enumera el software que Kadratis ha reconocido en servidores aún por decidir. El número de la pestaña **Listo** lo incluye. **Aplicar** no escribe nada para él, y su propio número lo deja fuera. Un enlace lleva a los servidores por decidir.

### Descartado

**Descartado** contiene lo que no se escribirá, agrupado por motivo. Haga clic en un grupo para abrirlo. Kadratis descarta por sí solo los componentes del sistema, las aplicaciones incluidas en él, las actualizaciones, las bibliotecas, los paquetes habituales de las distribuciones de Linux y los equipos de usuario.

Lo descartado sigue descartado en las próximas importaciones, sea cual sea su versión, hasta que usted lo retome. Un componente descartado por Kad es la excepción: consulte [La comprobación de Kad](#kad).

### Diferencias

**Diferencias** aparece cuando el inventario y sus fichas no dicen lo mismo. **Aplicar** no cambia nada de ello: lo que introdujo una persona se conserva hasta que usted decida otra cosa.

Cuando el inventario tiene razón, haga clic en **Actualizar** en la fila, o marque varias filas y haga clic en **Actualizar** encima de la lista. La ventana **Qué va a cambiar** muestra lo que se escribirá. Haga clic en **Actualizar** en la ventana para confirmar.

El efecto de **Actualizar** depende de la diferencia:

- **Otra versión**: el servidor toma la versión del inventario. Las próximas importaciones la mantienen después al día.
- **Otro sistema operativo**, **Otro nombre**, **Otro número de serie**, **Otra dirección IP**, **Otro rack**: la ficha toma el valor del inventario.
- **Ya no se lee**, **Ya no se actualiza**: el software se quita del servidor en Kadratis. Vuelve si una importación lo lee de nuevo.
- **Vínculo eliminado por una persona**, **Sistema eliminado por una persona**: se restablece.
- **Ningún despliegue para este servidor**: se crea el despliegue y se vincula el servidor con él.

Una fila sin **Actualizar** se resuelve en la propia ficha: abra el servidor, la tecnología o la aplicación desde la fila. Es el caso cuando hay varias respuestas posibles, cuando un servidor ya no se lee, y para los campos que Netbox completa.

La lista se vuelve a leer en cada importación y en cada cambio de una ficha. No guarda las diferencias pasadas: una fila desaparece por sí sola cuando la ficha y el inventario coinciden, y una diferencia que usted deja como está sigue ahí, con su fecha.

Un número exacto que se dejó vacío en la ficha está en **Listo**: vea [Números exactos](#numeros-exactos).

| Diferencia | Qué significa |
|------------|---------------|
| **Otra versión** | Un vínculo introducido por una persona, o escrito por otra fuente, indica otra versión u otro número exacto. |
| **Varios números exactos leídos** | Un vínculo tiene la versión correcta sin su número exacto, y el inventario lee varios para él en el mismo servidor. La fila los da y no se escribe ninguno: introduzca el correcto en el servidor. |
| **Otro sistema operativo** | La ficha del servidor indica otro sistema operativo, o una persona introdujo otro número exacto para él. |
| **Ya no se lee** | El inventario había escrito este vínculo y ya no ve el software, o esa versión del software, en el servidor. La fecha indica desde cuándo falta el software. |
| **Ya no se actualiza** | El inventario había escrito este vínculo y después alguien retomó el software o el servidor, lo descartó o eligió otra cosa. El vínculo se queda como estaba en la ficha, y las importaciones ya no lo cambian. |
| **Vínculo eliminado por una persona** | Alguien quitó la tecnología del servidor y el inventario la sigue viendo. |
| **Sistema eliminado por una persona** | Lo mismo, para el sistema operativo. |
| **Servidor que ya no se lee** | GLPI, o un archivo cargado con **Señalar los servidores que faltan en este archivo**, ya no menciona este. **Sigue en Netbox** significa que Netbox todavía lo tiene. |
| **Netbox indica otro sistema operativo** | GLPI y Netbox no dicen lo mismo. Se conserva el sistema operativo leído por GLPI. |
| **Otro nombre**, **Otro número de serie**, **Otra dirección IP**, **Otro rack** | GLPI indica un valor distinto del de la ficha. La página del servidor también muestra los dos valores. |
| **Ningún despliegue para este servidor** | El software es una de sus aplicaciones y no tiene despliegue en el entorno del servidor. |
| **Varios despliegues posibles** | La aplicación tiene varios despliegues en ese entorno. Elija uno en la aplicación. |

## Decidir

| Acción | Tecla | Qué hace |
|---------|-----|--------------|
| **Aceptar** | `A` | Toma la propuesta mostrada. |
| **Elegir otra cosa** | `C` | Abre las demás propuestas y una búsqueda en sus tecnologías, sus aplicaciones, el catálogo y los nombres de CVE.org. También puede crear una tecnología nueva o una [aplicación nueva](#new-application). |
| **Descartar** | `E` | Deja la fila fuera, ahora y en las próximas importaciones. |
| **Deshacer** | `Z` | Revierte la última decisión y después la anterior. |
| **Retomar** | | Anula una decisión en **Listo** o **Descartado**. La fila vuelve a lo que Kadratis había encontrado. En una fila descartada por Kadratis, usted elige qué es. |

Las flechas arriba y abajo pasan de una fila a otra. Marque varias filas para aceptarlas, descartarlas o vincularlas juntas a una misma tecnología.

Retomar, descartar o cambiar una fila ya aplicada no quita ningún vínculo de sus fichas. Los vínculos que había escrito se quedan como están, el mensaje indica cuántos son, y aparecen en **Diferencias** como **Ya no se actualiza**. Elija de nuevo la misma tecnología, y el próximo **Aplicar** los actualiza como antes. Solo se vacía de nuevo un número exacto que una importación había completado en un vínculo introducido por una persona.

Sus decisiones se guardan a medida que las toma. Puede salir de la página y volver más tarde. **Deshacer** funciona hasta que aplica, carga un archivo o sale de la página. Después, use **Retomar**.

### Aplicación nueva { #new-application }

Algunos programas son una de sus aplicaciones: un programa escrito para usted, o un servicio con sus propios responsables. Cuando todavía no tiene ficha, elija **Aplicación nueva** en la ventana que se abre con **Elegir** o **Elegir otra cosa**.

Para darle un nombre distinto del programa, escriba primero ese nombre en la búsqueda. La fila pasa a **Listo**, como sus demás decisiones. **Aplicar** crea después la aplicación, con un despliegue en el entorno de cada servidor que tiene el programa, y vincula los servidores con ella. Necesita el permiso `applications:member`.

**Tecnología nueva** sirve para un programa que usted sigue por sus versiones y sus vulnerabilidades. También se crea al **Aplicar**.

### La comprobación de Kad { #kad }

Cuando su espacio de trabajo tiene el asistente, Kad recorre **Por decidir** después de cada importación. Mientras tanto puede seguir trabajando: un aviso encima de las listas indica cuántas filas quedan y, cuando Kad ha terminado, lo que ha hecho. Lo que resuelve pasa a **Listo** o a **Descartado**, con la indicación «Kad» y su motivo. No se escribe nada en una ficha antes de **Aplicar**, y **Retomar** anula cualquiera de sus decisiones.

Kad elige entre las propuestas de una fila, o descarta un componente cuyo nombre dice lo que es, como un controlador, una actualización o una biblioteca. Comprueba cada elección dos veces. Cuando no puede resolver una fila, se la deja a usted e indica qué falta.

Cuando tiene una respuesta pero queda una duda, como otro editor o una máquina que puede ser de prueba, la sugiere. La fila se queda en **Por decidir**, con su sugerencia en primer lugar y un motivo que empieza por «Sugerido, por confirmar». **Aceptar** toma la sugerencia, como decisión de usted. Cuando sugiere descartar un software, la propuesta muestra **Descartar**, y **Aceptar** lo descarta. Marque **Solo las sugerencias de Kad** para verlas juntas, seleccione después las que le convengan y acéptelas de una vez. Una sugerencia desaparece cuando una importación posterior cambia lo que la fila puede ser.

Algunas decisiones son siempre de usted:

- crear un servidor;
- un vínculo que podría fusionar dos servidores;
- un entorno de ejecución como Java, que tiene sus propias vulnerabilidades;
- lo que una persona ya ha decidido o retomado.

Un componente que Kad ha descartado se vuelve a examinar cuando una importación encuentra un producto que podría ser.

En **Listo**, marque **Solo las decisiones de Kad** para revisar sus elecciones.

Si Kad se para antes de terminar, la página indica por qué, y **Dejar que Kad compruebe** lo pone de nuevo en marcha. Cuando ha alcanzado su límite del día, sigue por sí solo al día siguiente; cuando se agotan los mensajes incluidos del mes, sigue cuando vuelve a haber mensajes. Con el modelo de IA incluido, sus comprobaciones usan los [mensajes incluidos](ai-models.md) del espacio de trabajo, compartidos con el asistente. Para que solo compruebe cuando usted lo pida, desactive **Kad comprueba cada importación** en la [Configuración del panorama IT](it-ops-settings.md#vulnerabilities). Una comprobación en curso que nadie ha pedido se detiene entonces.

El modelo de IA recibe el editor, el nombre, las versiones y los sistemas de un software, así como sus propuestas. Para un servidor, recibe el nombre completo de la máquina, dominio incluido, su sistema, y el nombre y el sistema de las fichas a las que puede corresponder. Nunca recibe una dirección ni un número de serie.

### Servidores

Kadratis busca cada servidor entre sus activos por el número de serie, después por el nombre completo y después por el nombre. Si encuentra uno sin contradicción, el servidor está listo. En caso de duda, como otro número de serie o una ficha retirada, le pregunta.

Un servidor solo se crea si usted lo pide. Acepte un servidor que no tenga ficha e indique su tipo, su entorno y su ubicación. Si acepta varios, la respuesta vale para todos.

### Equipos de usuario

Los equipos de usuario no se importan. Solo se leen los que ya tienen una ficha en sus activos. Los demás están en **Descartado**, en el grupo **Equipos de usuario**.

## La columna Vulnerabilidades

La columna **Vulnerabilidades** le ayuda a empezar por lo más importante. Cuenta las vulnerabilidades publicadas para el producto, sea cual sea la versión, e indica cuántas se sabe que se explotan. Después de **Aplicar**, la página [Vulnerabilidades](vulnerabilities.md) compara la versión exacta de cada servidor y conserva las que le afectan.

- **Por confirmar**: el software es un paquete de una distribución de Linux. La distribución añade correcciones a sus paquetes sin cambiar el número del editor, así que la versión por sí sola no resuelve la cuestión. Después de **Aplicar**, un servidor que incluye todos sus paquetes se compara con los avisos de la propia distribución: consulte [Paquetes Linux](vulnerabilities.md#linux-packages).
- **Sin contar**: todavía no hay ningún producto para el que contarlas.

La columna aparece cuando su espacio de trabajo sigue la lista CVE.org.

Lo que un inventario aporta por primera vez no envía ningún correo. Una vulnerabilidad publicada más tarde se anuncia como de costumbre.

## Aplicar

1. Haga clic en **Aplicar**. La ventana **Qué va a cambiar** enumera los servidores, las tecnologías, las versiones, los vínculos y los sistemas operativos que se van a escribir, con sus nombres. Cada línea muestra los primeros nombres, hasta cien si lo pide, y el total. Todavía no se ha escrito nada.
2. Haga clic en **Aplicar** en la ventana para escribirlos.
3. El **Informe de la importación** indica lo que se ha escrito.

Si el inventario ha cambiado mientras leía, no se escribe nada: la ventana muestra la nueva lista y usted confirma de nuevo.

Lo que aún espera una decisión se deja para la próxima vez. Puede aplicar tantas veces como quiera.

### Números exactos

Cuando una persona dejó vacío un número exacto, una importación lo completa una vez que usted hace clic en **Aplicar**, y lo mantiene al día en las próximas importaciones. Nunca sobrescribe un número introducido por una persona.

Por ejemplo, usted introdujo Grafana 13.2 en un servidor, sin su número exacto, y el inventario lee 13.2.9. La fila está en **Listo** e indica «Número exacto por completar: 13.2.9». Para un sistema operativo, está en **Servidores por actualizar**. Puede descartarla como cualquier otra fila.

- **Aplicar** escribe el número y nada más. La versión, la nota y el autor del vínculo se conservan, y el historial del servidor indica qué importación completó el número.
- Las próximas importaciones mantienen el número al día, a través de **Listo** y **Aplicar**. Nunca quitan el vínculo ni cambian su versión.
- En cuanto usted cambia o vacía el número, es suyo. Una importación ya no lo escribe, y otro número leído aparece en **Diferencias**.
- Cuando retoma el software o el servidor, un número completado por una importación se vacía de nuevo. Uno que usted introdujo se conserva.
- La actualización automática de GLPI espera su primer **Aplicar** en un vínculo que usted introdujo. Después, mantiene el número al día por sí sola.

### Filas rechazadas

Una ficha puede rechazar un cambio, por ejemplo porque su ubicación se ha eliminado o porque su nombre ya está en uso. El resto se escribe igualmente. El informe nombra cada fila rechazada con el motivo, y la fila vuelve a **Por decidir**. Un sistema operativo rechazado se intenta de nuevo en el próximo **Aplicar**.

### Historial

El botón **Historial**, arriba a la derecha de la página, muestra los archivos cargados, las lecturas de GLPI y los cambios aplicados, con la fecha y la persona. Cada entrada indica qué ha cambiado, por ejemplo los vínculos creados o actualizados, o que no ha cambiado nada. **Mostrar los detalles** abre el informe completo.

## La próxima importación

Cargue un nuevo archivo, o vuelva a leer GLPI, cuando quiera versiones al día. Solo lo nuevo requiere su atención.

- **Sistema operativo actualizado**: el servidor aparece en **Listo**, dentro de **Servidores por actualizar**, y **Aplicar** escribe la nueva versión.
- **Software actualizado**: pasa a **Listo**, y **Aplicar** escribe la nueva versión en el servidor.
- **Software desaparecido**: el vínculo se queda en la ficha y aparece en **Diferencias**. **Actualizar** lo quita.
- **Vínculos introducidos por una persona**: una importación solo completa su [número exacto](#numeros-exactos) cuando está vacío, una vez que usted lo aplica. Si la versión es distinta, aparece en **Diferencias**, donde **Actualizar** toma la versión del inventario.
- **Tecnologías que usted quitó de un servidor**: no vuelven a ese servidor, salvo si usted hace clic en **Actualizar** en **Diferencias**.
- **Lo que usted descartó**: sigue descartado.

## GLPI

La vista **GLPI** lee el inventario que sus agentes de GLPI ya envían. No se escribe nada en GLPI.

### Activarlo

1. En **Administración > Integraciones**, conecte GLPI: su dirección y un token de usuario. Es la misma conexión que para los tickets, y el inventario se lee aunque la importación de tickets esté desactivada.
2. Active **Leer el inventario de software** y guarde.
3. En la importación del inventario, abra la vista **GLPI** y haga clic en **Leer ahora**. La línea bajo el título da la fecha de la lectura y lo que ha encontrado.

En Kadratis, la tarjeta de GLPI requiere el permiso `ai_settings:admin`, y sus dos opciones de inventario requieren `infrastructure:admin`.

En GLPI, la cuenta necesita el derecho de leer los ordenadores y el software, en todas las entidades. Cuando no ve todos los ordenadores, la página lo indica, y los servidores que no ve no se señalan como desaparecidos.

### Actualización automática

Active **Actualizar automáticamente** para que GLPI se lea cada 6 horas. Empieza después de una primera lectura iniciada por una persona. Los servidores que usted ya ha aplicado se mantienen al día: su sistema operativo y el software que ya ha aplicado en al menos un servidor. Los servidores nuevos y el software nuevo le esperan en las listas, igual que un sistema operativo que todavía no está entre sus tecnologías.

### Cuando GLPI cambia

- **Un ordenador añadido de nuevo.** GLPI le da un número nuevo. Kadratis lo reconoce por su número de serie, o por su nombre cuando no tiene, y conserva su ficha. Los detalles del servidor muestran el cambio en **Decisiones**.
- **Otra dirección de GLPI.** Léala una vez usted mismo. Los servidores se reconocen de la misma manera. Los demás se leen como servidores nuevos, y los que la nueva dirección no tiene aparecen en **Diferencias**. La actualización automática espera hasta que usted revise los servidores y haga clic en **Aplicar**.
- **Una lectura que falla.** Sus fichas se quedan como están. Una lectura admite como máximo 20 minutos, 200 MB y 300.000 filas por tabla de GLPI (los equipos de usuario y su software también cuentan).

### GLPI y Netbox juntos

Cada uno aporta lo que mejor conoce:

| Información | Netbox y GLPI conocen el servidor | Solo GLPI lo conoce |
|-------------|--------------------------------------|---------------------|
| Nombre, tipo, ubicación, rack, número de serie, dirección IP | Netbox | GLPI rellena lo que está vacío (nombre de host, número de serie, dirección IP, rack) |
| Sistema operativo y su versión | GLPI | GLPI |
| Software | GLPI | GLPI |
| Lo que ha introducido una persona | Se conserva (GLPI completa un número exacto vacío, con **Aplicar**) | Se conserva (GLPI completa un número exacto vacío, con **Aplicar**) |

- Un servidor que Netbox no tiene muestra **Netbox no lo conoce.**
- Cuando un servidor desaparece de uno de los dos, se señala. Puede retirarlo cuando el otro tampoco lo vea.
- Cuando GLPI se desconecta, se desactiva la lectura de su inventario o ninguna lectura ha tenido éxito en siete días, Netbox vuelve a dar el sistema operativo en su próxima sincronización.

## Netbox

La vista **Netbox** contiene los equipos y las máquinas virtuales de su Netbox. Funciona de la misma manera, con algunas diferencias:

- **Vinculado** sustituye a **Diferencias**: enumera los objetos ya unidos a un activo.
- **Volver a leer Netbox** actualiza las listas. **Correspondencias** abre la configuración que indica qué roles y qué sitios se importan.
- Sus decisiones se conservan en la pestaña abierta del navegador hasta que aplica. Si cierra la pestaña, se pierden.
- **Retirar ya** marca como retirado un activo que ya no está en Netbox. Le pide confirmación y lo escribe de inmediato, sin esperar a **Aplicar**.
- Cuando la sincronización automática está activada, la ejecución horaria aplica lo que no plantea ninguna duda. Lo que requiere una decisión le espera aquí.

Las reglas de correspondencia y los campos que rellena Netbox están en [Sincronización con Netbox](netbox.md).
