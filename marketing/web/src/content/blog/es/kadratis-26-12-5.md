---
title: "Kadratis 26.12.5: un broche de oro para terminar el año"
description: "La última versión de 2026 importa el inventario de sus servidores desde un archivo, GLPI o Netbox, y extrae de él la lista de actualizaciones de seguridad pendientes. El módulo de conocimiento se ha rediseñado, las tareas, solicitudes y proyectos se vinculan a los fines de soporte anunciados, y Kadratis admite ahora el SSO mediante OpenID Connect."
date: 2026-12-31
topic: release
features: [it-landscape, knowledge, ai]
author: Friedrich
authorRole: Fundador, CIO
draft: true
translationKey: kadratis-26-12-5
---

La 26.12.5 es la última versión del año y trae muchas novedades:

- El inventario de sus servidores y de su software se importa desde un archivo, desde GLPI o desde Netbox.
- La página Vulnerabilidades le da, de forma concreta, las actualizaciones pendientes.
- El módulo Conocimiento tiene un nuevo diseño gráfico y gestiona mejor la colaboración en un mismo documento.
- El informe de fin de soporte le muestra los servidores y las aplicaciones afectados, y permite vincularles tareas, solicitudes o proyectos.
- Sus equipos inician sesión con Keycloak o cualquier otro servidor OpenID Connect, en la nube u on-premise.

## Importación del inventario

![La importación del inventario: las preguntas pendientes y, después, lo que va a cambiar.](/screenshots/blog/inventory-import-review-2026-12-31.png)

Una cartografía queda obsoleta en cuanto se deja de mantener a mano. Sin embargo, la información ya existe: en GLPI, en Netbox o en la exportación de una herramienta de inventario.

**La antesala de la importación.** Kadratis lee la fuente y reconoce los servidores y el software que ya están registrados. **Su respuesta** le permite decidir sobre el resto, contestando a preguntas sencillas. **Lo que va a cambiar** muestra todo lo que está listo para importarse o actualizarse. No se escribe nada antes de que haga clic en **Actualizar Kadratis**.

**Kad responde a las preguntas sencillas.** Cuando el asistente está activado, el agente de IA recorre las preguntas después de cada importación, resuelve aquellas cuya respuesta es segura y explica por qué. Usted puede corregir cada una de sus respuestas. En caso de duda, hace una sugerencia.

**Lo que usted introdujo se conserva.** Cuando el inventario contradice un valor introducido por una persona, Kadratis muestra los dos y le pregunta cuál conservar. Cuando GLPI y Netbox conocen el mismo servidor, las dos fuentes se complementan: Netbox aporta su nombre, su sede y su rack; GLPI aporta su sistema operativo y su software.

**El día a día, en autonomía.** Una vez activada la actualización automática, GLPI se vuelve a leer cada 6 horas y los servidores ya importados se mantienen al día. Los servidores nuevos y las diferencias esperan siempre su respuesta.

**Un lugar para las utilidades.** ¿Qué hacer con 7-Zip, los agentes, los navegadores y otras herramientas de administración? Para no saturar la lista de tecnologías ni la de aplicaciones, este software tiene ahora su propia lista, **Utilidades**. Usted elige si quiere seguir o no sus vulnerabilidades.

Consulte la página [Importación del inventario](https://doc.kadratis.com/es/inventory-import/) del manual.

## Vulnerabilidades: las actualizaciones pendientes, por orden

![La pestaña «Por actualizar»: la versión que se debe instalar, los servidores y las aplicaciones afectados.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Con el inventario, Kadratis conoce los números de versión precisos de cada paquete de software y de cada sistema operativo. Por eso, la página Vulnerabilidades se abre ahora en las actualizaciones pendientes y ya no en una lista de vulnerabilidades. Las más urgentes van primero: las que corresponden a una vulnerabilidad ya explotada y, después, las que afectan a sus aplicaciones más críticas.

Kadratis examina también los paquetes de los servidores Linux y de los contenedores. Una nueva fuente, publicada por Kadratis, añade las correcciones que los editores anuncian y que las bases públicas no siempre indican.

El funcionamiento completo se explica en el artículo [Gestión de vulnerabilidades: cómo le ayuda Kadratis](/es/blog/gestion-de-vulnerabilidades-actualizaciones-pendientes).

## Fin de soporte: lo que está previsto, lo que falta

![El informe Fin de soporte: la columna «Gestionado por» dice qué está previsto para cada vencimiento.](/screenshots/blog/end-of-support-handled-by-2026-12-31.png)

Saber que PostgreSQL 14 llega al fin de su soporte es una cosa. Saber si alguien se ocupa de ello es otra.

**Cada vencimiento muestra qué se ocupa de él.** En la columna **Gestionado por**, asigne un proyecto, una solicitud o una tarea, o créelos desde la fila: el nombre, la fecha, los servidores y las aplicaciones ya están rellenados. Cuando una solicitud se convierte en proyecto, el informe sigue el proyecto.

**Lo que falta queda a la vista.** **Nada previsto** señala un vencimiento del que nadie se ocupa, **Termina demasiado tarde** un proyecto que acaba después del fin de soporte, y **Servidores no cubiertos** los servidores olvidados. También son filtros, para preparar un comité.

Consulte la página [Fin de soporte](https://doc.kadratis.com/es/end-of-support/) del manual.

## Conocimiento: escribir y después publicar

![Un documento publicado en curso de modificación: los lectores conservan el texto publicado.](/screenshots/blog/knowledge-unpublished-changes-2026-12-31.png)

Corregir un procedimiento lleva a veces varios días. Mientras tanto, el equipo de operaciones debe seguir leyendo la versión validada.

**El borrador permanece junto al texto publicado.** Sus cambios en un documento publicado se guardan sin que los lectores los vean. **Publicar** los pone en línea y añade una versión; **Volver al texto publicado** los retira. Los agentes de IA siguen la misma regla: se basan en el texto publicado.

**Se escribe de inmediato.** Haga clic en el texto y escriba: ya no hay botón Editar, y el guardado es automático.

**La revisión se solicita en el momento adecuado.** Cuando solicita una revisión, elige a los revisores y a los aprobadores. La aprobación publica el documento.

**Una sola búsqueda.** El campo de búsqueda abarca todas las bibliotecas que usted puede leer, y el árbol de bibliotecas y carpetas permanece visible a la izquierda.

Consulte la página [Conocimiento](https://doc.kadratis.com/es/knowledge/) del manual.

## Iniciar sesión con Keycloak u OpenID Connect

Kadratis ya admitía el inicio de sesión con Microsoft Entra ID. Ahora admite Keycloak y los demás servidores OpenID Connect, tanto en la nube como on-premise.

La configuración y la prueba se hacen en pantalla, en **Administración > Autenticación**. Una cuenta existente se vincula por su dirección de correo, tras una confirmación, y una cuenta nueva no tiene ningún derecho hasta que un administrador le asigna un rol. Los roles se gestionan en Kadratis: los grupos de su servidor no se leen.

La guía [SSO con OpenID Connect](https://doc.kadratis.com/es/on-premise/sso-openid-connect/) le lleva desde la creación del cliente en Keycloak hasta el primer inicio de sesión.

## Otras mejoras

- **Fichas.** Una ficha se abre en la última pestaña que usted utilizó para ese tipo de ficha.
- **Importes y fechas.** Un importe se introduce tal como se escribe en su idioma, y las fechas incoherentes se rechazan.
- **Impacto de un activo.** El análisis muestra también las conexiones y las interfaces que se detienen con él.
- **Contracargo.** Las empresas que pagan sin consumir aparecen, y la suma de los importes netos es cero.
- **Menú Panorama IT.** Las páginas se han reorganizado de forma más lógica, con un nuevo grupo **Seguridad y riesgos**.

## Actualizar

En el servicio alojado, ya está en la 26.12.5. Las vulnerabilidades que la primera importación hace aparecer no envían ningún correo.

Si aloja Kadratis:

- Termine primero las revisiones de documentos en curso. Una revisión abierta antes de la actualización y después rechazada, cancelada o terminada sin aprobador devuelve el documento al estado Borrador. Haga después una copia de seguridad; las migraciones se ejecutan automáticamente al arrancar.
- Las vulnerabilidades permanecen desactivadas mientras no las active en [Fuentes externas](https://doc.kadratis.com/es/external-feeds/). Esa página lista también las direcciones que debe abrir en su cortafuegos, o las réplicas que debe indicar.
- El inicio de sesión con OpenID Connect requiere `SETTINGS_ENCRYPTION_SECRET` en el archivo de configuración.

Lea la sección on-premise de las [notas de versión](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5) y siga después el procedimiento de la [guía de operación](https://doc.kadratis.com/es/on-premise/operations/#procedimiento-de-actualizacion).

## Seguir las nuevas versiones

- **En GitHub**: siga el repositorio y elija «Releases» para recibir un aviso con cada versión.
- **En el blog**: suscríbase al [canal RSS](/es/blog/rss.xml).
- **En el sitio**: el [changelog](/es/changelog) lista todos los artículos de versión.

[Detalles técnicos y lista completa de cambios](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5)
