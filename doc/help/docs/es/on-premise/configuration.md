# Configuración on-premise

Esta guía describe las variables de entorno de una instalación on-premise. La [Referencia de la configuración](configuration-reference.md) enumera cada variable, con su valor predeterminado y el momento en que se aplica un cambio.
Hay una plantilla completa en `infra/.env.onprem.example`. Cópiela a `.env` en la raíz del repositorio y haga que solo su propietario pueda leerla (`chmod 600 .env`): contiene todos los secretos de la instalación.

Un cambio en `.env` se aplica cuando el contenedor de la API se vuelve a crear. Ejecute esto después de cada cambio:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

`docker compose -f infra/compose.onprem.yml restart api` conserva los valores anteriores.

**Administración → Instalación → Archivo de configuración** muestra los valores que la API leyó al iniciar y el origen de cada uno, con los secretos ocultos ([Archivo de configuración](configuration-file.md)).

## Obligatorio: modo de despliegue

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `DEPLOYMENT_MODE` | **Debe ser `single-tenant`** en los despliegues on-premise | `single-tenant` |

Escriba `single-tenant` o `multi-tenant`. Deje la variable sin definir para multi-tenant, el valor predeterminado de la nube. Cualquier otro valor, incluido un error como `single_tenant`, detiene la API al arrancar. El mensaje nombra los valores aceptados.

## Opcional: identidad del espacio de trabajo

| Variable              | Obligatoria | Valor predeterminado | Descripción                                                  |
| --------------------- | -------- | ----------------- | --------------------------------------------------------------- |
| `DEFAULT_TENANT_SLUG` | No       | `default`         | Identificador interno del espacio de trabajo (apto para URL, en minúsculas) |
| `DEFAULT_TENANT_NAME` | No       | `My Organization` | El nombre inicial del espacio de trabajo, que se muestra en el encabezado, la pestaña del navegador y los correos electrónicos ([dónde aparece](../branding.md#donde-aparece-el-nombre-del-espacio-de-trabajo)) |
| `DEFAULT_TENANT_LANGUAGE` | No | `en` | El idioma de las dimensiones analíticas con las que empieza el espacio de trabajo: `en`, `fr`, `de` o `es` |

En el primer arranque, Kadratis crea un espacio de trabajo con estos valores. Los valores predeterminados sirven para la mayoría de los despliegues. Una instalación nueva recibe también el plan de cuentas IFRS predeterminado, definido como su plan predeterminado y de consolidación (actualizar una instalación existente no lo añade).

Defínalos antes del primer arranque:

- Cambiar `DEFAULT_TENANT_SLUG` más tarde hace que Kadratis cree un segundo espacio de trabajo vacío y sirva ese. El primer espacio de trabajo permanece en la base de datos, fuera de alcance.
- Cambiar `DEFAULT_TENANT_NAME` más tarde no tiene ningún efecto. Un administrador cambia el nombre del espacio de trabajo en **Administración → Personalización**. La dirección del espacio de trabajo sigue igual.
- Cambiar `DEFAULT_TENANT_LANGUAGE` más tarde no tiene ningún efecto: las dimensiones conservan sus nombres. Puede cambiarles el nombre en **Datos maestros > Dimensiones analíticas**.

Para dar a Kadratis la imagen de su organización, defina su nombre, su logotipo y sus colores en **Administración → Personalización**.

## Obligatorio: credenciales de administrador

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `ADMIN_EMAIL` | Correo de la primera cuenta de administrador | `admin@company.com` |
| `ADMIN_PASSWORD` | Contraseña de la primera cuenta de administrador. Use un valor propio de 12 caracteres o más (ver más abajo) | `ChangeMe123!` |
| `JWT_SECRET` | Clave de firma de los tokens de inicio de sesión. Genérela con `openssl rand -hex 32` (32 caracteres o más) | 64 caracteres hexadecimales |
| `APP_BASE_URL` | La dirección exacta en la que los usuarios abren Kadratis: esquema, host y puerto cuando no es el estándar (se usa en todos los enlaces que envía Kadratis) | `https://kadratis.company.com` |
| `CORS_ORIGINS` | La dirección exacta en la que los usuarios abren Kadratis, separadas por comas si hay varias (orígenes de navegador autorizados a llamar a la API) | `https://kadratis.company.com` |

**Elija la contraseña del administrador.** El valor de ejemplo de la tabla es público. Sustitúyalo por un valor propio de 12 caracteres o más, por ejemplo la salida de `openssl rand -base64 18`. Un valor de ejemplo o uno más corto hace que la API muestre una advertencia `[SECURITY]` en cada arranque hasta que se cambie la contraseña de la cuenta. Un `JWT_SECRET` de menos de 32 caracteres, o copiado de un ejemplo, también muestra una advertencia `[SECURITY]`.

**La cuenta de administrador se crea una sola vez.** Kadratis lee `ADMIN_EMAIL` y `ADMIN_PASSWORD` en el primer arranque y crea la cuenta. Después:

- Cambiar cualquiera de las dos variables no cambia nada mientras exista un administrador activo. Cambie la contraseña en **Mi cuenta** → **Seguridad**, o con **Contraseña olvidada** en la página de inicio de sesión cuando el envío de correo está configurado.
- Si no queda ningún administrador activo (todos desactivados, o ninguno tiene el rol Administrador), el siguiente arranque restablece la cuenta `ADMIN_EMAIL` como administrador habilitado. Su contraseña actual se mantiene. Si la cuenta no existe, se crea con `ADMIN_PASSWORD`.
- Si `ADMIN_EMAIL` o `ADMIN_PASSWORD` está vacío, no se crea ninguna cuenta y el registro no dice nada al respecto.

**Dirección de la aplicación (`APP_BASE_URL`).** Los correos de restablecimiento de contraseña y de invitación, los correos de notificación, la redirección del inicio de sesión con Microsoft Entra y los enlaces de las exportaciones parten todos de `APP_BASE_URL`. Escriba la dirección exactamente como la escriben los usuarios, con el puerto cuando no es 443 para HTTPS u 80 para HTTP (por ejemplo `https://kadratis.company.com:8443`). Kadratis no lee las cabeceras `Host` ni `X-Forwarded-Host` de una solicitud para construir estos enlaces, salvo en una máquina de desarrollo local (`APP_ENV=development`). Sin `APP_BASE_URL`:

- el restablecimiento de contraseña, la invitación y el inicio de sesión con Microsoft Entra responden "application URL is not configured: set APP_BASE_URL";
- los recordatorios programados se omiten, con una línea en el registro de la API.

**Orígenes de navegador autorizados (`CORS_ORIGINS`).** `CORS_ORIGINS` controla qué direcciones web pueden llamar a la API desde un navegador. Indique la dirección exacta: esquema, host y puerto cuando no es el estándar.

```bash
# La misma dirección que APP_BASE_URL
CORS_ORIGINS=https://kadratis.company.com
```

Kadratis también acepta, sin ninguna entrada en `CORS_ORIGINS`:

- la dirección de la aplicación (`APP_BASE_URL`);
- la dirección de la propia solicitud: el host y el puerto de la dirección del navegador coinciden con la cabecera `Host` que llega a Kadratis. Cuando su proxy inverso transmite `Host` sin el puerto, cuenta el mismo nombre de host en cualquier puerto, salvo con `APP_ENV=production`. En producción, añada a `CORS_ORIGINS` la dirección exacta con su puerto.

Una solicitud desde cualquier otra dirección recibe una respuesta 403 y la API registra una línea `[CORS] Rejected origin` por dirección y por minuto. Las solicitudes de renovación de sesión y de cierre de sesión siguen la misma regla: una renovación o un cierre de sesión enviados desde una dirección no autorizada se rechazan con 403.

Un patrón como `https://*.company.com` funciona en una instalación single-tenant y permite toda dirección que coincida con él. La API muestra una advertencia al arrancar: sustituya el patrón por la dirección exacta.

Si faltan a la vez `CORS_ORIGINS` y la dirección de la aplicación (`APP_BASE_URL`) y `APP_ENV` no está definido, se permiten todos los orígenes, y la API muestra una advertencia al arrancar. Defina ambos: `APP_ENV=production` los hace obligatorios.

## Opcional: modo de ejecución (`APP_ENV`)

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `APP_ENV` | Modo de ejecución de la API: `production`, `development` o sin definir | *sin definir* |

`APP_ENV` tiene tres estados:

| Estado | Valores | Qué cambia |
|-------|--------|--------------|
| Producción | `production`, `prod` | La API se niega a arrancar sin `APP_BASE_URL` y `CORS_ORIGINS`. La cookie de sesión se marca siempre como Secure, así que solo funciona por HTTPS. |
| Desarrollo | `development`, `dev`, `local`, `test` | Facilidades para un puesto de trabajo: los enlaces pueden seguir un host de desarrollo local, se permiten todos los orígenes cuando `CORS_ORIGINS` está vacío y se acepta `PLATFORM_ADMIN_EMAILS=*`. No lo use en un servidor. |
| Sin especificar | cualquier otro valor, o sin `APP_ENV` | Las mismas reglas de enlaces y de orígenes que en producción. La falta de `APP_BASE_URL` o de `CORS_ORIGINS` produce una advertencia al arrancar y la API arranca igualmente. La cookie de sesión sigue a la solicitud: Secure cuando la solicitud llega por HTTPS. |

Defina `APP_ENV=production` cuando los usuarios accedan a Kadratis por HTTPS, que es la configuración documentada. Si `NODE_ENV` está definido y `APP_ENV` no, Kadratis lee `NODE_ENV` en su lugar.

**Comprobaciones al arrancar.** La API se niega a arrancar si `DEPLOYMENT_MODE` tiene un valor distinto de `single-tenant`, `multi-tenant` o sin definir, si `JWT_SECRET` o `DATABASE_URL` falta o está vacío y, con `APP_ENV=production`, si falta `APP_BASE_URL` o `CORS_ORIGINS`. Antes de cualquier migración, también comprueba el rol de PostgreSQL de `DATABASE_URL`. Un rol dedicado con `SUPERUSER` o `BYPASSRLS` se cambia primero a `NOSUPERUSER NOBYPASSRLS`. Un rol protegido como `postgres` con alguno de esos atributos detiene el arranque y no se ejecuta ninguna migración (consulte «Obligatorio: base de datos» más abajo).

## Qué muestra el registro de la API al arrancar

Lea el registro de la API después de cada arranque y de cada cambio en `.env`:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
```

El filtro conserva las líneas siguientes y omite los detalles del framework. Sin él, `docker compose -f infra/compose.onprem.yml logs api` lo muestra todo. En [Kubernetes](installation-kubernetes.md), las líneas de las migraciones (`[entrypoint] Migrations complete ...`) están en el registro del contenedor `migrate` (`kubectl -n kadratis logs deployment/kadratis-api -c migrate`), y las demás líneas en el registro del contenedor `api` (`-c api`).

**Orden.** Las líneas que escribe el propio Kadratis (`[entrypoint]`, `[VERSION]`, `[ENV]`, `[SECRETS]`, `[RATE-LIMIT]`, `[CORS]`, `[DB]`, `[on-prem]`, `[SECURITY]`, `[DATA-ACCESS]`, `[markdown]`) aparecen primero. Les siguen las líneas del framework (`Starting Nest application...`, correo, trabajos programados, `Nest application successfully started`). La línea `[DB] pool budget` aparece la última. Con `API_WORKERS` por encima de 1, las líneas `[cluster]` nombran los procesos de la API, y las líneas del framework aparecen una vez por proceso. Al detenerse, las líneas `[shutdown]` indican cómo terminaron las peticiones en curso.

**Un primer arranque sin problemas** del [ejemplo de instalación](installation-example.md#7-descargar-e-iniciar) muestra estas líneas, en este orden (la primera línea `[SECRETS]` está abreviada aquí):

```
[entrypoint] Initializing DB (attempt 1/30) ...
[entrypoint] DB initialized. Running migrations...
[entrypoint] Migrations complete (394 executed).
[VERSION] Kadratis 26.10.8
[ENV] run mode: production
[SECRETS] token families: password-reset=derived-key provisioning=jwt-secret entra-state=derived-key (...)
[SECRETS] Access tokens must carry purpose="access" (legacy untyped access tokens: refused)
[RATE-LIMIT] Client address: taken from X-Forwarded-For behind 1 trusted proxy (RATE_LIMIT_TRUST_PROXY=true)
[CORS] Configured 1 origin pattern(s)
[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement
[on-prem] Default chart of accounts created
[on-prem] Created tenant 'default'
[on-prem] Created administrator account admin@example.internal: the workspace had no active administrator
[on-prem] Created default subscription (On-Prem)
[DATA-ACCESS] data-scoped access not installed (no kanap_data_limited role): nobody can be limited
[markdown] Text processing workers ready
... WARN [EmailService] No outbound email transport configured; email sending is disabled.
... Nest application successfully started
[DB] pool budget: 1 process × 20 connections = 20 of 87 usable (...)
```

El bloque omite las líneas de migración: en una instalación nueva, unos cientos de líneas que empiezan por `[Migration]` o `[migration:` siguen a `Running migrations...`. Algunas empiezan en cambio por el número de su migración, por ejemplo `[1854170000000] ...` o `[migration 1854350000000] ...`. Son informativas. En una base de datos nueva, algunas indican cambios en datos de referencia integrados o nombran un identificador de espacio de trabajo que no es el suyo: Kadratis mantiene un espacio de trabajo del sistema para las funciones de la plataforma. No requieren ninguna acción. `...` representa el prefijo `[Nest]` con el identificador del proceso y la hora, y el origen entre corchetes (por ejemplo `LOG [NestApplication]`). Algunas de estas líneas terminan con una duración como `+0ms`. La última línea de la salida filtrada es `[DB] pool budget ...`. Un registro guardado en un archivo puede contener códigos de color como `[33m`.

La línea `[DATA-ACCESS]` es normal cuando nadie está limitado a una parte de los datos. Tras el paso opcional del [acceso a los datos por ámbito](installation.md#optional-data-scoped-access), indica `data-scoped access available`. Una línea `data-scoped access unavailable, missing: ...` indica que el paso está incompleto: ejecútelo de nuevo y reinicie la API. Hasta entonces, las personas limitadas son rechazadas.

El número de migraciones cambia de una versión a otra. En los arranques siguientes es `0 executed` (o el número de migraciones nuevas tras una actualización), y las cuatro líneas de creación `[on-prem]` dejan paso a `Administrator account ... left unchanged`. La línea del correo depende de su configuración: con un transporte de correo, dice `LOG [EmailService] Email transport selected: ...` en lugar de la advertencia.

**Líneas que conviene conocer.**

| Línea | Significado |
|------|---------|
| `[entrypoint] Migrations complete (N executed).` | La base de datos está al día. N es el número de migraciones ejecutadas en este arranque. |
| `[VERSION] Kadratis <version>` | Informativa. La versión que ejecuta la API, la misma que el campo `version` de `/api/config/public`. |
| `[entrypoint] DB not ready (attempt N): ... Retrying in 2000ms...` | La API no puede llegar a la base de datos. Lo intenta 30 veces, con 2 segundos de intervalo, y después se detiene con `[entrypoint] DB not ready after 30 attempts: ...`. Compruebe `DATABASE_URL`, las reglas de PostgreSQL y `sslmode` (consulte [Obligatorio: base de datos](#obligatorio-base-de-datos)). |
| `[entrypoint] DATABASE_URL resolves to ... PostgreSQL role ...`, y después `[entrypoint] No migration ran.` | El rol de la aplicación tiene `SUPERUSER` o `BYPASSRLS` y Kadratis no pudo quitarlos. El arranque se detuvo antes de las migraciones. Siga el mensaje (consulte las reglas del rol en [Obligatorio: base de datos](#obligatorio-base-de-datos)). |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...`, y después la API termina con el código `1` | El rol de la aplicación tiene `SUPERUSER` o `BYPASSRLS` (`\du` en `psql` muestra los atributos), y con `SKIP_MIGRATIONS=true` nada los quitó antes de la API. Pida a un superusuario de PostgreSQL que ejecute el comando `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS` que da el mensaje, o ejecute el paso de migración, que los quita de un rol que tiene `SUPERUSER`: un rol que solo tiene `BYPASSRLS` no puede quitárselo a sí mismo. Para `postgres` u otro rol de administración del clúster, use un rol de aplicación dedicado. |
| `[entrypoint] A migration failed, not retried: ...` | Las líneas siguientes dan la explicación de PostgreSQL cuando la hay (`[entrypoint] Detail: ...`, `[entrypoint] Hint: ...`) y la instrucción SQL que falló (`[entrypoint] Failed statement: ...`). Las migraciones pendientes se revirtieron: ninguna de ellas está aplicada. Corrija la causa o despliegue la versión anterior. |
| `[ENV] run mode: ...` | Se muestra siempre. Indica el modo en que se ejecuta la API: `development`, `production` o `unspecified`. |
| `[ENV] APP_ENV is not set: production rules apply to links, browser origins and platform administration. Set APP_ENV=production (or development on a workstation).` | Se muestra en modo sin especificar (el mensaje indica el valor cuando `APP_ENV` tiene otro valor). Defina `APP_ENV=production` si los usuarios acceden a Kadratis por HTTPS. |
| `[CONFIG] APP_BASE_URL is not set: ...` | Se rechazan los correos de restablecimiento de contraseña y de invitación, los enlaces de las notificaciones y las redirecciones de inicio de sesión. Defina `APP_BASE_URL`. |
| `[CONFIG] APP_BASE_URL is not a valid http(s) address: ...` | El valor no es una dirección web. Escríbalo con `https://` o `http://`. |
| `[SECRETS] token families: ...` y `[SECRETS] Access tokens must carry purpose="access" ...` | Informativas. Indican de dónde procede cada clave de firma (nunca su valor). No hay nada que hacer. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY=true)` | Informativa. Indica cómo obtiene Kadratis la dirección del cliente. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY not set, single-tenant default; ...)` | Una advertencia. `RATE_LIMIT_TRUST_PROXY` no está definido. Defínalo (consulte [Opcional: avanzado](#opcional-avanzado)). |
| `[CORS] Configured N origin pattern(s)` | Informativa. N es el número de entradas de `CORS_ORIGINS`. |
| `[CORS] CORS_ORIGINS is not set: browsers are allowed only from APP_BASE_URL and from the address of each request. ...` | Defina `CORS_ORIGINS` con la dirección exacta que abren los usuarios. |
| `[CORS] CORS_ORIGINS and APP_BASE_URL are not set: browsers are allowed from every origin. ...` | Defina ambos. Entonces solo se permiten las direcciones configuradas. |
| `[CORS] CORS_ORIGINS entry ... is a pattern: it allows every address that matches it. ...` | Sustituya el patrón por la dirección exacta. |
| `[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement` | Informativa. La API usa el rol de aplicación. |
| `[on-prem] Default chart of accounts created`, `[on-prem] Created tenant '...'`, `[on-prem] Created administrator account ...`, `[on-prem] Created default subscription (On-Prem)` | Solo en el primer arranque. |
| `[on-prem] Administrator account ... left unchanged: the workspace has an active administrator` | Arranques siguientes. No hay nada que hacer. |
| `[on-prem] Restored ... as an enabled administrator: the workspace had no active administrator (password unchanged)` | Una advertencia. No quedaba ningún administrador activo, así que Kadratis restableció la cuenta `ADMIN_EMAIL`. |
| `[SECURITY] JWT_SECRET is shorter than 32 characters. ...` | Defina un valor aleatorio más largo (`openssl rand -hex 32`) y vuelva a crear la API: todo el mundo vuelve a iniciar sesión y los enlaces de restablecimiento de contraseña pendientes dejan de funcionar. |
| `[SECURITY] JWT_SECRET is an example value from the documentation. ...` | Defina un valor aleatorio propio (`openssl rand -hex 32`) y vuelva a crear la API: todo el mundo vuelve a iniciar sesión y los enlaces de restablecimiento de contraseña pendientes dejan de funcionar. |
| `[SECURITY] The account of ADMIN_EMAIL still has the password from ADMIN_PASSWORD, which is an example value from the documentation or shorter than 12 characters. ...` | Cambie la contraseña del administrador en la aplicación, o siga [Restablecimiento de contraseña](operations.md#restablecimiento-de-contrasena). La línea desaparece cuando se cambia la contraseña. |
| `[markdown] Text processing workers ready` | Informativa. La API puede guardar textos con formato (descripciones, comentarios). Cuando la línea indica `the text processing workers could not start` en su lugar, la API rechaza guardar textos con formato y lo vuelve a intentar cada pocos segundos: las líneas anteriores indican el motivo. |
| `LOG [EmailService] Email transport selected: smtp (<host>:<port>, secure=false)` | El correo está activo, a través del relay SMTP indicado. `secure=true` significa TLS implícito (`SMTP_SECURE`). Con Resend, la línea termina con `selected: resend`. Para probarlo, consulte [Probar el correo](#probar-el-correo). |
| `WARN [EmailService] No outbound email transport configured; email sending is disabled.` | No hay ningún transporte de correo definido. Las invitaciones, el restablecimiento de contraseña y las notificaciones no envían nada. Consulte [Opcional: correo con SMTP](#opcional-correo-con-smtp-solo-single-tenant-on-premise). |
| `[DB] pool budget: ...` | Informativa. Una advertencia `pool budget exceeded` indica que `API_WORKERS` × `DB_POOL_MAX` es demasiado alto para el `max_connections` de PostgreSQL. |

## Actualizar una instalación anterior a la versión 26.10.1

La primera versión oficial, 26.10.1, cambia la forma en que Kadratis construye los enlaces y los orígenes de navegador que acepta. Antes de actualizar una instalación más antigua, revise su archivo `.env`:

1. Defina `APP_BASE_URL` con la dirección exacta que abren los usuarios (esquema, host y puerto cuando no es el estándar). Es la única fuente de los enlaces de los correos, las redirecciones de inicio de sesión y las exportaciones. Las cabeceras de la solicitud ya no los modifican. Sin ella, el restablecimiento de contraseña, la invitación y el inicio de sesión con Microsoft Entra dejan de funcionar, y los recordatorios programados se omiten.
2. Ponga esa dirección exacta en `CORS_ORIGINS`, en lugar de cualquier patrón. Si su proxy no conserva la cabecera `Host`, o si la dirección usa un puerto no estándar, el origen exacto con su puerto es obligatorio.
3. Defina `APP_ENV=production` solo si los usuarios acceden a Kadratis por HTTPS. La cookie de sesión lleva entonces siempre el atributo Secure y la API se niega a arrancar sin `APP_BASE_URL` y `CORS_ORIGINS`.
4. Tras la actualización, lea las líneas `[ENV]`, `[CONFIG]` y `[CORS]` del registro de la API y corrija cada advertencia.
5. Las solicitudes de renovación de sesión y de cierre de sesión desde una dirección no autorizada reciben ahora 403, y `PLATFORM_ADMIN_EMAILS=*` solo se acepta cuando `APP_ENV` tiene un valor de desarrollo.

Otros cambios visibles:

- Si `APP_BASE_URL` empieza por `app.`, el inicio de sesión con Microsoft Entra y los enlaces de la base de conocimiento usan la dirección exactamente como está configurada.
- Sin `CORS_ORIGINS` ni dirección de la aplicación, y con `APP_ENV` sin definir, no cambia nada: se siguen permitiendo todos los orígenes y la API muestra una advertencia.
- Sin `CORS_ORIGINS` pero con una dirección de la aplicación, fuera del desarrollo, solo se permiten la dirección de la aplicación y la dirección de la solicitud (antes: todos los orígenes).
- El correo de prueba de la revisión semanal devuelve un error cuando no hay ninguna dirección de la aplicación configurada.

## Obligatorio: base de datos

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `DATABASE_URL` | Cadena de conexión de PostgreSQL | `postgres://kanap:<password>@host.docker.internal:5432/kanap?sslmode=disable` |

**Requisitos de la base de datos:**

- PostgreSQL 16 o superior (se prueban la 16 y la 18)
- Extensiones: `citext`, `pgcrypto`, `uuid-ossp`, `pg_trgm`, `unaccent`. En PostgreSQL 16, las cinco son extensiones de confianza (trusted): las migraciones las crean cuando el rol de aplicación es propietario de la base de datos o tiene en ella el derecho `CREATE`. Si no, créelas de antemano con un rol que tenga ese derecho. Un servicio PostgreSQL gestionado puede listar las extensiones que permite: permita primero estas cinco.
- El usuario necesita permisos CREATE TABLE / ALTER TABLE para las migraciones
- Recomendado: base de datos dedicada
- `DATABASE_URL` debe usar un rol de aplicación dedicado
- Recomendado: crear el rol de aplicación como `NOSUPERUSER NOBYPASSRLS` desde el principio

**Preparación de la base de datos (ejemplo):**

```sql
-- 1. Crear la base de datos y el rol de aplicación dedicado
--    (ALL PRIVILEGES incluye CREATE: las migraciones crean las extensiones)
CREATE DATABASE kanap;
CREATE USER kanap WITH PASSWORD '<password>' NOSUPERUSER NOBYPASSRLS;
GRANT ALL PRIVILEGES ON DATABASE kanap TO kanap;

-- 2. Conectarse a la base de datos kanap y conceder los permisos sobre el esquema (para las migraciones)
\c kanap
GRANT ALL ON SCHEMA public TO kanap;
```

En cada arranque, antes de las migraciones, Kadratis cambia el rol de aplicación a `NOSUPERUSER NOBYPASSRLS` cuando tiene, o recupera, alguno de esos atributos. Si `DATABASE_URL` apunta a un rol protegido de administración del clúster (`postgres`, un nombre que empieza por `pg_` o el rol que creó el clúster) con alguno de esos atributos, el arranque se detiene antes de las migraciones y debe pasar a un rol de aplicación dedicado. Si PostgreSQL rechaza el cambio, por ejemplo para un rol `BYPASSRLS` que no es superusuario, el arranque también se detiene antes de las migraciones. El registro indica entonces el comando `ALTER ROLE "<role>" NOSUPERUSER NOBYPASSRLS` que debe ejecutar como superusuario de PostgreSQL.

**La contraseña en la URL.** La contraseña forma parte de la URL. Una contraseña que contiene `@ : / # ?` o `%` rompe la URL si no codifica esos caracteres con porcentajes. Genere la contraseña con `openssl rand -hex 24`: las letras y las cifras no necesitan codificación. Lo mismo se aplica a cualquier secreto que ponga en una URL.

**Cifrado de la conexión (`sslmode`).** El final de la URL indica cómo se comunica la API con PostgreSQL:

| Valor | Úselo cuando |
|-------|-------------|
| `sslmode=disable` | PostgreSQL se ejecuta en el mismo servidor que Kadratis (el ejemplo de instalación). El tráfico no sale del servidor. |
| `sslmode=require` | PostgreSQL es un servidor aparte o un servicio gestionado cuyo certificado procede de una autoridad pública. La API verifica el certificado. |
| `sslmode=no-verify` | La conexión está cifrada, pero la API no verifica el certificado. Úselo para un certificado privado o autofirmado. |

`require` verifica el certificado por completo. Un servidor con un certificado privado o autofirmado hace entonces que la API no arranque: lo intenta 30 veces y se detiene. Si la autoridad de su empresa firmó ese certificado, haga que la API confíe en la autoridad (consulte [Certificados de una autoridad interna](#opcional-certificados-de-una-autoridad-interna)) y mantenga `require`. En otro caso, use `no-verify`. Sin ningún `sslmode`, la conexión no está cifrada.

## Obligatorio: almacenamiento

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `S3_ENDPOINT` | Endpoint compatible con S3 | `https://s3.amazonaws.com` |
| `S3_BUCKET` | Nombre del bucket (debe existir) | `kanap-files` |
| `S3_REGION` | Región | `us-east-1` |
| `AWS_ACCESS_KEY_ID` | Clave de acceso | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | Clave secreta | `secret` |
| `S3_FORCE_PATH_STYLE` | `true` para RustFS, MinIO, Garage y la mayoría de los almacenamientos autoalojados; `false` para AWS S3 y Cloudflare R2 | `false` |

**Región.** Sin `S3_REGION`, Kadratis usa `nbg1`. Use `us-east-1` con RustFS. Un proveedor puede exigir su propia región (la que muestra en su consola). Con Garage, la región debe ser la definida en su configuración. Una región incorrecta produce errores como "Authorization header malformed".

**Requisitos del bucket:**

- Cree el bucket antes de arrancar Kadratis (no se crea automáticamente). Un `S3_BUCKET` ausente se nombra en una advertencia `[CONFIG]` al arrancar. Un bucket que no existe en el almacenamiento se manifiesta en la primera subida o descarga.
- Kadratis llama a `PutObject`, `GetObject`, `HeadObject`, `DeleteObject` y `ListObjectsV2`, todo en ese único bucket. No construye ningún enlace prefirmado. Los permisos correspondientes son `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` y `s3:ListBucket`.

**Cifrado en reposo.** Kadratis pide al almacenamiento que cifre cada subida (cifrado del lado del servidor `AES256`). Un almacenamiento que no lo admite hace que la API escriba la advertencia `PutObject fallback used: provider rejected explicit SSE header; upload retried without SSE request header` y guarde el archivo tal como se envió. RustFS acepta la solicitud cuando `RUSTFS_SSE_S3_MASTER_KEY` está definido, como hace el [ejemplo de instalación](installation-example.md#5-almacenamiento-de-objetos-rustfs). Guarde esa clave con la copia de seguridad de la configuración: los archivos cifrados con ella no pueden leerse sin ella.

Kadratis usa el cliente S3 del AWS SDK v3; se admite cualquier proveedor con un comportamiento compatible con S3.

**Almacenamientos compatibles:**

- RustFS (`S3_ENDPOINT=http://host.docker.internal:9000`, `S3_FORCE_PATH_STYLE=true`), usado en el ejemplo de instalación
- AWS S3 (`S3_ENDPOINT=https://s3.amazonaws.com`, `S3_FORCE_PATH_STYLE=false`)
- Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`)
- Hetzner Object Storage (`https://<region>.your-objectstorage.com`)
- Garage (`S3_FORCE_PATH_STYLE=true`, región según su configuración)
- Un MinIO existente (`S3_FORCE_PATH_STYLE=true`). MinIO ya no publica nuevas descargas ni imágenes, así que las instalaciones nuevas usan otro almacenamiento. Una instalación que ya funciona con MinIO sigue funcionando con Kadratis: no hay nada que cambiar.

## Opcional: correo con Resend

Puede configurar Resend en la página [Correo electrónico](../email.md) (**Administración → Instalación → Correo electrónico**) en lugar del archivo. En cuanto el archivo define una de las dos variables siguientes, la página muestra la configuración de Resend bloqueada y el archivo elige el proveedor.

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `RESEND_API_KEY` | Clave API de Resend | `re_xxxxx` |
| `RESEND_FROM_EMAIL` | Dirección del remitente. Defínala con una dirección que su cuenta de Resend pueda usar como remitente: sin ella, el correo sale de una dirección de Kadratis. | `Kadratis <noreply@company.com>` |

Si no está configurado, Kadratis puede enviar correo igualmente por SMTP en los despliegues single-tenant. Si no hay ni Resend ni SMTP configurados, en el archivo o en la página Correo electrónico, las funciones de correo están desactivadas, incluidas las invitaciones de usuarios y el restablecimiento de contraseña. Consulte [Restablecimiento de contraseña](operations.md#restablecimiento-de-contrasena) para la alternativa.

## Opcional: correo con SMTP (solo single-tenant / on-premise)

SMTP solo se admite con `DEPLOYMENT_MODE=single-tenant`. Los despliegues multi-tenant/en la nube siguen usando Resend.

Puede configurar el servidor SMTP en la página [Correo electrónico](../email.md) (**Administración → Instalación → Correo electrónico**) en lugar del archivo, sin reinicio. En cuanto el archivo define una de las variables siguientes, la página muestra todo el servidor SMTP bloqueado y el archivo elige el proveedor. Una contraseña introducida en la página necesita `SETTINGS_ENCRYPTION_SECRET` (consulte [Opcional: funciones de IA](#opcional-funciones-de-ia)).

| Variable        | Descripción                          | Ejemplo                       |
| --------------- | ------------------------------------ | ----------------------------- |
| `SMTP_HOST`     | Nombre de host del servidor SMTP     | `smtp.company.com`            |
| `SMTP_PORT`     | Puerto SMTP                          | `587`                         |
| `SMTP_USER`     | Usuario SMTP                         | `kanap`                       |
| `SMTP_PASSWORD` | Contraseña SMTP                      | `secret`                      |
| `SMTP_FROM`     | Dirección del remitente              | `Kadratis <noreply@company.com>` |
| `SMTP_SECURE`   | `true` para TLS implícito (465), `false` para STARTTLS o conexión sin cifrar (587/25) | `false` |

Notas:

- `SMTP_HOST` y `SMTP_FROM` son obligatorios los dos. Con solo uno de ellos, SMTP permanece desactivado.
- `SMTP_USER` y `SMTP_PASSWORD` van juntos: defina ambos, o deje ambos sin definir para los relays que confían en el host o la IP de origen. Definir solo uno impide que la API arranque.
- Si `SMTP_SECURE` no está definido, Kadratis usa `true` para el puerto `465` y `false` en los demás casos.
- Si el archivo configura a la vez SMTP y Resend en modo single-tenant, SMTP tiene prioridad. En la página Correo electrónico, elige **Enviar mediante**.
- `SMTP_FROM` debe ser una dirección que su servidor SMTP pueda usar como remitente.
- Un relay en el propio servidor de Kadratis: defina `SMTP_HOST=host.docker.internal`, que es la forma en que el contenedor de la API llega al servidor. El relay debe escuchar en la dirección del puente Docker (`172.17.0.1` por defecto). Un relay instalado en el servidor también necesita una regla de cortafuegos que permita su puerto desde las redes Docker (ver el comando más abajo). Un relay que se ejecuta como contenedor Docker con un puerto publicado no la necesita.
- La dirección `172.17.0.1` solo existe cuando Docker está en marcha. Un relay instalado en el servidor que escucha en ella debe arrancar después de Docker, como hace el almacenamiento en el [ejemplo de instalación](installation-example.md#5-almacenamiento-de-objetos-rustfs). Con systemd, cree el archivo `/etc/systemd/system/<relay service>.service.d/override.conf` (con el nombre del servicio del relay en lugar de `<relay service>`) con dos líneas, `[Unit]` y después `After=docker.service`, y ejecute `sudo systemctl daemon-reload`.
- Un relay cuyo certificado TLS procede de la autoridad de su empresa necesita esa autoridad: consulte [Certificados de una autoridad interna](#opcional-certificados-de-una-autoridad-interna).
- Si el correo sale de su red, configure SPF, DKIM y DMARC en el dominio del remitente con su administrador de correo o su proveedor.

**Perfiles SMTP habituales**

Relay interno sin autenticación:

```env
SMTP_HOST=mail.company.local
SMTP_PORT=25
SMTP_SECURE=false
SMTP_FROM=Kadratis <noreply@company.com>
```

Relay o proveedor con autenticación:

```env
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Envío SMTP de Microsoft 365:

```env
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Use el perfil de Microsoft 365 solo si SMTP AUTH está permitido para el buzón y para el inquilino.

**Un relay en el servidor de Kadratis.** Permita que el contenedor de la API llegue a él. Indique el puerto de su relay en la primera línea:

```bash
SMTP_PORT=25   # el SMTP_PORT de .env
sudo ufw allow from 172.16.0.0/12 to any port "$SMTP_PORT" proto tcp
```

Esta regla es para un relay instalado en el servidor. Un relay que se ejecuta en un contenedor Docker con un puerto publicado no necesita ninguna regla: Docker publica sus puertos al margen de `ufw`.

### Probar el correo

Después de cambiar las variables de correo del archivo, vuelva a crear la API (`docker compose -f infra/compose.onprem.yml up -d api`). El registro de la API muestra entonces `Email transport selected` (consulte [Qué muestra el registro de la API al arrancar](#que-muestra-el-registro-de-la-api-al-arrancar)). Un cambio hecho en la página Correo electrónico se aplica de inmediato.

Para enviar un mensaje de prueba, abra **Administración → Instalación → Correo electrónico** y elija **Probar** en la tarjeta de su proveedor. Kadratis envía un mensaje a su propia dirección de inicio de sesión, con los valores de la tarjeta, e indica en la tarjeta el motivo de un fallo. Consulte [Probar](../email.md#probar).

Cuando falla el envío de una invitación o de un restablecimiento de contraseña, el mensaje no llega y el registro de la API contiene una línea `ERROR` con el motivo. Para un relay cuyo certificado no reconoce la API, el motivo es `unable to verify the first certificate` (o `self-signed certificate`) y el código es `ESOCKET`. La API no confía en la autoridad que firmó el certificado del relay: consulte [Certificados de una autoridad interna](#opcional-certificados-de-una-autoridad-interna). Instalar la autoridad en el propio servidor no cambia nada en el contenedor.

## Opcional: certificados de una autoridad interna

La API verifica el certificado de cada servidor al que se conecta por TLS. Su relay SMTP, un servidor PostgreSQL con `sslmode=require` o un almacenamiento S3 por HTTPS pueden usar un certificado firmado por la autoridad propia de su empresa. La API rechaza entonces la conexión hasta que confíe en esa autoridad. Entréguele el certificado de la autoridad, como archivo PEM:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

- El archivo contiene la autoridad raíz, seguida de las autoridades intermedias cuando sus servidores no las envían. Ponga solo certificados, ninguna clave privada.
- El modo `644` permite que la API lea el archivo. El certificado de una autoridad es público.
- Git ignora los archivos de `infra/certs/`, así que una actualización los deja en su sitio.
- Su autoridad se añade a las públicas: las conexiones a los servicios públicos siguen funcionando.

Compruebe que la API lee el archivo:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'require("tls").createSecureContext()' </dev/null
```

El comando no muestra nada cuando todo está bien. Una línea que empieza por `Warning: Ignoring extra certs from` indica que la API no puede leer el archivo: compruebe la ruta en `.env`, el nombre del archivo y su modo. El registro de la API muestra la misma línea después de su primera conexión TLS.

## Opcional: SSO con Entra

Consulte la guía dedicada: [SSO con Microsoft Entra](sso-entra.md).

Trata el registro de la aplicación, los permisos delegados y de aplicación, y la sincronización diaria del directorio, que actualiza los atributos de los usuarios y desactiva las cuentas eliminadas del directorio. Las variables son `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` y `ENTRA_REDIRECT_URI`; las cuatro son necesarias. También pueden introducirse en **Administración → Autenticación**, y el archivo prevalece sobre la página. Cuando el archivo define algunas pero no todas, la API nombra las que faltan en una advertencia `[CONFIG]` al arrancar. Sin `ENTRA_REDIRECT_URI`, el URI de redirección es `APP_BASE_URL` seguido de `/api/auth/entra/callback`. La API necesita acceso saliente a `login.microsoftonline.com` y `graph.microsoft.com`.

## Opcional: SSO con OpenID Connect

Consulte la guía dedicada: [SSO con OpenID Connect](sso-openid-connect.md).

Las personas inician sesión con su propio servidor OpenID Connect, por ejemplo Keycloak. Todo se ajusta en **Administración → Autenticación**: no hay ninguna variable específica. La instalación necesita tres cosas:

- `APP_BASE_URL`, a partir de la cual se construye la dirección de retorno.
- `SETTINGS_ENCRYPTION_SECRET`, que cifra el secreto de cliente. Genérelo con `openssl rand -hex 32`.
- Acceso saliente de la API a su servidor por HTTPS. Si una autoridad interna firma su certificado, añada esa autoridad como se describe en [Certificados de una autoridad interna](#opcional-certificados-de-una-autoridad-interna).

## Opcional: funciones de IA

Todas las funciones de IA están desactivadas por defecto en una instalación on-premise. Tres interruptores las activan, y un secreto permite a Kadratis guardar las claves de su proveedor de IA.

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `AI_CHAT_ENABLED` | Activa el [asistente de chat Kad](../ai-assistant.md) para la instalación. | `false` |
| `AI_MCP_ENABLED` | Activa el servidor MCP: claves API y conexiones sin clave. Consulte [Conectar asistentes de IA mediante MCP](#connecting-ai-assistants-over-mcp). | `false` |
| `AI_SETTINGS_ENABLED` | Abre **Administración → Inteligencia artificial** (modelos IA, configuración de Kad) y los [agentes](../agents-overview.md) a los administradores. Sin ella, nadie puede configurar un proveedor. | `false` |
| `SETTINGS_ENCRYPTION_SECRET` | Secreto que cifra las claves de proveedor, los tokens de conexión, la contraseña SMTP y la clave de Resend que introduce en Kadratis. Genérelo con `openssl rand -hex 32`. Su nombre anterior, `AI_SETTINGS_ENCRYPTION_SECRET`, sigue funcionando. | *sin definir* |

Notas:

- Sin `SETTINGS_ENCRYPTION_SECRET`, Kadratis se niega a guardar una clave de proveedor ("AI secret storage is not configured on this instance"), una contraseña SMTP o una clave de Resend. Cuando ya hay claves guardadas, la API lo indica en su registro al arrancar.
- Cambiar `SETTINGS_ENCRYPTION_SECRET` más tarde hace ilegibles las claves guardadas. Guárdelo con `.env` y vuelva a introducir las claves si lo pierde.
- Si su `.env` todavía usa `AI_SETTINGS_ENCRYPTION_SECRET`, conserve esa variable o cámbiele el nombre manteniendo el mismo valor. La API no arranca si los dos nombres están definidos con valores distintos.
- Una instalación on-premise no incluye ningún modelo: usted añade su propio proveedor o servidor de modelos en **Administración → Inteligencia artificial → Modelos IA**. Consulte [Modelos IA](../ai-models.md) y [Configuración de Kad](../ai-settings.md). Cada espacio de trabajo tiene también allí sus propios interruptores.
- La API necesita acceso saliente al proveedor que elija (consulte [Reglas de cortafuegos](#reglas-de-cortafuegos)).

### Conectar asistentes de IA mediante MCP { #connecting-ai-assistants-over-mcp }

Con `AI_MCP_ENABLED=true`, los asistentes de IA leen los datos de Kadratis a través de su servidor MCP, en `https://<su-nombre>/api/ai/mcp`. Cada espacio de trabajo activa además MCP en **Administración → Inteligencia artificial → Kad**. Los usuarios se conectan de una de dos formas, comparadas en [Conexión o clave API](../ai-settings.md#connection-or-api-key):

- **Clave API**: un administrador crea una clave en Kadratis y el usuario la pega en el cliente (Claude Code, Cursor, scripts). Solo necesita un cliente que llegue al servidor, por HTTPS o por HTTP simple dentro de su red.
- **Conexión (OAuth)**: Claude, Claude Desktop, Claude Code, ChatGPT o Grok inicia sesión en Kadratis con la cuenta del usuario, sin clave. Necesita la configuración que se describe a continuación.

**Proxy inverso.** La API sirve el descubrimiento de las conexiones bajo `/.well-known/oauth-`. El ejemplo de nginx de la [guía de instalación](installation.md#reverse-proxy-example-nginx) lo enruta hacia la API:

```nginx
location ^~ /.well-known/oauth- {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_redirect off;
}
```

`proxy_pass` no lleva barra final: la ruta llega a la API sin cambios. Mantenga el prefijo exacto, para que las demás direcciones `/.well-known/` (renovación de certificados, `security.txt`) sigan donde están. Con otro proxy, aplique la misma regla, conserve el encabezado `Host` y transmita sin cambios el encabezado `WWW-Authenticate` de las respuestas de la API: indica al cliente dónde iniciar sesión.

**Para todas las conexiones:**

- **HTTPS** con un certificado en el que confíe el cliente. El intercambio de inicio de sesión lo necesita, también para Claude Code.
- **HTTPS saliente desde el servidor hacia el host de la aplicación.** Cuando un usuario conecta una aplicación, la API lee la descripción pública de la aplicación en la dirección que indica la aplicación: `claude.ai` para Claude, Claude Desktop y Claude Code, `chatgpt.com` para ChatGPT, `grok.com` para Grok.

**Para Claude, Claude Desktop, ChatGPT y Grok, además.** Estas aplicaciones llaman a Kadratis desde los servidores de su proveedor:

- La dirección de Kadratis se resuelve en el DNS público a una dirección IPv4 (un registro `A`).
- El servidor acepta HTTPS desde los servidores del proveedor. Para Claude, son las direcciones de Anthropic, `160.79.104.0/21`. Para ChatGPT y Grok, compruebe las direcciones actuales con OpenAI o xAI, o acepte HTTPS desde Internet.
- La dirección que introducen los usuarios responde directamente, sin redirección a otro host: Claude descarta las credenciales en una redirección.
- Ningún desafío de cortafuegos de aplicaciones web ni comprobación antibots en `/.well-known/oauth-*`, `/api/oauth/*` y `/api/ai/mcp`.

Una instancia accesible solo desde su red interna no puede conectarse desde Claude, Claude Desktop, ChatGPT ni Grok.

Para ahorrar la escritura a los usuarios, comparta un enlace que abre el cuadro de diálogo **Add custom connector** de Claude ya rellenado. Ponga la dirección de su servidor al final, codificada para URL (`:` se convierte en `%3A`, `/` en `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.company.com%2Fapi%2Fai%2Fmcp
```

Cada usuario lo abre, confirma y luego inicia sesión en Kadratis como se describe en [Conectar un cliente MCP](../ai-settings.md#connecting-an-mcp-client).

**Sin exposición a Internet**, dos formas siguen funcionando:

- Las claves API, desde cualquier cliente que llegue al servidor.
- Claude Code mediante OAuth, cuando el ordenador del usuario llega al servidor por HTTPS y el servidor llega a `claude.ai` por HTTPS. El inicio de sesión vuelve al propio ordenador del usuario.

## Opcional: vulnerabilidades { #optional-vulnerabilities }

La página [Vulnerabilidades](../vulnerabilities.md), sus notificaciones por correo, los recuentos de vulnerabilidades de las tecnologías, los activos y las aplicaciones, el mosaico **Vulnerabilidades del parque** del panel de control y las respuestas de Kad sobre vulnerabilidades están desactivados por defecto en una instalación local. Una vez activados, Kadratis lee tres fuentes cada 6 horas: las vulnerabilidades publicadas por la NVD (la base de datos nacional de vulnerabilidades de Estados Unidos), para los productos CPE que nombran sus tecnologías, la lista CVE.org, donde los editores redactan las fichas de sus propios productos, y las correcciones anunciadas por los editores, un archivo público firmado por Kadratis que cubre solo algunos productos. El mismo interruptor lee las señales de explotación: el catálogo de la CISA de vulnerabilidades explotadas conocidas, la base europea de vulnerabilidades de la ENISA (catálogo europeo e identificadores EUVD) y las puntuaciones EPSS del día.

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `VULNERABILITY_FEED_ENABLED` | Activa las vulnerabilidades. | `false` en local |
| `NVD_API_BASE_URL` | Dirección de una réplica de la API CVE 2.0 de la NVD, cuando el servidor no puede alcanzar la NVD. | `https://services.nvd.nist.gov/rest/json/cves/2.0` |
| `NVD_API_KEY` | Clave opcional que eleva el ritmo de 5 a 50 solicitudes por 30 segundos, de modo que la primera lectura termina antes. Solicítela gratis en el [sitio de la NVD](https://nvd.nist.gov/developers/request-an-api-key). | *sin definir* |
| `KEV_FEED_URL` | Dirección de una réplica del catálogo de la CISA de vulnerabilidades explotadas conocidas. Por defecto es la réplica de la CISA en GitHub, porque `www.cisa.gov` rechaza las direcciones de centros de datos. | `https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json` |
| `EPSS_FEED_URL` | Dirección de una réplica de las puntuaciones EPSS del día. EPSS se describe en [FIRST](https://www.first.org/epss). | `https://epss.empiricalsecurity.com/epss_scores-current.csv.gz` |
| `EUVD_BASE_URL` | Dirección de una réplica de la base europea de vulnerabilidades de la ENISA (catálogo europeo y correspondencia EUVD). | `https://euvdservices.enisa.europa.eu` |
| `LINUX_PACKAGES_FEED_ENABLED` | Desactiva solo las correcciones de los paquetes de las distribuciones Linux (`false`), mientras las demás fuentes siguen. | El valor de `VULNERABILITY_FEED_ENABLED` |
| `LINUX_PACKAGES_FEED_URL` | Una réplica de los avisos y las listas de paquetes de las distribuciones Linux: una dirección http(s) o la ruta absoluta de una carpeta montada en el contenedor `api`. Consulte [Paquetes Linux desde una réplica](#linux-packages-mirror). | *sin definir* |
| `KADRATIS_FEED_ENABLED` | Desactiva solo las correcciones anunciadas por los editores (`false`), mientras las demás fuentes siguen. | El valor de `VULNERABILITY_FEED_ENABLED` |
| `KADRATIS_FEED_URL` | Dirección de una réplica de los avisos de Kadratis: la carpeta que sirve `feed.json.gz` y `feed.json.gz.sig` tal cual, sin encabezado `Content-Encoding`. | `https://raw.githubusercontent.com/kanap-hq/kadratis-advisories/main/feed` |
| `CVE_LIST_FEED_ENABLED` | Desactiva solo la lista CVE.org (`false`), mientras las demás fuentes siguen. | El valor de `VULNERABILITY_FEED_ENABLED` |
| `CVE_LIST_EXPORT_URL` | Una réplica de la lista CVE.org: una dirección http(s) o la ruta absoluta de un archivo montado en el contenedor `api`. Designa el zip de la exportación completa de cvelistV5: el archivo `*_all_CVEs_at_midnight.zip.zip` de las releases de GitHub, o el zip que contiene. Kadratis vuelve a leer todo el archivo cada vez que cambia, sin los cambios diarios intermedios. | *sin definir* |
| `CVE_LIST_RELEASES_URL` | Dirección de la API de releases de GitHub de la lista CVE.org. Cámbiela solo detrás de un proxy que la reescriba. | `https://api.github.com/repos/CVEProject/cvelistV5/releases` |
| `CVE_LIST_DOWNLOAD_URL` | Dirección desde la que se descargan los archivos de las releases. Cámbiela solo detrás de un proxy que la reescriba. | `https://github.com/CVEProject/cvelistV5/releases/download` |

Notas:

- La API necesita acceso HTTPS saliente, puerto 443, a `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com` y `euvdservices.enisa.europa.eu`, o a sus réplicas (consulte [Reglas de cortafuegos](#reglas-de-cortafuegos)).
- Para los servidores Linux cuyo inventario incluye sus paquetes, y para los contenedores de las aplicaciones, la API lee también los avisos de sus distribuciones: acceso HTTPS saliente, puerto 443, a `security-metadata.canonical.com` y `archive.ubuntu.com` (Ubuntu), `osv-vulnerabilities.storage.googleapis.com` (Debian, Red Hat, AlmaLinux, SUSE, Alpine), `deb.debian.org` (Debian) y `dl-cdn.alpinelinux.org` (Alpine). Sin ellos ni una [réplica](#linux-packages-mirror), los paquetes no se examinan y la ficha de cada servidor o aplicación lo dice.
- Leer los avisos de Ubuntu ocupa memoria durante menos de un minuto al día: unos 150 MB más en la API, y 65 MB para el programa `unxz` que ejecuta en el mismo contenedor.
- Una dirección que redirige los avisos o las listas de paquetes a otro host se rechaza: `LINUX_PACKAGES_FEED_URL` indica la dirección final de una réplica. Una dirección con nombre de usuario y contraseña (`https://user:password@…`) también se rechaza, y la API lo indica al arrancar.
- Sin réplica, la lista CVE.org procede de las releases de GitHub: la exportación completa en la primera lectura (unos 640 MB, leídos en aproximadamente un minuto), y después los cambios diarios, de 0,5 a 13 MB al día. La API necesita acceso HTTPS saliente, puerto 443, a `api.github.com`, `github.com` y `release-assets.githubusercontent.com`.
- La lista CVE.org ocupa unos 700 MB más en la base de datos. Durante la primera lectura, el contenedor `api` necesita unos 1,4 GB de espacio temporal en disco.
- Un servidor sin acceso a la red lee la lista desde un archivo: indique su ruta en `CVE_LIST_EXPORT_URL` y deposite allí una nueva exportación con la frecuencia que prefiera. Los datos están tan al día como el último archivo depositado, y Kadratis muestra la fecha de ese archivo como fecha de la lectura.
- Una dirección de réplica vacía conserva la dirección por defecto. Una fuente que el servidor no alcanza deja sus columnas como están y aparece en el resumen de la tarea. Las demás fuentes continúan.
- Las notificaciones por correo requieren además que el envío de correo esté configurado (Resend o SMTP).
- `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED` y `NVD_API_KEY` también se pueden definir en la página [Fuentes externas](../external-feeds.md), que los aplica al momento. Un valor definido en este archivo prevalece y aparece bloqueado allí.
- Reinicie la API después de cambiar estos valores en el archivo.

### Paquetes Linux desde una réplica { #linux-packages-mirror }

`LINUX_PACKAGES_FEED_URL` indica un servidor web o una carpeta que contiene los archivos siguientes, cada uno bajo su host y su ruta. Copie solo los archivos de las distribuciones y versiones que usan sus servidores y contenedores.

| Distribución | Archivos |
|--------------|-------|
| Ubuntu | `security-metadata.canonical.com/osv/osv-all.tar.xz`, una vez para todas las versiones |
| Cada versión de Ubuntu | `archive.ubuntu.com/ubuntu/dists/<name>/<part>/binary-amd64/Packages.xz`, ocho archivos: `<name>` es la versión (`noble` para 24.04), y después la misma con `-updates` (`noble-updates`), y `<part>` es `main`, `universe`, `restricted` y `multiverse` |
| Debian | `osv-vulnerabilities.storage.googleapis.com/Debian/all.zip`, una vez para todas las versiones |
| Cada versión de Debian | `deb.debian.org/debian/dists/<name>/main/binary-amd64/Packages.xz` y `deb.debian.org/debian-security/dists/<name>-security/main/binary-amd64/Packages.xz` (`bookworm` para 12) |
| Red Hat | `osv-vulnerabilities.storage.googleapis.com/Red Hat/all.zip` |
| AlmaLinux | `osv-vulnerabilities.storage.googleapis.com/AlmaLinux/all.zip` |
| SUSE | `osv-vulnerabilities.storage.googleapis.com/SUSE/all.zip`, una vez para todas las versiones |
| Alpine | `osv-vulnerabilities.storage.googleapis.com/Alpine/all.zip`, una vez para todas las versiones |
| Cada versión de Alpine | `dl-cdn.alpinelinux.org/alpine/v<version>/main/x86_64/APKINDEX.tar.gz` y el mismo con `community` (`v3.22` para 3.22) |

En un equipo con acceso a internet, `wget -x -N` coloca los archivos de esta forma y solo vuelve a descargar los que han cambiado:

```bash
wget -x -N https://osv-vulnerabilities.storage.googleapis.com/Debian/all.zip \
  https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz \
  https://deb.debian.org/debian-security/dists/bookworm-security/main/binary-amd64/Packages.xz
```

Una dirección web se consulta una vez al día. Los archivos de una carpeta se leen en la siguiente ejecución de la tarea `vulnerability-feed` después de que cambien, y los datos están tan al día como los últimos archivos copiados. Un archivo que falta se nombra en la página [Fuentes externas](../external-feeds.md).

Kadratis muestra la fecha de los avisos copiados (`Last-Modified` en un servidor web, la fecha de modificación en una carpeta) como fecha de la lectura, y avisa cuando tiene más de 14 días. `wget -N` conserva la fecha del editor, y algunas distribuciones, como AlmaLinux y Alpine, pueden no publicar nada durante varios días. En una copia de la lista CVE.org, que se publica cada día, el aviso llega a los tres días.

## Opcional: catálogo de tecnologías { #optional-technology-catalog }

Las tecnologías adoptadas desde el catálogo siguen sus nuevas versiones, sus fechas de fin de soporte y sus identificadores CPE (consulte [Versiones del catálogo](../technologies.md#versiones-del-catalogo)). Por defecto en una instalación local, cada versión de Kadratis trae su propio catálogo: las tecnologías adoptadas reciben lo que añade en el primer arranque de esa versión. Active la comprobación diaria para seguir a los editores entre dos versiones de Kadratis.

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `TECHNOLOGY_CATALOG_SYNC_ENABLED` | Lee cada día en endoflife.date las versiones y las fechas de fin de soporte de los productos del catálogo de los que proceden sus tecnologías. | `false` en local |
| `ENDOFLIFE_API_BASE_URL` | Dirección de una réplica de la API v1 de endoflife.date, cuando el servidor no puede alcanzar endoflife.date. | `https://endoflife.date/api/v1` |

Notas:

- La API necesita acceso HTTPS saliente a `endoflife.date`, o a su réplica (consulte [Reglas de cortafuegos](#reglas-de-cortafuegos)).
- La comprobación diaria solo lee endoflife.date. Los productos cuyas fechas Kadratis toma de las páginas de los editores se actualizan con cada versión de Kadratis.
- Ambos modos pasan por la tarea programada **technology-catalog** (cada día y al arrancar). Mientras esa tarea esté desactivada en las tareas programadas, no se actualiza nada.
- Un valor cambiado en Kadratis, o una versión eliminada allí, nunca se sobrescribe ni se vuelve a crear.
- `TECHNOLOGY_CATALOG_SYNC_ENABLED` también se puede definir en la página [Fuentes externas](../external-feeds.md), que lo aplica al momento. Un valor definido en este archivo prevalece y aparece bloqueado allí.
- Reinicie la API después de cambiar estos valores en el archivo.

## Opcional: importaciones de Excel { #optional-excel-imports }

Cada importación de datos lee un libro de Excel (`.xlsx`) además de un archivo CSV: las listas de datos maestros, los registros de TI y de portafolio, el archivo de presupuesto, los archivos de vínculos de las tecnologías, el acceso a los datos y el plan de cuentas. Kadratis lee la primera hoja de un libro, en el servidor, con las mismas columnas y comprobaciones que un archivo CSV. Consulte [Archivos CSV y Excel](../csv-files.md).

| Variable | Descripción | Valor por defecto |
|----------|-------------|---------|
| `IMPORT_XLSX` | Permite que las importaciones lean libros de Excel. Póngala en `false` para aceptar solo archivos CSV. | `true` |

Con `IMPORT_XLSX=false`, los botones de importación muestran **Importar CSV**, los diálogos de importación solo ofrecen archivos CSV, y un libro se rechaza con un mensaje que explica cómo guardarlo en CSV. Las exportaciones a Excel y las plantillas de importación no cambian. Reinicie la API después de cambiar el valor.

## Opcional: avanzado

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `RATE_LIMIT_TRUST_PROXY` | Cómo obtiene Kadratis la dirección del cliente para sus límites de inicio de sesión y de solicitudes. `true`: un proxy inverso está delante de Kadratis y añade la dirección del cliente a `X-Forwarded-For` (el nginx de esta guía). `false`: no hay nada delante, se usa la dirección de la conexión. `1` a `3`: ese número de proxies de este tipo en cadena. El contenedor web de Kadratis no cuenta. | Sin definir en single-tenant equivale a un proxy de confianza, con una advertencia `[RATE-LIMIT]` en cada arranque. Defínalo explícitamente. |
| `RATE_LIMIT_ENABLED` | Activa o desactiva la limitación de solicitudes de la aplicación | `true` |
| `JWT_ACCESS_TOKEN_TTL` | Duración del token de acceso: un número seguido de `s`, `m`, `h` o `d`. Cualquier otro formato conserva el valor predeterminado (15 minutos), y la API nombra el valor en una advertencia `[CONFIG]` al arrancar. | `15m` |
| `JWT_REFRESH_TOKEN_TTL` | Inactividad antes del cierre de sesión (la duración del token de renovación), mismo formato. Puede definirse en la página [Seguridad](../security.md) en su lugar; un valor aquí la bloquea allí. Otro formato, `0` o un valor negativo se ignora, con una advertencia `[CONFIG]` al arrancar: se aplica el valor definido en la página o el predeterminado (4 horas). | `4h` |
| `PASSWORD_RESET_TTL` | Duración de un enlace de restablecimiento de contraseña: un número de segundos o una duración como `30m` o `2h`. Puede definirse en la página [Seguridad](../security.md) en su lugar; un valor aquí la bloquea allí. Otro valor, `0` o uno negativo se ignora, con una advertencia `[CONFIG]` al arrancar: se aplica el valor definido en la página o el predeterminado (1 hora). | `1h` |
| `INVITE_LINK_TTL` | Duración del enlace para definir una contraseña en un correo de invitación: un número de segundos o una duración como `72h` o `7d`. Puede definirse en la página [Seguridad](../security.md) en su lugar; un valor aquí la bloquea allí. Otro valor, `0` o uno negativo se ignora, con una advertencia `[CONFIG]` al arrancar: se aplica el valor definido en la página o el predeterminado (7 días). | `7d` |
| `LOG_LEVEL` | `debug` o `verbose` añade al registro los detalles de cada ejecución de trabajo programado. Cualquier otro valor no cambia nada. | *sin definir* |
| `SKIP_MIGRATIONS` | `true` (o `1`, `yes`, `y`, `on`): ni el script de arranque ni la API ejecutan las migraciones de la base de datos. Úselo solo cuando las migraciones se ejecuten como un paso propio (consulte [Ejecutar las imágenes usted mismo](#running-the-images-yourself)). La API sigue rechazando un rol con `SUPERUSER` o `BYPASSRLS`, sin modificarlo. | `false` |
| `INTEGRATED_DOCS_AUTO_ROLLOUT` | Repara, al arrancar, los documentos vinculados a solicitudes y proyectos. Desactivado on-premise salvo que lo defina: `if-needed` solo ejecuta la reparación cuando los recuentos difieren, `always` en cada arranque. | *desactivado* |
| `APP_URL` | Solo multi-tenant (nube). **No se necesita on-premise**: se usa `APP_BASE_URL`. | *sin definir* |
| `EMAIL_OVERRIDE` | Redirige todos los correos a esta dirección (solo desarrollo/QA, **nunca en producción**) | *sin definir* |

**Dirección del cliente.** Con la configuración documentada (nginx en el mismo servidor, puerto de la API vinculado a `127.0.0.1`), defina `RATE_LIMIT_TRUST_PROXY=true`. El proxy debe enviar `X-Forwarded-For`; el ejemplo de nginx lo hace. Defina `false` cuando no haya nada delante de la API. Cuente solo los proxies que añaden una dirección a `X-Forwarded-For`. El contenedor web transmite la cabecera tal como la recibió, así que no cuenta: un proxy o un ingress delante del contenedor web cuenta como un solo proxy: `true`. Contar un proxy de más, o dejar que los clientes lleguen al contenedor web sin un proxy que ponga `X-Forwarded-For`, permite a un cliente elegir la dirección con la que se cuentan y registran sus solicitudes. Un valor demasiado bajo da a todos los usuarios la misma dirección: las 60 solicitudes de inicio de sesión con contraseña y las 120 renovaciones de sesión por minuto se comparten entre todos, y 5 intentos fallidos en una cuenta la bloquean para todos durante 15 minutos.

## Opcional: capacidad y rendimiento

Los valores predeterminados sirven para unas pocas decenas de usuarios. Para más usuarios simultáneos, ejecute varios procesos de API y dimensione las conexiones a la base de datos.

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `API_WORKERS` | Número de procesos de API en el contenedor de la API (de 1 a 16). Un valor que no es un número entero ejecuta 1 proceso. Un valor superior a 16 ejecuta 16. La API nombra ese valor en una advertencia `[CONFIG]` al arrancar. Con más de uno, una solicitud que hace cálculos ya no hace esperar a los demás. | `1` |
| `DB_POOL_MAX` | Conexiones a la base de datos por proceso de API (2 como mínimo: un valor inferior se eleva a 2) | `20` |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | Al detener o actualizar, el tiempo que la API deja para terminar las solicitudes en curso, las notificaciones que iniciaron, los trabajos en segundo plano en ejecución y los correos en cola (milisegundos, 120000 como máximo). Con Docker Compose, el contenedor se detiene a los 30 s en cualquier caso. Con el [chart de Kubernetes](installation-kubernetes.md#probes-and-stops), el pod dispone de 35 s con el valor por defecto, y un valor más largo alarga ese plazo. | `20000` |
| `OPS_METRICS_TOKEN` | Activa `GET /api/ops/metrics` para su herramienta de monitorización (24 caracteres o más, por ejemplo `openssl rand -hex 32`; un valor más corto la deja desactivada y la API lo indica al arrancar). Consulte [Operaciones](operations.md#metricas-de-la-api-para-una-herramienta-de-monitorizacion). | *sin definir (desactivado)* |

**Lo que cuesta cada uno.** Cada proceso de API ocupa unos 0,3 GB de memoria del contenedor al arrancar y unos 0,4 GB bajo carga (medido con 50 usuarios activos sobre 5000 líneas de presupuesto). Con varios, el proceso supervisor añade unos pocos MB. Cada proceso de API puede abrir hasta `DB_POOL_MAX` conexiones a PostgreSQL. Calcule:

- memoria: `API_WORKERS` × 0,4 GB para la API, más lo que use PostgreSQL si se ejecuta en el mismo servidor. 4 GB es el mínimo para cualquier servidor. Si [compila las imágenes usted mismo](installation.md#build-the-images-yourself), cuente 6 GB: compilar las dos imágenes a la vez ocupó unos 3,2 GB en su punto máximo;
- conexiones: `API_WORKERS` × `DB_POOL_MAX` debe quedar por debajo del `max_connections` de PostgreSQL (100 por defecto) menos unas 15. La API lo comprueba al arrancar y escribe una advertencia en su registro cuando no cabe, con un valor que sí cabría.

**Valores sugeridos.** Para unas 50 personas trabajando a la vez, ejecute dos procesos de la API.

| Personas trabajando a la vez | `API_WORKERS` | Memoria máxima del contenedor de la API | Origen de las cifras |
|---|---|---|---|
| Hasta 50, solo peticiones cortas | 1 | 0,6 GB | Medido con 50 usuarios simulados |
| Hasta 50, con importaciones, exportaciones o informes durante el día | 2 | 0,9 GB | Medido con 50 usuarios simulados, sin peticiones largas |
| Más de 50 | 4 | 1,6 GB | Estimación. La memoria se midió con 50 usuarios simulados y no se probó ningún número mayor |

La medición se hizo sobre 5000 líneas de presupuesto, en una sola máquina de 8 núcleos, con PostgreSQL junto a la API. Abrir una línea tardó 100 ms (percentil 95) con un proceso, 83 ms con dos y 79 ms con cuatro. El segundo proceso sirve para las peticiones largas (una importación, una exportación, un informe): mientras una se ejecuta, el otro proceso sigue respondiendo a todos los demás. [Dimensionar la API](installation-kubernetes.md#size-the-api) da todas las cifras y lo que la medición no cubre.

**Conexiones.** Mantenga `DB_POOL_MAX` en su valor por defecto, 20. La medición usó este valor: como mucho hubo 22 conexiones abiertas a la vez y se ejecutaron 8 consultas a la base de datos a la vez. Cuatro procesos pueden abrir 80 conexiones, que caben en el límite por defecto de PostgreSQL. A partir de cinco procesos, baje `DB_POOL_MAX` o aumente `max_connections`.

**Memoria del servidor.** La medición cubre solo el contenedor de la API. Para el servidor completo, 8 GB con PostgreSQL en la misma máquina es una estimación (véase [Requisitos previos](installation.md#requisitos-previos)). Las peticiones largas se suman a la memoria de la tabla.

Mantenga `API_WORKERS` igual o por debajo del número de núcleos de CPU que el servidor asigna a Kadratis. Los cambios se aplican cuando el contenedor de la API se vuelve a crear (`docker compose -f infra/compose.onprem.yml up -d api`).

## Ejecutar las imágenes usted mismo { #running-the-images-yourself }

La instalación de esta guía ejecuta las imágenes con `infra/compose.onprem.yml`, que no necesita nada de esta sección. El chart de Kubernetes ya la aplica: consulte [Instalación en Kubernetes](installation-kubernetes.md). Léala cuando ejecute las imágenes con un orquestador propio.

**Las migraciones como paso propio.** De forma predeterminada, el contenedor de la API ejecuta las migraciones de la base de datos antes de que arranque la API. Para ejecutarlas aparte (un Job de Kubernetes antes de cada actualización), inicie la imagen de la API con el comando `node scripts/migrate-and-start.js --migrate-only`, y la API con `SKIP_MIGRATIONS=true`.

- El paso de migración hace las mismas comprobaciones que un arranque normal (espera a la base de datos, comprueba el rol, migra en una sola transacción) y después termina sin iniciar la API. Código de salida `0`: hecho, también cuando no había nada pendiente. `1`: un fallo, el registro indica cuál. Las migraciones de una ejecución se confirman todas juntas o ninguna: cuando una falla, no se aplica ninguna. La comprobación del rol que las precede puede haber quitado ya `SUPERUSER` y `BYPASSRLS` del rol, y un fallo posterior a ellas (la reparación de documentos con `INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=true`) las deja aplicadas. `2`: `SKIP_MIGRATIONS` está activado en su entorno. `143`: el paso se detuvo (`SIGTERM`); una migración en curso se revierte.
- Dos ejecuciones a la vez se turnan: la que espera lo indica en su registro (`Another instance holds the migration lock, waiting...`) y después no encuentra nada que hacer. Cada ejecución migra en la sesión de base de datos que tiene su turno: si esa sesión termina, sus migraciones se revierten y la ejecución siguiente las aplica. Un Job reintentado o iniciado dos veces no aplica nada dos veces. En `pg_stat_activity`, las sesiones del paso de migración se llaman `kadratis-migrate`.
- Conecte el paso de migración directamente a PostgreSQL, o a través de un pool en modo sesión (PgBouncer `pool_mode = session`). Un pool en modo transacción no conserva el turno entre dos instrucciones.
- Dé al paso de migración y a la API la misma `DATABASE_URL`. El paso de migración quita `SUPERUSER` y `BYPASSRLS` de un rol que tiene `SUPERUSER`, como un arranque normal; un rol que solo tiene `BYPASSRLS` no puede quitárselo a sí mismo. Con `SKIP_MIGRATIONS=true` la API solo comprueba el rol: se niega a arrancar con un rol que tenga cualquiera de los dos atributos.
- La organización y su administrador (`ADMIN_EMAIL`) se crean en el primer arranque de la API, después de las migraciones. Una API iniciada con `SKIP_MIGRATIONS=true` en una base de datos en la que no se ha ejecutado ninguna migración escribe `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...` y termina con el código `1`. El orquestador la vuelve a iniciar tras su propio retraso de reinicio, que puede llegar a 5 minutos en Kubernetes: reinicie las instancias de la API en cuanto se haya ejecutado el paso de migración (`kubectl rollout restart`, o elimine el pod) para evitar esa espera. En una base de datos con algunas migraciones de retraso, escribe cuántas están pendientes y atiende solicitudes: `/health/ready` responde `503` hasta que se haya ejecutado el paso de migración, y después `200`, sin reinicio.

**Sondas.** La API escucha en el puerto 8080.

| Sonda | Ruta | Respuesta |
|-------|-------|---------|
| Actividad (liveness) y arranque | `GET /health` | `200` mientras el proceso atiende solicitudes. No lee la base de datos. |
| Disponibilidad (readiness) | `GET /health/ready` | `200` cuando la base de datos responde en menos de 2 segundos y no hay ninguna migración pendiente. `503` cuando la base de datos no responde, rechaza la conexión o la contraseña, o hay una migración pendiente: la instancia no recibe tráfico. Una instancia que ya ha estado disponible y tiene ocupadas todas sus conexiones a la base de datos responde `200` con `"database": "busy"`, de modo que una instancia ocupada sigue en servicio. La instancia lee las migraciones en cada comprobación hasta que no encuentra ninguna pendiente, y después solo comprueba su conexión a la base de datos: una instancia que ya ha estado disponible sigue disponible si más tarde queda pendiente una migración. |

La comprobación de disponibilidad tarda hasta 2 segundos, y una sonda de Kubernetes se rinde tras 1 segundo de forma predeterminada: configure `timeoutSeconds: 3` en la sonda de disponibilidad. El primer arranque de la API en una base de datos nueva también crea la organización: dé dos minutos a la sonda de arranque, como hace el archivo compose. La imagen web responde a `GET /` en su propio puerto.

**Usuario y sistema de archivos.** Ambas imágenes se ejecutan con cualquier ID de usuario, sin capacidades, en un sistema de archivos raíz de solo lectura (`runAsNonRoot`, `readOnlyRootFilesystem`, `capabilities: drop: [ALL]` y el nivel `restricted` de Pod Security). La imagen de la API designa su usuario por número (`1000:1000`); la imagen web se ejecuta como `101`. Cada una solo escribe en `/tmp`: monte allí un volumen con permiso de escritura (un `emptyDir` en disco). Para la API, 1 GB basta sin la [fuente de vulnerabilidades](#optional-vulnerabilities). Con la fuente CVE.org activada, cuente 4 GB: su exportación diaria (unos 700 MB en octubre de 2026) se descarga y descomprime allí. Para la imagen web, cuente 1 GB: nginx guarda allí las subidas (hasta 80 MB cada una) y las respuestas grandes mientras las transmite.

**La imagen web.**

| Variable | Descripción | Valor predeterminado |
|----------|-------------|---------|
| `KANAP_WEB_PORT` | Puerto en el que escucha el servidor web dentro de su contenedor, de 1 a 65535. Un usuario distinto de root no siempre puede escuchar por debajo de 1024: configure `8080` para un contenedor sin capacidades. | `80` |
| `KANAP_API_UPSTREAM` | Host y puerto por los que el contenedor web llega a la API: en Kubernetes, el nombre del Service de la API y su puerto, por ejemplo `kadratis-api:8080`. El nombre se resuelve una sola vez, cuando arranca el contenedor web: el Service debe existir para entonces, y el contenedor web debe reiniciarse si su dirección cambia. | `api:8080` |

Un valor no válido detiene el contenedor web de inmediato, con una línea que nombra la variable. Estas dos variables pertenecen al entorno del contenedor web: el archivo `.env` de la API no le llega.

## Ejemplo completo (.env)

<!-- env-example:start. Generated by "npm run env:generate" in backend/ from backend/src/config/env-registry.ts: change the registry, not this block. -->
```bash
# =============================================================================
# Configuración en local de Kadratis
# =============================================================================

# MODO DE DESPLIEGUE (obligatorio)
DEPLOYMENT_MODE=single-tenant

# CONFIGURACIÓN DEL ESPACIO DE TRABAJO (opcional, se muestran los valores predeterminados)
# Defínalas antes del primer arranque.
DEFAULT_TENANT_SLUG=default
DEFAULT_TENANT_NAME=My Organization
DEFAULT_TENANT_LANGUAGE=en

# CREDENCIALES DE ADMINISTRADOR (obligatorio)
# No cambian nada mientras exista un administrador activo. Sustituya la contraseña de ejemplo por un
# valor propio de 12 caracteres o más.
ADMIN_EMAIL=admin@company.com
ADMIN_PASSWORD=ChangeThisPassword123!

# SEGURIDAD (obligatorio)
# Genere JWT_SECRET con: openssl rand -hex 32
JWT_SECRET=
# PASSWORD_RESET_SECRET=
# ENTRA_STATE_SECRET=
# MCP_OAUTH_CODE_SECRET=
# MCP_ACCESS_TOKEN_SECRET=
# CREATION_TOKEN_SECRET=
# PROVISIONING_TOKEN_SECRET=

# MODO DE EJECUCIÓN (recomendado)
# Defina APP_ENV=production en cuanto los usuarios accedan a Kadratis por HTTPS.
# APP_ENV=production

# URL DE LA APLICACIÓN (obligatorio: la dirección que abren los usuarios)
APP_BASE_URL=https://kadratis.your-domain.com

# CORS (obligatorio: la dirección exacta que abren los usuarios, varias separadas por comas)
CORS_ORIGINS=https://kadratis.your-domain.com

# DIRECCIÓN DEL CLIENTE DETRÁS DEL PROXY (recomendado)
# true: un proxy inverso delante de la API. false: nada delante.
RATE_LIMIT_TRUST_PROXY=true

# BASE DE DATOS (obligatorio)
# Un rol de aplicación dedicado, no postgres. sslmode: disable (mismo servidor), require
# (certificado público), no-verify (certificado privado).
DATABASE_URL=postgres://kanap:password@your-postgres:5432/kanap?sslmode=require

# AUTORIDAD DE CERTIFICACIÓN INTERNA (opcional)
# NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem

# ALMACENAMIENTO (obligatorio: almacenamiento de objetos compatible con S3, el bucket debe existir)
# S3_FORCE_PATH_STYLE: true para RustFS, MinIO, Garage; false para AWS S3 y R2. S3_REGION: nbg1 si
# no está definida.
S3_ENDPOINT=https://s3.amazonaws.com
S3_BUCKET=kanap-files
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
# FILES_STORAGE=s3

# CORREO (opcional: elija un solo transporte)
# SMTP solo funciona en single-tenant y tiene prioridad sobre Resend cuando ambos están definidos.
# RESEND_API_KEY=re_xxxxx
# RESEND_FROM_EMAIL=Kadratis <noreply@your-domain.com>
# SMTP_HOST=smtp.your-domain.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=
# SMTP_PASSWORD=
# SMTP_FROM=Kadratis <noreply@your-domain.com>

# SSO (opcional: Microsoft Entra ID, las cuatro juntas; en local también se configura en Administración > Autenticación)
# ENTRA_CLIENT_ID=
# ENTRA_CLIENT_SECRET=
# ENTRA_AUTHORITY=https://login.microsoftonline.com/<tenant-id>
# ENTRA_REDIRECT_URI=https://kadratis.your-domain.com/api/auth/entra/callback
# ENTRA_ENRICH_PROFILE=true

# CATÁLOGO DE TECNOLOGÍAS (opcional, desactivado por defecto en local)
# TECHNOLOGY_CATALOG_SYNC_ENABLED=false
# ENDOFLIFE_API_BASE_URL=

# VULNERABILIDADES (opcional, desactivado por defecto en local)
# VULNERABILITY_FEED_ENABLED=false
# NVD_API_KEY=
# NVD_API_BASE_URL=
# KEV_FEED_URL=
# EPSS_FEED_URL=
# EUVD_BASE_URL=
# KADRATIS_FEED_ENABLED=
# KADRATIS_FEED_URL=
# LINUX_PACKAGES_FEED_ENABLED=
# LINUX_PACKAGES_FEED_URL=
# CVE_LIST_FEED_ENABLED=
# CVE_LIST_EXPORT_URL=
# CVE_LIST_RELEASES_URL=
# CVE_LIST_DOWNLOAD_URL=

# IMPORTACIONES DE EXCEL (opcional, activado por defecto)
# IMPORT_XLSX=true

# TIPOS DE CAMBIO (opcional, los valores predeterminados sirven)
# FX_SPOT_API_KEY=
# FX_SPOT_BASE_URL=
# FX_SPOT_CACHE_TTL_MS=
# FX_LOGIN_REFRESH_INTERVAL_MS=
# FX_LOGIN_REFRESH_INTERVAL_DAYS=
# WB_BASE_URL=
# WB_CSV_URL=
# WB_CACHE_DIR=
# WB_CACHE_TTL_MS=
# WB_CSV_CACHE_TTL_MS=
# WB_RETRY_DELAY_MS=

# FUNCIONES DE IA (opcional, todas desactivadas por defecto)
# Con BRAVE_SEARCH_API_KEY, cada búsqueda web envía sus palabras a Brave Search.
# AI_CHAT_ENABLED=false
# AI_MCP_ENABLED=false
# AI_SETTINGS_ENABLED=false
# SETTINGS_ENCRYPTION_SECRET=
# BRAVE_SEARCH_API_KEY=

# LÍMITES DE LA IA (opcional, los valores predeterminados sirven)
# AI_CHAT_MAX_TOKENS=16384
# AI_CHAT_REASONING_MAX_TOKENS=16384
# AI_CHAT_PROVIDER_TIMEOUT_MS=300000
# AI_CHAT_MAX_TOOL_ITERATIONS=40
# AI_CHAT_SEARCH_ALL_NO_PROGRESS_CALL_THRESHOLD=4
# AI_RETENTION_PURGE_GRACE_DAYS=30
# AI_AGENT_NEED_BUILDER_MAX_TOKENS=5000
# AI_AGENT_KNOWLEDGE_PLANNER_MAX_TOKENS=4000
# AI_AGENT_KNOWLEDGE_INTERPRETER_MAX_TOKENS=4000
# AI_AGENT_ACTION_PLANNER_MAX_TOKENS=6000
# AI_AGENT_ADMINISTRATIVE_REPLY_MAX_TOKENS=3000
# AI_AGENT_SYNTHESIS_MAX_TOKENS=8000
# AI_AGENT_TECHNICIAN_BRIEF_MAX_TOKENS=3000
# AI_AGENT_DIAGNOSTIC_BRIEF_MAX_TOKENS=6000
# AI_AGENT_VISION_EXTRACTION_MAX_TOKENS=12000
# AI_AGENT_ACTION_PLANNER_TIMEOUT_MS=120000
# AI_AGENT_DIAGNOSTIC_BRIEF_TIMEOUT_MS=120000
# AI_AGENT_KNOWLEDGE_LLM_TIMEOUT_MS=120000
# AI_AGENT_REPLY_SYNTHESIS_TIMEOUT_MS=120000
# AI_AGENT_VISION_EXTRACTION_TIMEOUT_MS=120000
# AI_AGENT_VISION_MAX_IMAGES=5
# AI_AGENT_VISION_MAX_IMAGE_BYTES=20971520
# AI_AGENT_INGESTION_PROCESS_BUDGET_MS=210000
# AI_AGENT_MONITORING_PROCESS_BUDGET_MS=210000
# AI_AGENT_ACTION_PLANNER=
# AI_AGENT_DIAGNOSTIC_BRIEF=
# AI_AGENT_KNOWLEDGE_LLM_PLANNER=
# AI_AGENT_NEED_BUILDER_LLM=
# AI_AGENT_REPLY_SYNTHESIS=

# DIRECCIONES SALIENTES Y EXPORTACIONES (opcional, vacío por defecto)
# SSRF_ALLOWED_HOSTS=
# EXPORT_ALLOWED_IMAGE_HOSTS=
# EXPORT_ALLOW_LOOPBACK_IMAGE_HOSTS=false
# EXPORT_MEDIA_BASE_URL=

# AVANZADO (opcional, los valores predeterminados sirven para la mayoría de los despliegues)
# JWT_ACCESS_TOKEN_TTL=15m
# JWT_REFRESH_TOKEN_TTL=4h
# PASSWORD_RESET_TTL=1h
# INVITE_LINK_TTL=7d
# JWT_LEGACY_ACCESS_TOKEN_DEADLINE=<YYYY-MM-DDTHH:MM:SSZ>
# RATE_LIMIT_ENABLED=true
# LOG_LEVEL=
# NO_COLOR=
# ATTACHMENT_CLEANUP_DRY_RUN=false

# ARRANQUE Y MIGRACIONES (opcional, los valores predeterminados sirven)
# SKIP_MIGRATIONS=false
# MIGRATION_MAX_ATTEMPTS=30
# MIGRATION_RETRY_DELAY_MS=2000
# DEBUG_MIGRATIONS=
# INTEGRATED_DOCS_AUTO_ROLLOUT=off
# INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=false
# INTEGRATED_DOCS_BATCH_SIZE=100
# INTEGRATED_DOCS_BATCH_PAUSE_MS=0
# INTEGRATED_DOCS_VERIFY_BATCH_SIZE=200

# COLA DE CORREO (opcional, los valores predeterminados sirven)
# EMAIL_QUEUE_MIN_INTERVAL_MS=
# EMAIL_RATE_LIMIT_MAX_RETRIES=5
# EMAIL_RATE_LIMIT_RETRY_BASE_MS=1500
# EMAIL_RATE_LIMIT_RETRY_MAX_MS=30000
# EMAIL_RATE_LIMIT_RETRY_JITTER_MS=250

# CAPACIDAD (opcional)
# API_WORKERS=1
# DB_POOL_MAX=20
# SHUTDOWN_DRAIN_TIMEOUT_MS=20000
# OPS_METRICS_TOKEN=

# CONEXIONES A LA BASE DE DATOS (opcional, los valores predeterminados sirven)
# DB_POOL_MIN=2
# DB_POOL_IDLE_TIMEOUT=30000
# DB_POOL_CONNECTION_TIMEOUT=10000
# DB_APP_NAME=cio-api
# DB_LOCK_TIMEOUT_MS=5000
# DB_STATEMENT_TIMEOUT_MS=30000
# DB_IDLE_IN_TRANSACTION_TIMEOUT_MS=60000
```
<!-- env-example:end -->

## Reglas de cortafuegos

Tras la instalación, Kadratis puede funcionar completamente aislado de la red si las funciones de correo, SSO, IA, tipos de cambio, vulnerabilidades y catálogo de tecnologías están todas desactivadas.

### Entrante

| Puerto | Protocolo | Uso |
|------|----------|---------|
| 443 | TCP | HTTPS: proxy inverso nginx que sirve la aplicación |
| 80 | TCP | HTTP: redirige a HTTPS (y responde a las renovaciones de certificado cuando usa Let's Encrypt) |
| 22 | TCP | SSH, para la administración. Permítalo antes de activar un cortafuegos |
| 443 | TCP | Desde `160.79.104.0/21`, solo para conectar Claude y Claude Desktop mediante MCP sin clave (consulte [Conectar asistentes de IA mediante MCP](#connecting-ai-assistants-over-mcp)) |
| 443 | TCP | Desde los servidores de OpenAI o xAI, solo para conectar ChatGPT o Grok mediante MCP sin clave (misma sección) |

Nada más necesita ser accesible desde la red. En particular, PostgreSQL (5432) y el almacenamiento de objetos (9000) son solo para las redes Docker del servidor.

### Saliente: instalación y actualizaciones { #outbound-installation-and-upgrades }

Estos destinos son necesarios en la instalación, en cada actualización y en cada vuelta atrás, y la primera vez que se ejecuta la prueba de humo. Pueden cerrarse entre esas operaciones.

| Destino | Puerto | Uso |
|-------------|------|---------|
| `github.com`, `*.githubusercontent.com` | 443 | Clonar el código fuente de Kadratis; descargar los archivos de las versiones de RustFS (el ejemplo de instalación) |
| `ghcr.io`, `pkg-containers.githubusercontent.com` | 443 | Descargar las imágenes de Kadratis (`docker compose pull`) |
| `download.docker.com` | 443 | Repositorio APT de Docker |
| `registry-1.docker.io`, `auth.docker.io` | 443 | Descargar la imagen de la prueba de humo (`node:24-alpine`) la primera vez que se ejecuta la prueba, y las imágenes base cuando compila las imágenes usted mismo. Cada descarga obtiene primero un token de `auth.docker.io` |
| `production.cloudflare.docker.com`, `production.cloudfront.docker.com` | 443 | Descargar las capas de las imágenes: Docker Hub redirige cada descarga a estos hosts |
| `registry.npmjs.org` | 443 | Dependencias npm, solo cuando compila las imágenes usted mismo |
| `dl-cdn.alpinelinux.org` | 80/443 | Paquetes Alpine, solo cuando compila las imágenes usted mismo |
| Réplicas APT de Ubuntu | 80/443 | Paquetes del sistema (PostgreSQL, nginx, etc.) |
| `acme-v02.api.letsencrypt.org` | 443 | Certificados, solo con Let's Encrypt (también en cada renovación) |

Docker puede cambiar los hosts de descarga de Docker Hub. Docker mantiene la lista actual en su [lista de permitidos](https://docs.docker.com/desktop/enterprise/allow-list/). Una descarga usa dos filas de esa página: "Docker Pull/Push" (`registry-1.docker.io`, `production.cloudfront.docker.com`) y "Authentication" (`auth.docker.io`). Estas filas se aplican también a un servidor con Docker Engine.

### Saliente: ejecución (condicional)

Solo es necesario si la función correspondiente está activada.

| Destino | Puerto | Uso | Cuándo |
|-------------|------|---------|------|
| `api.resend.com` | 443 | Correo transaccional | Si `RESEND_API_KEY` está definido |
| Su relay o proveedor SMTP | 25 / 465 / 587 | Correo transaccional por SMTP | Si `SMTP_HOST` está definido |
| `login.microsoftonline.com` | 443 | Metadatos y tokens del SSO con Entra ID | Si el SSO con Entra está configurado |
| `graph.microsoft.com` | 443 | Enriquecimiento del perfil al iniciar sesión y sincronización diaria del directorio | Si el SSO con Entra está configurado |
| Su servidor OpenID Connect | 443 o el puerto de su servidor | Su configuración, sus claves y el intercambio de inicio de sesión | Si el SSO con OpenID Connect está configurado |
| El proveedor de IA que configure (o su propio servidor de modelos) | 443 o el puerto de su servidor | Chat, agentes | Si las funciones de IA están activadas y hay un modelo configurado |
| `claude.ai` | 443 | Lee la descripción de Claude, Claude Desktop o Claude Code cuando un usuario lo conecta mediante MCP sin clave | Si `AI_MCP_ENABLED=true` y los usuarios se conectan mediante OAuth (no es necesario para las claves API) |
| `chatgpt.com`, `grok.com` | 443 | Lee la descripción de ChatGPT o Grok cuando un usuario lo conecta mediante MCP sin clave | Igual que para `claude.ai` |
| `services.nvd.nist.gov`, o su réplica | 443 | Vulnerabilidades publicadas (NVD) | Si `VULNERABILITY_FEED_ENABLED=true` |
| `raw.githubusercontent.com`, o su réplica | 443 | Catálogo de la CISA de vulnerabilidades explotadas conocidas (réplica de la CISA en GitHub) y avisos de Kadratis | Si `VULNERABILITY_FEED_ENABLED=true` |
| `epss.empiricalsecurity.com`, o su réplica | 443 | Puntuaciones EPSS del día | Si `VULNERABILITY_FEED_ENABLED=true` |
| `euvdservices.enisa.europa.eu`, o su réplica | 443 | Base europea de vulnerabilidades (ENISA): catálogo europeo e identificadores EUVD | Si `VULNERABILITY_FEED_ENABLED=true` |
| `api.github.com`, `github.com`, `release-assets.githubusercontent.com` | 443 | La lista CVE.org (fichas redactadas por los editores) | Si `VULNERABILITY_FEED_ENABLED=true`, salvo con `CVE_LIST_FEED_ENABLED=false` o si `CVE_LIST_EXPORT_URL` designa una réplica |
| `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` | 443 | Avisos de seguridad de Ubuntu, Debian, Red Hat, AlmaLinux, SUSE y Alpine, y listas de paquetes de Ubuntu, Debian y Alpine | Si `VULNERABILITY_FEED_ENABLED=true` y un inventario incluye los paquetes de servidores Linux, o una aplicación tiene contenedores, salvo si `LINUX_PACKAGES_FEED_ENABLED=false` o si `LINUX_PACKAGES_FEED_URL` indica una réplica |
| `endoflife.date`, o su réplica | 443 | Versiones y fechas de fin de soporte del catálogo de tecnologías | Si `TECHNOLOGY_CATALOG_SYNC_ENABLED=true` |
| `api.worldbank.org` | 443 | Tipos de cambio anuales | Opcional |
| `open.er-api.com` | 443 | Tipos de cambio al contado | Opcional |

### Interno (ninguna regla de cortafuegos necesaria desde fuera)

Estas conexiones no salen del servidor: loopback o las redes Docker.

| Conexión | Puerto | Notas |
|------------|------|-------|
| nginx → contenedor de la API | 8080 | Vinculado a `127.0.0.1` |
| nginx → contenedor web | 8081 | Vinculado a `127.0.0.1` |
| Contenedor de la API → PostgreSQL | 5432 | Mediante `host.docker.internal`, que es la dirección del puente Docker del servidor (`172.17.0.1` por defecto). Permítalo solo desde las redes Docker (`172.16.0.0/12`). |
| Contenedor de la API → almacenamiento de objetos | 9000 | Mismo camino. En el ejemplo de instalación, el almacenamiento escucha únicamente en `172.17.0.1`. |
| Contenedor de la API → relay de correo en el servidor | Su `SMTP_PORT` | Solo cuando el relay se ejecuta en el servidor de Kadratis. Mismo camino: el relay escucha en `172.17.0.1`, y la regla permite su puerto desde `172.16.0.0/12`. |

Por defecto, Docker asigna a sus 15 primeras redes rangos dentro de `172.16.0.0/12` (`172.17.0.0/16` a `172.31.0.0/16`), y después bloques `/20` de `192.168.0.0/16`. En un servidor nuevo, los contenedores de Kadratis usan `172.18.0.0/16`. Un servidor que ya tiene muchas redes Docker puede colocarlos en `192.168.x.x`, fuera de estas reglas. Tras el primer arranque, `docker network inspect infra_default` muestra su subred. Si está fuera de `172.16.0.0/12`, añádala a las reglas de cortafuegos y a la línea de `pg_hba.conf` de PostgreSQL. La misma subred permite también una regla más restrictiva.

## Trabajos en segundo plano

La API ejecuta los trabajos programados siguientes. Las horas siguientes son los valores predeterminados, en UTC (el reloj del contenedor de la API). Los administradores ven los trabajos en **Administración → Instalación → Tareas programadas** (consulte [Tareas programadas](../scheduled-tasks.md)), donde cada uno puede desactivarse, reprogramarse o ejecutarse bajo demanda.

| Trabajo | Cuándo | Qué hace |
|-----|------|--------------|
| `check-expirations` | Diario 08:00 | Envía un correo a los responsables de contratos y líneas presupuestarias 30, 14, 7 y 1 día(s) antes de la próxima fecha límite de rescisión de un contrato, el fin de un contrato que no se renovará o el fin de validez de una línea. Solo los reciben los usuarios que activaron estas notificaciones, una vez al día. |
| `contract-renewal-tasks` | Diario 07:30 | Crea una tarea de decisión de renovación para el responsable de cada contrato cuya fecha límite de rescisión, o su fin en un contrato sin renovación, entra en el plazo de decisión. Una tarea por contrato y periodo. Vea [Contratos](../contracts.md#decisiones-de-renovacion). |
| `send-weekly-reviews` | Cada hora | Envía el resumen de la revisión semanal a los usuarios que lo activaron, en su propio día y zona horaria. |
| `lifecycle-status-sync` | Cada hora, y una vez al arrancar | Pasa a desactivados los datos maestros, contratos y líneas OPEX y CAPEX cuyo fin de validez ha pasado. |
| `entra-directory-sync` | Diario 03:00 | Actualiza los atributos de los usuarios y desactiva las cuentas eliminadas o desactivadas en el directorio. Solo funciona cuando el SSO con Entra está conectado y aprobado. Consulte [SSO con Microsoft Entra](sso-entra.md). |
| `attachment-orphan-cleanup` | Diario 03:00 | Elimina los registros de adjuntos de imágenes insertadas que ya no usa ningún texto. Mueve los documentos de un registro eliminado (la vista general de una aplicación, por ejemplo) a los documentos sin clasificar de la biblioteca Documentos gestionados, con una entrada en el registro de auditoría, para que un administrador los revise. |
| `storage-ghost-cleanup` | Domingo 04:00 | Elimina los archivos almacenados que no tienen registro de adjunto y tienen más de 7 días. |
| `list-context-purge` | Diario 03:30 | Elimina los filtros de lista guardados que nadie ha usado en 90 días. |
| `auth-event-retention` | Diario 03:40 | Elimina del registro de auditoría los eventos de inicio de sesión más antiguos que la conservación definida en la página [Seguridad](../security.md) (365 días por defecto). |
| `ai-conversation-retention` | Diario 02:00 | Archiva y purga las conversaciones de IA según la configuración de conservación. |
| `ai-search-index-reindex` | Diario 03:00 | Reconstruye el índice de búsqueda que usan las funciones de IA. |
| `ai-agent-activity-retention-purge` | Diario 03:25 | Elimina la actividad de los agentes más antigua que el periodo de conservación de cada agente. |
| `ai-mutation-preview-expiration` | Cada 5 minutos | Caduca las vistas previas de cambios de IA que nadie aprobó a tiempo. |
| `ai-helpdesk-glpi-new-ticket-ingestion` | Cada 5 minutos | Lee los nuevos tickets de GLPI para el agente del centro de servicios. |
| `ai-sre-monitoring-alert-ingestion` | Cada 5 minutos | Lee las nuevas alertas de la herramienta de monitorización conectada para el agente SRE. |
| `glpi-inventory-read` | Cada 6 horas | Lee el inventario de software del GLPI conectado y actualiza los servidores ya decididos. |
| `kad-inventory-review` | Cada 5 minutos, y al arrancar | Continúa las comprobaciones de inventario de Kad que una parada o un límite interrumpió. |
| `netbox-inventory-sync` | Cada hora | Mantiene los activos alineados con el inventario Netbox conectado. |

Los trabajos de las funciones Entra, Netbox, GLPI, monitorización e IA no tienen nada que hacer hasta que esa función está configurada.

Con varios procesos de API (`API_WORKERS`), cada trabajo se sigue ejecutando una sola vez por hora programada: los procesos acuerdan a través de la base de datos cuál lo ejecuta. Cuando la API se detiene (una actualización), un trabajo en curso dispone del tiempo de vaciado para terminar; uno que siga en ejecución en ese momento aparece como fallido ("interrupted") en la lista de tareas programadas y se vuelve a ejecutar en su siguiente hora.

Los trabajos necesitan que la API funcione como proceso de larga duración, que es lo que hacen los contenedores. `check-expirations` y `send-weekly-reviews` construyen los enlaces de sus correos a partir de `APP_BASE_URL`. Si no está definida, omiten su trabajo y la API escribe una línea en el registro ("application URL is not configured"). Si no hay ningún transporte de correo saliente configurado, omiten el envío.
