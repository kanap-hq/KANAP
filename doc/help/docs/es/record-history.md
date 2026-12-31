# Historial de los registros

El historial de un registro lista los cambios que se le han hecho: quién cambió qué, y cuándo. Responde a preguntas habituales, como «¿quién subió este importe?» o «¿cuándo se desvinculó este contrato?», sin pasar por el registro de auditoría.

## Dónde encontrarlo

- **Pestaña Historial**, la última pestaña del registro: líneas presupuestarias (vea [Líneas presupuestarias](budget-lines.md#historial)), contratos, empresas, departamentos, proveedores, ubicaciones, conexiones, interfaces, aplicaciones, activos, tecnologías, incidentes, proyectos, solicitudes, tareas y colaboradores.
- **Botón Historial** en la cabecera, que abre el historial en un panel lateral: [utilidades](utilities.md), cuentas, centros de coste, calendarios laborales, procesos de negocio, dimensiones y valores analíticos, y contactos.
- **Pestaña Historial** de un documento de la base de conocimiento, debajo de la lista de sus versiones.
- **Pestaña Historial** en la ventana de una persona, después de **Identidad** y **Acceso a los datos** (**Administración > Usuarios**), y **botón Historial** en la tarjeta de un rol (**Administración > Roles**).

Un incidente conserva también su pestaña **Diario**. El diario cuenta lo que ocurrió durante el incidente. El historial lista los cambios del registro.

El flujo de actividad de un proyecto, una solicitud o una tarea solo muestra los comentarios y las decisiones. Los cambios del registro están en su historial. En una tarea, un comentario escrito al cambiar el estado muestra ese cambio.

## Quién puede verlo

- Cualquier persona que pueda abrir el registro puede leer su historial. No se necesita ningún permiso adicional.
- Con un acceso a los datos limitado a ciertas empresas o centros de coste, una persona solo ve el historial de los registros incluidos en su acceso. Vea [Acceso a los datos](data-access.md).
- Un incidente restringido sigue oculto para quien no puede verlo, y también el historial de sus tareas.
- El historial de una persona y de un rol es la excepción: solo una persona que administra los usuarios y tiene acceso a todos los datos puede leerlo. Se muestra para cada persona que abra, incluidas su propia cuenta y una persona con más derechos que usted.
- Una vez eliminada una persona o un rol, su historial ya no se abre desde estas pantallas. La entrada de la eliminación queda en el [Registro de auditoría](audit-log.md).

## Qué muestra una entrada

El historial lista una entrada por cambio, la más reciente arriba. Cada entrada muestra:

- la fecha y la hora del cambio;
- su autor: una persona, **Sistema** para los cambios que Kadratis hace por sí mismo, **Importación** para los cambios cargados desde un archivo, o **Kad para** una persona cuando el asistente hizo el cambio en su nombre;
- para el registro en sí, el evento: **Creado**, **Actualizado** o **Eliminado**; para sus partes, el título o el evento de la parte;
- cada campo cambiado, con su valor antes y después (`antes → después`).

Un cambio de importe indica el año, la columna, el total del año antes y después, y los meses modificados. Los campos de una entrada siguen el orden alfabético de sus nombres, como en el [Registro de auditoría](audit-log.md).

Un cambio hecho por Kad deja las mismas entradas que el mismo cambio hecho en la pantalla, marcadas **Kad para** la persona que lo aprobó. Cuando pide a Kad que deshaga un cambio, la reversión deja sus entradas de la misma manera.

Los historiales largos se cargan por páginas: haga clic en **Cargar más** al final de la lista para ver los cambios más antiguos.

## Cambios en los elementos de un registro

El historial también lista los cambios en los elementos de un registro. En una línea presupuestaria, por ejemplo:

- los importes, por año y columna de presupuesto;
- las dimensiones analíticas;
- las asignaciones;
- los enlaces y los archivos adjuntos;
- los contactos;
- las aplicaciones, tecnologías y activos vinculados;
- las tareas.

Tras eliminar una dimensión analítica o un valor, el historial de la línea presupuestaria sigue mostrando su último nombre si consta en el registro de auditoría.

En una columna de presupuesto construida con **Cantidad y precio**, la entrada de una introducción de importes también indica qué cambió en el cálculo, justo encima del cambio de importes:

- cada propiedad modificada de una línea valorada: calendario, cantidad, unidad, precio unitario, precio por, frecuencia, días por mes o periodo. La línea se nombra por su descripción, o por su número cuando no tiene. Por ejemplo: «Línea valorada Consultor, calendario: Francia → Alemania»;
- los días laborables de un calendario, por calendario y año, cuando usa de nuevo las líneas tras un cambio en el calendario. Por ejemplo: «Días laborables de Francia 2027: 218 → 217»;
- los calendarios que una copia de columna no pudo conservar, con las palabras de la vista previa de la copia.

Una columna restaurada los lista de la misma forma. Las entradas más antiguas también los muestran.

En los demás registros, el historial lista del mismo modo los vínculos y los elementos que contienen: líneas presupuestarias, aplicaciones, activos, contratos, miembros del equipo, contactos, dependencias, enlaces web, documentos integrados, archivos adjuntos, tareas, despliegues y puntuaciones por criterio.

Un vínculo entre un proyecto o una solicitud y una aplicación, un activo o una línea presupuestaria, o entre una aplicación y una línea presupuestaria, aparece en el historial de ambos registros, sea cual sea aquel al que se añadió o del que se quitó. Un cambio de varios vínculos a la vez da a cada registro vinculado su propia entrada.

Una tarea movida de un proyecto, un contrato, una línea presupuestaria o un incidente a otro aparece en el historial de ambos: retirada del primero, con el registro al que fue, y añadida al segundo, con el registro del que viene. Cuando uno de los dos es un incidente restringido que usted no puede ver, el historial del otro no muestra nada del traslado.

Un cambio en un [trabajo de interfaz](interfaces.md#jobs) aparece en el historial de cada interfaz que lo usa. Un mensaje vinculado a un trabajo, o desvinculado, aparece en el historial de su interfaz.

## Registros que no puede leer

Una entrada puede nombrar otro registro, por ejemplo un contrato vinculado a la línea. Si no puede abrir ese registro, la entrada lo nombra solo por su tipo, por ejemplo «un contrato». Un registro eliminado desde entonces aparece como «un contrato eliminado».

En un contrato, un proyecto o una solicitud, una persona con acceso a los datos limitado ve las líneas presupuestarias fuera de su acceso como un recuento, sin sus nombres: «y 2 líneas fuera de su acceso».

## Valores que el historial no muestra

- Un cambio del correo, del teléfono, del móvil o de las notas de un contacto se lee **Correo modificado**, **Teléfono modificado**, **Móvil modificado** o **Notas modificadas**. El valor queda fuera del historial.
- El historial de una persona muestra su nombre, correo, cargo, teléfonos, empresa, departamento, estado, tipo de cuenta, roles (incluido el rol principal) y acceso a los datos. Su contraseña, su autenticación de dos factores, su identificador de inicio de sesión único y sus inicios de sesión quedan fuera; los inicios de sesión están en el [Registro de auditoría](audit-log.md).
- El historial de un rol muestra su nombre, su descripción, cada derecho con su nivel antes y después, y el rol del que se copió.
- Para un contenido largo, la entrada indica solo que ha cambiado: **Contenido modificado** para el cuerpo de un documento de la base de conocimiento, **Días laborables modificados** para los días de un calendario laboral, **Descripción modificada**, **Objetivo modificado** o **Situación actual modificada** para los textos largos de los demás registros.

## Páginas de configuración { #settings-pages }

La mayoría de las páginas de configuración tienen un botón **Historial**, el último de su cabecera. Abre el mismo panel lateral, con los cambios de la configuración de esa página solamente: quién cambió qué valor, y cuándo.

- Cualquier persona que pueda abrir la página puede leer su historial, también una persona con acceso de solo lectura.
- Cada entrada muestra los valores cambiados antes y después, con las palabras del [Registro de auditoría](audit-log.md). Un secreto sustituido, como una clave de API, se lee como sustituido. Su valor nunca aparece.
- Los usuarios, los roles y el acceso a los datos guardan el historial de cada persona y de cada rol (vea más arriba). Una página que ejecuta una operación, como la copia de un presupuesto, no tiene botón Historial: los registros que cambia guardan sus propias entradas.

## Preguntar al asistente

[Kad](ai-assistant.md#tool-calls) lee el historial de un registro con los mismos derechos que su página. Pregunte, por ejemplo: «¿Quién cambió los importes de BL-12?» o «¿Qué cambió en TEC-3 este año?» Kad responde solo a partir de la pestaña Historial: para un registro que no la tiene, indica que Kadratis no guarda historial de él.

## El registro de auditoría completo

El historial se limita a lo que necesita un lector. El registro técnico completo de cada cambio, en todo el espacio de trabajo, sigue en **Administración > Registro de auditoría**. Vea [Registro de auditoría](audit-log.md).
