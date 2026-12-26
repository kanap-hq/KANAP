# Ubicaciones

Las Ubicaciones documentan dónde está alojada su infraestructura IT: centros de datos, regiones en la nube, salas de servidores de oficina e instalaciones de colocación. Asignar activos y aplicaciones a ubicaciones le da visibilidad geográfica, ayuda con la planificación de capacidad y mantiene los contactos de las instalaciones al alcance cuando los necesite.

## Primeros pasos

Navegue a **Panorama IT > Ubicaciones** para abrir el registro de ubicaciones. Haga clic en **Añadir ubicación** para crear una nueva entrada: se abre la página de la ubicación nueva, con su panel de propiedades abierto. Escriba el nombre en el título de la parte superior de la página. La ubicación se crea en cuanto tiene su nombre y su **Tipo de alojamiento**, que empieza en el primer tipo de la lista. Todas sus pestañas quedan entonces disponibles, y los demás campos se guardan automáticamente. Pulse Escape en el título para salir sin crear nada, aunque ya haya escrito un nombre.

Mientras la ubicación se está creando, el encabezado muestra **Crear** y **Cancelar** hasta que salga de la página. **Ctrl+S** funciona como el botón mostrado. **Crear** guarda la ubicación cuando sus campos obligatorios están indicados y la deja abierta. Si falta alguno, su etiqueta se pone en rojo con un icono de alerta y el cursor va a él. Una vez creada la ubicación, **Crear** pasa a ser **Listo**: guarda lo que está escribiendo y le lleva de vuelta al punto de partida, la lista o la pantalla anterior. **Cancelar** sale sin conservar nada. En una ubicación ya creada, la elimina. Si introdujo algo más que lo necesario para crearla, una confirmación enumera lo que se eliminará. Puede cancelar su propia creación sin el derecho a eliminar ubicaciones. En cuanto otra persona ha hecho algún cambio, o un documento está vinculado, **Cancelar** se rechaza. Si sale de la página de otra forma, la ubicación se conserva.

**Campos obligatorios**:
- **Nombre**: Un nombre descriptivo para mostrar
- **Tipo de alojamiento**: El tipo de instalación: centro de datos propio, colocación, región en la nube, etc.

**Muy recomendado**:
- **País**: Dónde se encuentra la ubicación geográficamente
- **Proveedor** o **Empresa operadora**: Quién opera la instalación

**Consejo**: Use convenciones de nomenclatura consistentes. Prefijar ubicaciones en la nube con el nombre del proveedor (`AWS-`, `AZURE-`, `GCP-`) las hace fáciles de identificar en listas e informes.

---

## Trabajar con la lista

La lista le ofrece una vista general con búsqueda de cada ubicación registrada.

**Columnas predeterminadas**:
- **Referencia**: La referencia que asigna Kadratis (`LOC-4`). Haga clic en ella para abrir el espacio de trabajo.
- **Nombre**: Nombre para mostrar
- **Tipo de alojamiento**: Propio, colocación, nube pública, etc.
- **Proveedor / Empresa**: Proveedor de nube para ubicaciones de tipo nube, o empresa operadora para ubicaciones propias
- **País**: Nombre del país y código ISO
- **Ciudad**: Nombre de la ciudad
- **Activos**: Número de activos asignados a esta ubicación
- **Creado**: Cuándo se creó el registro

**Filtrado**:
- Búsqueda rápida: Búsqueda de texto libre en todas las filas
- Filtros de columna: Filtros de texto en Referencia, Nombre y Ciudad; listas de valores para marcar en Tipo de alojamiento, Proveedor / Empresa y País

**Acciones**:
- **Añadir ubicación**: Crear una nueva ubicación (requiere `locations:member`)

También puede mostrar, ocultar y reordenar columnas usando el selector de columnas.

---

## El espacio de trabajo de ubicaciones

Haga clic en cualquier fila para abrir el espacio de trabajo. Tiene cuatro pestañas: **Vista general**, **Contactos y soporte**, **Relaciones** e **Historial** (los cambios hechos en la ubicación, vea [Historial de los registros](record-history.md)). Las pestañas de Contactos y soporte y Relaciones están disponibles después de guardar la ubicación por primera vez.

### Vista general

La pestaña Vista general captura información de identidad y geográfica, dividida en dos secciones, más un panel de sub-ubicaciones.

**Información básica**:
- **Nombre**: Nombre para mostrar (obligatorio)
- **Tipo de alojamiento**: Categoría de instalación (obligatorio). Los tipos de alojamiento son configurables en **Panorama IT > Configuración**.

**Detalles de ubicación**: los campos mostrados aquí dependen de la categoría del tipo de alojamiento:

Para tipos de alojamiento **propios**:
- **Empresa operadora**: La empresa que gestiona la instalación. Seleccionar una empresa rellena automáticamente País y Ciudad si están vacíos.

Para tipos de alojamiento **en la nube**:
- **Proveedor de nube**: El proveedor de nube (p. ej., AWS, Azure, GCP)
- **Región**: Región en la nube o zona de disponibilidad

Ambas categorías también muestran:
- **País**: Seleccionado de la lista de países ISO
- **Ciudad**: Nombre de la ciudad
- **Información adicional**: Notas de texto libre sobre la ubicación

**Cómo funciona**: Cambiar entre un tipo de alojamiento propio y uno en la nube borra los campos que pertenecen a la otra categoría. El editor pide confirmación antes de un cambio que borra un valor.

#### Sub-ubicaciones

Debajo del formulario principal, el panel de **Sub-ubicaciones** le permite dividir una ubicación en áreas físicas más pequeñas: edificios, salas, racks, jaulas o cualquier otra subdivisión que tenga sentido para su infraestructura.

Cada sub-ubicación tiene:
- **Nombre**: Una etiqueta corta (p. ej., "Edificio A, Sala 1, Rack 5")
- **Descripción**: Detalle adicional opcional

Las sub-ubicaciones están disponibles en cuanto la ubicación está creada. Cada fila se guarda por sí sola al salir del campo, y eliminar una sub-ubicación pide confirmación primero.

Los activos pueden asignarse a una sub-ubicación específica dentro de una ubicación, lo que le permite rastrear exactamente dónde se encuentra el hardware. La pestaña Relaciones muestra la sub-ubicación de cada activo que tiene una.

---

### Contactos y soporte

Esta pestaña organiza las personas y referencias asociadas a una ubicación en tres secciones.

**Contactos internos**: Miembros del equipo de su organización vinculados a esta ubicación. Cada fila tiene un selector de **Usuario** y un campo de texto libre de **Rol** (p. ej., "Responsable de operaciones", "Oficial de seguridad").

**Contactos externos**: Contactos de terceros extraídos de sus datos maestros de Contactos. Cada fila tiene un selector de **Contacto** y un campo de **Rol** (p. ej., "Gestor de cuenta", "Contacto NOC"). Un contacto que aún no existe se puede crear desde el selector. Consulte [Contactos](contacts.md#crear-un-contacto-desde-un-campo-de-contacto).

**Sitios web relevantes**: Enlaces útiles como portales de proveedores, documentación de instalaciones o páginas de estado. Cada fila tiene una **Descripción** y una **URL**.

Los cambios se guardan automáticamente. Añadir un contacto o un enlace lo guarda al momento, y un rol, una descripción o una URL se guarda al salir del campo.

---

### Relaciones

La pestaña Relaciones muestra los activos de esta ubicación y las aplicaciones que se ejecutan en ellos, y después los enlaces web de la ubicación. Haga clic en una fila para abrir el activo o la aplicación. La insignia de la pestaña cuenta los activos y las aplicaciones que puede ver, y los enlaces web.

| Sección | Columnas |
|---|---|
| **Activos** | Referencia (`AST-12`), nombre, sub-ubicación, tipo, entorno, proveedor, estado |
| **Aplicaciones** | Referencia (`APP-3`), nombre, entornos, ciclo de vida |

**Activos** lista los activos situados en esta ubicación. La columna **Sub-ubicación** solo aparece cuando al menos un activo tiene una sub-ubicación. La sección es de solo lectura: la ubicación de un activo se elige en el propio activo. Requiere poder leer la infraestructura.

**Aplicaciones** lista las aplicaciones con una instancia en uno de esos activos. **Entornos** muestra los entornos de esas instancias. La sección es de solo lectura y requiere poder leer las aplicaciones. Un Colaborador de negocio solo ve las aplicaciones en las que participa.

**Enlaces web**: los enlaces de la ubicación (portales de proveedores, documentación de instalaciones, páginas de estado), una fila cada uno con su nombre, el dominio del enlace y la fecha en que se añadió. Son los mismos enlaces que los **Sitios web relevantes** de la pestaña Contactos y soporte. Haga clic en un enlace para abrirlo en una pestaña nueva. Con `locations:member`:

- **Añadir enlace** abre un diálogo para una URL y un nombre opcional; el enlace se guarda al instante. Para cambiar un enlace, pase el cursor sobre su fila y haga clic en el lápiz.
- Para quitar un enlace, pase el cursor sobre su fila y haga clic en la cruz. Un mensaje nombra el enlace y ofrece **Deshacer**, que lo vuelve a crear.

---

## Eliminar una ubicación

Desde el encabezado del espacio de trabajo, haga clic en **Eliminar** (icono de papelera) para eliminar una ubicación.

- Requiere permiso `locations:member`.
- No se puede eliminar una ubicación que todavía tiene activos: el mensaje indica cuántos. Asigne primero esos activos a otra ubicación.
- Si tiene cambios sin guardar en el espacio de trabajo, esos cambios se pierden al eliminar.

---

## Tipos de alojamiento

Los tipos de alojamiento son configurables en **Panorama IT > Configuración**. Cada tipo pertenece a una categoría que controla qué campos aparecen en el espacio de trabajo.

| Tipo | Categoría | Ejemplo |
|------|-----------|---------|
| Centro de datos privado | Propio | Instalación de propiedad de la empresa |
| Colocación | Propio | Espacio alquilado en instalación compartida |
| Nube pública | Nube | AWS, Azure, GCP |
| Nube privada | Nube | Plataforma de nube operada por la empresa |
| Edge | Nube | Ubicaciones de computación en el borde |

**Valores que ya no se proponen**: el tipo de alojamiento y el proveedor ofrecen los valores que siguen disponibles en [Configuración del Panorama IT](it-ops-settings.md). Un valor con **Dejar de proponer** marcado permanece en las ubicaciones que ya lo tienen, que lo conservan al guardarse. Las demás ubicaciones no pueden tomarlo, ni en esta página ni a través de Kad. Una zona de red con **Dejar de proponer** marcado permanece en las subredes que la tienen; una subred nueva no puede tomarla.

---

## Permisos

| Acción | Nivel mínimo |
|--------|-------------|
| Ver la lista y espacio de trabajo | `locations:reader` |
| Crear, editar o eliminar una ubicación | `locations:member` |
| Configurar tipos de alojamiento y proveedores | `settings:admin` |

---

## Consejos

- **Sea consistente con los nombres**: Una convención de nomenclatura clara hace que las ubicaciones sean fáciles de identificar de un vistazo y mantiene los filtros útiles.
- **Use sub-ubicaciones para granularidad**: Si un centro de datos tiene múltiples salas o racks, modélelos como sub-ubicaciones en lugar de ubicaciones separadas. Esto mantiene la lista limpia mientras sigue rastreando la ubicación física.
- **Rastree regiones en la nube individualmente**: Cree una ubicación por región en la nube que use, no solo una por proveedor.
- **Vincule activos a ubicaciones**: Esto permite informes geográficos, planificación de recuperación ante desastres y análisis rápido de impacto durante incidentes.
- **Documente contactos temprano**: Tener los contactos de las instalaciones registrados antes de un incidente ahorra tiempo crítico cuando más importa.
