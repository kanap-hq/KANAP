# Instalar en Kubernetes

Kadratis incluye un chart de Helm para un clúster de Kubernetes que usted administra. Está en el repositorio, en `infra/helm/kadratis`, y cada versión lleva el suyo: el chart de una versión instala las imágenes de esa versión. Antes de publicar cada versión, una prueba de aceptación la instala, actualiza a ella desde la versión anterior y vuelve atrás, en un clúster de prueba.

El chart instala:

- la API, como **una sola instancia**. Su carga se ajusta con `API_WORKERS`, el número de procesos de API dentro de esa instancia: dos para unas 50 personas que trabajan a la vez (consulte [Dimensionar la API](#size-the-api));
- el contenedor web, que sirve la aplicación y reenvía `/api` a la API;
- un ingress, el único punto de entrada: todas las rutas van al contenedor web.

Usted proporciona PostgreSQL, el almacenamiento compatible con S3 y, si los usa, el relé de correo y el directorio. Los comandos siguientes usan el nombre de release `kadratis` en el namespace `kadratis`. Con otro nombre de release, los deployments se llaman `<release>-kadratis-api` y `<release>-kadratis-web`.

## Requisitos previos

| Componente | Requisito |
|------------|-----------|
| Clúster | Kubernetes 1.29 o posterior, con un controlador de ingress y un certificado TLS para el nombre que abren los usuarios. Los pods del chart se ejecutan con usuarios que no son root y un sistema de archivos de solo lectura: cumplen el nivel `restricted` de Pod Security. |
| Herramientas | `kubectl`, Helm y Git en la máquina desde la que instala. La prueba de aceptación usa Helm 4. |
| PostgreSQL | Versión 16 o posterior, fuera del clúster o dentro, con las extensiones y el rol de aplicación dedicado de los [requisitos previos](installation.md#requisitos-previos). |
| Almacenamiento | Un bucket compatible con S3 y sus claves, como en los [requisitos previos](installation.md#requisitos-previos). |
| Imágenes | Los nodos descargan `ghcr.io/kanap-hq/kadratis-api` y `kadratis-web`, que son públicas. El chart necesita imágenes de la versión 26.12.1 o posterior. |

## Obtener el chart

La rama `stable` apunta siempre a la última versión publicada:

```bash
git clone https://github.com/kanap-hq/KANAP.git kadratis
cd kadratis
git checkout stable
```

Para instalar una versión concreta, extraiga su tag en su lugar (por ejemplo `git checkout v26.12.2`). El chart nombra entonces las imágenes de esa versión.

## Valores mínimos

Escriba sus valores en un archivo propio, por ejemplo `kadratis-values.yaml`. `infra/helm/kadratis/values.yaml` describe cada ajuste; la página [Configuración](configuration.md) describe cada variable.

```yaml
config:
  DEPLOYMENT_MODE: single-tenant
  ADMIN_EMAIL: admin@company.com
  APP_BASE_URL: https://kadratis.company.com
  CORS_ORIGINS: https://kadratis.company.com
  S3_ENDPOINT: https://s3.company.com
  S3_BUCKET: kadratis-files

existingSecret: kadratis-env

env:
  RATE_LIMIT_TRUST_PROXY: "true"
  APP_ENV: production
  S3_FORCE_PATH_STYLE: "true"

ingress:
  className: my-ingress-class
  host: kadratis.company.com
  annotations: {}
  tls:
    - secretName: kadratis-tls
      hosts: [kadratis.company.com]
```

- **`config`**: las seis variables obligatorias que no son secretas. Cada una debe tener valor: una vacía detiene `helm install` con `config.<name> is required`. `ADMIN_EMAIL` crea el primer administrador, solo en el primer arranque.
- **Secretos**: `existingSecret` nombra un Secret propio en el namespace. Contiene `ADMIN_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`, `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY`, más cualquier otra variable secreta (`SMTP_PASSWORD`, por ejemplo). Sin `existingSecret`, ponga las mismas cinco claves en `secrets` (y las demás en `secretEnv`): el chart escribe entonces el Secret por sí mismo, y un valor modificado reinicia la API.
- **`env`**: cualquier otra variable, por su nombre, como texto. `RATE_LIMIT_TRUST_PROXY: "true"` cuenta el controlador de ingress como el único proxy delante de la API. Añada `API_WORKERS` aquí y dimensione `api.resources` en consecuencia (consulte [Dimensionar la API](#size-the-api)).
- **`ingress`**: la clase, el nombre de host y el Secret TLS de su clúster. Las anotaciones están vacías por defecto. Ponga las de su controlador para que deje pasar cuerpos de 80 MB (una carga de archivo de presupuesto envía hasta 72 MB) y peticiones de 300 segundos (exportaciones e importaciones). Los nombres de estas anotaciones dependen del controlador: consulte su documentación.

Cree el Secret antes de la instalación:

```bash
kubectl create namespace kadratis
kubectl -n kadratis create secret generic kadratis-env \
  --from-literal=ADMIN_PASSWORD='<12 characters or more>' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL='postgres://kanap:<password>@<host>:5432/kanap?sslmode=require' \
  --from-literal=AWS_ACCESS_KEY_ID='<access key>' \
  --from-literal=AWS_SECRET_ACCESS_KEY='<secret key>'
```

`DATABASE_URL` nombra el rol de aplicación dedicado: consulte [Obligatorio: base de datos](configuration.md#obligatorio-base-de-datos) para el rol y el `sslmode` que debe usar.

## Dimensionar la API { #size-the-api }

Para unas 50 personas que trabajan a la vez, ejecute dos procesos de API y dé estos recursos al contenedor de la API:

```yaml
env:
  API_WORKERS: "2"

api:
  resources:
    requests:
      cpu: 500m
      memory: 1Gi
    limits:
      memory: 1536Mi
```

Medido con 50 usuarios activos sobre 5000 líneas de presupuesto, en una máquina de 8 núcleos, con PostgreSQL en el mismo clúster:

| `API_WORKERS` | Memoria del contenedor en reposo | Bajo carga | Pico | CPU media | Tiempo de respuesta, mediana / percentil 95 |
|---|---|---|---|---|---|
| 1 | 318 Mi | 419 Mi | 530 Mi | 0,32 núcleos | 7 / 43 ms |
| 2 | 644 Mi | 830 Mi | 896 Mi | 0,39 núcleos | 5 / 39 ms |
| 4 | 1254 Mi | 1556 Mi | 1569 Mi | 0,47 núcleos | 5 / 38 ms |

- **Procesos.** Cada uno ocupa unos 0,3 GB en reposo y 0,4 GB bajo carga. A partir de dos, el proceso supervisor añade unos pocos MB. Un proceso soporta esta carga. El segundo sirve para las peticiones largas (importaciones, exportaciones, informes): mientras una se ejecuta, el otro proceso sigue respondiendo a todos los demás.
- **Memoria.** El límite por defecto del chart, `1536Mi`, deja unos 640 Mi por encima del pico de dos procesos para las peticiones pesadas. Cuatro procesos necesitan `limits.memory: 2Gi`. Las solicitudes por defecto del chart son más bajas: `250m` queda por debajo de la media de un solo proceso, y `512Mi` por debajo de la memoria de dos. Ajústelas como arriba.
- **CPU.** Un núcleo basta a la API para esta carga.
- **`DB_POOL_MAX`.** El valor por defecto (20) es adecuado. Como mucho se ejecutaron 8 consultas a la vez y hubo como mucho 22 conexiones abiertas. Dos procesos pueden abrir 2 × 20 = 40 conexiones, muy por debajo del `max_connections` de PostgreSQL, 100, menos unas 15 (consulte [Capacidad y rendimiento](configuration.md#opcional-capacidad-y-rendimiento)).

La medida no cubre las peticiones pesadas (importaciones, exportaciones, informes, Kad), una base de datos en otro servidor ni más líneas de presupuesto. Para repetirla, ejecute `KUBE_BENCH_WORKERS="1 2 4" scripts/onprem/kube-bench.sh` desde el repositorio: instala el chart en un clúster kind desechable, carga los mismos datos de prueba y escribe estas cifras en `summary.md`.

## Instalar

```bash
helm install kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
kubectl -n kadratis rollout status deployment/kadratis-api
kubectl -n kadratis logs deployment/kadratis-api -c migrate
```

El pod de la API arranca con un contenedor propio, `migrate`, que ejecuta las migraciones de la base de datos y termina. La API arranca solo cuando ese contenedor ha terminado con éxito: no se atiende ninguna petición mientras se ejecutan las migraciones. En una base de datos nueva, el registro de `migrate` termina con `[entrypoint] Migrations complete (N executed).`, y el primer arranque de la API crea la organización y el administrador.

Abra la dirección de `APP_BASE_URL` e inicie sesión con `ADMIN_EMAIL` y `ADMIN_PASSWORD`. Después cambie esa contraseña en **Mi cuenta** → **Seguridad** (consulte [Primer inicio de sesión](installation.md#primer-inicio-de-sesion)). La [prueba de humo](operations.md#procedimiento-de-actualizacion) de la página Operaciones también funciona contra una instalación de Kubernetes: ponga en `KANAP_URL` la dirección que abren los usuarios.

**Acceso a los datos por ámbito (opcional).** Ejecute el script de [Acceso a los datos por ámbito](installation.md#optional-data-scoped-access) en su PostgreSQL y reinicie después la API con `kubectl -n kadratis rollout restart deployment/kadratis-api`.

## Actualizar { #upgrade }

1. Lea las entradas del registro de cambios de la nueva versión, como en el paso 1 del [procedimiento de actualización](operations.md#procedimiento-de-actualizacion). Haga lo que piden las entradas marcadas como «Action required».
2. Haga una copia de seguridad de la base de datos y del bucket (consulte [Copia de seguridad y restauración](#backup-and-restore) más abajo). Las migraciones solo avanzan: esta copia es el camino de vuelta.
3. Extraiga la nueva versión y actualice el release con el mismo archivo de valores:

    ```bash
    git fetch --tags origin stable
    git checkout stable
    git pull origin stable
    helm upgrade kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
    ```

4. Compruebe la actualización: `kubectl -n kadratis rollout status deployment/kadratis-api`, después el registro de `migrate`, que muestra `Migrations complete (N executed).` con el número de migraciones nuevas. Ejecute la prueba de humo.

La actualización detiene primero la API de la versión anterior. Después el nuevo pod ejecuta su contenedor `migrate`, y la nueva API arranca cuando este ha terminado. La versión anterior nunca atiende sobre el nuevo esquema. Entre la parada y el arranque de la nueva API, los usuarios no reciben respuesta de la API: planifique la actualización en un momento tranquilo. Una migración larga no hace fallar la actualización. Si dura más que el `--timeout` de `helm`, `helm` informa de un fallo mientras la migración continúa: sígala con el registro de `migrate` y `kubectl rollout status`.

**Una migración fallida** no aplica ninguna de las migraciones de su ejecución. El contenedor `migrate` vuelve a arrancar tras una pausa, y su registro indica la causa. Corrija la causa y el siguiente intento se completa, o vuelva atrás.

## Volver atrás { #roll-back }

Volver atrás repone primero la copia de la base de datos tomada antes de la actualización y después la versión anterior. La versión anterior nunca arranca sobre el nuevo esquema. La prueba de aceptación del chart ejecuta estos pasos en este orden:

1. Detenga la API y espere a que su pod desaparezca. El segundo comando no muestra nada cuando ha desaparecido:

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 0
    kubectl -n kadratis get pods -l app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=api
    ```

2. Vuelva a crear la base de datos y restaure la copia, como administrador de PostgreSQL (consulte [Restauración](#restore) más abajo).
3. Liste las revisiones del release y vuelva a la anterior a la actualización:

    ```bash
    helm history kadratis -n kadratis
    helm rollback kadratis <revision> -n kadratis
    ```

4. Vuelva a arrancar la API y espere a que esté lista. Helm puede dejar el número de instancias en 0 tras el cambio hecho con `kubectl` en el paso 1: el primer comando lo vuelve a poner en 1.

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 1
    kubectl -n kadratis rollout status deployment/kadratis-api
    ```

El contenedor `migrate` no encuentra ninguna migración pendiente en la base de datos restaurada. Si se añadieron o eliminaron archivos desde la copia de seguridad, restaure también la copia del bucket.

## Copia de seguridad y restauración { #backup-and-restore }

Qué conservar y las reglas de una restauración son las de [Copia de seguridad y restauración](operations.md#copia-de-seguridad-y-restauracion). En Kubernetes:

- **Base de datos.** Use las copias de seguridad de su servicio PostgreSQL, o un volcado: `pg_dump -Fc -f kadratis.dump kanap` como administrador de PostgreSQL.
- **Archivos.** Copie el bucket con las herramientas de su almacenamiento, o con `rclone` como muestra la página Operaciones.
- **Configuración.** Conserve su archivo de valores y el contenido del Secret fuera del clúster. Contienen todos los secretos de la instalación.

`helm uninstall kadratis -n kadratis` elimina todos los objetos del release. La base de datos y el bucket quedan como están.

### Restauración { #restore }

Con la API detenida (paso 1 de [Volver atrás](#roll-back)), vuelva a crear la base de datos con el rol de aplicación como propietario y restaure el volcado como administrador de PostgreSQL:

```bash
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'DROP DATABASE IF EXISTS kanap WITH (FORCE)' -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0'
pg_restore -d kanap kadratis.dump
```

Ejecute `pg_restore` sin `--no-owner`, y cree primero el rol `kanap_data_limited` si usa el acceso a los datos por ámbito: la sección [Restauración](operations.md#restauracion) de la página Operaciones explica ambas cosas y da las comprobaciones posteriores a la restauración. Después vuelva a la versión anterior y arranque la API (pasos 3 y 4 de [Volver atrás](#roll-back)).

## Sondas y paradas { #probes-and-stops }

| Contenedor | Sonda | Valores |
|------------|-------|---------|
| `migrate` | ninguna | Se ejecuta una vez en cada arranque del pod de la API, dure lo que dure. |
| `api` | arranque: `GET /health` | Cada 5 segundos, durante dos minutos como máximo: el primer arranque sobre una base de datos nueva crea la organización. |
| `api` | actividad: `GET /health` | Cada 10 segundos. |
| `api` | disponibilidad: `GET /health/ready` | Cada 5 segundos, 3 segundos para responder. Responde `503` cuando la base de datos no responde o hay una migración pendiente: la API deja entonces de recibir tráfico y no se reinicia. |
| `web` | actividad y disponibilidad: `GET /` | Cada 10 y 5 segundos. |

[Monitorización](operations.md#monitorizacion) explica las respuestas de `/health` y `/health/ready`.

**Paradas.** Cuando un pod de la API o del contenedor web se detiene, primero espera 5 segundos (`preStopSeconds`), para que el servicio deje de enviarle conexiones nuevas. La API termina después sus peticiones en curso, sus correos en cola y sus tareas en segundo plano en curso. Con los valores por defecto, cada pod dispone de 35 segundos en total. `SHUTDOWN_DRAIN_TIMEOUT_MS` en `env` alarga la parte de la API, y el chart alarga en la misma medida el plazo del pod.

## Solución de problemas

| Síntoma | Causa | Qué hacer |
|---------|-------|-----------|
| `helm install` se detiene con `config.<name> is required` o `secrets.<name> is required` | Un valor obligatorio está vacío | Póngalo en el archivo de valores, o en su Secret con `existingSecret` |
| El pod de la API se queda en `Init` o `Init:CrashLoopBackOff` | Las migraciones fallan, o la base de datos no es accesible | Lea `kubectl -n kadratis logs deployment/kadratis-api -c migrate`, y la [tabla de solución de problemas](operations.md#solucion-de-problemas) de la página Operaciones para los mensajes `[entrypoint]` |
| `ImagePullBackOff` | Los nodos no llegan a `ghcr.io`, o el tag de la imagen no existe | Abra el acceso saliente a `ghcr.io`. Compruebe `image.api.tag` e `image.web.tag`: versión 26.12.1 o posterior |
| El pod de la API se ejecuta pero no está listo | `/health/ready` responde `503`: la base de datos no responde, o hay una migración pendiente | Lea `kubectl -n kadratis logs deployment/kadratis-api -c api` |
| `413` al subir un archivo, o `504` en una exportación larga | Los límites del controlador de ingress | Ponga las anotaciones de su controlador para 80 MB y 300 segundos |
| Todos comparten un mismo límite de inicio de sesión (`429` para muchos usuarios) | La dirección del cliente no llega a la API | Mantenga `RATE_LIMIT_TRUST_PROXY: "true"` y compruebe que el controlador de ingress envía `X-Forwarded-For` |
| Un valor modificado de su propio Secret no tiene efecto | La API lee su Secret al arrancar | `kubectl -n kadratis rollout restart deployment/kadratis-api` |
