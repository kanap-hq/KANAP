---
title: "Kadratis 26.12.1: preparar el presupuesto sin sorpresas"
description: "Las versiones 26.11.10 y 26.12.1 siguen perfeccionando la gestión presupuestaria: cada línea se previsualiza antes de una operación en bloque, la introducción por cantidad y precio se controla por cuenta contable y los filtros de los informes integrados se amplían. ¡Y mucho más! Un recorrido por las novedades."
date: 2026-12-06
topic: release
features: [budget, ai]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: kadratis-26-12-1
---

Diciembre es el mes en que uno se prepara para el cambio de ejercicio presupuestario: retomar el real, copiar columnas, comprobar que cada línea está introducida como es debido. Las dos versiones publicadas desde la 26.11.9 hacen este trabajo más seguro y más fácil:

- Las operaciones presupuestarias muestran cada línea antes de escribir.
- Una cuenta puede exigir la introducción por cantidad y precio, y las líneas que se apartan de ella se señalan.
- Los informes presupuestarios y las listas filtran por varios valores a la vez.
- Un cambio en bloque pedido a Kad se puede previsualizar registro por registro antes de aprobarlo.
- Cada página de configuración guarda el historial de sus cambios.
- Una nueva página reúne todos los ajustes, y Kad también sabe guiarle para encontrarlos.

## Ver antes de actuar sobre el presupuesto

![Copiar columnas presupuestarias: la vista previa filtrada en «Por sustituir», la frase que resume el efecto y los totales por moneda.](/screenshots/blog/budget-copy-preview-2026-12-06.png)

Copiar el real del año en el presupuesto del año siguiente afecta a cientos de líneas de una vez. Hasta ahora, las opciones de vista previa eran poco ergonómicas.

**Ahora,** **Copiar columnas presupuestarias**, **Vaciar una columna presupuestaria** y **Copiar indicadores anuales** muestran la vista previa en cuanto se eligen las opciones. Una frase lo resume: cuántos importes y repartos se escribirán en qué columna y qué año, cuántos sustituirán un importe existente, cuántas líneas no se copiarán.

**Filtros para facilitar el control**: **Por copiar**, **Por sustituir**, **No copiadas**, **Con error** para la copia; **Por vaciar** y **Sin importe** para la puesta a cero. Los totales por moneda, al pie de la tabla, siguen el filtro. La vista previa se exporta, para releerla con calma o hacerla validar.

**Una confirmación útil.** Antes de actuar, la confirmación precisa las columnas y los años, el número de líneas afectadas y el número de importes sustituidos, y recuerda que la acción es irreversible.

Consulte la página [Configuración del presupuesto](https://doc.kadratis.com/es/budget-operations/) del manual.

## Cuentas introducidas por cantidad y precio

![La lista de líneas presupuestarias con la columna «Por verificar» visible, líneas marcadas «Cantidad y precio».](/screenshots/blog/budget-lines-to-check-2026-12-06.png)

Algunos gastos solo tienen sentido como cantidad y precio: días de consultoría a tarifa diaria, licencias a precio unitario. Una línea introducida como importe anual en una cuenta así no explica gran cosa; ahora se puede comprobar que esa introducción se hace correctamente.

**El ajuste está en la cuenta.** En el plan de cuentas, **Introducción por cantidad y precio** indica que las líneas de esa cuenta se esperan como cantidad y precio, con sus unidades: personas, días o unidades. Puesto en una cuenta de consolidación, vale para las cuentas que dependen de ella, salvo las que tienen su propio ajuste, y cada cuenta muestra de dónde le viene el suyo.

**Las desviaciones se señalan, nada se rechaza.** Una línea con una columna introducida como simple importe pasa a «por verificar»: un punto naranja en el año y la columna afectados, una columna **Por verificar** en la lista de líneas, un recuento en el mosaico **Calidad de datos** del panel. La misma columna señala también una línea cuya cuenta no pertenece al plan de cuentas de la sociedad que paga.

**En todas las vías de escritura.** La carga de un archivo presupuestario, la modificación en bloque, la copia de columnas y las vistas previas de Kad señalan las líneas que no respetan la regla, sin bloquear.

Consulte las páginas [Planes de cuentas](https://doc.kadratis.com/es/chart-of-accounts/) y [Líneas presupuestarias](https://doc.kadratis.com/es/budget-lines/) del manual.

## Filtrar por varios valores

![Un informe presupuestario filtrado por dos centros de coste y un valor de dimensión, con la lista de casillas abierta.](/screenshots/blog/report-multi-filter-2026-12-06.png)

Un informe presupuestario solo mostraba un centro de coste, una naturaleza run o build, un valor por dimensión. Comparar dos direcciones exigía dos informes.

**En los informes presupuestarios.** El centro de coste, run o build y cada dimensión analítica admiten ahora varios valores. Un centro marcado incluye sus subcentros. Una línea se retiene cuando corresponde a uno de los valores marcados de cada filtro. La exportación recuerda, con claridad, todos los valores marcados en su hoja de parámetros.

**En las listas y la cartera.** Las aplicaciones se filtran por sus proveedores, sus responsables y la residencia de los datos; las tareas por su prioridad, su fase, su responsable y su solicitante. La hoja de ruta, la planificación, los colaboradores y el informe de fin de soporte siguen. Los valores propuestos siguen siendo los que la persona tiene derecho a ver.

**Un solo campo en todas partes.** Cerrado, cabe en una línea con «+N»; abierto, lista casillas bajo una búsqueda. Los enlaces guardados antes de la versión siguen abriéndose.

Consulte la página [Informes](https://doc.kadratis.com/es/reports/) del manual.

## Kad: un cambio en bloque revisado registro por registro

![En Kad, la tarjeta de un cambio de responsable en cuatro aplicaciones, una casilla desmarcada y el recuento «3 conservadas de 4».](/screenshots/blog/kad-bulk-card-2026-12-06.png)

Desde la 26.11.9, Kad cambia un campo en toda una selección de aplicaciones o de líneas presupuestarias. Su tarjeta daba un recuento y una frase: se aprobaba sin ver los registros afectados.

**Ahora, la tarjeta lista cada registro.** «Pon a Nadia Lemaire como responsable de TI de las aplicaciones de la categoría Analytics»: la tarjeta muestra una línea por registro, con su referencia, su nombre y el valor antes y después. Los registros que ya tienen ese valor y los que usted no tiene derecho a modificar se cuentan aparte.

**Se excluye lo que no se quiere tocar.** Desmarcar un registro lo retira de la tarjeta, y el recuento sigue: «3 conservadas de 4». La aprobación solo escribe los registros conservados. Después, cada línea de la tarjeta dice **Modificada**, **No modificada** o **Excluida**.

**No se escribe nada que no se haya visto.** Si la selección cambió entre la tarjeta y la aprobación, por ejemplo porque otra persona modificó un registro, la aprobación se rechaza y no se escribe nada: se pide una nueva tarjeta a Kad.

Kad lee y cita ahora los valores de las listas por su nombre, como las pantallas, y lee los colaboradores de la cartera, como el servidor MCP.

Consulte [Modificar registros en bloque](https://doc.kadratis.com/es/ai-assistant/#changing-records-in-bulk) en la página de Kad del manual.

## El historial de cambios

![La página Monedas con el panel Historial abierto: las monedas permitidas modificadas, por quién, cuándo, antes y después.](/screenshots/blog/settings-history-2026-12-06.png)

Un tipo de cambio modificado, una congelación levantada, un rol ampliado: para saber quién lo había hecho, había que buscar en todo el registro de auditoría, accesible solo a los administradores.

**Un botón Historial en las páginas de configuración.** La mayoría de las páginas de configuración, de la organización, de los módulos y de la instalación, tienen un botón **Historial**: quién cambió qué, cuándo, con el valor antes y después. En una página que contiene una lista, cada entrada nombra la línea modificada.

**Un registro legible.** Los campos en su idioma, valores legibles, los registros vinculados por su referencia y su nombre. El detalle de una exportación indica su búsqueda, su orden y sus filtros.

**Las personas y los roles tienen su historial.** Identidad, roles y acceso a los datos de una persona; nombre y derechos de un rol. Se lee en pantalla, y a través de Kad y del servidor MCP para quien administra los usuarios con acceso a todos los datos.

**Los vínculos se ven por ambos lados.** Un vínculo creado o retirado entre dos registros aparece en el historial de uno y otro. El historial de una línea presupuestaria indica lo que cambió en sus líneas de cantidad y precio, y un cambio hecho por Kad solo escribe allí una entrada, como en pantalla.

Consulte las páginas [Registro de auditoría](https://doc.kadratis.com/es/audit-log/) e [Historial de los registros](https://doc.kadratis.com/es/record-history/) del manual.

## Encontrar un ajuste, y cambiarlo sin botón Guardar

![La página Toda la configuración, una búsqueda de «API key» y las páginas encontradas, en Mi cuenta y Administración, cada una con su ruta de menú.](/screenshots/blog/all-settings-search-2026-12-06.png)

Los ajustes están en varios niveles: la cuenta del usuario, el menú de cada módulo, la administración, la instalación. Nada decía dónde buscar.

**Una página Toda la configuración.** Se abre desde el menú de su cuenta y lista todas las páginas de configuración que usted puede abrir, ordenadas por Mi cuenta, por módulo, Administración e Instalación, cada una con su ruta de menú. Su búsqueda encuentra una página por su nombre o por el de sus ajustes principales.

**Kad sabe dónde se ajusta cada cosa.** «¿Dónde se cambia la moneda predeterminada?»: Kad responde con la ruta de menú y el enlace de la página, y dice si usted puede modificarla. Si no, nombra el derecho que falta y quién puede darlo. Los clientes MCP tienen la misma búsqueda.

**Tres palabras para tres alcances.** Administración para la organización, Configuración para un módulo, Mi cuenta para la persona: en los menús, las páginas, Kad y el manual. Los nombres de los módulos son más cortos en el menú superior.

**La configuración se guarda sola.** El guardado automático se aplica ahora en todas las páginas. Ya no hay botón Guardar. El encabezado de la página indica **Guardado** o **No guardado** a medida que se actúa.

**«Mi cuenta» tiene una pestaña Seguridad.** Allí se cambia la contraseña sin pasar por un correo, y los demás dispositivos se desconectan en quince minutos. Las personas con acceso al servidor MCP crean sus propias claves de API en **Aplicaciones conectadas**.

Consulte las páginas [Toda la configuración](https://doc.kadratis.com/es/all-settings/) y [Dónde se ajusta cada parámetro](https://doc.kadratis.com/es/settings-map/) del manual.

## Otras mejoras

- **Un derecho Organización.** La personalización, la autenticación y el registro de auditoría dependen de un derecho propio, dado a todos los roles Administrador y a los que administraban los usuarios. El rol incluido Lector de presupuesto sigue leyendo todas las líneas y todos los informes, pero ya no abre la configuración del presupuesto.
- **Personalización.** Un espacio sin logotipo propio muestra el de Kadratis, claro u oscuro según el modo. **Usar el nombre del espacio de trabajo** muestra el nombre en lugar de cualquier logotipo.
- **Integraciones.** GLPI, PRTG y Netbox tienen la misma tarjeta de conexión: un estado, **Probar** y **Guardar**, la última prueba con su fecha y su respuesta.
- **Selectores.** Las sociedades, los departamentos y los contratos de soporte muestran su referencia junto al nombre, y escribir una referencia en el selector encuentra el registro.
- **Primeros pasos.** La indicación de la etapa pasa a ser una línea bajo la barra superior y ya no tapa la página.
- **Introducción de datos.** Un nombre escrito con dos espacios, un tabulador o un espacio de no separación entre sus palabras es reconocido por las importaciones, los cambios en bloque y Kad. Una tarea que usted se asigna ya no le envía un correo.

## Para las instalaciones on-premise

Algunos ajustes de la instalación pasan a la pantalla, en **Administración > Instalación**, y se aplican sin reinicio. Un valor fijado en el archivo de configuración sigue teniendo prioridad y se muestra bloqueado.

- **Correo**: un servidor SMTP o una cuenta Resend, con un mensaje de prueba.
- **Seguridad**: la duración de la sesión, la vigencia de los enlaces de contraseña e invitación, la conservación de los eventos de conexión.
- **Fuentes externas**: las fuentes de vulnerabilidades y el catálogo de tecnologías, activados o no, y la prueba de la clave NVD.
- **Archivo de configuración**: en solo lectura, el valor que toma cada variable y su procedencia; los secretos solo aparecen como definidos o no.
- **Microsoft Entra ID**: la aplicación de Microsoft se configura y se prueba en la página Autenticación, y el inicio de sesión con Microsoft se activa sin reinicio. Un interruptor desactiva la sincronización diaria del directorio para un espacio.
- **Imágenes**: la imagen de la API puede pasar las migraciones como paso aparte, y `GET /health/ready` indica a un orquestador si una instancia puede recibir tráfico. La imagen web se ejecuta sin derechos de root. Una instalación con compose no cambia nada.

Recomendado: renombrar `AI_SETTINGS_ENCRYPTION_SECRET` a `SETTINGS_ENCRYPTION_SECRET` (el nombre antiguo sigue funcionando) y comparar su archivo de configuración con `infra/.env.onprem.example`, que ahora lista todas las variables con su valor predeterminado. El manual incorpora una [referencia de la configuración](https://doc.kadratis.com/es/on-premise/configuration-reference/).

## Actualizar

En el servicio alojado, no hay nada que hacer: ya está en la 26.12.1.

Si aloja Kadratis y sigue la rama estable, pase directamente a la 26.12.1. No se requiere ninguna acción, y las migraciones se ejecutan al arrancar. Lea antes la sección on-premise de las notas de las versiones [26.11.10](https://github.com/kanap-hq/KANAP/releases/tag/v26.11.10) y [26.12.1](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1). El procedimiento está en la [guía de operaciones](https://doc.kadratis.com/es/on-premise/operations/#procedimiento-de-actualizacion).

## Seguir las nuevas versiones

- **En GitHub**: siga el repositorio y elija «Releases» para recibir un aviso con cada versión.
- **En el blog**: suscríbase al [canal RSS](/es/blog/rss.xml).
- **En el sitio**: el [changelog](/es/changelog) lista todos los artículos de versión.

[Detalles técnicos y lista completa de cambios](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1)
