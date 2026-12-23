# Conexiones

Las Conexiones documentan las rutas de red a nivel de infraestructura entre servidores y entidades. Mientras que las Interfaces describen los flujos lógicos de datos entre aplicaciones, las Conexiones describen las rutas de red físicas: qué servidores se comunican, a través de qué protocolos y puertos.

## Primeros pasos

Navegue a **Panorama IT > Conexiones** para ver su registro de conexiones. Para crear una conexión:

1. Haga clic en **Añadir conexión**. La página de la conexión se abre con un título vacío en el encabezado. El título, la topología, los puntos de conexión y los protocolos están abiertos. El resto de la página aparece atenuado.
2. Escriba un nombre descriptivo.
3. Elija la **Topología** en la barra bajo el título: **Servidor a servidor** o **Multi-servidor**.
4. Elija los **Puntos de conexión**: un origen y un destino para **Servidor a servidor** (cada uno un servidor, un clúster o una entidad), o al menos dos servidores para **Multi-servidor**.
5. Añada al menos un protocolo de red en **Protocolos**.

Puede rellenarlos en cualquier orden. No se guarda nada hasta que se indiquen el nombre, los puntos de conexión y un protocolo. En cuanto se indican, Kadratis crea la conexión con todo lo que ha introducido y le asigna su referencia (`CONN-12`). El resto de la página se abre, con las pestañas **Ruta** e **Historial**.

**Consejo**: Las conexiones pueden vincularse a tramos de interfaz para mostrar qué infraestructura soporta cada integración de aplicaciones.

### Crear o cancelar { #cancelling-a-creation }

Mientras la conexión se está creando, su encabezado muestra **Crear** y **Cancelar**. Permanecen hasta que salga de la conexión. **Ctrl+S** funciona como el botón mostrado.

- **Crear** guarda la conexión cuando el borrador está completo y la deja abierta. Si todavía falta algo, no se guarda nada: un título vacío muestra su mensaje, la etiqueta de cada campo que falta se pone en rojo con un icono de alerta, y el título o el primer campo que falta recibe el foco
- Cuando Kadratis rechaza la conexión, por ejemplo con el mismo activo en ambos lados, el mensaje aparece bajo el campo afectado. El borrador se queda como está
- Una vez creada la conexión, **Crear** pasa a ser **Listo**. **Listo** guarda lo que está escribiendo y le devuelve al punto de partida
- **Cancelar** elimina la conexión. Si la modificó después de crearla, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin el derecho a eliminar conexiones
- En cuanto otra persona ha modificado la conexión, o un tramo de interfaz o un documento está vinculado a ella, **Cancelar** se rechaza: elimine la conexión en su lugar

Si sale de la conexión de otra forma (el menú, la flecha de retroceso), se conserva: está completa.

Antes de que se cree la conexión, **Cancelar**, la flecha de retroceso o Escape en el título salen sin guardar. Cuando el borrador contiene algo más que su nombre, una confirmación pregunta antes de descartarlo. Un enlace del menú pregunta lo mismo.

---

## Trabajar con la lista

La lista proporciona una visión filtrable de todas las conexiones en su registro.

**Columnas predeterminadas**:
  - **Referencia**: La referencia de la conexión, por ejemplo `CONN-12` (haga clic para abrir el espacio de trabajo)
  - **Nombre**: Nombre de la conexión (haga clic para abrir el espacio de trabajo)
  - **Topología**: Servidor a servidor o Multi-servidor
  - **Origen** / **Destino**: Los puntos de conexión
  - **Protocolos**: Protocolos de red, marcados en una lista
  - **Criticidad**: Importancia para el negocio. Puede derivarse de interfaces vinculadas
  - **Clase de datos**: Nivel de sensibilidad de los datos
  - **PII**: Si datos personales atraviesan esta conexión
  - **Riesgo**: Manual o Derivado (muestra el número de interfaces vinculadas)
  - **Interfaces asociadas** indica cuántas interfaces están vinculadas a la conexión. Si no tiene acceso de lectura a Aplicaciones, la celda muestra **No legible**
  - **Ciclo de vida**: Estado actual
  - **Creado el**: Cuándo se creó el registro

**Columnas adicionales** (mediante el selector de columnas):
  - **Servidores**: Conteo de servidores en una conexión multi-servidor

**Filtrado**:
  - Búsqueda rápida: Busca en los campos de conexión
  - Filtros de columna: **Topología**, **Ciclo de vida**, **Criticidad**, **Clase de datos** y **PII** usan listas de casillas, así que puede elegir varios valores a la vez. **Criticidad** y **Clase de datos** ofrecen también **(Vacío)** para las conexiones sin valor
  - **Criticidad**, **Clase de datos** y **PII** filtran y ordenan por el valor mostrado. En una conexión derivada, es el valor heredado de sus interfaces

**Ordenación**:
  - **Criticidad** y **Clase de datos** se ordenan por gravedad, en el orden de los niveles de [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Las conexiones sin valor van al final

**Acciones**:
  - **Añadir conexión**: Crear una nueva conexión (requiere `infrastructure:member`)
  - **Eliminar conexión**: Eliminar conexiones seleccionadas (requiere `infrastructure:admin`). Los saltos de cada conexión eliminada se eliminan con ella. Sus servidores, interfaces y documentos se conservan; solo se eliminan sus vínculos con la conexión. Para eliminar una sola conexión, ábrala y use **Eliminar** en su encabezado, lo que requiere `infrastructure:member` (consulte [El espacio de trabajo de Conexiones](#el-espacio-de-trabajo-de-conexiones)).

---

## Tipos de conexión { #connection-types }

### Servidor a servidor

Una conexión directa entre dos extremos. Cada lado es un servidor, un clúster o una entidad:

- **Origen**: Donde se origina el tráfico
- **Destino**: Donde termina el tráfico
- Un lado lleva un solo servidor, clúster o entidad
- El origen y el destino no pueden ser el mismo activo

### Multi-servidor

Una conexión entre varios servidores, por ejemplo una replicación entre nodos o una malla. Seleccione al menos dos servidores o clústeres.

### Conexiones en un clúster { #connections-on-a-cluster }

Un origen, un destino, un servidor de una conexión multi-servidor o el equipo de un salto puede ser un clúster. La conexión vale entonces para los miembros en servicio del clúster. Un miembro añadido más tarde también la recibe. Un miembro que sale del clúster la pierde. Un miembro retirado no recibe nada, y un clúster retirado no transmite nada.

Los selectores marcan un clúster con un icono y listan sus miembros bajo su nombre.

Cuando elige un servidor que pertenece a un clúster, Kadratis pregunta **¿Conectar con el clúster?**. **Conectar con el clúster** pone el clúster en la conexión, para todos sus miembros. **Solo este servidor** mantiene el servidor. Kadratis no pregunta cuando el otro lado ya es ese clúster o uno de sus miembros: la conexión se queda en el servidor.

Una lista multi-servidor que contiene un clúster y uno de sus miembros solo conserva el clúster. Un mensaje nombra los miembros quitados de la lista. Una lista debe conservar al menos dos servidores.

La pestaña [Red](assets.md#network) de cada miembro lista las conexiones de sus clústeres, y el [Mapa de conexiones](connection-map.md) dibuja los miembros de un clúster.

---

## El espacio de trabajo de Conexiones

Haga clic en una fila para abrir el espacio de trabajo. Tiene tres pestañas: **Vista general**, **Ruta** e **Historial** (los cambios hechos en la conexión, vea [Historial de los registros](record-history.md)). El panel de propiedades de la derecha contiene **Ciclo de vida**, **Topología**, **Modo de riesgo**, **Criticidad**, **Clasificación de datos**, **Contiene PII** y **Creado el**. Los cambios se guardan automáticamente.

**Valores que ya no se proponen**: el ciclo de vida, los protocolos, la entidad de cada extremo, y la función, los protocolos y la entidad de un salto ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las conexiones y los saltos que ya lo tienen, que lo conservan al guardarse. Los demás no pueden tomarlo, ni en esta página ni a través de Kad. Un salto nuevo toma los protocolos de la conexión que siguen disponibles.

El icono de papelera **Eliminar** del encabezado elimina la conexión tras una confirmación (`infrastructure:member`). La confirmación indica cuántos saltos se eliminan con la conexión y de cuántos tramos e interfaces se desvincula. Las interfaces se conservan.

### Vista general

- **Descripción**: Por qué existe esta conexión y qué transporta
- **Puntos de conexión**: El origen y el destino, o los servidores de una conexión multi-servidor. Consulte [Tipos de conexión](#connection-types)
- **Protocolos**: Uno o varios protocolos de red, de su configuración de tipos de conexión, con sus puertos habituales
- **Derivación del riesgo**: En modo de riesgo derivado, las interfaces de las que viene el riesgo, con su criticidad, su clasificación de datos y su PII
- **Interfaces asociadas** muestra la interfaz, la instancia, el entorno y los dos despliegues de cada tramo asociado. Señala los despliegues que están fuera del entorno de la instancia. Si se usa una [configuración compartida](interfaces.md#shared-configurations), la sección indica el nombre de la media interfaz y cuántas veces se utiliza. Modifique sus vínculos en la pestaña **Instancias** de la interfaz. Con el nivel Miembro en Infraestructura, use **Asociar existente** para añadir un tramo por instancia y entorno. Para desvincular aquí un tramo con su propia configuración, también necesita el nivel Miembro en Aplicaciones. Para ver estos datos necesita acceso de lectura a Aplicaciones.

### Ruta

La pestaña Ruta documenta la ruta de red de la conexión, salto a salto: proxies inversos, cortafuegos, balanceadores de carga.

Cada salto tiene:

  - Una función, por ejemplo Cortafuegos, Proxy inverso o Balanceador de carga
  - **Equipo**: Un servidor, un clúster o una entidad, o nada cuando el equipo no está documentado. Un servidor que pertenece a un clúster plantea la misma pregunta que un extremo. Consulte [Conexiones en un clúster](#connections-on-a-cluster)
  - **Protocolos (sustitución)** y **Puerto**: Cuando difieren de los de la conexión
  - **Notas**

**Añadir salto** añade un salto al final. Las flechas reordenan los saltos y la papelera quita uno. Cada cambio se guarda al instante.

### Riesgo

**Modo de riesgo**, en el panel de propiedades:

  - **Manual**: Usted fija directamente la criticidad, la clasificación de datos y la PII
  - **Derivado**: Los valores vienen de los tramos de interfaz vinculados. Los campos son de solo lectura y muestran los valores más altos entre las interfaces vinculadas

**Criticidad** usa los niveles de [Clasificaciones y continuidad](it-ops-settings.md#clasificaciones-y-continuidad). Los niveles por defecto son Crítica, Alta, Moderada y Baja. **Clasificación de datos** viene de su configuración de clasificación de datos.

---

## Consejos

  - **Empiece por las rutas críticas**: Documente las conexiones de sus aplicaciones más importantes primero, luego trabaje hacia afuera.
  - **Use el modo de riesgo Derivado**: Deje que el sistema calcule la criticidad desde las interfaces que usan cada conexión. Ahorra esfuerzo y se mantiene actualizado a medida que las interfaces cambian.
  - **Vincule a interfaces**: Conectar su infraestructura a los tramos de interfaz le da trazabilidad de extremo a extremo desde flujos de datos de aplicaciones hasta rutas de red.
  - **Documente protocolos con precisión**: Datos de protocolos precisos facilitan significativamente las revisiones de reglas de firewall y las auditorías de seguridad.
