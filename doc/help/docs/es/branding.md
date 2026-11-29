# Personalización

Use la página Personalización para aplicar la identidad de su empresa en Kadratis. Aquí define el nombre del espacio de trabajo, el logotipo y los colores principales, y el cambio es visible para todos los usuarios de su espacio de trabajo la próxima vez que recarguen la página.

## Dónde encontrarlo

- Módulo: menú **Administración** → **Personalización**
- Ruta: `/admin/branding`
- Permiso: `organization:reader` para ver, `organization:admin` para modificar. Un lector ve los mismos campos, en gris, sin ningún botón
- Disponible solo en hosts de espacio de trabajo (no en el host de administración de plataforma)

Los cambios se aplican únicamente a su espacio de trabajo actual.

## Qué puede personalizar

La página tiene el campo **Nombre del espacio de trabajo** y dos secciones, **Logo** y **Colores primarios**. El logotipo y los colores son opcionales. Sin logotipo propio, el encabezado muestra el logotipo de Kadratis. Sin colores personalizados, Kadratis usa los colores de tema predeterminados.

- **Nombre del espacio de trabajo**
  - Identifica su espacio de trabajo en el encabezado, la pestaña del navegador, los correos electrónicos y las herramientas de IA (vea [Dónde aparece el nombre del espacio de trabajo](#donde-aparece-el-nombre-del-espacio-de-trabajo))
  - De 1 a 120 caracteres
  - La dirección del espacio de trabajo sigue igual
- **Logo**
  - Aparece en la barra superior de la app (cuando ha iniciado sesión)
  - Aparece en el encabezado de la página de inicio de sesión
  - Un segundo logotipo opcional para el modo oscuro
  - Sin logotipo propio, el logotipo de Kadratis, en su versión clara u oscura
  - **Usar el nombre del espacio de trabajo** muestra el nombre en lugar de cualquier logotipo
- **Colores primarios**
  - Un color principal para el **modo claro**
  - Un color principal para el **modo oscuro**
  - Utilizado por la barra de la app, los botones principales y los enlaces

## Nombre del espacio de trabajo

Escriba el nombre. Se guarda tras una breve pausa en la escritura, o cuando sale del campo. Un nombre vacío o de más de 120 caracteres no se guarda: el error permanece bajo el campo hasta que lo corrija.

**Restablecer la identidad visual por defecto** deja el nombre como está. Quita los logotipos y los colores personalizados, y desmarca **Usar el nombre del espacio de trabajo**.

## Dónde aparece el nombre del espacio de trabajo

- **Encabezado de la aplicación y página de inicio de sesión**: cuando **Usar el nombre del espacio de trabajo** está marcado, el encabezado muestra el nombre en lugar del logotipo, y la página de inicio de sesión muestra el símbolo de Kadratis y el nombre.
- **Pestaña del navegador**: el título de la pestaña es el nombre. Una página de proyecto, solicitud, tarea o línea presupuestaria muestra primero el registro, por ejemplo `PRJ-3 Nuevo ERP | Acme`.
- **Aplicación instalada**: cuando alguien instala Kadratis en un teléfono o un ordenador, la aplicación toma el nombre.
- **Correos electrónicos**: el encabezado muestra el nombre cuando **Usar el nombre del espacio de trabajo** está marcado y, si no, su logotipo o el logotipo de Kadratis. Los asuntos de los correos de restablecimiento de contraseña, invitación, revisión semanal y restablecimiento del espacio de trabajo llevan el nombre, por ejemplo «Restablecer su contraseña en Acme». El botón de la revisión semanal dice «Abrir Acme». En la nube, el nombre del remitente es «Acme via Kadratis». En una instalación on-premise, el remitente es el definido en la instalación (`SMTP_FROM`).
- **Herramientas de IA**: cuando una herramienta de IA (Claude, ChatGPT y otras) se conecta a través del servidor MCP, la página de autorización muestra el nombre, y la herramienta lo muestra como nombre del servidor.

Sin nombre definido, o con el nombre predeterminado on-premise «My Organization», estos lugares muestran «Kadratis».

## Configuración del logotipo

### Archivos compatibles

- Formatos: `PNG`, `JPG/JPEG`, `GIF`, `WEBP`
- Tamaño máximo: `20 MB`
- Un archivo cuyo contenido no sea una imagen en uno de estos formatos se rechaza, sea cual sea su nombre.

### Formato de logotipo recomendado

- Use un logotipo ancho y horizontal (preferiblemente con fondo transparente).
- Mantenga el contenido importante centrado: el área del encabezado es compacta.
- Para una representación nítida, use al menos unas 2× el tamaño mostrado (por ejemplo, `280x72` o superior).

### Cómo configurarlo

La sección muestra una vista previa del encabezado claro y otra del encabezado oscuro, cada una con sus botones **Subir logo** y **Eliminar logo**. Sin logotipo propio, las vistas previas muestran el logotipo de Kadratis.

1. Bajo la vista previa clara, haga clic en **Subir logo** y elija su archivo. El logotipo se publica en cuanto lo elige.
2. Si su logotipo se lee mal sobre un fondo oscuro (texto oscuro, por ejemplo), suba una segunda versión bajo la vista previa oscura.
3. Con un logotipo del modo claro y sin logotipo del modo oscuro, **Usar el logo del modo claro** decide lo que muestra el modo oscuro: el logotipo del modo claro cuando está activado, el logotipo oscuro de Kadratis cuando está desactivado. El interruptor solo aparece en ese caso.
4. Compruebe ambas vistas previas.

Para mostrar el nombre del espacio de trabajo en lugar de cualquier logotipo, marque **Usar el nombre del espacio de trabajo**. La elección se aplica de inmediato al encabezado y a los correos electrónicos; la página de inicio de sesión muestra el símbolo de Kadratis y el nombre. Mientras está marcada, los campos del logotipo y el interruptor del modo oscuro aparecen en gris, la ayuda junto a la casilla explica por qué, y sus logotipos siguen guardados para cuando la desmarque.

Un archivo de más de 20 MB se rechaza antes de enviarse. Un archivo rechazado deja el logotipo actual en su sitio, con el motivo bajo su vista previa.

Para eliminar un logotipo, haga clic en **Eliminar logo** bajo su vista previa. Se elimina de inmediato, y el otro logotipo se mantiene.

El modo oscuro muestra el logotipo del modo oscuro cuando existe. El modo claro muestra el logotipo del modo claro. Cada modo sin logotipo propio muestra el logotipo de Kadratis de ese modo: con solo un logotipo del modo oscuro, el modo claro muestra el logotipo de Kadratis. Los correos electrónicos usan siempre el logotipo del modo claro, o el logotipo de Kadratis, ya que su fondo es claro.

## Configuración del color principal

Puede establecer colores para **Color primario modo claro** y **Color primario modo oscuro** de forma independiente. Cada color ofrece cuatro formas de introducir un valor:

- Entrada hexadecimal (`#RRGGBB`), guardada cuando sale del campo. Un valor en otro formato no se guarda, y el error permanece bajo el campo.
- Un diálogo de selección de color (icono de paleta), guardado al cerrarse el selector
- Chips de paleta predefinida (una fila curada por modo), guardados al hacer clic
- Una acción **Borrar** para eliminar el valor personalizado, guardada al hacer clic

### Comportamiento claro/oscuro

- **Color primario modo claro** se utiliza en modo claro.
- **Color primario modo oscuro** se utiliza en modo oscuro.
- Si solo un modo tiene un color, Kadratis reutiliza ese color en el otro modo como respaldo.
- Si ambos campos están vacíos, Kadratis utiliza sus colores de tema predeterminados.

### Advertencia de contraste

Después de elegir los colores, la página evalúa qué tan legible es el texto sobre el fondo elegido. Si el contraste cae por debajo del umbral legible para cualquiera de los modos, aparece una advertencia informativa con la relación de contraste.

La advertencia no bloquea nada: los colores se guardan. El contraste bajo suele significar texto blanco sobre un color pálido o texto oscuro sobre un color saturado, ambos cansan la vista en interfaces reales.

## Guardar y restablecer

Cada campo se guarda solo, sin botón Guardar: el nombre tras una pausa en la escritura o cuando sale del campo, un color escrito cuando sale del campo, un logotipo en cuanto lo elige, y un chip de paleta, **Borrar**, el selector de color, el interruptor del modo oscuro y **Usar el nombre del espacio de trabajo** de inmediato. Junto al título de la página, la página indica **Guardando…** y luego **Guardado**. Un valor rechazado vuelve al valor guardado, con el motivo bajo su campo.

**Restablecer la identidad visual por defecto**, en la parte superior de la página, elimina los dos logotipos y borra los colores personalizados, el modo oscuro vuelve a usar el logotipo del modo claro y **Usar el nombre del espacio de trabajo** se desmarca: el encabezado muestra el logotipo de Kadratis. El nombre del espacio de trabajo se mantiene. Pide confirmación primero, y solo aparece cuando algo difiere de los valores por defecto.

Cada cambio queda registrado en el **Registro de auditoría**, en el espacio de trabajo: quién cambió qué, con el valor anterior y el posterior. Un logotipo sustituido por otro archivo se registra como sustituido. Los nombres de archivo y las ubicaciones de almacenamiento no se registran.

## Consejos

- **Pruebe en ambos temas**: cambie entre tema claro y oscuro después de un cambio: el mismo color de marca rara vez funciona en ambos modos.
- **Prefiera un fondo transparente**: los logotipos simples con fondo transparente proporcionan la representación más limpia del encabezado, especialmente en modo oscuro.
- **Use Restablecer de forma deliberada**: elimina tanto los logotipos como todos los colores personalizados de una sola vez. Para deshacer un único cambio, vuelva a introducir el valor anterior.
- **Los colores de marca son para acentos**: Kadratis utiliza el color principal en barras de la app, botones principales y enlaces. Elija algo que se lea limpiamente en tamaño de botón, no solo en un sitio de marketing.
