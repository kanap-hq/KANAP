# Congelar datos maestros y copiar indicadores anuales

Dos herramientas de la [Configuración del presupuesto](budget-operations.md) gestionan los indicadores de empresas y departamentos a lo largo de los ejercicios fiscales: **Congelar datos maestros** y **Copiar indicadores anuales**. Úselas para bloquear cifras finalizadas, para trasladar una línea base a la planificación del próximo año o para comprobar qué está congelado y qué no.

Los indicadores anuales son la plantilla, los usuarios IT y la facturación de las empresas, y la plantilla de los departamentos. Son datos maestros, y el ciclo presupuestario los congela y los traslada de un año a otro. Por eso las dos herramientas están junto a las demás operaciones presupuestarias.

## Dónde encontrarla

- Módulo: **Gestión presupuestaria**
- Ruta: **Gestión presupuestaria > Configuración**, sección **Operaciones**, tarjetas **Congelar datos maestros** y **Copiar indicadores anuales**
- Permisos:
  - Acceso al presupuesto (nivel Lector en Presupuesto o en Configuración y operaciones del presupuesto), más uno de los permisos `companies:admin`, `departments:admin` o `budget_ops:admin`
  - Las tarjetas se ocultan a los demás usuarios

Los datos maestros no tienen una entrada de Administración propia.

---

## Congelar datos maestros

Utilice esta herramienta para bloquear o desbloquear métricas de empresas y departamentos para un año específico. La congelación previene ediciones accidentales después de que los datos hayan sido finalizados. Es útil al cierre de año, durante auditorías o antes de iniciar el ciclo presupuestario del próximo año.

### Cómo funciona

1. Seleccione el **Año** que desea gestionar (el rango cubre el año anterior hasta cinco años adelante)
2. En **Fuentes de datos**, marque los alcances sobre los que desea actuar: **Empresas**, **Departamentos** o ambos
3. Haga clic en **Congelar datos** para bloquear. Una confirmación nombra el año y los alcances, e indica que sus indicadores ya no podrán introducirse ni modificarse hasta que se descongelen. Confirme con **Congelar datos**
4. Haga clic en **Descongelar datos** para desbloquear. Se aplica de inmediato, sin confirmación

**Congelar datos** actúa sobre los alcances marcados que siguen siendo editables, y **Descongelar datos** sobre los alcances marcados que están congelados: cada botón se deshabilita cuando ninguno de los alcances marcados cambiaría. Un alcance ya congelado conserva la persona y la fecha de su primera congelación.

El resultado aparece junto a los botones. Bajo las opciones, la página muestra el estado de cada alcance para el año:

- **Congelado por**, seguido del nombre de la persona que congeló y la fecha: los datos son de solo lectura para ese año. Solo **Congelado** cuando la persona no tiene nombre
- **Editable**: los datos aún pueden modificarse

Cada congelación y cada descongelación se registra en el registro de auditoría. Congelar un alcance ya congelado no registra nada.

### Qué afecta la congelación

La congelación bloquea las métricas anuales en la pestaña **Detalles** de Empresas (plantilla, usuarios IT, facturación) o Departamentos (plantilla). No afecta:

- La pestaña Visión general (nombre, descripción y otros campos generales)
- Líneas OPEX o CAPEX

### Permisos

Necesita acceso de administrador en el alcance relevante para congelar o descongelar:

| Alcance | Permiso requerido |
|---------|-------------------|
| Empresas | `companies:admin` o `budget_ops:admin` |
| Departamentos | `departments:admin` o `budget_ops:admin` |

Si es administrador de un solo alcance, el otro alcance aparece atenuado. El estado de congelación de ambos alcances sigue visible.

---

## Copiar indicadores anuales

Copie métricas de empresas y departamentos de un ejercicio fiscal a otro. La página muestra una vista previa de cada fila antes de copiar, para que siempre sepa qué se sobrescribirá.

### Cómo funciona

1. Seleccione un **Año de origen** (de dónde leer los valores)
2. Seleccione **Fuentes de datos**: Empresas, Departamentos o ambos
3. Seleccione un **Año de destino** (dónde escribir los valores)
4. Si se selecciona Empresas, elija qué **Indicadores de la empresa** copiar: cualquier combinación de Plantilla, Usuarios IT y Facturación
5. Revise la vista previa, que la página calcula por sí sola
6. Haga clic en **Copiar datos** y confirme. La confirmación repite la frase de la vista previa

Las opciones quedan bloqueadas mientras se ejecuta la copia.

El resultado aparece junto al botón y permanece hasta que cambie una opción: cuántos valores se escribieron en el año de destino (**5 valores escritos en 2027.**), luego las filas omitidas con su motivo, o el motivo por el que se rechazó la copia. La cuadrícula muestra entonces lo que hizo la copia, y **Copiar datos** sigue desactivado hasta que cambie una opción.

### La vista previa

La página calcula la vista previa en cuanto las opciones están completas, y de nuevo cada vez que cambia una opción. Mientras calcula, las líneas aparecen atenuadas y la frase sobre la cuadrícula muestra **Calculando…**. Cuando falla, una frase lo dice, con **Reintentar**.

Una frase resume la vista previa, con **Copiar datos** a su derecha, por ejemplo «Se escribirán 118 valores en 2027, 102 de ellos en lugar de un valor existente. 16 líneas no se copian. No se puede deshacer.» Un valor que ya es igual al nuevo no cuenta como reemplazado. Sin fuente de datos, o sin indicador de empresa, la frase pide uno.

Bajo la frase, unos botones filtran las filas, cada uno con su número: **Todas**, **Por copiar**, **Por sustituir** y **No copiadas**. Un grupo sin filas no aparece. La cuadrícula muestra todas las filas, en el orden de la página (por empresa o departamento, y luego por indicador). Una fila que la copia deja tal cual aparece en gris, y un valor nuevo que reemplaza uno existente aparece en negrita.

| Columna | Qué muestra |
|---------|-------------|
| **Nombre** | Nombre de la entidad |
| **Tipo** | Empresa o Departamento |
| **Indicador** | Plantilla, Usuarios IT o Facturación |
| **Valor de origen** | El valor del año de origen |
| **Destino actual** | El valor existente en el año de destino (si existe) |
| **Nuevo valor** | El valor que se escribirá |
| **Estado** | «Listo para copiar», «Copiado» tras la copia, o la razón por la que se omitió la fila |

Las filas se omiten cuando el año de origen no contiene indicadores para la empresa o el departamento (**No hay datos para el año de origen**), o cuando su escritura falló durante la copia (**No se pudieron copiar los indicadores**).

### Protección de datos congelados

No puede copiar datos a un año congelado. Si el año de destino está congelado para Empresas o Departamentos, aparece un banner de error, no se calcula ninguna vista previa y **Copiar datos** queda desactivado. Descongele primero el año de destino con **Congelar datos maestros**.

### Exportación

El botón de exportación, al final de las opciones, descarga la vista previa como archivo CSV o Excel: lo que haría la copia con los años, las fuentes y las métricas en pantalla. Esto es práctico para revisión fuera de línea o para compartir con colegas antes de confirmar. Una vez hecha la copia, el botón queda desactivado: la tabla muestra entonces lo que hizo la copia, que la vista previa ya no describe. Los archivos que importan las páginas de datos maestros se describen en [Archivos CSV y Excel](csv-files.md).

### Permisos

Se aplican las mismas reglas que para la congelación:

| Alcance | Permiso requerido |
|---------|-------------------|
| Empresas | `companies:admin` o `budget_ops:admin` |
| Departamentos | `departments:admin` o `budget_ops:admin` |

Si solo tiene acceso a un alcance, el otro está en gris en el selector de Fuentes de datos.

---

## Escenarios comunes

### Proteger datos finalizados de fin de año

Su presupuesto 2025 está aprobado. Bloquéelo para que nadie cambie accidentalmente las cifras.

1. Abra **Gestión presupuestaria > Configuración > Congelar datos maestros**
2. Seleccione el año **2025**
3. Marque **Empresas** y **Departamentos**
4. Haga clic en **Congelar datos** y confirme

Todas las métricas de empresas y departamentos para 2025 son ahora de solo lectura hasta que las descongele.

### Inicializar el presupuesto del próximo año

Desea comenzar la planificación de 2026 usando la plantilla y facturación de 2025 como línea base.

1. Abra **Gestión presupuestaria > Configuración > Copiar indicadores anuales**
2. Establezca **Año de origen** en **2025** y **Año de destino** en **2026**
3. En **Fuentes de datos**, seleccione **Empresas**
4. En **Indicadores de la empresa**, seleccione **Plantilla** y **Facturación** (deseleccione Usuarios IT si no lo necesita)
5. Revise la vista previa
6. Haga clic en **Copiar datos** y confirme

Todas las empresas ahora llevan la plantilla y facturación de 2025 a 2026. Ajuste los valores individuales según sea necesario.

### Corregir datos congelados

Congeló 2025 pero detectó un error en la plantilla de una empresa.

1. Abra **Gestión presupuestaria > Configuración > Congelar datos maestros**
2. Seleccione el año **2025**, marque **Empresas** y haga clic en **Descongelar datos**
3. Edite la plantilla de la empresa en **Datos maestros > Empresas > Detalles**
4. Vuelva a **Congelar datos maestros** y vuelva a congelar Empresas 2025

---

## Preguntas frecuentes

**¿Qué pasa si intento editar un año congelado?**
La pestaña Detalles de Empresas o Departamentos se vuelve de solo lectura para ese año. Verá un mensaje indicando que los datos están congelados. Descongele para hacer cambios.

**¿La congelación afecta a las líneas OPEX o CAPEX?**
No. La congelación solo bloquea las métricas anuales (plantilla, usuarios IT, facturación) en Empresas y Departamentos. Las líneas OPEX y CAPEX no se ven afectadas.

**¿Puedo copiar datos a un año congelado?**
No. La herramienta de Copia mostrará un error y deshabilitará los botones de acción. Descongele primero el año de destino.

**¿Qué pasa si el destino ya tiene valores?**
La operación de copia los sobrescribe. La vista previa y la confirmación indican cuántos valores se reemplazarán, y la columna **Destino actual** muestra cada uno.

**¿Puedo deshacer una copia?**
No. Las operaciones de copia no son reversibles. Si necesita una red de seguridad, exporte los datos del año de destino a CSV o Excel antes de copiar.

**¿Por qué se omiten algunas filas?**
Las filas se omiten cuando el año de origen no contiene indicadores para la empresa o el departamento, o cuando su escritura falló durante la copia. La cifra **Omitido** enumera los motivos, y la columna **Estado** le indica cuál se aplica a cada fila.

**¿Puedo copiar solo empresas o departamentos específicos?**
No. La herramienta copia todas las entidades para los alcances y métricas seleccionados. Para actualizaciones selectivas, utilice la exportación y la importación de las páginas Empresas o Departamentos.

**¿La copia crea nuevas empresas o departamentos?**
No. Copia los indicadores de las empresas y los departamentos que ya existen. Una empresa o un departamento con indicadores en el año de origen y ninguno en el año de destino los recibe en el año de destino. Los indicadores de una empresa para un año siempre contienen una plantilla: cuando **Plantilla** no está seleccionada, la copia escribe igualmente la plantilla del año de origen para esa empresa, y la vista previa muestra esa fila entre las filas por copiar. Una empresa o un departamento sin indicadores en el año de origen se omite.

**¿Quién puede ver el estado de congelación?**
Cualquier persona que pueda abrir esta página, es decir, las personas con acceso al presupuesto que son administradores de empresas, de departamentos o de Configuración y operaciones del presupuesto. Cada administrador congela o descongela su propio alcance. La congelación de las columnas presupuestarias tiene su propia página, que los lectores de Configuración y operaciones del presupuesto abren en solo lectura. Consulte [Congelar / descongelar datos](budget-operations.md#congelar-descongelar-datos).

**¿Puedo congelar años futuros?**
Sí. El selector de año cubre un rango desde el año pasado hasta cinco años adelante. Congelar un año futuro es útil para bloquear presupuestos aprobados antes de que comience el ejercicio fiscal.

---

## Consejos

- **Lea siempre la vista previa**: revise las filas **Por sustituir** antes de confirmar para evitar sobrescrituras accidentales
- **Congele después de la aprobación**: bloquee los datos tan pronto como los presupuestos se firmen para prevenir desviaciones
- **Descongele temporalmente**: haga su corrección, luego vuelva a congelar inmediatamente
- **Copie temprano**: inicie el próximo ciclo de planificación copiando las métricas del año actual hacia adelante, luego ajuste para los cambios esperados
- **Verifique sus permisos**: si un alcance está en gris, solicite a un administrador que le otorgue el nivel de acceso adecuado
