# Aplicaciones conectadas

La pestaña **Aplicaciones conectadas** enumera las aplicaciones que pueden leer sus datos de Kadratis en su nombre, como Claude, Claude Desktop, Claude Code, ChatGPT o Grok. Es donde usted ve estos accesos y los corta.

## Dónde encontrarlo

- Ruta: haga clic en su avatar (arriba a la derecha), luego en **Mi cuenta** y después en la pestaña **Aplicaciones conectadas**
- Ruta URL: `/settings/connected-apps`
- Visible cuando MCP está activado para su espacio de trabajo y usted tiene acceso MCP (el rol **AI MCP User**, o un rol que lo incluya)

## Aplicaciones conectadas

Cada fila muestra:

- El nombre de la aplicación y el host al que vuelve, por ejemplo *Claude · claude.ai*
- La fecha en que la conectó
- La fecha y la hora en que leyó sus datos por última vez

Una aplicación solo lee lo que usted ve en Kadratis, dentro de sus propios derechos de acceso. No puede cambiar nada.

Para cortar un acceso, haga clic en **Desconectar** y confirme. La aplicación pierde el acceso de inmediato. Para volver a usarla, conéctela de nuevo desde la aplicación. Desconectar también olvida la elección **Recordar esta aplicación** que hizo al conectarla.

Cuando no tiene ninguna aplicación conectada ni ninguna clave API, la pestaña muestra una línea y un enlace a las instrucciones. Para conectar una aplicación, consulte [Conectar un cliente MCP](ai-settings.md#connecting-an-mcp-client).

## Claves API

Debajo de las conexiones, la pestaña enumera sus propias claves API MCP activas, con su etiqueta, prefijo, fecha de creación, y la fecha y la hora de su último uso.

Para crear una clave, haga clic en **Crear clave** en la parte superior de la pestaña, asígnele una etiqueta y copie la clave y el comando de Claude Code: la clave solo se muestra una vez. El botón aparece mientras MCP está activado para su espacio de trabajo. Después, la lista solo muestra el prefijo de la clave.

Para detener una clave, haga clic en **Revocar** y confirme. Todos los clientes que usan la clave pierden el acceso de inmediato, y esto no se puede deshacer. Los administradores también ven y revocan las claves en la página [Configuración de Kad](ai-settings.md#claves-y-conexiones-mcp).
