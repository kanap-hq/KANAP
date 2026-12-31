# Vulnerabilidades

La página Vulnerabilidades muestra las vulnerabilidades publicadas (CVE) que afectan a las versiones de su software en uso, y lo que alcanzan: los servidores que llevan una versión afectada y las aplicaciones que la usan. Dice qué actualizar primero. Usted revisa cada vulnerabilidad y anota lo que hizo al respecto. Este software son sus [tecnologías](technologies.md), sus [utilidades](utilities.md) y el [software seguido](applications.md#tracked-software) de sus aplicaciones.

Ábrala desde **Panorama IT > Vulnerabilidades**, en el grupo **Seguridad y riesgos**. Necesita `infrastructure:reader` para consultarla e `infrastructure:member` para cambiar un estado. Los recuentos y las listas de aplicaciones solo aparecen si también puede leer las aplicaciones.

## Disponibilidad

Las vulnerabilidades se siguen por defecto en la nube. En una instalación local están desactivadas hasta que su administrador las activa en [Fuentes externas](external-feeds.md), y el servidor debe entonces alcanzar la NVD (la base de datos nacional de vulnerabilidades de Estados Unidos) y la lista CVE.org, o una réplica de cada una. El mismo interruptor lee también tres fuentes de explotación, o una réplica de cada una: el catálogo de la CISA, la base europea de vulnerabilidades de la ENISA y las puntuaciones EPSS del día. Las correcciones anunciadas por los editores, un archivo público firmado por Kadratis, tienen su propio interruptor (consulte [Fuentes externas](external-feeds.md#vendor-fixes)). Mientras están desactivadas, Kadratis no muestra nada de ello: ni página, ni columna en las listas de tecnologías, activos y aplicaciones, ni pestaña, sección o insignia en una ficha, ni mosaico en el panel de control, ni ajuste de notificación, ni correo. Kad tampoco responde sobre vulnerabilidades.

## Cómo las encuentra Kadratis { #como-las-encuentra-kanap }

Kadratis lee tres fuentes cada 6 horas y las compara con sus tecnologías:

- **La NVD**: las vulnerabilidades analizadas por la base de datos nacional de vulnerabilidades de Estados Unidos. La NVD no analiza todas las vulnerabilidades. Muchas se quedan mucho tiempo sin identificador de producto, y algunas no lo reciben nunca.
- **La lista CVE.org**: las fichas que los editores redactan ellos mismos para sus propios productos. Una vulnerabilidad que su editor ha publicado aparece aunque la NVD no la haya analizado.
- **Las correcciones anunciadas por los editores (Kadratis)**: la NVD y CVE.org no siempre dicen qué versión corrige una vulnerabilidad. El editor lo dice a menudo en sus notas de versión. Un archivo público firmado por Kadratis reúne esas correcciones, con la página y el pasaje que las anuncian. Cubre solo algunos productos, y sirve para las tecnologías que proceden del catálogo. Una entrada ausente no dice nada: su versión puede estar afectada o no.

Las fichas de CVE.org se utilizan según las [condiciones de uso del programa CVE](https://www.cve.org/Legal/TermsOfUse).

Cada tecnología se compara así:

- **Productos**: una tecnología se compara por sus identificadores de producto CPE y sus nombres CVE.org (consulte [Tecnologías](technologies.md#vulnerability-identifiers)). Los identificadores CPE también sirven para las fichas CVE.org que los llevan, como las de Red Hat. Para una tecnología sin ninguno de los dos no se busca nada: la lista de tecnologías muestra **Sin identificador**. Los sistemas operativos del catálogo también tienen identificadores CPE. Red Hat Enterprise Linux recibe también las vulnerabilidades que Red Hat clasifica bajo sus flujos de aplicaciones (AppStream). Las tecnologías retiradas quedan fuera.
- **Nombres CVE.org**: los nombres de editor y de producto tal como el editor los escribe en sus fichas, por ejemplo el editor `SAP_SE` y el producto `SAP HANA Database`. La comparación ignora mayúsculas, minúsculas y puntuación, y por lo demás exige el nombre exacto. Un nombre parecido no coincide, así que cada variante de un producto se declara por separado. Con SQL Server es más sencillo: el nombre de una actualización acumulativa vale por los de todas las actualizaciones de la misma versión. Un nombre puede llevar una versión: entonces solo vale para las versiones de la tecnología cuya etiqueta empieza por esa versión, por ejemplo `2019` para `Windows Server 2019`. Cuando una etiqueta empieza por varias de ellas, solo cuenta la más larga: `2012 R2` lleva `2012` y `2012 R2`, y solo recibe el nombre de `2012 R2`.
- **Versiones**: solo cuentan las versiones en uso: instaladas en un servidor en servicio, o usadas por una aplicación en servicio. Las vulnerabilidades publicadas de las demás versiones aparecen solo en la tecnología, a título informativo (consulte [Tecnologías](technologies.md#vulnerabilities)).
- **Números de versión**: las versiones se comparan por sus números, parte por parte. `2016 SP3` cuenta como 2016 y `19c` como 19. Cuando el editor también numera una compilación, un parche o una corrección, ese número se compara a su vez: `14.1-73.56` va antes que `14.1-73.57`. Una versión de menos de tres números vale por toda su rama: `9.0` abarca todas las `9.0.x`. Una versión que Kadratis no puede comparar, como una etiqueta sin número, cuenta como afectada.
- **Versiones de las fichas del editor**: las mismas reglas se aplican a las versiones que lista una ficha CVE.org. Una versión que Kadratis no puede comparar con las del editor cuenta como afectada, y su columna **Coincidencia** indica **Por confirmar**. Ocurre cuando su versión lleva el nombre de un año y el editor numera sus componentes, por ejemplo `2021` frente a `106`. Compruebe entonces en la ficha del editor si su versión está afectada.
- **Solo distribuciones Linux**: a veces la NVD da una vulnerabilidad de un software solo para algunas distribuciones Linux, sin decir qué versiones están afectadas. En ese caso, el fallo puede estar solo en los paquetes de esas distribuciones. Cuando la descripción de la vulnerabilidad lo dice, un servidor del que se sabe que ejecuta otra distribución, o una versión más reciente que las nombradas, no está afectado. Debian y Ubuntu cuentan como una misma familia, al igual que Red Hat Enterprise Linux y sus derivadas. En los demás casos, la fila queda **Por confirmar**, y el panel lateral las nombra, por ejemplo «Por confirmar desde el 27 dic 26: la NVD la limita a Debian 9, 10, 11 · Ubuntu 20.04, 21.10». Cuando otra fuente da las versiones, decide esa fuente.
- **Solo Windows**: algunas vulnerabilidades de un software existen únicamente en Windows, como CVE-2022-3734 en Redis. Cuando lo dicen tanto la NVD como la descripción de la vulnerabilidad, un servidor que se sabe que ejecuta otro sistema no está afectado.
- **Java y los demás productos de Oracle**: para cada rama, los avisos de Oracle solo citan la última versión con soporte, por ejemplo `21.0.12.1` para Java 21. Un Java más antiguo de la misma rama cuenta como afectado, sea cual sea su editor: Oracle, Eclipse Temurin, Amazon Corretto y otros. `8u402` y `1.8.0_402` se leen como el mismo número. Para los demás productos de Oracle, como WebLogic Server o VirtualBox, una versión más antigua de la misma rama queda **Por confirmar**: compruebe el aviso de Oracle. Una versión más reciente no está afectada.
- **Sistemas operativos**: Red Hat Enterprise Linux, Debian, Oracle Linux, AlmaLinux, Rocky Linux, SUSE Linux Enterprise Server y CentOS se comparan por su versión principal, y Ubuntu por su año y mes, tal como los publica la NVD: `9.4` recibe las vulnerabilidades de `9`, y `22.04.3 LTS` las de `22.04`. IBM AIX, IBM i y Oracle Solaris se comparan por sus dos primeros números: `7.3.2` recibe las vulnerabilidades de `7.3`. Sin [versión exacta](#exact-version), Windows Server se compara solo por su año: una versión `2019` está afectada por todas las vulnerabilidades de Windows Server 2019, incluidas las que una actualización ya corrigió. Con ella, por ejemplo `10.0.17763.5329`, Kadratis tiene en cuenta las actualizaciones instaladas. 2012 y 2012 R2 se distinguen por su etiqueta, igual que 2008 y 2008 R2.
- **Versión desconocida**: un servidor o una aplicación que no indica ninguna versión está potencialmente afectado por las vulnerabilidades que alcanzan al menos una de las versiones registradas en la tecnología. Cuando la tecnología no tiene ninguna versión, cuentan todas las vulnerabilidades del producto. La fila muestra **Sin registrar** en la columna **Versión**.
- **Distribuciones Linux**: una distribución publica sus vulnerabilidades por paquete. Cuando el inventario de un servidor incluye sus paquetes, Kadratis compara cada uno con lo que publica la distribución (consulte [Paquetes Linux](#linux-packages)). Sin esa lista, Kadratis solo ve las vulnerabilidades que el editor asigna a una versión de la distribución. Para saber si un servidor así está expuesto, compruebe el paquete en el seguimiento de seguridad del distribuidor: la tecnología lleva a él, bajo su tabla de versiones (consulte [Tecnologías](technologies.md#versiones-del-catalogo)).

Algunas vulnerabilidades solo se aplican cuando dos productos funcionan juntos, por ejemplo Tomcat en Windows. Kadratis las muestra para el producto vulnerable solo, de modo que una puede aparecer para una instalación a la que no afecta. Márquela como **No afectada**.

La NVD y CVE.org a veces se contradicen sobre una versión. Kadratis compara entonces lo que cada una dice de la rama de esa versión, por ejemplo 13.2 para la versión 13.2.9:

- **Una fuente muestra que su versión tiene la corrección**: esa fuente decide, y la versión queda descartada. Por ejemplo, la NVD incluye todas las versiones de un producto, y CVE.org dice que la rama 13.2 está corregida desde 13.2.9. Su 13.2.9 queda descartada. Una lista de versiones sueltas, o una corrección publicada para otra rama, no basta para descartar una versión.
- **La otra fuente también da límites para esa rama, y sigue incluyendo su versión**: la fila se queda, y su columna **Coincidencia** indica **Fuentes discrepan**. Cuenta como cualquier otra fila. Compare las dos lecturas en el [panel lateral](#revisar-una-vulnerabilidad) y elija después el estado.
- **Ninguna fuente muestra una corrección para su versión**: basta con que una fuente la coteje para conservar la fila.
- **Vulnerabilidades antiguas de Windows Server y SQL Server**: hasta principios de 2021, Microsoft no publicaba la compilación que corrige cada vulnerabilidad. Sus actualizaciones son acumulativas: Kadratis descarta la vulnerabilidad cuando la compilación instalada alcanza la de una actualización publicada al menos 12 meses después, salvo en las pocas que exigen un ajuste o una actualización aparte. La misma regla se aplica cuando solo la NVD nombra una versión de Windows Server, sin compilación. También se aplica a SQL Server 2016 a 2022. Lo dudoso sigue **Por confirmar**: esas excepciones y las vulnerabilidades de 2012 y 2012 R2 publicadas antes de octubre de 2016, cuando sus actualizaciones pasaron a ser acumulativas.

Las correcciones anunciadas por los editores añaden filas o las precisan. Por sí solas, no quitan una fila que la NVD o CVE.org conserva: cuando el editor dice que su versión tiene la corrección y otra fuente sigue incluyéndola, la fila se queda, y su columna **Coincidencia** indica «Por confirmar: las fuentes discrepan».

A veces un editor no anuncia ninguna corrección para la rama de su versión, solo para ramas más recientes. Su versión es entonces anterior a la primera corrección, o está entre dos correcciones. Cuando ninguna otra fuente lo resuelve, la fila indica «Por confirmar: versión no comparable», y el panel lateral nombra la primera versión corregida por encima de la suya.

La columna **Fuente** de la lista indica qué fuentes la cotejaron. Cuando la NVD aún no ha puntuado una vulnerabilidad, Kadratis muestra la puntuación y la gravedad de la ficha del editor. Una vulnerabilidad que CVE.org o la NVD rechaza deja de cotejarse.

Los cambios cuentan de inmediato. Cuando añade una tecnología o un identificador de producto CPE, Kadratis busca enseguida ese producto en la NVD; la sección **Vulnerabilidades** de la tecnología indica «Búsqueda de vulnerabilidades en curso…» hasta que termina la búsqueda. Cuando la búsqueda no se pudo completar, o cuando no se buscó nada, la sección dice por qué. Cuando cambia un nombre CVE.org, una versión, un servidor o una aplicación de una tecnología, Kadratis vuelve a cotejar la tecnología en cuanto se guarda el cambio. **Actualizar**, en la sección **Vulnerabilidades** de la tecnología, hace lo mismo a mano.

### Paquetes Linux { #linux-packages }

Una distribución corrige sus paquetes sin cambiar el número del editor: `openssl 3.0.13-0ubuntu3.18` contiene correcciones que OpenSSL 3.0.13 no tiene. Cuando un [inventario](inventory-import.md) incluye los paquetes de un servidor, Kadratis compara cada versión con los avisos de la propia distribución. Una vulnerabilidad que el paquete instalado ya corrige no cuenta. Un administrador puede desactivar esta fuente en la página [Fuentes externas](external-feeds.md#linux-packages): los paquetes dejan entonces de examinarse, y la ficha del servidor o de la aplicación lo dice.

- **Distribuciones leídas**: Ubuntu 18.04 a 26.04 (versiones con soporte a largo plazo), Debian 11 a 13, Red Hat Enterprise Linux y AlmaLinux 8 a 10, SUSE Linux Enterprise Server (y SLES for SAP) 15 SP6 y SP7, Alpine Linux 3.18 a 3.25. En otra distribución, los paquetes no se examinan y la ficha del servidor o de la aplicación lo dice. Una distribución publica poco o nada para una versión cuyo soporte ha terminado: un número bajo no significa ahí que el servidor sea seguro.
- **SUSE Linux Enterprise Server 16**: no se examina. Los avisos públicos que lee Kadratis (OSV.dev) no tienen todas las actualizaciones que SUSE publica para esta versión, y un servidor se daría por actualizado por error. Su ficha da este motivo.
- **Qué sustituye**: en un servidor cuyos paquetes se examinan, estos ocupan el lugar de las vulnerabilidades de su sistema operativo y de las tecnologías que instaló la distribución. Una vulnerabilidad encontrada por las dos vías cuenta una vez. Un servidor sin una lista completa de paquetes conserva la comparación descrita más arriba.
- **Kernel**: solo se examina el kernel en ejecución, sin los más antiguos que siguen instalados. Cuando el inventario no indica cuál está en ejecución, se examina el más reciente de los instalados y sus vulnerabilidades quedan **por confirmar**. Cuando el kernel no se examina, la ficha dice por qué. Por ejemplo, el inventario no incluye su paquete, o sus avisos están por leer. La gravedad de sus vulnerabilidades viene sobre todo de la NVD. Kadratis lee la NVD para el kernel en cuanto un servidor tiene un kernel examinado. Después de un primer inventario, la gravedad llega con la lectura siguiente, en un plazo de 6 horas.
- **Kernels más recientes de Ubuntu**: Ubuntu sustituye sus kernels más recientes (HWE, AWS, Azure, etc.) serie por serie, y deja de corregir la anterior. Las vulnerabilidades de una serie sustituida piden entonces la última serie del mismo tipo: `7.0.0-56.56~24.04.1` para un kernel `6.14` en Ubuntu 24.04. El kernel con el que Ubuntu publicó la versión (`6.8` en 24.04) conserva sus propias correcciones.
- **Reinicio**: cuando el kernel corregido, o uno posterior, ya está instalado y aún no está en ejecución, la línea indica **Reiniciar**.
- **Ubuntu Pro**: algunas correcciones se publican solo para los suscriptores de Ubuntu Pro. Se cuentan aparte, con la versión que las aporta.
- **SUSE LTSS**: cuando termina el soporte general de un service pack (diciembre de 2025 para 15 SP6), SUSE lo corrige solo para los suscriptores de Long Term Service Pack Support (LTSS). Estas correcciones se cuentan aparte de la misma manera. SLES for SAP las sigue recibiendo, así que allí cuentan como cualquier otra actualización.
- **SUSE service packs**: los módulos de un service pack se leen juntos. Un paquete que queda de un service pack anterior se compara con las correcciones de ese service pack. Las herramientas cliente de SUSE Manager y SUSE Multi-Linux Manager, como `venv-salt-minion`, se leen para todos los service packs. Lo que un parche en caliente (live patch) corrige en el kernel en ejecución deja de contar.
- **Lo que falta para SUSE**: algunas correcciones llegan en actualizaciones que OSV.dev no tiene. Un paquete al que solo le falta una de ellas, casi siempre un paquete que queda de un service pack anterior, no tiene línea. Ejecute `zypper list-updates` en el servidor para asegurarse de que no falta nada. A la inversa, SUSE vuelve a citar a veces una vulnerabilidad en una actualización posterior del mismo paquete. Kadratis pide entonces la versión posterior, como hacen en la mayoría de los casos las listas de SUSE, aunque una actualización anterior ya la hubiera corregido.
- **Sin corrección publicada, o aún sin evaluar**: las vulnerabilidades conocidas para las que la distribución no ha publicado ninguna corrección son un número en la ficha del servidor. Incluye las que la distribución aún no ha evaluado. No hay nada que instalar para ellas. Red Hat, AlmaLinux, SUSE, Alpine y Debian 11 solo publican las vulnerabilidades que han corregido, así que ese número no se conoce en ellas. En AlmaLinux, el número de **Corrige** puede ser algo bajo, porque sus avisos nombran menos vulnerabilidades que los de Red Hat. Las versiones a las que pasar son correctas. En Alpine, a los avisos que lee Kadratis les falta entre el 0,2 % y el 0,6 % de las correcciones que la propia distribución enumera.
- **No reconocidos**: un paquete de otro repositorio, como SUSE Package Hub u openSUSE, o compilado por usted, no se examina. La ficha del servidor da el número y los nombres. En SUSE ocurre lo mismo con un paquete anterior a una corrección que SUSE publicó solo para un producto que Kadratis no lee, como un paquete que queda de SUSE Linux Enterprise Server 12.
- **Por confirmar**: Kadratis no decide cuando el inventario deja una duda, por ejemplo cuando Red Hat publica el software en varios módulos, o lo corrigió solo para su soporte extendido. Pase el cursor sobre el número para leer el motivo. Cuando tampoco se conoce una versión que instalar, la línea indica **Por confirmar** en lugar de la versión.

### Contenedores { #containers }

Los contenedores de una aplicación se examinan de la misma manera, a partir de la lista de sus componentes. En la pestaña **Vulnerabilidades** de la aplicación, en **Contenedores**, **Añadir un archivo CycloneDX** acepta el archivo de una o varias imágenes, en formato CycloneDX (JSON). La mayoría de los escáneres de imágenes lo generan, por ejemplo:

```bash
syft nginx:1.27-alpine -o cyclonedx-json=nginx.cdx.json
trivy image --format cyclonedx --output nginx.cdx.json nginx:1.27-alpine
```

- **Qué se examina**: los paquetes de la distribución Linux de la imagen. Los demás componentes (npm, PyPI, Maven, etc.) no se examinan: su número aparece en la línea del contenedor. Una imagen sin la biblioteca base de su distribución, como la que contiene un solo programa, no se examina, y su línea lo dice. Tampoco se examina una imagen cuyo archivo indica más de 20 versiones de un mismo paquete: una imagen nunca contiene tantas, y su línea cuenta las versiones omitidas. La rama de desarrollo de Alpine (`edge`) tampoco se examina.
- **Dos archivos de una misma imagen**: cuando la aplicación ya tiene un contenedor de la misma imagen, sea cual sea su etiqueta, Kadratis nombra el que el archivo sustituiría, con su fecha. Es el que tiene la misma etiqueta, o aquel cuya etiqueta empieza igual, como `15` para `15.10`. Usted elige **Sustituir** o **Conservar ambos**. Cuando las etiquetas no tienen nada en común, como `15` y `16`, la respuesta propuesta es **Conservar ambos**. Las vulnerabilidades que la nueva imagen ha corregido desaparecen de la aplicación en cuanto se examina.
- **Cada día**: Kadratis conserva la lista de paquetes y la compara con los nuevos avisos, sin otro archivo. El archivo en sí no se conserva.
- **Dónde cuentan**: en la aplicación, una vez, aunque uno de sus servidores tenga la misma vulnerabilidad. En **Por actualizar**, un paquete nombra las aplicaciones cuyos contenedores lo tienen.
- **Límites**: 20 MB y 50.000 componentes por archivo, 200 contenedores por aplicación. Los archivos SPDX y el formato XML se rechazan.

### Fuentes de los paquetes

La comparación se hace en su servidor Kadratis: descarga lo que publican las distribuciones, y la lista de sus paquetes no se envía a ninguna parte. Kadratis no envía ningún correo sobre las vulnerabilidades de los paquetes.

Fuentes: avisos de seguridad de Ubuntu, Canonical, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Seguimiento de seguridad de Debian y avisos de seguridad de Red Hat, a través de [OSV.dev](https://osv.dev), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Erratas de AlmaLinux, licencia MIT. Actualizaciones de seguridad de SUSE, a través de OSV.dev, CC BY 4.0. Seguimiento de seguridad de Alpine, a través de OSV.dev, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Kadratis conserva, para cada paquete, las versiones que corrigen cada vulnerabilidad.

### Versión exacta { #exact-version }

Un servidor o una aplicación puede llevar la versión exacta instalada, por ejemplo 13.2.9 en la versión 13.2 (consulte [Tecnologías](technologies.md#exact-version)). Kadratis compara entonces ese número:

- **Vulnerabilidades corregidas**: una vulnerabilidad corregida en 13.2.9 deja de contar para el servidor con 13.2.9. Sigue contando para un servidor con 13.2.1, y para un servidor con 13.2 sin versión exacta.
- **La fila**: se queda mientras un servidor o una aplicación esté afectado. Sus recuentos, sus filtros y su panel lateral dejan fuera a los demás. Cuando ya no queda ningún servidor ni ninguna aplicación afectados, la fila indica **Descartada** o **Ya no coincide**.
- **Casos dudosos**: la NVD nombra a veces de otra manera las actualizaciones de una versión, como la Update 3c de ESXi 8.0. Cuando ninguna fuente muestra una corrección para su número, la fila se queda e indica «Por confirmar: versión no comparable».
- **Otras formas de escribir un número**: un inventario lee Python en Windows como `3.12.3150.0`, que Kadratis compara como 3.12.3. Una compilación de Windows puede introducirse como `20348.6019`: Kadratis la compara como `10.0.20348.6019`.
- **Distribuciones Linux, IBM AIX, IBM i y Oracle Solaris**: una versión exacta no cambia nada, porque sus editores entregan correcciones sin cambiar ese número.

### Número exacto desconocido { #exact-number-unknown }

Una versión como 23.4 puede ocultar varios números exactos. Cuando una vulnerabilidad está corregida en la 23.4.88 y un servidor solo indica 23.4, la corrección quizá ya está instalada. La fila indica entonces **Número exacto desconocido** en la columna **Coincidencia**. Un signo de interrogación junto a la versión nombra los servidores y las aplicaciones que hay que comprobar.

- **Qué hacer**: introduzca el número exacto en el servidor o en la aplicación. Kadratis sabe entonces si la vulnerabilidad todavía le afecta.
- **Hasta entonces**: la fila sigue abierta y contada.
- **En las fichas**: un signo de interrogación junto a la versión dice cuántas vulnerabilidades quizá ya están corregidas. Haga clic en la versión para ir adonde se introduce su número.
- **En Por actualizar**: un signo de interrogación sigue a **Instalada**. Haga clic en la fila y después en **Introducir el número** en el panel lateral.
- **Dos fichas de la misma versión con números diferentes**: a menudo, una tiene su número exacto y la otra no.

Esta marca no aparece cuando no hay ninguna versión registrada, cuando la corrección está en otra rama, ni para las distribuciones Linux, IBM AIX, IBM i y Oracle Solaris.

## Alertas

Cada tecnología y cada versión está en las alertas de vulnerabilidad o fuera de ellas. Usted elige en la tecnología, en su tabla de versiones: el interruptor **Incluir en las alertas de vulnerabilidad** ajusta la tecnología, y la columna **Alertas** tiene un interruptor por versión. Consulte [Alertas de vulnerabilidad](technologies.md#alertas-de-vulnerabilidad). Una versión sigue el ajuste de su tecnología, salvo si tiene uno propio. Un servidor o una aplicación que no indica ninguna versión sigue a la tecnología. Una [utilidad](utilities.md#alerts) tiene los mismos interruptores en su ficha. Una aplicación tiene un solo interruptor, para su [software seguido](applications.md#tracked-software).

Tres tipos de software están fuera de las alertas por defecto:

- **Sistemas operativos**: sin la versión exacta de un servidor, un sistema operativo generaría un número muy grande de vulnerabilidades. Los [servidores cuya versión exacta se conoce](#known-servers) pueden contar de todos modos. La lista CVE.org añade muchas más: los editores de sistemas operativos listan la versión entera como afectada.
- **Servicios en la nube gestionados por un proveedor**: una tecnología alojada en cloud público o como SaaS, o una entrada del catálogo que el proveedor ejecuta. El proveedor corrige un servicio en línea, así que sus vulnerabilidades no le piden ninguna acción. Una tecnología en un cloud privado sigue en las alertas.
- **Utilidades**: las vulnerabilidades de las herramientas comunes son muchas y rara vez urgentes. Un administrador puede incluir todas las utilidades en la [configuración del panorama IT](it-ops-settings.md#vulnerabilities).

Puede volver a incluirlos en su ficha. Para seguir una sola versión de un sistema operativo, por ejemplo la de sus servidores más expuestos, desactive primero el interruptor de la tecnología y active después el de esa versión en la columna **Alertas**. Las demás versiones siguen fuera de las alertas.

En SUSE Linux Enterprise Server, cambiar el interruptor de una versión base cambia igual los interruptores de sus service packs, y un service pack puede cambiarse después por separado.

Una versión fuera de las alertas se sigue cotejando con las vulnerabilidades. Sigue en la sección **Vulnerabilidades** de la tecnología, y sus filas siguen en esta página, con el filtro **Alertas**. Todo lo demás las deja fuera:

- Esta página solo muestra por defecto las filas en las alertas.
- Los correos solo anuncian las filas en las alertas.
- Las columnas **Vulnerabilidades por revisar** de las listas de tecnologías, activos y aplicaciones solo cuentan las filas en las alertas, igual que las fichas, las insignias y el mosaico del panel de control.

### Servidores cuya versión exacta se conoce { #known-servers }

Por defecto, las vulnerabilidades de un sistema operativo cuentan y se envían por correo para los servidores cuya versión exacta se conoce, y solo para ellos:

- **Qué números**: la versión exacta debe ser lo bastante completa para saber qué correcciones están instaladas, y poder compararse con lo que publican las fuentes. Es el caso de Windows Server, con cuatro números: `10.0.17763.5329` indica la actualización instalada, mientras que `10.0.17763` es igual en todos los Windows Server 2019. Los demás sistemas necesitan tres. Las distribuciones Linux, IBM AIX, IBM i y Oracle Solaris siguen fuera de las alertas.
- **Ningún correo por el pasado**: cuando un servidor entra en las alertas, las vulnerabilidades ya encontradas en él aparecen en esta página y no se anuncian.
- **Su elección va primero**: un sistema operativo o una versión que alguien excluyó sigue fuera, con o sin versión exacta. Lo que alguien incluyó cuenta para todos sus servidores.

La opción **Sistemas operativos** lo extiende a todos los servidores, o a ninguno. Consulte [Configuración del panorama IT](it-ops-settings.md#vulnerabilities).

## Lo que Kadratis cuenta { #what-kanap-counts }

Una vulnerabilidad alcanza un servidor o una aplicación solo por vínculos directos, en todas partes: en esta página, en las listas, en las fichas, en el panel de control y en Kad.

- **Servidor**: la tecnología y la versión están registradas en el propio servidor. Un servidor retirado no se cuenta.
- **Clúster**: lo registrado en el propio clúster, más lo registrado en sus miembros en servicio. Un clúster cuenta las vulnerabilidades de sus miembros, en su columna de la lista, su insignia y su ficha. Filtrar esta página por un clúster muestra también las filas de sus miembros.
- **Aplicación**: la aplicación declara la tecnología y la versión, o uno de sus servidores de despliegue las tiene registradas en sí mismo. Una aplicación asignada a un clúster cuenta el clúster y sus miembros en servicio. Una tecnología a la vez declarada y alojada cuenta una vez. Una aplicación desactivada, o cuya fecha de desactivación ya pasó, no se cuenta. El [software seguido](applications.md#tracked-software) de la aplicación también cuenta. Las utilidades instaladas en sus servidores, y el software que otras aplicaciones siguen en ellos, solo cuentan en el servidor.

Los recuentos por servidor y por aplicación, en las listas, en las fichas, en el panel de control y en Kad, siguen las mismas reglas:

- **Qué vulnerabilidades**: las que siguen **Por revisar** y cuya tecnología o versión está en las alertas. Cada vulnerabilidad cuenta una vez, aunque afecte a varias versiones. Una vulnerabilidad que no afecta a la versión exacta de un servidor o de una aplicación no cuenta en ellos.
- **Gravedad**: la de la NVD, o la del editor (CVE.org) cuando la NVD aún no ha evaluado la vulnerabilidad. **Grave** significa crítica o alta. **Sin evaluar** significa que ninguno de los dos ha dado una gravedad. Es frecuente en el kernel de Linux, sobre todo en las vulnerabilidades recientes. Un filtro por **Crítica** o **Alta** las deja fuera, y marcar **Sin evaluar** las vuelve a mostrar.
- **Fuera de servicio**: un servidor retirado o una aplicación desactivada no cuenta nada. Su celda queda vacía.

En un servidor Linux cuyos paquetes se examinan, las vulnerabilidades de sus paquetes cuentan con las demás, en el servidor, sus clústeres y sus aplicaciones (consulte [Paquetes Linux](#linux-packages)). Los paquetes de un [contenedor](#containers) cuentan en su aplicación.

Una máquina virtual o un invitado no cuenta las vulnerabilidades de su host. Una vulnerabilidad de VMware ESXi solo cuenta en los hosts ESXi. Contar a través de los hosts pondría una sola vulnerabilidad de un hipervisor en casi todos los servidores y aplicaciones de un parque virtualizado.

El alcance a través de otro activo sigue visible, sin contarse: en el panel lateral de una vulnerabilidad, bajo **A través de otro activo**, y en la ficha de un activo, bajo una línea cerrada **Plataforma subyacente (n)** de su sección **Vulnerabilidades**. Esa línea agrupa lo que solo viene de un host, como el ESXi del host en el que se ejecuta una máquina virtual. Consulte [Activos](assets.md#asset-vulnerabilities).

## Las dos pestañas { #tabs }

**Por actualizar** dice por dónde empezar (consulte [Qué actualizar primero](#to-update)). **Vulnerabilidades** lista las vulnerabilidades una por una (consulte [La lista](#the-list)). La página se abre en **Por actualizar**. Un enlace con filtros, como los de los correos y las fichas, abre **Vulnerabilidades**. Sus filtros le acompañan de una pestaña a otra.

### Sin verificar { #not-verified }

Una línea encima de la cuadrícula cuenta lo que Kadratis no ha podido verificar, por ejemplo «Sin verificar: 14 programas · 12 servidores · 5 equipos (7 vulnerabilidades explotadas posibles) · 1 contenedor». Pase el cursor sobre un número para leer los motivos. Haga clic en él para ver los nombres. Cada nombre abre la pestaña **Vulnerabilidades** de su ficha (la propia página si es una utilidad), donde puede completarla. El nombre de un equipo abre su pestaña **Operaciones**, donde se introduce su versión. Junto a un servidor Linux o un contenedor, unas palabras dicen por qué no se ha examinado, por ejemplo «ningún inventario importado»: pase el cursor sobre ellas para leer el detalle. La línea sigue los filtros de servidores, aplicaciones y software. Las fichas de los activos y de las aplicaciones también la muestran, y el mosaico del panel de control da los números. Cuando Kadratis no ha podido leer lo que está sin verificar, la línea indica «Sin verificar: no se pudo leer», y **Reintentar** repite la lectura.

| Motivo | Qué hacer |
|---|---|
| **Programas sin identificador** | Abra la ficha: su pestaña **Vulnerabilidades** propone [productos de nombre parecido](technologies.md#known-product). También puede añadir sus [identificadores](technologies.md#vulnerability-identifiers) |
| **Programas cuya búsqueda ha fallado** | Nada al principio: Kadratis lo intenta de nuevo en la próxima lectura. Si persiste, consulte [Fuentes externas](external-feeds.md#estado-de-las-lecturas) |
| **Aplicaciones cuyo programa seguido está por elegir** | El nombre y el editor de la aplicación dicen de qué producto se trata, y nadie lo ha confirmado. Abra la aplicación: su pestaña **Vulnerabilidades** propone el producto, y un clic lo confirma (consulte [Software seguido](applications.md#tracked-software)) |
| **Servidores sin sistema operativo** | Registre el [sistema operativo](assets.md#sistema-operativo) del servidor, a mano o mediante un [inventario](inventory-import.md). Solo se cuentan los servidores físicos y las máquinas virtuales en servicio, sin los clústeres |
| **Servidores Windows sin nivel de parche** | Registre la [versión exacta](#exact-version) con sus cuatro números, como `10.0.20348.2000`, a mano o mediante un [inventario](inventory-import.md) |
| **Servidores Linux cuyos paquetes no se examinan** | Importe un [inventario](inventory-import.md) que liste todos los paquetes del servidor e indique su distribución. El motivo, junto al nombre, dice lo que falta: «ningún inventario importado», «sin lista de paquetes en el inventario» o «lista de paquetes incompleta». Con una distribución «no compatible» no hay nada que completar (consulte [Paquetes Linux](#linux-packages)) |
| **Equipos sin versión exacta** | Introduzca la [versión exacta](#exact-version) de su sistema, con al menos tres números. Por ejemplo, el número completo de un cortafuegos cuya ficha solo indica FortiOS 7.4 |
| **Contenedores cuyos paquetes no se examinan** | El motivo aparece junto al nombre. Añada un nuevo [archivo CycloneDX](#containers) cuando la lista de paquetes esté incompleta |

Los equipos de esta lista tienen un sistema distinto de Windows Server y de las distribuciones Linux, que tienen sus propios motivos. IBM AIX, IBM i, Oracle Solaris, FreeBSD y OpenBSD no figuran, porque su número de versión no dice qué correcciones están instaladas. Las vulnerabilidades de estos equipos quedan fuera de las alertas hasta que se introduzca la versión exacta: la línea dice cuántas explotadas son posibles. Cuando varios equipos tienen el mismo sistema, un enlace como **Introducir las versiones de FortiOS** abre la página donde introducirlas todas. Estos equipos solo aparecen con la opción original de los sistemas operativos (consulte [Servidores cuya versión exacta se conoce](#known-servers)). Un sistema que alguien ha sacado de las alertas no figura en la lista.

Las aplicaciones desarrolladas internamente y los servicios gestionados por un proveedor no se cuentan ahí. Tampoco los productos del catálogo con cuyo nombre no se publica nada, ni las aplicaciones sin programa seguido cuyo nombre deja dudas sobre el producto. Las vulnerabilidades de Active Directory, por ejemplo, se publican con el nombre de Windows Server.

## La lista { #the-list }

Las vulnerabilidades de los paquetes Linux no están en esta lista. Una línea encima de la cuadrícula indica el número total de CVE con sus filtros, paquetes incluidos, y después cuántas están solo en paquetes Linux. En esa línea, **Ver las actualizaciones** las abre en **Por actualizar**, una línea por paquete.

Cuando busca una CVE que solo tienen paquetes Linux, la lista vacía lo dice, por ejemplo «CVE-2025-39682 afecta a 5 paquetes Linux.», y **Ver las 5 actualizaciones** las abre. Cuando busca un software sin identificador, la lista indica «Kadratis no puede buscar nada para este software.» y ofrece un enlace para identificarlo.

La lista usa la cuadrícula estándar: una fila por tecnología, versión y vulnerabilidad. Las vulnerabilidades explotadas activamente van primero, y después las más graves. Una vulnerabilidad que afecta a tres versiones de SQL Server da tres filas, cada una con su propio estado. Se abre en las filas **Por revisar** que están en las alertas: vacíe el filtro de la columna **Estado** para ver los demás estados.

El icono de información junto al título de la página indica cuándo leyó Kadratis cada fuente por última vez, una por línea: la NVD, los editores (CVE.org), las correcciones anunciadas por los editores (Kadratis), los catálogos de explotación (CISA KEV, EU KEV, EPSS y EUVD) y las distribuciones Linux de sus servidores. La mayoría de las fuentes muestran el día y la hora de la última lectura. Kadratis muestra cuándo se generó su archivo, y EPSS el día de sus puntuaciones. Una fuente desactivada no aparece. Una advertencia aparece junto al icono cuando la última lectura de una fuente falló, cuando una fuente nunca se ha leído o cuando sus datos están desactualizados: más de 3 días sin lectura, puntuaciones EPSS que no se han actualizado desde hace más de 3 días, más de 14 días para una distribución Linux, o un archivo de Kadratis generado hace más de un día. Con varias advertencias, aparece su número y el icono nombra cada fuente. El panel de control, [Fuentes externas](external-feeds.md#estado-de-las-lecturas) y Kad siguen la misma regla. También aparece una advertencia cuando Kadratis no ha podido comparar las fuentes con los programas o los paquetes Linux de su espacio de trabajo, por ejemplo «La última comparación con sus programas falló». La página muestra entonces los resultados de la última comparación correcta, y los correos pendientes salen con la siguiente. El panel de control y Kad también lo señalan. Cuando no se puede leer el estado de las fuentes, la página indica **Estado de las fuentes no disponible**.

**Alertas**, **Publicada**, **Aplicaciones** y **Solo explotadas** están encima de la cuadrícula. **Alertas** elige las filas según su ajuste de alertas: **Incluidas** (por defecto), **Excluidas** o **Todas**. En **Todas**, las filas fuera de las alertas aparecen atenuadas. Sea cual sea la elección, la página abarca el software vinculado a sus servidores y a sus aplicaciones. Cuando ninguna fila está en las alertas y algunas están excluidas, la lista vacía propone **Mostrar las excluidas**. **Publicada** conserva las vulnerabilidades según su fecha de publicación: **Todas** (por defecto), **Menos de 7 días**, **Menos de 30 días**, **Menos de 90 días**, **Menos de un año** o **Más de un año**. El período se cuenta desde hoy, así que un enlace guardado o compartido sigue mostrando las más recientes. **Aplicaciones** conserva aquello sobre lo que funcionan sus aplicaciones más importantes: las del nivel más alto de criticidad de negocio, las marcadas **Accesible desde Internet**, o ambas. Con las dos casillas marcadas, se conserva una aplicación que cumple cualquiera de las dos. La dirección lleva `application_marks=critical,external_facing`. El filtro actúa también en **Por actualizar**, abarca las aplicaciones que usted puede leer y solo aparece a las personas que pueden leer las aplicaciones. **Solo explotadas** conserva las vulnerabilidades incluidas como explotadas activamente. La dirección lleva `exploited=1`. **Restablecer filtros** devuelve la página a su estado de apertura: las filas **Por revisar**, las vulnerabilidades explotadas activamente primero, **Alertas** en **Incluidas**, **Publicada** en todas las fechas, **Aplicaciones** en **Todas** y **Solo explotadas** desactivado. La exportación y un cambio de estado en bloque siguen estos cuatro filtros.

**Columnas**:

| Columna | Qué muestra |
|---|---|
| **CVE** | El identificador de la vulnerabilidad, por ejemplo `CVE-2024-1234` |
| **Gravedad** | **Crítica**, **Alta**, **Media**, **Baja**, **Ninguna** o **Sin evaluar**. Un icono de alerta sigue al nombre cuando la CISA o la Unión Europea incluye la vulnerabilidad. Su información emergente nombra los catálogos, y el uso en ransomware cuando la CISA lo registra. Un icono de información marca una puntuación publicada por el editor: la NVD aún no ha evaluado la vulnerabilidad |
| **Explotada** | **Sí** o **No**. Oculta por defecto: el icono de **Gravedad** muestra el mismo hecho |
| **Puntuación** | La puntuación CVSS. Oculta por defecto |
| **EPSS (%)** | La probabilidad de explotación en los próximos 30 días, como porcentaje en el idioma de su pantalla. Por ejemplo, 15,3 %. El panel lateral añade el percentil |
| **Resumen** | La descripción de la vulnerabilidad. Oculta por defecto |
| **Software** | El software afectado, con su referencia. El software seguido de una aplicación aparece con el nombre de la aplicación, con «+1» cuando otra aplicación también lo sigue |
| **Tipo** | **Tecnología**, **Utilidad** o **Aplicación**. Consulte [Los tres tipos](utilities.md#three-types). Oculta por defecto |
| **Versión** | El número exacto leído por el inventario o introducido a mano, por ejemplo `2.4.52-1ubuntu4.6`. Cuando hay varios, la celda muestra el primero y cuántos más hay, `2.4.52-1ubuntu4.6 + 1`: pase el cursor para leerlos. La versión de la ficha, como `2.4`, solo aparece donde no se conoce ningún número exacto. El filtro de la columna lista las versiones de las fichas. **Sin registrar** cuando un servidor o una aplicación usa la tecnología sin indicar su versión: la fila está entonces potencialmente afectada |
| **Corregida en** | La versión que corrige la vulnerabilidad. **Por confirmar** cuando las fuentes dejan una duda sobre la fila. **No indicada** cuando ninguna fuente nombra una corrección |
| **Editor** | El editor del software. Oculta por defecto |
| **Servidores** | El primer servidor en servicio que tiene esta versión registrada en sí mismo, y después el número de los demás. Pase el cursor para leer los nombres. Los clústeres y los servidores que se ejecutan dentro de otro no se cuentan. Consulte [Lo que Kadratis cuenta](#what-kanap-counts) |
| **Aplicaciones** | Las aplicaciones que declaran esta versión, o que se ejecutan en un servidor que la tiene registrada, las más críticas primero. La criticidad más alta aparece en naranja, y un globo terráqueo marca una aplicación accesible desde Internet. Las que usted no puede consultar se cuentan sin su nombre |
| **Fuente** | Las fuentes que cotejaron la fila: **NVD**, **Editor** (la ficha que el editor publicó en CVE.org), **Kadratis** (las correcciones anunciadas por los editores), o varias de ellas. Oculta por defecto |
| **Estado** | **Por revisar**, **Tratada** o **No afectada** |
| **Nota** | La nota de la fila. Oculta por defecto |
| **Publicación** | La fecha de publicación |
| **Coincidencia** | Lo que no es seguro en la fila: **Fuentes discrepan**, **Por confirmar** (versión no comparable), **Potencial** (ninguna versión registrada) o **Número exacto desconocido** (consulte [Número exacto desconocido](#exact-number-unknown)). En los demás casos, la casilla queda vacía cuando la versión está en el intervalo publicado. Una fila que ya no coincide aparece en gris e indica **Descartada** cuando lo decidió una fuente, o **Ya no coincide** en los demás casos, por ejemplo cuando la versión ya no está en uso. Mientras una fuente deja una duda, un signo de interrogación junto a la **Versión** indica el motivo al pasar el cursor. Pase el cursor sobre el valor para leer el motivo completo, quién decidió y cuándo. El filtro de la columna nombra cada caso por completo, **Afectada** incluido |

**Filtros**: cada columna tiene su propio filtro bajo su encabezado. **Servidores** y **Aplicaciones** listan los servidores y las aplicaciones que una vulnerabilidad alcanza por vínculos directos: busque uno por nombre o referencia y marque uno o varios. Varios valores conservan las filas de cualquiera de ellos, y un filtro en las dos columnas conserva las filas que cumplen ambos. El filtro **Aplicaciones** requiere el derecho de leer las aplicaciones. **Gravedad**, **Software**, **Tipo**, **Versión**, **Editor**, **Fuente**, **Coincidencia**, **Estado** y **Explotada** ofrecen casillas (**Versión** ofrece también **Sin registrar**, **Explotada** ofrece **Sí** y **No**), **Puntuación** un número, **EPSS (%)** un porcentaje mínimo de 0 a 100, **Publicación** una fecha, **CVE** y **Resumen** un texto. **Fuente** ofrece **NVD**, **Editor**, **Kadratis** y **NVD y editor**: una fila que cotejaron varias fuentes queda bajo cada una de ellas, y **NVD y editor** solo conserva las filas que cotejaron estas dos. Las filas aún **Por revisar** que ya no coinciden solo aparecen si marca **Descartada** o **Ya no coincide** en **Coincidencia**. La exportación y el cambio de estado en bloque lo siguen, como siguen los demás filtros de columna. El cuadro de búsqueda sobre la cuadrícula busca en el identificador CVE, el resumen y el nombre o la referencia completa del software. También encuentra un servidor o un equipo por su nombre, su nombre de host o su referencia completa (`AST-10`), y una aplicación por su nombre o su referencia completa. La página muestra entonces lo que les afecta, en las dos pestañas y en [Sin verificar](#not-verified). Las aplicaciones que usted no puede consultar no se buscan.

**Orden** por **Explotada**, **Gravedad**, **Puntuación**, **EPSS (%)**, **Publicación**, **CVE** o **Software**. **Elegir columnas** muestra u oculta columnas, y la cuadrícula recuerda su elección. Si ya había cambiado sus columnas, se quedan como estaban: añada ahí **Corregida en**.

**Enlaces**: la página lee sus filtros en su dirección, de modo que puede compartir una vista filtrada. Al recargar la página o volver atrás, los filtros se conservan. `?view=updates` abre **Por actualizar** y `?view=list` abre **Vulnerabilidades**. `?unverified=software`, `servers`, `devices` o `containers` abre los nombres de [Sin verificar](#not-verified). `?technology=TEC-4` conserva una tecnología (`UTI-3` una utilidad), `?kind=utility,application` uno o varios tipos, `?version=none` las filas sin versión registrada, `?state=all` todos los estados, `?published=30d` las vulnerabilidades publicadas en los últimos 30 días (`7d`, `30d`, `90d`, `1y` u `older1y`, como el filtro **Publicada**), `?period=30` lo mismo mediante el filtro de la columna **Publicada**, `?alerts=excluded` o `?alerts=all` las filas fuera de las alertas, `?exploited=1` las vulnerabilidades explotadas activamente, `?match=ruled_out` las filas descartadas. El botón de los correos usa `digest` (consulte [Notificaciones por correo electrónico](#notificaciones-por-correo-electronico)).

**Activo y aplicación**: `?asset=AST-12` abre la página con el filtro de la columna **Servidores** puesto en un activo, y `?application=APP-4` con el filtro de la columna **Aplicaciones** puesto en una aplicación, por vínculos directos (consulte [Lo que Kadratis cuenta](#what-kanap-counts)). Las listas de activos y aplicaciones y sus fichas abren la página así. Vacíe el filtro de la columna para ver las demás filas. Para filtrar por una aplicación, debe poder leerla.

**En uso en el parque**: `?estate=1` conserva las vulnerabilidades del software instalado en un activo en servicio o usado por una aplicación en servicio. Los enlaces a las CVE críticas del mosaico **Vulnerabilidades del parque** del panel de control abren la página con este filtro. Una línea sobre la cuadrícula muestra **En uso en el parque · quitar**. **quitar** lo elimina.

**Restablecer filtros** también elimina estos filtros y el de un correo. La exportación y el cambio de estado en bloque los siguen.

## Qué actualizar primero { #to-update }

Una sola actualización corrige a menudo cientos de vulnerabilidades. **Por actualizar** es un plan de trabajo: cada fila indica una versión instalada, lo que hay que hacer y quién está expuesto. Empiece por la primera fila. Las filas siguen este orden:

1. Las que tienen una vulnerabilidad explotada activamente.
2. Las que afectan a una aplicación del nivel de criticidad más alto de su espacio.
3. Las que afectan a una aplicación accesible desde Internet (**Acceso externo** en su ficha).
4. Las que tienen más vulnerabilidades explotadas, y después más críticas o altas.
5. Aquellas cuya actualización corrige más, y después las que están en más servidores.

Cada regla ordena las filas que las anteriores dejan empatadas. No hay ninguna puntuación. Una fila sin corrección sigue el mismo orden. Solo cuentan las aplicaciones que usted puede consultar, así que dos personas pueden ver un orden diferente.

Hay una fila por tecnología, versión y número exacto instalado. Dos servidores en 13.2.1 y 13.2.4 dan dos filas. La vista cuenta las vulnerabilidades **Por revisar** que están en las alertas, como la lista al abrirse. El total bajo la cuadrícula cuenta las filas, por ejemplo «Total: 232 filas».

| Columna | Qué muestra |
|---|---|
| **Software o paquete** | El software o el [paquete](#packages-of-linux-servers) que se debe actualizar. El filtro de la columna ofrece ambos |
| **Instalada** | La versión instalada, con su [número exacto](#exact-version) cuando está registrado, por ejemplo `13.2.1` o `10.0.20348.2000 (2022)`. **Sin registrar** cuando no se indica ninguna versión |
| **Por hacer** | `13.2.9`: el número que se debe instalar, en la misma versión. **Pasar a 8.2.37**: un número de otra versión. **Después de 2.4.71**: las fuentes citan la 2.4.71 como última versión afectada, así que instale una más reciente. **Actualizar el paquete**: el software se instaló desde un paquete, con un número como `1.24.0-2ubuntu7` (consulte [Paquetes Linux](#que-tener-en-cuenta)). **Reiniciar**: el kernel corregido está instalado y aún no se ejecuta. En los demás casos, por qué no hay nada que instalar, como **Sin corrección indicada**. El filtro ofrece **Actualización**, **Cambio de versión**, **Reinicio** y **Sin corrección** |
| **Explotadas**, **Críticas o altas** | «5 de 7»: la actualización corrige 5 de las 7 por revisar. Un número solo: las corrige todas |
| **Servidores**, **Aplicaciones** | Como en [la lista](#the-list) |
| **Fin de soporte** | El fin de soporte de la versión instalada |
| **Corrige**, **Por confirmar**, **Sigue abierta** | Consulte [Corregidas, por confirmar, siguen abiertas](#closed-to-confirm-left-open). Ocultas por defecto |

Una línea encima de la cuadrícula estima, antes de instalar nada, lo que cambiarían las actualizaciones, por ejemplo «225 explotadas. Con las actualizaciones propuestas: 184 dejarían de señalarse · 8 seguirían en una parte del parque · 33 quedarían por tratar o verificar». Sigue sus filtros, y cada vulnerabilidad cuenta una vez:

- **Dejarían de señalarse**: en todas las filas donde está presente, la actualización indicada en **Por hacer** la corrige, o la versión que se debe instalar no está afectada.
- **Seguirían en una parte del parque**: la actualización la corrige en algunas filas, y en otras sigue abierta o por confirmar.
- **Quedarían por tratar o verificar**: ninguna actualización indicada la corrige con certeza. Aquí están las que quedan por confirmar en todas sus filas, y las que solo corregiría una versión posterior.

Haga clic en uno de los dos últimos números para abrir **Vulnerabilidades** con lo que cuenta: solo las filas que siguen abiertas o por confirmar. Una línea encima de la lista nombra este filtro, por ejemplo **Seguirían en una parte del parque · quitar**, y **quitar** lo elimina. El botón de retroceso de su navegador vuelve a las actualizaciones.

Estos números dejan aparte lo que está fuera de las alertas, como las utilidades y la mayoría de los sistemas operativos por defecto. Cuando hay ahí vulnerabilidades explotadas que no están en las alertas en ningún otro sitio, otra línea indica su número con sus filtros, por ejemplo «Fuera de las alertas: 47 vulnerabilidades explotadas». Haga clic en él para abrirlas en **Vulnerabilidades**, con **Alertas** en **Excluidas** y **Solo explotadas** activado. Cuando no se ha podido leer este número, la línea indica «Fuera de las alertas: no se pudo leer», y **Reintentar** repite la lectura.

La lista no contiene las vulnerabilidades que están solo en paquetes Linux. Una línea indica cuántas son, por ejemplo «33 CVE en total, 12 solo en paquetes Linux», y **Verlas** las abre en un panel lateral. Cada una dice dónde queda, por ejemplo «Queda: openssl en SRV-1 + 3», o qué está por confirmar.

### Paquetes de los servidores Linux { #packages-of-linux-servers }

Una línea también puede ser un paquete, con su distribución: `openssl (Ubuntu 24.04)`, instalado en `3.0.13-0ubuntu3.4`, por actualizar a `3.0.13-0ubuntu3.18`. Agrupa todos los servidores y contenedores que tienen esa versión. La versión a la que pasar es la que publica la distribución, y corrige todas las vulnerabilidades contadas en **Corrige**. **Sigue abierta** contiene las vulnerabilidades corregidas solo para los suscriptores de Ubuntu Pro o SUSE LTSS. Cuando un paquete no tiene otra corrección, la línea indica **Corregida solo con Ubuntu Pro** o **Corregida solo con SUSE LTSS**. El panel lateral nombra los paquetes instalados a partir de esa fuente. Consulte [Paquetes Linux](#linux-packages).

### Cómo se elige la versión

Kadratis propone las versiones que la NVD, las fichas de los editores o los anuncios de los editores indican como corregidas. Algunas fuentes solo citan la última versión afectada. Para una tecnología del catálogo, Kadratis propone entonces la última versión publicada en la misma rama, tal como la da endoflife.date. Cuando no conoce ninguna más reciente, la fila indica **Después de** la versión afectada, por ejemplo **Después de 2.4.71**: compruebe con el editor qué versión más reciente instalar. Kadratis elige según todas las vulnerabilidades abiertas de la fila, aunque un filtro muestre solo una parte:

- **Primero en la versión instalada**: el número más bajo que corrige todas las vulnerabilidades para las que esta versión tiene corrección. Por ejemplo, de 13.2.1 a 13.2.9.
- **Si no, en una versión posterior**: cuando las fuentes no indican ninguna corrección en la versión instalada, Kadratis examina las versiones posteriores registradas en la tecnología cuyo soporte no ha terminado. Elige la que más corrige, y la más cercana cuando varias corrigen lo mismo. Cuando ninguna de ellas tiene corrección, puede proponer una versión posterior que las fuentes nombran y que no está registrada en la tecnología. Compruebe que esa versión sigue teniendo soporte.
- **Sin corrección indicada**: ninguna de las dos búsquedas encontró una versión. Aun así puede existir una corrección: consulte al editor.
- **Versión sin registrar**: registre la versión en los servidores y las aplicaciones para obtener una propuesta.
- **Versión por precisar**: la versión registrada no contiene ningún número, por ejemplo «Cloud Premium». Introduzca el número instalado. Si el editor aloja el software, sáquelo de las alertas.
- **Producto por precisar**: la tecnología reúne vCenter Server y ESXi, cuyos números de versión no son correlativos. Vincule cada servidor a la tecnología de su producto.

Cuando una actualización dentro de la versión instalada no lo corrige todo, el panel lateral dice lo que aportaría una versión posterior, por ejemplo «11.0 (11.0.23) corregiría 2 más». La línea encima de la cuadrícula no cuenta estas 2 entre las que dejarían de señalarse.

### Corregidas, por confirmar, siguen abiertas { #closed-to-confirm-left-open }

- **Corregidas**: la nueva versión contiene la corrección o no figura entre las versiones afectadas.
- **Por confirmar**: las fuentes no lo dicen claramente. Discrepan o no dan ningún límite: una ficha que declara afectadas todas las versiones de un producto, sin la versión que lo corrige, se queda aquí. Estas vulnerabilidades no se cuentan como corregidas. Consulte el aviso del editor. Cuando solo el anuncio del editor nombra la corrección y otra fuente sigue citando la nueva versión, Kadratis propone esa versión y deja la vulnerabilidad aquí. Las que corregiría la actualización de un software instalado desde un paquete Linux también están aquí (consulte [Paquetes Linux](#que-tener-en-cuenta)).
- **Siguen abiertas**: una fuente da límites, y la nueva versión sigue dentro de ellos.

Sin versión a la que pasar, **Por confirmar** y **Sigue abierta** describen la versión instalada, y la columna **Corrige** queda vacía.

### El panel lateral y los filtros

Haga clic en una fila para abrir su panel lateral. Dice cuánto corrige la actualización, por ejemplo «Corrige 5 vulnerabilidades de 7», y después enumera los servidores, las aplicaciones y las vulnerabilidades en **Corregidas**, **Por confirmar** y **Siguen abiertas**: las 200 primeras de cada grupo, primero las explotadas y luego las más graves. Haga clic en una CVE para abrir su propio panel.

Filtre **Servidores** por un servidor para ver las actualizaciones que necesita, o **Gravedad** por **Crítica** para ver las filas que tienen vulnerabilidades críticas y contar solo esas. Un filtro sobre las vulnerabilidades (gravedad, explotación, fechas, texto, fuente) cambia las filas mostradas y sus números. La versión a la que pasar sigue siendo la misma, así que una fila puede no corregir ninguna de las vulnerabilidades mostradas cuando su actualización solo corrige las que el filtro oculta. Una línea sobre la cuadrícula, **Filtrado también por**, nombra los filtros que no tienen columna en esta pestaña, y **quitar** los elimina. Los filtros **Estado** y **Alertas** no se aplican aquí. Un estado se cambia en la lista o en el panel de una CVE.

**Exportar** descarga las filas que cumplen los filtros como archivo CSV o Excel, en el mismo orden. El archivo añade las vulnerabilidades abiertas de cada fila, la versión posterior que corregiría más, los nombres de los servidores y las aplicaciones y, para un paquete, el motivo por el que algunas vulnerabilidades están por confirmar.

Una vez actualizado un servidor, registre su nueva versión exacta. Las vulnerabilidades corregidas dejan de contar para ese servidor.

### Qué tener en cuenta

- **Vulnerabilidades de la nueva versión**: las que solo se conocen en la nueva versión no se cuentan. Una vez registrada la actualización, la página las muestra como para cualquier versión.
- **Paquetes Linux**: en un servidor cuyos paquetes se examinan, las filas ya tienen en cuenta las correcciones de la distribución (consulte [Paquetes Linux](#linux-packages)). En otro servidor, un paquete Debian o RPM puede incluir ya la corrección con el número propio de la distribución, como `2.4.57-2+deb12u1`. Cuando el número instalado es el de un paquete, la fila indica **Actualizar el paquete**: actualícelo primero desde su repositorio. La descripción emergente y el panel lateral dan la versión en la que el editor lo corrigió, cuando se conoce. Las vulnerabilidades que corrige se cuentan en **Por confirmar**: puede que el repositorio de la distribución ya haya aportado la corrección, o que aún no la tenga. El filtro de **Por hacer** clasifica estas filas en **Actualización**. El seguimiento de seguridad de la distribución dice si la corrección ya está instalada.
- **Software con la búsqueda en curso**: cuando no se muestra nada y hay software que aún no se ha buscado por completo, la vista vacía dice cuántos productos. Mientras hay una búsqueda en curso, la línea inferior de las dos pestañas dice para cuántos productos de software, y si afecta a los paquetes Linux: hasta que termina, la lista y su exportación están incompletas.

## Cambiar el estado de varias filas

Con `infrastructure:member`, marque las filas que quiere cambiar. La casilla del encabezado selecciona todas las filas del filtro, incluidas las que aún no se han cargado; después puede desmarcar algunas. Un aviso sobre la cuadrícula indica cuántas filas están seleccionadas, y **Quitar la selección** la vacía.

**Cambiar el estado (n)** pide entonces:

- El **Estado** que se va a establecer.
- Una **Nota común**, opcional. Sin nota, cada fila conserva la suya.

Antes de que confirme, la ventana indica cuántas filas toca el cambio, en cuántas vulnerabilidades. Una fila encontrada después de este recuento queda como estaba. Por encima de 5000 filas, acote los filtros o seleccione menos filas.

Por ejemplo, para marcar todas las versiones sin registrar de PostgreSQL como no afectadas: filtre **Software** por PostgreSQL y **Versión** por **Sin registrar**, marque la casilla del encabezado, haga clic en **Cambiar el estado**, elija **No afectada** y escriba el motivo en la nota.

## Revisar una vulnerabilidad

Haga clic en una fila para abrir su vulnerabilidad en un panel lateral. Su encabezado queda visible, con el identificador CVE, la gravedad, el icono de información cuando la puntuación viene del editor, y el icono de alerta cuando la vulnerabilidad está explotada activamente. **Cerrar** (la cruz) o Esc cierra el panel. El panel abarca todas las tecnologías y versiones a las que afecta la vulnerabilidad. Verá, en este orden:

- **Software y versiones**: cada versión afectada, con su **Estado** y una nota. El número exacto ocupa el lugar de la versión. Cuando hay varios, una línea los enumera, por ejemplo «Instalado: 2.4.58 · 2.4.52 · 2.4 (número exacto desconocido)». Bajo cada versión, las insignias de las fuentes que la cotejaron, y una línea que dice qué fuente decidió, desde cuándo, y la versión que corrige la vulnerabilidad cuando la fuente la nombra. Por ejemplo: «Descartada por CVE.org el 27 dic 26: corregida en 13.2.9». **Por qué esta fila** abre los criterios de cada fuente en lenguaje claro, cada línea empieza por su fuente, por ejemplo «NVD: Identificador CPE a:apache:tomcat: versiones anteriores a 9.0.99» o «CVE.org: Apache Software Foundation · Apache Tomcat: versiones 9.0.0 a 9.0.98 afectadas». Cuando dos fuentes discrepan, la línea bajo la versión nombra ambas. Para una corrección anunciada por el editor, **Por qué esta fila** da la versión corregida, por ejemplo «Kadratis: corregida en 13.2.9», el enlace **Anuncio del editor** y el pasaje citado de esa página. Cuando su versión es anterior a la primera corrección, lo dice: «Kadratis: corregida a partir de 13.2.9. Su versión, 12.4.1, es anterior.» Este detalle ya está abierto cuando las fuentes discrepan, y muestra la lectura de cada una. Cuando falta un número exacto, la versión indica **Número exacto desconocido**: pase el cursor por encima para ver en qué servidores o aplicaciones.
- La descripción, cortada a tres líneas (**Ver más** muestra el resto), el vector CVSS y los enlaces de referencia (avisos del editor, parches).
- **Fuentes**: el estado de la vulnerabilidad en la NVD (**analizada**, **pendiente de análisis**, **no analizada**, **rechazada** o **aún no vinculada a este producto**), con un enlace a su ficha de la NVD. Cuando Kadratis ha leído la ficha del editor, una segunda línea indica quién la publicó y cuándo, su última actualización, y **Ver en CVE.org**.
- **Explotación**, cuando se conoce un catálogo, una puntuación EPSS o un identificador europeo. Consulte [Explotación](#exploitation).
- **Servidores**: cada servidor que tiene una versión afectada registrada en sí mismo, con la tecnología y su número exacto. Donde no se conoce ningún número, aparece la versión, seguida de «(número exacto desconocido)» cuando ese número ayudaría a decidir. Los servidores alcanzados a través de otro activo, como una máquina virtual en un host o un clúster a través de sus miembros, quedan ocultos tras un botón, por ejemplo **Mostrar también los 4 servidores alcanzados a través de otro activo**. Aparecen bajo su propio título, **A través de otro activo**, con el activo por el que se alcanzan. No se cuentan.
- **Aplicaciones**: cada aplicación que usa una versión afectada, listada una vez por versión o número exacto con sus servidores (tres como máximo, y después «y 2 más»). Una aplicación que declara la tecnología, o que se ejecuta en un servidor que la tiene registrada, va primero. Las demás quedan tras el mismo tipo de botón y no se cuentan.

Cuando ningún servidor o ninguna aplicación está afectado directamente, el panel lo indica, y el botón sigue mostrando los demás.

Una versión fuera de las alertas aparece atenuada, con sus servidores y aplicaciones. Cuando solo una parte está en las alertas, una línea encima de la lista indica cuántos, por ejemplo «3 servidores, de ellos 1 en las alertas».

Establezca el estado de cada versión:

| Estado | Significado |
|---|---|
| **Por revisar** | Nadie la ha examinado todavía |
| **Tratada** | La versión está parcheada, o hay una solución alternativa en marcha |
| **No afectada** | La vulnerabilidad no se aplica a su instalación |

Cuando la versión está en servidores, una línea bajo el estado dice a qué se aplica, por ejemplo «Se aplica a los 2 servidores en 13.2». La nota registra cómo, por ejemplo «parcheado el 12 de marzo, cambio CHG-123». Se guarda al salir del campo. El registro de auditoría conserva quién cambió un estado y cuándo. También puede pedir a [Kad](#preguntar-al-asistente) que cambie un estado.

Kadratis cambia un estado que usted eligió en un solo caso. Una fila **Tratada** vuelve a **Por revisar** cuando una nueva versión exacta pasa a estar afectada después de su decisión: por ejemplo, actualizó todos los servidores a 13.2.9 y después llega un servidor en 13.2.1. El panel lateral dice cuándo y para qué versión, el historial conserva el cambio, los responsables de TI reciben un correo sobre esa versión, y su nota se queda. Cuando una [importación del inventario](inventory-import.md) aporta esa versión, la fila vuelve a **Por revisar** sin correo. Una fuente que cambia sus datos sin afectar a una nueva versión, o un servidor que ya tenía y que cambia de versión, deja la fila como está. Una fila **No afectada** no se mueve nunca.

Cuando una versión deja de coincidir (la actualizó, la tecnología se retiró, una fuente cambió sus datos o descarta la versión), su fila ya no cuenta en ninguna parte:

- **Aún Por revisar, nunca anunciada por correo ni anotada**: la fila desaparece.
- **Aún Por revisar, ya anunciada por correo o anotada**: la fila se queda, en gris, para que pueda saber qué fue de ella. La lista la muestra cuando marca **Descartada** o **Ya no coincide** en el filtro de la columna **Coincidencia**. El panel lateral da el motivo.
- **Ya revisada**: la fila se queda, en gris, con su estado.

Una fila que se quedó vuelve tal cual si la versión coincide de nuevo.

## Explotación { #exploitation }

Una vulnerabilidad está **explotada activamente** cuando el catálogo de la CISA (Estados Unidos) o el de la Unión Europea la incluye, o ambos. Un icono de alerta aparece junto a la gravedad, en la lista y en el panel lateral. Su información emergente nombra los catálogos que incluyen la vulnerabilidad. Cuando la CISA registra un uso en campañas de ransomware, la información emergente lo indica.

El **EPSS** es la probabilidad de que la vulnerabilidad se explote en los próximos 30 días. [FIRST](https://www.first.org/epss) la calcula cada día. La columna **EPSS (%)** la muestra como porcentaje. El panel lateral añade el percentil de ese día cuando FIRST publica uno, y el día de la puntuación. El panel nombra el método: EPSS: FIRST.

El panel lateral muestra también el identificador **EUVD** cuando la correspondencia europea tiene uno, con el enlace **Ver en la base europea de vulnerabilidades (ENISA)**. La base europea de vulnerabilidades de la ENISA es el catálogo europeo que se usa al revisar vulnerabilidades en el ámbito de NIS2. El panel nombra la fuente: ENISA, base europea de vulnerabilidades.

La lista se abre con las vulnerabilidades explotadas activamente, y después las más graves. **Solo explotadas**, encima de la cuadrícula, conserva esas filas (`?exploited=1`). **Restablecer filtros** lo desactiva. La exportación y un cambio de estado en bloque lo siguen.

El correo a los responsables de TI anuncia una vulnerabilidad explotada de cualquier gravedad, en las versiones en las alertas, con las mismas reglas que las demás: publicada en los últimos 30 días, sobre un producto con el que la tecnología ya se comparaba, aún por revisar. Una vulnerabilidad ya detectada que entra después en un catálogo se anuncia una vez, como ahora explotada, si está en las alertas.

## Exportación

**Exportar** descarga las vulnerabilidades que cumplen los filtros como archivo CSV o Excel, una fila por fila de la cuadrícula, en su orden. El separador del archivo CSV y el nombre de la hoja siguen el idioma de su pantalla. Los títulos de las columnas y los valores fijos están en inglés en todos los idiomas. En el archivo Excel, las puntuaciones, el EPSS y las fechas son valores que Excel puede ordenar y filtrar. Su columna **Match** da `Version in range` (en pantalla, vacío), `Exact number unknown` (**Número exacto desconocido**), `To confirm: the sources disagree` (**Fuentes discrepan**), `Version not comparable` (**Por confirmar**), `Version unknown` (**Potencial**), `Ruled out` (**Descartada**) o `No longer matches` (**Ya no coincide**). Su columna **State** da `To review` (**Por revisar**), `Handled` (**Tratada**) o `Not affected` (**No afectada**). La columna **Source** da `NVD`, `CVE.org` o `Kadratis`, separados por comas cuando varias fuentes cotejaron la fila. Las tres últimas columnas son `Type`, `Software of`, que nombra las aplicaciones que siguen el software, y `Exact versions`, que enumera los números exactos instalados. `not recorded elsewhere` cierra esa lista cuando algunos servidores o aplicaciones no tienen ninguno. Por encima de 10 000 vulnerabilidades, acote primero los filtros.

## Notificaciones por correo electrónico

Tras cada comprobación, los responsables de TI de una tecnología reciben un correo sobre sus nuevas vulnerabilidades aún por revisar, en las versiones en las alertas. El correo incluye una vulnerabilidad a partir de la gravedad elegida en la [Configuración del panorama IT](it-ops-settings.md#vulnerabilities) (**Alta** por defecto), o con explotación conocida de cualquier gravedad:

- **Qué se anuncia**: una vulnerabilidad publicada en los últimos 30 días sobre un producto con el que la tecnología ya se comparaba, incluso la primera encontrada para ese producto, cuando alcanza esa gravedad o está incluida como explotada, o una vulnerabilidad conocida que acaba de subir a esa gravedad. Lo mismo vale para una vulnerabilidad que empieza a coincidir con una de sus versiones porque una fuente corrigió sus datos o Kadratis la compara mejor. Para una fila que solo aportan las correcciones anunciadas por los editores, los 30 días cuentan desde el día en que la corrección entró en el archivo, y la vulnerabilidad debe haberse publicado en los últimos 180 días. La que tiene explotación conocida se anuncia sea cual sea su antigüedad. Una vulnerabilidad **Tratada** que vuelve a estar por revisar sigue la misma regla de gravedad, sea cual sea su antigüedad, solo para la nueva versión. Una vulnerabilidad por confirmar que quedó fuera de los correos se anuncia cuando una fuente la confirma.
- **Qué no**: lo que acaba de añadir queda en silencio: una tecnología, un identificador CPE, un nombre CVE.org, o un servidor o una aplicación que vincula a una tecnología. La excepción es una vulnerabilidad **Tratada** que vuelve a estar por revisar, como se indica arriba. También quedan en silencio una tecnología retirada que vuelve a ponerse en servicio, la primera comparación de una tecnología con la lista CVE.org y la primera lectura de las correcciones anunciadas por los editores. Sus resultados esperan en esta página. Su espacio de trabajo también puede dejar fuera las vulnerabilidades por confirmar, salvo las que tienen explotación conocida.
- **Cuánto**: 25 líneas como máximo, una por tecnología y vulnerabilidad. Cada CVE citada abre su detalle. **Abrir las vulnerabilidades** abre esta página con todas las vulnerabilidades del correo, en todos los estados, incluidas las que pasan de las 25 líneas. Encima de la lista aparece entonces **Anunciadas por un correo · quitar**: **quitar** elimina este filtro.
- **Cuántas veces**: cada persona recibe aviso de una vulnerabilidad en una tecnología una sola vez por versión. Un servidor que pasa a otra versión que sigue afectada no envía nada, como tampoco una versión exacta que usted introduce para un servidor ya anunciado. Una versión que pasa a estar afectada en una comprobación, por ejemplo porque una primera corrección era incompleta, se anuncia. Una vulnerabilidad que quedó fuera en su comprobación se anuncia más tarde solo si su gravedad sube a la elegida, si una fuente la confirma o si pasa a tener explotación conocida. Una fila descartada que vuelve a coincidir se anuncia por segunda vez solo si un correo le había dicho que estaba descartada. Si entretanto se supo que la vulnerabilidad se explota, un correo lo dice. Cuando se descarta una vulnerabilidad que se le anunció, el correo siguiente lo dice en una línea.
- **Cuando un correo no se pudo enviar**: Kadratis lo envía de nuevo en las comprobaciones siguientes, durante 7 días. Antes vuelve a comprobar los permisos y la configuración de notificaciones de la persona, y el estado de las vulnerabilidades: las revisadas desde entonces, o sacadas de las alertas, quedan fuera. [Fuentes externas](external-feeds.md#estado-de-las-lecturas) muestra los correos pendientes y la causa del último fallo.

Los destinatarios son los responsables de TI de la tecnología cuya cuenta está activa y que pueden leer la infraestructura. Para el software seguido de una aplicación, son los responsables de TI de las aplicaciones en servicio que lo siguen. Cuando una tecnología o una aplicación no tiene ningún responsable de TI con la cuenta activa, el correo va a las personas elegidas en **Avisar cuando no hay responsable**, en la [Configuración del panorama IT](it-ops-settings.md#vulnerabilities), si pueden leer la infraestructura. La línea indica entonces «Sin responsable de TI». Al principio no hay nadie elegido, así que no se avisa a nadie. No sale ningún correo por las utilidades ni por los paquetes Linux. Cada uno los recibe cuando **Notificaciones por correo electrónico** está activado en su configuración de notificaciones (al principio está desactivado), y puede desactivar solo estos en **Notificaciones de tecnologías**. Consulte [Mi cuenta](my-account.md#notificaciones). No sale ningún correo mientras el envío de correo no esté configurado en su instalación.

## Dónde aparecen también las vulnerabilidades

- **Lista de tecnologías**: la columna **Vulnerabilidades por revisar**, en naranja cuando algunas son críticas o altas. Consulte [Tecnologías](technologies.md#trabajar-con-la-lista).
- **Espacio de trabajo de la tecnología**: la pestaña **Vulnerabilidades**. Consulte [Tecnologías](technologies.md#vulnerabilities).
- **Ficha de utilidad**: la sección **Vulnerabilidades**. Consulte [Utilidades](utilities.md#record).
- **Listas de activos y aplicaciones**: la columna **Vulnerabilidades por revisar**. Consulte [Activos](assets.md#working-with-the-list) y [Aplicaciones](applications.md#working-with-the-list).
- **Fichas de activo y aplicación**: la pestaña **Vulnerabilidades** y la insignia de vulnerabilidades graves en el encabezado. Consulte [Activos](assets.md#asset-vulnerabilities) y [Aplicaciones](applications.md#application-vulnerabilities).
- **Panel de control**: el mosaico **Vulnerabilidades del parque**. Consulte [Mi panel de control](my-dashboard.md#vulnerabilities).
- **Kad**: el asistente responde a preguntas sobre vulnerabilidades y cambia su estado. Consulte [Preguntar al asistente](#preguntar-al-asistente).

## Preguntar al asistente

[Kad](ai-assistant.md) lee las vulnerabilidades con los mismos derechos que esta página. Cuenta las filas y las CVE distintas, como la página, conserva las tecnologías en uso en el parque cuando usted lo pide, y dice cuándo leyó Kadratis cada fuente por última vez y cuáles están desactualizadas. Para una tecnología, solo dice que no hay ninguna vulnerabilidad conocida después de una búsqueda que se completó, y si no, da el motivo. También dice dónde falta un número exacto y qué vulnerabilidades podría aclarar, y compara dos fichas de la misma versión, CVE por CVE. Pregunte, por ejemplo: «¿Cuántas vulnerabilidades críticas quedan por revisar en PostgreSQL, por versión?» o «¿Qué CVE explotadas alcanzan APP-4?»

Kad también responde a partir de la pestaña **Por actualizar**, con las mismas filas en el mismo orden. Pregunte, por ejemplo: «¿Qué deberíamos actualizar primero?» o «¿Qué actualizaciones necesita AST-12?» Indica la versión a la que pasar, lo que corrige, lo que queda por confirmar o abierto, y los servidores y las aplicaciones afectados.

Con `infrastructure:member`, Kad también cambia el estado de las filas, y cada cambio llega como una vista previa que usted aprueba:

- Nombre una CVE para cambiar todas sus filas, o añada una tecnología, o una tecnología y una versión.
- O describa las filas con los filtros de la página, por ejemplo las filas críticas de una tecnología.
- Dé una nota para escribirla en cada fila. Sin nota, cada fila conserva la suya.

Un cambio abarca 5000 filas como máximo, como **Cambiar el estado**. La vista previa dice cuántas filas y CVE cambian, y cuántas están fuera de las alertas. Cuando filas que ya no coinciden vuelven a **Por revisar**, las cuenta: no vuelven a la lista. Cuando usted no nombra ninguna versión, Kad deja como están las filas aún **Por revisar** que ya no coinciden. **Aceptada** no es un estado: Kad propone **Tratada** con una nota como «riesgo aceptado», o **No afectada**, y espera su elección. Pida a Kad que deshaga un cambio que hizo en la conversación. Lo rechaza cuando una fila cambió desde entonces.

Pregunte, por ejemplo: «Marca CVE-2024-3094 como no afectada en TEC-3 versión 5.6, el paquete no está instalado» o «Pasa las filas críticas de PostgreSQL 14 a tratada con la nota "parcheado en marzo"».

El nuevo cotejo (**Actualizar**) se queda en la sección **Vulnerabilidades** de la tecnología. Consulte [Tecnologías](technologies.md#vulnerabilities).

## Consejos

- **Rellene los identificadores CPE**: la mayoría de las tecnologías del catálogo ya los traen, incluidos los sistemas operativos. Para las demás, busque el producto en el diccionario CPE del NIST.
- **Añada los nombres CVE.org**: aportan vulnerabilidades que la NVD no ha analizado. Muchas tecnologías del catálogo ya los traen.
- **Registre las versiones**: un servidor o una aplicación sin versión está potencialmente afectado por muchas más vulnerabilidades, lo que oculta la exposición real.
- **Escriba la nota**: quien lea la vulnerabilidad después verá lo que se hizo.
