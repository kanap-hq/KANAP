# Mapa de interfaces

El Mapa de interfaces muestra de forma interactiva cómo circulan los datos entre sus aplicaciones. Ofrece dos vistas:

- **Flujo** muestra los flujos que describe entre sus aplicaciones, desplegados o no.
- **Instancias** muestra las [instancias](interfaces.md#instances) de esos flujos, entre los despliegues que utilizan realmente.

Puede empezar solo con los flujos y documentar más adelante las instancias de las interfaces que lo necesiten.

Al abrir el mapa desde una interfaz, se muestran los flujos. Si no puede dibujar la interfaz, indica el motivo: todavía no tiene ningún flujo completo o los filtros actuales la ocultan. En ese caso, **Flujo** abre la pestaña Flujo de la interfaz. Desde una conexión de red, el mapa se abre en la instancia correspondiente.

## Dónde encontrarlo

Navegue a **Panorama IT > Mapa de interfaces** para abrir la visualización.

**Permisos**: Necesita al menos `applications:reader` para ver el mapa.

---

## Comprender la visualización

Al abrir el mapa o al cambiar los resultados con un filtro, la vista se ajusta para mostrar todas las aplicaciones. En la vista Flujo, cada rectángulo muestra una aplicación y su número de interfaces. Las flechas indican la dirección del flujo de datos.

En **Etiqueta de los enlaces**, elija **Código de interfaz** (por defecto), **Referencia** o **Nombre**. Si una interfaz carece de código, aparece su referencia, por ejemplo `INT-8`. Al cambiar las etiquetas se mantienen el zoom y la selección.

### Flujo e Instancias

Elija la vista al principio de la barra situada encima del mapa.

**Flujo** (por defecto):

- Muestra un rectángulo por aplicación y una arista por flujo, del origen al destino
- Dibuja todos los flujos completos de las interfaces mostradas, aunque no haya ninguna instancia documentada
- Con **Mostrar middleware**, hace pasar cada flujo por sus aplicaciones middleware, representadas como rombos. Un flujo que pasa por un middleware sin nombrarlo lleva la indicación **Vía middleware** en su arista
- Mejor para comprender y presentar los flujos de datos de negocio

**Instancias**:

- Muestra un nodo por despliegue, con el nombre de la aplicación y la [etiqueta](applications.md#deployments) del despliegue. Si el despliegue solo retransmite datos, aparece como un nodo de middleware (un rombo)
- Dibuja una arista por cada flujo configurado en una instancia, entre sus dos despliegues
- La etiqueta de una arista indica la interfaz y el flujo. Si varias instancias utilizan el mismo flujo entre los mismos despliegues, cada arista indica también su instancia
- La arista también indica si sus dos despliegues están en entornos distintos (`QA → Production`) o si usa un entorno distinto del de su instancia
- Mejor para comprobar lo que funciona en cada entorno y para diagnosticar problemas

Las aplicaciones elegidas y los demás filtros se mantienen al pasar de una vista a otra.

La elección de la etiqueta se aplica a ambas vistas y a las exportaciones en SVG y PNG.

---

## Filtros

Todas las opciones están en una sola barra encima del mapa. **Entorno** y **Despliegues** aparecen solo en la vista Instancias: un flujo se describe una vez para todos los entornos.

### Entorno

Elija el entorno de las instancias de interfaz que se muestran en el mapa. El valor predeterminado es **Prod**. Elija **Todos** para ver todos los entornos.

### Despliegues

Acote las instancias según dónde están sus despliegues, como en la [lista de interfaces](interfaces.md#working-with-the-list):

- **Al menos uno fuera del entorno de la instancia**: las instancias con un despliegue fuera de su entorno
- **Flujo entre dos entornos**: las instancias con un flujo que va de un entorno a otro
- **Al menos uno en Prod**, y lo mismo para cada entorno: las instancias que usan allí un despliegue

El panel lateral y las conexiones de infraestructura asociadas reflejan la misma selección.

### Tipo de interfaz

Marque uno o varios [tipos de interfaz](it-ops-settings.md#interface-types) para mostrar solo sus interfaces, con sus aplicaciones. **Sin definir** muestra las interfaces sin tipo. Por defecto: **Todos los tipos**.

### Ciclo de vida

Marque los estados del ciclo de vida de las interfaces que quiere mostrar (Activa, Planificada, Obsoleta, etc.). Por defecto **Activa**.

### Empresa

Elija una o varias empresas para mostrar solo las interfaces que sirven a alguna de ellas, con sus aplicaciones. En la vista Flujo, una interfaz aparece cuando sirve a la empresa, como en la [lista de interfaces](interfaces.md#working-with-the-list). En la vista Instancias, el mapa examina cada instancia: una interfaz con una instancia para la empresa A y otra para la empresa B aparece para las dos, cada vez con su propia ruta. Cuando se elige una empresa, los paneles del mapa nombran las empresas atendidas. Por defecto: **Todas las empresas**.

### Aplicaciones

Centre el mapa en aplicaciones o servicios específicos:

1. Haga clic en el desplegable **Aplicaciones**
2. Elija una o más opciones (agrupadas en **Aplicaciones** y **Servicios de infraestructura**)
3. El mapa se filtra para mostrar solo las interfaces conectadas a su selección

En la vista Instancias, la lista ofrece los despliegues de cada aplicación.

Cuando elige al menos una aplicación aquí, el filtro **Profundidad** cambia automáticamente de **Todos** a **1** para que vea solo el vecindario inmediato.

### Profundidad

Limite cuántos saltos desde las aplicaciones seleccionadas se muestran:

- **Todos**: Mostrar cada nodo conectado (sin límite)
- **1-5**: Mostrar solo los nodos dentro de N saltos de las aplicaciones seleccionadas

Los nodos middleware no cuentan como un salto: el contador de profundidad solo se incrementa al atravesar un nodo de aplicación principal.

Este filtro necesita al menos una aplicación. Mientras no elija ninguna, el valor permanece en **Todos**.

---

## Controles del grafo

El panel de control en el lado izquierdo del mapa proporciona estas herramientas:

| Icono | Acción | Descripción |
|-------|--------|-------------|
| Pausa / Reproducir | **Congelar / descongelar** | Pausar la simulación de fuerzas para posicionar nodos manualmente |
| Cruz | **Auto-centrar** | Alternar el centrado automático al seleccionar nodos (resaltado cuando está activado) |
| Zoom + | **Acercar** | Aumentar el nivel de zoom |
| Zoom - | **Alejar** | Disminuir el nivel de zoom |
| Cuadrícula | **Ajustar a la cuadrícula** | Alinear todos los nodos a una cuadrícula para diseños más limpios |
| SVG | **Exportar SVG** | Descargar la vista actual como imagen vectorial |
| PNG | **Exportar PNG** | Descargar el mapa completo como imagen rasterizada |

Los botones de congelar y auto-centrar cambian de color cuando están activos para que pueda ver de un vistazo si están activados o desactivados. También puede hacer zoom con la rueda del ratón y desplazarse haciendo clic y arrastrando el fondo.

---

## Interactuar con el mapa

### Seleccionar nodos

Haga clic en un nodo de aplicación para resaltar sus conexiones y abrir un panel de detalle a la derecha.

### Seleccionar aristas

Haga clic en una arista de interfaz para resaltar todas las aristas de la interfaz y ver sus detalles en el panel lateral. La arista en la que hizo clic se dibuja más gruesa. Las aristas tienen un área de impacto invisible más amplia, por lo que no necesita hacer clic en la línea con precisión.

### Arrastrar nodos

Arrastre cualquier nodo para reposicionarlo manualmente. Mientras la simulación está en marcha, el diseño continúa ajustándose alrededor del nodo movido. Cuando la simulación está congelada, el nodo permanece exactamente donde lo coloca.

### Limpiar la selección

Haga clic en el fondo vacío del mapa (o en **Cerrar** en el panel lateral) para descartar el panel de detalle.

### Enlaces profundos

El mapa admite parámetros de URL para compartir vistas específicas:

| Parámetro | Descripción | Ejemplo |
|-----------|-------------|---------|
| `view` | Elegir la vista: `flows` (Flujo) o `instances` (Instancias) | `instances` |
| `middleware` | Activar **Mostrar middleware** en la vista Flujo | `1` |
| `environment` | Preseleccionar **Entorno** (`all` para todos) | `prod`, `dev`, `all` |
| `used_environment` | Preseleccionar **Al menos uno en** para un entorno, en **Despliegues** | `prod` |
| `outside_interface_instance_environment` | Preseleccionar **Al menos uno fuera del entorno de la instancia** | `true` |
| `cross_environment` | Preseleccionar **Flujo entre dos entornos** | `true` |
| `lifecycles` | Preseleccionar filtros de ciclo de vida (separados por comas) | `active,planned` |
| `focusInterfaceId` | Resaltar una interfaz concreta. Al seleccionar una interfaz, el mapa añade este parámetro para volver a abrirla al recargar la página o al seguir un enlace compartido | `INT-1` |
| `companies` | Preseleccionar empresas (separadas por comas) | UUIDs |
| `rootIds` | Preseleccionar aplicaciones en las que centrarse (separadas por comas) | UUIDs |
| `depth` | Establecer el límite de profundidad | `1`, `2`, `all` |

**Ejemplo**: `/it/interface-map?rootIds=abc123&depth=2`

Sin `view`, una dirección que apunta a una instancia, un despliegue o un entorno distinto de Prod abre la vista Instancias. Los enlaces que ya compartió siguen funcionando.

---

## El panel de detalle

Cuando selecciona un nodo o una arista, se abre un panel lateral a la derecha con los detalles.

### Panel de aplicación

- **Descripción**: Qué hace la aplicación
- **Editor**: Editor del software
- **Criticidad**: un nivel de criticidad de negocio del catálogo de su organización, en [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Los niveles por defecto son Crítica, Alta, Moderada y Baja
- **Servidores**: Servidores que alojan esta app, agrupados por despliegue, cada grupo titulado con la [etiqueta](applications.md#deployments) del despliegue. Un clúster va primero, con un icono de clúster y sus miembros debajo. Haga clic en el nombre de un servidor para abrir su espacio de trabajo.
- **Responsables de negocio** y **Responsables IT**: Contactos responsables
- **Información de soporte**: Contactos de soporte con sus roles. Haga clic en el nombre de un contacto para navegar a la pestaña Técnico de la aplicación.
- **Mensajes**: lo que la aplicación recibe, envía y, en el caso de un middleware, retransmite. Haga clic en un mensaje para abrir su mapeo en una pestaña nueva. Cuando se elige una empresa en el filtro, el panel nombra también las empresas atendidas
- **Abrir aplicación**: Abre el espacio de trabajo de la aplicación

En la vista Instancias, cada nodo representa un despliegue. Su panel muestra únicamente los servidores de ese despliegue, sus **Roles** en las interfaces del mapa (origen, middleware, destino) y sus **Transformaciones internas**. Estas últimas son flujos que comienzan y terminan en el mismo despliegue y que el mapa no dibuja.

### Panel de interfaz

En la vista Flujo, el panel describe toda la interfaz. Muestra los datos siguientes.

- Las aplicaciones de origen y destino, **Criticidad**, **Ruta** y **Middleware** cuando los flujos lo nombran
- **Mensajes**: los mensajes de la interfaz. Haga clic en uno para abrir su mapeo en una pestaña nueva
- **Trabajos**: los trabajos de la interfaz, cada uno con el lugar donde se ejecuta. Haga clic en uno para abrir su ventana sobre el mapa
- **Empresas**: las empresas atendidas, cuando se elige una empresa en el filtro
- **Abrir interfaz**: abre el espacio de trabajo de la interfaz
- **Ver las instancias**: abre la vista Instancias en esta interfaz, si tiene alguna. Si ninguna funciona en el entorno elegido, el mapa muestra todos los entornos

En la vista Instancias, seleccione una arista para ver sus despliegues y sus trabajos, cada uno con sus direcciones si están disponibles. Haga clic en un trabajo para abrir su ventana sobre el mapa. El panel indica la interfaz, la instancia, el entorno, el flujo y el estado de la arista, así como las posibles diferencias entre entornos. Haga clic en la interfaz para abrir su instancia. Los mensajes y las conexiones de red aparecen en el mismo panel. Cada tarjeta de conexión indica el origen, el destino, los protocolos, y la instancia y el flujo que la utilizan. **Abrir conexión** abre el espacio de trabajo de la conexión. **Ver en el mapa de conexiones** abre la topología de infraestructura centrada en la conexión.

Si no tiene acceso de lectura a Infraestructura, los paneles indican que no puede consultar las conexiones de red ni los servidores.

---

## Consejos

- **Empiece por los flujos**: la vista Flujo basta para compartir cómo circulan los datos entre aplicaciones. Documente las instancias donde el detalle técnico importe.
- **Centre en apps específicas**: Elija algunas apps en el filtro Aplicaciones y use profundidad 1 o 2 para explorar el vecindario de una aplicación sin todo el panorama.
- **Cambie a Instancias**: al diagnosticar problemas, esta vista muestra los despliegues, los trabajos y las conexiones de red de un flujo.
- **Exporte para documentación**: Use SVG para crear diagramas de arquitectura vectoriales, o PNG cuando necesite una imagen rasterizada.
- **Ajuste para mayor claridad**: Después de arrastrar nodos a su posición, use **Ajustar a la cuadrícula** para crear diseños más limpios y alineados.
- **Enlace profundo para compartir**: Copie la URL después de establecer filtros para compartir vistas específicas con sus colegas.
- **Consulte también el mapa de conexiones**. Use **Ver en el mapa de conexiones** en la sección Conexiones de infraestructura para consultar la topología de red de una conexión concreta.
