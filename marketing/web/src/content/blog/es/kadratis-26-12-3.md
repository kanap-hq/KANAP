---
title: "Kadratis 26.12.3: simular y validar una actualización de la hoja de ruta"
description: "El planificador del portafolio de proyectos muestra qué proyectos corren el riesgo de terminar con retraso, y por qué. Cambie las prioridades, modifique una fecha límite, añada una solicitud y valide las nuevas fechas con un clic. El coste de los proyectos compara además ahora los días financiados, previstos y registrados de cada proveedor externo."
date: 2026-12-15
topic: release
features: [portfolio, ai, it-landscape]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: kadratis-26-12-3
---

Una hoja de ruta suele construirse en una hoja de cálculo: las fechas fijadas proyecto por proyecto, la carga estimada aparte. Cuando un proyecto se desvía, es difícil decir por qué, y cuando cambian las prioridades, aún cuesta más recalcularlo todo. Kadratis le facilita la vida:

- La hoja de ruta indica qué proyectos corren el riesgo de terminar con retraso y cuáles son los recursos clave.
- La simulación prueba otras prioridades, incorpora una nueva solicitud o una fecha límite, sin modificar nada antes de la validación.

El coste de los proyectos compara además ahora, para cada proveedor externo, los días financiados, previstos y registrados.

## Qué proyectos terminarán con retraso, y por qué

![La hoja de ruta del portafolio: los cuatro indicadores arriba, y el panel «Por qué esta fecha» abierto sobre un proyecto con siete semanas de retraso.](/screenshots/blog/roadmap-why-this-date-2026-12-15.png)

La hoja de ruta se decide a menudo con datos estáticos, con hipótesis cuyo inventario es difícil de mantener de forma permanente y completa. E incluso si se construye una vez con mucho rigor, dos meses después hay que rehacerlo todo: nuevas prioridades, más o menos recursos, las inevitables sorpresas... El planificador integrado en Kadratis facilita la construcción y la actualización de una hoja de ruta realista, basada en la disponibilidad de sus colaboradores y en la carga que queda por hacer en cada proyecto.

**El planificador se abre directamente en la hoja de ruta.** Kadratis calcula las fechas de cada proyecto a partir de su rango, su carga, sus dependencias y la disponibilidad de cada persona. Cuatro indicadores resumen el resultado: **Proyectos con retraso**, **Recursos críticos** (las personas cuya carga determina el final de los proyectos con retraso), **Fin de la hoja de ruta** y **Por completar**.

**Cada fecha se explica.** Haga clic en un proyecto: el panel **Por qué esta fecha** indica su recurso crítico y los días que le quedan, las semanas en que el proyecto se aplazó o se pausó y por qué proyectos, los proyectos de los que depende y su fecha límite, cumplida o incumplida. Haga clic en una persona: se muestran sus proyectos, sus días en cada uno y la semana en que vuelve a estar disponible.

**Nuevas restricciones en los proyectos.** Un proyecto puede tener una **Fecha límite** y una fecha de inicio más temprana (**No antes de**). Su campo **Trabajo en equipo** indica cómo se lleva: **Juntos**, cuando los colaboradores deben avanzar al mismo tiempo, o **Cada uno por su cuenta**, cuando cada uno puede avanzar en su parte en cuanto está disponible. Un proyecto que corre el riesgo de incumplir su fecha límite recibe tiempo con prioridad, sin cambiar de rango.

**Los datos que faltan se listan.** **Por completar** recoge los proyectos sin carga o sin persona asignada, y las disponibilidades que siguen en su valor por defecto. Cada línea lleva a la ficha que hay que corregir.

Consulte la página [Planificación del portafolio](https://doc.kadratis.com/es/portfolio-planning/) del manual.

## Simular antes de validar

![Una simulación: sin PRJ-15, la hoja de ruta termina un mes antes y PRJ-14 solo tiene cuatro semanas de retraso.](/screenshots/blog/roadmap-simulation-2026-12-15.png)

**Trabaje en su hoja de ruta sin modificar nada.** Elija **Simulación**: arrastre un proyecto para cambiar su rango, retire uno, cambie el número de proyectos simultáneos por persona o pruebe una fecha límite. Las fechas se recalculan con cada cambio. El resumen indica cuántos proyectos terminan antes, después o la misma semana, y cuántas fechas límite respeta el plan. **Comparar** mide el efecto de un parámetro sobre el fin de la hoja de ruta, la duración media de los proyectos y las fechas límite cumplidas.

**Simule una solicitud antes de aceptarla.** Un área de negocio pide un nuevo proyecto: **Simular una solicitud** lo sitúa en la hoja de ruta según su puntuación, con su carga y su equipo, aunque esté incompleto. Usted ve qué proyectos se retrasan antes de responder. La simulación no crea ningún proyecto.

**Validar guarda una versión.** **Copiar enlace** conserva la simulación para retomarla más tarde. **Validar** actualiza las fechas previstas de los proyectos y guarda una versión de la hoja de ruta. **Versiones** recupera cada plan validado, **Finales aplazados** muestra los proyectos cuyo final se ha retrasado desde entonces, y una nueva simulación puede partir de una versión anterior.

**El seguimiento en el tiempo.** El informe **Balance del periodo** agrupa los cambios de fechas por validación de la hoja de ruta. Para los proyectos terminados, **Flujo y antigüedad** compara el día de cierre con el final previsto en el lanzamiento. La cronología de un proyecto señala las fases y los hitos que quedan fuera de sus fechas previstas.

**Kad y el servidor MCP conocen la hoja de ruta.** Pregunte a Kad por qué un proyecto termina en marzo, o qué proyectos terminarían más tarde con un solo proyecto a la vez por persona. Explica las fechas, simula una variante y propone la validación para su aprobación: **Abrir la simulación** muestra la clasificación, los parámetros y las fechas exactas antes de aprobar.

**Quién ve, quién valida.**

- Abrir la hoja de ruta y simular requiere lectura en **Planificación de portafolio** y en **Proyectos**.
- La lectura en **Informes de portafolio** muestra la carga de cada persona. Sin este derecho, la carga se muestra por equipo.
- Validar requiere **Planificación de portafolio** en nivel administrador y **Proyectos** en nivel miembro. En una instalación on-premise, revise sus roles personalizados en consecuencia.

## El coste de los proyectos: días financiados, previstos y registrados

![Un proveedor externo pagado por la línea BL-111 en el proyecto Workday: días presupuestados, previstos y registrados por ejercicio, y el detalle de los importes.](/screenshots/blog/project-funded-days-2026-12-15.png)

La 26.12.2 entregó la pestaña **Costes** de los proyectos, en una primera versión. La 26.12.3 la amplía con una pregunta que se hace todo jefe de proyecto que gestiona proveedores externos: ¿bastarán los días comprados?

**Los días financiados frente a la carga.** En la pestaña **Costes**, abra la línea presupuestaria que paga a un proveedor externo. Para cada ejercicio, dos desviaciones comparan los días previstos y los días registrados con los días presupuestados para este proyecto. La sección **Importes** muestra lo que la línea añade al coste del proyecto una vez contado el tiempo de la persona.

**Corrija por un lado o por el otro.** **Ajustar la carga** alinea la carga de la persona con los días financiados, y la hoja de ruta lo tiene en cuenta en el siguiente cálculo. **Ajustar el presupuesto** modifica la parte del proyecto en la línea para un ejercicio. Cada ajuste se muestra antes de la confirmación. El contrato, los demás proyectos y los tiempos registrados no cambian.

**Lo que falta se ve antes de congelar el presupuesto.** Un coste diario o una asignación que falta se señala antes de que se congele el presupuesto del proyecto. Kad indica qué tarifa diaria se aplicó cada año y de dónde procede.

Consulte [Comparar los días financiados con la carga](https://doc.kadratis.com/es/portfolio-projects/#comparar-los-dias-financiados-con-la-carga) en la página Proyectos del manual.

## Otras mejoras

- **Interfaces.** La lista filtra por middleware, patrón y formato en todos los tramos de una interfaz, y **Sin middleware** encuentra las interfaces directas. El mapa se reencuadra con cada filtro, filtra por empresa y rotula los enlaces por código de interfaz, referencia o nombre. La exportación de las aplicaciones ofrece una copia de sus empresas y despliegues, para leer en una hoja de cálculo.
- **Datos de ejemplo.** Ahora ilustran las restricciones de planificación, la financiación de los proveedores externos y el presupuesto de los proyectos: una [prueba gratuita](/es/trial/start) muestra la hoja de ruta desde el primer día.

## Seguir las nuevas versiones

- **En GitHub**: siga el repositorio y elija «Releases» para recibir un aviso con cada versión.
- **En el blog**: suscríbase al [canal RSS](/es/blog/rss.xml).
- **En el sitio**: el [changelog](/es/changelog) lista todos los artículos de versión.

[Detalles técnicos y lista completa de cambios](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.3)
