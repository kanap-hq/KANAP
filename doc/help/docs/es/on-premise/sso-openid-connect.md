# SSO con OpenID Connect (Keycloak)

Las personas inician sesión en Kadratis con su cuenta de empresa, que gestiona su propio servidor OpenID Connect. Esta guía le lleva desde la creación del cliente en Keycloak hasta un inicio de sesión que funciona. Vale para un espacio de trabajo en la nube y para una instalación on-premise: la pantalla y los pasos son los mismos.

## Qué obtiene

- Un botón **Iniciar sesión con Keycloak** en la página de inicio de sesión, con el nombre que elija en lugar de Keycloak.
- Una cuenta creada en el primer inicio de sesión, sin ningún derecho hasta que un administrador le asigne un rol.
- Las cuentas de Kadratis existentes, vinculadas a la cuenta de empresa con la misma dirección de correo.
- Contraseñas que siguen siendo válidas. Un administrador con contraseña puede iniciar sesión aunque el servidor esté parado.

Kadratis lee quién es la persona: identificador, dirección de correo y nombre. Los roles se asignan en Kadratis. Los grupos de su servidor no se leen, su directorio no se sincroniza, y cerrar la sesión en Kadratis no cierra la del servidor.

Un espacio de trabajo tiene un solo proveedor a la vez: OpenID Connect o [Microsoft Entra ID](../authentication.md#microsoft-entra-id).

## Antes de empezar { #before-you-start }

Necesita:

- **Derechos en Kadratis**: Organización y Usuarios en el nivel Administrador, y acceso a todos los datos. El rol Administrador con acceso a todos los datos los tiene.
- **Una contraseña en una cuenta de administrador**, para entrar si el servidor deja de responder.
- **Una cuenta de administrador en Keycloak**, en el realm que contiene a sus usuarios, y dos cuentas de ese realm: la suya para la prueba y una corriente para comprobar el resultado. El [paso 3](#keycloak-accounts) las crea.
- **HTTPS** en Kadratis y en su servidor, con certificados válidos.
- **Acceso de red** de Kadratis a su servidor, y de los navegadores de sus usuarios a su servidor, en la misma dirección.
- **Relojes en hora** en ambos lados. Kadratis acepta una diferencia de 60 segundos.

En la nube, su servidor debe ser accesible desde Internet, con un certificado firmado por una autoridad pública. Una dirección de una red privada se rechaza.

### En una instalación on-premise { #on-premise-prerequisites }

Compruebe tres puntos más. Los comandos valen para una instalación con Docker Compose en `/opt/kanap`.

**1. El archivo de configuración.** `.env` debe contener:

- `APP_BASE_URL`: la dirección exacta que abren los usuarios. La dirección de retorno se construye a partir de ella.
- `SETTINGS_ENCRYPTION_SECRET`: Kadratis cifra con ella el secreto de cliente. Si falta la variable, genere un valor con `openssl rand -hex 32` y añádalo. Si ya tiene un valor, con este nombre o con el anterior, `AI_SETTINGS_ENCRYPTION_SECRET`, consérvelo: cambiarlo hace ilegibles los secretos ya guardados.

Después de un cambio en el archivo, vuelva a crear la API:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

**2. El certificado de su servidor.** Si lo firma la autoridad interna de su empresa, la API debe conocer esa autoridad. Copie el certificado de la autoridad en formato PEM:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

Si `NODE_EXTRA_CA_CERTS` ya está en `.env`, añada su certificado al archivo que indica la variable. Consulte [Certificados de una autoridad interna](configuration.md#opcional-certificados-de-una-autoridad-interna).

**3. La red.** Pida a la API que lea su servidor, con su propia dirección en lugar del ejemplo:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'fetch("https://sso.example.com/realms/company/.well-known/openid-configuration").then(async r=>console.log(r.status,(await r.json()).issuer),e=>console.log(e.cause?.code||e.message))' </dev/null
```

Una línea con `200` y la dirección de su servidor significa que la API llega a él y acepta su certificado. La dirección de esa línea es la que debe introducir en Kadratis. Si no, la línea da la causa: `ENOTFOUND` para un nombre que la API no puede resolver, `ECONNREFUSED` para un puerto cerrado, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` para una autoridad desconocida.

Un **servicio de correo** no es obligatorio. Sin él, Kadratis no puede vincular una cuenta existente, porque la vinculación se confirma por correo. Consulte [Qué ocurre con las cuentas](#accounts).

## Paso 1: copiar la dirección de retorno { #return-address }

La dirección de retorno es a la que su servidor devuelve a las personas después de iniciar sesión.

1. En Kadratis, abra **Administración → Autenticación**.
2. En la tarjeta **OpenID Connect**, haga clic en **Configurar**, busque **Dirección de retorno** y haga clic en **Copiar**.

Es la dirección de su espacio de trabajo seguida de `/api/auth/oidc/callback`, por ejemplo `https://kadratis.company.com/api/auth/oidc/callback`. Cada espacio de trabajo tiene la suya.

## Paso 2: crear el cliente en Keycloak { #keycloak-client }

Estos pasos siguen la consola de administración de Keycloak 26. Sus etiquetas se dan en inglés.

1. Abra la consola de administración. En **Manage realms**, elija el realm que contiene a sus usuarios. Para crear uno, haga clic en **Create realm**, introduzca un **Realm name** y haga clic en **Create**. Reserve el realm `master` para la administración de Keycloak.
2. Abra **Clients** y haga clic en **Create client**.
3. En **General settings**:
    - **Client type**: **OpenID Connect**
    - **Client ID**: `kadratis`, u otro nombre que elija
    - Haga clic en **Next**.
4. En **Capability config**:
    - **Client authentication**: **On**. El cliente tiene entonces un secreto.
    - **Authentication flow**: deje marcado **Standard flow**. Las demás casillas quedan vacías.
    - **Require PKCE**: opcional. Kadratis siempre lo envía. Para exigirlo, elija **On**, con **S256** como **PKCE Method**.
    - Haga clic en **Next**.
5. En **Login settings**:
    - **Valid redirect URIs**: pegue la dirección de retorno copiada en el paso 1, tal cual.
    - Deje vacíos los demás campos.
    - Haga clic en **Save**.
6. Abra la pestaña **Credentials** del cliente. **Client Authenticator** queda en **Client Id and Secret**. Copie el **Client Secret**.

Deje los demás parámetros del cliente como están.

## Paso 3: comprobar las cuentas en Keycloak { #keycloak-accounts }

En el primer inicio de sesión, Kadratis reconoce a una persona por su dirección de correo. Cada cuenta necesita por tanto una dirección, marcada como verificada.

1. Abra **Users** y elija una cuenta.
2. Compruebe que **Email** está relleno y que **Email verified** está en **On**. Haga clic en **Save** después de un cambio.

Para crear una cuenta de prueba, abra **Users**, haga clic en **Create new user**, ponga **Email verified** en **On**, introduzca un **Username**, un **Email**, un **First name** y un **Last name**, y haga clic en **Create**. En su pestaña **Credentials**, haga clic en **Set password**, desactive **Temporary** y guarde. Sin nombre, apellidos y contraseña duradera, Keycloak se los pide a la persona en el primer inicio de sesión.

Cuando sus cuentas vienen de un directorio LDAP o de Active Directory, Keycloak trata sus direcciones como no verificadas, salvo que indique lo contrario. Abra **User federation**, su proveedor, **Advanced settings**, y active **Trust Email**. Compruebe después **Email verified** en una de las cuentas.

## Paso 4: introducir los parámetros en Kadratis { #settings }

Vuelva a **Administración → Autenticación**, a la tarjeta **OpenID Connect**.

| Campo | Qué introducir |
|-------|----------------|
| **Nombre que muestra el botón** | El nombre que conocen sus usuarios, por ejemplo `Keycloak` o el nombre de su cuenta de empresa. El botón muestra **Iniciar sesión con Keycloak**. 60 caracteres como máximo. |
| **Dirección del servidor** | La dirección de Keycloak, después `/realms/` y el nombre del realm: `https://sso.example.com/realms/company`. Para leerla en Keycloak, abra **Realm settings**, pestaña **General**, y haga clic en **OpenID Endpoint Configuration**: es el valor de `issuer`. |
| **ID de cliente** | El **Client ID** del paso 2, por ejemplo `kadratis`. |
| **Secreto de cliente** | El **Client Secret** copiado en el paso 2. Kadratis lo guarda cifrado y no vuelve a mostrarlo: un secreto guardado aparece como puntos, con **Reemplazar**. |
| **Scopes** | Déjelo vacío. El valor predeterminado, `openid profile email`, conviene a Keycloak. |
| **Campo del correo** | Déjelo vacío. El valor predeterminado, `email`, conviene a Keycloak. Introduzca otro campo solo si su servidor pone la dirección en otro lugar. La prueba enumera los campos recibidos. El servidor verifica solo la dirección del campo `email`. Mientras el ajuste siguiente esté activado, se acepta otro campo si contiene esa misma dirección. |
| **Aceptar solo direcciones de correo verificadas** | Déjelo activado. Una cuenta existente se encuentra por su dirección de correo, así que la dirección debe pertenecer a la persona. Desactívelo solo si sus administradores fijan todas las direcciones en el servidor y nadie puede cambiar la suya. |

## Paso 5: probar { #test }

La prueba es un inicio de sesión real con su propia cuenta en el servidor. No crea ninguna cuenta, no vincula nada y deja su sesión de Kadratis como está.

1. Haga clic en **Guardar y probar**. Con parámetros ya guardados, el botón se llama **Probar**.
2. Inicie sesión en la página de su servidor. Si ya tiene una sesión allí, vuelve de inmediato. Para probar con otra cuenta, cierre antes la sesión en el servidor.
3. Vuelve a la tarjeta, con el resultado.

Cuando la prueba sale bien, la tarjeta muestra **La prueba se ha superado. Puede activar este inicio de sesión.** Debajo, **Campos recibidos** muestra lo que su servidor ha enviado sobre usted. Compruebe que la dirección de correo es la correcta.

Cuando falla, la tarjeta da la causa y lo que hay que corregir, y después el detalle técnico entre paréntesis. Busque el mensaje en [Mensajes](#messages), corrija el parámetro y vuelva a probar.

Tiene 10 minutos para iniciar sesión, en el navegador que lanzó la prueba.

## Paso 6: activar { #turn-on }

1. Haga clic en **Activar**. El botón aparece cuando los parámetros guardados han superado una prueba. Si el espacio de trabajo está conectado a Microsoft Entra ID, desconéctelo primero.
2. Si ningún administrador tiene contraseña, Kadratis pide una confirmación. Cancele y defina primero una contraseña para un administrador, con **Contraseña olvidada** en la página de inicio de sesión.
3. La tarjeta muestra **Activado: las personas pueden iniciar sesión con Keycloak**. El botón está ahora en la página de inicio de sesión.

Compruébelo en una ventana privada: abra la dirección del espacio de trabajo, haga clic en el botón e inicie sesión con una cuenta corriente. Una persona sin rol en Kadratis ve **Acceso pendiente**: el inicio de sesión funciona y la persona espera un rol. Consulte [Qué ocurre con las cuentas](#accounts).

## Qué ocurre con las cuentas { #accounts }

| La persona que inicia sesión | Qué hace Kadratis |
|------------------------------|-------------------|
| No tiene cuenta en Kadratis | Crea una con el rol **Contacto**, que no abre nada. Los administradores reciben un correo, si la instalación envía correos. Asigne un rol a la persona en **[Usuarios](../users.md)**, donde aparece como **Acceso pendiente**. |
| Fue invitada, o importada con el estado `invited`, y aún no tiene contraseña | Vincula la cuenta de inmediato y la activa. La persona tiene los roles que usted asignó. |
| Ya tiene una cuenta con la misma dirección de correo | Envía un enlace de confirmación a esa dirección. La persona lo abre, confirma y vuelve a iniciar sesión. El enlace es válido durante la vida de un enlace para restablecer la contraseña, 1 hora de forma predeterminada. Otro inicio de sesión en menos de 5 minutos no envía un correo nuevo. |
| Tiene una cuenta desactivada, o una cuenta con el estado **Contacto** | Rechaza el inicio de sesión. |

Conviene saber:

- Después del primer inicio de sesión, Kadratis reconoce a la persona por el identificador permanente de su cuenta en el servidor. Un cambio de dirección de correo en el servidor conserva la misma cuenta de Kadratis. La dirección en Kadratis sigue siendo la misma.
- El nombre y los apellidos vienen del servidor cuando la cuenta no los tiene. Siguen siendo editables en Kadratis, y el servidor no los sobrescribe.
- Una cuenta vinculada conserva su contraseña. La persona puede entrar de las dos formas.
- Mientras una cuenta está vinculada, **Contraseña olvidada** no le envía nada. Quien conoce su contraseña puede cambiarla en **[Mi cuenta](../my-account.md)**.
- Para bloquear a una persona, desactive su cuenta en Kadratis: su sesión se cierra de inmediato. Desactivar la cuenta en el servidor solo impide los siguientes inicios de sesión con el servidor. Una sesión abierta continúa, y una contraseña sigue funcionando.
- Para dar derechos desde el primer inicio de sesión, [invite a la persona](../users.md#invitaciones) con **Con Keycloak** y elija sus roles de antemano. En una instalación sin servicio de correo, cargue a las personas desde un [archivo de usuarios](../users.md#archivo-csv-de-usuarios) con el estado `invited` y su rol.

## Cambiar los parámetros { #change }

- **El nombre del botón**: cámbielo y haga clic en **Guardar**. El inicio de sesión sigue abierto.
- **Otro campo, o un nuevo secreto de cliente**: use **Guardar y probar**. El inicio de sesión se cierra al guardar los parámetros y hasta que una prueba salga bien, y después se abre de nuevo por sí solo. Las personas con contraseña pueden entrar mientras tanto.
- **Dirección del servidor**: está bloqueada mientras el inicio de sesión está activado, porque las cuentas están vinculadas a ese servidor. Para cambiarla, desconecte y configure después el nuevo servidor.

**Probar** también funciona con el inicio de sesión activado. Si falla con parámetros sin cambios, el inicio de sesión sigue abierto.

Cada cambio aparece en el historial de la página y en el [Registro de auditoría](../audit-log.md), sin el secreto.

## Desconectar { #disconnect }

**Desconectar** quita el botón de la página de inicio de sesión y elimina los parámetros con su secreto. Cada cuenta vinculada pasa a ser una cuenta local y conserva la contraseña que tiene. Antes, una confirmación indica cuántas cuentas tienen contraseña y cuántas no. Las personas que solo tienen el rol **Contacto** no se cuentan: no tienen acceso. Consulte [Desconexión](../authentication.md#desconexion).

Si más adelante vuelve a conectar un servidor, introduzca los parámetros de nuevo. Las cuentas se vinculan entonces otra vez como se describe en [Qué ocurre con las cuentas](#accounts).

Con parámetros que no están activados, el botón es **Quitar**. Los elimina y no toca ninguna cuenta.

## Mensajes { #messages }

### En la página Autenticación, durante una prueba { #messages-test }

La tarjeta añade el detalle técnico entre paréntesis después del mensaje.

| Mensaje | Causa | Qué hacer |
|---------|-------|-----------|
| **La dirección del servidor debe empezar por https://. Si la suya ya empieza así, el servidor publica una dirección http para sí mismo: corrija su dirección pública.** | La dirección introducida empieza por `http://`, o su servidor anuncia direcciones `http://`. El detalle nombra la dirección afectada. | Introduzca la dirección `https://`. Si ya lo es, ajuste la dirección pública de Keycloak (su opción `hostname`) a la dirección `https://` completa, y compruebe que su proxy inverso transmite el protocolo. |
| **La dirección del servidor no es válida. Se parece a https://sso.example.com/realms/company.** | La dirección está incompleta, o contiene un nombre de usuario y una contraseña. | Copie de nuevo la dirección, como en el [paso 4](#settings). |
| **La dirección del servidor lleva a una red privada, a la que no se puede acceder desde aquí. Use una dirección pública.** | En la nube, el nombre del servidor lleva a una dirección interna. | Publique el servidor en Internet, o use su nombre público. |
| **El nombre del servidor es desconocido. Compruebe la dirección del servidor.** | Kadratis no encuentra el nombre del servidor. | Compruebe la ortografía. En una instalación on-premise, compruebe que el contenedor de la API resuelve el nombre, con el comando de [Antes de empezar](#on-premise-prerequisites). |
| **No se puede acceder al servidor. Compruebe la dirección del servidor y la red entre los dos servidores.** | La conexión se rechaza o se corta. | Compruebe que el servidor funciona, su puerto, y el cortafuegos entre Kadratis y el servidor. |
| **El servidor no respondió a tiempo.** | Ninguna respuesta tras 10 segundos: un servidor lento, o un cortafuegos que descarta las peticiones. | Compruebe la carga del servidor y el cortafuegos, y vuelva a probar. |
| **El certificado del servidor no se acepta. Debe ser válido y estar firmado por una autoridad que esta instalación conozca.** | El detalle lo precisa: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` o `SELF_SIGNED_CERT_IN_CHAIN` para una autoridad desconocida, `CERT_HAS_EXPIRED` para un certificado caducado, `ERR_TLS_CERT_ALTNAME_INVALID` para un certificado emitido para otro nombre. | Autoridad desconocida, on-premise: dé su certificado a la API, consulte [Antes de empezar](#on-premise-prerequisites). En la nube: use un certificado de una autoridad pública. En los demás casos, renueve el certificado, o use el nombre para el que se emitió. |
| **No hay ninguna configuración de OpenID Connect en esta dirección. Compruebe la dirección del servidor: con Keycloak termina en /realms/ y el nombre del realm.** | La dirección responde, pero no es la de un realm. `HTTP 404` indica a menudo un nombre de realm erróneo. | Compruebe el nombre del realm, con sus mayúsculas y minúsculas. Si su Keycloak responde bajo `/auth`, consérvelo: `https://sso.example.com/auth/realms/company`. |
| **El servidor publica otra dirección para sí mismo. Introduzca esa como dirección del servidor.** | Ha introducido otro nombre del mismo servidor, por ejemplo un nombre interno. El detalle da la dirección que anuncia el servidor. | Introduzca la dirección del detalle. Si es errónea, corrija la dirección pública en Keycloak. |
| **El servidor firma con un algoritmo que no se acepta. Elija RS256, PS256 o ES256 para este cliente.** | El cliente firma sus tokens con un secreto compartido (HS256), o con un algoritmo que Kadratis no acepta. | En Keycloak, abra el cliente, pestaña **Advanced**, y elija **RS256** como **ID token signature algorithm**. |
| **El servidor rechazó el ID de cliente o el secreto de cliente. Compruebe ambos.** | ID de cliente erróneo, secreto erróneo o renovado o cliente desactivado. | Copie de nuevo el **Client ID** y el **Client Secret**. Compruebe que el cliente está activado. |
| **El servidor no permite que este cliente abra su página de inicio de sesión. En Keycloak, marque Standard flow en el cliente.** | La página de inicio de sesión del servidor está desactivada para este cliente. | En Keycloak, abra el cliente, pestaña **Settings**, marque **Standard flow** y guarde. |
| **El servidor no acepta la dirección de retorno. Añada al cliente la que se muestra aquí.** | La dirección de retorno falta en el cliente, o está escrita de otra forma. | Pegue la dirección del detalle en **Valid redirect URIs** y guarde el cliente. |
| **El servidor rechazó los scopes. Compruébelos o vacíe el campo para usar el valor predeterminado.** | Un scope no existe en el servidor, o no está asignado a este cliente. | Vacíe **Scopes**. En Keycloak, compruebe que `profile` y `email` están en la pestaña **Client scopes** del cliente. |
| **El servidor rechazó el inicio de sesión.** | El servidor ha rechazado por un motivo propio, indicado en el detalle. Por ejemplo, la persona canceló. | Siga el detalle y consulte los eventos del servidor. |
| **La respuesta del servidor no es válida para este cliente. Compruebe la dirección del servidor y el ID de cliente.** | La respuesta se emitió para otro cliente, otro servidor u otro inicio de sesión. | Compruebe la dirección y el ID de cliente, y vuelva a probar. |
| **Los relojes de los dos servidores están demasiado desfasados. Ponga ambos en hora.** | Más de 60 segundos entre los dos servidores. El detalle da la diferencia. | Active la sincronización horaria (NTP) en los dos servidores. |
| **El servidor no dio ninguna dirección de correo. Compruebe el campo del correo y los scopes, y que esta cuenta tenga una dirección.** | La cuenta con la que ha iniciado sesión no tiene dirección, o la dirección está en otro campo. El detalle da el campo que Kadratis ha leído. | Rellene **Email** en la cuenta. Si la dirección está en otro campo de **Campos recibidos**, introduzca el nombre de ese campo en **Campo del correo**. |
| **El campo del correo no contiene una dirección de correo. Elija otro campo.** | El campo contiene otra cosa, por ejemplo un nombre de usuario. | Corrija **Campo del correo**, o vacíelo para leer `email`. |
| **El servidor indica que esta dirección de correo no está verificada. Haga que se verifique allí o desactive «Aceptar solo direcciones de correo verificadas».** | El servidor marca la dirección como no verificada, o no lo indica. Con otro **Campo del correo**, su dirección es distinta de la de `email`. | Consulte el [paso 3](#keycloak-accounts). |
| **La prueba ha caducado o terminó en otro navegador. Iníciela de nuevo.** | Más de 10 minutos en la página del servidor, un retorno en otro navegador, o una página de la prueba abierta por segunda vez. En una instalación on-premise, también ocurre cuando abre Kadratis en una dirección distinta de `APP_BASE_URL`. | Abra Kadratis en su dirección habitual y lance de nuevo la prueba. |
| **Los parámetros cambiaron durante la prueba. Iníciela de nuevo.** | Alguien guardó los parámetros mientras usted iniciaba sesión. | Lance de nuevo la prueba. |
| **El inicio de sesión no se completó. Inténtelo de nuevo.** | Una respuesta inesperada. | Vuelva a probar. Si el problema continúa, anote el detalle y contacte con el soporte. |

### En la página Autenticación, al guardar o activar { #messages-save }

| Mensaje | Causa | Qué hacer |
|---------|-------|-----------|
| **Para guardar el secreto de cliente, añada SETTINGS_ENCRYPTION_SECRET al archivo de configuración y reinicie.** | On-premise, la instalación no tiene secreto de cifrado. | Consulte [Antes de empezar](#on-premise-prerequisites). |
| **El nombre que muestra el botón, la dirección del servidor y el ID de cliente son obligatorios.** | Uno de estos campos está vacío. | Rellénelo. |
| **Introduzca el secreto de cliente.** | No hay ningún secreto guardado para este servidor. | Introduzca el secreto de cliente. |
| **La dirección ha cambiado: vuelva a introducir este valor.** | Ha cambiado la dirección del servidor. El secreto guardado solo se envía al servidor para el que se introdujo. | Introduzca el secreto de cliente del nuevo servidor. |
| **El secreto de cliente guardado ya no se puede leer. Introdúzcalo de nuevo.** | `SETTINGS_ENCRYPTION_SECRET` ha cambiado desde que se guardó el secreto. | Introduzca de nuevo el secreto de cliente, o recupere el valor anterior. |
| **Introduzca los scopes como palabras separadas por espacios, por ejemplo openid profile email.** | El campo contiene un carácter no permitido, por ejemplo unas comillas. | Vacíe el campo, o corríjalo. |
| **Desconecte antes de cambiar la dirección del servidor.** | El inicio de sesión está activado. | Consulte [Cambiar los parámetros](#change). |
| **Guarde primero los parámetros.** | Los parámetros se quitaron mientras tanto. | Introdúzcalos y guárdelos de nuevo. |
| **Pruebe primero los parámetros guardados.** | Los parámetros han cambiado desde la última prueba correcta. | Haga clic en **Probar**. |
| **Este espacio de trabajo ya usa otro proveedor de inicio de sesión. Desconéctelo primero.** | El espacio de trabajo está conectado a Microsoft Entra ID. | Desconecte Microsoft Entra ID y active después. |
| **Hay personas que inician sesión con estos parámetros. Desconecte primero.** | El inicio de sesión se activó mientras tanto. | Vuelva a cargar la página y use **Desconectar**. |
| **El inicio de sesión único no está conectado para este espacio de trabajo.** | El espacio de trabajo se desconectó mientras tanto. | Vuelva a cargar la página. |
| **Defina primero una contraseña de al menos 8 caracteres para su propia cuenta.** | Está desconectando, y su propia cuenta no tiene contraseña. | Introduzca una contraseña en la confirmación. |
| **No se pudieron cargar los parámetros de OpenID Connect.** / **No se pudieron guardar los parámetros de OpenID Connect.** / **No se pudo iniciar la prueba.** / **No se pudo activar el inicio de sesión.** | Kadratis no ha respondido, o se han lanzado demasiadas pruebas en un minuto (10 como máximo). | Espere un minuto, vuelva a cargar la página e inténtelo de nuevo. |
| **La dirección de la aplicación no está configurada. Pida a su administrador que la defina.** | On-premise, falta `APP_BASE_URL`. | Consulte [Antes de empezar](#on-premise-prerequisites). |

Una invitación también puede rechazarse con **Este inicio de sesión no está configurado para el espacio de trabajo.** El inicio de sesión está desactivado, o cerrado hasta que una prueba salga bien. Pruebe los parámetros, o invite a la persona con una contraseña.

### En la página de inicio de sesión { #messages-sign-in }

| Mensaje | Causa | Qué hacer |
|---------|-------|-----------|
| **Se ha enviado un enlace de confirmación a {correo}. Ábralo para vincular su cuenta y, después, inicie sesión de nuevo.** | Existe una cuenta con esta dirección. Su titular debe confirmar la vinculación. | La persona abre el correo, confirma y vuelve a iniciar sesión. |
| **Su cuenta está vinculada. Ya puede iniciar sesión con ella.** | La vinculación está confirmada. | La persona hace clic en el botón de su servidor. |
| **Este enlace de confirmación ha caducado o ya se ha usado. Inicie sesión de nuevo para recibir otro.** | El enlace es demasiado antiguo, ya se ha usado o lo ha sustituido uno más reciente. | La persona vuelve a iniciar sesión y abre el último correo. |
| **Su cuenta no se puede vincular porque este espacio de trabajo no envía correos para confirmarlo. Contacte con su administrador.** | Existe una cuenta con esta dirección, y la instalación no tiene servicio de correo. | Configure el [servicio de correo](../email.md). Mientras tanto, la persona inicia sesión con su contraseña. |
| **Esta cuenta ya está vinculada a otra cuenta de inicio de sesión. Contacte con su administrador.** | La cuenta de Kadratis con esta dirección está vinculada a otra cuenta del servidor. Ocurre cuando la cuenta se ha vuelto a crear en el servidor. | En **[Usuarios](../users.md)**, elija **Desvincular del inicio de sesión único** en el menú de la fila. La persona vuelve a iniciar sesión y confirma por correo. |
| **Su cuenta no tiene permiso para iniciar sesión. Contacte con su administrador.** | La cuenta de Kadratis está desactivada, tiene el estado **Contacto** o comparte su dirección, salvo mayúsculas, con otra cuenta. | Active la cuenta, o invite a la persona. Si dos cuentas tienen la misma dirección, corrija la de la cuenta que ya no se usa. |
| **El servidor de inicio de sesión no dio una dirección de correo utilizable para su cuenta. Contacte con su administrador.** | La cuenta del servidor no tiene dirección, o tiene una no válida. | Corrija la dirección en el servidor. |
| **El servidor de inicio de sesión no ha verificado su dirección de correo, por lo que no puede usarse para iniciar sesión. Contacte con su administrador.** | La dirección no está marcada como verificada en el servidor. | Consulte el [paso 3](#keycloak-accounts). |
| **Este inicio de sesión ha caducado. Inténtelo de nuevo.** | Más de 10 minutos en la página del servidor, una página del servidor guardada en favoritos, o parámetros cambiados mientras tanto. On-premise, también una dirección distinta de `APP_BASE_URL`. | La persona abre la dirección de Kadratis y vuelve a hacer clic en el botón. |
| **El servidor de inicio de sesión no responde. Inténtelo más tarde o inicie sesión con su contraseña si tiene una.** | El servidor está parado o no es accesible. | Compruebe el servidor y lance **Probar** en la página Autenticación. |
| **Este inicio de sesión no está configurado para el espacio de trabajo. Contacte con su administrador.** | El inicio de sesión se desactivó, o se cerró por un cambio de parámetros, después de abrir la página. | La persona vuelve a cargar la página de inicio de sesión. Si el botón ya no está o el mensaje vuelve, compruebe la tarjeta en la página Autenticación. |
| **El inicio de sesión no se completó. Inténtelo de nuevo o contacte con su administrador.** | Cualquier otra causa: un secreto renovado, un certificado caducado, un reloj que no está en hora. | Lance **Probar** en la página Autenticación: da la causa. On-premise, el registro de la API también la da, en una línea que contiene `OpenID Connect sign-in refused`. |

Los inicios de sesión rechazados quedan en el [Registro de auditoría](../audit-log.md).

### En las páginas de Keycloak { #messages-keycloak }

Algunos rechazos se detienen en una página de Keycloak, y Kadratis no recibe aviso.

| Mensaje | Qué hacer |
|---------|-----------|
| **Invalid parameter: redirect_uri** | La dirección de retorno falta en **Valid redirect URIs**. Consulte el [paso 2](#keycloak-client). |
| **Client not found** | El ID de cliente es erróneo, o el cliente se ha eliminado. |
| La persona no puede iniciar sesión | La contraseña o la cuenta debe corregirse en Keycloak. |

## Otro servidor OpenID Connect { #other-servers }

Este inicio de sesión está probado con Keycloak 26. Otro servidor funciona si sigue el estándar OpenID Connect en estos puntos:

- Publica su configuración en su dirección seguida de `/.well-known/openid-configuration`, por HTTPS y sin redirección.
- Acepta el flujo de código de autorización con PKCE (S256), para un cliente con secreto. El secreto se envía en el cuerpo de la petición (`client_secret_post`) o en su cabecera (`client_secret_basic`).
- Firma sus tokens de identidad con un algoritmo RS, PS o ES: RS256, PS256 o ES256, o sus variantes 384 y 512.
- Da una dirección de correo y `email_verified`, en el token de identidad o en su respuesta userinfo.

Registre la dirección de retorno en ese servidor y siga después los pasos 4 a 6. Si el servidor no envía `email_verified`, la prueba indica que la dirección no está verificada. Lea la nota sobre **Aceptar solo direcciones de correo verificadas** en el [paso 4](#settings) antes de desactivar ese parámetro.
