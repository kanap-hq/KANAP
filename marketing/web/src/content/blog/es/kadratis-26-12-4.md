---
title: "Kadratis 26.12.4: las interfaces en primer plano"
description: "La ficha de una interfaz se ha rediseñado por completo: varios orígenes y varios destinos, una instancia por entorno o por sede, los trabajos y el mapeo de campos. Las aplicaciones las usa por defecto todo el grupo, y Kad simula una hoja de ruta y prepara su validación en la misma petición."
date: 2026-12-24
topic: release
features: [it-landscape, ai]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: kadratis-26-12-4
---

La 26.12.4 está dedicada a las interfaces: su ficha se ha rehecho por completo, y un [artículo específico](/es/blog/documentar-sus-interfaces-del-flujo-de-negocio-al-mapeo-de-campos) la presenta en detalle. Otros tres cambios que conviene conocer:

- Una aplicación la usa todo el grupo o las empresas que usted elija. Ya nunca se queda sin empresa.
- Kad simula una hoja de ruta y prepara su validación en la misma petición.
- Las fechas y el balance del periodo se leen con más facilidad.

## Las interfaces: una sola ficha para todo el intercambio

![La pestaña Flujo de una interfaz: un origen, tres destinos, dos a través de un middleware y uno directo.](/screenshots/blog/interface-flow-2026-12-24.png)

Hasta ahora, una interfaz unía una aplicación de origen con una aplicación de destino. Un ERP que envía los mismos datos a tres aplicaciones exigía tres fichas, que había que mantener por separado.

**Varios orígenes, varios destinos.** Una interfaz describe ahora todo el intercambio, directo o a través de un middleware. Puede cambiar la ruta de un destino y dejar los demás como están.

**Tres pestañas estructuran la ficha.** **Flujo** dibuja quién envía qué, y a quién. **Instancias** documenta el funcionamiento en cada entorno o en cada sede: despliegues, trabajos y conexiones de red. **Mapeo de datos** detalla los mensajes y sus campos.

**Un nivel o dos, según su organización.** Para una estructura sencilla, bastan los flujos: quién envía qué, a quién, por qué middleware. En un grupo donde cada empresa tiene sus propios despliegues, las instancias añaden un segundo nivel, muy cerca de los servidores y de los trabajos.

**El mapa de interfaces sigue estos dos niveles.** La vista **Flujo** muestra todos los intercambios descritos, incluso sin instancia. La vista **Instancias** muestra los despliegues realmente utilizados, entorno por entorno.

**Un trabajo se describe una sola vez.** Tiene su nombre, su lugar de ejecución y sus parámetros: disparador, formato, direcciones. Varias interfaces pueden usarlo, y un cambio hecho en la ventana del trabajo vale para todas.

**Un tipo de interfaz.** Este nuevo campo opcional clasifica sus interfaces según su propia lista: se proponen ocho tipos de partida, entre ellos interna, cliente, proveedor y banco. La lista y el mapa de interfaces filtran por tipo. La categoría de datos pasa a ser opcional.

**Para saber más**: ¿hace falta una interfaz o varias, cómo se comparte un trabajo, cómo se mide el impacto de un cambio? Lea [Documentar sus interfaces, del flujo de negocio al mapeo de campos](/es/blog/documentar-sus-interfaces-del-flujo-de-negocio-al-mapeo-de-campos).

## Aplicaciones: todo el grupo por defecto

Una aplicación podía no tener ninguna empresa. Su número de usuarios calculado se quedaba entonces en 0, y sus interfaces desaparecían del mapa en cuanto usted elegía una empresa.

**Una aplicación nueva la usa todo el grupo**, incluidas las empresas creadas más adelante. Para limitarla, desmarque las empresas que no la usan: las demás siguen marcadas. **Todos** y **Ninguno**, debajo de la lista, evitan marcar las empresas una por una.

**La última empresa ya no se puede quitar.** Elija otra, o **Todo el grupo**. La misma regla se aplica en la ficha, en la importación y con Kad.

Consulte la página [Aplicaciones](https://doc.kadratis.com/es/applications/) del manual.

## Kad: simular y preparar la validación en una sola petición

**La hoja de ruta.** Pida a Kad que limite a cada persona a un proyecto a la vez y que prepare la validación: simula la variante y se la presenta en la misma respuesta. **Abrir la simulación** muestra la clasificación, los parámetros y las fechas antes de su aprobación. Si la rechaza, las fechas de los proyectos no cambian.

**Los contratos.** Dé a Kad la referencia de un contrato y una fecha: prepara la tarea de renovación, vinculada al contrato, y usted la aprueba.

**Las dimensiones analíticas.** Cuando le pregunta qué valor elegir en una línea presupuestaria, Kad propone también los que ninguna línea usa todavía.

## Otras mejoras

- **Balance del periodo.** El informe del portafolio describe cada cambio con las palabras de la pantalla y el nombre de las fichas, también en sus exportaciones.
- **Fechas.** Se escriben igual en todas las pantallas, por ejemplo «13 oct 26».
- **Fechas límite de los proyectos.** Sitúe el puntero sobre una fecha límite para saber con qué fecha de fin se compara: el final previsto en la cronología del proyecto, el final calculado en la hoja de ruta.
- **Importaciones.** Cuando un archivo contiene dos veces la misma columna, el mensaje de rechazo la cita, en su idioma. Cuando Kad prepara una importación, muestra cada valor modificado, antes y después.
- **Mapa de conexiones.** Se abre en producción, con un filtro por entorno. Haga clic en una conexión: se resalta todo su recorrido, a través de los equipos por los que pasa.
- **Fin de soporte.** Una versión en soporte extendido aparece en la fecha de fin de su soporte estándar, con la fecha de fin del soporte extendido.
- **Accesibilidad.** Los lectores de pantalla anuncian el nombre de los campos en las fichas, los filtros y las ventanas.

## Actualizar

**Sus interfaces se conservan.** Cada entorno ya configurado se convierte en una instancia, con sus conexiones de red. Los parámetros técnicos de cada flujo pasan a un trabajo. Las reglas de mapeo se mantienen.

**Revise las aplicaciones sin empresa.** Pasan a **Todo el grupo**, y su número de usuarios calculado pasa de 0 al del grupo. Para revisarlas antes de actualizar, elija **Ninguna** en el filtro **Empresas** de la lista de aplicaciones.

**Si aloja Kadratis**, haga una copia de seguridad antes de actualizar: las migraciones se ejecutan automáticamente al arrancar, y volver a la versión anterior exige una restauración. Lea la sección on-premise de las [notas de versión](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4) y siga después el procedimiento de la [guía de operación](https://doc.kadratis.com/es/on-premise/operations/#procedimiento-de-actualizacion).

## Seguir las nuevas versiones

- **En GitHub**: siga el repositorio y elija «Releases» para recibir un aviso con cada versión.
- **En el blog**: suscríbase al [canal RSS](/es/blog/rss.xml).
- **En el sitio**: el [changelog](/es/changelog) lista todos los artículos de versión.

[Detalles técnicos y lista completa de cambios](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4)
