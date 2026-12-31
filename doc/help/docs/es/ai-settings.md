# Configuración de Kad

Esta página controla el [asistente de chat Kad](ai-assistant.md): con qué modelo IA habla, si el chat y la API MCP están activados, cuánto tiempo se conservan las conversaciones y qué claves y conexiones permiten a los clientes MCP externos acceder a sus datos. Cada campo se guarda en cuanto lo cambia (consulte [Guardado](#saving)). Es una pantalla centrada en el chat. Los modelos en sí (proveedores, claves, precios) se definen una sola vez en la página [Modelos IA](ai-models.md), y cada [agente IA](agents-workspace.md) elige su propio modelo en su pestaña Configuración, así que nada de lo que cambie aquí altera cómo funcionan los agentes.

## Dónde encontrarlo

- Módulo: **Administración**
- Ruta: **Administración → Inteligencia artificial → Kad**
- Ruta URL: `/admin/ai`
- Permiso: `ai_settings:admin`
- Indicador de funcionalidad: requiere que la superficie de configuración de IA esté habilitada. Cuando está desactivada, la página muestra un aviso («La configuración de IA está deshabilitada para esta instancia») y no hay controles disponibles.

---

## Modelo

### Modelo utilizado por Kad

Un único selector decide qué modelo responde a las preguntas del chat:

- **Modelo predeterminado (*nombre*)**: el predeterminado de la organización definido en la página [Modelos IA](ai-models.md), con su nombre para que vea lo que está usando. Es la primera opción y la respuesta habitual: déjelo aquí y Kad seguirá al predeterminado allá donde lo mueva.
- **Modelo incluido de Kadratis**: se muestra en lugar del anterior cuando no hay ningún predeterminado definido, en el servicio alojado. Kad funciona entonces con el modelo incluido en su suscripción, dentro de su volumen mensual de mensajes. Un administrador confirma antes el proveedor y el lugar donde trata los datos: consulte [Confirmar el modelo incluido de Kadratis](#confirmar-el-modelo-incluido-de-kanap).
- **Ningún modelo configurado**: se muestra cuando no hay predeterminado *ni* modelo incluido, que es el caso de las instalaciones locales. Tenga en cuenta que esta opción sigue diciendo *Ningún modelo configurado* hasta que algún modelo se marque con la estrella como predeterminado de la organización, aunque ya haya registrado varios: describe la alternativa por defecto, no su registro de modelos.
- **Cualquier modelo activo, por su nombre**: fije Kad a un modelo concreto, con independencia del predeterminado. Los modelos archivados no se ofrecen.

En el servicio alojado, una línea bajo el selector indica *Kad no utiliza el modelo incluido de Kadratis.* cuando la opción mostrada hace funcionar Kad con un modelo propio: el modelo predeterminado o un modelo elegido por su nombre. Sigue al selector. En la página [Modelos IA](ai-models.md), el modelo incluido muestra entonces **No se usa** si tampoco funciona con él ningún agente.

Así que hay dos formas de poner el chat en marcha: marcar un predeterminado con la estrella en la página [Modelos IA](ai-models.md) y dejar este selector en la primera opción, o elegir aquí un modelo por su nombre. Fijar uno aquí funciona exista o no un predeterminado.

El icono de ayuda junto a la etiqueta indica la página **Modelos IA**, que es de donde sale cada una de las opciones de la lista. Aquí ya no hay ningún proveedor, endpoint ni clave API que rellenar, ni ningún conmutador multimodal aparte: que el modelo pueda leer imágenes es una propiedad del modelo, que se define una sola vez en su editor.

### Confirmar el modelo incluido de Kadratis { #confirmar-el-modelo-incluido-de-kanap }

En el servicio alojado, un administrador confirma qué proveedor recibe sus datos antes de que Kad o un agente use el modelo incluido. Hasta entonces, ambos esperan.

Cuando Kad, o un agente sin modelo propio, funcionaría con el modelo incluido, aparece una línea de estado en la sección **Modelo**. Indica el proveedor y el lugar donde trata los datos, por ejemplo *Modelo incluido de Kadratis: Anthropic (lugar de tratamiento: Estados Unidos)*. Junto a ella aparece **Pendiente de confirmación** o **Confirmado**. Debajo de la línea se ve quién confirmó y cuándo. Si Kad y todos sus agentes usan modelos que usted añadió, la línea no se muestra y no hay nada que confirmar.

Una confirmación cubre lo que estas funciones envían al proveedor: las preguntas que se hacen a Kad, las preguntas en las que trabajan los agentes y los datos de Kadratis que leen para responder.

- **Confirmar** registra su confirmación. No activa Kad.
- **Habilitar chat** pide la confirmación cuando todavía falta. Actívelo: una ventana muestra el proveedor y el lugar de tratamiento antes de guardar nada. **Confirmar y activar** registra la confirmación y activa el chat. Si cierra la ventana, no se guarda nada y el chat sigue desactivado. La ventana también enlaza con la página [Modelos IA](ai-models.md), por si prefiere usar su propio modelo.
- Mientras falta la confirmación, la página de Kad muestra una casilla en lugar del campo de mensaje. Marcarla, como administrador de la configuración de Kad, registra la confirmación y activa Kad. Véase [Kad](ai-assistant.md#included-model-acceptance).
- **Retirar** elimina la confirmación, tras una segunda confirmación. Las funciones de IA que usan el modelo incluido se detienen hasta que un administrador vuelva a confirmar. Kad sigue activado y muestra un aviso a sus usuarios.
- Se vuelve a pedir confirmación cuando cambia el proveedor, su dirección de conexión, el nombre mostrado o el lugar de tratamiento. Un modelo nuevo del mismo proveedor no la pide. Si el proveedor cambia mientras su ventana está abierta, la ventana muestra el nuevo y le pide que lo revise.
- Kad y los agentes que funcionan con un modelo que usted añadió no necesitan confirmación. Los asistentes externos conectados por MCP tampoco dependen de ella, porque MCP no envía nada al modelo incluido.

En una instalación local no hay modelo incluido, así que esta sección no se aplica.

### Uso integrado

Cuando Kad funciona con el modelo incluido de Kadratis (sin elección explícita y sin predeterminado de la organización), aparece un bloque **Uso integrado** en la sección **Modelo**, con:

- Cuántos **mensajes lleva utilizados este mes** frente al límite, con una barra de progreso que se vuelve ámbar pasadas tres cuartas partes y roja cerca del tope
- La fecha en la que se **restablece** el volumen
- En el icono de ayuda junto a **Uso integrado**, un recordatorio de que usar sus propias claves API elimina el límite

El chat y los agentes de este espacio de trabajo comparten el volumen. Un mensaje es una pregunta de chat o un ticket revisado por un agente. Las solicitudes de asistentes externos por MCP no cuentan. Una flota de agentes muy activa lo agota más rápido, así que si está vigilando esta barra, vigile también la página [Uso y costes](ai-usage.md).

### Estado del proveedor

Bajo el selector, **Proveedor listo** o **Proveedor incompleto** indica si el modelo al que resuelve Kad es realmente utilizable. Mientras solo falte la confirmación del modelo incluido, esta línea se oculta y la línea de estado de arriba ocupa su lugar.

Cuando falta algo, una lista debajo da las causas: un modelo incompleto, o directamente ningún modelo. La solución está normalmente en la página [Modelos IA](ai-models.md) y no aquí.

---

## Funcionalidades

La sección **Funcionalidades** activa o desactiva las superficies de IA opcionales:

- **Habilitar chat**: activa o desactiva el espacio de chat dentro de la app para los usuarios finales. No se puede activar mientras la sección **Modelo** diga **Proveedor incompleto**: el cambio se rechaza, el rechazo aparece bajo el conmutador, y las causas se corrigen antes en la página [Modelos IA](ai-models.md). Una confirmación pendiente del modelo incluido es la excepción: activar el chat abre entonces la ventana de confirmación. Mientras el proveedor esté incompleto, solo se rechazan dos cambios: activar el chat y elegir un modelo que no se puede usar. Todos los demás campos se siguen guardando.
- **Habilitar MCP**: activa o desactiva la API MCP para los clientes externos. No espera a la confirmación del modelo incluido. Las solicitudes MCP no cuentan en el volumen mensual incluido.
- **Búsqueda web**: permite al asistente de chat Kad buscar en la web. Requiere una clave de búsqueda web en la instalación. Sin ella, el conmutador aparece en gris y su icono de información indica que la búsqueda web no está disponible en esta instalación. Al activarlo se guarda en el acto, sin probar la clave. Este conmutador se aplica al **asistente de chat** y a **Completar con Kad** en una [tecnología](technologies.md). Los agentes IA tienen su propia configuración de búsqueda web independiente, en la [pestaña Configuración](agents-workspace.md) de cada agente, que se basa en la misma configuración a nivel de instancia.

---

## Retención de conversaciones

- **Duración (días)**: las conversaciones de chat y sus mensajes con una antigüedad superior a este valor pasan a ser elegibles para la limpieza automática. Déjelo vacío para conservarlas indefinidamente.

## Guardado { #saving }

Esta página no tiene botón de guardar. Un conmutador o una opción se guarda en cuanto lo cambia. Un número se guarda un momento después de que deje de escribir, o cuando sale del campo. El encabezado de la página indica cuándo se está guardando un cambio y cuándo queda guardado.

Cuando Kadratis rechaza un cambio, el campo vuelve a mostrar el valor guardado y, debajo, el motivo. Corrija la causa y vuelva a cambiar el campo.

---

## Clave de búsqueda web y límites { #web-search-key-and-limits }

En una instalación on-premise, un Administrador cuyo acceso no está limitado a una parte de los datos ve además dos bloques marcados como *instalación*. Se aplican a toda la instalación, todas las organizaciones incluidas. En el servicio alojado, el administrador de la plataforma los define para todas las organizaciones en la página de IA de la plataforma.

### Clave de búsqueda web

La tarjeta **Clave de búsqueda web**, en la sección **Funcionalidades**, contiene la clave de API de Brave Search que usa la búsqueda web. La encontrará en el panel de la API de Brave Search, en la página **API Keys**.

- **Probar** ejecuta una búsqueda con la clave introducida, o con la clave guardada si el campo está vacío, y muestra el resultado.
- **Guardar** almacena la clave. Una vez guardada una clave, se puede activar el conmutador **Búsqueda web**.
- Para eliminar una clave guardada, haga clic en **Reemplazar**, deje el campo vacío y haga clic en **Guardar**.
- Cuando la clave procede de `BRAVE_SEARCH_API_KEY` en el archivo de configuración, el campo está bloqueado y solo queda **Probar**. Para definir la clave aquí, elimine esa línea del archivo y reinicie Kadratis.
- Sin `SETTINGS_ENCRYPTION_SECRET` (consulte [Funciones de IA](on-premise/configuration.md#opcional-funciones-de-ia)), Kadratis no puede almacenar una clave y la tarjeta lo indica.

### Respuestas e imágenes de tickets

La sección **Respuestas e imágenes de tickets** define tres valores:

| Campo | Intervalo | Valor predeterminado |
|---|---|---|
| **Longitud máxima de una respuesta de Kad (tokens)** | 1.024 a 128.000 | 16.384 |
| **Imágenes analizadas por ticket** | 1 a 10 | 5 |
| **Tamaño máximo de una imagen de ticket (MB)** | 1 a 50 | 20 |

Una respuesta que alcanza la longitud máxima se detiene ahí, y Kad lo indica después de lo que ha escrito. El razonamiento del modelo cuenta en esa longitud, así que un valor bajo puede no dejar espacio para la propia respuesta.

Un campo vacío usa el valor predeterminado, que se muestra en gris. Un valor fuera de su intervalo no se guarda: el intervalo aparece bajo el campo. Un valor definido en el archivo de configuración (`AI_CHAT_MAX_TOKENS`, `AI_AGENT_VISION_MAX_IMAGES`, `AI_AGENT_VISION_MAX_IMAGE_BYTES`) se muestra bloqueado, con *Definido en el archivo de configuración* debajo.

### Lo que la búsqueda web envía a Brave

Cada búsqueda web llama a `https://api.search.brave.com/res/v1/web/search` con la clave y las palabras de la búsqueda, y nada más de Kadratis. Antes de que salgan las palabras:

- se recortan a 256 caracteres;
- se eliminan los identificadores internos: identificadores de registros, referencias de negocio como `PRJ-3`, `REQ-1`, `DOC-12` o `T-4`, direcciones de correo electrónico y nombres de host o de activo como `srv-paris-01`;
- una búsqueda que se queda sin palabras tras eliminarlos no se envía.

Una búsqueda se detiene a los 5 segundos. La clave nunca se escribe en un registro.

---

## Claves y conexiones MCP

Los asistentes externos y los IDE acceden a Kadratis a través del Model Context Protocol (MCP), con los mismos datos que ve Kad. Se conectan de una de dos formas:

- **Conexión** (OAuth): Claude, Claude Desktop, Claude Code, ChatGPT y Grok inician sesión en Kadratis con la cuenta del propio usuario. Nadie crea ni copia una clave. Consulte [Conectar un cliente MCP](#connecting-an-mcp-client).
- **Clave API**: una clave de larga duración para Cursor, scripts y cualquier otro cliente MCP capaz de enviar un encabezado.

### Conexión o clave API { #connection-or-api-key }

| | Conexión (OAuth) | Clave API |
|---|---|---|
| Para | Cada persona que usa un asistente de IA con su propia cuenta de Kadratis | Un script, una herramienta compartida o un cliente que no puede iniciar sesión |
| Clientes | Claude (claude.ai), Claude Desktop, Claude Code, ChatGPT, Grok | Claude Code, Cursor, scripts, cualquier cliente MCP capaz de enviar un encabezado `Authorization` o `X-API-Key` |
| Configuración | Pegar la dirección del servidor en el cliente, iniciar sesión en Kadratis y hacer clic en **Autorizar** | Alguien que puede abrir esta página crea una clave; el secreto se pega en el cliente |
| Lee con | El acceso de la persona que inició sesión | El acceso de la persona que creó la clave |
| Duración | Se renueva de forma transparente durante 90 días, o menos si la **Vida útil máxima de la clave (días)** es más corta. Después, el usuario vuelve a conectarse | Hasta su revocación, o hasta la **Vida útil máxima de la clave (días)** |
| Red | HTTPS. Claude, Claude Desktop, ChatGPT y Grok: Kadratis accesible desde Internet. Todos los clientes: Kadratis llega al host del cliente por HTTPS (`claude.ai`, `chatgpt.com` o `grok.com`) | El cliente llega a Kadratis. Funciona dentro de una red privada, también por HTTP simple |
| Límites | Solo los clientes que publican un documento de metadatos de cliente: Claude, ChatGPT y Grok | Los conectores personalizados de Claude y Claude Desktop no la aceptan. Un secreto que hay que guardar de forma segura, rotar y revocar |

En el servicio alojado, Kadratis ya es accesible desde Internet por HTTPS: las conexiones funcionan sin nada que configurar. En una instalación on-premise, consulte [Conectar asistentes de IA mediante MCP](on-premise/configuration.md#connecting-ai-assistants-over-mcp) para saber qué abrir.

Las dos formas comparten el resto:

- **Habilitar MCP** debe estar activado (consulte **Funcionalidades** más arriba).
- Las mismas [herramientas](#herramientas-disponibles) de solo lectura, dentro de los derechos de acceso de la persona detrás de la clave o de la conexión.
- Un límite de 60 solicitudes MCP por minuto para cada clave y cada conexión. Por encima, las solicitudes se rechazan con un encabezado `Retry-After` que indica el número de segundos que hay que esperar.
- El mismo [registro MCP](#mcp-journal).

La sección **Claves y conexiones MCP** muestra un botón **Crear clave** (mientras MCP está activado, para las personas con acceso MCP, ver más abajo), la **Dirección del servidor** a la que se conectan los clientes (con un botón para copiarla), el límite de **Vida útil máxima de la clave (días)** y una tabla con **Etiqueta**, **Tipo**, **Persona**, **Creada**, **Expira**, **Último uso** y **Estado** (**Activa** o **Revocada**).

La columna **Tipo** indica **Clave API** o **Conexión**. Una fila de conexión muestra el nombre de la aplicación y el host al que vuelve, por ejemplo *Claude · claude.ai*. Una clave API muestra su prefijo junto a su etiqueta, por ejemplo *Portátil · abcd1234*. **Persona** indica quién creó la clave o aprobó la conexión.

### Crear una clave

Las claves las crean en esta página las personas que pueden abrirla y además tienen acceso MCP (`ai_mcp:reader`, o Administrador): **Crear clave** solo aparece para ellas, y solo mientras **Habilitar MCP** está activado. Cuando MCP está desactivado, una línea de la sección indica que no se puede crear ninguna clave; las claves existentes siguen en la lista y se pueden seguir revocando. Una clave lee con el acceso de la persona que la creó: una clave creada por un administrador lee todo lo que ve un administrador. Trátela como la contraseña de esa persona, y prefiera una conexión cuando cada usuario pueda iniciar sesión. Una persona con acceso MCP también crea sus propias claves en **Mi cuenta** → [Aplicaciones conectadas](connected-apps.md#claves-api).

1. Haga clic en **Crear clave**.
2. Introduzca una **Etiqueta** descriptiva (por ejemplo, «Cursor en mi portátil»). **Crear** permanece desactivado hasta que se introduce una etiqueta.
3. Haga clic en **Crear**. Kadratis genera un secreto de un solo uso que empieza por `kanap_mcp_`. Un rechazo se muestra en el diálogo.
4. Copie el secreto inmediatamente. Se muestra una sola vez y no puede recuperarse más tarde.
5. Si usa Claude Code con una clave, copie el **Comando de Claude Code** que aparece bajo la clave. Ya contiene la dirección del servidor y la clave.
6. Haga clic en **Listo**. Al cerrar el diálogo, con **Listo** o Escape, el secreto desaparece de la pantalla: el siguiente **Crear clave** empieza una clave nueva.

El campo **Vida útil máxima de la clave (días)** limita cuánto tiempo puede vivir cualquier clave recién emitida, independientemente de lo que solicite la petición. También limita cuánto dura una conexión. Déjelo vacío para no tener límite de expiración. Se guarda por sí solo, como los demás campos de la página.

### Revocar una clave o una conexión

Haga clic en el botón **Revocar** (una llave tachada, o un enlace roto para una conexión) al final de una fila activa y confirme. El cuadro de diálogo nombra la clave o la aplicación. Una clave revocada deja de funcionar de inmediato. Una conexión revocada corta el acceso de la aplicación de inmediato, y el usuario tiene que volver a conectarla. Las filas revocadas permanecen en la tabla con fines de auditoría. Revocar una fila ya revocada no cambia nada: conserva su primera fecha de revocación.

Los usuarios también pueden revocar sus propias claves y desconectar sus propias aplicaciones en su pestaña [Aplicaciones conectadas](connected-apps.md).

### Quién puede conectarse

- **Habilitar MCP** debe estar activado (consulte **Funcionalidades** más arriba).
- El usuario necesita el rol **AI MCP User**, o cualquier rol que dé acceso de lectura a MCP.
- El acceso es de solo lectura. Un cliente ve exactamente lo que el usuario ve en Kadratis, y nada más. En el caso de una clave, ese usuario es la persona que la creó.

### Conectar un cliente MCP { #connecting-an-mcp-client }

Cada cliente necesita la **Dirección del servidor**: su dirección de Kadratis seguida de `/api/ai/mcp`, por ejemplo `https://acme.kadratis.com/api/ai/mcp`. La sección **Claves y conexiones MCP** de esta página la muestra, con un botón para copiarla. Los usuarios que no pueden abrir esta página toman la dirección de Kadratis de su navegador y le añaden `/api/ai/mcp`.

Cada clave o aplicación conectada acepta hasta 60 solicitudes por minuto. Por encima, el servidor rechaza la solicitud y el cliente puede volver a intentarlo un minuto después.

#### Claude y Claude Desktop { #connecting-claude }

1. Añada Kadratis como conector personalizado: en Claude, abra **Settings > Connectors** y haga clic en **Add custom connector**.
2. Pegue la dirección del servidor. Si Claude pregunta cómo iniciar sesión, elija **Sign in now** y **Use Claude's published identity**. **Register automatically** no funciona con Kadratis, y no se necesita ningún ID ni secreto de cliente.
3. Confirme. Claude abre la página de inicio de sesión de Kadratis. Inicie sesión con su contraseña o con el inicio de sesión único.
4. Kadratis muestra *Claude solicita leer sus datos de Kadratis*. La pantalla indica lo que Claude puede hacer (leer lo que usted ve, dentro de sus propios derechos de acceso), el host al que vuelve, y la cuenta y el espacio de trabajo con los que ha iniciado sesión. Si la cuenta no es la suya, haga clic en **¿No es usted?** para iniciar sesión con otra.
5. Haga clic en **Autorizar**. Claude queda conectado. **Rechazar** cierra la solicitud y no se conecta nada.

Claude Desktop usa los mismos conectores que claude.ai: añada el conector en cualquiera de los dos. Claude llama a Kadratis desde los servidores de Anthropic, así que la dirección del servidor debe ser accesible desde Internet por HTTPS.

En una instalación autoalojada, un administrador puede compartir un enlace que abre el cuadro de diálogo **Add custom connector** con el nombre y la dirección ya rellenados. Sustituya el final por la dirección de su propio servidor, codificada para URL (`:` se convierte en `%3A`, `/` en `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.example.com%2Fapi%2Fai%2Fmcp
```

#### Claude Team y Enterprise

Un Owner de la organización añade el conector personalizado una sola vez, con la dirección del servidor, para toda la organización de Claude. Después, cada miembro hace clic en **Connect** en el conector e inicia sesión con su propia cuenta de Kadratis. Cada miembro ve solo sus propios datos de Kadratis.

#### Claude Code

Añada el servidor sin clave:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp
```

Después ejecute `claude mcp login kanap`, o simplemente use el servidor: Claude Code abre su navegador en la página de inicio de sesión de Kadratis y luego en la misma pantalla descrita arriba. El navegador vuelve a su propio ordenador, así que Kadratis no necesita ser accesible desde Internet: su ordenador llega a Kadratis por HTTPS, y Kadratis llega a `claude.ai` por HTTPS.

#### ChatGPT y Grok { #connecting-chatgpt-grok }

ChatGPT y Grok se conectan de la misma forma que Claude.

1. Añada Kadratis como servidor MCP personalizado con la dirección del servidor:
    - **ChatGPT**: añada un servidor MCP personalizado o una aplicación personalizada. El menú depende de su plan y de su espacio de trabajo, y es posible que un administrador del espacio de trabajo tenga que permitirlo antes. Consulte [Developer mode and MCP apps in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).
    - **Grok**: abra `grok.com/connectors`, haga clic en **New Connector** y luego en **Custom**. En Grok Business y Enterprise, un administrador del equipo añade primero el conector en la consola de xAI. Consulte [Grok connectors](https://docs.x.ai/grok/connectors).
2. Inicie sesión en Kadratis con su contraseña o con el inicio de sesión único.
3. Kadratis muestra la misma pantalla que para Claude, con el nombre de la aplicación y el host al que vuelve (`chatgpt.com`, `grok.com` o `console.x.ai`).
4. Haga clic en **Autorizar**.

ChatGPT y Grok llaman a Kadratis desde sus propios servidores, así que la dirección del servidor debe ser accesible desde Internet por HTTPS. Kadratis también lee la descripción pública de cada aplicación en `chatgpt.com` o `grok.com` por HTTPS.

#### Recordar esta aplicación

La casilla **Recordar esta aplicación** está marcada por defecto. Si sigue marcada, la siguiente conexión de la misma aplicación por el mismo usuario es más rápida:

- Claude Code, que vuelve a su propio ordenador, se autoriza sin ninguna pantalla.
- Claude, Claude Desktop, ChatGPT y Grok muestran una pantalla corta con un único botón **Continuar**.

Desmarque la casilla para ver la pantalla completa cada vez. Desconectar la aplicación olvida esta elección.

Una conexión mantiene la sesión por sí sola hasta 90 días, o menos si la **Vida útil máxima de la clave (días)** es más corta. Después, el usuario vuelve a conectarse.

#### Cursor, scripts y otros clientes

Estos clientes usan una clave API (consulte [Crear una clave](#crear-una-clave)). La clave se envía en el encabezado `Authorization: Bearer kanap_mcp_...` de cada petición. Los clientes que no pueden definir este encabezado pueden usar `X-API-Key: kanap_mcp_...` en su lugar. La clave debe estar activa y sin caducar.

En Cursor, añada un servidor remoto (HTTP) en `mcp.json`:

```json
{
  "mcpServers": {
    "kanap": {
      "url": "https://acme.kadratis.com/api/ai/mcp",
      "headers": { "Authorization": "Bearer kanap_mcp_..." }
    }
  }
}
```

Claude Code también acepta una clave, por ejemplo en un equipo sin navegador, o cuando Kadratis no puede llegar a `claude.ai`:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp --header "Authorization: Bearer kanap_mcp_..."
```

### Herramientas disponibles

El servidor MCP es de solo lectura. Un cliente puede buscar y leer sus datos, sin poder cambiar nada. Una clave o una conexión obtiene las diecinueve herramientas siguientes, y veinte cuando la búsqueda web está activada para su organización. Una persona solo ve las herramientas de los datos que su rol le permite leer.

| Herramienta | Qué hace |
|---|---|
| `search_all` | Busca en todos los tipos de registro por palabra clave |
| `describe_entity_filters` | Enumera los filtros disponibles para un tipo de registro |
| `query_entities` | Enumera los registros que coinciden con unos filtros |
| `aggregate_entities` | Cuenta o suma registros, agrupados por un campo |
| `get_filter_values` | Enumera los valores posibles de un filtro |
| `get_application_classification_catalog` | Lee los niveles de clasificación de las aplicaciones: criticidad, tiempo máximo tolerable de interrupción, olas de recuperación |
| `get_entity_detail` | Lee un registro completo |
| `get_entity_context` | Lee los registros vinculados a un registro |
| `get_entity_comments` | Lee los comentarios de un proyecto o una tarea |
| `get_record_history` | Lee el historial de un registro, tal como lo muestra su pestaña Historial |
| `get_roadmap` | Lee la hoja de ruta del portafolio: fines calculados y carga planificada |
| `search_knowledge` | Busca en la base de conocimiento |
| `get_document` | Lee un documento de la base de conocimiento, con sus cambios sin publicar para una persona que puede editarlo |
| `list_help_topics` | Lista las páginas y las secciones del manual de usuario |
| `read_help_section` | Lee una página o una sección del manual de usuario, con su enlace |
| `find_setting` | Encuentra las páginas de configuración que más probablemente contienen un ajuste, con su ruta de menú, las palabras de la pregunta que cada una no menciona, si la persona puede abrirla y cambiarla, y el derecho que necesita |
| `search_cve_names` | Encuentra los productos publicados en CVE.org por nombre o por editor, con las entradas correspondientes del catálogo de tecnologías y las tecnologías que ya los siguen |
| `get_software_inventory` | Lee el inventario de software: lo que se ha encontrado en los servidores, lo que espera una decisión y lo que se escribiría al aplicarlo. Para las personas que administran la infraestructura |
| `get_vulnerability_updates` | Enumera las actualizaciones pendientes frente a las vulnerabilidades, empezando por la primera que hacer: la versión a la que pasar, lo que corrige, lo que queda por confirmar o abierto, los servidores y las aplicaciones. Disponible cuando se siguen las vulnerabilidades |
| `web_search` | Busca en la web, cuando la búsqueda web está activada para su organización |

Cuando un cliente se conecta, el servidor le indica qué espacio de trabajo lee, que solo lee, que lee con los derechos de la persona detrás de la clave o de la conexión, cómo buscar (centros de coste, calendarios, dimensiones y colaboradores incluidos), dónde leer los tipos de cambio y qué datos no lee (el registro de auditoría y los agentes de IA). Solo lee los roles y la configuración de acceso a los datos para una persona que administra los usuarios y tiene acceso a todos los datos. También le indica que busque dónde se define un ajuste con `find_setting`, y que responda a las preguntas sobre el uso de Kadratis a partir del manual de usuario.

Una llamada que el servidor rechaza vuelve con su causa, para que el asistente pueda explicarla: una herramienta desconocida, una herramienta que cambiaría datos, una herramienta que la clave no permite o datos que la persona no puede leer.

## Registro MCP { #mcp-journal }

El **Registro MCP**, plegado al final de la página, enumera cada llamada a herramientas hecha por los clientes MCP de su organización, de la más reciente a la más antigua:

- **Fecha**
- **Persona**: el propietario de la clave o de la conexión
- **Clave o conexión**: el nombre de la clave, o la aplicación y su dominio para una conexión (*Claude · claude.ai*). *Clave eliminada* cuando la clave ya no existe
- **Herramienta**
- **Resultado**: **Completada**, **Rechazada** o **Fallida**, con la causa junto a un rechazo o un fallo (por ejemplo *El servidor es de solo lectura*, *La clave no permite esta herramienta*, *Clave revocada*)
- **Duración**: un guion cuando se desconoce

Filtre la lista por **Persona**, **Clave o conexión** y **Resultado**, cada uno con uno o varios valores marcados, y por **Periodo** (últimas 24 horas, últimos 7 días, últimos 30 días o todo el periodo). Muestra 25 llamadas por página. Use **Anterior** y **Siguiente** para pasar de una página a otra.

Haga clic en una línea para ver los argumentos que envió la llamada, acortados. Para un rechazo o un fallo, la línea muestra su motivo; su causa completa se muestra a la persona que hizo la llamada y a un Administrator. Los valores secretos aparecen como *Oculto*.

El registro también guarda las llamadas hechas con una clave o una conexión revocada o caducada, o cuyo propietario ya no puede conectarse. Nunca guarda una clave ni un token.

---

## Consejos

- **Deje Kad en el modelo predeterminado salvo que tenga un motivo para no hacerlo.** Fijar el chat a un modelo concreto significa que deja de seguir al predeterminado de la organización: útil cuando el chat y los agentes necesitan realmente modelos distintos, y una molestia el resto del tiempo.
- **Es fácil subestimar el volumen del chat.** La página [Uso y costes](ai-usage.md) valora cada mensaje de chat a las tarifas registradas con él; un asistente muy usado con un modelo caro aparece allí mucho antes de aparecer en una factura.
- **Un modelo con visión es un requisito de los agentes, no del chat.** Si sus agentes de triaje necesitan leer capturas de pantalla de los tickets, eso corresponde al modelo de *ellos*: consulte **Comprende imágenes** en la página [Modelos IA](ai-models.md).
- **Prefiera las conexiones para Claude.** Cada persona inicia sesión con su propia cuenta y lee con su propio acceso, así que nadie comparte una clave. Reserve las claves para los clientes que las necesitan, rótelas y use **Vida útil máxima de la clave (días)** para imponer un tope que ninguna petición pueda superar.
- **Establezca una ventana de retención.** Conservar las conversaciones para siempre es conveniente hasta que la base de datos crece demasiado o una revisión de conformidad pregunta cuánto tiempo se conserva el contenido del chat: 90 o 180 días es un punto de partida habitual.
- **GLPI se configura en otro sitio.** La conexión de ticketing con la que trabajan sus agentes se configura en **Administración → Integraciones**, no aquí; consulte [Integraciones](integrations.md).
