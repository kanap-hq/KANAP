---
title: "Gestión de vulnerabilidades: cómo le ayuda Kadratis"
description: "Cada semana trae sus vulnerabilidades críticas. Kadratis las compara con lo que está instalado en sus servidores y le da la lista de actualizaciones pendientes, empezando por las más urgentes."
date: 2026-12-31
topic: compliance
features: [it-landscape]
author: Friedrich
authorRole: Fundador, CIO
draft: true
translationKey: vulnerability-management
---

Jueves por la mañana: las fuentes anuncian treinta nuevas vulnerabilidades críticas. El CISO pregunta cuáles nos afectan. El equipo de infraestructura abre una hoja de cálculo, busca los productos, las versiones, los servidores, se conecta aquí y allá para comprobar. Al día siguiente tiene una lista de vulnerabilidades. Le falta lo esencial: qué actualizaciones hacer y por cuál empezar.

Esa es la respuesta que da la página Vulnerabilidades de Kadratis.

## El principio: comparar dos listas

Por un lado, lo que está instalado en su empresa. Por otro, las vulnerabilidades publicadas en todo el mundo, con las versiones que las corrigen. Kadratis cruza las dos listas y se queda con lo que le afecta.

![Kadratis compara lo que está instalado en su empresa con lo que se ha publicado y le da las actualizaciones pendientes, por orden.](/blog/vulnerabilities-principle-es-2026-12-31.png)

1. **Su inventario dice qué está instalado.** Kadratis lee el software de sus servidores y sus números de versión en un archivo o en GLPI. Netbox puede completar la descripción de los servidores. Kadratis no instala ningún agente.
2. **Las fuentes públicas dicen qué es vulnerable.** Registran las vulnerabilidades, señalan las que ya se explotan y anuncian las correcciones. Kadratis las vuelve a leer cada 6 horas o cada día, según la fuente.
3. **Kadratis compara.** Una vulnerabilidad que no afecta a sus versiones no aparece en su lista.
4. **Usted obtiene las actualizaciones pendientes**, con los servidores y las aplicaciones de negocio afectados.

El trabajo inicial es, por tanto, el inventario. Después, la comparación se repite sola: una vulnerabilidad publicada esta noche aparece en la página sin que nadie la busque.

## Priorizar las actualizaciones

![La pestaña «Por actualizar»: una fila por versión instalada, con la versión que se debe instalar y lo que corrige.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Una sola actualización corrige a menudo decenas de vulnerabilidades. Por eso la página se abre en las actualizaciones, no en las vulnerabilidades. Cada fila indica la versión instalada, lo que hay que hacer, y los servidores y las aplicaciones afectados. Por ejemplo: Grafana 13.2.1, instalar la 13.2.9.

Las filas ya están ordenadas:

1. Primero, las versiones afectadas por una vulnerabilidad **explotada**, es decir, ya utilizada en ataques según la CISA, la agencia estadounidense de ciberseguridad, o la Unión Europea.
2. Después, las que afectan a sus **aplicaciones más críticas**.
3. Después, las que afectan a una aplicación **accesible desde Internet**.

En caso de empate, decide el número de vulnerabilidades graves y de servidores afectados. No hay ninguna puntuación que interpretar: puede explicar el orden a su equipo en tres frases.

Cuando no se conoce ninguna corrección, la fila lo dice. Y cuando Kadratis no ha podido comprobar un software o un servidor, lo cuenta aparte, en **Sin verificar**, con el motivo. Así, una lista corta no pasa por una buena noticia cuando falta información.

## El número exacto marca la diferencia

Saber que un servidor tiene Grafana 13.2 no basta. Con la 13.2.1, le faltan correcciones; con la 13.2.9, las tiene. Con Windows Server es aún más claro: sin el nivel de parche, un Windows Server 2019 parece afectado por todas las vulnerabilidades publicadas para esa versión, incluidas las que sus actualizaciones ya han corregido.

El inventario aporta esos números. Kadratis retira entonces lo que ya está corregido, servidor por servidor. Cuando falta un número, la fila indica **Número exacto desconocido** y nombra los servidores que hay que comprobar.

## Las fuentes que lee Kadratis

Ninguna base lo dice todo. Kadratis lee varias, y cada una aporta su parte:

- **Las vulnerabilidades y las versiones afectadas**: la NVD, la base de datos de Estados Unidos, y CVE.org, donde los editores declaran sus vulnerabilidades.
- **Las vulnerabilidades ya explotadas**: el catálogo de la CISA y el de la Unión Europea.
- **El riesgo de explotación**: el EPSS, la probabilidad de que una vulnerabilidad se explote en los próximos 30 días, recalculada cada día.
- **La referencia europea**: la EUVD, la base de datos de la ENISA, la agencia europea de ciberseguridad. Kadratis muestra el número europeo de la vulnerabilidad y el enlace a su ficha.
- **Los paquetes Linux**: los avisos de seguridad de las propias distribuciones.
- **Las versiones disponibles**: endoflife.date, para proponer la última versión de la misma rama cuando las demás fuentes no nombran la que corrige.

## Lo que añade la fuente Kadratis

La NVD y CVE.org sí dicen que una vulnerabilidad existe. No siempre dicen qué versión la corrige, o lo dicen con retraso.

Un ejemplo reciente. El 22 de diciembre se publica una vulnerabilidad crítica de Grafana, CVE-2026-142621: puede permitir ejecutar código en el servidor. El 31 de diciembre, la NVD todavía no la ha analizado. La ficha de CVE.org cita cinco versiones afectadas, sin indicar la que la corrige. Sin embargo, la información existe: Grafana la escribió en las [notas de versión de la 13.2.9](https://github.com/grafana/grafana/releases/tag/v13.2.9), el mismo día.

Nadie tiene tiempo de leer las notas de versión de todo su software. Por eso hemos creado nuestra propia fuente, que lo hace:

- **Un robot lee los anuncios de los editores**: notas de versión y avisos de seguridad de 35 productos, entre ellos Grafana, Keycloak, NGINX, Node.js, Redis y una parte de la gama de Cisco.
- **Anota la versión que corrige cada vulnerabilidad**, con el pasaje del editor y el enlace a su página. Usted puede comprobarlo.
- **En caso de duda, no publica nada.** Cuando el texto es demasiado libre para el robot, lo lee una IA, y un programa controla su respuesta: la cita debe figurar palabra por palabra en la página del editor.

Volvamos al ejemplo de Grafana, con un servidor en la 13.2.1. Solo con la NVD y CVE.org, la vulnerabilidad no aparecería en su lista: la primera todavía no la ha analizado, la segunda no cita esa versión. Con la fuente Kadratis, está en la lista, y la fila le dice que instale la 13.2.9.

Esta fuente complementa a las demás, no las sustituye. Cuando anuncia una corrección que otra fuente contradice, Kadratis mantiene la vulnerabilidad en la lista y la marca como «Por confirmar».

El archivo es [público y está firmado](https://github.com/kanap-hq/kadratis-advisories). Cualquiera puede reutilizarlo, incluso sin Kadratis. Kadratis lo descarga entero y compara en local: esta fuente no recibe nada sobre su software.

## Linux y los contenedores

![La ficha de un servidor Linux: los paquetes por actualizar, con la versión publicada por la distribución.](/screenshots/blog/vulnerabilities-linux-server-2026-12-31.png)

En Linux, el número de versión del editor no basta. Una distribución corrige sus paquetes sin cambiar ese número: `openssl 3.0.13-0ubuntu3.18` contiene correcciones que la versión 3.0.13 de OpenSSL no tiene. Por eso Kadratis compara cada paquete con los avisos de la propia distribución: Ubuntu, Debian, Red Hat Enterprise Linux, AlmaLinux, SUSE Linux Enterprise Server 15 y Alpine Linux. La fila indica la versión del paquete que se debe instalar, o **Reiniciar** cuando el kernel corregido está instalado pero aún no está en ejecución.

Para un contenedor, añada a la aplicación la lista de los componentes de su imagen, un archivo CycloneDX que herramientas como Syft o Trivy generan con un solo comando. Kadratis conserva la lista de paquetes y la compara cada día con los nuevos avisos.

## De la vulnerabilidad a la aplicación de negocio

![La ficha de una aplicación crítica: sus vulnerabilidades, software por software.](/screenshots/blog/vulnerabilities-critical-application-2026-12-31.png)

La misma vulnerabilidad no tiene el mismo peso en el portal de clientes que en un servidor de pruebas. Kadratis ya conoce sus aplicaciones, su criticidad, sus responsables y los servidores que las alojan. Por eso cada actualización muestra las aplicaciones a las que afecta, y la ficha de cada aplicación resume sus vulnerabilidades. Su responsable ve en qué punto está sin abrir la página de vulnerabilidades.

La criticidad procede de la clasificación de sus aplicaciones, presentada en el artículo [Clasificar sus aplicaciones](/es/blog/clasificar-aplicaciones-nis2).

## Decidir y dejar constancia

Cada vulnerabilidad lleva un estado: por revisar, tratada o no afectada. Una nota dice por qué, por ejemplo «corregido el 12 de marzo, cambio CHG-123», y el registro de auditoría guarda quién cambió qué y cuándo. El cambio de estado también se hace en bloque, y la lista se exporta para el comité de seguridad o el auditor.

Los responsables de TI de una tecnología pueden recibir un correo con sus nuevas vulnerabilidades críticas, altas o explotadas. Cada persona activa estos correos en su configuración de notificaciones. Y Kad, el agente de IA de Kadratis, responde a las preguntas sobre las vulnerabilidades, dentro de los derechos de cada persona.

## Lo que Kadratis no hace

Kadratis lee un inventario, no escanea su red. Un escáner encuentra lo que nadie ha declarado; Kadratis vincula lo que se conoce con sus aplicaciones y sus responsables. Los dos se complementan.

Algunos límites que conviene conocer:

- Los equipos de usuario quedan fuera: la página trata de los servidores y las aplicaciones.
- Los paquetes de Rocky Linux, Oracle Linux, Amazon Linux y SUSE Linux Enterprise Server 16 no se examinan. La ficha del servidor lo indica.
- En un contenedor se examinan los paquetes de la distribución, no las bibliotecas npm, Maven o Python.

## Por dónde empezar

1. **Importe su inventario**, desde un archivo o GLPI. La pantalla de importación se presenta en el artículo [Kadratis 26.12.5](/es/blog/kadratis-26-12-5).
2. **Abra «Por actualizar»** y empiece por la primera fila.
3. **Revise «Sin verificar»** y complete lo que falta.
4. **Nombre a los responsables de TI** de sus tecnologías: son ellos quienes pueden recibir las alertas.

Si aloja Kadratis, active primero las vulnerabilidades en **Administración > Instalación > Fuentes externas**, como explica la [guía de configuración](https://doc.kadratis.com/es/on-premise/configuration/#optional-vulnerabilities). El detalle de cada pantalla está en la página [Vulnerabilidades](https://doc.kadratis.com/es/vulnerabilities/) del manual.

Para probarlo, la prueba gratuita de 14 días de nuestra versión alojada da acceso a los datos de ejemplo del grupo ficticio Fromage & Co. Kadratis es totalmente de código abierto: también puede instalarse gratis en sus propios servidores.
