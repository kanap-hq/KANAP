# Mapa de conexiones

El Mapa de conexiones es una visualización interactiva de la topología de red de su infraestructura. Los servidores, clústeres y entidades externas aparecen como nodos; las conexiones entre ellos son aristas. Utilícelo para explorar dependencias, rastrear rutas de conexión y exportar diagramas para documentación de arquitectura o revisiones de seguridad.

## Dónde encontrarlo

Navegue a **Panorama IT > Mapa de conexiones** para abrir la visualización.

**Permisos**: Necesita al menos `applications:reader` para ver el mapa.

---

## Comprender la visualización

El mapa utiliza un diseño de grafo dirigido por fuerzas donde:

- **Nodos** representan servidores, clústeres o entidades externas
- **Aristas** representan conexiones entre componentes de infraestructura
- **Colores** indican el tipo de alojamiento (on-premise, nube) o el tipo de nodo
- **Ubicación por rol** (activado por defecto) mantiene el diseño por fuerzas pero empuja los nodos a bandas de niveles de arriba a abajo

El mapa muestra todos los nodos en pantalla al abrirse y cuando un filtro cambia el resultado.

### Tipos de nodo

| Tipo | Forma | Color del borde | Descripción |
|------|-------|-----------------|-------------|
| **Servidores** | Rectángulo redondeado | Verde (on-prem) o azul (nube) | Instancias individuales de infraestructura (VMs, contenedores, etc.) |
| **Clústeres** | Rectángulo redondeado, borde discontinuo | Cian | Grupos de servidores que actúan como una única unidad lógica |
| **Entidades** | Forma de píldora / estadio | Naranja | Puntos finales lógicos (sistemas externos, servicios SaaS) |

Un clúster trae sus miembros en servicio: cada uno es un nodo de servidor, unido al clúster por una línea discontinua. Consulte [Visualización de clústeres](#cluster-visualization).

---

## Filtros

Todas las opciones están en una sola barra encima del mapa.

### Entorno

Elija el entorno que muestra el mapa. Por defecto **Prod**. Una conexión aparece en cuanto uno de sus extremos es un servidor o un clúster de ese entorno. Una conexión entre dos entidades sigue los equipos que atraviesa, y aparece en todos los entornos si no indica ninguno. Elija **Todos** para mostrar todas las conexiones.

### Ciclo de vida

Marque los estados del ciclo de vida de las conexiones que quiere mostrar (Activa, Planificada, Obsoleta, etc.). Por defecto **Activa**.

### Aplicaciones

Elija una o varias aplicaciones para ver las conexiones de los servidores en los que se ejecutan, en el entorno elegido. La lista contiene las aplicaciones que tienen un servidor en él. Una aplicación asignada a un clúster aporta el clúster y sus miembros. Por defecto **Todas las aplicaciones**.

### Servidores

Elija los servidores, clústeres o entidades en los que centrarse, agrupados por tipo. Si hay aplicaciones elegidas, el mapa parte de sus servidores y de los que elija aquí. Por defecto **Todos los servidores**.

El campo muestra los elementos seleccionados como texto. Cuando no caben, termina con **+N**, y al pasar el cursor sobre el campo se ven todos. Abra el campo y desmarque un elemento para quitarlo.

### Profundidad

Limite hasta dónde llega el mapa desde las aplicaciones y los servidores elegidos:

- **Todo**: Mostrar todas las conexiones (sin límite)
- **0**: Mostrar los elementos seleccionados, sus clústeres, las entidades con las que se conectan y las conexiones entre ellos
- **1-5**: Mostrar las conexiones a un máximo de N pasos de los elementos seleccionados

Una conexión se muestra siempre entera, con los equipos que atraviesa, y cuenta como un paso. Atravesar un cortafuegos no trae sus otras conexiones: elija el cortafuegos en **Servidores** para verlas.

La profundidad pasa de **Todo** a **1** cuando elige una primera aplicación o un primer servidor. Hasta entonces, se queda en **Todo**.

---

## Opciones de visualización

### Etiqueta de los enlaces

Elija lo que muestran los enlaces: **Puertos** (predeterminado), **Referencia** o **Nombre**. El cambio conserva el zoom, la selección y la posición de los nodos. Las exportaciones llevan las mismas etiquetas.

### Mostrar conexiones multi-servidor

Alternar la visibilidad de las conexiones multi-servidor (conexiones que involucran a más de dos servidores en una topología en malla). Activado por defecto.

### Mostrar capas de conexión

Cuando está activado (predeterminado), cada tramo de una conexión multi-tramo se renderiza como su propia arista, de modo que pueda ver cómo se enruta a través de puntos intermedios. Cuando está desactivado, las conexiones se renderizan como aristas simples de origen a destino.

### Ubicación por rol

Cuando está activado (predeterminado), el mapa mantiene su diseño por fuerzas pero añade una guía de niveles vertical:

- Bandas **Superior / Alta / Centro / Baja / Inferior**
- Los **Servidores** usan las asignaciones de rol configuradas en la configuración del Panorama IT
- Las **Entidades** usan su **Nivel de grafo** configurado (predeterminado Superior)
- Los **servidores no asignados** caen al Centro
- Los **Clústeres** usan los roles que tienen asignados, o si no el nivel de mayor prioridad de sus miembros. Un miembro toma también los roles de su clúster

Use este conmutador cuando desee una vista de topología que se lea como niveles de arquitectura (componentes orientados al exterior arriba, almacenes de datos abajo). El ajuste es solo de sesión y se restablece al recargar la página.

---

## Controles del grafo

El panel de control en el lado izquierdo del mapa proporciona estas herramientas:

| Control | Acción | Descripción |
|---------|--------|-------------|
| Pausa / Reproducir | **Congelar / descongelar** | Pausar la simulación de fuerzas para posicionar nodos manualmente |
| Cruz | **Auto-centrar** | Alternar el centrado automático al seleccionar nodos (resaltado cuando está activado) |
| Zoom + | **Acercar** | Aumentar el nivel de zoom |
| Zoom - | **Alejar** | Disminuir el nivel de zoom |
| Cuadrícula | **Ajustar a la cuadrícula** | Alinear todos los nodos a una cuadrícula para diseños más limpios |
| SVG | **Exportar SVG** | Descargar la vista actual como imagen vectorial |
| PNG | **Exportar PNG** | Descargar el mapa completo como imagen rasterizada |

También puede hacer zoom con la rueda del ratón y desplazarse haciendo clic y arrastrando el fondo.

---

## Interactuar con el mapa

### Seleccionar nodos

Haga clic en un nodo de servidor o clúster para resaltar sus conexiones y abrir un panel de detalle que muestra:

- **Tipo de servidor**, **Ubicación del servidor**, **Sistema operativo**, **Segmento de red**, **Dirección IP**, **Clúster**
- **Aplicaciones asignadas**: Apps que se ejecutan en este servidor, agrupadas por entorno. Cuando un entorno contiene varios despliegues de una app, su [etiqueta](applications.md#deployments) sigue al nombre de la app. En un miembro, una app asignada a su clúster se muestra «vía» el nombre del clúster. Haga clic en el nombre de una app para abrirla.
- Botón **Abrir servidor** o **Ver clúster** para abrir el espacio de trabajo. **Ver clúster** abre el clúster en su pestaña **Operaciones**, donde se gestionan sus miembros

El panel muestra cada dirección IP del servidor. El segmento de red es la zona de red de la subred de la primera dirección. En un miembro, **Clúster** nombra cada clúster al que pertenece, y cada nombre abre ese clúster.

Haga clic en un nodo de entidad para ver su tipo y entorno.

### Seleccionar aristas

Haga clic en una conexión para resaltar todo su recorrido, de un extremo al otro, a través de cada equipo que atraviesa. El panel muestra:

- Los puntos de la conexión, en orden (por ejemplo `PAR-FW-01 → GOU-FW-01 → PAR-SQL-CL01`)
- **Propósito**, **Protocolos**, **Puertos típicos**, **Criticidad**
- **Topología**: Servidor a servidor o Multi-servidor
- Botón **Abrir conexión** para abrir el espacio de trabajo de la conexión
- La sección **Interfaces asociadas** muestra las interfaces de aplicación que utilizan esta conexión. Cada tarjeta indica la interfaz, el tramo y la instancia. Si el vínculo pertenece a una configuración compartida, debajo aparecen las instancias que la utilizan. Desde aquí puede
  - Hacer clic en **Abrir interfaz** para ver la interfaz
  - Hacer clic en **Ver en el mapa de interfaces** para ir a la interfaz en su contexto, en el entorno de su instancia

### Arrastrar nodos

Arrastre cualquier nodo para reposicionarlo. Mientras la simulación está en marcha, el diseño se ajusta alrededor del nodo movido. Cuando la simulación está congelada, arrastrar mueve el nodo libremente sin afectar a otros.

---

## Enlaces profundos

El mapa admite parámetros de URL para compartir vistas específicas:

| Parámetro | Descripción | Ejemplo |
|-----------|-------------|---------|
| `environment` | Preseleccionar **Entorno** (`all` para todos) | `prod`, `qa`, `all` |
| `lifecycles` | Preseleccionar filtros de ciclo de vida (separados por comas) | `active,planned` |
| `focusConnectionId` | Resaltar una conexión concreta. Al seleccionar una conexión, el mapa añade este parámetro para volver a abrirla al recargar la página o al seguir un enlace compartido | `CONN-1` |
| `applicationIds` | Preseleccionar aplicaciones (separadas por comas) | UUIDs |
| `rootIds` | Preseleccionar servidores/clústeres/entidades en los que centrarse (separados por comas) | UUIDs |
| `depth` | Establecer el límite de profundidad | `0`, `1`, `all` |

**Ejemplo**: `/it/connection-map?environment=prod&rootIds=abc123&depth=1`

Cuando los filtros ocultan la conexión de un enlace compartido, el mapa lo indica y ofrece abrirla.

---

## Visualización de clústeres { #cluster-visualization }

Los clústeres aparecen como nodos distintos con un borde cian discontinuo:

- Un clúster en el mapa muestra sus miembros en servicio, unidos a él por líneas discontinuas, aunque ninguna conexión los nombre. Una conexión en el clúster vale para cada uno de ellos. Consulte [Conexiones en un clúster](connections.md#connections-on-a-cluster)
- Por encima de diez miembros, los miembros que ninguna conexión nombra se pliegan. El clúster muestra **+N** después de su entorno, y su información emergente da el número de miembros ocultos. Un miembro elegido en **Servidores** siempre se muestra
- Un miembro elegido en **Servidores** trae las conexiones de sus clústeres: sus clústeres también cuentan como elegidos
- Los miembros conservan sus propias conexiones además de las del clúster

---

## Configurar niveles del grafo

Puede controlar dónde tienden a aparecer los nodos verticalmente editando los niveles en **Panorama IT > Configuración**:

- Lista **Roles de servidor**: establecer Nivel de grafo para cada rol (p. ej., Web = Superior, BD = Inferior)
- Lista **Entidades**: establecer Nivel de grafo para cada tipo de entidad (las entidades por defecto son Superior)

Los cambios de nivel surten efecto la próxima vez que se carguen los datos del mapa.

---

## Consejos

- **Empiece desde las aplicaciones**: Elija una aplicación en **Aplicaciones** para ver sus conexiones sin conocer los nombres de sus servidores.
- **Siga una conexión**: Seleccione una conexión para resaltar todo su recorrido y copie la dirección para compartirla.
- **Exporte para docs de arquitectura**: SVG produce diagramas de red vectoriales adecuados para documentación; PNG produce una imagen rasterizada de alto DPI.
- **Active las capas para diagnóstico**: Active **Mostrar capas de conexión** para ver exactamente cómo se enrutan las conexiones multi-tramo a través de su infraestructura.
- **Use niveles de rol para vistas de arquitectura**: Mantenga **Ubicación por rol** activado al presentar diagramas de arquitectura por capas.
- **Cruce con el Mapa de interfaces**: Use **Ver en el mapa de interfaces** en el panel de interfaces asociadas para ver qué interfaces de negocio dependen de una conexión de infraestructura dada.
- **Ajuste y congele antes de exportar**: Después de posicionar los nodos, congele el diseño y use **Ajustar a la cuadrícula** para producir el resultado más limpio.
