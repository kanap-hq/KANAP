---
title: "Documentar sus interfaces, del flujo de negocio al mapeo de campos"
description: "Quién envía qué, a quién, con qué trabajo y en qué servidores: cómo describir una interfaz en Kadratis, elegir entre una ficha y varias, y determinar fácilmente el impacto de una avería o de un cambio."
date: 2026-12-24
topic: mapping
features: [it-landscape]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: documenting-interfaces
---

El trabajo que distribuye las tarifas ha fallado esta noche. ¿Qué aplicaciones están afectadas? El planificador de trabajos lo muestra en error, pero no dice nada del impacto. El esquema de arquitectura muestra las aplicaciones, pero no los trabajos. Queda la tabla de flujos, pero ¿está al día?

La misma búsqueda vuelve a empezar cuando cambia el formato de una exportación, cuando se sustituye un middleware o cuando una filial deja el grupo.

Kadratis reúne esta información en la ficha de la interfaz. Sigamos un ejemplo: las tarifas salen de SAP hacia la tienda en línea y el CRM a través de un middleware, y hacia el almacén de datos directamente.

## Un nivel o dos, según su organización

Una interfaz se describe en dos niveles, y el segundo es opcional.

**Los flujos solos** bastan para una estructura sencilla: quién envía qué, a quién, por qué middleware. En este nivel, el mapa ya dibuja todos sus intercambios, y usted puede documentar el mapeo de campos.

**Los flujos y las instancias** convienen a un grupo donde cada empresa o cada sede tiene sus propios despliegues. El flujo sigue siendo común, y cada instancia se ajusta a la realidad del terreno: sus despliegues, sus trabajos, los servidores que los ejecutan y las conexiones de red.

Usted elige interfaz por interfaz. Una interfaz descrita solo con sus flujos puede recibir instancias más adelante, sin rehacer nada.

## El flujo: quién envía qué, a quién

![La pestaña Flujo de la interfaz «Tarifas» (Prices): SAP como entrada, tres salidas, dos a través del middleware y una directa.](/screenshots/blog/interface-flow-2026-12-24.png)

**Un solo dibujo para todo el intercambio.** La pestaña **Flujo** muestra SAP como entrada y tres salidas. Haga clic en **+** junto a **Entradas** o **Salidas** para añadir una. Sitúe el puntero sobre una salida para ver qué entradas la alimentan, algo útil cuando varios orígenes se cruzan en el middleware.

**Directo y middleware en la misma interfaz.** El almacén de datos puede pasar algún día por el middleware: abra este destino, cambie su ruta, y los otros dos se quedan como están.

**Las consecuencias se muestran antes de confirmar.** Cuando un cambio de ruta elimina configuraciones y sus trabajos, o afecta a reglas de mapeo, una vista previa los enumera, junto con las conexiones de red que se quedarán sin interfaz.

## Las instancias: dónde funciona la interfaz

![La pestaña Instancias: dos instancias de producción, una por tienda, con sus despliegues.](/screenshots/blog/interface-instances-2026-12-24.png)

El flujo dice qué se intercambia, en el plano funcional. Una instancia dice cómo funciona, técnicamente hablando: en qué entorno, con qué despliegue, qué trabajos, qué direcciones. Cada instancia tiene su propio dibujo.

**Un entorno puede tener varias instancias.** Es lo habitual cuando una misma interfaz está desplegada técnicamente en varias empresas del grupo. Por ejemplo, cuando una empresa tiene dos tiendas en línea independientes. Si un mismo trabajo alimenta las dos a la vez, basta con una instancia con dos destinos. Si cada tienda tiene sus propios trabajos, lanzados por separado, cree una instancia de interfaz por tienda.

**Lo que falta se ve.** **Pendiente** señala una parte del intercambio que todavía no está descrita en la instancia. Si la QA no alimenta el almacén de datos, **Excluir de esta instancia** lo dice claramente. Un aviso naranja señala un despliegue fuera del entorno esperado, por ejemplo una QA que lee la producción.

## Los trabajos y la red

![La ventana del trabajo SAP_PRICES: las dos interfaces que lo usan, su lugar de ejecución y sus parámetros.](/screenshots/blog/interface-job-2026-12-24.png)

**Los trabajos tienen su sitio.** Introduzca el **Nombre del trabajo** y, en **Se ejecuta en**, la aplicación o el servidor que lo ejecuta: el middleware, su planificador de trabajos, un servidor con una tarea programada. Se pueden encadenar varios trabajos, en el orden mostrado.

**Cada trabajo tiene su ventana**, que se abre con la flecha al final de su nombre. Reúne sus parámetros técnicos: función, disparador, formato, autenticación, direcciones, URL de supervisión. Allí también vincula los mensajes que trata.

Volvamos al trabajo en error: escriba su nombre en la búsqueda de la lista de interfaces. Aparece la interfaz «Tarifas». En **Instancias**, el dibujo muestra dónde interviene este trabajo y qué aplicaciones alimenta.

**Del flujo a la red.** Asocie cada intercambio a su conexión de red: Kadratis propone primero las de los servidores implicados. Un eslabón roto naranja señala un intercambio activo sin conexión. En el otro sentido, la ficha de una conexión enumera las interfaces que la usan: consúltela antes de cerrar un puerto. Esto permite relacionar los flujos funcionales con los flujos técnicos y los une en los análisis de impacto.

## El mapeo de campos, mensaje por mensaje

![La pestaña Mapeo de datos: el mensaje «Price list», sus grupos Cabecera y Línea, y sus reglas.](/screenshots/blog/interface-mapping-2026-12-24.png)

Un mensaje representa un tipo de intercambio: un pedido, un precio, una orden de fabricación... Tiene sus propias reglas y puede servir a varios destinos.

**Una regla se lee de izquierda a derecha**, del campo de origen al campo de destino pasando por la operación. Puede leer varios campos, llevar una condición, limitarse a ciertos entornos y guardar valores de ejemplo. La búsqueda encuentra un campo en todos los grupos: `divisa` muestra la de la cabecera y la de cada línea.

El conjunto de las reglas permite documentar con precisión las estructuras de datos que pasan por sus interfaces y las reglas de mapeo que se les aplican.

**Del flujo al mapeo en un clic.** En **Flujo**, un icono señala los intercambios que llevan mensajes. Haga clic en él para abrir su mapeo.

## ¿Una interfaz o varias?

La pregunta surge con el segundo destinatario. Los responsables, la criticidad y el ciclo de vida se definen para la interfaz entera: es el primer criterio.

| Su situación | En Kadratis |
| --- | --- |
| Los mismos datos, en varias sedes o para varias empresas | Una interfaz, una instancia por sede |
| Las dos mismas aplicaciones, con datos distintos según la empresa | Una interfaz por empresa, restringida a esa empresa |
| Varios destinatarios, con los mismos responsables y la misma criticidad | Una interfaz, varios destinos |
| Varios destinatarios, cada uno con sus responsables, su criticidad o su calendario | Una interfaz por destinatario |

**Un mismo trabajo puede servir a varias interfaces.** Si una sola extracción de SAP alimenta diez interfaces, describa su trabajo una vez. En las demás interfaces, escriba su nombre en **Nombre del trabajo** y elíjalo en la lista: llega con sus parámetros. Un cambio hecho en la ventana del trabajo vale para todas las interfaces indicadas bajo su título. Si cambia su nombre desde un flujo, solo la interfaz abierta recibe su propio trabajo.

## Antes de un cambio: ¿cuál es el impacto?

![El mapa de interfaces en la vista Flujo: se resalta todo el recorrido de la interfaz «Tarifas», con sus mensajes y sus trabajos en el panel.](/screenshots/blog/interface-map-flows-2026-12-24.png)

**El mapa sigue los dos niveles.** La vista **Flujo** muestra todos los intercambios descritos, incluso sin instancia. La vista **Instancias** muestra los despliegues realmente utilizados. Haga clic en un enlace: se resalta todo el recorrido de la interfaz, con sus mensajes y sus trabajos.

- **Cambia el formato de una extracción.** Busque el nombre de su trabajo en la lista de interfaces: aparecen todas las que lo usan.
- **Hay que sustituir un middleware.** En la lista de interfaces, filtre la columna **Middleware** por esa aplicación: queda todo lo que pasa por ella. **Exportar** lo convierte en un archivo de trabajo.
- **¿Hay pruebas que usan la producción?** Elija **QA** en **Entorno** y **Al menos uno en Prod** en **Despliegues**, en la lista o en la vista **Instancias** del mapa.
- **Una filial deja el grupo.** Filtre el mapa de interfaces por esa empresa: quedan los intercambios que le dan servicio y las aplicaciones que conectan.

**O pregunte a Kad.** «¿Qué interfaz lanza el trabajo Pedidos nocturnos?», «¿Qué reglas de INT-12 tienen una condición?» Kad, el agente de IA, lee las instancias, los trabajos y las reglas de mapeo con los permisos que usted tiene. También puede preparar una instancia, un cambio de ruta o la modificación de un trabajo, que usted aprueba antes de guardar. Las direcciones técnicas y la URL de supervisión no se transmiten a Kad.

## Por dónde empezar

1. Exporte dos o tres interfaces desde la lista: el archivo obtenido, en CSV o en Excel, sirve de modelo. Complételo con su tabla de flujos e impórtelo. Kadratis presenta un informe antes de la carga. Un archivo puede contener hasta 100 interfaces.
2. Empiece por los flujos: el mapa los muestra al instante. Si necesita el segundo nivel, describa después las instancias de producción de sus interfaces más críticas: despliegues, trabajos, conexiones de red. La QA y el mapeo pueden venir más tarde.
3. Busque el nombre de un trabajo que conozca y compruebe que la respuesta es correcta.

El detalle de cada pantalla está en las páginas [Interfaces](https://doc.kadratis.com/es/interfaces/) y [Mapa de interfaces](https://doc.kadratis.com/es/interface-map/) del manual. Las demás novedades de la versión están en el [artículo de la 26.12.4](/es/blog/kadratis-26-12-4). Kadratis es de código abierto y se puede probar gratis, [en línea](/es/trial/start) o en sus propios servidores.
