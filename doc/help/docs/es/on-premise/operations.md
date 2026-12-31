# Operaciones on-premise

Los comandos de esta página se ejecutan en el servidor de Kadratis, en `/opt/kanap` salvo que se indique otra cosa. Varios de ellos usan dos variables del shell. Defínalas una vez en su sesión de terminal, con sus valores:

```bash
KANAP_HOST=kanap.example.internal    # el nombre que escriben los usuarios para abrir Kadratis, sin https://
ADMIN_EMAIL=admin@example.internal   # el correo de una cuenta de administrador
```

Los comandos `curl` de esta página usan `-k`. Comprueban lo que responde Kadratis, así que también aceptan un certificado en el que el servidor no confía (autofirmado, o de una autoridad interna que no está instalada en el servidor).

## Procedimiento de actualización

Los pasos de esta sección son los de una instalación con Docker Compose. En Kubernetes, la actualización y la vuelta atrás pasan por Helm: consulte [Instalación en Kubernetes](installation-kubernetes.md#upgrade). El paso 1 vale para ambas.

Kadratis publica una nueva versión aproximadamente una vez al mes. La rama `stable` siempre apunta a la última versión publicada. Cada versión tiene una entrada en `CHANGELOG.md` en la raíz del repositorio. Una entrada que requiere algo de usted (un parámetro que cambiar, un paso que ejecutar) lleva "Action required" en su título.

**1. Lea el registro de cambios antes de descargar.** Obtenga el nuevo estado de `stable` con las etiquetas de versión y muestre solo las entradas que todavía no tiene. Lea primero las entradas marcadas "Action required" y haga lo que indican. Las mismas entradas están en la página de versiones (releases) del repositorio en GitHub.

```bash
cd /opt/kanap
git fetch --tags origin stable
git diff HEAD origin/stable -- CHANGELOG.md
```

Mantenga `--tags`. Un `git fetch` o un `git pull` que nombra una rama no trae las etiquetas de versión. Sin ellas, `git describe --tags` muestra una versión anterior seguida de un número de commits (por ejemplo `v26.10.8-254-gcec464031`), y `git checkout v<versión>` no encuentra las versiones más recientes. El mismo comando trae las etiquetas que faltan a una instalación actualizada sin él.

**2. Haga una copia de seguridad de la base de datos, los archivos y la configuración.** Ejecute los comandos de [Antes de una actualización](#antes-de-una-actualizacion). Escriben en un directorio propio, que la copia de seguridad diaria nunca toca. Las migraciones solo avanzan: esta copia es el camino de vuelta.

**3. Descargar y arrancar.**

```bash
cd /opt/kanap
git checkout stable
git pull origin stable
docker compose -f infra/compose.onprem.yml pull
docker compose -f infra/compose.onprem.yml up -d
# El contenedor de API anterior termina primero las solicitudes en curso, los correos en cola y
# sus trabajos en segundo plano en ejecución (hasta 20 s), y después se detiene en 30 s como
# máximo. Las migraciones se ejecutan cuando arranca el nuevo.
```

`infra/compose.onprem.yml` nombra las imágenes de la versión que tiene en el checkout. `pull` las descarga de `ghcr.io`, y `up -d` vuelve a crear los contenedores sobre ellas. Si compila las imágenes usted mismo (consulte [Compilar las imágenes usted mismo](installation.md#build-the-images-yourself)), ejecute los comandos `build` y `up -d` de esa sección en lugar de `pull` y `up -d`. A partir de esta versión, las imágenes se llaman `kadratis-*`. La actualización habitual las descarga: no hay nada más que hacer. Las versiones anteriores conservan sus imágenes `kanap-*`.

**Primera actualización a una versión con imágenes publicadas.** Las versiones hasta la 26.10.7 se compilaban en el servidor. El procedimiento anterior basta para pasar a una versión posterior. Cuando la nueva versión esté en marcha y supere las comprobaciones del paso 4, libere la caché de compilación y las imágenes antiguas. En un servidor que compiló Kadratis, suelen ocupar 20 GB o más, según cuántas compilaciones haya hecho. Añada `kanap-api-tools` a la segunda línea si había compilado la imagen de herramientas de mantenimiento.

```bash
docker builder prune -a
docker image rm infra-api infra-web
docker image prune
```

`docker builder prune -a` y `docker image prune` piden cada uno una confirmación: responda `y`. Sin `-a`, `docker builder prune` deja una parte de la caché de compilación. Mantenga este orden: `docker image rm` por sí solo no libera casi nada, y el espacio vuelve con `docker image prune`. El total que muestra Docker es mayor que lo que gana el disco, porque las imágenes comparten capas: compare `df -h /` antes y después. `docker image rm` solo elimina la etiqueta `latest`: si `docker images "infra-*"` muestra otras etiquetas, elimine cada una.

A partir de esa versión, las actualizaciones necesitan acceso saliente a `ghcr.io` en lugar de `registry.npmjs.org` y de los espejos de paquetes Alpine (consulte [Reglas de cortafuegos](configuration.md#outbound-installation-and-upgrades)).

**Desde un checkout de `main` anterior a la 26.10.1.** Una instalación montada antes de la primera versión sigue `main`. Para pasarla a las versiones publicadas:

1. Haga la copia de seguridad como en el paso 2.
2. Obtenga los cambios y cambie a la rama de las versiones publicadas. `git checkout stable` avanza desde cualquier commit de `main`.

    ```bash
    cd /opt/kanap
    git fetch origin
    git diff HEAD origin/stable -- CHANGELOG.md
    git checkout stable
    ```

3. Lea cada entrada del registro de cambios que muestra `git diff` y haga lo que piden las líneas «Action required». Compruebe en particular, en `.env`: `DEPLOYMENT_MODE` vale `single-tenant` (un valor no reconocido detiene la API al arrancar, consulte [Modo de despliegue](configuration.md#obligatorio-modo-de-despliegue)), y `APP_BASE_URL` está definido (consulte [Actualizar una instalación anterior a la versión 26.10.1](configuration.md#actualizar-una-instalacion-anterior-a-la-version-26101)). En el nginx del servidor, compruebe `client_max_body_size 80m` (consulte el [ejemplo de proxy inverso](installation.md#reverse-proxy-example-nginx)).
4. Ejecute `docker compose -f infra/compose.onprem.yml pull` y después `docker compose -f infra/compose.onprem.yml up -d`. Las migraciones de todas las versiones intermedias se ejecutan en el primer arranque. La que convierte los sistemas operativos de los servidores en tecnologías tarda más cuantos más servidores haya: la API muestra `starting` hasta que termina.
5. Compruebe la actualización como en el paso 4, prueba de humo incluida, y después libere la caché de compilación como se indica arriba.

Para un salto de varias versiones, pruébelo primero en una copia de la base de datos.

**Una versión concreta.** Para ejecutar una versión publicada distinta de la última, obtenga las etiquetas y cambie a una de ellas. El checkout queda desacoplado (detached). El `git checkout stable` del paso 3 lo devuelve a la rama en la siguiente actualización.

```bash
cd /opt/kanap
git fetch --tags
git checkout v26.10.9
docker compose -f infra/compose.onprem.yml pull
docker compose -f infra/compose.onprem.yml up -d
```

**Seguir `main`.** La rama `main` contiene todos los cambios integrados antes de que se publiquen como versión. Es posible seguirla, con imágenes que compila usted mismo (consulte [Compilar las imágenes usted mismo](installation.md#build-the-images-yourself)); las versiones publicadas son el camino recomendado.

**Qué versión se ejecuta.**

```bash
cd /opt/kanap
git describe --tags
docker compose -f infra/compose.onprem.yml images
curl -sSk -w '\n' "https://${KANAP_HOST}/api/config/public"
```

El primer comando muestra la versión del checkout. El segundo lista las imágenes de los contenedores, con su versión en la columna `TAG`. El tercero responde con un documento JSON cuyo campo `version` es la versión que indica la API.

Las imágenes publicadas llevan un registro firmado de su compilación: a partir de la etiqueta de la versión, por el propio workflow del repositorio de Kadratis. Con la CLI de GitHub, `gh attestation verify oci://ghcr.io/kanap-hq/kadratis-api:<version> -R kanap-hq/KANAP` lo comprueba.

**4. Compruebe la actualización.**

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
```

- `ps` muestra `api` y `web` como `healthy` al cabo de un minuto aproximadamente.
- El registro de la API muestra las migraciones (`[entrypoint] Migrations complete (N executed).`), la versión (`[VERSION] Kadratis <versión>`) y después el arranque de la API (`Nest application successfully started`). Lea también las demás líneas de arranque: [Configuración](configuration.md#que-muestra-el-registro-de-la-api-al-arrancar) explica cada una. El filtro conserva unas 20 líneas por arranque. El registro abarca cada arranque del contenedor desde la actualización: tras un reinicio, las mismas líneas aparecen otra vez.
- La dirección de estado responde `{"status":"ok","text_processing":"ready"}` (consulte [Monitorización](#monitorizacion)).

**Acceso a los datos por ámbito.** Tras actualizar a una versión con [acceso a los datos](../data-access.md), todos siguen trabajando con todos los datos. Para limitar a algunas personas a una parte del presupuesto y de los contratos, ejecute una vez el paso opcional del [acceso a los datos por ámbito](installation.md#optional-data-scoped-access) y reinicie la API. El paso se hace una vez por servidor PostgreSQL: las actualizaciones siguientes no requieren nada más, porque la API define los permisos del rol en cada arranque.

Después ejecute la prueba de humo. Comprueba la base de datos, el inicio de sesión, las listas principales y las exportaciones a través de la API pública. El servidor no tiene Node.js, así que la prueba se ejecuta en un contenedor. La primera ejecución en un servidor descarga la imagen `node:24-alpine` de Docker Hub (unos 65 MB, unos 240 MB en disco) y la conserva: ejecute la prueba una vez mientras el acceso saliente esté abierto (consulte [Reglas de cortafuegos](configuration.md#outbound-installation-and-upgrades)). Cuando se le pida, escriba la contraseña actual de la cuenta `ADMIN_EMAIL`; no se muestra nada mientras escribe. El `ADMIN_PASSWORD` de `.env` solo se lee en el primer arranque, así que puede que ya no sea el correcto. Mantenga `-e KANAP_INSECURE_TLS=1` cuando el certificado es autofirmado (el contenedor no confía en él); quítelo con un certificado de una autoridad pública. Con un certificado de su autoridad interna, manténgalo, o sustitúyalo por `-v /opt/kanap/infra/certs:/certs:ro -e NODE_EXTRA_CA_CERTS=/certs/company-ca.pem` para que el contenedor verifique el certificado con el archivo de la autoridad en `/opt/kanap/infra/certs/` (consulte [Certificados de una autoridad interna](configuration.md#opcional-certificados-de-una-autoridad-interna)). No añada `-e KANAP_WRITE=1` en una instalación de producción: esa opción crea una tarea temporal con un adjunto para comprobar el almacenamiento, lo que solo conviene a una instalación nueva.

```bash
read -rsp 'Administrator password: ' KANAP_PASSWORD; echo; export KANAP_PASSWORD
docker run --rm --network host \
  -e KANAP_URL="https://${KANAP_HOST}" -e KANAP_EMAIL="${ADMIN_EMAIL}" -e KANAP_PASSWORD \
  -e KANAP_INSECURE_TLS=1 \
  -v /opt/kanap/scripts/smoke:/smoke:ro node:24-alpine node /smoke/recette.mjs
unset KANAP_PASSWORD
```

La última línea de la salida dice `0 failed`. Con `KANAP_INSECURE_TLS=1`, dos advertencias TLS al principio de la salida son normales: la del propio script y la advertencia de Node.js sobre `NODE_TLS_REJECT_UNAUTHORIZED`.

**Elimine las imágenes de versiones anteriores.** Cada actualización descarga imágenes nuevas y deja en el disco las de las versiones anteriores, unos 1,4 GB por versión (2,8 GB con la imagen de las herramientas de mantenimiento). `docker images "ghcr.io/kanap-hq/*"` las lista, con el espacio que ocupan. El script `scripts/onprem/prune-images.sh` conserva la versión en servicio y la anterior, para una vuelta atrás, y elimina las más antiguas (las imágenes `kadratis-*`, y las imágenes `kanap-*` de las versiones hasta la 26.11.3). También conserva una versión más reciente descargada y todavía no arrancada. Sin `--yes`, solo lista lo que eliminaría:

```bash
cd /opt/kanap
bash scripts/onprem/prune-images.sh
bash scripts/onprem/prune-images.sh --yes
```

La primera línea indica `Kept: version <version> and later.` Ejecute el script cuando la nueva versión funcione y pase las comprobaciones anteriores. Las imágenes que compiló usted mismo se quedan. Volver atrás a una versión cuyas imágenes eliminó las descarga de nuevo (paso 2 de la vuelta atrás, más abajo).

**Vuelta atrás.** Las migraciones solo avanzan, así que volver atrás consiste en restaurar la copia de seguridad hecha antes de la actualización, con la versión anterior. Con Docker Compose (en Kubernetes, consulte [Volver atrás](installation-kubernetes.md#roll-back)):

1. Detenga Kadratis: `cd /opt/kanap` y después `docker compose -f infra/compose.onprem.yml down`. Una vuelta atrás suele empezar en una terminal nueva, fuera de `/opt/kanap`.
2. Cambie a la versión anterior y descargue sus imágenes. Necesita el acceso saliente de una actualización: si lo cerró después de la actualización, ábralo primero (consulte [Reglas de cortafuegos](configuration.md#outbound-installation-and-upgrades)). Ejecute `git checkout v<previous version>` (por ejemplo `git checkout v26.10.9`) y luego `docker compose -f infra/compose.onprem.yml pull`. Una versión hasta la 26.10.7 no tiene imágenes publicadas: compílela como explica la guía de esa versión.
3. Restaure la base de datos y los archivos desde el directorio `before-upgrade-...` de esa actualización: elija la copia de seguridad y ejecute los pasos 1 a 3 de [Restauración](#restauracion) en la misma terminal. Si cambió `.env` para la nueva versión, compárelo con la copia del directorio `config` de la copia de seguridad. Este comando compara los nombres de los parámetros de los dos archivos sin mostrar sus valores:

    ```bash
    diff <(cut -d= -f1 /opt/kanap/.env | sort) <(sudo cut -d= -f1 "$BACKUP/config/.env" | sort)
    ```

    Solo lista los nombres que difieren. Para comparar los valores, abra los dos archivos.
4. Arranque Kadratis: `docker compose -f infra/compose.onprem.yml up -d --wait`.
5. Compruébelo como en el paso 4 anterior (**Compruebe la actualización**). Sus comandos usan `KANAP_HOST` y `ADMIN_EMAIL` del principio de esta página: en una terminal nueva, defínalos primero. La base de datos restaurada contiene las cuentas y contraseñas del momento de la copia: una contraseña cambiada desde entonces vuelve a su valor anterior. Por eso la prueba de humo necesita la contraseña que era válida cuando se hizo la copia.

Cambie a la versión anterior antes de arrancar Kadratis: un arranque con la versión más reciente volvería a ejecutar sus migraciones sobre la base de datos restaurada.

Tras una vuelta atrás, permanezca en la etiqueta de la versión a la que volvió. El `git checkout stable` del procedimiento de actualización (su paso 3) devuelve el checkout a la rama en la siguiente actualización. El checkout (`git describe --tags`) y la API en ejecución (`/api/config/public`, consulte [Qué versión se ejecuta](#procedimiento-de-actualizacion)) deben mostrar la misma versión. Si difieren, los siguientes `pull` y `up -d` cambian la versión en ejecución.

### Actualizar con un paso de migración propio

El procedimiento anterior no cambia: el contenedor de la API ejecuta las migraciones al arrancar. El chart de Kubernetes las ejecuta en un contenedor del pod de la API, antes de la API: su actualización está en [Instalación en Kubernetes](installation-kubernetes.md#upgrade). Cuando ejecute las imágenes con un orquestador propio y las migraciones como un paso propio (consulte [Ejecutar las imágenes usted mismo](configuration.md#running-the-images-yourself)), una actualización sigue este orden:

1. Haga una copia de seguridad, como en el paso 2.
2. Detenga la API de la versión en ejecución: reduzca sus instancias a cero. Las migraciones de una versión pueden eliminar lo que lee la versión anterior (una columna, una tabla), así que la versión anterior no debe servir sobre el nuevo esquema. Es la misma interrupción que en la actualización con compose, donde el contenedor de la API anterior se detiene antes de que el nuevo migre.
3. Ejecute el paso de migración con la imagen de la nueva versión: `node scripts/migrate-and-start.js --migrate-only`, con la misma `DATABASE_URL` que la API y sin `SKIP_MIGRATIONS`. Espere a que termine con `0`. Con `1`, su registro indica la causa, y ninguna de las migraciones de esta ejecución está aplicada: corrija la causa y vuelva a ejecutar el paso, o vuelva a iniciar la versión anterior.
4. Inicie la API de la nueva versión con `SKIP_MIGRATIONS=true`, y los contenedores web de la nueva versión. Cada instancia de la API recibe tráfico en cuanto `/health/ready` responde `200`.

Una instancia de la API de la nueva versión que arranque antes de que termine el paso 3 responde `503` en `/health/ready` y no recibe tráfico hasta que se hayan ejecutado las migraciones, y después lo recibe sin reinicio. Dos pasos de migración iniciados a la vez, o un paso de migración y una API sin `SKIP_MIGRATIONS`, se turnan: el que espera lo indica en su registro (`Another instance holds the migration lock, waiting...`), y el último no aplica nada.

## Soporte de versiones

Kadratis es una solución que evoluciona rápidamente. Las versiones se publican aproximadamente una vez al mes, y recomendamos actualizar al menos una vez al mes.
Para los clientes con soporte, puede pedirse una actualización a la última versión antes de atender una solicitud de soporte.

## Copia de seguridad y restauración

Haga copia de seguridad de tres cosas: la base de datos, los archivos del almacenamiento y la configuración. Los comandos siguientes corresponden al [ejemplo de instalación](installation-example.md): PostgreSQL y RustFS en el servidor. Con un servicio PostgreSQL gestionado o un proveedor S3, use las instantáneas, el versionado o la replicación que ofrecen, y haga igualmente copia de seguridad de la configuración.

**Prepare el directorio de copias de seguridad** (una vez). Contiene datos personales y secretos: solo `root` y `postgres` pueden leerlo. `postgres` escribe los volcados de la base de datos en `db/` y no puede cambiar nada más: las copias que hace `root` nunca pasan por una ruta que `postgres` controle.

```bash
sudo install -d -o root -g postgres -m 0710 /var/backups/kanap
sudo install -d -o postgres -g postgres -m 0700 /var/backups/kanap/db
sudo install -d -m 0700 /var/backups/kanap/files /var/backups/kanap/config
```

**Un servidor preparado con una versión anterior de esta página** tiene un `/var/backups/kanap` que pertenece a `postgres`, con los volcados en su raíz. `postgres` podría entonces sustituir `files` o `config` por un enlace que `root` seguiría. Entregue el directorio a `root`, mueva los volcados a `db/` y vuelva a escribir el archivo cron (más abajo):

```bash
sudo chown root:postgres /var/backups/kanap
sudo chmod 0710 /var/backups/kanap
sudo find /var/backups/kanap -mindepth 1 -maxdepth 1 -type d -name 'before-upgrade-*' -exec chown root:postgres {} + -exec chmod 0710 {} +
sudo install -d -o postgres -g postgres -m 0700 /var/backups/kanap/db
sudo find /var/backups/kanap -maxdepth 1 -type f -name 'db-*.dump' -exec mv -t /var/backups/kanap/db/ {} +
```

**Base de datos.** `pg_dump -Fc` escribe un volcado comprimido que `pg_restore` puede leer.

```bash
sudo -u postgres pg_dump -Fc -f /var/backups/kanap/db/db-$(date +%F).dump kanap
sudo -u postgres pg_restore --list /var/backups/kanap/db/db-$(date +%F).dump | head -5
```

**Archivos.** La herramienta `rc` del ejemplo de instalación copia el bucket en un directorio. Usa el alias `kanapstore` que la instalación definió en la configuración de root. La copia refleja el bucket: los archivos eliminados en Kadratis desaparecen de ella en la siguiente ejecución. La copia se hace a través de la interfaz S3 del almacenamiento, así que contiene los archivos sin cifrar. Proteja el directorio en consecuencia.

```bash
sudo rc mirror --overwrite --remove kanapstore/kanap-files /var/backups/kanap/files
```

Para cualquier otro almacenamiento S3, `rclone` hace el mismo trabajo (`sudo apt-get install -y rclone`). Sustituya los valores de ejemplo por los de su almacenamiento. `sudo` solo transmite las variables que nombra `KEEP`, y escribe sus valores en el registro del sistema. Por eso las dos claves se escriben dentro del shell de `sudo`, cuando se le pidan (el `AWS_ACCESS_KEY_ID` y el `AWS_SECRET_ACCESS_KEY` de `.env`). `rclone check` compara después la copia con el bucket:

```bash
export RCLONE_S3_PROVIDER=Other
export RCLONE_S3_ENDPOINT='https://s3.example.com'   # S3_ENDPOINT de .env, tal como lo alcanza el servidor
export RCLONE_S3_REGION='us-east-1'                   # S3_REGION de .env
export RCLONE_S3_FORCE_PATH_STYLE=true                # S3_FORCE_PATH_STYLE de .env
export BUCKET=kanap-files                             # S3_BUCKET de .env
export DEST=/var/backups/kanap/files
KEEP=RCLONE_S3_PROVIDER,RCLONE_S3_ENDPOINT,RCLONE_S3_REGION,RCLONE_S3_FORCE_PATH_STYLE,BUCKET,DEST
sudo --preserve-env="$KEEP" bash -c '
  read -rp "Access key: " RCLONE_S3_ACCESS_KEY_ID
  read -rsp "Secret key: " RCLONE_S3_SECRET_ACCESS_KEY; echo
  export RCLONE_S3_ACCESS_KEY_ID RCLONE_S3_SECRET_ACCESS_KEY
  rclone sync ":s3:${BUCKET}" "$DEST" && rclone check ":s3:${BUCKET}" "$DEST"'
```

`rclone check` termina con `0 differences found`. rclone también puede mostrar `Config file "/root/.config/rclone/rclone.conf" not found - using defaults`: las variables sustituyen ese archivo. Use `RCLONE_S3_PROVIDER=AWS` para AWS S3. Para RustFS en el servidor, el endpoint es `http://172.17.0.1:9000`: `host.docker.internal` solo existe dentro de los contenedores.

**Configuración.** Guarde una copia de `/opt/kanap/.env` y de `/etc/default/rustfs`. El primero contiene todos los secretos de la instalación, incluido `SETTINGS_ENCRYPTION_SECRET` (o su nombre anterior `AI_SETTINGS_ENCRYPTION_SECRET`) cuando lo usa. El segundo contiene la clave de cifrado de RustFS: los archivos cifrados con ella no pueden leerse sin ella. Guarde también el archivo del sitio nginx (`/etc/nginx/sites-available/kanap`) y los archivos del certificado.

```bash
sudo cp -p /opt/kanap/.env /etc/default/rustfs /var/backups/kanap/config/
```

**Cada día, con 30 días de historial.** Este archivo cron ejecuta las tres copias de seguridad por la noche y elimina los volcados de la base de datos de más de 30 días. Escribe un volcado al día; la copia de los archivos y la de la configuración conservan el último estado.

```bash
sudo tee /etc/cron.d/kanap-backup >/dev/null <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 2 * * * postgres pg_dump -Fc -f /var/backups/kanap/db/db-$(date +\%F).dump kanap
30 2 * * * root rc mirror --overwrite --remove kanapstore/kanap-files /var/backups/kanap/files
45 2 * * * root cp -p /opt/kanap/.env /etc/default/rustfs /var/backups/kanap/config/
0 3 * * * postgres find /var/backups/kanap/db -maxdepth 1 -name 'db-*.dump' -mtime +30 -delete
EOF
```

**Copie la copia de seguridad fuera del servidor.** Una copia en el mismo disco no sobrevive a la pérdida del servidor. La [copia de seguridad nocturna cifrada](#copia-de-seguridad-nocturna-cifrada-en-un-bucket-s3) descrita más abajo envía cada noche la base de datos, los archivos y la configuración a un bucket S3. Con otra herramienta, copie `/var/backups/kanap` a otra máquina cada día, por ejemplo con `rsync -a /var/backups/kanap/ <user>@<backup host>:<directory>/` desde un trabajo programado. La copia contiene secretos y datos personales: proteja su destino.

**Pruebe una restauración cada pocos meses**, en un servidor de reserva, para saber que las copias de seguridad funcionan antes de necesitarlas.

### Copia de seguridad nocturna cifrada en un bucket S3

El script `infra/backup/kadratis-backup` se ejecuta cada noche y guarda tres objetos en una carpeta con la fecha y la hora (UTC) como nombre: `database.dump.age` (la base de datos, tal como la escribe `pg_dump -Fc`), `attachments.tar.age` (todos los archivos del almacenamiento) y `config.tar.age` (los archivos de configuración). `age` los cifra para su clave pública antes de que salgan del servidor. Con el usuario de escritura descrito más abajo, el servidor sube y lista, y no puede leer ni borrar lo que ha guardado. Cada noche vuelve a subir todos los archivos del almacenamiento.

**Prepare el bucket.** Use un servicio S3 de un proveedor distinto del que aloja su servidor:

- Un bucket solo para esta copia, con el control de versiones y el bloqueo de objetos activados, en modo de cumplimiento, con una retención por defecto igual al número de días que quiera conservar (30, por ejemplo). En modo de cumplimiento nadie puede borrar un objeto ni acortar su retención antes de su fecha, ni siquiera el propietario del bucket.
- Una regla de ciclo de vida que borre los objetos y sus versiones anteriores cuando termine la retención (por ejemplo, a los 31 días) y que cancele las subidas en varias partes que quedaron sin terminar (una noche detenida durante su subida deja partes que se facturan).
- Un usuario de escritura para el servidor, limitado a este bucket, solo con estas acciones: `s3:PutObject`, `s3:ListBucket` y `s3:AbortMultipartUpload`. `s3:PutObject` cubre también las subidas en varias partes, que usan los objetos grandes.
- Un usuario de lectura para las restauraciones, limitado a este bucket: `s3:GetObject`, `s3:GetObjectVersion` (en los proveedores que tienen esta acción), `s3:GetObjectRetention`, `s3:ListBucket` y `s3:ListBucketVersions`.

Este usuario de escritura basta con el `rclone` de la distribución. `rclone` anterior a 1.61 (Ubuntu 24.04 incluye la 1.60) añade un encabezado de ACL a cada subida, y una política que además niega al usuario de escritura las escrituras de ACL rechaza esas subidas. En ese caso, instale `rclone` 1.61 o posterior ([instalación de rclone](https://rclone.org/install/)), o no niegue las escrituras de ACL.

Anote el punto de acceso (con `https://`), la región y el nombre del bucket. Solo las claves del usuario de escritura van al servidor. Las claves del propietario del bucket y del usuario de lectura se quedan fuera de él.

**Cree la clave de cifrado** en una máquina distinta del servidor, con `age` instalado:

```bash
age-keygen -o kadratis-backup-key.txt
```

El comando muestra `Public key: age1...`: el servidor necesita esta clave pública. El archivo contiene la clave privada. Se queda fuera del servidor, salvo durante una [restauración](#restauracion), y lo abandona después. Sin ella no se puede leer ninguna copia: guarde dos ejemplares en dos lugares seguros distintos. `age-keygen -y kadratis-backup-key.txt` vuelve a mostrar la clave pública.

**Instale el script** en el servidor:

```bash
sudo apt-get install -y rclone age
cd /opt/kanap
sudo install -m 0755 -o root -g root infra/backup/kadratis-backup /usr/local/sbin/kadratis-backup
sudo install -m 0644 -o root -g root infra/backup/kadratis-backup.service infra/backup/kadratis-backup.timer /etc/systemd/system/
sudo install -m 0600 -o root -g root infra/backup/kadratis-backup.env.example /etc/kadratis-backup.env
sudo nano /etc/kadratis-backup.env
sudo systemctl daemon-reload
```

Cada ajuste de `/etc/kadratis-backup.env` lleva un comentario. Para el [ejemplo de instalación](installation-example.md):

- `BACKUP_AGE_RECIPIENTS`: la clave pública `age1...`.
- `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION` y `BACKUP_S3_BUCKET`: los del bucket. `BACKUP_S3_ACCESS_KEY_ID` y `BACKUP_S3_SECRET_ACCESS_KEY`: las claves del usuario de escritura. `BACKUP_S3_PREFIX` nombra la carpeta dentro del bucket (`kadratis` por defecto).
- `BACKUP_DB_NAME=kanap`.
- `ATTACHMENTS_S3_ENDPOINT=http://172.17.0.1:9000`. `ATTACHMENTS_S3_REGION`, `ATTACHMENTS_S3_BUCKET`, `ATTACHMENTS_S3_ACCESS_KEY_ID` y `ATTACHMENTS_S3_SECRET_ACCESS_KEY`: los valores `S3_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY` de `/opt/kanap/.env`.
- `BACKUP_CONFIG_FILES` lista `/opt/kanap/.env` y `/etc/default/rustfs`. Añada el archivo del sitio nginx y los archivos de certificado, separados por espacios, para guardarlos también. Una ruta que es un enlace se archiva con el contenido al que apunta (los certificados de `/etc/letsencrypt/live/`, por ejemplo).

La última parte del archivo comprueba las copias de servidor de Hetzner Cloud: déjela vacía, salvo si su servidor funciona allí con sus copias activadas. Esa comprobación necesita `jq` (`sudo apt-get install -y jq`). El script se niega a ejecutarse si otros usuarios pueden leer el archivo, si contiene una clave privada (`AGE-SECRET-KEY-...`) o un ajuste que no conoce.

**Después de una actualización**, compruebe que las copias instaladas coinciden con la nueva versión:

```bash
cd /opt/kanap
cmp infra/backup/kadratis-backup /usr/local/sbin/kadratis-backup
cmp infra/backup/kadratis-backup.service /etc/systemd/system/kadratis-backup.service
cmp infra/backup/kadratis-backup.timer /etc/systemd/system/kadratis-backup.timer
```

Si no hay salida, coinciden. Una línea como `... differ: byte 1201, line 40` nombra un archivo que la actualización ha cambiado: vuelva a ejecutar su línea `install` y después `sudo systemctl daemon-reload`. El registro de cambios nombra cualquier ajuste nuevo.

**Lance la primera noche a mano.** El primer comando termina cuando acaba la noche:

```bash
sudo systemctl start kadratis-backup.service
sudo journalctl -u kadratis-backup.service -o cat --since -10min
```

El registro muestra los pasos y después `stored and listed`:

```
kadratis-backup: backup 2026-11-14T092950Z started
kadratis-backup: database: 2.4MB encrypted in 0 s
kadratis-backup: attachments: 303 files, 301MB copied, 301MB encrypted in 2 s
kadratis-backup: configuration: 2 paths, 11KB encrypted
kadratis-backup: upload: 3 objects in 26 s
kadratis-backup: backup 2026-11-14T092950Z stored and listed in 28 s
```

Dos líneas `pam_unix` sobre el usuario `postgres` acompañan el paso de la base de datos: son normales.

**Active el temporizador.**

```bash
sudo systemctl enable --now kadratis-backup.timer
systemctl list-timers kadratis-backup.timer
```

La lista muestra la próxima ejecución. La copia empieza cada noche a las 02:00, hora del servidor, más hasta 20 minutos. Una noche perdida mientras el servidor estaba apagado se ejecuta cuando vuelve a arrancar.

**Monitorización (opcional).** Ponga en `BACKUP_SUCCESS_URL` la dirección de un servicio de monitorización que avise cuando no llega una llamada esperada. El script la llama cuando la noche está guardada y listada. Una noche fallida no llama a nada.

**Compruebe la copia desde otra máquina**, la que guarda la clave privada, con `rclone` y `age` instalados. Defina las claves de lectura una vez por terminal: los valores son los de su bucket, y las claves del usuario de lectura se escriben en las solicitudes.

```bash
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_BACKUP_TYPE=s3 RCLONE_CONFIG_BACKUP_PROVIDER=Other
export RCLONE_CONFIG_BACKUP_ENDPOINT='https://s3.example.com'   # BACKUP_S3_ENDPOINT
export RCLONE_CONFIG_BACKUP_REGION='us-east-1'                  # BACKUP_S3_REGION
export RCLONE_CONFIG_BACKUP_FORCE_PATH_STYLE=true
BUCKET=example-backup-bucket                                    # BACKUP_S3_BUCKET
PREFIX=kadratis                                                 # BACKUP_S3_PREFIX
read -rp 'Read access key: ' RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID
read -rsp 'Read secret key: ' RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY; echo
export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY
rclone lsf --dirs-only "backup:$BUCKET/$PREFIX/"
```

El último comando lista una carpeta por noche. Una noche completa contiene tres objetos, y `config.tar.age` se sube el último: una noche detenida durante su subida deja una carpeta con uno o dos objetos. Elija una noche con sus tres objetos y luego liste sus tres objetos, muestre su bloqueo y descifre el inicio de la base de datos:

```bash
NIGHT=2026-11-14T092950Z   # a folder of the list, without the final /
rclone lsf --format sp "backup:$BUCKET/$PREFIX/$NIGHT/"
for f in database.dump.age attachments.tar.age config.tar.age; do
  printf 'user = "%s:%s"\n' "$RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID" "$RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY" \
    | curl -sS -K - -I --aws-sigv4 "aws:amz:${RCLONE_CONFIG_BACKUP_REGION}:s3" \
      "${RCLONE_CONFIG_BACKUP_ENDPOINT}/${BUCKET}/${PREFIX}/${NIGHT}/${f}" | grep -i '^x-amz-object-lock'
done
rclone cat "backup:$BUCKET/$PREFIX/$NIGHT/database.dump.age" | age -d -i kadratis-backup-key.txt | head -c 5; echo
```

La lista muestra el tamaño y el nombre de los tres objetos. Cada objeto muestra `x-amz-object-lock-mode: COMPLIANCE` y la fecha hasta la que está bloqueado. La última línea muestra `PGDMP`, el inicio de un volcado de base de datos.

**Límites.**

- Volumen: cada noche sube todos los archivos del almacenamiento. El bucket guarda una copia completa por cada día de retención. Durante la noche, el servidor necesita espacio libre para el doble del tamaño de los archivos, y la duración de la subida crece con ese tamaño.
- El script guarda una copia de los archivos en `/var/lib/kadratis-backup/files`, sin cifrar, como la copia de archivos de la copia local. Crea `/var/lib/kadratis-backup` en modo 700 y rechaza un directorio de trabajo que sea un enlace, pertenezca a otra cuenta o puedan escribir otros usuarios.
- La copia local sigue al bucket del almacenamiento, hasta no contener ningún archivo: un bucket vaciado a propósito da una noche con `attachments: 0 files`. Un bucket que no se puede leer (nombre, claves o dirección erróneos) detiene la noche en el paso `attachments` sin borrar nada de la copia local.
- Una subida rechazada por el bucket detiene la noche en el paso `upload`. Con `rclone` anterior a 1.61 y una política que niega las escrituras de ACL, el registro indica `ERROR : database.dump.age: Failed to copy: AccessDenied: Access Denied.` (vea «Prepare el bucket» en [Copia de seguridad nocturna cifrada en un bucket S3](#copia-de-seguridad-nocturna-cifrada-en-un-bucket-s3)).
- Una noche fallida termina con el código de salida 1, la línea `backup FAILED during step '...'` en el registro, `failed` en `systemctl status kadratis-backup.service` y ninguna llamada a `BACKUP_SUCCESS_URL`.

### Antes de una actualización

Antes de cada actualización, haga una copia de seguridad completa en un directorio propio con fecha, por ejemplo `/var/backups/kanap/before-upgrade-20261009-1400/`. Contiene `db/db.dump`, `files/` y `config/`. La copia de seguridad diaria escribe otros nombres, así que nunca la sobrescribe. En un servidor donde `/var/backups/kanap` aún no existe, [prepare primero el directorio de copias de seguridad](#copia-de-seguridad-y-restauracion).

```bash
B=/var/backups/kanap/before-upgrade-$(date +%Y%m%d-%H%M)
sudo install -d -o root -g postgres -m 0710 "$B"
sudo install -d -o postgres -g postgres -m 0700 "$B/db"
sudo install -d -m 0700 "$B/files" "$B/config"
sudo -u postgres pg_dump -Fc -f "$B/db/db.dump" kanap
sudo -u postgres pg_restore --list "$B/db/db.dump" | head -5
sudo rc mirror --overwrite --remove kanapstore/kanap-files "$B/files"
sudo cp -p /opt/kanap/.env /etc/default/rustfs "$B/config/"
echo "$B"
```

La última línea muestra el directorio. Anótelo: una vuelta atrás restaura a partir de él. Con otro almacenamiento S3, sustituya la línea `rc mirror` por el bloque `rclone` de la copia de los archivos anterior. Ejecútelo en la misma terminal, después de las demás líneas, con `export DEST="$B/files"` en lugar de su línea `DEST`.

Conserve este directorio hasta que la nueva versión haya funcionado sin problemas durante unas semanas. El `find ... -mtime +30 -delete` diario del archivo cron solo elimina los volcados diarios antiguos. Elimine usted mismo un directorio `before-upgrade-...` antiguo: lístelos con `sudo ls /var/backups/kanap/` y después ejecute `sudo rm -r` seguido de la ruta del directorio.

### Restauración

Estos pasos sustituyen la base de datos y los archivos por el contenido de una copia de seguridad. Ejecútelos en orden, en una sola terminal: cada paso usa las variables que definió primero.

**Elija la copia de seguridad.** Liste las copias:

```bash
sudo ls /var/backups/kanap/ /var/backups/kanap/db/
```

La lista muestra los directorios `before-upgrade-...` y los volcados diarios (`db-YYYY-MM-DD.dump`). Para restaurar una copia hecha antes de una actualización, defina su directorio:

```bash
BACKUP=/var/backups/kanap/before-upgrade-20261009-1400   # su directorio
DUMP="$BACKUP/db/db.dump"
FILES="$BACKUP/files"
```

Un directorio creado con una versión anterior de esta página guarda su volcado en `$BACKUP/db.dump`: ponga esa ruta en `DUMP`.

Para restaurar en su lugar una copia diaria, defina el volcado de ese día. La copia diaria de los archivos contiene el último estado de los archivos:

```bash
DUMP=/var/backups/kanap/db/db-2026-10-09.dump   # su fecha
FILES=/var/backups/kanap/files
```

Para restaurar una noche de la [copia cifrada](#copia-de-seguridad-nocturna-cifrada-en-un-bucket-s3), descárguela y descífrela en el servidor. En un servidor nuevo, instale primero `rclone` y `age` (`sudo apt-get install -y rclone age`). Copie el archivo de la clave privada a su directorio personal en el servidor (con `scp`, por ejemplo). Defina las claves de lectura con el primer bloque de «Compruebe la copia desde otra máquina» (en [Copia de seguridad nocturna cifrada en un bucket S3](#copia-de-seguridad-nocturna-cifrada-en-un-bucket-s3)), en este terminal. Después:

```bash
NIGHT=2026-11-14T092950Z   # the folder of the night to restore
rclone copy "backup:$BUCKET/$PREFIX/$NIGHT/" ~/kadratis-night/
BACKUP=/var/backups/kanap-restore-$NIGHT
sudo install -d -o root -g postgres -m 0710 "$BACKUP"
sudo install -d -o postgres -g postgres -m 0700 "$BACKUP/db"
sudo install -d -m 0700 "$BACKUP/files" "$BACKUP/config"
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/database.dump.age | sudo -u postgres tee "$BACKUP/db/db.dump" >/dev/null
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/attachments.tar.age | sudo tar -xf - -C "$BACKUP/files"
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/config.tar.age | sudo tar -xf - -C "$BACKUP/config"
DUMP="$BACKUP/db/db.dump"
FILES="$BACKUP/files"
```

`$BACKUP/config` contiene los archivos de configuración con su ruta completa (`opt/kanap/.env`, `etc/default/rustfs`). En un servidor nuevo, cópielos a su sitio antes de instalar Kadratis. Cuando Kadratis vuelva a funcionar, quite del servidor la clave y los objetos descargados (`shred -u ~/kadratis-backup-key.txt` y `rm -r ~/kadratis-night`) y cierre el terminal: las claves de lectura se van con él. Borre `$BACKUP` cuando ya no lo necesite.

Las claves de escritura pueden subir un objeto nuevo con un nombre existente, y el control de versiones conserva el anterior. Si una noche no se descifra, liste las versiones de sus objetos y descargue la noche tal como estaba en un momento dado (UTC, después de la noche y antes de la sustitución), en lugar de la línea `rclone copy` de arriba:

```bash
rclone lsf --s3-versions --format tsp "backup:$BUCKET/$PREFIX/$NIGHT/"
rclone copy --s3-version-at 2026-11-14T09:46:22Z "backup:$BUCKET/$PREFIX/$NIGHT/" ~/kadratis-night/
```

Descargue la carpeta con `rclone copy`: `rclone copyto --s3-version-at` sobre un solo objeto no copia nada y no informa de ningún error.

**Acceso a los datos por ámbito.** Cuando la copia procede de un servidor que usa el [acceso a los datos por ámbito](installation.md#optional-data-scoped-access), el rol `kanap_data_limited` debe existir antes del paso 1. Este comando muestra `1` cuando existe:

```bash
sudo -u postgres psql -XAtc "SELECT count(*) FROM pg_roles WHERE rolname = 'kanap_data_limited'"
```

Con `0`, ejecute primero el script de esa sección. En un servidor nuevo, ejecútelo después de crear el rol `kanap`, con `-d postgres`, ya que la base `kanap` aún no existe.

**1. Restaure la base de datos.** Este bloque detiene Kadratis, vuelve a crear la base de datos con el rol de aplicación como propietario y restaura el volcado. No ejecuta nada si el archivo de volcado no existe o si `pg_restore` no puede leerlo:

```bash
cd /opt/kanap
sudo test -s "$DUMP" \
  && sudo -u postgres pg_restore --list "$DUMP" </dev/null >/dev/null \
  && docker compose -f infra/compose.onprem.yml down \
  && sudo -u postgres psql -X -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS kanap' \
  && sudo -u postgres psql -X -v ON_ERROR_STOP=1 -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0' \
  && sudo -u postgres pg_restore -d kanap "$DUMP" </dev/null \
  && echo 'Database restored' \
  || echo 'Stopped. Read the message above; with no message, DUMP is empty or the file is missing.'
```

La última línea dice `Database restored`. Si dice `Stopped`, no se ejecutó nada después del comando que falló.

Ejecute `pg_restore` como `postgres` y sin `--no-owner`. El volcado registra el propietario de cada objeto (`kanap`), así que la restauración devuelve las tablas al rol de aplicación, con su configuración de seguridad a nivel de fila. Con `--no-owner`, las tablas pertenecerían a `postgres` y la API no podría usarlas. El rol `kanap` debe existir: en un servidor nuevo, créelo como en el [paso 4 del ejemplo de instalación](installation-example.md#4-postgresql) antes de este paso.

**Restauración sin el rol.** Cuando falta `kanap_data_limited`, `pg_restore` muestra un error por cada derecho y cada regla de acceso del rol, varios cientos: `role "kanap_data_limited" does not exist`, y después `policy "..._data_access_..." does not exist`. Termina con `errors ignored on restore: N`, y el bloque muestra `Stopped`. El resto de la base de datos queda restaurado. Cree el rol con el script de [Acceso a los datos por ámbito](installation.md#optional-data-scoped-access) y continúe con el paso 2: al arrancar la API (paso 4), vuelve a establecer los derechos y las reglas de acceso del rol. Lo mismo vale para un volcado hecho con `pg_dump --no-privileges`, que omite los derechos. Las personas limitadas se rechazan mientras la API no haya arrancado con el rol en su sitio.

**2. Restaure los archivos.** La copia sustituye el contenido del bucket. El comando solo se ejecuta si la copia existe:

```bash
sudo test -d "$FILES" \
  && sudo rc mirror --overwrite --remove "$FILES" kanapstore/kanap-files \
  && echo 'Files restored' \
  || echo 'Files not restored. Read the message above; with no message, FILES is empty or the directory is missing.'
```

Si el almacenamiento también se perdió, vuelva a configurarlo como en el [paso 5 del ejemplo de instalación](installation-example.md#5-almacenamiento-de-objetos-rustfs), con el mismo `/etc/default/rustfs`, antes de este paso.

**3. Compruebe el resultado.** La primera consulta muestra `0` (ninguna tabla pertenece a otro rol) y la segunda muestra un número mayor que `0` (las tablas con seguridad a nivel de fila):

```bash
sudo -u postgres psql -d kanap -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'kanap'"
sudo -u postgres psql -d kanap -Atc "SELECT count(*) FROM pg_class WHERE relrowsecurity AND relforcerowsecurity"
```

**4. Arranque Kadratis.**

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d --wait
```

Después ejecute la prueba de humo de [Compruebe la actualización](#procedimiento-de-actualizacion) y abra Kadratis en un navegador. Las cuentas y contraseñas son las del momento de la copia: inicie sesión con la contraseña que era válida entonces.

## Imagen de herramientas de mantenimiento

La imagen de la API solo contiene la aplicación compilada. Un comando de mantenimiento que necesita TypeScript, como `npm run typeorm`, se ejecuta en una segunda imagen de la misma versión, `kadratis-api-tools`. El servicio `tools` de `infra/compose.onprem.yml` la usa, con el mismo `.env`, el mismo acceso a `host.docker.internal` y el mismo directorio de certificados que la API (consulte [Certificados de una autoridad interna](configuration.md#opcional-certificados-de-una-autoridad-interna)). `up` nunca lo arranca. El primer `run` descarga la imagen. Este ejemplo lista las migraciones e indica si están aplicadas:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml run --rm tools npm run typeorm -- migration:show
```

La lista tarda alrededor de medio minuto en aparecer: el comando compila primero las fuentes TypeScript.

## Configuración de PostgreSQL

Los valores predeterminados de PostgreSQL están pensados para una máquina pequeña. `infra/postgres/kanap-pg-tune.sh` muestra parámetros calculados a partir de la memoria de su servidor (memoria, costes para SSD, registro de consultas lentas, estadísticas de consultas). Ejecútelo en el servidor PostgreSQL y lea el archivo antes de aplicarlo: su cabecera explica cada valor. El ejemplo de instalación lo aplica en el [paso 4](installation-example.md#dimensionar-postgresql-para-este-servidor).

```bash
cd /opt/kanap
PGVER=18   # 16 en Ubuntu 24.04
# Las bibliotecas que PostgreSQL ya precarga (a menudo ninguna): el script las conserva.
CURRENT=$(sudo -u postgres psql -XAtc 'SHOW shared_preload_libraries')
# PostgreSQL en el mismo servidor que Kadratis (añada --dedicated si tiene el servidor para él solo)
sh infra/postgres/kanap-pg-tune.sh --preload "$CURRENT" | sudo tee /etc/postgresql/${PGVER}/main/conf.d/kanap.conf >/dev/null
sudo systemctl restart postgresql
sudo -u postgres psql -d kanap -c 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements'
```

Cuando la base de datos ya tiene la extensión, como después del ejemplo de instalación, el último comando muestra `NOTICE:  extension "pg_stat_statements" already exists, skipping`. Es lo esperado.

Dos comprobaciones antes del reinicio, ambas realizadas por el script, que escribe la línea `shared_preload_libraries` comentada cuando una falla:

- **La lista de bibliotecas precargadas.** `shared_preload_libraries` es una sola lista, y el valor de `kanap.conf` sustituye al de `postgresql.conf`. Sin `--preload`, añada usted mismo delante el valor de `SHOW shared_preload_libraries` (por ejemplo `'pg_cron,pg_stat_statements'`) y después quite el `#`.
- **La propia biblioteca.** PostgreSQL no arranca cuando falta una biblioteca precargada. Viene con PostgreSQL en Debian y Ubuntu; en RHEL y derivados, instale el paquete contrib (`postgresql16-contrib`). Compruébelo con `ls "$(pg_config --pkglibdir)/pg_stat_statements.so"`.

El reinicio es necesario una vez, para el parámetro de memoria y las estadísticas de consultas: prográmelo en una ventana de mantenimiento, porque Kadratis no puede llegar a su base de datos mientras PostgreSQL se reinicia. Las consultas de más de 500 ms aparecen entonces en el registro de PostgreSQL, sin sus parámetros (`log_parameter_max_length = 0`: pueden contener datos personales). `pg_stat_statements` lista las consultas más costosas:

```sql
SELECT calls, round(mean_exec_time) AS avg_ms, left(query, 80) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;
```

Las migraciones de Kadratis también hacen que autovacuum empiece antes en las dos tablas más grandes (importes de presupuesto). Esto no necesita ningún reinicio ni memoria.

## Monitorización

**Estado.** La API responde a `GET /health` en su propio puerto y a `GET /api/health` a través del proxy inverso. Ambos devuelven `{"status":"ok","text_processing":"ready"}`:

```bash
curl -sSk -w '\n' http://127.0.0.1:8080/health
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
```

`text_processing` vale `starting` durante unos segundos después de un arranque. Vale `unavailable` cuando la API no pudo iniciar el procesamiento de los textos con formato: la API sigue funcionando, rechaza guardar textos con formato (descripciones, comentarios) y lo vuelve a intentar cada pocos segundos. El registro de la API indica el motivo.

**Disponibilidad.** `GET /health/ready` (`/api/health/ready` a través del proxy) responde `{"status":"ok"}` cuando la base de datos responde y no hay ninguna migración pendiente, y `503` con `{"status":"unavailable"}` en caso contrario. Apunte a esta ruta la sonda de disponibilidad (readiness) de un orquestador, y mantenga la sonda de actividad (liveness) en `/health`: así, una caída de la base de datos saca la API del servicio sin reiniciarla. [Ejecutar las imágenes usted mismo](configuration.md#running-the-images-yourself) indica los parámetros de la sonda y cuándo lee la comprobación las migraciones.

**Contenedores.** `docker compose -f infra/compose.onprem.yml ps` muestra `healthy` para `api` y `web` cuando responden. Docker solo lo indica: nada se reinicia por ese estado.

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
docker compose -f infra/compose.onprem.yml logs -f api
```

Docker conserva como máximo 5 archivos de 10 MB de registros por contenedor (unos 50 MB), así que el registro solo llega hasta ahí.

**Métricas clave:**

- Contenedores en ejecución (`api`, `web`)
- Memoria de la API por debajo de ~1 GB por proceso de API
- Conexiones a la base de datos
- Uso del almacenamiento

### Después de un reinicio

No hay nada que hacer: todo arranca solo. PostgreSQL y nginx arrancan como servicios, el almacenamiento del ejemplo de instalación arranca después de Docker, y Docker vuelve a arrancar los contenedores `api` y `web`. La API responde unos 10 segundos después del arranque del servidor. Si PostgreSQL es más lento que Docker, la API reintenta la conexión a la base de datos (30 veces, con 2 segundos de intervalo). Tres comprobaciones:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
ss -ltn | grep 172.17.0.1:9000
```

- `ps` muestra `api` y `web` como `healthy`. Durante los primeros 30 segundos aproximadamente tras el arranque, puede mostrar todavía `health: starting`: ejecútelo de nuevo.
- La dirección de estado responde `{"status":"ok","text_processing":"ready"}`.
- El último comando muestra una línea con `172.17.0.1:9000`: el almacenamiento del ejemplo de instalación está a la escucha. Con otro almacenamiento, compruébelo a su manera.

### Métricas de la API para una herramienta de monitorización

Defina `OPS_METRICS_TOKEN` en `.env` (24 caracteres o más, por ejemplo `openssl rand -hex 32`) y vuelva a crear la API (`docker compose -f infra/compose.onprem.yml up -d api`). Su herramienta de monitorización puede entonces leer:

```bash
OPS_METRICS_TOKEN=$(grep '^OPS_METRICS_TOKEN=' /opt/kanap/.env | cut -d= -f2-)
curl -sSk -w '\n' -H "Authorization: Bearer ${OPS_METRICS_TOKEN}" "https://${KANAP_HOST}/api/ops/metrics"
```

La respuesta es JSON. Sin el parámetro, la dirección responde 404. Responde incluso cuando la API está sobrecargada: las cifras que necesitan la base de datos se marcan entonces con `db.statsStale`. Los campos que conviene vigilar:

| Campo | Qué indica |
|---|---|
| `health.status` | `ok`, `warn` o `critical`, según los umbrales siguientes. `health.alerts` lista lo que falla y qué hacer |
| `topRoutes` | Solicitudes por ruta durante 5 minutos, con los tiempos de respuesta p50, p95 y p99 en milisegundos |
| `process.eventLoopLagMs.p95` | Cuánto tiempo hizo esperar a las solicitudes el hilo principal de la API durante el último minuto (la parte transcurrida de un minuto justo después de un arranque) |
| `db.pool.inUse`, `db.pool.inUseMax1m`, `db.pool.waitingCount` | Conexiones a la base de datos en uso ahora, el máximo durante el último minuto, solicitudes que esperan una |
| `db.pool.wait.p95Ms1m`, `db.pool.wait.failures5m` | Tiempo para obtener una conexión a la base de datos; solicitudes que no obtuvieron ninguna (respuesta "ocupado") |
| `windows.5m.statusClasses` | Respuestas por clase de estado durante 5 minutos |
| `processes`, `aggregate` | Con varios procesos de API: cada uno, y todos juntos |

Umbrales de alerta (`health` los aplica; con varios procesos de API, a todos juntos, y el pool de la base de datos al más lleno). Una alerta se dispara por encima del umbral:

| Alerta | Advertencia | Crítico | Qué hacer |
|---|---|---|---|
| Bucle de eventos p95 (1 min) | 100 ms | 500 ms | Añada procesos de API (`API_WORKERS`) si el servidor tiene núcleos libres |
| Espera de una conexión a la base de datos, p95 (1 min) | 50 ms | 1 s | Aumente `DB_POOL_MAX` dentro del `max_connections` de PostgreSQL |
| Conexiones en uso, máximo en 1 min | 90 % del pool | | Igual |
| Solicitudes que no obtuvieron conexión (5 min) | | cualquiera | Compruebe que PostgreSQL funciona y que no se ha alcanzado `max_connections` |
| Errores del servidor (5 min, a partir de 20 solicitudes) | 1 % | 5 % | Lea el registro de la API |
| p95 de una ruta (5 min, a partir de 20 solicitudes) | 1 s | 3 s | Notifíquelo con el nombre de la ruta; las rutas de importación, exportación e IA no se cuentan |
| Memoria de un proceso de API | 1 GB | | Reinicie la API; notifíquelo si se repite |

## Solución de problemas

Empiece por el registro de la API: `docker compose -f infra/compose.onprem.yml logs --no-log-prefix --tail=200 api`.

| Síntoma | Qué comprobar | Solución |
|---------|-------|----------|
| Los contenedores no arrancan | `docker compose -f infra/compose.onprem.yml logs api` | Busque errores de arranque |
| El registro repite `[entrypoint] DB not ready (attempt N): ...` y después muestra `DB not ready after 30 attempts` | El texto que sigue a `attempt N`, `DATABASE_URL`, `pg_hba.conf`, el cortafuegos | La API lo intenta 30 veces, con 2 segundos de intervalo, y después se detiene. Corrija la causa que indica el mensaje y después ejecute `docker compose -f infra/compose.onprem.yml up -d api` |
| El mensaje anterior dice `self-signed certificate`, `unable to verify the first certificate` o `unable to get local issuer certificate` | El final de `DATABASE_URL` | `sslmode=require` verifica por completo el certificado del servidor. Use `sslmode=disable` para un PostgreSQL en el mismo servidor. Si la autoridad de su empresa firmó el certificado, mantenga `require` y haga que la API confíe en la autoridad (consulte [Certificados de una autoridad interna](configuration.md#opcional-certificados-de-una-autoridad-interna)). En otro caso, use `sslmode=no-verify` para una conexión cifrada sin verificación. Consulte [Configuración](configuration.md#obligatorio-base-de-datos) |
| El mensaje anterior dice `The server does not support SSL connections` | El final de `DATABASE_URL` | Use `sslmode=disable`, o active TLS en PostgreSQL |
| `curl: (6) Could not resolve host` | El nombre de la dirección | El servidor resuelve el nombre mediante DNS o `/etc/hosts`. Añada el registro, o una línea `127.0.0.1 <name>` (su nombre en lugar de `<name>`) a `/etc/hosts` para las comprobaciones que se ejecutan en el servidor |
| `[DB] pool budget exceeded` en el registro de la API | `API_WORKERS`, `DB_POOL_MAX`, `max_connections` de PostgreSQL | Reduzca `DB_POOL_MAX` al valor que indica el mensaje (o `API_WORKERS`), o aumente `max_connections` |
| "Database connection failed" | Revise `DATABASE_URL` | Compruebe el acceso a PostgreSQL y las credenciales. Una contraseña con `@ : / # ? %` necesita codificación con porcentajes en la URL |
| Las subidas o descargas fallan ("S3 error", `S3_BUCKET is not configured`) | Las variables `S3_*` | Compruebe que el bucket existe y que las claves y los permisos son correctos |
| `Authorization header malformed` o `unexpected scope` en un error de almacenamiento | `S3_REGION` | Use la región que espera su almacenamiento (`us-east-1` para RustFS, la definida en su configuración para Garage) |
| `getaddrinfo ENOTFOUND <bucket>.host.docker.internal` | `S3_FORCE_PATH_STYLE` | Defina `S3_FORCE_PATH_STYLE=true` para RustFS, MinIO, Garage y otros almacenamientos autoalojados |
| Advertencia `PutObject fallback used` | El cifrado del almacenamiento | El almacenamiento rechazó la solicitud de cifrado. Con RustFS, defina `RUSTFS_SSE_S3_MASTER_KEY` en `/etc/default/rustfs` y reinícielo (`sudo systemctl restart rustfs`) |
| Advertencia `[RATE-LIMIT] ... RATE_LIMIT_TRUST_PROXY not set` | `.env` | Defina `RATE_LIMIT_TRUST_PROXY=true` (nginx delante) o `false` (nada delante) y después ejecute `up -d api`. Consulte [Configuración](configuration.md#opcional-avanzado) |
| Todos comparten un mismo límite de inicio de sesión (`429` para muchos usuarios) | `RATE_LIMIT_TRUST_PROXY` y el proxy | Con un proxy delante, defina `true` y haga que el proxy envíe `X-Forwarded-For` |
| Advertencia `[SECURITY]` en cada arranque | `ADMIN_PASSWORD`, `JWT_SECRET` | Cambie la contraseña del administrador en **Mi cuenta** → **Seguridad**, o consulte [Restablecimiento de contraseña](#restablecimiento-de-contrasena). Use un `JWT_SECRET` aleatorio propio, de 32 caracteres o más |
| `[entrypoint] No migration ran.` después de un mensaje sobre el rol de PostgreSQL | La línea anterior, el rol de `DATABASE_URL` | El rol es un rol de administración del clúster, o tiene `SUPERUSER` o `BYPASSRLS` y Kadratis no pudo quitarlos. Use un rol de aplicación dedicado, o ejecute como superusuario de PostgreSQL el comando `ALTER ROLE` que da el mensaje, y después `up -d api`. Consulte [Configuración](configuration.md#obligatorio-base-de-datos) |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...` en el registro de la API, y después la API termina con el código `1` | Los atributos del rol de `DATABASE_URL` (`\du` en `psql`) | El rol tiene `SUPERUSER` o `BYPASSRLS`, y con `SKIP_MIGRATIONS=true` nada los quitó antes de la API. Como superusuario de PostgreSQL, ejecute el comando `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS` que da el mensaje, y después vuelva a iniciar la API. El paso de migración los quita de un rol que tiene `SUPERUSER`; un rol que solo tiene `BYPASSRLS` no puede quitárselo a sí mismo. Para `postgres` u otro rol de administración del clúster, use un rol de aplicación dedicado. Consulte [Configuración](configuration.md#obligatorio-base-de-datos) |
| `[migrations] SKIP_MIGRATIONS is on and N migration(s) are pending: run the migration step ...` en el registro de la API | Si el paso de migración se ejecutó en esta versión | Ejecute el paso de migración (`node scripts/migrate-and-start.js --migrate-only`), o quite `SKIP_MIGRATIONS`. Mientras tanto la API atiende solicitudes, y `/health/ready` responde `503` hasta que se hayan ejecutado las migraciones |
| `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...`, y después la API termina con el código `1` | Si el paso de migración se ejecutó en esta base de datos | Nunca se ha ejecutado ninguna migración en ella. Ejecute el paso de migración y después vuelva a iniciar la API |
| `[entrypoint] --migrate-only with SKIP_MIGRATIONS on: no migration ran.` (código de salida `2`) | El entorno del paso de migración | Quite `SKIP_MIGRATIONS` del paso de migración: solo corresponde a la API |
| `[entrypoint] A migration failed, not retried: ...` | El mensaje, las líneas `[entrypoint] Detail: ...`, `[entrypoint] Hint: ...` y `[entrypoint] Failed statement: ...` que lo siguen, la versión de PostgreSQL (16 o posterior) y sus extensiones | Las migraciones pendientes se revirtieron: ninguna de ellas está aplicada. Con `permission denied to create extension "..."`, el rol de aplicación no puede crear esa extensión: concédale el derecho `CREATE` sobre la base de datos, o cree la extensión con un rol que tenga ese derecho. La línea `Hint` indica qué derecho falta. Para otra causa, corríjala. Después vuelva a ejecutar `up -d api`, o despliegue la versión anterior |
| 502 del proxy inverso | `docker compose -f infra/compose.onprem.yml ps` | Compruebe que el contenedor api funciona en el puerto 8080 |
| 413 del proxy inverso en una subida | `client_max_body_size` | Defina `client_max_body_size 80m;` en el archivo de nginx |
| Un correo de restablecimiento no llega, y el registro de la API tiene una línea `ERROR` con `unable to verify the first certificate` o `self-signed certificate` y el código `ESOCKET` | El certificado del relay de correo | La API no confía en la autoridad que firmó el certificado del relay. Entréguele el archivo de la autoridad (consulte [Certificados de una autoridad interna](configuration.md#opcional-certificados-de-una-autoridad-interna)). Instalar la autoridad en el propio servidor no cambia nada en el contenedor |
| No se puede iniciar sesión | La contraseña | `.env` solo crea el administrador en el primer arranque. Cambie la contraseña en **Mi cuenta** → **Seguridad**, o use [Restablecimiento de contraseña](#restablecimiento-de-contrasena) |

## Restablecimiento de contraseña

**Recomendado:** configure el correo (API de Resend o SMTP en single-tenant) y use **Contraseña olvidada** en la página de inicio de sesión.

**Alternativa (SQL):** si el correo no está configurado, restablezca la contraseña directamente en la base de datos. Se hace en dos pasos: calcular el hash de la nueva contraseña en el contenedor de la API y después escribir el hash como superusuario de PostgreSQL. El rol de aplicación no puede hacer el segundo paso: la seguridad a nivel de fila le oculta todos los usuarios cuando no hay ningún espacio de trabajo seleccionado.

Indique el correo de la cuenta en la primera línea y después escriba la nueva contraseña cuando se le pida (no se muestra nada mientras escribe):

```bash
cd /opt/kanap
USER_EMAIL=admin@example.internal   # la cuenta que se restablece
read -rsp 'New password: ' NEW_PASSWORD; echo
HASH=$(printf '%s' "$NEW_PASSWORD" | docker compose -f infra/compose.onprem.yml exec -T api node -e "let p='';process.stdin.on('data',d=>p+=d).on('end',()=>require('argon2').hash(p).then(console.log))")
unset NEW_PASSWORD
sudo -u postgres psql -d kanap -v email="${USER_EMAIL}" <<SQL
UPDATE users SET password_hash = '${HASH}' WHERE lower(email) = lower(:'email');
SQL
```

La contraseña y su hash pasan por la entrada estándar, así que ninguno de los dos aparece en la lista de procesos ni en el registro del sistema. `psql` responde `UPDATE 1`. `UPDATE 0` significa que ninguna cuenta tiene ese correo.

Este método SQL es una alternativa de último recurso para los administradores que no pueden acceder.
