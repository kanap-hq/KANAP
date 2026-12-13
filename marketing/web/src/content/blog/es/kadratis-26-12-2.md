---
title: "Kadratis 26.12.2: cargada de funcionalidades"
description: "La versión 26.12.2 trae la primera versión de los costes de proyecto, integrando a fondo su portafolio con el presupuesto de TI. También aporta los valores vinculados de las dimensiones analíticas para agilizar la introducción de datos, aplicaciones e interfaces desplegadas por empresa, y un chart de Helm para facilitar las instalaciones en Kubernetes."
date: 2026-12-14
topic: release
features: [portfolio, budget, it-landscape, ai]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: kadratis-26-12-2
---

Kadratis seguía la carga de los proyectos en días y el presupuesto en importes, sin relacionar ambos. La 26.12.2 los reúne en el coste de cada proyecto, y aporta otras novedades:

- Una pestaña Costes en los proyectos y las solicitudes: el tiempo valorado, la parte de las líneas presupuestarias vinculadas, los costes introducidos, con un presupuesto congelado al lanzamiento y una desviación seguida.
- Las dimensiones analíticas proponen valores vinculados: elegir un valor completa los campos que dependen de él.
- Las aplicaciones, las interfaces y los despliegues indican a qué empresas del grupo sirven.
- Las instalaciones on-premise incorporan un chart de Helm para Kubernetes.

## El coste de los proyectos directamente vinculado al presupuesto de TI

![La pestaña Costes de un proyecto: el presupuesto congelado, el real, la previsión de cierre y la desviación, y después la síntesis por tipo de contrato y por tipo de coste.](/screenshots/blog/project-costs-2026-12-13.png)

El coste de un proyecto suele construirse en Excel: el tiempo dedicado, sacado de la herramienta de gestión de proyectos, multiplicado por tarifas que se mantienen en otro lugar, y las facturas de los proveedores y de las compras, buscadas en el ERP.

**Ahora, cada proyecto y cada solicitud tiene una pestaña Costes.** Ofrece la estimación, el real y la previsión de cierre, ejercicio por ejercicio, a partir de tres fuentes: el tiempo del equipo valorado al coste diario de cada persona o de su tipo de contrato, la parte de las líneas presupuestarias vinculadas al proyecto, y los costes introducidos directamente a mano. El presupuesto del proyecto se congela cuando pasa a **En curso**, y la desviación con la previsión de cierre se detalla: una línea revisada, un coste añadido, el tiempo de un equipo o de un recurso que se desvía.

**El presupuesto de TI y los proyectos, en un mismo repositorio.** Este cálculo es posible gracias a la integración de los módulos de Kadratis: el presupuesto y el portafolio de proyectos comparten las mismas líneas, las mismas personas y los mismos tipos de contrato. Una línea presupuestaria vinculada a un proyecto aporta su parte, y revisarla en el presupuesto revisa el coste del proyecto. Un proveedor pagado por una línea solo se cuenta una vez, y su tiempo puede valorarse a la tarifa diaria introducida en su línea presupuestaria. Esto es lo que distingue a Kadratis de las herramientas en las que el portafolio de proyectos y el presupuesto viven por separado.

**Quién ve qué.** Un derecho específico, **Costes del portafolio**, decide quién ve los importes y quién ve el coste diario de cada persona. Kad, el agente de IA, y el servidor MCP leen estos costes con los derechos del usuario conectado.

**Una primera versión, que se irá enriqueciendo.** Esta primera implementación ofrece lo esencial: la estimación, el real, la previsión de cierre, el presupuesto congelado y la desviación. Se enriquecerá en las próximas versiones.

Consulte la página [Proyectos](https://doc.kadratis.com/es/portfolio-projects/#costs) del manual.

## Dimensiones analíticas: los valores vinculados

![La página de un valor de la dimensión Servicio TI, con sus campos vinculados: el dominio TI y run o build.](/screenshots/blog/linked-values-2026-12-13.png)

En una línea presupuestaria, varios campos se deducen a menudo unos de otros: el servicio TI «Correo electrónico» pertenece siempre al dominio Puesto de trabajo y al run. Sin embargo, había que rellenar cada campo en cada línea, y nada comprobaba su coherencia.

**Una dimensión puede configurar campos vinculados.** En el panel Propiedades de una dimensión, **Campos vinculados** indica lo que completan sus valores: **Run o build**, u otra dimensión. Cada introducción actualiza entonces las demás: el servicio Correo electrónico fija el dominio TI «Puesto de trabajo» y el tipo «Run».

**Una introducción más rápida, menos errores.** Elija el servicio en una línea presupuestaria: el dominio TI y run o build se rellenan solos. Dos campos menos que completar por línea, y una única correspondencia mantenida en un mismo lugar para todo el presupuesto, en vez de una introducción repetida que acaba divergiendo. Nada se impone: los campos siguen siendo modificables, y en una línea existente, un cambio de valor propone **Actualizar** o **Dejar como está** cuando un campo ya completado no es conforme. La modificación en bloque, el archivo presupuestario y Kad siguen la misma regla.

**Las desviaciones se ven y se corrigen de una vez.** Una línea que se aparta de sus valores vinculados aparece en la columna **Por verificar**, cuenta en el mosaico **Calidad de datos** y lleva una marca junto al campo. **Alinear los valores vinculados** vuelve a poner de acuerdo las líneas seleccionadas, con una vista previa línea por línea. Kad prepara la misma alineación para su aprobación.

**Todas las dimensiones valen lo mismo.** La antigua dimensión por defecto pasa a ser una dimensión como las demás: se puede renombrar, eliminar o desactivar. Consecuencia: un archivo presupuestario exportado antes de esta versión se rechaza; exporte uno nuevo.

Consulte [Campos vinculados](https://doc.kadratis.com/es/analytics/#linked-fields) en la página Dimensiones analíticas y [Valores vinculados](https://doc.kadratis.com/es/budget-lines/#linked-values) en la página Líneas presupuestarias del manual.

## Grupos multiempresa: ¿quién usa qué?

![La pestaña Despliegues de una aplicación con dos producciones, cada una con sus empresas y sus servidores.](/screenshots/blog/deployments-per-company-2026-12-13.png)

En un grupo, una aplicación no siempre sirve a todas las filiales, y a veces funciona en varias instancias: una instalación del MES por empresa o por región, por ejemplo.

**Las empresas de una aplicación.** En las propiedades de una aplicación, elija las empresas que la usan, eventualmente sus departamentos, o **Todo el grupo**. El número de usuarios puede deducirse de la plantilla de esas empresas y departamentos. Las empresas se muestran y se filtran en la lista de aplicaciones, y pasan por la modificación en bloque, la importación y la exportación.

**Las empresas de una interfaz** siguen las de sus dos aplicaciones de origen y de destino (modo «**Automático**»), o se restringen a algunas. La lista de interfaces tiene una columna y un filtro **Empresas**, y el mapa de interfaces un filtro **Empresa**.

**Varios despliegues en un entorno.** Cada despliegue de aplicación tiene un nombre opcional, por ejemplo «Europa» o «Fábrica de Lyon», y permite precisar las empresas a las que afecta. Un despliegue sin empresa sirve a todas las de la aplicación. Un enlace de interfaz une despliegues que sirven a una empresa de la interfaz, y una interfaz se puede duplicar para una empresa. Los servidores muestran sus **Empresas atendidas**.

**Quitar una empresa sin sorpresas.** Antes de quitar una empresa de una aplicación, Kadratis lista las interfaces, los despliegues y los enlaces que dependen de ella. Es el primer paso hacia un informe que permitirá mostrar la cartografía completa de una empresa de un grupo; el inventario imprescindible cuando una filial sale del grupo, en un clic.

Kad lee, filtra y modifica estas empresas y estos despliegues, con su aprobación.

Consulte las páginas [Aplicaciones](https://doc.kadratis.com/es/applications/#deployments) e [Interfaces](https://doc.kadratis.com/es/interfaces/#companies-of-an-interface) del manual.

## Otras mejoras

- **Procesos de negocio.** Un proyecto lista los procesos a los que sirve en su pestaña **Relaciones**, y una solicitud convertida le transmite los suyos. La pestaña Relaciones de un proceso muestra las aplicaciones de sus subprocesos, y las solicitudes y proyectos que le afectan.
- **Números en su idioma.** Importes, cantidades y porcentajes siguen el idioma de su perfil en todas las pantallas e informes: «650.000» en español, «650,000» en inglés. Los ejes de los gráficos presupuestarios agrupan los miles, y su información emergente da el importe y la proporción.
- **Búsqueda por referencia.** Escribir el comienzo de una referencia (`CTR-1`, `COMP-`) encuentra las fichas en las listas y los selectores de empresas, departamentos, proveedores, contactos, contratos, proyectos, solicitudes, tareas y documentos. El filtro rápido de un plan de cuentas encuentra una cuenta por el comienzo de su número.
- **Colaboradores.** La página de un colaborador tiene una pestaña **Historial**.
- **Registro de auditoría.** Cada enlace enviado desde una ficha con **Enviar enlace** deja una entrada: quién, qué ficha, cuántos destinatarios. Las direcciones y el mensaje no se conservan.
- **Ventanas.** En una ventana más alta que la pantalla, el título y los botones permanecen visibles, y solo se desplaza el contenido.
- **Rechazos en su idioma.** Un nombre o una dirección ya en uso, una columna de importe errónea en el archivo presupuestario: los rechazos están traducidos.
- **Prueba.** El espacio de prueba se crea al hacer clic en **Activar mi espacio**: los filtros de seguridad de los servicios de correo, que abren los enlaces por adelantado, ya no consumen el token.

## Para las instalaciones on-premise

**Kadratis se instala en Kubernetes.** Un chart de Helm, en `infra/helm/kadratis/`, instala la API y la web detrás de un punto de entrada único. PostgreSQL, el almacenamiento de objetos y el correo siguen siendo suyos. El manual incorpora una página [Instalar en Kubernetes](https://doc.kadratis.com/es/on-premise/installation-kubernetes/), con el orden de la vuelta atrás y un dimensionamiento medido: dos procesos de API para unas cincuenta personas que trabajan al mismo tiempo. Antes de cada versión, una prueba de aceptación instala el chart, actualiza desde la versión anterior y vuelve atrás, en un clúster de prueba.

- **Dirección de los clientes.** El contenedor web transmite la dirección del cliente a la API: detrás de un punto de entrada único, cada cliente se cuenta y se registra con su propia dirección.
- **Arranque.** Una base de datos vacía ya no necesita sus extensiones creadas de antemano cuando el rol de la aplicación es su propietario, y una migración fallida muestra el detalle de PostgreSQL.
- **Zona horaria.** En un servidor fuera de UTC, los acumulados mensuales de tiempo, las reservas de la hoja de ruta y los vencimientos de las tareas de contrato ya no retroceden un día.
- **Limpieza.** `scripts/onprem/prune-images.sh` elimina las imágenes de las versiones anteriores.

## Actualizar

Si prepara su presupuesto en un archivo exportado antes de la actualización, su columna `analytics:default` ya no se reconoce: renómbrela con el código de la dimensión, que aparece en su campo **Código** (por ejemplo `analytics:cost_pool`), o exporte un archivo nuevo para obtenerlo.

En el servicio alojado, ya está en la 26.12.2. Para que sus equipos vean la pestaña Costes, deles el derecho **Costes del portafolio**: por defecto, solo lo tiene el rol Administrador.

Si aloja Kadratis, haga una copia de seguridad antes de la actualización: la migración elimina las antiguas tablas CAPEX, sin uso desde el presupuesto unificado, y volver atrás requerirá una restauración. Las migraciones se ejecutan automáticamente al arrancar. Lea la sección on-premise de las [notas de la versión](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2) y después siga el procedimiento de la [guía de operaciones](https://doc.kadratis.com/es/on-premise/operations/#procedimiento-de-actualizacion).

## Seguir las nuevas versiones

- **En GitHub**: siga el repositorio y elija «Releases» para recibir un aviso con cada versión.
- **En el blog**: suscríbase al [canal RSS](/es/blog/rss.xml).
- **En el sitio**: el [changelog](/es/changelog) lista todos los artículos de versión.

[Detalles técnicos y lista completa de cambios](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2)
