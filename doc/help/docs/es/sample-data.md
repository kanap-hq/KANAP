# Datos de ejemplo

Use la página Datos de ejemplo para descubrir Kadratis con un conjunto de datos listo para usar. Llena un espacio de trabajo vacío con Fromage & Co, una quesería ficticia, para que vea cómo funcionan juntos los presupuestos, las aplicaciones, los contratos y los proyectos antes de introducir los suyos. Cuando termine de explorar, una sola acción lo borra todo y devuelve el espacio de trabajo a su estado inicial.

## Dónde encontrarla

- Módulo: **Administración** › **Datos de ejemplo**
- Ruta: `/admin/sample-data`
- Quién puede usarla: los usuarios con el rol **Administrador**. Un nivel de permiso de módulo, incluso `admin`, no da acceso.
- Disponible solo en espacios de trabajo en la nube. Las instalaciones en sus propios servidores no tienen esta página.

La página no está disponible en el host de la plataforma. Siempre actúa sobre el espacio de trabajo en el que ha iniciado sesión.

## Qué contiene el conjunto de ejemplo

El conjunto describe Fromage & Co, una quesería ficticia:

- **4 empresas** en Francia, los Países Bajos, Italia y Estados Unidos
- **19 usuarios ficticios**, que no pueden iniciar sesión y no reciben ningún correo electrónico
- **Aplicaciones y su panorama**: 54 aplicaciones con sus despliegues, 19 interfaces que cubren todos los tipos, 16 conexiones y la red de cada sede. Algunas interfaces llegan a socios: el banco, el transportista, los distribuidores, el proveedor de nóminas
- **Fines de soporte con un plan**: cinco sistemas que han llegado al fin de su soporte o están cerca, cada uno vinculado al proyecto que se ocupa de él. Algunos de estos proyectos terminan después de la fecha, y el informe lo indica
- **El software de tres servidores**: veinte instalaciones leídas de un archivo de inventario. Algunas tienen vulnerabilidades conocidas, y cuatro programas esperan su decisión
- **Contratos, el presupuesto del año en curso, proyectos y tareas**
- **Un año de trabajo planificado**: unos veinte proyectos con sus equipos, algunos con fases e hitos. El conjunto incluye también las competencias y la disponibilidad de quince colaboradores, seis meses de tiempo registrado y dos versiones guardadas de la hoja de ruta
- **Líneas presupuestarias clasificadas según las [dimensiones recomendadas](analytics.md#dimensiones-recomendadas)**: cada línea tiene un tipo de coste y un dominio TI, las líneas CAPEX y las líneas build tienen un motivo, y las líneas CAPEX una prioridad. El conjunto añade también **Recurrencia**, **Dominio de negocio** y **Referencia presupuestaria**, con sus valores, en el idioma del espacio de trabajo

Abra la pestaña [Costes](portfolio-projects.md#costs) del proyecto Workday para comparar el presupuesto congelado, el coste real de seis meses de trabajo registrado y el coste previsto al finalizar. El coste de la formación se añadió después de congelar el presupuesto.

Las fechas siguen el año en curso, de modo que el presupuesto siempre parece actualizado. Los proyectos, las solicitudes y sus tareas se fechan a partir del día de la carga, de modo que la hoja de ruta siempre tiene una historia que contar. Los equipos están ocupados entre un 80 y un 90 % durante los próximos tres meses. Tres proyectos llevan retraso, y la hoja de ruta nombra a la persona de la que depende cada uno. Dos plazos no se pueden cumplir, y una solicitud retrasaría otros dos proyectos. La carga tarda alrededor de un minuto.

El conjunto se carga en el idioma del espacio de trabajo: inglés, francés, alemán o español (inglés para cualquier otro idioma). Los títulos, las descripciones, las etiquetas de las tareas, los incidentes y los documentos están traducidos. Los tipos de activo que añade el conjunto se nombran en ese idioma. Los nombres de empresas, personas, proveedores y aplicaciones no cambian, y algunos nombres locales de las empresas francesa, neerlandesa e italiana conservan su propio idioma. Tras un borrado, una nueva carga se hace en el mismo idioma.

Los usuarios ficticios no tienen contraseña ni acceso. Sirven para que los responsables, las personas asignadas y los equipos de proyecto resulten realistas. Kadratis no les envía ningún correo, y el borrado los elimina.

## Cargar los datos de ejemplo

Los datos de ejemplo solo se cargan en un espacio de trabajo vacío. Un espacio de trabajo se considera vacío cuando no contiene nada de lo siguiente:

- datos de negocio como aplicaciones, activos, contratos, líneas de presupuesto, proyectos, solicitudes o tareas
- datos maestros más allá de lo que un espacio de trabajo nuevo tiene al empezar: empresas adicionales, proveedores, contactos, departamentos, centros de coste o ubicaciones
- configuración que usted haya añadido: un plan de cuentas propio, categorías analíticas, clasificación del portafolio, calendarios laborales adicionales, integraciones o agentes de IA
- documentos fuera de la biblioteca de plantillas

Lo que un espacio de trabajo nuevo crea por usted (su primera empresa, el plan de cuentas predeterminado, el calendario de su país y las dimensiones recomendadas) no cuenta.

**Para cargar el conjunto**:

1. Abra **Administración** › **Datos de ejemplo**.
2. Haga clic en **Cargar datos de ejemplo**.
3. Lea el resumen del cuadro de diálogo y confirme con **Cargar datos de ejemplo**.

La página sigue la carga paso a paso (por ejemplo, «Paso 4 de 21: planes de cuentas») y el estado cambia a **Cargados** al terminar. La franja de estado muestra entonces cuándo se cargaron los datos y quién lo hizo. Todo lo que ve en Kadratis se actualiza con los nuevos datos.

**Si la carga no es posible**, la página no muestra el botón **Cargar datos de ejemplo**. Indica el motivo:

- el espacio de trabajo ya contiene datos. La página lista entonces cada tipo de objeto que impide la carga, con su número y un enlace a su lista, por ejemplo **Aplicaciones (4)**, **Proveedores (1)**. Quítelos para cargar los datos de ejemplo, o siga trabajando sin ellos. Durante el periodo de prueba, también puede borrar el espacio de trabajo (véase más abajo).
- la suscripción está congelada
- el periodo de prueba ha terminado

El banner de la página de inicio permanece entonces oculto. El borrado de los datos de ejemplo cargados sigue siendo posible en un espacio de trabajo congelado (véase más abajo).

**Si la carga falla**, Kadratis devuelve por sí mismo el espacio de trabajo a su estado inicial. El estado muestra **Error de carga** con la fecha, y la página indica el motivo. Haga clic en **Reintentar** para iniciar otra carga.

!!! warning "Espere a que termine la carga"
    Mientras se ejecuta una carga, todo lo que se cree en el espacio de trabajo se borra si la carga falla. Espere a que el estado muestre **Cargados** antes de empezar a trabajar de verdad.

## El banner de la página de inicio

Mientras el espacio de trabajo está vacío y nunca se han cargado datos de ejemplo, los administradores ven una línea en la parte superior de la página de inicio: «Descubra Kadratis con datos de ejemplo.»

- **Cargar** abre el mismo cuadro de diálogo que la página.
- **Ocultar** elimina la línea de forma definitiva, para todos los administradores del espacio de trabajo. La página en **Administración** › **Datos de ejemplo** sigue disponible.
- Mientras los datos de ejemplo están a punto de cargarse, la línea lo indica y muestra un indicador de progreso.
- Mientras se ejecuta una carga, la línea muestra el paso en curso.
- Si una carga falla, la línea indica el motivo y ofrece **Reintentar**.

La línea desaparece en cuanto el espacio de trabajo contiene datos. No vuelve tras un borrado. Para cargar el conjunto de nuevo, use **Administración** › **Datos de ejemplo**.

## Borrar todo y empezar de cero

La página ofrece **Borrar todo y empezar de cero** en dos casos:

- Hay datos de ejemplo cargados, o una carga falló y no pudo restablecer el estado inicial. Funciona con cualquier suscripción, incluso congelada o con el periodo de prueba caducado.
- Durante el periodo de prueba, el espacio de trabajo contiene datos propios y ningún dato de ejemplo. Una vez terminado el periodo de prueba (suscripción contratada o prueba caducada), ese espacio de trabajo ya no se puede borrar: la página solo lista lo que impide la carga.

Una vez borrado, el espacio de trabajo queda vacío y la página ofrece **Cargar datos de ejemplo**.

**Esta acción no se puede deshacer.** Todo el contenido del espacio de trabajo se borra, tanto si procede del conjunto de ejemplo como de su propio trabajo, y el espacio de trabajo vuelve a su estado inicial.

**Qué se borra**:

- todos los registros: aplicaciones, contratos, presupuesto, proyectos, solicitudes, tareas, documentos, datos maestros, etc.
- los archivos subidos y los adjuntos
- los usuarios de ejemplo

**Qué se conserva**:

- las cuentas de usuario reales y sus roles
- la suscripción
- el nombre, la dirección y el logotipo del espacio de trabajo
- la conexión de inicio de sesión único
- la configuración de IA
- el registro de auditoría

**Qué vuelve a los valores predeterminados**: la configuración guardada en el espacio de trabajo, es decir, las monedas, las columnas presupuestarias y el catálogo de clasificación. También se borran las tarifas diarias de los proyectos, incluidas las que introdujo antes de cargar los datos de ejemplo.

**Para borrar**:

1. Haga clic en **Borrar todo y empezar de cero**.
2. El cuadro de diálogo enumera lo que se conserva. Si ha creado elementos desde que se cargaron los datos de ejemplo, indica también cuántos (por ejemplo, «También se borrarán 12 elementos creados desde la carga de los datos de ejemplo»). Esos elementos se borran con el resto.
3. Escriba el nombre del espacio de trabajo, tal como aparece en el cuadro de diálogo, en el campo **Nombre del espacio de trabajo**. Las mayúsculas y los espacios alrededor del nombre no importan.
4. Haga clic en **Borrar todo**. El botón permanece desactivado hasta que el nombre coincide.

El borrado tarda unos segundos. El estado muestra **Borrando** y después **Sin cargar**. Durante esos segundos, Kadratis rechaza los cambios de todos los usuarios del espacio de trabajo, y un error indica que se vuelva a intentar en un momento. La lectura sigue funcionando.

Si el borrado falla, la página muestra «No se pudo borrar el contenido del espacio de trabajo. No se ha modificado nada.» No se pierde nada y puede volver a intentarlo.

Cuando el espacio de trabajo se ha borrado, cada administrador recibe un correo electrónico que indica quién lo borró y cuándo. El registro de auditoría conserva constancia de la operación.

Tras el borrado, el espacio de trabajo queda como nuevo: puede volver a cargar los datos de ejemplo desde la página o empezar a introducir sus propios datos. El banner de la página de inicio no vuelve.

## Consejos

- **Explorar y luego limpiar**: cargue los datos de ejemplo para conocer el producto o preparar una demostración, y bórrelos antes de introducir datos reales. Si mezcla ambos, el borrado también elimina sus propias entradas.
- **Comprobar el número antes de borrar**: el número de elementos creados desde la carga indica si alguien ha empezado a trabajar de verdad en el espacio de trabajo.
- **Una persona a la vez**: en un espacio de trabajo solo puede ejecutarse una carga o un borrado a la vez. Si otro administrador ha iniciado uno, la página muestra su progreso.
- **Los usuarios reales están a salvo**: el borrado conserva todas las cuentas reales, así que nadie pierde el acceso al espacio de trabajo.
