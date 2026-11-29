# E-Mail

Die Seite E-Mail legt fest, wie Kadratis seine Nachrichten sendet: Einladungen, Passwortzurücksetzungen, Benachrichtigungen und Zusammenfassungen. Auf einer On-Premise-Installation wählen Sie zwischen Ihrem eigenen SMTP-Server und Resend. Im gehosteten Dienst enthält die Seite das Resend-Konto der Plattform.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Installation → E-Mail**
- Route: `/admin/installation/email`
- Zugriff: auf einer On-Premise-Installation die Rolle **Administrator** mit Zugriff auf alle Daten; im gehosteten Dienst der Plattformadministrator, auf dem Plattform-Host. Alle anderen sehen die Seite Zugriff verweigert.

## Die Versandart wählen

Auf einer On-Premise-Installation bietet **Senden über** die Optionen **SMTP-Server** und **Resend**. Die Karte des gewählten Anbieters erscheint darunter. Nichts ändert sich, bevor Sie diese Karte speichern: Mit dem Speichern wird sie auch zum Anbieter, der sendet.

Ist nichts gewählt und legt die Konfigurationsdatei keinen der beiden Anbieter fest, sendet Kadratis keine E-Mail. Einladungen und Passwortzurücksetzungen senden dann nichts: Die Ausweichlösung steht unter [Passwort zurücksetzen](on-premise/operations.md#passwort-zurucksetzen).

Die Auswahl ist ausgeblendet, wenn die Konfigurationsdatei die E-Mail-Variablen setzt: Dann wählt die Datei (siehe [Einstellungen aus der Konfigurationsdatei](#einstellungen-aus-der-konfigurationsdatei)).

## Die Karte SMTP-Server

Nur On-Premise. Die Felder:

- **Serveradresse**: der Hostname Ihres Mailservers oder Relays.
- **Port**: meist `587`, oder `465` mit implizitem TLS. Leer bedeutet `587`.
- **Implizites TLS**: ein für Port `465`. Aus für `587` und `25`: Die Verbindung wechselt dann zu TLS, wenn der Server es anbietet. Es folgt dem Port; nur ein dem Port entgegengesetzter Modus wird beibehalten.
- **Benutzername** und **Passwort**: das Konto, mit dem der Server das Senden erlaubt. Lassen Sie beide leer für ein Relay, das dem Kadratis-Server ohne Anmeldung vertraut. Ein Passwort braucht einen Benutzernamen; wird der Benutzername geleert, wird das gespeicherte Passwort entfernt.
- **Absender**: die Adresse, von der die Nachrichten kommen, in der Form `Name <Adresse>`. Ihr Mailserver muss sie zulassen.

Jedes Feld hat einen Tooltip, der sagt, wo sein Wert zu finden ist.

Das gespeicherte Passwort wird nie angezeigt. **Ersetzen** öffnet das Feld für ein neues; **Esc** oder **Abbrechen** behält das gespeicherte Passwort. Ein gespeichertes Passwort geht nur an den Server, für den es eingegeben wurde: Wenn Sie die Serveradresse, den Port oder den TLS-Modus ändern, leert die Seite das Passwortfeld und bittet Sie, das Passwort vor dem Speichern erneut einzugeben.

Um den SMTP-Server zu entfernen, leeren Sie **Serveradresse** und wählen **Speichern**, dann **Entfernen** in der Bestätigung. Die Adresse, der Benutzername, das Passwort und der Absender werden gelöscht, die Karte steht wieder auf **Nie getestet**, und es wird keine E-Mail gesendet, bis ein anderer Versand eingerichtet ist.

## Die Karte Resend

- **API-Schlüssel**: in Ihrem Resend-Konto, Seite API Keys. Ein Schlüssel mit Sendezugriff genügt.
- **Absender**: eine Adresse einer in Ihrem Resend-Konto verifizierten Domain (Seite Domains). Ohne sie wird von einer Kadratis-Adresse aus gesendet.

Der gespeicherte Schlüssel wird nie angezeigt. **Ersetzen** öffnet das Feld für einen neuen, und **Esc** oder **Abbrechen** behält den gespeicherten Schlüssel. Um den Schlüssel zu entfernen, wählen Sie **Ersetzen**, lassen das Feld leer, wählen **Speichern** und dann **Entfernen** in der Bestätigung: Über Resend wird keine E-Mail gesendet, bis ein Schlüssel eingerichtet ist. Der Absender bleibt.

## Testen

**Testen** sendet eine Nachricht an Ihre eigene Anmeldeadresse, mit den Werten der Karte, eingegeben oder gespeichert. Ein Test speichert nichts: Sie können also ein neues Passwort testen, bevor Sie es speichern. Pro Person sind fünf Tests in zehn Minuten möglich.

Eine grüne Zeile meldet, dass die Nachricht gesendet wurde: Sehen Sie in Ihrem Postfach nach. Setzt die Konfigurationsdatei `EMAIL_OVERRIDE`, geht die Nachricht stattdessen an diese Ersatzadresse, und die grüne Zeile meldet das. Schlägt der Test fehl, nennt die Karte den Grund, zum Beispiel:

- Die Serveradresse wurde nicht gefunden.
- Der Server hat die Verbindung abgelehnt oder ist über diesen Port nicht erreichbar.
- Das Zertifikat des Servers wird nicht anerkannt (siehe [Zertifikate einer internen Zertifizierungsstelle](on-premise/configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle)).
- Der Server hat den Benutzernamen oder das Passwort abgelehnt.
- Der Server hat die Absenderadresse abgelehnt.
- Resend hat den API-Schlüssel abgelehnt, oder die Domain des Absenders ist in Resend nicht verifiziert.

Liegt Ihre Anmeldeadresse auf einer Beispieldomain (die auf `.example` endet), sendet der Test nichts und meldet das.

## Speichern

**Speichern** schreibt die Karte und wendet sie sofort an: Die nächste Nachricht läuft über die neuen Einstellungen, ohne Neustart. Jedes Speichern wird im Audit-Protokoll erfasst, ohne das Passwort oder den Schlüssel.

## Einstellungen aus der Konfigurationsdatei

Die Konfigurationsdatei hat Vorrang. Sobald sie eine der SMTP-Variablen setzt (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`), wird die ganze Karte SMTP-Server aus der Datei gelesen und gesperrt angezeigt. Dasselbe gilt für die Karte Resend mit `RESEND_API_KEY` und `RESEND_FROM_EMAIL`. Eine gesperrte Karte zeigt, was der Datei fehlt, zum Beispiel ein Absender, und **Testen** funktioniert dort weiterhin. Um die Werte auf dieser Seite festzulegen, entfernen Sie diese Zeilen aus der Datei und starten Sie Kadratis neu. Die Variablen sind unter [On-Premise-Konfiguration](on-premise/configuration.md#optional-e-mail-uber-smtp-nur-single-tenant-on-premise) beschrieben.

## Der Verschlüsselungsschlüssel

Kadratis speichert das SMTP-Passwort und den Resend-Schlüssel verschlüsselt mit `SETTINGS_ENCRYPTION_SECRET`. Fehlt diese Variable in der Konfigurationsdatei, kann die Seite weder ein Passwort noch einen Schlüssel speichern und meldet das unter dem Feld; die anderen Felder werden trotzdem gespeichert, und **Testen** funktioniert weiterhin. Ein gespeichertes Passwort oder ein gespeicherter Schlüssel wird unlesbar, wenn sich der Verschlüsselungsschlüssel ändert: Die Karte bittet dann, den Wert erneut einzugeben. Ein unlesbarer Resend-Schlüssel kann auch entfernt werden: Lassen Sie sein Feld leer, wählen Sie **Speichern**, dann **Entfernen**. Die Variable steht unter [Optional: KI-Funktionen](on-premise/configuration.md#optional-ki-funktionen).
