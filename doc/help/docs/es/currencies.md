# Monedas

La página Monedas (**Gestión presupuestaria > Configuración > Monedas**) es donde configura cómo se almacenan, muestran y convierten las monedas en su espacio de trabajo. Controla la moneda de reporte de todo el espacio de trabajo, las monedas predeterminadas para nuevos elementos y restricciones opcionales sobre qué monedas pueden utilizarse.

## Quién puede verla y modificarla

Las monedas son un parámetro del presupuesto. La página está junto a los demás parámetros del presupuesto, en la [Configuración del presupuesto](budget-operations.md).

- **Abrir la página**: Configuración y operaciones del presupuesto con nivel Lector (`budget_ops:reader`), como el rol integrado Miembro de presupuesto. Un lector ve los mismos campos y tipos, en solo lectura, sin la sección **Operaciones** y sin **Introducir un tipo**. El rol integrado Lector de presupuesto lee las líneas presupuestarias y no su configuración: no ve la página.
- **Cambiar la configuración, actualizar los tipos e introducir tipos manuales**: Configuración y operaciones del presupuesto con nivel Administrador (`budget_ops:admin`).
- **Usar monedas en las líneas**: los usuarios de OPEX y CAPEX eligen entre las monedas permitidas en los formularios de sus líneas, sin abrir esta página.

Una persona con acceso a los datos limitado no ve la página. El permiso **Configuración** del panorama IT no da acceso a las monedas. Solo cubre la configuración del panorama IT.

Para información sobre conceptos de moneda y mecánicas de conversión, consulte la guía de Gestión de monedas.

## La configuración

Las tres monedas se eligen en la lista de monedas ISO: escriba un código o un nombre, por ejemplo `CHF` o `Suizo`, y elija la moneda.

### Moneda de reporte
La **moneda de todo el espacio de trabajo** utilizada para todos los informes, totales y visualizaciones de listas. Cuando cambia esta moneda:
  - Todas las columnas anuales de OPEX y CAPEX se convierten a la nueva moneda de reporte
  - Los totales en informes se recalculan usando la nueva base
  - **Sus datos almacenados no cambian**: solo se ven afectadas la visualización y la conversión

**Ejemplo**: Si cambia de EUR a USD, los totales de su lista OPEX se mostrarán en USD, pero la moneda almacenada de cada elemento (EUR, GBP, etc.) permanece igual.

**Consejo**: Elija una moneda de reporte que coincida con el estándar de reporte financiero de su grupo (p. ej., EUR para sede europea, USD para grupos con sede en EE. UU.).

### Moneda OPEX predeterminada
La moneda que se **prerellena** cuando crea una nueva línea OPEX (gasto). Esto no restringe qué monedas puede seleccionar: solo ahorra tiempo ofreciendo un valor predeterminado sensato.

**Ejemplo**: Si la mayoría de su gasto recurrente es en EUR, establézcala como EUR. Los usuarios aún pueden seleccionar manualmente GBP, USD o cualquier otra moneda permitida.

### Moneda CAPEX predeterminada
La moneda que se **prerellena** cuando crea una nueva línea CAPEX. Funciona igual que la Moneda OPEX predeterminada, pero para gastos de capital.

**Consejo**: Si su CAPEX se adquiere mayoritariamente en una moneda diferente al OPEX diario (p. ej., USD para compras de hardware), establezca un valor predeterminado diferente aquí.

### Monedas permitidas
Las monedas que los usuarios pueden seleccionar al crear o editar líneas OPEX y CAPEX, una etiqueta por moneda. Escriba un código o un nombre para añadir una; haga clic en la cruz de una etiqueta para quitarla.

  - **Vacío (predeterminado)**: Los usuarios pueden seleccionar cualquier moneda ISO. El campo vacío muestra **Todas las monedas**
  - **Una lista** (p. ej., EUR, USD, GBP): Solo estas monedas aparecen en los formularios de línea
  - **La moneda de reporte y las monedas predeterminadas siempre están permitidas**: en cuanto la lista contiene una moneda, Kadratis le añade la moneda de reporte y las dos monedas predeterminadas. Sus etiquetas son grises y no tienen cruz. Elegir una nueva moneda predeterminada la añade a la lista
  - **Volver a todas las monedas**: el botón de borrar al final del campo vacía la lista, y todas las monedas vuelven a estar permitidas. Quitar las demás etiquetas una a una deja en la lista la moneda de reporte y las monedas predeterminadas

**¿Por qué usar esto?**
Limitar las monedas permitidas ayuda cuando:
  - Su fuente de datos FX no cubre monedas exóticas
  - Desea imponer estandarización entre equipos
  - Necesita prevenir errores por códigos mal escritos u obsoletos

**Consejo**: Deje esto vacío a menos que tenga una razón específica para restringir. Si lo hace, incluya todas las monedas que sus equipos utilizan activamente (p. ej., EUR, USD, GBP, CHF, PLN).

## Guardar cambios

Cada campo se guarda en cuanto elige un valor: no hay botón Guardar. La cabecera de la página indica **Guardando…** y después **Guardado**. Cada cambio queda registrado en el registro de auditoría, con los ajustes de antes y de después.

Cuando el servidor rechaza un valor, el campo vuelve a mostrar el valor guardado y el motivo aparece debajo.

Cuando un cambio incorpora una moneda que no era la moneda de reporte, ni una predeterminada, ni una permitida, Kadratis recupera para ella los tipos del año en curso y escribe el resultado junto a **Actualizar los tipos** (consulte [Actualizar los tipos](#actualizar-los-tipos)). Quitar una moneda, o vaciar la lista de monedas permitidas, no recupera nada.

**Importante**: Cambiar la moneda de reporte afecta de inmediato a la visualización de todas las listas e informes. Planifique el cambio para un momento sin cierre de informes en curso.

### Cambiar la moneda de reporte

Cuando elige una nueva moneda de reporte, primero se abre un diálogo de confirmación, por ejemplo **¿Cambiar la moneda de reporting a USD?**. Indica lo que provoca el cambio:

  - Cada importe se convierte a la nueva moneda al tipo de su año. Los tipos se recuperan para los años en uso.
  - Los tipos manuales introducidos para la moneda de reporte actual dejan de aplicarse. El diálogo los enumera por moneda, año y tipo. Vuelven a aplicarse si más adelante elige de nuevo la moneda actual.
  - Para cada año con versiones presupuestarias congeladas: estas versiones conservan los tipos de su congelación, convertidos a la nueva moneda al tipo del año (consulte [Años congelados](#anos-congelados)).
  - La nueva moneda se añadirá a las monedas permitidas, si la lista aún no la incluye.

Los tres últimos puntos solo aparecen cuando se aplican. Haga clic en **Cambiar la moneda** para guardar. **Cancelar**, o la tecla Escape, vuelve a poner la moneda actual en el campo y no guarda nada.

Kadratis recupera entonces los tipos de la nueva moneda para cada año en uso: los años presupuestarios (congelados incluidos), los años con una facturación de empresa, los años que muestra la página de contratos, y el año natural en curso con el anterior y el siguiente. La página espera el resultado y lo escribe junto a **Actualizar los tipos**, como en una [actualización](#actualizar-los-tipos).

## Actualizar los tipos

En la sección **Operaciones**, **Actualizar los tipos** recupera los tipos de inmediato para el año natural anterior, el actual y el siguiente, para cada año del bloque de tipos faltantes y para cada año que ya tiene importes presupuestarios. Se ejecuta sin confirmación.

**Cuándo usarlo**:
  - Cuando necesita el tipo del día para el año en curso
  - Si sospecha que hay tipos desactualizados o faltantes
  - Antes de presentar informes a la dirección

**Qué ocurre**:
  - El botón permanece desactivado mientras Kadratis recupera los tipos, 20 segundos como máximo
  - El resultado se escribe después junto al botón: el número de tipos recuperados, por ejemplo **12 tipos recuperados.**, seguido de los pares que siguen sin tipo, por ejemplo **Siguen faltando: BRL 2026.**, o de **Cada moneda en uso tiene un tipo.**
  - Cuando la recuperación no aporta ningún tipo nuevo y cada moneda en uso ya tiene un tipo, el resultado dice **Los tipos de cambio están al día.** Cuando aún faltan pares, dice **No se ha recuperado ningún tipo nuevo.** y los nombra.
  - Si las fuentes no respondieron, el resultado lo indica en rojo, y los tipos ya guardados se mantienen. En una instalación sin acceso a las fuentes de tipos, esta es la respuesta cada vez: introduzca los tipos a mano (consulte [Tipos manuales](#tipos-manuales))
  - Si la recuperación tarda más, el resultado indica **La sincronización continúa en segundo plano.** La tabla y el bloque de tipos faltantes se actualizan cuando termina
  - Si ya hay una actualización en curso, Kadratis le añade sus años, de modo que ninguna solicitud se pierde

**Actualización automática**: El sistema también actualiza los tipos automáticamente cada 30 días cuando un usuario inicia sesión (A-1, A, A+1). Cuando una lista, un informe o la página de contratos necesita un tipo que la captura de su año no tiene (una moneda usada desde entonces, o un año sin captura), el sistema recupera ese año en segundo plano en cuanto se lee, y la siguiente visualización usa el nuevo tipo. **Actualizar los tipos** da el resultado de inmediato cuando lo necesita.

**Qué monedas se recuperan**: las monedas de las líneas presupuestarias, las empresas y los contratos, más la moneda de reporte, las predeterminadas y las permitidas.

**Los tipos ya conocidos se conservan**: cuando una fuente deja de devolver una moneda en una actualización posterior, el tipo guardado para ese año se mantiene.

**Años aún no publicados**: el Banco Mundial publica la media de un año unos meses después de su cierre (el año recién terminado, normalmente hacia mediados de año). Mientras tanto, un año pasado usa el año publicado más cercano, y la tabla marca ese tipo como **estimación**. El valor real lo sustituye en la primera actualización tras la publicación. El año en curso usa el tipo del día. Cuando no está disponible, usa el último año publicado, también marcado como estimación.

**Consejo**: Cuando añade una moneda a las monedas permitidas, Kadratis recupera de inmediato sus tipos del año en curso. Ejecute **Actualizar los tipos** para recuperar los demás años antes de que los usuarios creen líneas en esa moneda.

## Tipos de cambio

Debajo de la configuración, la sección **Tipos de cambio** muestra los tipos más recientes capturados para cada ejercicio, en la moneda de reporte actual. La moneda de reporte aparece primero y después las demás monedas por orden alfabético. Cada fila es una moneda en uso: una moneda predeterminada, una moneda permitida, o la moneda de una línea presupuestaria, una empresa o un contrato. Una moneda con un tipo manual permanece en la tabla aunque ya no esté en uso. Tras un cambio de moneda de reporte, la anterior también aparece para los años de versiones congeladas, ya que su conversión pasa por ella. Los tipos guardados para una moneda de reporte anterior no se muestran.

**Columnas**:
  - **Moneda**: El código ISO de 3 letras
  - **Columnas de ejercicio**: Una columna por año con datos (p. ej., 2023, 2024, 2025)
  - **Valores**: Tipo de cambio hacia su moneda de reporte, en el formato numérico de su idioma, con 6 decimales como máximo y sin ceros sobrantes
  - **Fuente**: Muestra el origen de los datos de cada año:
      - **Media anual**: Media anual del Banco Mundial (años pasados)
      - **Media trimestral**: Media trimestral del Banco Mundial (si está disponible)
      - **Spot en tiempo real**: Tipo del día de ExchangeRate-API (año en curso)
      - **Estimación a futuro**: Tipo del año en curso reutilizado para los años futuros
  - **Marcas en las celdas**: un asterisco (*) tras un tipo introducido a mano, explicado por la nota **Tipo introducido manualmente** bajo la tabla (visible solo cuando la tabla contiene uno); **estimación** junto a un tipo tomado del año publicado más cercano (pase el cursor sobre la marca para ver el motivo)
  - **Tipo faltante**: un par sin tipo muestra `—` en el color de advertencia

**Ejemplo**:
Si su moneda de reporte es EUR:

| Moneda | 2024 (Media anual) | 2025 (Spot en tiempo real) | 2026 (Estimación a futuro) |
|--------|--------------------|----------------------------|----------------------------|
| EUR    | 1                  | 1                          | 1                          |
| CHF    | 0,9621             | 0,9655                     | 0,9655                     |
| GBP    | 1,1753             | 1,182                      | 1,182                      |
| USD    | 0,92582            | 0,9312                     | 0,9312                     |

**Cómo leer la tabla**:
  - Un tipo indica cuántas unidades de su moneda de reporte equivalen a 1 unidad de la moneda de la fila
  - Si un tipo muestra `—`, no hay datos. Los importes de las líneas presupuestarias en esa moneda quedan excluidos de los totales de ese año (consulte [Mecánicas de conversión](#mecanicas-de-conversion-referencia-rapida))
  - Los tipos se capturan en el momento de la sincronización y no cambian hasta la siguiente actualización

**Consejo**: Si ve tipos faltantes (`—`), compruebe que el código de moneda es válido y se publica habitualmente. Limitar las monedas permitidas evita códigos poco comunes sin datos. También puede introducir el tipo usted mismo (consulte [Tipos manuales](#tipos-manuales)).

### Tipos faltantes

Encima de la tabla, un bloque enumera cada moneda y año en uso sin tipo, bajo un título como **Faltan 2 tipos de cambio**. Cada fila explica que ninguna fuente publica todavía ese tipo, por lo que los importes en esa moneda quedan excluidos de los totales hasta que lo tenga. Cuando no falta nada, el bloque indica **Cada moneda en uso tiene un tipo.**

Un par se considera en uso cuando una línea presupuestaria, las cifras de una empresa o un contrato lo necesitan. Para un contrato, son los años que muestra la página de contratos (el año en curso, los dos siguientes y el anterior cuando el presupuesto tiene líneas para él) en los que el contrato está vigente. La página de contratos y este bloque señalan así los mismos años faltantes. Al abrir la página, Kadratis también vuelve a consultar las fuentes para los años de la lista.

### Tipos manuales

Cuando ninguna fuente publica un tipo, o cuando su equipo financiero usa sus propios tipos, puede introducir un tipo para una moneda y un año.

  1. Haga clic en la celda de la moneda y el año en la tabla, o en **Introducir un tipo** junto a una fila del bloque de tipos faltantes. El enlace **Introducir un tipo** de un aviso en otra parte de Kadratis también lleva aquí: abre el diálogo directamente cuando el aviso solo cita una moneda y un año, y si no resalta el bloque de tipos faltantes durante unos segundos.
  2. En el diálogo **Tipo de cambio manual**, escriba el tipo en su moneda de reporte para 1 unidad de la moneda elegida (por ejemplo **Tipo en EUR para 1 USD**), con el separador decimal de su idioma. Cuando el año anterior o el siguiente tiene un tipo automático, el campo lo muestra como referencia, por ejemplo **Tipo automático 2025: 0,9312**. Si no, sugiere el tipo medio del año publicado por su banco central o su tesorería.
  3. Haga clic en **Guardar**. La celda muestra entonces el tipo seguido de un asterisco (*).

El diálogo comprueba el valor antes de guardar: el tipo es obligatorio, debe ser un número mayor que 0, no puede superar 1.000.000.000 y no debe valer 0 redondeado a 6 decimales. El mensaje bajo el campo indica la regla incumplida.

Un tipo manual sustituye al tipo automático de ese año hasta que lo retire. Las actualizaciones posteriores no lo sobrescriben. Para volver al tipo automático, abra la celda y haga clic en **Retirar el tipo manual**: el tipo automático se recuperará de nuevo.

Cuando el año tiene versiones presupuestarias congeladas, un tipo manual introducido o retirado no les llega, y la página lo indica, por ejemplo **Las 2 versiones congeladas de 2026 conservan el tipo de su congelación.**

A tener en cuenta:
  - Solo las personas con el nivel Administrador en Configuración y operaciones del presupuesto pueden introducir, cambiar o retirar un tipo manual.
  - Cada introducción, cambio y retirada queda registrada en el registro de auditoría.
  - Un año congelado conserva los tipos capturados al congelarlo, manuales y estimados incluidos (consulte [Años congelados](#anos-congelados)).
  - Un tipo manual se introduce respecto a la moneda de reporte actual. Tras un cambio de moneda de reporte, los tipos manuales introducidos para la anterior dejan de aplicarse. Vuelven a aplicarse si vuelve a esa moneda de reporte.
  - La moneda de reporte siempre tiene un tipo de 1 y no admite tipo manual.

## Importación y exportación CSV

### Exportar
El [archivo de presupuesto](budget-file.md#exportacion) exportado desde la lista de líneas presupuestarias escribe los importes de cada línea en la **moneda propia de la línea**. La columna `currency` la indica. El archivo no convierte nada a la moneda de reporte, así que puede volver a importarlo tal cual.

**Ejemplo** (CSV en inglés, totales anuales de la columna `budget` para 2026 y 2027, algunas columnas omitidas como `...`):
```
nature,item_number,name,...,currency,effective_start,end_of_validity,notes,budget_2026,budget_2027,kanap_token
opex,BL-12,SaaS licence,...,GBP,2026-01-01,,,12000.00,12000.00,...
```

### Importar
Cuando [carga un presupuesto desde una hoja de cálculo](budget-file.md), la columna `currency` debe contener **códigos ISO estándar de 3 letras**.

**Validación**:
  - Si las **Monedas permitidas** están configuradas, se rechaza una fila con un código no listado
  - La moneda de reporte y las monedas predeterminadas siempre se aceptan, ya que la lista siempre las contiene

**Ejemplo**:
Si las monedas permitidas son EUR, USD y GBP y una fila del archivo tiene `CHF` en su celda `currency`, la comprobación incluye esa fila entre sus **Errores**, en la columna `currency`, con el mensaje **La moneda CHF no está permitida.** Un archivo con un error no carga nada.

**Consejo**: Exporte una plantilla, verifique la lista de monedas permitidas y asegúrese de que su archivo de importación use solo esos códigos.

## Estado y datos históricos

Cuando cambia la configuración:
  - **Moneda de reporte**: Afecta la visualización inmediatamente; los importes guardados no cambian, y cada año se convierte a la nueva moneda con los tipos descritos en [Mecánicas de conversión](#mecanicas-de-conversion-referencia-rapida)
  - **Monedas predeterminadas**: Solo afectan nuevos elementos; los elementos existentes conservan sus monedas
  - **Monedas permitidas**: Los elementos existentes no se validan retroactivamente: las restricciones solo se aplican a elementos nuevos o editados

## Mecánicas de conversión (referencia rápida)

Los importes se guardan en su propia moneda y se convierten al mostrarse. Cada año usa los últimos tipos capturados para ese año, sea cual sea la fecha en que se introdujeron los importes. Cuando una sincronización captura nuevos tipos para un año, los importes de ese año se convierten con ellos a partir de entonces, salvo si el año está congelado (consulte [Años congelados](#anos-congelados)).

### Años pasados
Se usan las medias anuales del Banco Mundial. Son estables y no cambian una vez publicadas. Mientras el Banco Mundial no haya publicado un año, el año publicado más cercano ocupa su lugar, marcado como estimación.

### Año actual
Se usa el tipo del día de ExchangeRate-API (si no está disponible, el último tipo anual, marcado como estimación). Se actualiza cuando ejecuta **Actualizar los tipos** o en la actualización automática cada 30 días.

### Años futuros
Se reutiliza el tipo del año en curso como estimación. Sirve de referencia para la planificación presupuestaria, pero conviene revisarlo a medida que se acercan esos años.

### Años congelados
Congelar la columna presupuestaria por defecto de un año fija los tipos de ese año para el tipo de línea congelado (OPEX o CAPEX): Kadratis actualiza los tipos del año y conserva ese conjunto para todos los importes del año, aunque lleguen tipos más recientes. Si la moneda de reporte cambia después, estos importes conservan los tipos congelados y luego se convierten a la nueva moneda de reporte al tipo de la anterior en ese mismo año. Sin ese tipo, quedan excluidos de los totales y se señalan como cualquier tipo faltante: la moneda de reporte anterior aparece entonces para ese año en el bloque de tipos faltantes, y un tipo manual lo completa. Descongelar la columna por defecto los libera. Consulte [Congelar la columna por defecto fija los tipos de cambio](budget-operations.md#congelar-la-columna-por-defecto-fija-los-tipos-de-cambio).

**Tipo faltante**: Cuando un año no tiene tipo para una moneda en uso, los importes de las líneas presupuestarias en esa moneda quedan excluidos de todos los totales en la moneda de reporte de ese año. Esto afecta a la lista de líneas presupuestarias, a la sección Gestión presupuestaria de la página de inicio, a los informes presupuestarios y de contracargo, a los contratos y a las pestañas Relaciones de las aplicaciones y las tecnologías. La pantalla lo indica donde importa:

- Un aviso de una línea indica lo que se excluye, por ejemplo «Se excluyen 3 líneas sin tipo de cambio: USD 2026.» Aparece bajo los totales de la lista de líneas presupuestarias, en los mosaicos de la vista general, en la parte superior de cada informe presupuestario y de contracargo, y bajo las cifras presupuestarias de contratos, aplicaciones y tecnologías. Las personas con el nivel Administrador en Configuración y operaciones del presupuesto ven además **Introducir un tipo**, que abre esta página en el tipo faltante.
- En la propia línea, el importe aparece en su propia moneda con una pequeña marca naranja. Pase el cursor sobre la marca para leer, por ejemplo, «Sin tipo de cambio de USD para 2026: excluido de los totales.»

Kadratis obtiene los tipos de ese año en segundo plano (como máximo una vez cada seis horas por año), de modo que la siguiente visualización usa el nuevo tipo en cuanto la fuente lo publica. Para detectar los tipos faltantes, consulte el bloque de tipos faltantes encima de la tabla de tipos de cambio y ejecute **Actualizar los tipos** para obtenerlos de inmediato. Introducir un [tipo manual](#tipos-manuales) lo corrige al momento.

## Preguntar al asistente

[Kad](ai-assistant.md#tool-calls) lee las monedas y los tipos de esta página para cualquier persona con derecho de lectura sobre el presupuesto. Pregunte, por ejemplo: «¿Cuál es el tipo del USD para 2026?»

## Consejos

  - **Fije la moneda de reporte una sola vez**: cambiarla a mitad de año afecta a todos los informes. Si debe cambiarla, hágalo al cierre del ejercicio.
  - **Las monedas predeterminadas ahorran tiempo**: elija las que sus equipos usan con más frecuencia.
  - **Restrinja las monedas a propósito**: use las monedas permitidas solo con un motivo claro (cobertura de tipos, conformidad, estandarización).
  - **Actualice los tipos con antelación**: antes de generar informes o cuando los tipos parezcan desactualizados.
  - **Revise la tabla de tipos de cambio**: compruebe que los tipos son razonables y completos antes de cerrar los informes.
  - **Use códigos ISO coherentes**: siempre códigos de 3 letras (EUR, USD, GBP), nunca símbolos (€, $, £) ni códigos numéricos.

## Escenarios comunes

### Escenario 1: Cambiar la moneda de reporte
Su grupo pasa de un reporte en EUR a un reporte en USD.

**Pasos**:
  1. Vaya a **Gestión presupuestaria > Configuración > Monedas**
  2. Elija `USD` en la moneda de reporte
  3. Lea el diálogo de confirmación (tipos manuales que dejan de aplicarse, versiones congeladas) y haga clic en **Cambiar la moneda**
  4. Lea el resultado de la recuperación de tipos junto a **Actualizar los tipos**. Para cada par que siga faltando, introduzca un tipo manual o ejecute más tarde **Actualizar los tipos**
  5. Verifique que la tabla de tipos de cambio muestra ahora tipos en USD (cada tipo es relativo al USD)
  6. Compruebe las listas OPEX y CAPEX: los totales y las columnas anuales se muestran ahora en USD

**Resultado**: Todos los informes, paneles y listas muestran USD. Cada línea conserva su propia moneda.

### Escenario 2: Restringir monedas por conformidad
Su equipo financiero exige que todo el gasto se registre solo en EUR, USD o GBP.

**Pasos**:
  1. Vaya a **Gestión presupuestaria > Configuración > Monedas**
  2. Añada EUR, USD y GBP a las monedas permitidas. Cada etiqueta se guarda al añadirla, y los tipos del año en curso se recuperan para cada nueva moneda
  3. Ejecute **Actualizar los tipos** para disponer también de los tipos de los demás años

**Resultado**: Los usuarios solo pueden seleccionar EUR, USD o GBP al crear o editar líneas. Un intento de importar otras monedas falla con un mensaje de error claro.

### Escenario 3: Añadir una nueva moneda a mitad de año
Su empresa inicia operaciones en Suiza y necesita registrar gasto en CHF.

**Pasos**:
  1. Vaya a **Gestión presupuestaria > Configuración > Monedas**
  2. Añada CHF a las monedas permitidas. Kadratis la guarda y recupera sus tipos del año en curso
  3. Haga clic en **Actualizar los tipos** para recuperar los demás años
  4. Verifique que CHF aparece en la tabla de tipos de cambio con valores

**Resultado**: Los usuarios pueden seleccionar CHF en las nuevas líneas. La tabla de tipos de cambio incluye el CHF con sus tipos actuales e históricos.

### Escenario 4: Prepararse para el ciclo presupuestario anual
Es diciembre y prepara el presupuesto del próximo año.

**Pasos**:
  1. Vaya a **Gestión presupuestaria > Configuración > Monedas**
  2. Haga clic en **Actualizar los tipos** para actualizar los tipos del próximo año
  3. Consulte en la tabla de tipos de cambio las estimaciones del próximo año
  4. Tenga en cuenta que los tipos de los años futuros reutilizan el del año en curso: revíselos a medida que se acerque el año

**Resultado**: El presupuesto del próximo año usa los últimos tipos disponibles. Los equipos pueden planificar CAPEX y OPEX con supuestos de cambio razonables.

## Preguntas frecuentes

**P: ¿Qué ocurre si cambio la moneda de reporte a mitad de año?**
R: Todos los informes y listas pasan de inmediato a la nueva moneda. Los datos guardados no cambian: solo cambia la moneda de visualización. Las versiones presupuestarias congeladas conservan sus tipos congelados, convertidos al tipo de cada año, y los tipos manuales introducidos para la moneda anterior dejan de aplicarse hasta que vuelva a elegirla. Planifique este cambio con cuidado para no perturbar un periodo de informes.

**P: ¿Puedo definir monedas de reporte distintas para distintas empresas?**
R: No. La moneda de reporte vale para todo el espacio de trabajo. Todas las empresas, informes y totales usan la misma moneda de reporte. Cada línea guarda su propia moneda, pero las conversiones siempre se hacen hacia la moneda de reporte.

**P: ¿Por qué no veo tipos para una moneda concreta?**
R: Las fuentes (Banco Mundial o ExchangeRate-API) quizá no publiquen esa moneda. Compruebe que el código ISO es correcto y se publica habitualmente. Si hace falta, limite las monedas permitidas a códigos bien cubiertos, o introduzca un [tipo manual](#tipos-manuales).

**P: ¿Con qué frecuencia se actualizan automáticamente los tipos?**
R: Cada 30 días, cuando un usuario inicia sesión, el sistema actualiza los tipos de A-1, A y A+1. Un año al que le falta el tipo de una moneda en uso también se recupera en cuanto una lista, un informe o la página de contratos lo necesita, y al abrir esta página. También puede lanzar una actualización en cualquier momento con **Actualizar los tipos**.

**P: ¿Los cambios de tipos afectan a mis datos guardados?**
R: No. Los tipos de cambio solo intervienen en la **conversión y la visualización**. Cada línea OPEX y CAPEX guarda su propia moneda e importes, que no cambian cuando se actualizan los tipos. Solo cambian los valores convertidos que muestran los informes y las listas.

**P: ¿Puedo importar tipos históricos?**
R: La importación de tipos desde un archivo no está disponible. Puede introducir un tipo manual para cada moneda y año en esta página (consulte [Tipos manuales](#tipos-manuales)). Un tipo manual sustituye al tipo automático hasta que lo retire.

**P: ¿Y si necesito una moneda que no está en la lista de permitidas?**
R: Añádala a las monedas permitidas o vacíe la lista con su botón de borrar (lo que permite todas las monedas). Añadir una moneda recupera sus tipos del año en curso; ejecute **Actualizar los tipos** para los demás años.

**P: ¿Son precisas las estimaciones de los años futuros?**
R: Reutilizan el tipo del año en curso y deben tratarse como **supuestos de planificación**, no como previsiones. Revíselas a medida que se acerquen esos años y las fuentes oficiales publiquen sus tipos.
