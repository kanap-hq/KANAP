# Configuración del portafolio

La Configuración del portafolio le permite configurar el sistema de evaluación, las competencias del equipo, las plantillas de fases de proyecto, la estructura de clasificación, los equipos y los tipos de contrato utilizados en todas las solicitudes y proyectos del portafolio. Estas configuraciones determinan cómo se evalúan las solicitudes, cómo se estructuran los proyectos y cómo se categorizan los elementos.

## Dónde encontrarlo

- Módulo: **Portafolio**
- Ruta: **Portafolio > Configuración**
- Permisos:
  - Necesita `portfolio_settings:admin` para modificar la configuración
  - Los niveles de permiso inferiores pueden ver pero no editar

Si no ve Configuración en el menú, solicite a su administrador que le otorgue los permisos apropiados.

## Criterios de evaluación

Defina los criterios de evaluación utilizados para calcular las puntuaciones de prioridad de solicitudes y proyectos.

### Configuración de omisión obligatoria

En la parte superior de la pestaña Criterios de evaluación:
- **Las solicitudes obligatorias obtienen automáticamente 100 puntos**: Cuando está habilitado, cualquier solicitud o proyecto con un valor de criterio marcado como "obligatorio" recibe una puntuación de prioridad de 100 independientemente de otros criterios. Activarlo o desactivarlo actualiza las puntuaciones de las solicitudes y proyectos abiertos.

### Gestión de criterios

Cada criterio tiene:
  - **Nombre**: Qué está evaluando (p. ej., "Alineación estratégica", "Nivel de riesgo")
  - **Peso**: Importancia relativa (mayor peso = más impacto en la puntuación)
  - **Invertido**: Si está marcado, el primer valor = puntuación más alta en lugar de más baja
  - **Habilitado/Deshabilitado**: Alternar para incluir en la evaluación o no
  - **Valores**: Las opciones de escala en orden

**Para añadir un criterio**:
1. Haga clic en **Añadir criterio**
2. Introduzca el nombre
3. Establezca el peso (predeterminado es 1)
4. Marque "Invertido" si una posición más alta debe significar puntuación más baja
5. Defina los valores en orden (mínimo 2)
6. Opcionalmente marque un valor como "Obligatorio" (activa la omisión). Solo un valor del portafolio puede ser obligatorio: marcar uno desmarca el otro.
7. Haga clic en **Guardar**

Cada nombre de criterio es único: un nombre que ya tiene otro criterio se rechaza, y el diálogo lo indica bajo el nombre.

**Para editar un criterio**:
- Haga clic en el icono de editar
- Modifique nombre, peso, inversión o valores
- Haga clic en **Guardar**
- Al eliminar un valor, las solicitudes y proyectos que lo tenían pasan al valor restante más cercano del lado de la puntuación más baja, o al más cercano del otro lado si no hay ninguno. Si no queda ninguno de los valores anteriores, el criterio se vacía en esas solicitudes y proyectos

Un nuevo criterio habilitado, y un cambio de peso, inversión, habilitación o valores, actualizan las puntuaciones de las solicitudes y proyectos abiertos. Una solicitud o un proyecto sin ningún valor elegido en un criterio habilitado no tiene puntuación. En los que tienen uno, un criterio vacío cuenta como su primer valor (la puntuación más baja, o la más alta en un criterio invertido).

**Para eliminar un criterio**:
- Haga clic en el icono de eliminar
- Confirme la eliminación
- Nota: El criterio sale de las evaluaciones de todas las solicitudes y proyectos. Las solicitudes y proyectos abiertos obtienen una nueva puntuación; las solicitudes convertidas y los proyectos completados o cancelados conservan la suya

**Ejemplos de criterios**:
- Alineación estratégica: Baja, Media, Alta (peso 2)
- Valor de negocio: Bajo, Medio, Alto, Muy alto (peso 1.5)
- Nivel de riesgo: Bajo, Medio, Alto, Crítico (peso 1, invertido)
- Conformidad: Opcional, Recomendado, Obligatorio (peso 1, "Obligatorio" activa la omisión)

---

## Competencias

Defina las áreas de experiencia de los miembros del equipo para la asignación de proyectos.

### Gestión de competencias

Las competencias están agrupadas por categoría:
- Active o desactive competencias para hacerlas disponibles para asignaciones de equipo
- Añada, edite o elimine competencias según necesite

**Para añadir los valores predeterminados**:
- Si no existen competencias, haga clic en **Añadir los valores predeterminados** para llenar con competencias estándar de IT y negocio
- Las categorías incluyen: Desarrollo, Infraestructura, Análisis de negocio, Gestión de proyectos, etc.

**Para añadir una competencia**:
1. Haga clic en **Añadir competencia**
2. Seleccione o escriba un nombre de categoría
3. Introduzca el nombre de la competencia
4. Haga clic en **Guardar**

Una categoría contiene cada nombre de competencia una sola vez: un nombre ya usado en la categoría se rechaza, con un mensaje bajo el nombre.

**Para deshabilitar una competencia**:
- Active/desactive el interruptor junto al nombre de la competencia
- Las competencias deshabilitadas no aparecerán en los selectores de competencias del equipo

---

## Plantillas de fases

Defina estructuras de fases estándar para aplicar a proyectos.

### Comprender las plantillas

Las plantillas de fases proporcionan:
- Estructuras de proyecto consistentes en toda la organización
- Configuración rápida al crear o planificar proyectos
- Hitos opcionales vinculados a cada fase

**Plantillas predeterminadas**:
- Plantillas proporcionadas por Kadratis al iniciar el portafolio
- Se editan y eliminan como cualquier otra plantilla

**Plantillas personalizadas**:
- Plantillas que usted crea para la metodología de su organización
- Útiles para diferentes tipos de proyecto (p. ej., Ágil, Cascada, Quick Win)

### Gestión de plantillas

**Para crear una plantilla**:
1. Haga clic en **Añadir plantilla**
2. Introduzca el nombre de la plantilla
3. Añada fases en orden:
   - Introduzca el nombre de la fase
   - Marque "Hito" si debe crearse un hito de completitud
   - Opcionalmente personalice el nombre del hito
4. Añada más fases según necesite
5. Haga clic en **Guardar**

Cada nombre de plantilla es único: un nombre que ya tiene otra plantilla se rechaza, con un mensaje bajo el nombre.

**Para editar una plantilla**:
- Haga clic en el icono de editar
- Modifique nombre, fases o configuración de hitos
- Haga clic en **Guardar**

**Para eliminar una plantilla**:
- Haga clic en el icono de eliminar
- Confirme la eliminación
- Nota: Los proyectos existentes que usan esta plantilla no se ven afectados

**Ejemplos de plantillas**:
- Cascada: Análisis, Diseño, Desarrollo, Pruebas, Despliegue (todas con hitos)
- Ágil: Descubrimiento, MVP, Iteración 1, Iteración 2, Lanzamiento
- Quick Win: Planificación, Ejecución, Cierre

---

## Clasificación

Configure los orígenes, categorías y líneas para clasificar las solicitudes y los proyectos.

Un nuevo espacio de trabajo empieza con tres orígenes (TI, Negocio, Cumplimiento) y cinco categorías, cada una con una breve descripción (Aplicaciones de negocio, Puesto de trabajo y servicios al usuario, Infraestructura y operaciones, Innovación y transformación digital, Ciberseguridad), sin línea. Sus nombres siguen el idioma del espacio de trabajo. Puede cambiarles el nombre, desactivarlos o eliminarlos como cualquier otro valor.

### Orígenes

Un origen indica de dónde viene la solicitud. El espacio de trabajo empieza con TI, Negocio y Cumplimiento.

**Para añadir un origen**:
1. Haga clic en **Añadir origen**
2. Escriba un nombre y una descripción opcional
3. Haga clic en **Guardar**

**Para activar o desactivar un origen**:
- Use el interruptor
- Un origen desactivado no aparece en los desplegables de selección

### Categorías y líneas

Una categoría agrupa el trabajo a alto nivel. Una línea es una agrupación más fina dentro de una categoría.

**Estructura**:
```
Categoría (por ejemplo, «Transformación digital»)
  ├── Línea (por ejemplo, «Experiencia del cliente»)
  ├── Línea (por ejemplo, «Eficiencia operativa»)
  └── Línea (por ejemplo, «Analítica de datos»)
```

**Para añadir una categoría**:
1. Haga clic en **Añadir categoría**
2. Escriba un nombre y una descripción opcional
3. Haga clic en **Guardar**

**Para añadir una línea**:
1. Expanda la categoría
2. Haga clic en **Añadir línea**
3. Escriba un nombre y una descripción opcional
4. Haga clic en **Guardar**

**Para activar o desactivar elementos**:
- Use el interruptor de una categoría o de una línea
- Un elemento desactivado no aparece en los desplegables de selección

Eliminar una categoría elimina sus líneas. Kadratis lo indica antes de la confirmación.

### Tipos de tarea

Los tipos de tarea son la lista que se usa en las tareas del portafolio. Consulte [Tareas](tasks.md). Un nuevo espacio de trabajo empieza con Tarea, Bug, Problema e Incidente. Cada persona ve estos nombres en su idioma mientras el nombre se conserve.

**Para añadir un tipo de tarea**:
1. Haga clic en **Añadir tipo de tarea**
2. Escriba un nombre y una descripción opcional
3. Haga clic en **Guardar**

**Para activar o desactivar un tipo de tarea**:
- Use el interruptor
- Un tipo de tarea desactivado no aparece en los desplegables de selección

Un tipo de tarea que las tareas todavía usan no se puede eliminar. Kadratis lo indica antes de la confirmación y cuenta las tareas que lo usan. Desactívelo.

**Valores en uso**:
- Un origen, una categoría o una línea que todavía usan solicitudes, proyectos, tareas, los valores predeterminados de los colaboradores o documentos clasificados no se puede eliminar. En una categoría, Kadratis cuenta también lo que usa sus líneas. Un tipo de tarea que las tareas todavía usan no se puede eliminar. Kadratis lo indica antes de la confirmación y cuenta lo que lo usa. Desactívelo.
- Cuando ya nada lo usa, un valor se elimina como cualquier otro, incluidos los valores con los que empezó el espacio de trabajo.

### Buenas prácticas

- Mantenga cortas las listas de orígenes, categorías, líneas y tipos de tarea
- Use categorías para las principales áreas de negocio o los temas estratégicos
- Use líneas para agrupaciones más concretas dentro de una categoría
- Revise de vez en cuando los orígenes, categorías, líneas y tipos de tarea que no se usan, y desactive los que ya no ofrece

---

## Equipos

Los equipos agrupan a los colaboradores. El equipo de cada colaborador se define en su panel de propiedades, y el contador junto a cada equipo indica sus miembros.

**Para añadir un equipo**:
1. Abra la pestaña **Equipos**
2. Haga clic en **Añadir equipo**
3. Escriba un nombre y, si lo desea, una descripción, y haga clic en **Guardar**

**Para desactivar un equipo**: use el interruptor. Un equipo desactivado ya no se ofrece para las nuevas asignaciones.

**Para eliminar un equipo**: haga clic en el icono de eliminación. Un equipo que todavía tiene miembros o subequipos no se puede eliminar: Kadratis lo indica antes de la confirmación, con los recuentos. Muévalos antes a otro equipo.

**Añadir los valores predeterminados**: si la lista está vacía, **Añadir los valores predeterminados** crea seis equipos: Infrastructure, Business Applications, Engineering Applications, Service Desk, Master Data y Cybersecurity. Puede renombrarlos o eliminarlos como cualquier otro equipo.

---

## Tipos de contrato

Los tipos de contrato registran cómo trabaja cada colaborador con usted. Aparecen como un desplegable en el panel de propiedades de cada colaborador, y como filtro en la página de Colaboradores. Cada colaborador empieza como Interno.

Cuatro tipos se crean con cada espacio de trabajo:

- **Interno**: el valor predeterminado de todo colaborador nuevo
- **Externo**
- **Aprendiz**
- **Otro**

Cada persona ve estos cuatro nombres en su propio idioma mientras un tipo conserve su nombre.

### Gestionar los tipos de contrato

**Para agregar un tipo**:
1. Abra la pestaña **Tipos de contrato**
2. Haga clic en **Agregar tipo de contrato**
3. Escriba un nombre y haga clic en **Guardar**

**Para renombrar un tipo**: haga clic en el icono de edición, cambie el nombre y guarde. Los colaboradores que ya tienen ese tipo lo conservan.

**Para desactivar un tipo**: use el interruptor. Un tipo inactivo desaparece del desplegable para las nuevas asignaciones, pero los colaboradores que ya lo tienen lo conservan y lo siguen mostrando.

**Para eliminar un tipo**: haga clic en el icono de eliminación. Un tipo que tienen colaboradores se rechaza antes de la confirmación, con el recuento. El contador junto a cada tipo indica cuántos colaboradores lo tienen. Para retirar un tipo que tienen colaboradores, desactívelo con el interruptor.

**Tipos integrados**: los cuatro tipos creados con el espacio de trabajo están marcados como **Integrado** y no tienen icono de eliminación. Puede renombrarlos o desactivarlos.

**Añadir los valores predeterminados**: si la lista llegara a quedar vacía, **Añadir los valores predeterminados** vuelve a crear Interno, Externo, Aprendiz y Otro.

Los tipos de contrato nunca se importan desde Microsoft Entra: son suyos.

### Coste diario { #daily-cost }

Con el nivel **Lector detallado** o superior en **Costes del portafolio** (vea [Roles](roles.md)), la pestaña muestra una columna **Coste diario**, en la moneda de reporting. El nivel **Administrador** de ese derecho la rellena; los demás niveles la leen.

El coste diario de un tipo valora el tiempo de cada colaborador de ese tipo, salvo que un colaborador tenga su propio coste diario en su perfil de colaborador (vea [Colaboradores](portfolio-team-members.md#panel-de-propiedades)). Un tipo sin coste diario deja sin valorar los días de sus colaboradores. Los importes aparecen en la pestaña **Costes** de los [proyectos](portfolio-projects.md#costs) y de las [solicitudes](portfolio-requests.md#costs). Se calculan en cada lectura, así que un nuevo coste diario los cambia al instante, años anteriores incluidos.

---

## Consejos

  - **Comience con la evaluación**: Defina sus criterios de evaluación primero para que las solicitudes puedan priorizarse adecuadamente
  - **Use plantillas**: Cree plantillas que coincidan con la metodología de entrega de su organización
  - **Mantenga la clasificación simple**: Demasiadas opciones crean confusión; empiece con pocas y amplíe según necesite
  - **Revise regularmente**: A medida que su organización evoluciona, revise estas configuraciones para asegurar que siguen siendo relevantes
  - **Mantenga pocos tipos de contrato**: cuatro o cinco tipos suelen bastar para responder «quién es interno y quién no»

