# Facturación

Gestione su suscripción, su información de facturación y sus facturas.

## Dónde encontrarla

- Módulo: **Administración**
- Ruta: **Administración → Facturación**
- Ruta URL: `/admin/billing`
- Permiso: `billing:reader` para abrir la página. Un lector ve los mismos campos y botones, en gris. Cada cambio y cada acción requieren un administrador de facturación: `billing:admin`, o el rol Administrador
- Disponible solo en el servicio en la nube

## Resumen de la suscripción

La parte superior de la página resume su suscripción en dos líneas:
- El plan, la frecuencia de facturación y el importe, por ejemplo «Kadratis Cloud · Anual · 2490,00 € / año». La suscripción incluye usuarios ilimitados, con facturación mensual o anual.
- El estado (Activo, En prueba, Pago vencido, Cancelado, etc.), la fecha de renovación y el método de pago, por ejemplo «Activo · se renueva el 7 oct 2027 · Visa •••• 4242».

Sin una suscripción en curso (una prueba, una prueba expirada o una suscripción finalizada), solo se muestra el estado. Durante una prueba, lo acompañan la fecha de fin de la prueba y los días restantes.

Durante una prueba, una etiqueta en la barra superior también muestra los días restantes, por ejemplo «Prueba: 9 días». Para los administradores de facturación, abre esta página. Pase el ratón por encima para ver la fecha de fin de la prueba. Cuando la prueba ha expirado, un banner ocupa su lugar.

Cuando una prueba termina sin suscripción, el espacio de trabajo sigue disponible en solo lectura durante 30 días. Después se elimina con todos sus datos. Suscribirse antes de esa fecha conserva el espacio de trabajo tal como está. Cuando la prueba ha expirado, el banner en la parte superior de cada página indica esta fecha a todos los usuarios.

En el servicio en la nube, la persona que inició la prueba recibe algunos correos electrónicos de Kadratis durante la prueba, y un agradecimiento cuando el espacio de trabajo se suscribe. Cada correo electrónico de la prueba termina con un enlace que detiene los siguientes con un clic. El agradecimiento se envía en cualquier caso.

Cuando está previsto un paso a la facturación mensual, una tercera línea lo indica, por ejemplo «Pasa a mensual el 7 oct 2027.» Haga clic en **Mantener anual** en esa línea para cancelar el cambio.

Una vez cancelada la suscripción en el portal de cliente de Stripe, la segunda línea muestra su fecha de fin en lugar de la fecha de renovación, por ejemplo «Activo · finaliza el 7 oct 2027». Haga clic en **No cancelar** en esa línea para abrir el portal y anular la cancelación. Requiere administrador de facturación. Mientras la cancelación esté programada, **Cambiar plan** aparece atenuado: anule primero la cancelación.

## Acciones

- **Elegir plan** / **Cambiar plan**: Abrir el cuadro de diálogo del plan para suscribirse o alternar entre facturación mensual y anual. Requiere administrador de facturación.
- **Gestionar el pago**: Abrir el portal de cliente de Stripe para actualizar el método de pago, cancelar u otros cambios. Solo disponible una vez suscrito.

Sin una suscripción en curso (prueba expirada, suscripción finalizada), el cuadro de selección de plan se abre automáticamente al visitar la página de Facturación.

## Factura impagada

Cuando la última factura no está pagada, una línea bajo el estado lo indica:
- Tarjeta: «Pago rechazado el 10 nov 2026: fondos insuficientes.»
- Transferencia bancaria: «Factura KAN-0041 de 2490,00 € vencida el 3 nov 2026.»

Una segunda línea indica la fecha en que se limitará el acceso, como muy tarde 14 días después de la factura (14 días después de su vencimiento para una transferencia), o desde cuándo está limitado. Hasta esa fecha el espacio de trabajo sigue siendo utilizable, y un banner en la parte superior de cada página muestra la fecha; los administradores de facturación ven también el importe adeudado. Una vez limitado el acceso, los administradores de facturación son dirigidos a esta página.

Para pagar, haga clic en **Actualizar la tarjeta y pagar**: se abre el portal de cliente de Stripe para actualizar la tarjeta y, a su regreso, la factura se cobra de inmediato en la nueva tarjeta. Si la tarjeta no ha cambiado, **Abrir la factura** permite pagarla con la misma tarjeta en la página de la factura. Para una transferencia, **Pagar la factura** abre la factura con los datos bancarios; para una factura que Stripe ya no reintenta cobrar, abre la página de la factura para pagar con tarjeta. Requiere administrador de facturación.

**Cambiar plan** permanece atenuado hasta que se pague la factura.

## Suscribirse

Para suscribirse, la información de facturación debe estar completa: empresa, correo electrónico, dirección, país y, en la Unión Europea, número de IVA (consulte [Información de facturación](#informacion-de-facturacion)). Si falta algo, el cuadro **Elegir un plan** enumera los campos que faltan y los botones de pago permanecen desactivados. Haga clic en **Completar la información de facturación** para cerrar el cuadro e ir al primer campo que falta. Cuando los datos se guarden completos, los botones de pago estarán disponibles.

Marque **Acepto las condiciones generales de venta** antes de pagar. La misma casilla se marca en cada cambio de plan.

Puede pagar de dos formas:
- **Pagar con tarjeta**: para facturación mensual o anual. Se abre la página de pago de Stripe. La tarjeta se carga cada vez que se emite una factura.
- **Pagar por transferencia**: solo para facturación anual. Kadratis emite la factura y la abre. La factura se paga en un plazo de 30 días.

No se cobra IVA. Cada factura lleva la mención «TVA non applicable, art. 293 B du CGI».

## Cambiar de plan

Abra **Cambiar plan**, elija el intervalo de facturación y confirme con **Cambiar plan (tarjeta)** o **Cambiar plan (transferencia)**.

- **De mensual a anual**: el cambio se aplica de inmediato. Hoy comienza un nuevo periodo anual, la parte no utilizada del mes en curso se abona y la diferencia se factura. Con tarjeta, se carga en el acto. Si su banco le pide confirmar el pago, se abre la página de pago y el plan cambia una vez pagada la factura. Con transferencia, la factura se paga en un plazo de 30 días.
- **De anual a mensual**: el cambio se aplica al final del periodo anual. Hasta entonces, la página muestra «Pasa a mensual el» seguido de la fecha. Haga clic en **Mantener anual** para conservar la facturación anual.

Pasar de la transferencia a la tarjeta requiere una tarjeta guardada. Si no tiene ninguna, una página de Stripe le pide que añada una y después se vuelve a abrir el cuadro del plan para que confirme el cambio.

Cambiar el plan de una suscripción con tarjeta en curso no requiere información de facturación completa. Un cambio pagado por transferencia sí la requiere.

## Información de facturación

Estos datos aparecen en sus facturas. Kadratis los copia en su registro de cliente de Stripe al suscribirse y cada vez que se guarda un campo.

La sección contiene la empresa, el correo electrónico, el nombre del destinatario, el teléfono, la dirección (línea 1, línea 2, código postal, ciudad, estado/provincia), el país y el número de IVA.

Cada campo se guarda por separado, sin botón de guardar. Un campo de texto se guarda al salir de él o al pulsar Intro, y el país en cuanto lo elige. En la parte superior derecha de la página aparece «Guardando...» y después «Guardado». Un valor que el servidor rechaza muestra el motivo bajo el campo, y el campo vuelve a mostrar el valor guardado. Un texto que aún está escribiendo al salir de la página se guarda antes. Para eliminar un valor, vacíe el campo y salga de él.

El campo **País** es una lista con búsqueda. Un país introducido como texto libre en una versión anterior aparece vacío hasta que elija un país de la lista.

Los campos obligatorios están marcados con un asterisco:
- **Empresa**
- **Correo electrónico**
- **Dirección línea 1**, **Código postal** y **Ciudad**
- **País**
- **Número de IVA**, cuando el país pertenece a la Unión Europea

Puede dejar los datos incompletos y terminarlos más tarde. Mientras falte algo, una línea bajo los campos lo indica, por ejemplo «Obligatorio antes de suscribirse: correo electrónico, ciudad.» Los datos deben estar completos antes de suscribirse.

Las versiones anteriores de Kadratis tenían una tarjeta aparte de información del cliente. Si la rellenó, sus valores aparecen en los campos de facturación correspondientes que estén vacíos, y se guardan como información de facturación la próxima vez que modifique un campo.

Para un país de la Unión Europea, el número de IVA se envía a Stripe y se imprime en sus facturas. Si Stripe no lo acepta, Kadratis muestra «No se aceptó el número de IVA. Revíselo en la información de facturación.» Corrija el número e inténtelo de nuevo.

## Historial de facturas

Sus facturas se enumeran en una tabla bajo la información de facturación:
- Número de factura y fecha
- Importe
- Estado (Borrador, Abierta, Pagada, Anulada, Incobrable)
- **Ver**: Abrir la factura en el visor alojado de Stripe
- **Descargar**: Descargar la factura en PDF

Las cinco facturas más recientes se muestran primero. Haga clic en **Mostrar todo** para ver las demás.

Cada factura se envía también por correo electrónico a la dirección de correo de facturación. El PDF está en formato A4. Su idioma sigue el país de la dirección de facturación: francés para Francia y Mónaco, alemán para Alemania y Austria, español para España, inglés para los demás países. Para una empresa francesa, la factura muestra también su SIREN, obtenido del número de IVA.
