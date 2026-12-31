# Fuentes externas

La página Fuentes externas activa o desactiva las fuentes públicas que Kadratis lee: las vulnerabilidades publicadas, la lista CVE.org, las correcciones anunciadas por los editores, los paquetes de las distribuciones Linux y el catálogo de tecnologías. Indica cuándo se leyó cada una por última vez y contiene la clave de la NVD.

## Dónde encontrarlo

- Módulo: **Administración**
- Ruta: **Administración → Instalación → Fuentes externas**
- Ruta: `/admin/installation/feeds`
- Acceso: en una instalación local, el rol **Administrador** con acceso a todos los datos; en el servicio alojado, el administrador de la plataforma, en el host de la plataforma. Cualquier otra persona ve la página de acceso denegado.

En el servicio alojado, las fuentes sirven a todos los espacios de trabajo de la plataforma.

## Fuentes

Cada fuente tiene un interruptor. Un interruptor se guarda en cuanto lo cambia y se aplica al momento, sin reinicio: las páginas, columnas, el mosaico del panel de control, las notificaciones y las respuestas de Kad que dependen de él aparecen o desaparecen. Sus propios menús siguen de inmediato; los de las demás personas siguen la próxima vez que abran Kadratis o recarguen la página.

| Interruptor | Qué lee | Por defecto |
|-------------|---------|-------------|
| **Vulnerabilidades (NVD, CISA, EPSS, ENISA)** | Las vulnerabilidades que publica la NVD, cada 6 horas, para los productos CPE que nombran sus tecnologías, y para el kernel de Linux cuando un servidor tiene uno examinado. También las señales de explotación: el catálogo de la CISA de vulnerabilidades explotadas, la base europea de vulnerabilidades de la ENISA y las puntuaciones EPSS del día. Consulte [Vulnerabilidades](vulnerabilities.md). | Activado en la nube, desactivado en local |
| **Lista publicada de CVE (CVE.org)** | Las fichas que los editores escriben sobre sus propios productos, leídas con las vulnerabilidades. Disponible solo mientras las vulnerabilidades están activadas. | Sigue a las vulnerabilidades |
| **Correcciones anunciadas por los editores, de Kadratis (CC BY-SA 4.0)** | Las correcciones que los editores anuncian y que las bases públicas no siempre indican, para productos como Grafana, NGINX o Keycloak. Disponible solo mientras las vulnerabilidades están activadas. Consulte [Correcciones anunciadas por los editores](#vendor-fixes). | Sigue a las vulnerabilidades |
| **Paquetes Linux** | Las correcciones de las distribuciones Linux que usan sus servidores y contenedores, comparadas con sus paquetes. Disponible solo mientras las vulnerabilidades están activadas. Consulte [Paquetes Linux](#linux-packages). | Sigue a las vulnerabilidades |
| **Catálogo de tecnologías (endoflife.date)** | Las nuevas versiones y fechas de fin de soporte de los productos del catálogo de los que proceden sus tecnologías, cada día. Desactivado, cada versión de Kadratis trae su propio catálogo al arrancar. Consulte [Versiones del catálogo](technologies.md#versiones-del-catalogo). | Activado en la nube, desactivado en local |

Activar las vulnerabilidades o el catálogo de tecnologías inicia al momento la primera lectura. La página lo indica: la primera lectura puede tardar varios minutos, más para las vulnerabilidades con la lista CVE.org. Las correcciones anunciadas por los editores se leen en unos segundos.

En el servicio alojado, desactivar las vulnerabilidades pide primero una confirmación, porque sus páginas, columnas y alertas desaparecen de todos los espacios de trabajo. **Cancelar** o **Escape** las deja activadas. Los datos ya leídos se conservan.

### Paquetes Linux { #linux-packages }

**Paquetes Linux** se lee con las vulnerabilidades, en la nube y en local. Esta fuente tiene su propio interruptor, activado por defecto con las vulnerabilidades. Bajo el interruptor aparece una línea por distribución en cuanto un servidor cuyo inventario incluye sus paquetes, o un [contenedor](vulnerabilities.md#containers) de una aplicación, usa una distribución que Kadratis lee.

- **Qué lee**: los avisos de seguridad de Ubuntu, Debian, Red Hat, AlmaLinux, SUSE y Alpine y, para Ubuntu, Debian y Alpine, las listas de sus paquetes. Solo se leen las distribuciones de sus servidores y contenedores, una vez al día como máximo, y solo cuando el archivo ha cambiado. El archivo de Ubuntu se vuelve a leer de inmediato cuando un servidor ejecuta un tipo de kernel que ningún otro servidor tenía.
- **Cuando un archivo es incorrecto**: un archivo cortado, o que ya no nombra una versión de una distribución que usan sus servidores, nunca sustituye a la última lectura. La línea de la distribución lo indica en esta página. Un fallo en una versión deja las demás al día.
- **Qué se envía**: nada sobre sus servidores ni sus contenedores. Kadratis descarga enteros los archivos públicos y los compara con sus paquetes en su propio servidor.
- **Sin acceso a internet**: en una instalación local, `LINUX_PACKAGES_FEED_URL` indica una réplica o una carpeta donde usted copia los archivos (consulte [Paquetes Linux desde una réplica](on-premise/configuration.md#linux-packages-mirror)). Sin ella no se lee nada, y la ficha de cada servidor o aplicación dice que los paquetes no se examinan. Con una réplica o una carpeta, la fecha de la lectura es la de los archivos copiados. Cuando una réplica web no da esa fecha, la línea indica **Fecha de los archivos desconocida**: compruebe en la réplica que la copia es reciente.
- **Cuando la desactiva**: Kadratis ya no descarga nada de las distribuciones ni examina ningún paquete. En unos instantes, los paquetes por actualizar salen de las listas, y los servidores y contenedores afectados pasan a **Sin verificar**, con el motivo en su ficha. Las demás fuentes siguen comparando la versión de su sistema, lo que muestra pocas de sus vulnerabilidades. Cuando la reactiva, las actualizaciones vuelven al momento a partir de los archivos ya leídos, y después los archivos se leen de nuevo. Sus estados y sus notas se conservan. No sale ningún correo en ninguno de los dos casos. Un cambio en el archivo de configuración se aplica en la lectura siguiente.
- **Licencias**: cada línea nombra al editor de los datos y su licencia.

Consulte [Paquetes Linux](vulnerabilities.md#linux-packages) para el efecto en sus vulnerabilidades.

### Correcciones anunciadas por los editores { #vendor-fixes }

**Correcciones anunciadas por los editores, de Kadratis (CC BY-SA 4.0)** se lee cada 6 horas con las vulnerabilidades, en la nube y en local. Esta fuente tiene su propio interruptor, activado por defecto con las vulnerabilidades.

- **Qué lee**: un solo archivo público, publicado y firmado por Kadratis. Para un producto y una vulnerabilidad, el archivo dice en qué versiones la corrigió el editor, con la página y el pasaje de las notas de versión que lo anuncian.
- **Qué cubre**: solo algunos productos, cuyos editores anuncian sus correcciones en notas de versión o avisos de seguridad públicos, Cisco incluido. Un producto o una vulnerabilidad ausentes no dicen nada: su versión puede estar afectada o no.
- **Qué se envía**: nada sobre sus tecnologías. Kadratis descarga el archivo entero y después lo compara con sus versiones en su propio servidor.
- **De dónde viene**: `raw.githubusercontent.com`. En una instalación local, `KADRATIS_FEED_URL` indica una réplica (consulte [Configuración on-premise](on-premise/configuration.md#optional-vulnerabilities)).
- **Qué se rechaza**: un archivo dañado, mal firmado, más antiguo que el último leído o fechado más de un día en el futuro. Las correcciones ya leídas se conservan, y una línea da el motivo.
- **Cuando la desactiva**: Kadratis deja de descargar el archivo y retira las correcciones ya leídas. En unos instantes, las vulnerabilidades que solo encuentra esta fuente salen de las listas, y las demás siguen a la NVD y a CVE.org. Cuando la vuelve a activar, regresan con sus estados y sus notas. No se envía ningún correo en ninguno de los dos casos, ni por lo que los editores anunciaron entretanto. Un cambio en el archivo de configuración se aplica en la lectura siguiente.
- **Licencia**: cualquiera puede reutilizar el archivo con la licencia CC BY-SA 4.0, citando a Kadratis. Es público, en el repositorio de GitHub [kadratis-advisories](https://github.com/kanap-hq/kadratis-advisories).

Consulte [Cómo las encuentra Kadratis](vulnerabilities.md#como-las-encuentra-kanap) para el efecto en sus vulnerabilidades.

### Estado de las lecturas

Bajo cada interruptor, una línea da la fecha y la hora de la última lectura correcta, o **Aún no leído**. Cuando una fuente de vulnerabilidades lleva más de 3 días sin leerse (14 días para una distribución Linux), la línea se pone naranja e indica que estos datos son demasiado antiguos. Cuando una lectura posterior ha fallado, una segunda línea da su fecha y su causa. Mientras una lectura está en marcha, la línea indica **Lectura en curso…**. Las líneas se actualizan cada 30 segundos.

Las correcciones anunciadas por los editores tienen una línea más: la fecha y la hora en que se generó su archivo. Pasadas 24 horas, la línea se pone naranja e indica que ya no llegan correcciones nuevas: la publicación del archivo, o su réplica, se ha detenido. Las correcciones ya leídas siguen contando.

Cuando no se pudieron enviar correos sobre vulnerabilidades, una línea bajo el interruptor de las vulnerabilidades indica su número, por ejemplo «2 correos pendientes de envío». La línea siguiente da la fecha y la causa del último fallo, como un servidor de correo que rechaza la conexión. En el servicio alojado, el número abarca todos los espacios de trabajo activos. Kadratis lo intenta de nuevo en las lecturas siguientes, durante 7 días. Después, los correos se abandonan: la línea indica «Algunos correos sobre vulnerabilidades no se enviaron», y la causa sigue visible hasta el próximo envío correcto. Consulte [Notificaciones por correo electrónico](vulnerabilities.md#notificaciones-por-correo-electronico).

Cuando la tarea programada de una fuente está desactivada en [Tareas programadas](scheduled-tasks.md), una línea lo indica: solo se hacen las lecturas iniciadas a petición. La lista CVE.org, los paquetes Linux y las correcciones anunciadas por los editores no tienen tarea propia; los lee la tarea `vulnerability-feed`.

## Clave de la NVD

La clave de la NVD es opcional. Con ella, la NVD admite 50 solicitudes cada 30 segundos en lugar de 5, y la primera lectura termina antes. Solicítela gratis en el [sitio de la NVD](https://nvd.nist.gov/developers/request-an-api-key); llega por correo electrónico.

- **Probar** envía una solicitud a la NVD con la clave escrita, o con la clave guardada cuando el campo está vacío, y dice en una frase si la NVD acepta la clave, la rechaza o no responde.
- **Guardar** almacena la clave, cifrada. La página no vuelve a mostrarla: solo indica que hay una clave definida. **Reemplazar** y luego **Guardar** con el campo vacío la elimina.

Guardar una clave requiere el secreto de cifrado de la instalación (`SETTINGS_ENCRYPTION_SECRET`). Sin él, la tarjeta indica que la clave no se puede guardar.

## Parámetros del archivo de configuración

El archivo de configuración prevalece. Cuando define `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED`, `TECHNOLOGY_CATALOG_SYNC_ENABLED` o `NVD_API_KEY`, el interruptor o la tarjeta correspondiente muestra el valor del archivo, bloqueado, con **Definido en el archivo de configuración**. **Probar** sigue disponible para una clave del archivo. Para definir el valor en esta página, elimine la línea del archivo y reinicie Kadratis. Las variables se describen en [Configuración on-premise](on-premise/configuration.md#optional-vulnerabilities).

Las direcciones de las réplicas (`NVD_API_BASE_URL`, `CVE_LIST_EXPORT_URL`, `ENDOFLIFE_API_BASE_URL` y las demás) y la clave de los tipos de cambio siguen en el archivo de configuración.

## Direcciones salientes

Una fuente activada necesita HTTPS saliente, puerto 443, desde la API hacia estas direcciones, o hacia sus réplicas:

| Fuente | Direcciones |
|--------|-------------|
| Vulnerabilidades | `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com`, `euvdservices.enisa.europa.eu` |
| Lista CVE.org | `api.github.com`, `github.com`, `release-assets.githubusercontent.com` |
| Paquetes Linux | `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` |
| Correcciones anunciadas por los editores | `raw.githubusercontent.com` |
| Catálogo de tecnologías | `endoflife.date` |

Consulte [Reglas de cortafuegos](on-premise/configuration.md#reglas-de-cortafuegos) para la lista completa.

## Auditoría

Cada cambio queda registrado en el registro de auditoría, con los interruptores cambiados. Para la clave de la NVD, la entrada solo indica que hay una clave definida o reemplazada, nunca su valor.
