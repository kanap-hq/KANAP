# Sincronización con Netbox

[Netbox](https://netboxlabs.com/docs/netbox/) describe su infraestructura física y virtual: equipos, máquinas virtuales, racks, sitios, direcciones. Kadratis lee ese inventario y mantiene sus propios activos alineados con él.

El reparto de responsabilidades es deliberado. Netbox sigue siendo la referencia para los equipos que describe, así que el nombre, el número de serie, la posición en el rack o la dirección principal vienen siempre de ahí. Kadratis conserva la capa de negocio alrededor de cada activo: entorno, aplicaciones, contratos y costes, soporte, fechas, relaciones, notas. Deja de reescribir el inventario y conserva todo lo que Netbox no conoce.

## Dónde encontrarlo

- Módulo: **Panorama IT**
- Ruta: **Panorama IT > Importación del inventario**, vista **Netbox**, para revisar y aplicar. Las correspondencias están en **Panorama IT > Configuración**, pestaña **Netbox**.
- Dirección: `/it/inventory?source=netbox` para la revisión, `/it/settings/netbox` para las correspondencias. La dirección anterior `/it/netbox` abre la revisión, y `/it/settings?tab=netbox` abre la pestaña.
- Configuración de la conexión: **Administración > Integraciones**
- Permiso: `infrastructure:admin`, para la tarjeta de conexión, la revisión y la pestaña **Netbox**. Con este permiso, la entrada **Configuración** del menú del Panorama IT aparece aunque usted no vea las listas de la pestaña **Listas**.
- Disponible en la nube y en la edición on-premise. No hay ningún indicador de funcionalidad que activar.

---

## Antes de empezar

**Una instancia de Netbox accesible para Kadratis.** Kadratis llama a Netbox desde el servidor, no desde su navegador. La dirección que introduzca tiene que resolverse y responder desde donde se ejecuta Kadratis. En la edición en la nube, esa dirección debe ser pública: una dirección privada o interna se rechaza al guardar la conexión, y de nuevo antes de cada llamada. En la edición on-premise, una dirección de su propia red es exactamente lo que se espera.

**Un token de API con acceso de lectura.** En Netbox, abra el menú de usuario arriba a la derecha, luego **API tokens**, y cree uno. Basta con un token de solo lectura: Kadratis nunca escribe nada en Netbox. Póngale una descripción para reconocerlo más tarde, y rótelo como haría con cualquier otra credencial de servicio.

**Una decisión sobre el certificado.** Si su Netbox usa un certificado en el que Kadratis no confía, normalmente un certificado autofirmado o interno, puede activar **Ignorar los errores de certificado**. La conexión sigue cifrada, pero el certificado deja de comprobarse, así que úselo solo con un certificado que conozca y en el que confíe, en una red que controle. En un Netbox público, instale un certificado de confianza en su lugar.

---

## Conectar Kadratis con Netbox

Vaya a **Administración > Integraciones** y abra la tarjeta **Inventario de Netbox**.

| Campo | Qué introducir |
|-------|----------------|
| **Activar la sincronización con Netbox** | El conmutador maestro. Cuando está desactivado, Kadratis no llama nunca a Netbox, ni a mano ni de forma programada. |
| **Dirección de Netbox** | La dirección que usa para abrir Netbox en el navegador, por ejemplo `https://netbox.example.com`. Vacíela y guarde para quitar la conexión. |
| **Token de API** | El token que creó en Netbox: abra el menú de usuario arriba a la derecha, luego **API tokens**. Basta con un token de solo lectura. Un token guardado no se vuelve a mostrar: el campo muestra puntos, con **Reemplazar** al lado para introducir uno nuevo. Una dirección nueva vacía el token guardado: el campo lo vuelve a pedir. |
| **Tiempo de espera de las solicitudes (segundos)** | Cuánto esperar a Netbox antes de abandonar, entre 5 y 120. Déjelo vacío para usar 30. |
| **Entorno de los nuevos activos** | Se aplica a los activos que crea esta integración. Después no se cambia nunca. |
| **Ignorar los errores de certificado** | Desactivado de forma predeterminada. Véase más arriba. |
| **Sincronización automática** | Se ejecuta cada hora y aplica los cambios por su cuenta. Déjela desactivada hasta que la primera ejecución le parezca correcta. |

El icono de información junto a un campo indica dónde encontrar su valor.

**Probar** hace una llamada de solo lectura con los valores de la tarjeta, guardados o no, en cuanto la dirección y el token están introducidos. La línea de estado arriba a la derecha de la tarjeta indica el resultado: «Última prueba correcta el …» con la versión de Netbox encontrada, o el motivo del fallo. Ejecútela después de cada cambio de dirección o de token. La prueba de los valores guardados se conserva y vuelve a mostrarse cuando regresa a la página, con la versión o el motivo; la prueba de valores sin guardar se muestra hasta que sale de la página. Sin prueba, la línea de estado indica **Guardado, aún sin probar** o **Nunca probado**, y **Cambios sin guardar** mientras la tarjeta tenga cambios. **Guardar** está disponible en cuanto algo cambia. Una vez guardada la configuración, la tarjeta ofrece un enlace **Configurar la sincronización**, que lleva a la pestaña **Netbox** de **Panorama IT > Configuración**.

**Quitar la conexión.** Vacíe la dirección, guarde y confirme. Kadratis elimina la dirección y el token, desactiva la conexión y la sincronización automática, y escribe una entrada en el registro de auditoría. Los activos importados se conservan, con su vínculo a Netbox, y también sus correspondencias, salvo las de los clústeres. Una nueva conexión le pide que rehaga las de los clústeres y vuelve a empezar con una sincronización que usted aplica antes de que se reanude la ejecución horaria.

---

## Elegir qué se importa

La pestaña **Netbox** de **Panorama IT > Configuración** contiene cuatro tablas. Las dos primeras deciden todo el alcance de la importación.

- **Rol de Netbox > Tipo de activo**. Cada rol de equipo que Netbox conoce recibe un tipo de activo, o **No importar**.
- **Sitio de Netbox > Ubicación**. Cada sitio de Netbox recibe una de sus ubicaciones, o **No importar**.

Todo lo que quede en **No importar** se omite: sus objetos no se crean nunca, no se actualizan nunca y no se señalan nunca como ausentes. Así deja fuera las regletas, los paneles de parcheo o un sitio de laboratorio, mientras importa los servidores que están al lado.

Un tipo de activo elegido para un rol está en uso mientras la correspondencia esté guardada. La lista **Tipos de activo** de **Panorama IT > Configuración** menciona las correspondencias de roles de Netbox entre sus usos y no lo elimina, y restaurar las listas predeterminadas lo conserva. Cambie primero la correspondencia.

Una fila adicional acompaña a los roles: **Máquinas virtuales**. Todas las máquinas virtuales que contiene Netbox pasan por esa única fila, sea cual sea el rol que Netbox les dé, así que una sola decisión cubre el conjunto. Una máquina virtual toma el sitio de su clúster cuando no lleva uno propio.

Cada fila muestra cuántos equipos y máquinas virtuales cubre, de modo que puede ver qué va a traer una elección. Cuando un nombre de Netbox coincide claramente con uno suyo, la fila viene rellenada y marcada como **Sugerido**. Una sugerencia es solo una propuesta: nada se usa hasta que se guarda. Una elección se guarda en cuanto la hace. Una sugerencia solo se guarda si la conserva. Mientras haya sugerencias pendientes, un aviso en la parte superior de la pestaña indica cuántas son, con **Conservar las sugerencias** al lado. Mientras no haya ningún rol o ningún sitio guardado, la revisión lo indica y le devuelve a esta pestaña.

Asignar un sitio de Netbox también trae sus ubicaciones de Netbox como sub-ubicaciones de la ubicación que haya elegido. Solo las ubicaciones de primer nivel de ese sitio, y solo aquellas en las que realmente se encuentra un equipo importado. Un equipo situado más abajo, en «Edificio A > Planta 1 > Sala 101», se asocia a «Edificio A»: Kadratis registra dónde está un equipo al nivel de un sitio y un edificio, no de una sala. No hay nada que configurar para esto.

### Sistemas operativos

La tercera tabla asocia cada plataforma de Netbox con una tecnología. Netbox dice «Debian 12» donde sus tecnologías tienen Debian con su versión «12 (Bookworm)», y es aquí donde se unen los dos. Cada fila indica cuántos objetos usan esa plataforma.

La lista ofrece sus tecnologías de la familia **Sistema operativo**, solas y con cada una de sus versiones, y después los sistemas operativos del catálogo de tecnologías que aún no ha añadido. El valor que se guarda es el nombre de la tecnología, con su versión cuando elige una. En la siguiente ejecución, Kadratis registra esa tecnología y esa versión como sistema operativo del servidor, y añade a sus tecnologías una entrada del catálogo cuando ha elegido una.

Las filas vienen rellenadas cuando Kadratis ve la respuesta: el mismo nombre, o la única opción cuyo nombre empieza por el nombre de la plataforma. «Debian 12» sugiere «Debian 12 (Bookworm)». Como en las otras tablas, una sugerencia solo cuenta una vez guardada.

Esta tabla no es un filtro. Una plataforma que quede en **Sin correspondencia** nunca deja nada fuera de la importación. El equipo entra y su sistema operativo se queda tal como está. Asocie la plataforma más tarde y la siguiente ejecución rellena el campo.

Netbox concede permisos de lectura por tipo de objeto, así que un token autorizado a leer equipos, roles y sitios puede aun así tener vedadas las plataformas. Los roles y los sitios siguen funcionando y la importación no se ve afectada. Solo esta sección queda vacía, y dice por qué.

### Clústeres { #clusters }

La sección **Clústeres** asocia cada clúster de Netbox con un clúster de su espacio de trabajo: un activo marcado como clúster y en servicio. Cada fila muestra cuántas máquinas virtuales contiene el clúster de Netbox. Se sugiere un clúster con el mismo nombre y, como en el resto, una sugerencia solo cuenta una vez guardada.

En la siguiente ejecución, cada máquina virtual de un clúster asociado se añade a las relaciones **Contiene** del clúster correspondiente. Una tecnología instalada en el clúster llega entonces a la máquina y a las aplicaciones alojadas en ella. Una máquina cuyo único cambio es su clúster aparece en **Por actualizar**, con una línea **Clúster**. Una máquina que crea la ejecución entra en su clúster de inmediato.

Cuando un host miembro del clúster asociado contiene hoy la máquina, vincularla al clúster sustituye el vínculo del host. La revisión lo muestra en la fila de la máquina, con una línea **Ubicación** del host al clúster. Consulte [Máquinas virtuales en un clúster](assets.md#virtual-machines-on-a-cluster).

Fuera de ese caso, la importación solo añade:

- Una máquina que ya está en otro clúster se queda ahí. La ventana **Qué va a cambiar** lo indica antes de aplicar, para que pueda quitar esa relación a mano si está desfasada.
- Cambiar una correspondencia añade las máquinas al nuevo clúster y las mantiene en el antiguo.
- Una máquina que saca de su clúster vuelve en la siguiente ejecución, mientras esté en ese clúster de Netbox y la correspondencia exista. Para sacarla de forma definitiva, quite primero la correspondencia y después la relación.

Un clúster de Netbox que quede en **Sin correspondencia** no vincula nada y no bloquea la importación. La ventana **Qué va a cambiar** lo menciona una vez. Una correspondencia con un activo eliminado, retirado o que ya no es un clúster tampoco vincula nada, y cada ejecución la señala como aviso. No le impide guardar las demás correspondencias.

Los hosts no se vinculan: los miembros de un clúster los sigue gestionando usted desde la ficha del clúster. Si el token de API no puede leer los clústeres, la sección lo indica y el resto de la pestaña sigue funcionando.

---

## La primera sincronización

En la pestaña **Netbox**, haga clic en **Sincronizar ahora**, o abra **Panorama IT > Importación del inventario** y elija **Netbox**. Kadratis lee Netbox y muestra lo que ha encontrado, sin escribir nada. **Volver a leer Netbox** actualiza las listas.

Los objetos se reparten en cuatro listas.

**Por decidir**

- **Por decidir**: objetos sobre los que Kadratis no decide por su cuenta. No les pasa nada hasta que usted los resuelva.
- **No se han podido guardar**: objetos que una ejecución anterior no pudo escribir, con el motivo. Se intentan de nuevo en el próximo **Aplicar**.
- **Ausentes de Netbox**: activos que una ejecución anterior vinculó y cuyo objeto de Netbox ha desaparecido. Consulte [Ausentes de Netbox](#ausentes-de-netbox).

**Listo**

- **Por crear**: objetos sin equivalente en su espacio de trabajo.
- **Por actualizar**: objetos asociados a un activo existente que difiere. Cada uno enumera los campos que cambian, como `antes → después`.
- **Ya no están en Netbox**: activos cuyo objeto acaba de desaparecer. **Aplicar** toma nota y después usted decide qué hacer con el activo.

**Descartado** agrupa por motivo los objetos que se dejan fuera: rol sin correspondencia, sitio sin correspondencia, sin nombre en Netbox, ignorado por usted. Haga clic en un motivo para ver los primeros nombres. Lo que acaba de descartar está en **Ignorado por usted**, en **Se dejan fuera en el próximo Aplicar**, y **Aplicar** registra esa decisión. **Vinculado** enumera los objetos ya unidos a un activo.

### Corregir las listas antes de aplicar

Kadratis reconoce un activo por su número de serie, su nombre de host o su nombre. Un equipo que usted ha renombrado, sin ninguno de estos datos en común, aparece en **Por crear** y se crearía por segunda vez. Resuélvalo antes. Una primera asociación indica en qué se basa («Reconocido por su número de serie»), para que pueda detectar un error.

- **Aceptar**: toma el activo propuesto, cuando solo hay uno.
- **Elegir otra cosa**: busque el activo correcto o elija **Activo nuevo**. Un objeto vinculado pasa a **Por actualizar** y muestra lo que Netbox va a cambiar en ese activo.
- **Descartar**: el objeto queda fuera de esta sincronización y de las siguientes. Ningún activo se modifica. Sale de **Listo** de inmediato y pasa a **Descartado**, motivo **Ignorado por usted**.
- **Retomar**: anula su decisión.

Marque varias filas para aceptarlas o descartarlas juntas. Las teclas y **Deshacer** son las mismas que para el software: consulte [Decidir](inventory-import.md#decidir). Un objeto ya vinculado por una ejecución anterior no tiene botón: está resuelto, y la fila solo muestra lo que cambia.

Sus decisiones se conservan en la pestaña abierta del navegador hasta que aplica. El navegador le avisa antes de cerrar o recargar la pestaña, porque se perderían. Una vez aplicadas, se mantienen: la sincronización automática sigue los vínculos que usted ha creado.

### Aplicar

Haga clic en **Aplicar**. La ventana **Qué va a cambiar** indica el número de objetos que se van a crear y actualizar, las sub-ubicaciones afectadas y los avisos, por ejemplo un sistema operativo que Kadratis no encuentra entre sus tecnologías. Haga clic en **Aplicar** en la ventana para escribirlos. Los objetos que ya son idénticos no se tocan.

Un inventario grande se revisa en lotes de 500. El botón pasa a ser **Aplicar este lote**, y el lote siguiente se lee por sí solo cuando el primero está escrito. Una sincronización que usted inicia solo crea o modifica objetos que se le han mostrado.

La aplicación se ejecuta en segundo plano. La página la sigue y se actualiza sola al terminar.

---

## Cómo se asocian los objetos a los activos existentes

Una primera importación en un Kadratis ya poblado tiene que encontrar los activos que usted ya tiene en lugar de duplicarlos. Kadratis prueba cuatro cosas, en orden, y se detiene en la primera que encuentra algo:

1. **Un vínculo existente**. El objeto ya se asoció a un activo en una ejecución anterior.
2. **El número de serie**. Sobrevive a un cambio de nombre en cualquiera de los dos lados.
3. **El nombre de host**, tomado entero. `par-esx-01.example.com` en Netbox es el activo cuyo nombre de host está escrito así. También es el activo `par-esx-01` cuando `example.com` es uno de sus dominios, porque ese sufijo lo declaró usted mismo.
4. **El nombre del activo**, ignorando mayúsculas, leído de la misma manera.

Si un paso encuentra exactamente un activo, esa es la asociación. Si encuentra varios, Kadratis se detiene ahí y clasifica el objeto en **Por decidir** con los candidatos enumerados. Nunca fusiona por conjetura.

**Dos señales son propuestas, nunca asociaciones.** Cuando ninguno de los cuatro pasos identifica el objeto, Kadratis busca un parecido en lugar de crear sin más.

- **Un nombre que empieza igual.** Un activo cuyo nombre o nombre de host solo coincide con la primera parte del nombre de Netbox, hasta el primer punto, se ofrece como candidato. En un inventario que nombra los equipos `dl3.robot-15ms.ie2000`, esa primera parte es un edificio y no una máquina, y un único activo llamado `dl3` absorbería toda la planta sin hacer ruido.
- **Una dirección ya asignada.** Un activo que ya lleva la dirección principal del objeto se ofrece del mismo modo. Las direcciones se reutilizan, se comparten entre los miembros de un clúster o simplemente están obsoletas.

En los dos casos el objeto no se crea. Pasa a **Por decidir** con ese activo como sugerencia, bajo «Un activo tiene un nombre parecido. Decida si es el mismo equipo.» o «Un activo ya usa la dirección...», y un clic lo resuelve. Ninguna de las dos señales vincula nada por sí sola, ni siquiera cuando se encuentra un único activo: un vínculo equivocado dejaría que Netbox sobrescribiera el activo equivocado. La sincronización automática sigue la misma regla y no escribe nada para un objeto así, de modo que un equipo nuevo de Netbox nunca se convierte en un duplicado a sus espaldas.

Otras dos reglas mantienen el resultado limpio:

- **Un activo pertenece a un solo objeto de Netbox**, y al revés. La base de datos lo impone. Un activo que ya pertenece a otro objeto queda fuera del alcance de todo lo demás, y vincular un activo ya ocupado se rechaza con un mensaje que nombra el objeto que lo retiene. Si dos objetos de Netbox llegan al mismo activo libre, ambos se le envían para que decida.
- **Un equipo eliminado y recreado en Netbox se recupera.** Vuelve con un identificador de Netbox nuevo, así que el registro antiguo pasa a ausente, libera su activo, y el objeto nuevo lo retoma por nombre de host en la misma ejecución. Si otro objeto se ha quedado con ese activo mientras tanto, el equipo que vuelve se trata como un objeto nuevo.

---

## Qué campos gestiona Netbox

| Gestionado por Netbox | Sigue siendo suyo |
|-----------------------|----------------------------|
| Nombre | Entorno |
| Nombre de host y dominio | Notas y descripción |
| Número de serie | Fechas, soporte y garantía |
| Fabricante y modelo | Contratos y costes |
| Ubicación en el rack y unidad de rack | Aplicaciones alojadas en el activo |
| Dirección IP principal | Conexiones y otras relaciones |
| Sistema operativo | Adjuntos, tareas, incidentes |
| Ciclo de vida | Todo lo demás del activo |
| Ubicación | |
| Sub-ubicación | |

En un activo vinculado a Netbox, un campo gestionado aparece como **Gestionado por Netbox** y no se puede editar. Cámbielo en Netbox y la siguiente ejecución lo trae. Todo lo demás del activo sigue siendo editable como siempre.

**Cuando también se lee el inventario de GLPI, el sistema operativo viene de GLPI.** Netbox conserva los demás campos y vuelve a dar el sistema operativo cuando GLPI ya no ve el servidor. Vea [GLPI y Netbox juntos](inventory-import.md#glpi-y-netbox-juntos).

**Solo se bloquean los campos que Netbox rellena de verdad para ese objeto.** Netbox no tiene noción de dominio, un equipo a menudo no tiene plataforma y a veces no tiene dirección principal. Esos campos quedan para que los complete usted y, como una sincronización nunca escribe un valor vacío, lo que escriba ahí nunca se sobrescribe. La página del activo lo dice en una línea: «Netbox rellena los campos que proporciona. Los demás puede completarlos usted.»

Cada ejecución actualiza esa lista, incluso en un objeto en el que no cambió nada. Añada una plataforma en Netbox y el sistema operativo se retoma en la siguiente ejecución, y queda bloqueado a partir de ahí. Un activo importado antes de este comportamiento mantiene todos sus campos bloqueados hasta su próxima sincronización.

La página del activo lleva además una línea **Origen**: cuándo se hizo la última sincronización, un enlace **Abrir en Netbox**, y un aviso cuando el objeto ya no está.

### Reglas que conviene conocer

**Un valor vacío en Netbox nunca borra un valor existente.** Si Netbox no tiene número de serie y el activo sí, se conserva el número de serie. Solo se escribe un valor que Netbox tenga de verdad.

**Las ediciones manuales se corrigen.** Cada ejecución compara con los valores reales del activo, así que un campo gestionado que se haya cambiado por otra vía se vuelve a alinear en la siguiente ejecución.

**Un punto solo es un dominio si usted lo dice.** Un nombre de Netbox se divide en nombre de host y dominio cuando termina con un sufijo DNS de su lista de dominios, en **Panorama IT > Configuración**. Gana el sufijo más largo, así que un nombre acabado en `corp.example.com` toma ese dominio y no `example.com`. Todo lo demás es simplemente un nombre: `dl3.robot-15ms.ie2000` pasa a ser el nombre de host tal cual, puntos incluidos, y el dominio queda intacto. No se señala nada, porque no hay nada que corregir. Para que se reconozca un sufijo, añada el dominio en la configuración: la siguiente ejecución divide el nombre por sí sola.

Los activos importados antes de esta regla, cuyo nombre de host se cortaba en el primer punto, los corrige la siguiente ejecución. La corrección aparece en la revisión como un cambio de nombre de host cualquiera.

**Los cambios de nombre se entienden.** Una diferencia de mayúsculas no es un cambio de nombre. Un sufijo de dominio que usted haya declarado, tampoco: `PAR-ESX-01` y `par-esx-01.example.com` son la misma máquina que `par-esx-01` cuando `example.com` es uno de sus dominios.

**El ciclo de vida sigue una tabla fija.**

| Estado en Netbox | Ciclo de vida |
|------------------|------------------------|
| Planned, Staged, Inventory | Propuesto |
| Active, Offline, Failed, Paused | Activo |
| Decommissioning | Obsoleto |
| Cualquier otro | Se deja sin cambios, con un aviso |

**Offline, Failed y Paused siguen a la vista.** El ciclo de vida se mantiene en Activo, porque el equipo sigue en servicio sobre el papel. Kadratis conserva el estado de Netbox y lo muestra como un aviso: en el activo, junto a su origen («Estado en Netbox: Averiado»), en la lista **Vinculado** y entre los avisos que se muestran antes de aplicar. Si en Netbox solo cambia este estado, el activo no se reescribe.

Una sincronización nunca pone un activo en **Retirado**. Retirar un equipo es una decisión que toma usted, desde la lista **Ausentes de Netbox**.

**El entorno se establece una sola vez.** Los activos nuevos reciben el entorno elegido en la tarjeta de la integración. Las ejecuciones posteriores no lo tocan nunca, así que puede corregirlo y se queda corregido.

**Los valores que Kadratis no conoce se omiten, nunca se inventan.** Un estado de ciclo de vida sin equivalente, o un sistema operativo sin correspondencia en **Correspondencias** y sin tecnología de ese nombre en la familia **Sistema operativo** ni en el catálogo, se deja sin cambios y se señala como aviso. Asocie la plataforma, o añada la tecnología, y vuelva a ejecutar. Una dirección principal IPv6 se deja fuera igual, con el aviso «La dirección principal es una dirección IPv6, que todavía no se importa.».

**Las sub-ubicaciones se comparten entre equipos.** Una sub-ubicación es una sola fila en una ubicación, y cada activo colocado ahí apunta a ella. Renombrar la ubicación de Netbox renombra esa única fila, así que todos los equipos que la llevan siguen a la vez, incluidos los que usted mismo haya clasificado ahí. Nada se mueve activo por activo.

**Una sub-ubicación creada a mano se adopta, no se duplica.** Cuando una ubicación de Netbox tiene el mismo nombre que una sub-ubicación que ya usa en esa ubicación, Kadratis vincula las dos: su fila conserva su identidad, adopta la grafía de Netbox y queda marcada como **Netbox** a partir de entonces. Sus activos se quedan donde están.

**Nunca se elimina nada.** Una ubicación retirada de Netbox deja su sub-ubicación en su sitio, con los activos que la llevan. Una sub-ubicación vinculada a Netbox sigue siendo editable: renómbrela o elimínela y la siguiente ejecución la vuelve a alinear, creándola de nuevo si un activo todavía la necesita.

**Un equipo sin ubicación conserva su sub-ubicación.** Solo se escribe una ubicación que Netbox comunique de verdad, la misma regla que para cualquier otro campo gestionado. Las máquinas virtuales no reciben ninguna: una máquina virtual de Netbox no lleva ubicación.

**Dos ubicaciones con el mismo nombre en un mismo sitio.** Netbox permite «Sala técnica» y «sala técnica» una junto a otra, Kadratis no. La primera que se importa gana, y la otra se señala como aviso. Lo mismo ocurre cuando dos sitios de Netbox están asignados a la misma ubicación y ambos contienen una ubicación con el mismo nombre.

**Si Netbox no devuelve sus ubicaciones**, la ejecución continúa con los equipos y deja todas las sub-ubicaciones intactas, con una nota que lo indica antes de aplicar. Una asignación parcial sería peor que ninguna.

**Un activo nuevo toma el proveedor de su ubicación** cuando ese proveedor existe en su configuración IT, y «Otro» en caso contrario. Netbox no tiene noción de proveedor de alojamiento.

**Una ejecución que falla sin parar se detiene.** Después de 10 objetos seguidos que no se han podido guardar, la ejecución se detiene y se declara fallida, en vez de llenar la lista de filas en error y luego anunciar que todo ha ido bien.

**Una lectura parcial no marca nada como ausente.** Si Netbox contiene más páginas de las que Kadratis lee en una ejecución, no se señala nada como ausente y un aviso acompaña al resultado.

**Un reinicio del servidor no bloquea la página.** **Sincronizar ahora** vuelve a funcionar de inmediato; una ejecución interrumpida por el reinicio se declara detenida sin haber terminado.

---

## Sincronización automática

Active **Sincronización automática** en la tarjeta de la integración y Kadratis ejecuta el mismo trabajo cada hora, aplicando los cambios sin vista previa. El conmutador es por espacio de trabajo, y solo se visitan los espacios de trabajo que lo han activado. El trabajo horario nunca hace la primera importación: empieza cuando usted ha aplicado una sincronización y esta ha terminado sin errores. Hasta entonces el conmutador puede estar activado sin que se ejecute nada. Una dirección que lleva a otro servidor Netbox cuenta como una nueva primera importación. Cada activo se reconoce por su número de serie, o por su nombre cuando no tiene. Los demás vuelven a pasar por la revisión, y usted rehace las correspondencias de los clústeres. El trabajo horario también queda en pausa mientras una revisión no ha terminado y haya objetos esperando su lote, porque importaría lo que nadie ha leído. Se reanuda en cuanto una sincronización que usted aplique no deje nada en espera.

Los objetos que necesitan una decisión no se resuelven nunca de forma automática. Se acumulan en **Por decidir** y le esperan.

Las sub-ubicaciones también las crea y renombra la ejecución automática. Un espacio de trabajo cuyo primer import ya está hecho las recibe en la siguiente ejecución horaria, sin vista previa previa.

Una ejecución manual y una ejecución programada no pueden solaparse: si ya hay una en marcha, la otra no hace nada para ese espacio de trabajo y vuelve a intentarlo más tarde. En la edición en la nube, un espacio de trabajo con la suscripción congelada o con la prueba caducada se omite hasta que se resuelva la suscripción. Las instalaciones on-premise no se ven afectadas.

---

## La pestaña Netbox

La pestaña **Netbox** de **Panorama IT > Configuración** muestra la última ejecución: cuándo fue, si se inició a mano o de forma automática, cuánto duró, su resultado, y cuántos objetos están vinculados o necesitan atención. **Sincronizar ahora** abre la revisión. Debajo están las cuatro tablas de correspondencias.

## La lista Vinculado

En la revisión, **Vinculado** muestra cada objeto unido a un activo, con su tipo, su activo, el último mensaje y la fecha en que se vio por última vez. El campo de búsqueda busca en el nombre de Netbox, el nombre del activo y la referencia del activo. Haga clic en el nombre para abrir el objeto en Netbox, o en el activo para abrir su ficha.

## Ausentes de Netbox

**Kadratis nunca elimina un activo.** Cuando un objeto desaparece de Netbox, el activo, sus vínculos y su historial se quedan exactamente como están. El objeto aparece en **Por decidir**, dentro de **Ausentes de Netbox**:

- **Retirar ya** pone el ciclo de vida del activo en Retirado y conserva todo lo demás. Le pide confirmación y lo escribe de inmediato, sin esperar a **Aplicar**.
- **Descartar** deja el activo como está y quita el objeto de la lista.

En **Descartado**, motivo **Ignorado por usted**, **Retomar** devuelve un objeto a las listas.

Se aplican dos salvaguardas. No se señala nada como ausente cuando la llamada a Netbox ha fallado, ni cuando Netbox ha devuelto un inventario vacío: una interrupción no es un desmantelamiento. Y un activo cuyo objeto de Netbox ha desaparecido vuelve a estar libre, así que la misma máquina recreada en Netbox se vincula de nuevo a él en lugar de crear un duplicado.

---

## El widget del panel de control

Hay un widget **Sincronización con Netbox** disponible en su panel de control personal. Está desactivado de forma predeterminada. Para activarlo, haga clic en **Personalizar la página de inicio**, luego en **Añadir un mosaico** en la sección **Panorama IT**, y elija **Sincronización con Netbox**. Consulte [Personalizar su panel](my-dashboard.md#customizing-the-budget-section). El widget necesita `infrastructure:admin`, como el resto de la integración.

El widget no molesta cuando no hay nada que hacer: una línea que dice que la sincronización está al día, con la hora de la última ejecución. Cuando algo necesita atención, enumera solo lo que la necesita: objetos por decidir, activos ausentes de Netbox, errores, o una ejecución fallida. Cada línea abre la revisión, donde usted lo resuelve.

---

## Resolución de problemas

| Lo que ve | Lo que suele significar |
|-----------|-------------------------|
| Netbox ha rechazado el token de API | El token se truncó al pegarlo, ha caducado, o está restringido a otra dirección. Cree uno nuevo en Netbox y vuelva a guardarlo. |
| Esta dirección apunta a una red privada | La edición en la nube solo llega a direcciones públicas. Publique Netbox en una dirección que Kadratis pueda alcanzar, o ejecute Kadratis on-premise junto a él. |
| No se ha podido comprobar el certificado de Netbox | Netbox presenta un certificado en el que Kadratis no confía. Instale un certificado de confianza, o active **Ignorar los errores de certificado** si el certificado es suyo. |
| El servidor de Netbox no ha respondido a tiempo | Netbox está lento, inaccesible, o detrás de un cortafuegos que descarta la llamada. Compruébelo desde el servidor de Kadratis y luego suba el tiempo de espera de las solicitudes si la instancia es simplemente grande. |
| Los objetos están en **Descartado**, con el motivo «Rol sin correspondencia» o «Sitio sin correspondencia» | Es lo esperado para todo lo que dejó en **No importar**. Si los quiere, asigne el rol o el sitio y vuelva a leer Netbox. |
| Un aviso dice que un sistema operativo no está en su catálogo | La plataforma de Netbox no tiene correspondencia en **Correspondencias > Sistemas operativos**, y su nombre no coincide con ninguna tecnología de la familia **Sistema operativo** ni con ningún sistema operativo del catálogo. Asóciela ahí, o añada la tecnología en **Panorama IT > Tecnologías**, y vuelva a ejecutar. El sistema operativo se deja sin cambios hasta entonces. |
| «Netbox no ha devuelto sus plataformas» | El token de API no puede leer las plataformas. Déle permiso sobre `dcim.platform` en Netbox, o déjelo así: los equipos se siguen importando y solo queda fuera la correspondencia de sistemas operativos. |
| Un activo acaba con el nombre completo de Netbox como nombre de host | El nombre no termina con un sufijo DNS de su lista de dominios, así que Kadratis lo conserva tal cual. Es el resultado esperado para un nombre cuyos puntos forman parte del nombre. Si de verdad es un dominio, añádalo en **Panorama IT > Configuración** y vuelva a ejecutar. |
| La ejecución ha fallado después de unos pocos objetos | Diez objetos seguidos no se han podido guardar, así que la ejecución se ha detenido. La causa suele ser la misma para todos, y los detalles están en el registro del servidor. |
| «Netbox ha devuelto más páginas de las previstas. Algunos objetos no se han revisado.» | El inventario es más grande de lo que una ejecución lee. Lo leído se aplica, y no se marca nada como ausente. Reduzca el alcance en **Correspondencias** para que la ejecución cubra lo que le importa. |
| Una sub-ubicación avisa de que su nombre ya está en uso | Dos ubicaciones de Netbox de ese sitio comparten el nombre, o dos sitios asignados apuntan a la misma ubicación y cada uno contiene una ubicación con ese nombre. Renombre una de ellas en Netbox, o fusiónelas allí. Los equipos se importan en cualquier caso, sin sub-ubicación. |
| «Netbox no devolvió sus clústeres» | El token de API no puede leer los clústeres. Déle permiso sobre `virtualization.cluster` en Netbox, o déjelo así: los equipos se siguen importando, y solo la vinculación de las máquinas virtuales a su clúster queda fuera de alcance. |
| Una máquina virtual no se vinculó a su clúster | Su clúster de Netbox no tiene correspondencia en **Correspondencias > Clústeres**, o la correspondencia apunta a un activo retirado o que ya no es un clúster. Corrija la correspondencia y vuelva a ejecutar. |
| «Netbox no ha devuelto sus ubicaciones» | El token de API no puede leer las ubicaciones. Déle permiso sobre `dcim.location` en Netbox, o déjelo así: la importación de equipos no se ve afectada. |

---

## Consejos

- **Primero las correspondencias, después la sincronización.** Las correspondencias son el alcance. Empiece por los roles y los sitios de los que esté seguro, ejecute una vez, y amplíe después.
- **Declare antes sus sufijos DNS.** Un nombre de Netbox solo se divide en nombre de host y dominio si termina con un sufijo que tenga en **Panorama IT > Configuración**. Añada los dominios que usa antes de la primera ejecución y los nombres llegarán ya divididos.
- **Lea las listas en la primera ejecución.** Es la única ejecución en la que todas las asociaciones son nuevas, así que es la que merece leerse línea por línea.
- **Equipos renombrados: revise la lista Por crear.** Todo lo que reconozca ahí está a punto de duplicarse. Vincúlelo a su activo con **Elegir otra cosa**, o rellene su número de serie o su nombre de host en ese activo y haga clic en **Volver a leer Netbox**.
- **Rellene los números de serie.** Es la asociación más sólida que existe. Los activos que llevan número de serie sobreviven a los cambios de nombre en ambos lados sin caer nunca en **Por decidir**.
- **Espere antes de activar la ejecución horaria.** Dos ejecuciones manuales limpias seguidas, la segunda sin nada que cambiar, significan que las correspondencias y las asociaciones son correctas.
