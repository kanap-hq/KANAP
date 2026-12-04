# Archivo de configuración

La página Archivo de configuración muestra las variables de entorno de la instalación, de dónde viene cada valor y, cuando no es secreto, el valor. Responde a «¿qué valor usa Kadratis?» sin abrir el servidor. La página es de solo lectura. La [Referencia de la configuración](configuration-reference.md) describe cada variable.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta en el menú: **Administración → Instalación → Archivo de configuración**
- Ruta: `/admin/installation/configuration-file`
- Acceso: el rol **Administrador** con acceso a todos los datos. Cualquier otra persona ve la página de acceso denegado.

## Qué muestra la página

La frase de arriba da la regla: el archivo de configuración prevalece. Para ajustar un valor en una página de Kadratis, quite su línea de `.env` y vuelva a crear el contenedor de la API. También da la fecha de inicio de Kadratis: los valores del archivo son los leídos en ese momento.

Las variables están agrupadas por tema (despliegue, direcciones, inicio de sesión y tokens, base de datos, almacenamiento, correo electrónico, etc.). Cada línea indica:

- el nombre de la variable y su descripción, en su idioma;
- el valor que se aplica;
- el origen del valor;
- un enlace a la página que lo ajusta, cuando una página de Kadratis ofrece el ajuste y usted puede abrirla.

| Origen | Significado |
|--------|-------------|
| **Definido en el archivo** | El archivo `.env` define la variable. Ninguna página de Kadratis puede cambiarla. |
| **Introducido en pantalla** | El valor se introdujo en una página de la instalación (Correo electrónico, Seguridad, la clave de búsqueda web y los límites de Kad, la aplicación de Microsoft de Autenticación) y el archivo no lo define. |
| **Valor por defecto** | Ni el archivo ni una página lo definen: Kadratis usa su valor por defecto. |

«El valor del archivo de configuración no se puede leer y se ignora» bajo una línea significa que el archivo define un valor que Kadratis no acepta, por ejemplo una duración que no sabe leer. En su lugar se aplica el valor introducido en pantalla o el valor por defecto.

Un nombre anterior que el archivo aún define (por ejemplo `PUBLIC_APP_URL`) tiene su propia línea, que nombra la variable a la que corresponde. Renómbrelo en `.env` en su próximo cambio.

El campo de filtro encima de la lista conserva las variables cuyo nombre o descripción contiene las palabras escritas.

## Secretos y credenciales

El servidor nunca envía estos valores a la página:

- los secretos (claves, contraseñas, `JWT_SECRET`, `AWS_SECRET_ACCESS_KEY`, `SMTP_PASSWORD`, ...), definidos en el archivo o introducidos en una página: la línea indica **Definido** o **No definido**;
- las direcciones que llevan un usuario y una contraseña (`DATABASE_URL`) y el identificador de la clave del almacenamiento (`AWS_ACCESS_KEY_ID`): también **Definido** o **No definido**;
- en cualquier otro valor, todo lo de una dirección salvo su origen (esquema, host y puerto): ni usuario, ni contraseña, ni ruta, ni parámetros, donde puede haber una clave o una firma. Una dirección que la página no puede mostrar así (con un usuario, o sin esquema y con una `@`) se sustituye por `***`. Una dirección de correo o un remitente (`Nombre <dirección>`) se muestra tal cual.

Las variables que Kadratis no conoce nunca se listan, contenga lo que contenga el entorno del servidor.

## Qué no está en la página

Algunas variables se leen fuera de la API y la página no las lista: el puerto y el destino del contenedor web (`KANAP_WEB_PORT`, `KANAP_API_UPSTREAM`), la versión que inicia Compose (`KANAP_VERSION`), las variables de Node.js (`NODE_ENV`, `NODE_EXTRA_CA_CERTS`) y las variables de desarrollo y pruebas. Se describen en [Configuración](configuration.md).

## Cambiar un valor

Edite `.env` y vuelva a crear el contenedor de la API:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

La página muestra los nuevos valores y la nueva fecha de inicio cuando la API se ha iniciado de nuevo. Para ajustar un valor en una página de Kadratis, quite su línea de `.env` y ejecute el mismo comando.
