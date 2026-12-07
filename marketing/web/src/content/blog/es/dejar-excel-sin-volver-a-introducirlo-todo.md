---
title: "Dejar Excel sin volver a introducirlo todo: sus archivos en Kadratis en 15 minutos"
description: "El inventario de aplicaciones, el presupuesto y los contratos de la dirección de TI viven en libros de Excel. Kad, el agente de IA de Kadratis, lee estos archivos sin modificarlos, asocia los posibles duplicados y le muestra todo antes de escribir. La guía paso a paso."
date: 2026-12-09
topic: guides
features: [ai, it-landscape, budget]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: moving-off-excel-without-retyping
---

El inventario de aplicaciones, el presupuesto, los contratos: en la mayoría de las direcciones de TI, estos datos viven en libros de Excel, a menudo desde hace años. Es la primera objeción a la hora de probar una herramienta de gobierno de TI: «todo está en Excel, no vamos a volver a introducirlo todo».

Con Kadratis, no hay nada que volver a introducir ni que reformatear:

- Kad, el agente de IA de Kadratis, lee su archivo tal como está, con sus nombres de columnas.
- Lo importa, o le devuelve un libro limpio con el formato de Kadratis.
- Los duplicados y los nombres mal escritos se asocian a los registros existentes, si ya ha empezado a introducir datos.
- Todo el archivo se comprueba antes de escribir nada.
- Excel puede seguir siendo una herramienta de trabajo: se exporta, se retoca, se vuelve a importar.

Esta guía sigue estos pasos en orden, con un orden de carga recomendado para empezar.

## Kad lee su archivo

![En Kad, un inventario de aplicaciones con encabezados propios adjunto a la pregunta «Import these applications.», la respuesta de Kad y su vista previa: cada columna de la importación con la columna del archivo que lee, su confianza y el número de valores leídos.](/screenshots/blog/kad-import-inventory-2026-12-06.png)

Una importación suele empezar con un trabajo ingrato: descargar la plantilla de la herramienta, renombrar sus columnas, cambiar el formato de las fechas, traducir los valores de las listas. Kad hace este trabajo por usted.

**Adjunte el libro a la conversación.** Con el clip, arrastrando y soltando o pegando, y después pida: «Importa estas aplicaciones». Kad lee los libros de Excel (.xlsx) y los archivos CSV.

**Interpretación de las columnas.** Kad hace corresponder «Nom appli», «Éditeur», «Resp. métier» o «Mise en prod», los encabezados en francés de nuestro archivo de demostración, con las columnas de la importación, sean cuales sean su nombre, su orden y su idioma. Su vista previa muestra, para cada columna de la importación, la columna del archivo que lee, la **Confianza** de Kad y el número de valores leídos. También lista las columnas que deja de lado, los valores que no pudo leer y sus **Suposiciones**.

**Los valores se convierten.** Una fecha escrita 01/03/2027, un importe escrito 12 280,50, un sí o un no, un estado escrito en francés o en inglés, un país escrito por su nombre: cada celda se lee como la importación la espera.

**El modelo de IA no recibe todo el archivo.** Ve los encabezados, el tipo de cada columna, las diez primeras filas y los valores que se repiten. La lectura de todas las filas y su comprobación las hace después la aplicación, no el modelo.

Consulte [Importar una hoja de cálculo](https://doc.kadratis.com/es/ai-assistant/#importar-una-hoja-de-calculo) en la página de Kad del manual.

## Importar enseguida o recuperar el archivo convertido

La vista previa de Kad tiene dos salidas.

**Aprobar** lanza la importación con sus propios derechos: Kad no escribe nada que usted no pudiera escribir. La vista previa muestra después lo que se creó y se actualizó, y la pestaña **Historial** de cada registro indica un cambio hecho por Kad para usted.

**Descargar el archivo (.xlsx)** le devuelve su archivo convertido al formato de Kadratis: las columnas de la importación, sus valores tal como los lee la importación, una fila por cada fila de su archivo. Es útil cuando otra persona todavía tiene que completar o revisar el archivo: se termina en Excel y después se importa con el botón **Importar** de la lista.

**Dieciocho listas se importan así**: aplicaciones, activos, proyectos, solicitudes, tareas, incidentes, líneas presupuestarias, contratos, proveedores, contactos, empresas, departamentos, centros de coste, cuentas, valores de las dimensiones analíticas, procesos de negocio, calendarios laborales y vínculos de las tecnologías.

**La vía de importación manual sigue ahí.** Cada lista tiene su botón **Importar**, con **Descargar plantilla**. Las principales ofrecen también **Descargar un ejemplo**: un libro lleno de ejemplos, con una hoja de notas que dice lo que acepta cada columna.

## La detección de duplicados

![La continuación de la conversación, «Dell is Dell Technologies and Generix is Generix Group. Link them.», y la nueva vista previa: los dos proveedores asociados con Deshacer, dos aplicaciones que se parecen a aplicaciones existentes con sus tres opciones, y los botones Aprobar, Rechazar y Descargar el archivo (.xlsx).](/screenshots/blog/kad-import-lookalikes-2026-12-06.png)

Un archivo mantenido a mano escribe «Dell» aquí y «Dell Technologies» allá, olvida un acento, nombra un tipo de coste en inglés. Importado tal cual, crea proveedores y aplicaciones duplicados.

**Los nombres se asocian a los registros existentes.** Un nombre escrito con otras mayúsculas u otros acentos encuentra su registro: «Fromagerie Leger» para «Fromagerie Léger». Para un nombre escrito de otro modo, como «Dell» para «Dell Technologies», Kad propone el registro existente, por sí mismo o cuando usted se lo dice, y la vista previa señala esta asociación con **Propuesto por Kad**.

**Cada asociación se puede deshacer.** La comprobación las lista bajo **N valores asociados**, con **Deshacer** en cada una. Una vez deshecha, el nombre se lee como un valor nuevo.

**Un registro que ya existe no se crea dos veces.** Una aplicación o una línea presupuestaria del archivo que se parece a un registro existente se descarta por defecto. La vista previa la lista bajo **Se parece a una aplicación existente**, y usted elige para cada una, o para todas: dejarla descartada, **Crear de todos modos** o **Actualizar APP-12**. Un archivo importado dos veces no crea nada: la vista previa indica «Nada que importar.»

Consulte [Nombres de registros](https://doc.kadratis.com/es/csv-files/#names-of-records) en el manual.

## Todo se comprueba antes de escribir

El temor, con una importación, es la carga a medias: doscientas filas creadas, un error en la fila 201 y un repositorio que limpiar.

**La comprobación lee todo el archivo.** Es la misma con Kad (**Comprobación de la importación**) y con el botón **Importar** de la lista (**Verificación previa**). Cuenta las filas que se crearán, las que se actualizarán y las que no cambian, y los valores que se borrarán.

**Cada error da su fila y su columna.** El número es el de la fila en su archivo. Con Kad, dígale lo que designa un valor, o corrija el archivo y adjúntelo de nuevo: prepara una nueva vista previa.

**Todo o nada.** Un archivo con un solo error no carga nada, y no se escribe nada antes de su aprobación.

**Una lectura ambigua se señala.** `01/03/2027` es el 1 de marzo en francés y el 3 de enero en inglés. Cuando una fecha o un importe puede leerse de dos maneras, la comprobación indica cómo leyó el archivo, con un botón para cambiar la lectura.

Consulte [Archivos CSV y Excel](https://doc.kadratis.com/es/csv-files/) en el manual.

## El presupuesto en un solo libro

![La comprobación de un libro presupuestario con el botón Importar de la lista, con Crear los proveedores que faltan marcada: seis líneas por crear, una advertencia sobre una cuenta que espera una introducción por cantidad y precio, y dos valores asociados, «Logiciel» para Software y «Matériel» para Hardware.](/screenshots/blog/budget-file-check-2026-12-06.png)

El presupuesto es el archivo más trabajado de la dirección de TI: una fila por gasto, una columna por año o por mes.

**Un único archivo para OPEX y CAPEX.** La columna `nature` indica el tipo de cada línea. Los importes se dan en totales anuales o mes a mes, para las cinco columnas presupuestarias: presupuesto, revisión, previsión, realizado y aterrizaje previsto (por defecto; las columnas son configurables).

**Los proveedores que faltan se crean en la carga** si marca **Crear los proveedores que faltan**, una sola vez para dos grafías del mismo nombre. Los nuevos valores de las dimensiones analíticas también se crean, y un valor escrito en otro idioma se asocia: `Hardware` para `Matériel`.

**Los valores fuera de lo común se señalan.** Un importe diez veces mayor o menor que el de las líneas comparables, una fecha de inicio posterior a los años de los importes, una moneda que no es la de la empresa que paga, un importe en una cuenta que espera una introducción por cantidad y precio. Son advertencias: la carga sigue permitida.

**Lo que el archivo no crea.** Las empresas, las cuentas, los centros de coste y los usuarios deben existir antes de la carga. Un valor desconocido es un error de fila, que dice dónde añadirlo.

Consulte [Cargar un presupuesto desde una hoja de cálculo](https://doc.kadratis.com/es/budget-file/) en el manual. Una vez cargadas las líneas, la serie [Construir el presupuesto de TI](/es/blog/opex-aterrizaje-previsto) toma el relevo.

## Excel sigue siendo una herramienta de trabajo

Importar no es un viaje de ida. Muchas revisiones presupuestarias se hacen en una hoja de cálculo, y no hay razón para que eso cambie.

**Exportar, retocar, volver a importar.** Cada lista se exporta en CSV o en Excel. A la vuelta, Kadratis compara cada celda del archivo con lo que contiene y solo escribe lo que ha cambiado. Un archivo exportado y vuelto a importar tal cual no cambia nada.

**Una regla para todas las celdas.** Una celda vacía conserva el valor guardado. Un `-` solo lo borra. Una columna ausente del archivo nunca se escribe: un archivo puede contener solo la referencia de los registros y las columnas que se van a cambiar.

**Los cambios hechos entretanto se señalan.** Si alguien modificó una línea presupuestaria después de su exportación, la comprobación la lista bajo **Modificadas desde la exportación**, con su autor y su fecha.

**Cada uno en su ámbito.** Una persona cuyo acceso está limitado a una empresa o a un centro de coste exporta las líneas que ve y solo modifica las de su ámbito. Una filial trabaja su archivo sin ver el presupuesto del grupo.

Consulte [Celdas vacías y `-`](https://doc.kadratis.com/es/csv-files/#empty-cells-and-clearing) en el manual.

## Quince minutos, en qué orden

Una línea presupuestaria suele requerir una empresa, una cuenta y un proveedor. Por eso es más eficaz cargar en un orden determinado.

**Para un equipo pequeño, cuatro pasos:**

1. **El plan de cuentas.** Active un modelo de plan estándar (vienen precargados al crear su espacio de trabajo), o importe su propio plan de cuentas.
2. **Las empresas.** Una primera empresa se crea automáticamente con su espacio de trabajo.
3. **El archivo presupuestario**, con **Crear los proveedores que faltan** marcada.
4. **El inventario de aplicaciones**.

**Una organización más grande** añade, antes del presupuesto, los usuarios, los centros de coste, los proveedores y los valores de las dimensiones analíticas.

**Quince minutos, ¿para qué?** Para un archivo: adjuntarlo, revisar la vista previa, aprobar. Con nuestro inventario de demostración de doce aplicaciones, Kad entrega su vista previa en menos de veinte segundos; el resto del cuarto de hora es su revisión. Retomar todo el repositorio de un grupo lleva más tiempo, pero ese tiempo se dedica a decidir (qué duplicado conservar, qué cuenta elegir), no a volver a introducir.

**Cada importación deja rastro.** El registro de auditoría anota el nombre del archivo y el número de filas, y el **Historial** de cada registro dice quién lo creó o modificó y cuándo.

Consulte [Cargar un presupuesto completo](https://doc.kadratis.com/es/budget-file/#cargar-un-presupuesto-completo) en el manual.

## Los límites

- **Formatos admitidos.** Los libros `.xlsx` y los archivos CSV. Un archivo `.xls` antiguo o una hoja OpenDocument `.ods` se rechaza, con un mensaje que dice cómo volver a guardarlo.
- **Una sola hoja.** Kadratis solo lee la primera hoja del libro, y la comprobación dice cuál.
- **Tamaño.** 20 000 filas por archivo, y 5 MB para un archivo adjunto a Kad.
- **Derechos.** Hace falta el derecho de importar en la lista, en general el nivel Administrador del módulo. Sin él, Kad nombra el derecho que falta y no prepara ninguna vista previa.
- **Sin Kad.** Los usuarios importan desde la interfaz habitual, botón Importar.
- **Sin importación.** Las ubicaciones, las interfaces y las conexiones se introducen en pantalla. Sigue siendo la solución más rápida para unas decenas de entradas y le familiarizará con la interfaz de Kadratis.
- **Cantidad y precio.** El archivo presupuestario lleva los totales y los meses. Las líneas de cálculo por cantidad y precio se introducen en la pestaña **Presupuesto** de la línea.

## Para probarlo

Tome uno de sus libros, adjúntelo a Kad y lea la vista previa: no se escribe nada antes de su aprobación. Basta con una prueba gratuita de 14 días de nuestra versión alojada, con los datos de ejemplo del grupo ficticio Fromage & Co para ver las asociaciones en acción. Kadratis es totalmente de código abierto: también puede instalarse gratis en sus propios servidores.
