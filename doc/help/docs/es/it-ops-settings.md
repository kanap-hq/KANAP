# Configuración del panorama IT

La página de **Configuración del panorama IT** le permite personalizar los valores de los desplegables utilizados en todo el Panorama IT. Estas listas controlan qué opciones aparecen cuando los usuarios crean o editan Aplicaciones, Interfaces, Activos, Conexiones y Ubicaciones. Los cambios aquí se aplican a todos los usuarios de su espacio de trabajo.

Para la legibilidad del mapa, las **Entidades** y **Roles de servidor** también incluyen un campo de **Nivel del grafo** utilizado por la ubicación basada en roles del Mapa de conexiones.

## Dónde encontrarla

- Módulo: **Panorama IT**
- Ruta: **Panorama IT > Configuración**, la última entrada del menú
- Permisos:
  - Necesita al menos `settings:reader` para ver las pestañas **Listas** y **Vulnerabilidades**.
  - Necesita `settings:admin` para cambiar valores.
  - Necesita `infrastructure:admin` para ver las pestañas **Netbox** y **GLPI**.

Solo ve las pestañas que sus permisos permiten. Si no ve la entrada **Configuración** en el menú del Panorama IT, solicite a su administrador que le otorgue los permisos apropiados. Otras pantallas llaman a esta página la configuración de IT.

## Cómo está organizada la página

La página tiene cuatro pestañas. Cada una tiene su propia dirección, así que un enlace o un marcador abre la correcta:

- **Listas** (`/it/settings/lists`) contiene los valores desplegables descritos en esta página.
- **Vulnerabilidades** (`/it/settings/vulnerabilities`) dice qué sistemas operativos cuentan y qué correos se envían. Aparece cuando se siguen las vulnerabilidades. Consulte [Vulnerabilidades](#vulnerabilities).
- **Netbox** (`/it/settings/netbox`) muestra la última sincronización e indica qué roles, sitios, sistemas operativos y clústeres de Netbox corresponden a los suyos. En [Importación del inventario](inventory-import.md#netbox), usted revisa los objetos y actualiza Kadratis. Consulte [Sincronización con Netbox](netbox.md).
- **GLPI** (`/it/settings/glpi`) muestra la última lectura de GLPI e indica cuál de sus ubicaciones es cada lugar de GLPI. Consulte [Ubicaciones](inventory-import.md#ubicaciones).

`/it/settings` abre la primera pestaña que usted puede ver. La dirección anterior `/it/settings?tab=netbox` abre la pestaña **Netbox**. `/it/netbox` abre la revisión, en **Importación del inventario**.

Los cambios se guardan solos. Un único indicador en el encabezado de la página dice si se están guardando, si están guardados o si no se han guardado. Cuando se rechaza una lista, el motivo aparece bajo esa lista y la lista vuelve a sus valores guardados.

En la pestaña **Listas**, las listas se agrupan en cinco secciones plegables:

1. **Clasificaciones y continuidad**
2. **Ubicaciones**
3. **Servidores y conexiones**
4. **Aplicaciones, servicios e interfaces**
5. **Incidentes**

Las listas de las tecnologías están en dos secciones: **Familias de tecnologías** y **Zonas de administración** en **Servidores y conexiones**, **Tipos de alojamiento** en **Ubicaciones**. Otras pantallas llaman a esta página la configuración de TI.

Dentro de una sección, las listas se ordenan por nombre, salvo los cuatro catálogos de **Clasificaciones y continuidad**, que mantienen su orden de negocio. Cada lista aparece como un panel expandible con una breve indicación de dónde se usan sus valores (por ejemplo, *Aplicaciones / Selector de categoría*). Cuando los valores no dicen para qué sirve una lista, un icono de información junto a su nombre lo indica al pasar el ratón. Haga clic en el encabezado de un panel para expandirlo y ver los valores. Solo una sección carga su contenido cuando la expande por primera vez, lo que mantiene la página rápida incluso cuando tiene muchas listas.

### Controles del editor

Cada lista es una tabla: el nombre, las columnas propias de la lista, **Dejar de proponer** y, en cada fila, dos iconos, **Traducir** y **Eliminar**. Las subredes no tienen nombre: una subred se identifica por su ubicación y su CIDR, y no tiene icono **Traducir**.

- **Añadir elemento**, bajo la tabla, añade una fila al final de la lista con el cursor en su nombre. Su campo de nombre muestra un ejemplo propio de esa lista. Una fila que se deja vacía nunca se guarda.
- Los valores mantienen el orden que usted ve. Kadratis no los ordena.
- Un nombre escrito se guarda poco después de su última pulsación, o cuando sale del campo. Una casilla marcada o una elección se guarda al instante. No se guarda nada mientras una fila de la lista incumpla una de las reglas siguientes.
- Las zonas de administración y los catálogos de clasificación tienen un asa al principio de cada fila: arrastre una fila por esa asa para moverla. Con el teclado, ponga el foco en el asa, pulse Espacio, mueva la fila con las flechas y vuelva a pulsar Espacio.
- Un valor que no puede cambiar se muestra como una línea de texto, sin casilla ni icono.

Para listas largas (más de 25 filas), la tabla virtualiza filas, mostrando unas 20 a la vez con desplazamiento suave y encabezados fijos.

### Los nombres son la identidad de un valor

Usted solo ve y escribe **nombres**. Kadratis genera un código interno estable a partir del nombre cuando un valor se guarda por primera vez y lo conserva para siempre, de modo que renombrar un valor nunca rompe los registros que lo usan. El código es visible para los integradores en la API y puede usarse en archivos importados, pero la exportación escribe nombres y la importación acepta cualquiera de los dos.

Como los nombres identifican los valores, dentro de una lista se aplican algunas reglas:

- todo valor necesita un nombre (un asterisco marca la columna **Nombre**), y dos valores no pueden tener el mismo nombre (las mayúsculas y minúsculas no importan), en la lista o tal como se muestran en su idioma;
- un nombre no puede ser idéntico al código interno de otro valor de la misma lista;
- los nombres de los **Métodos de acceso** no pueden contener una coma ni un punto y coma, porque la exportación los lista en una sola celda separada por comas.

Una lista que incumple una de estas reglas no se guarda hasta que la corrija; la fila muestra qué está mal.

### Eliminar un valor

**Eliminar** (el icono de la papelera) borra sin preguntar un valor que nada utiliza. Cuando todavía hay registros que hacen referencia al valor, Kadratis muestra cuántos (aplicaciones, activos, interfaces, conexiones, ubicaciones, incidentes, subredes…), con un enlace a la lista filtrada cuando una lista se puede filtrar por ese campo, y ofrece **Dejar de proponer** en su lugar: el valor sigue visible en los registros que ya lo usan y ya no se propone para los nuevos. El botón **Dejar de proponer** del cuadro de diálogo marca la casilla por usted. Un valor en uso nunca se elimina, ni siquiera a través de la API.

Los valores integrados que Kadratis gestiona por sí mismo (los cuatro estados del ciclo de vida, los dominios Workgroup y N/A) no se pueden editar ni eliminar: llevan la marca **Integrado**. Las zonas de red y los tipos de activo predeterminados, y el proveedor cloud Otro, se pueden editar y retirar, pero no eliminar: el servidor los volvería a añadir.

### Traducir sus valores

Una lista muestra cada valor con el nombre que el resto de Kadratis muestra en su idioma: la traducción que su espacio de trabajo escribió para ese idioma; si no la hay, la traducción incluida con Kadratis mientras el valor conserve su nombre incluido; si no, el propio nombre. Un usuario de habla hispana ve la zona de red incluida Guest como «Invitados», aquí y en los registros.

Escribir un nombre nuevo en la lista lo convierte en el nombre base del valor. La traducción que su espacio de trabajo escribió para su idioma desaparece, para que el campo conserve lo que usted escribió; las traducciones de los demás idiomas se mantienen. Escribir en su idioma el nombre que Kadratis incluye para un valor incluido devuelve al valor su nombre y sus traducciones incluidos.

El icono **Traducir** abre los idiomas del valor: el nombre base (y la descripción, en las zonas de administración y los niveles de clasificación) y un campo por idioma. Un campo vacío muestra lo que se ve en su lugar, también cuando es una traducción incluida con Kadratis. El icono destaca cuando el valor tiene una traducción escrita por su espacio de trabajo. Guardar las traducciones nunca cambia el texto base, y un nombre traducido se puede usar en los archivos CSV y en la API igual que el propio nombre, por lo que no debe duplicar otro valor de la lista.

### Restablecer las listas por defecto

**Restablecer las listas por defecto**, en el encabezado de la pestaña **Listas**, devuelve las listas a los valores incluidos con Kadratis, tras una confirmación. Requiere `settings:admin`. Los cambios que aún no se han guardado se guardan primero.

- Cada valor incluido vuelve con su nombre y sus traducciones incluidos, propuesto de nuevo, aunque usted lo hubiera renombrado o retirado; un valor incluido que usted eliminó también vuelve, salvo si un valor que conserva lleva ahora su nombre. Las traducciones que su espacio de trabajo escribió para él desaparecen.
- Un valor que usted añadió se conserva cuando lo usan registros, tal como está, después de los valores incluidos y en su orden anterior. Un valor que usted añadió y que nada usa desaparece. Las subredes se conservan solo cuando las usan activos, junto con las zonas de red que necesitan.
- Una zona de administración que usted añadió y que se conserva pasa al final, como la menos sensible: muévala a su lugar. Un nivel de clasificación conservado pasa a ser el menos crítico, y una ola de recuperación conservada, la última.
- Un nombre incluido que chocaría con un valor que usted conserva se queda como está ahora.

Los registros nunca cambian: conservan sus valores.

---

## Ubicaciones

### Proveedores cloud

Proveedores cloud utilizados por los servidores y las ubicaciones (p. ej., AWS, Azure, GCP).

Otro es un valor integrado. Se puede retirar, pero no eliminar, y una lista guardada que lo omite lo recupera. AWS, Azure y GCP se pueden eliminar.

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Activos → panel de propiedades → **Proveedor cloud** (solo lectura, derivado de la ubicación)
- Espacio de trabajo de Ubicaciones → pestaña Visión general → **Proveedor cloud** (cuando el tipo de alojamiento es cloud)

### Tipos de alojamiento

Dónde se alojan las ubicaciones y las tecnologías. Valores por defecto: Local, Colocation, Cloud público, Cloud privado, SaaS.

**Columnas**: Nombre, Categoría (**Local / colocación** o **Nube / SaaS**), Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Ubicaciones → pestaña Visión general → campo **Tipo de alojamiento**
- Espacio de trabajo de Tecnologías → panel de propiedades → **Tipo de alojamiento**, y la ventana de nueva tecnología. Consulte [Tecnologías](technologies.md#tipo-de-alojamiento).

Un tipo que usa una tecnología no se puede eliminar: marque en su lugar **Dejar de proponer**.

La categoría determina qué campos aparecen al editar una Ubicación:
- **Local / colocación** muestra campos de Empresa operadora y Centro de datos
- **Nube / SaaS** muestra campos de Proveedor cloud, Región e Información adicional

---

## Servidores y conexiones

### Zonas de administración

Las zonas de su modelo de administración. Kadratis incluye los tres tiers del modelo de administración por tiers, una buena práctica reconocida:

- **Tier 0 (núcleo de confianza)**: directorios como Active Directory o Entra ID, PKI, herramientas de administración de identidades y los sistemas que los alojan.
- **Tier 1 (servidores y aplicaciones)**: servidores de negocio, aplicaciones, bases de datos y middleware.
- **Tier 2 (puestos de trabajo)**: puestos de trabajo y dispositivos de los usuarios.

Cámbieles el nombre, añada los suyos o deje de proponerlos según su política de administración o su modelo de acceso privilegiado. Los tres tiers aparecen mientras la lista no se haya guardado nunca. Una vez guardada la lista, aunque esté vacía, Kadratis ya no los añade: añádalos usted mismo si los necesita.

El orden de la lista importa: la primera zona es la más sensible. Arrastre una fila por su asa para moverla. Una zona nueva se añade al final, como la menos sensible: muévala después a su lugar. Una zona incluida con Kadratis muestra su nombre y su descripción en su idioma mientras usted no los cambie. La página [Zonas de administración](administration-view.md) muestra las zonas en este orden y compara los activos con la primera zona que todavía se propone.

**Columnas**: Nombre, Grupo de administradores, Descripción, Dejar de proponer

- **Grupo de administradores**: el grupo del directorio o el equipo que administra la zona, por ejemplo «Admins. del dominio».

**Dónde se usa**:
- Espacio de trabajo de Activos → panel de propiedades → **Zona de administración**
- Espacio de trabajo de Tecnologías → panel de propiedades → **Zona de administración**, para las tecnologías de la familia **Directorio e identidad**
- **Panorama IT > Zonas de administración**, que cuenta los activos y los servicios de directorio de cada zona, ejecuta los puntos de control y asigna zonas en bloque. Consulte [Zonas de administración](administration-view.md).

Una zona que ya no se propone se mantiene en las tecnologías y los activos ya situados en ella.

### Familias de tecnologías

El tipo de cada tecnología: base de datos, hipervisor, directorio e identidad, etc. La lista de tecnologías y los informes agrupan las tecnologías por familia, y la página [Zonas de administración](administration-view.md) encuentra los servicios de directorio por la familia **Directorio e identidad**.

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Tecnologías → cabecera y panel de propiedades → **Familia**, y la ventana de nueva tecnología

La familia **Sistema operativo** identifica los sistemas operativos: una tecnología de esa familia añadida a un servidor que no tiene ninguno pasa a ser su sistema operativo. Consulte [Tecnologías](technologies.md#sistemas-operativos).

La lista por defecto tiene una familia **Red** para conmutadores, routers y balanceadores de carga, y una familia **Seguridad** para cortafuegos y pasarelas VPN. **Seguridad** se llamaba antes **Red y seguridad**. Una lista que usted ya modificó conserva sus familias y sus nombres. Un producto de red adoptado desde el catálogo va entonces a la antigua familia **Red y seguridad**.

### Tipos de conexión

Un catálogo de dos niveles (categoría y entrada) de protocolos de conexión, con los puertos típicos.

**Columnas**: Nombre, Categoría (p. ej., Base de datos, Acceso remoto), Puertos típicos, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Conexiones → selector de **Tipo de conexión**

El campo **Puertos típicos** es texto libre: puede introducir puertos individuales (`443`), listas (`80, 443`), rangos (`9101-9103`) o una palabra como `multiple`. Los tipos personalizados incluidos con Kadratis no tienen puerto fijo: su campo está vacío y el puerto se indica en cada conexión.

Una categoría incluida con Kadratis, y los puertos incluidos escritos en palabras (como `multiple`), se muestran en su idioma. Si los escribe en su idioma, siguen siendo los incluidos.

Las categorías predeterminadas incluyen: Aplicación, Autenticación, Respaldo, Base de datos, Correo, Compartir archivos, Transferencia de archivos, Mensajería, Monitorización, Servicios de red, Acceso remoto, Replicación, Almacenamiento, VPN / Túnel, Genérico.

### Dominios

Dominios Active Directory o DNS de los activos. Las entradas integradas no se pueden modificar. El sufijo DNS se usa para calcular el nombre de dominio completamente cualificado (FQDN) de cada activo.

**Columnas**: Nombre, Sufijo DNS, Bosque, Número de cuentas, Número de equipos, Confianzas, Dejar de proponer

- **Bosque**: el bosque de Active Directory del dominio, tal como aparece en Dominios y confianzas de Active Directory.
- **Número de cuentas** y **Número de equipos**: el número de cuentas de usuario y de equipos del dominio, tal como se cuentan en Usuarios y equipos de Active Directory o con un recuento de los objetos de usuario y de equipo del dominio. Solo números enteros.

Pase el cursor sobre los encabezados **Bosque**, **Número de cuentas** y **Número de equipos** para ver dónde encontrar cada valor.
- **Confianzas**: el botón indica cuántas confianzas tiene el dominio. Haga clic en él para listar los otros dominios con los que tiene una relación de confianza, tal como aparecen en Dominios y confianzas de Active Directory. **Añadir un dominio de confianza** añade uno; elija su **Dirección**: **saliente** (este dominio confía en el otro, cuyas cuentas pueden acceder a sus recursos), **entrante** (el otro dominio confía en este) o **bidireccional** (ambos). El cuadro de diálogo muestra también, en solo lectura, las confianzas declaradas en otros dominios hacia este. El botón aparece una vez guardado el dominio, y necesita al menos otro dominio en la lista.

**Dónde se usa**:
- Espacio de trabajo de Activos → pestaña Red → selector de **Dominio**
- Espacio de trabajo de Activos → pestaña Red → **FQDN** (calculado automáticamente desde hostname + sufijo DNS)
- **Panorama IT > Zonas de administración**: dominios agrupados por bosque, con sus confianzas, recuentos y controladores de dominio. Consulte [Zonas de administración](administration-view.md#servicios-de-directorio-y-dominios).

**Entradas del sistema** (no pueden modificarse ni eliminarse, y se muestran como una línea de texto):
- **Workgroup**: Para activos independientes no unidos a un dominio
- **N/A**: Para tipos de activo donde la pertenencia a dominio no aplica (p. ej., dispositivos de red, racks)

**Comportamiento de auto-relleno**: Al añadir un nuevo dominio, el sufijo DNS se auto-rellena a partir del nombre que introduzca hasta que usted lo edite.

**Ejemplo**: Un dominio llamado "Corporate AD" con sufijo DNS `corp.example.com` produciría un FQDN de `hostname.corp.example.com` para un activo con hostname `web-server-01`.

### Entidades

Puntos de conexión utilizados en conexiones y mapas (p. ej., Usuarios internos, Internet, Redes de partners, Sistemas externos). El nivel del grafo define su posición predeterminada en el mapa.

**Columnas**: Nombre, Nivel del grafo, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Conexiones → campos de **Entidad de origen** y **Entidad de destino**
- Mapa de conexiones → las entidades aparecen como puntos de conexión de flujo y usan su nivel del grafo para la ubicación vertical (las entidades predeterminadas son Superior)

### Valores del nivel del grafo

El nivel del grafo controla la banda vertical preferida en el Mapa de conexiones cuando la **Ubicación basada en roles** está habilitada:

- **Superior**: Puntos de conexión más orientados al usuario o externos
- **Medio superior**: Capa de aplicación/servicio superior
- **Centro**: Capa media neutral/predeterminada
- **Medio inferior**: Infraestructura de soporte
- **Inferior**: Puntos de conexión pesados en datos/almacenamiento

### Tipos de dirección IP

Tipos de direcciones IP de los activos. Útil para distinguir entre diferentes interfaces de red como IPs de host, interfaces de gestión y redes de almacenamiento.

**Columnas**: Nombre, Dejar de proponer

**Valores predeterminados**: Host, IPMI, Gestión, iSCSI

**Dónde se usa**:
- Espacio de trabajo de Activos → pestaña Red → sección **Direcciones IP** → desplegable de **Tipo**

Los activos pueden tener múltiples direcciones IP, cada una con su propio tipo. Por ejemplo, un servidor físico podría tener:
- Una IP de **Host** para tráfico de aplicaciones
- Una IP **IPMI** para gestión fuera de banda
- Una IP **iSCSI** para conectividad de red de almacenamiento

### Zonas de red

Zonas de red utilizadas para clasificar las subredes y describir la conectividad (p. ej., LAN, DMZ, LAN industrial, WiFi, Nube pública, Invitados, Gestión, Almacenamiento, VPN).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Lista de subredes → selector de **Zona de red**
- Espacio de trabajo de Activos → pestaña Red → **Zona de red** (auto-rellenada cuando se selecciona una subred)

### Subredes

Defina las subredes con notación CIDR y, si procede, su VLAN. Cada subred pertenece a una zona de red y a una ubicación.

**Columnas**: Ubicación, CIDR, VLAN (1-4094), Zona de red, Descripción, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Activos → pestaña Red → selector de **Subred**

**Reglas de validación**:
- Cada subred necesita una ubicación y una zona de red
- CIDR debe ser notación IPv4 válida (p. ej., `192.168.1.0/24`)
- Los números de VLAN deben ser números enteros entre 1 y 4094
- CIDR y números de VLAN son únicos por ubicación (los mismos valores pueden existir en diferentes ubicaciones)

El campo que incumple una regla se marca en rojo mientras escribe, con la regla bajo su columna, y la lista se guarda en cuanto todas las filas la cumplen. Una subred nueva empieza en la primera ubicación, en la zona LAN, con el cursor en su CIDR.

**Auto-rellenado**: Cuando selecciona una subred en un Activo, la Zona de red se rellena automáticamente desde la configuración de la subred.

### Roles de servidor

Roles asignados a los servidores al vincular instancias de aplicación (p. ej., Servidor web, Servidor de base de datos, Worker). El nivel del grafo define su posición en el mapa de conexiones.

**Columnas**: Nombre, Nivel del grafo, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Aplicaciones → pestaña Servidores → desplegable de **Rol** al vincular un activo a una instancia
- Mapa de conexiones → banda de ubicación derivada del rol para servidores y clústeres

Ejemplos predeterminados integrados:
- `web`, `proxy` → **Superior**
- `app`, `cloud-service` → **Medio superior**
- `db` → **Inferior**

### Tipos de activo

Tipos lógicos de servidores y activos de infraestructura (p. ej., Servidor físico, Máquina virtual, Contenedor, Serverless, Appliance). Los activos físicos pueden registrar información de hardware y soporte.

**Columnas**: Nombre, Físico, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Activos → panel de propiedades → campo **Tipo de activo**
- Sincronización con Netbox → **Correspondencias** → **Rol de Netbox > Tipo de activo** (consulte [Sincronización con Netbox](netbox.md))

---

## Aplicaciones, servicios e interfaces

### Métodos de acceso

Métodos con los que los usuarios acceden a las aplicaciones (p. ej., web, móvil, VDI).

**Columnas**: Nombre, Dejar de proponer

**Valores predeterminados**: Web, Aplicación instalada localmente, Aplicación móvil, HMI propietario (interfaz industrial), Terminal / CLI, VDI / Escritorio remoto, Kiosk

**Dónde se usa**:
- Espacio de trabajo de Aplicaciones → pestaña Técnico y soporte → campo de selección múltiple **Métodos de acceso**

**Consejo**: Personalice los métodos de acceso para que coincidan con cómo su organización categoriza el acceso a aplicaciones. Por ejemplo, añada "Citrix" o "Cliente ligero" si son patrones de acceso comunes en su entorno.

### Categorías de aplicación

Categorías que describen el propósito principal de cada aplicación o servicio.

**Columnas**: Nombre, Dejar de proponer

**Valores predeterminados**: Línea de negocio, Productividad, Seguridad, Analítica, Desarrollo, Integración, Infraestructura

**Dónde se usa**:
- Espacio de trabajo de Aplicaciones → pestaña Visión general → campo **Categoría**
- Lista de Aplicaciones → columna y filtro de **Categoría**

**Consejo**: Personalice las categorías para que coincidan con la terminología de su organización. Por ejemplo, renombre "Línea de negocio" a "Aplicaciones de negocio" si así las denomina su equipo.

### Clasificaciones y continuidad

La primera sección de la pestaña **Listas** contiene los niveles utilizados para clasificar las aplicaciones, y las tecnologías en su pestaña Cumplimiento. Tiene una lista por catálogo, en este orden, y cada una se guarda por separado:

- **Criticidad de negocio**: los niveles que se pueden asignar a una aplicación. Cada nivel tiene un nombre, una descripción que se muestra bajo el nombre al elegir un nivel, una **duración máxima tolerable de interrupción (MTD)** opcional en minutos enteros (vacía significa sin límite) y la casilla **Dejar de proponer**. La duración documenta el nivel y activa una advertencia en una aplicación cuyo RTO la alcanza; es un atributo del nivel, no un valor que se introduce en las aplicaciones.
- **Criticidad cibernética**: niveles de consecuencias independientes.
- **Confidencialidad de los datos**: el catálogo de clases de datos, con descripciones.
- **Olas de recuperación**: etapas ordenadas de restauración; el orden no representa gravedad ni duración.

**El orden es la posición en la lista.** Los catálogos de gravedad se listan del nivel más crítico arriba al menos crítico abajo; las olas de recuperación, en orden de restauración. Arrastre un nivel por su asa para moverlo; la posición determina el orden de las listas, la regla del "nivel más alto" que usan interfaces y conexiones, y el orden de los selectores. **Añadir elemento** añade un nivel al final de la lista. Un catálogo admite 100 niveles como máximo.

Cada catálogo mantiene al menos un nivel propuesto: la casilla **Dejar de proponer** del último no se puede marcar, y su eliminación se rechaza.

**Cambiar el catálogo nunca cambia las aplicaciones.** Una aplicación guarda el código de su nivel. Renombrar un nivel, editar su descripción o su duración y reordenar el catálogo dejan cada aplicación en el mismo nivel y no invalidan las revisiones. Un nivel que todavía usa una aplicación, interfaz o conexión no se puede eliminar; en su lugar, marque **Dejar de proponer**: sigue visible en los registros existentes y ya no se propone para los nuevos.

Los códigos se generan a partir de los nombres y nunca se muestran; se aplican las reglas de nombres indicadas arriba.

Los niveles de negocio también alimentan la criticidad operativa de interfaces y conexiones. Las derivaciones incompletas se señalan como tales; no se tratan como el nivel más bajo.

#### Confidencialidad de los datos

La lista **Confidencialidad de los datos** contiene las clases de datos que usan las aplicaciones y las interfaces. Kadratis incluye cuatro niveles (Público, Interno, Confidencial, Restringido); como los demás niveles, se pueden renombrar, retirar o eliminar mientras nada los use.

**Dónde se usa**:
- Espacio de trabajo de Aplicaciones → pestaña Conformidad → campo **Clase de datos**
- Espacio de trabajo de Interfaces → panel de propiedades → campo **Clase de datos**
- Lista de Aplicaciones → columna **Clase de datos**

### Patrones de integración

Patrones de integración utilizados por los trabajos de interfaz (p. ej., REST API, Lote de archivos, Cola, Staging BD).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Trabajos de interfaz → campo **Patrón**

### Modos de autenticación de interfaz

Modos de autenticación de los trabajos de interfaz (p. ej., Cuenta de servicio, OAuth2, Clave API, Certificado).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Trabajos de interfaz → campo **Modo de autenticación**

### Categorías de datos de interfaz

Categorías de datos de negocio de las interfaces (p. ej., Datos maestros, Transaccional, Informes, Control).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Espacio de trabajo de Interfaces → campo **Categoría de datos**

### Formatos de datos de interfaz

Formatos de datos de los trabajos de interfaz (p. ej., CSV, JSON, XML, IDoc, Binario).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Trabajos de interfaz → campo **Formato de salida**

### Protocolos de interfaz

Este catálogo guarda nombres de protocolos como HTTP/REST, gRPC y SFTP.

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Solo la página de configuración usa esta lista. Modificarla no afecta a las instancias de interfaz.

### Tipos de disparador de interfaz

Tipos de disparador de los trabajos de interfaz (p. ej., Basado en eventos, Programado, Tiempo real, Manual).

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Trabajos de interfaz → campo **Tipo de disparador**

### Tipos de interfaz { #interface-types }

Su propia clasificación de las interfaces. El campo es opcional. Puede renombrar, añadir y quitar cualquier valor; un valor en uso no se puede eliminar.

**Columnas**: Nombre, Dejar de proponer

**Valores predeterminados**: Interna, Intragrupo, Cliente, Proveedor, Banco, Normativa, Prestador, Técnica

**Dónde se usa**:
- Espacio de trabajo de Interfaces → campo **Tipo de interfaz**
- Lista de Interfaces → columna y filtro **Tipo de interfaz**
- Mapa de interfaces → filtro **Tipo de interfaz**

### Estados del ciclo de vida

Opciones de ciclo de vida comunes a las aplicaciones, las instancias de aplicación, las interfaces, las instancias de interfaz y los servidores.

**Columnas**: Nombre, Dejar de proponer

**Estados integrados**: Propuesto, Activo, Obsoleto y Retirado son textos en su idioma, con la marca **Integrado**. No se pueden renombrar, retirar ni eliminar. Los estados que usted añade se editan como cualquier otro valor.

**Dónde se usa**:
- Aplicaciones, instancias de aplicación, interfaces, instancias de interfaz y activos → campos **Estado** y **Ciclo de vida**

---

## Incidentes

### Categorías de incidente

Categorías utilizadas para clasificar las entradas del registro de incidentes.

**Columnas**: Nombre, Dejar de proponer

**Dónde se usa**:
- Incidentes → selector de **Categoría**

---

## Vulnerabilidades { #vulnerabilities }

La pestaña **Vulnerabilidades** contiene siete opciones para todo el espacio de trabajo. Cada elección se guarda en cuanto la hace.

| Opción | Qué hace | Por defecto |
|---|---|---|
| **Sistemas operativos** | Cuándo se cuentan y se envían por correo las vulnerabilidades del sistema operativo de un servidor. **Cuando se conoce la versión exacta**: para los servidores cuya versión exacta está registrada y es comparable, como Windows Server. **Siempre**: para todos los servidores, incluidos los de Linux. **Nunca**: para ningún servidor | **Cuando se conoce la versión exacta** |
| **Gravedad** | La gravedad más baja que se envía por correo: **Crítica**, **Alta**, **Media** o **Baja** | **Alta** |
| **Vulnerabilidades por confirmar** | Si los correos incluyen las vulnerabilidades que la versión conocida o las fuentes no permiten resolver. Su columna **Coincidencia** empieza por «Por confirmar» | Activado |
| **Avisar cuando no hay responsable** | Las personas que reciben los correos sobre las tecnologías y el software de aplicaciones sin un responsable de TI con la cuenta activa. Cada persona debe poder leer la infraestructura y tener activadas las notificaciones por correo. No se envía ningún correo por las utilidades ni por los paquetes Linux | Nadie |
| **Kad comprueba cada importación** | Si Kad responde a lo que puede de las preguntas después de cada [importación de inventario](inventory-import.md#kad). Desactivada, comprueba cuando usted lo pide. La opción aparece cuando su espacio de trabajo tiene el asistente | Activado |
| **Registrar las utilidades leídas en el inventario** | Si la [importación del inventario](inventory-import.md#utilities) registra las herramientas comunes, como Chrome, 7-Zip o los agentes. Desactivada, deja de lado las nuevas, y sus fichas actuales se conservan | Activado |
| **Incluir las utilidades en las alertas de vulnerabilidad** | Si las vulnerabilidades de sus [utilidades](utilities.md#alerts) cuentan en las listas, en las fichas y en el panel de control. Desactivada, siguen visibles en la ficha de cada utilidad y en la página Vulnerabilidades | Desactivado |

**Sistemas operativos** se aplica a los sistemas operativos cuyas alertas nadie ha ajustado. Cuando alguien ha incluido o excluido un sistema operativo o una de sus versiones, esa elección se mantiene. Consulte [Servidores cuya versión exacta se conoce](vulnerabilities.md#known-servers).

**Incluir las utilidades en las alertas de vulnerabilidad** se aplica a las utilidades cuyas alertas nadie ha ajustado. Cuando alguien ha usado el interruptor de una utilidad o de una de sus versiones, esa elección se mantiene. Activar la opción no anuncia nada de lo publicado antes.

**Gravedad**, **Vulnerabilidades por confirmar** y **Avisar cuando no hay responsable**, bajo **Notificaciones por correo electrónico**, solo cambian los correos. La página Vulnerabilidades y los recuentos siguen igual. Una vulnerabilidad con explotación conocida se envía siempre. Consulte [Notificaciones por correo electrónico](vulnerabilities.md#notificaciones-por-correo-electronico).

---

## Cómo afectan los cambios a los datos existentes

- **Los registros existentes conservan su valor**: Renombrar solo cambia lo que ven los usuarios, no los datos subyacentes.
- **Valores que ya no se proponen** (**Dejar de proponer** marcado):
  - Permanecen válidos para registros que ya los utilizan.
  - Se ocultan de los desplegables al crear nuevos registros.
  - Siguen apareciendo durante la edición si el registro ya usa ese valor.
- **Nuevos valores** están disponibles inmediatamente en los desplegables relevantes y se validan en el servidor.

Este enfoque le permite evolucionar su taxonomía con el tiempo sin romper los registros existentes.

---

## Referencia rápida: qué lista alimenta qué campo

| Lista | Dónde se usa |
|-------|--------------|
| **Métodos de acceso** | Aplicaciones (pestaña Técnico y soporte → Métodos de acceso) |
| **Categorías de aplicación** | Aplicaciones (Categoría) |
| **Zonas de administración** | Activos (panel de propiedades → Zona de administración), Tecnologías de la familia Directorio e identidad (panel de propiedades → Zona de administración), página Zonas de administración |
| **Proveedores cloud** | Activos (Proveedor), Ubicaciones (Proveedor cloud) |
| **Tipos de conexión** | Conexiones (Tipo de conexión) |
| **Dominios** | Activos (pestaña Red → Dominio, FQDN), página Zonas de administración |
| **Entidades** | Conexiones (Entidad de origen/destino), Mapa de conexiones (ubicación por nivel del grafo) |
| **Tipos de alojamiento** | Ubicaciones (Visión general), Tecnologías (Tipo de alojamiento) |
| **Patrones de integración** | Trabajos de interfaz (Patrón) |
| **Modos de autenticación de interfaz** | Trabajos de interfaz (Modo de autenticación) |
| **Categorías de datos de interfaz** | Interfaces (Categoría de datos) |
| **Formatos de datos de interfaz** | Trabajos de interfaz (Formato de salida) |
| **Protocolos de interfaz** | Solo en la configuración |
| **Tipos de disparador de interfaz** | Trabajos de interfaz (Tipo de disparador) |
| **Tipos de interfaz** | Interfaces (Tipo de interfaz) |
| **Categorías de incidente** | Incidentes (Categoría) |
| **Tipos de dirección IP** | Activos (pestaña Red → Direcciones IP → Tipo) |
| **Estados del ciclo de vida** | Aplicaciones, instancias de aplicación, interfaces, instancias de interfaz y activos |
| **Zonas de red** | Subredes (Zona de red), Activos (auto-rellenado desde subred) |
| **Subredes** | Activos (pestaña Red → Direcciones IP → Selector de subred) |
| **Roles de servidor** | Aplicaciones → pestaña Servidores (rol al vincular activo a app), Mapa de conexiones (ubicación por nivel del grafo) |
| **Tipos de activo** | Activos (panel de propiedades → Tipo de activo), correspondencias de roles de Netbox |
| **Familias de tecnologías** | Tecnologías (Familia), página Zonas de administración (servicios de directorio) |

---

## Consejos

- **Alinee los nombres con su terminología**: Revise los valores predeterminados y renombre los valores para que coincidan con cómo su organización habla de estos conceptos. Los registros conservan su vínculo con el valor; solo cambia el nombre.
- **Retire gradualmente**: Al dejar de usar un valor, marque **Dejar de proponer** en lugar de eliminarlo. Esto mantiene los datos históricos intactos mientras dirige a los usuarios hacia nuevas opciones.
- **Coordine las Clases de datos con seguridad**: Los cambios en las Clases de datos deben alinearse con sus políticas de seguridad de la información. Consulte con conformidad antes de añadir o renombrar niveles de clasificación.
- **Use los puertos típicos como documentación**: El campo **Puertos típicos** de los tipos de conexión es informativo. Complételo para ayudar a los usuarios a entender qué puertos usa comúnmente cada tipo de conexión.
- **Ajuste la legibilidad del mapa con niveles**: Mantenga los niveles del grafo de las entidades y los roles de servidor alineados con sus capas de arquitectura (borde, aplicación, datos) para diseños más claros del Mapa de conexiones.
