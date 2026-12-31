# OpenID Connect-SSO (Keycloak)

Personen melden sich bei Kadratis mit ihrem Firmenkonto an, das Ihr eigener OpenID Connect-Server führt. Diese Anleitung führt Sie vom Anlegen des Clients in Keycloak bis zur funktionierenden Anmeldung. Sie gilt für einen Arbeitsbereich in der Cloud und für eine On-Premise-Installation: Bildschirm und Schritte sind dieselben.

## Was Sie erhalten

- Eine Schaltfläche **Mit Keycloak anmelden** auf der Anmeldeseite, mit einem Namen Ihrer Wahl anstelle von Keycloak.
- Ein Konto, das bei der ersten Anmeldung entsteht, ohne Rechte, bis ein Administrator eine Rolle vergibt.
- Bestehende Kadratis-Konten, die mit dem Firmenkonto mit derselben E-Mail-Adresse verknüpft werden.
- Passwörter, die weiter gelten. Ein Administrator mit Passwort kann sich auch anmelden, wenn der Server ausfällt.

Kadratis liest, wer die Person ist: Kennung, E-Mail-Adresse und Name. Rollen werden in Kadratis vergeben. Die Gruppen Ihres Servers werden nicht gelesen, sein Verzeichnis wird nicht synchronisiert, und das Abmelden bei Kadratis meldet die Person nicht vom Server ab.

Ein Arbeitsbereich hat jeweils einen Anbieter: OpenID Connect oder [Microsoft Entra ID](../authentication.md#microsoft-entra-id).

## Bevor Sie beginnen { #before-you-start }

Sie brauchen:

- **Rechte in Kadratis**: Organisation und Benutzer auf der Stufe Administrator sowie Zugriff auf alle Daten. Die Administratorrolle mit Zugriff auf alle Daten hat sie.
- **Ein Passwort auf einem Administratorkonto**, um hineinzukommen, wenn der Server nicht mehr antwortet.
- **Ein Administratorkonto in Keycloak** für den Realm mit Ihren Benutzern, und zwei Konten in diesem Realm: Ihres für den Test und ein gewöhnliches, um das Ergebnis zu prüfen. [Schritt 3](#keycloak-accounts) legt sie an.
- **HTTPS** bei Kadratis und bei Ihrem Server, mit gültigen Zertifikaten.
- **Einen Netzwerkzugang** von Kadratis zu Ihrem Server und von den Browsern Ihrer Benutzer zu Ihrem Server, unter derselben Adresse.
- **Richtig gehende Uhren** auf beiden Seiten. Kadratis akzeptiert eine Abweichung von 60 Sekunden.

In der Cloud muss Ihr Server aus dem Internet erreichbar sein, mit einem Zertifikat einer öffentlichen Zertifizierungsstelle. Eine Adresse in einem privaten Netz wird abgelehnt.

### Bei einer On-Premise-Installation { #on-premise-prerequisites }

Prüfen Sie drei weitere Punkte. Die Befehle gelten für eine Installation mit Docker Compose in `/opt/kanap`.

**1. Die Konfigurationsdatei.** `.env` muss enthalten:

- `APP_BASE_URL`: die genaue Adresse, die die Benutzer öffnen. Die Rückkehradresse wird daraus gebildet.
- `SETTINGS_ENCRYPTION_SECRET`: Damit verschlüsselt Kadratis das Client-Geheimnis. Fehlt die Variable, erzeugen Sie einen Wert mit `openssl rand -hex 32` und tragen Sie ihn ein. Hat sie schon einen Wert, unter diesem oder dem früheren Namen `AI_SETTINGS_ENCRYPTION_SECRET`, behalten Sie ihn: Eine Änderung macht bereits gespeicherte Geheimnisse unlesbar.

Erstellen Sie die API nach einer Änderung der Datei neu:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

**2. Das Zertifikat Ihres Servers.** Stammt es von der internen Zertifizierungsstelle Ihres Unternehmens, muss die API diese Stelle kennen. Kopieren Sie das Zertifikat der Stelle als PEM-Datei:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

Steht `NODE_EXTRA_CA_CERTS` schon in `.env`, fügen Sie Ihr Zertifikat stattdessen der dort genannten Datei hinzu. Siehe [Zertifikate einer internen Zertifizierungsstelle](configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle).

**3. Das Netzwerk.** Lassen Sie die API Ihren Server lesen, mit Ihrer eigenen Adresse anstelle des Beispiels:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'fetch("https://sso.example.com/realms/company/.well-known/openid-configuration").then(async r=>console.log(r.status,(await r.json()).issuer),e=>console.log(e.cause?.code||e.message))' </dev/null
```

Eine Zeile mit `200` und der Adresse Ihres Servers bedeutet, dass die API ihn erreicht und sein Zertifikat akzeptiert. Die Adresse in dieser Zeile ist die, die Sie in Kadratis eingeben. Andernfalls nennt die Zeile die Ursache: `ENOTFOUND` für einen Namen, den die API nicht auflösen kann, `ECONNREFUSED` für einen geschlossenen Port, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` für eine unbekannte Zertifizierungsstelle.

Ein **E-Mail-Dienst** ist nicht erforderlich. Ohne ihn kann Kadratis kein bestehendes Konto verknüpfen, denn die Verknüpfung wird per E-Mail bestätigt. Siehe [Was mit den Konten geschieht](#accounts).

## Schritt 1: Rückkehradresse kopieren { #return-address }

An die Rückkehradresse schickt Ihr Server die Personen nach der Anmeldung zurück.

1. Öffnen Sie in Kadratis **Administration → Authentifizierung**.
2. Klicken Sie auf der Karte **OpenID Connect** auf **Einrichten**, suchen Sie die **Rückkehradresse** und klicken Sie auf **Kopieren**.

Es ist die Adresse Ihres Arbeitsbereichs, gefolgt von `/api/auth/oidc/callback`, zum Beispiel `https://kadratis.company.com/api/auth/oidc/callback`. Jeder Arbeitsbereich hat seine eigene.

## Schritt 2: Client in Keycloak anlegen { #keycloak-client }

Diese Schritte folgen der Administrationskonsole von Keycloak 26. Ihre Beschriftungen sind auf Englisch angegeben.

1. Öffnen Sie die Administrationskonsole. Wählen Sie unter **Manage realms** den Realm mit Ihren Benutzern. Um einen anzulegen, klicken Sie auf **Create realm**, geben einen **Realm name** ein und klicken auf **Create**. Überlassen Sie den Realm `master` der Verwaltung von Keycloak.
2. Öffnen Sie **Clients** und klicken Sie auf **Create client**.
3. Unter **General settings**:
    - **Client type**: **OpenID Connect**
    - **Client ID**: `kadratis` oder ein anderer Name Ihrer Wahl
    - Klicken Sie auf **Next**.
4. Unter **Capability config**:
    - **Client authentication**: **On**. Der Client hat dann ein Geheimnis.
    - **Authentication flow**: Lassen Sie **Standard flow** angekreuzt. Die anderen Kästchen bleiben leer.
    - **Require PKCE**: optional. Kadratis sendet es immer. Um es zu verlangen, wählen Sie **On**, mit **S256** als **PKCE Method**.
    - Klicken Sie auf **Next**.
5. Unter **Login settings**:
    - **Valid redirect URIs**: Fügen Sie die in Schritt 1 kopierte Rückkehradresse unverändert ein.
    - Lassen Sie die anderen Felder leer.
    - Klicken Sie auf **Save**.
6. Öffnen Sie den Tab **Credentials** des Clients. **Client Authenticator** bleibt auf **Client Id and Secret**. Kopieren Sie das **Client Secret**.

Lassen Sie die anderen Einstellungen des Clients, wie sie sind.

## Schritt 3: Konten in Keycloak prüfen { #keycloak-accounts }

Bei der ersten Anmeldung erkennt Kadratis eine Person an ihrer E-Mail-Adresse. Jedes Konto braucht daher eine Adresse, die als bestätigt markiert ist.

1. Öffnen Sie **Users** und wählen Sie ein Konto.
2. Prüfen Sie, dass **Email** ausgefüllt ist und **Email verified** auf **On** steht. Klicken Sie nach einer Änderung auf **Save**.

Um ein Testkonto anzulegen, öffnen Sie **Users**, klicken auf **Create new user**, stellen **Email verified** auf **On**, geben **Username**, **Email**, **First name** und **Last name** ein und klicken auf **Create**. Klicken Sie auf seinem Tab **Credentials** auf **Set password**, schalten Sie **Temporary** aus und speichern Sie. Ohne Vornamen, Nachnamen und dauerhaftes Passwort fragt Keycloak die Person bei der ersten Anmeldung danach.

Kommen Ihre Konten aus einem LDAP-Verzeichnis oder Active Directory, behandelt Keycloak ihre Adressen als nicht bestätigt, solange Sie nichts anderes festlegen. Öffnen Sie **User federation**, Ihren Anbieter, **Advanced settings**, und schalten Sie **Trust Email** ein. Prüfen Sie danach **Email verified** an einem der Konten.

## Schritt 4: Einstellungen in Kadratis eingeben { #settings }

Gehen Sie zurück zu **Administration → Authentifizierung**, zur Karte **OpenID Connect**.

| Feld | Was Sie eingeben |
|------|------------------|
| **Name auf der Schaltfläche** | Der Name, den Ihre Benutzer kennen, zum Beispiel `Keycloak` oder der Name Ihres Firmenkontos. Die Schaltfläche zeigt **Mit Keycloak anmelden**. Höchstens 60 Zeichen. |
| **Serveradresse** | Die Adresse von Keycloak, dann `/realms/` und der Name des Realms: `https://sso.example.com/realms/company`. Um sie in Keycloak abzulesen, öffnen Sie **Realm settings**, Tab **General**, und klicken auf **OpenID Endpoint Configuration**: Es ist der Wert von `issuer`. |
| **Client-ID** | Die **Client ID** aus Schritt 2, zum Beispiel `kadratis`. |
| **Client-Geheimnis** | Das in Schritt 2 kopierte **Client Secret**. Kadratis speichert es verschlüsselt und zeigt es nie wieder an: Ein gespeichertes Geheimnis erscheint als Punkte, mit **Ersetzen**. |
| **Scopes** | Leer lassen. Der Standard `openid profile email` passt für Keycloak. |
| **E-Mail-Feld** | Leer lassen. Der Standard `email` passt für Keycloak. Geben Sie nur dann ein anderes Feld ein, wenn Ihr Server die Adresse anderswo ablegt. Der Test listet die empfangenen Felder auf. Der Server bestätigt nur die Adresse im Feld `email`. Solange die nächste Einstellung eingeschaltet ist, wird ein anderes Feld akzeptiert, wenn es dieselbe Adresse enthält. |
| **Nur bestätigte E-Mail-Adressen akzeptieren** | Eingeschaltet lassen. Ein bestehendes Konto wird über seine E-Mail-Adresse gefunden, die Adresse muss also der Person gehören. Schalten Sie die Einstellung nur aus, wenn Ihre Administratoren alle Adressen auf dem Server festlegen und niemand die eigene ändern kann. |

## Schritt 5: testen { #test }

Der Test ist eine echte Anmeldung mit Ihrem eigenen Konto auf dem Server. Er legt kein Konto an, verknüpft nichts und lässt Ihre Kadratis-Sitzung unverändert.

1. Klicken Sie auf **Speichern und testen**. Bei bereits gespeicherten Einstellungen heißt die Schaltfläche **Testen**.
2. Melden Sie sich auf der Seite Ihres Servers an. Haben Sie dort schon eine Sitzung, kommen Sie sofort zurück. Um mit einem anderen Konto zu testen, melden Sie sich zuerst vom Server ab.
3. Sie kehren mit dem Ergebnis zur Karte zurück.

Ist der Test erfolgreich, zeigt die Karte **Der Test war erfolgreich. Sie können diese Anmeldung einschalten.** Darunter zeigt **Empfangene Felder**, was Ihr Server über Sie gesendet hat. Prüfen Sie, dass die E-Mail-Adresse die richtige ist.

Schlägt er fehl, nennt die Karte die Ursache und was zu korrigieren ist, dann das technische Detail in Klammern. Suchen Sie die Meldung unter [Meldungen](#messages), korrigieren Sie die Einstellung und testen Sie erneut.

Sie haben 10 Minuten Zeit für die Anmeldung, in dem Browser, der den Test gestartet hat.

## Schritt 6: einschalten { #turn-on }

1. Klicken Sie auf **Einschalten**. Die Schaltfläche erscheint, sobald die gespeicherten Einstellungen einen Test bestanden haben. Ist der Arbeitsbereich mit Microsoft Entra ID verbunden, trennen Sie diese Verbindung zuerst.
2. Hat kein Administrator ein Passwort, verlangt Kadratis eine Bestätigung. Brechen Sie ab und legen Sie zuerst ein Passwort für einen Administrator fest, mit **Passwort vergessen** auf der Anmeldeseite.
3. Die Karte zeigt **Eingeschaltet: Personen können sich mit Keycloak anmelden**. Die Schaltfläche steht jetzt auf der Anmeldeseite.

Prüfen Sie es in einem privaten Fenster: Öffnen Sie die Adresse des Arbeitsbereichs, klicken Sie auf die Schaltfläche und melden Sie sich mit einem gewöhnlichen Konto an. Eine Person ohne Rolle in Kadratis sieht **Zugriff ausstehend**: Die Anmeldung funktioniert, und die Person wartet auf eine Rolle. Siehe [Was mit den Konten geschieht](#accounts).

## Was mit den Konten geschieht { #accounts }

| Die Person, die sich anmeldet | Was Kadratis tut |
|-------------------------------|------------------|
| Hat kein Konto in Kadratis | Legt eines mit der Rolle **Kontakt** an, die nichts öffnet. Die Administratoren erhalten eine E-Mail, wenn die Installation E-Mails versendet. Geben Sie der Person eine Rolle unter **[Benutzer](../users.md)**, wo sie als **Zugriff ausstehend** erscheint. |
| Wurde eingeladen oder mit dem Status `invited` importiert und hat noch kein Passwort | Verknüpft das Konto sofort und aktiviert es. Die Person hat die Rollen, die Sie vergeben haben. |
| Hat schon ein Konto mit derselben E-Mail-Adresse | Sendet einen Bestätigungslink an diese Adresse. Die Person öffnet ihn, bestätigt und meldet sich erneut an. Der Link gilt so lange wie ein Link zum Zurücksetzen des Passworts, standardmäßig 1 Stunde. Eine weitere Anmeldung innerhalb von 5 Minuten sendet keine neue E-Mail. |
| Hat ein deaktiviertes Konto oder ein Konto mit dem Status **Kontakt** | Lehnt die Anmeldung ab. |

Gut zu wissen:

- Nach der ersten Anmeldung erkennt Kadratis die Person an der dauerhaften Kennung ihres Kontos auf dem Server. Eine geänderte E-Mail-Adresse auf dem Server behält dasselbe Kadratis-Konto. Die Adresse in Kadratis bleibt, wie sie war.
- Vor- und Nachname kommen vom Server, wenn das Konto keine hat. Sie bleiben in Kadratis änderbar, und der Server überschreibt sie nicht.
- Ein verknüpftes Konto behält sein Passwort. Die Person kann sich auf beide Arten anmelden.
- Solange ein Konto verknüpft ist, sendet **Passwort vergessen** ihm nichts. Wer sein Passwort kennt, kann es unter **[Mein Konto](../my-account.md)** ändern.
- Um eine Person zu sperren, deaktivieren Sie ihr Konto in Kadratis: Sie wird sofort abgemeldet. Das Deaktivieren auf dem Server verhindert nur die nächsten Anmeldungen über den Server. Eine offene Sitzung läuft weiter, und ein Passwort funktioniert noch.
- Um Rechte ab der ersten Anmeldung zu geben, [laden Sie die Person ein](../users.md#einladungen) mit **Mit Keycloak** und wählen Sie ihre Rollen vorab. Bei einer Installation ohne E-Mail-Dienst laden Sie die Personen aus einer [Benutzerdatei](../users.md#csv-datei-der-benutzer) mit dem Status `invited` und ihrer Rolle.

## Einstellungen ändern { #change }

- **Der Name auf der Schaltfläche**: Ändern Sie ihn und klicken Sie auf **Speichern**. Die Anmeldung bleibt offen.
- **Ein anderes Feld oder ein neues Client-Geheimnis**: Verwenden Sie **Speichern und testen**. Die Anmeldung ist ab dem Speichern geschlossen, bis ein Test erfolgreich ist, und öffnet sich dann von selbst wieder. Personen mit Passwort können sich in der Zwischenzeit anmelden.
- **Serveradresse**: Sie ist gesperrt, solange die Anmeldung eingeschaltet ist, denn die Konten sind mit diesem Server verknüpft. Um sie zu ändern, trennen Sie die Verbindung und richten dann den neuen Server ein.

**Testen** funktioniert auch bei eingeschalteter Anmeldung. Schlägt er bei unveränderten Einstellungen fehl, bleibt die Anmeldung offen.

Jede Änderung erscheint im Verlauf der Seite und im [Audit-Protokoll](../audit-log.md), ohne das Geheimnis.

## Trennen { #disconnect }

**Trennen** entfernt die Schaltfläche von der Anmeldeseite und löscht die Einstellungen samt Geheimnis. Jedes verknüpfte Konto wird zu einem lokalen Konto und behält das Passwort, das es hat. Vorher nennt eine Bestätigung, wie viele Konten ein Passwort haben und wie viele keines. Personen, die nur die Rolle **Kontakt** haben, werden nicht gezählt: Sie haben keinen Zugriff. Siehe [Verbindung trennen](../authentication.md#verbindung-trennen).

Verbinden Sie später wieder einen Server, geben Sie die Einstellungen erneut ein. Die Konten werden dann wieder verknüpft, wie unter [Was mit den Konten geschieht](#accounts) beschrieben.

Bei Einstellungen, die nicht eingeschaltet sind, heißt die Schaltfläche **Entfernen**. Sie löscht die Einstellungen und berührt kein Konto.

## Meldungen { #messages }

### Auf der Seite Authentifizierung, während eines Tests { #messages-test }

Die Karte fügt das technische Detail in Klammern nach der Meldung hinzu.

| Meldung | Ursache | Was zu tun ist |
|---------|---------|----------------|
| **Die Serveradresse muss mit https:// beginnen. Trifft das auf Ihre zu, veröffentlicht der Server für sich selbst eine http-Adresse: Korrigieren Sie seine öffentliche Adresse.** | Die eingegebene Adresse beginnt mit `http://`, oder Ihr Server gibt `http://`-Adressen an. Das Detail nennt die betroffene Adresse. | Geben Sie die `https://`-Adresse ein. Ist sie das schon, setzen Sie die öffentliche Adresse von Keycloak (seine Option `hostname`) auf die vollständige `https://`-Adresse und prüfen Sie, dass Ihr Reverse-Proxy das Protokoll weitergibt. |
| **Die Serveradresse ist nicht gültig. Sie sieht aus wie https://sso.example.com/realms/company.** | Die Adresse ist unvollständig oder enthält einen Benutzernamen und ein Passwort. | Kopieren Sie die Adresse erneut, wie in [Schritt 4](#settings). |
| **Die Serveradresse führt in ein privates Netzwerk, das von hier aus nicht erreichbar ist. Verwenden Sie eine öffentliche Adresse.** | In der Cloud führt der Name des Servers zu einer internen Adresse. | Veröffentlichen Sie den Server im Internet oder verwenden Sie seinen öffentlichen Namen. |
| **Der Name des Servers ist unbekannt. Prüfen Sie die Serveradresse.** | Kadratis findet den Namen des Servers nicht. | Prüfen Sie die Schreibweise. On-Premise prüfen Sie mit dem Befehl unter [Bevor Sie beginnen](#on-premise-prerequisites), dass der API-Container den Namen auflöst. |
| **Der Server ist nicht erreichbar. Prüfen Sie die Serveradresse und das Netzwerk zwischen den beiden Servern.** | Die Verbindung wird abgelehnt oder unterbrochen. | Prüfen Sie, dass der Server läuft, seinen Port und die Firewall zwischen Kadratis und dem Server. |
| **Der Server hat nicht rechtzeitig geantwortet.** | Keine Antwort nach 10 Sekunden: ein langsamer Server oder eine Firewall, die Anfragen verwirft. | Prüfen Sie die Last des Servers und die Firewall und testen Sie erneut. |
| **Das Zertifikat des Servers wird nicht akzeptiert. Es muss gültig und von einer Zertifizierungsstelle signiert sein, die diese Installation kennt.** | Das Detail sagt, was zutrifft: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` oder `SELF_SIGNED_CERT_IN_CHAIN` für eine unbekannte Zertifizierungsstelle, `CERT_HAS_EXPIRED` für ein abgelaufenes Zertifikat, `ERR_TLS_CERT_ALTNAME_INVALID` für ein Zertifikat auf einen anderen Namen. | Unbekannte Stelle, On-Premise: Geben Sie der API ihr Zertifikat, siehe [Bevor Sie beginnen](#on-premise-prerequisites). In der Cloud: Verwenden Sie ein Zertifikat einer öffentlichen Stelle. Sonst erneuern Sie das Zertifikat oder verwenden den Namen, auf den es ausgestellt ist. |
| **Keine OpenID Connect-Konfiguration unter dieser Adresse. Prüfen Sie die Serveradresse: Bei Keycloak endet sie mit /realms/ und dem Namen des Realms.** | Die Adresse antwortet, gehört aber zu keinem Realm. `HTTP 404` bedeutet oft einen falschen Realm-Namen. | Prüfen Sie den Namen des Realms, mit Groß- und Kleinschreibung. Antwortet Ihr Keycloak unter `/auth`, behalten Sie es bei: `https://sso.example.com/auth/realms/company`. |
| **Der Server veröffentlicht für sich selbst eine andere Adresse. Geben Sie diese als Serveradresse ein.** | Sie haben einen anderen Namen desselben Servers eingegeben, etwa einen internen. Das Detail nennt die Adresse, die der Server angibt. | Geben Sie die Adresse aus dem Detail ein. Ist sie falsch, korrigieren Sie die öffentliche Adresse in Keycloak. |
| **Der Server signiert mit einem Algorithmus, der nicht akzeptiert wird. Wählen Sie RS256, PS256 oder ES256 für diesen Client.** | Der Client signiert seine Token mit einem gemeinsamen Geheimnis (HS256) oder mit einem Algorithmus, den Kadratis nicht akzeptiert. | Öffnen Sie in Keycloak den Client, Tab **Advanced**, und wählen Sie **RS256** als **ID token signature algorithm**. |
| **Der Server hat die Client-ID oder das Client-Geheimnis abgelehnt. Prüfen Sie beides.** | Falsche Client-ID, falsches oder erneuertes Geheimnis oder deaktivierter Client. | Kopieren Sie **Client ID** und **Client Secret** erneut. Prüfen Sie, dass der Client aktiviert ist. |
| **Der Server erlaubt diesem Client nicht, seine Anmeldeseite zu öffnen. Aktivieren Sie in Keycloak Standard flow für den Client.** | Die Anmeldeseite des Servers ist für diesen Client ausgeschaltet. | Öffnen Sie in Keycloak den Client, Registerkarte **Settings**, kreuzen Sie **Standard flow** an und speichern Sie. |
| **Der Server akzeptiert die Rückkehradresse nicht. Tragen Sie die hier angezeigte beim Client ein.** | Die Rückkehradresse fehlt im Client oder ist anders geschrieben. | Fügen Sie die Adresse aus dem Detail unter **Valid redirect URIs** ein und speichern Sie den Client. |
| **Der Server hat die Scopes abgelehnt. Prüfen Sie sie, oder leeren Sie das Feld, um den Standardwert zu verwenden.** | Ein Scope existiert auf dem Server nicht oder ist diesem Client nicht zugeteilt. | Leeren Sie **Scopes**. Prüfen Sie in Keycloak, dass `profile` und `email` auf dem Tab **Client scopes** des Clients stehen. |
| **Der Server hat die Anmeldung abgelehnt.** | Der Server hat aus einem eigenen Grund abgelehnt, den das Detail nennt. Zum Beispiel hat die Person abgebrochen. | Folgen Sie dem Detail und sehen Sie die Ereignisse des Servers durch. |
| **Die Antwort des Servers ist für diesen Client nicht gültig. Prüfen Sie die Serveradresse und die Client-ID.** | Die Antwort wurde für einen anderen Client, einen anderen Server oder eine andere Anmeldung ausgestellt. | Prüfen Sie Adresse und Client-ID und testen Sie erneut. |
| **Die Uhren der beiden Server weichen zu stark voneinander ab. Stellen Sie beide auf die richtige Zeit.** | Mehr als 60 Sekunden zwischen den beiden Servern. Das Detail nennt die Abweichung. | Schalten Sie auf beiden Servern die Zeitsynchronisierung (NTP) ein. |
| **Der Server hat keine E-Mail-Adresse geliefert. Prüfen Sie das E-Mail-Feld und die Scopes und ob dieses Konto eine Adresse hat.** | Das Konto, mit dem Sie sich angemeldet haben, hat keine Adresse, oder sie steht in einem anderen Feld. Das Detail nennt das Feld, das Kadratis gelesen hat. | Füllen Sie **Email** am Konto aus. Steht die Adresse in einem anderen Feld unter **Empfangene Felder**, geben Sie dessen Namen unter **E-Mail-Feld** ein. |
| **Das E-Mail-Feld enthält keine E-Mail-Adresse. Wählen Sie ein anderes Feld.** | Das Feld enthält etwas anderes, etwa einen Benutzernamen. | Korrigieren Sie **E-Mail-Feld** oder leeren Sie es, um `email` zu lesen. |
| **Der Server gibt an, dass diese E-Mail-Adresse nicht bestätigt ist. Lassen Sie sie dort bestätigen, oder schalten Sie „Nur bestätigte E-Mail-Adressen akzeptieren“ aus.** | Der Server markiert die Adresse als nicht bestätigt oder macht keine Angabe. Bei einem anderen **E-Mail-Feld** weicht dessen Adresse von der in `email` ab. | Siehe [Schritt 3](#keycloak-accounts). |
| **Der Test ist abgelaufen oder wurde in einem anderen Browser beendet. Starten Sie ihn erneut.** | Mehr als 10 Minuten auf der Seite des Servers, eine Rückkehr in einem anderen Browser oder eine zum zweiten Mal geöffnete Seite des Tests. On-Premise geschieht das auch, wenn Sie Kadratis unter einer anderen Adresse als `APP_BASE_URL` öffnen. | Öffnen Sie Kadratis unter der üblichen Adresse und starten Sie den Test erneut. |
| **Die Einstellungen haben sich während des Tests geändert. Starten Sie ihn erneut.** | Jemand hat die Einstellungen gespeichert, während Sie sich angemeldet haben. | Starten Sie den Test erneut. |
| **Die Anmeldung wurde nicht abgeschlossen. Versuchen Sie es erneut.** | Eine unerwartete Antwort. | Testen Sie erneut. Bleibt das Problem bestehen, notieren Sie das Detail und wenden Sie sich an den Support. |

### Auf der Seite Authentifizierung, beim Speichern oder Einschalten { #messages-save }

| Meldung | Ursache | Was zu tun ist |
|---------|---------|----------------|
| **Um das Client-Geheimnis zu speichern, fügen Sie SETTINGS_ENCRYPTION_SECRET zur Konfigurationsdatei hinzu und starten Sie neu.** | On-Premise hat die Installation kein Verschlüsselungsgeheimnis. | Siehe [Bevor Sie beginnen](#on-premise-prerequisites). |
| **Der Name auf der Schaltfläche, die Serveradresse und die Client-ID sind erforderlich.** | Eines dieser Felder ist leer. | Füllen Sie es aus. |
| **Geben Sie das Client-Geheimnis ein.** | Für diesen Server ist kein Geheimnis gespeichert. | Geben Sie das Client-Geheimnis ein. |
| **Die Adresse hat sich geändert: Geben Sie den Wert erneut ein.** | Sie haben die Serveradresse geändert. Das gespeicherte Geheimnis wird nur an den Server gesendet, für den es eingegeben wurde. | Geben Sie das Client-Geheimnis des neuen Servers ein. |
| **Das gespeicherte Client-Geheimnis kann nicht mehr gelesen werden. Geben Sie es erneut ein.** | `SETTINGS_ENCRYPTION_SECRET` hat sich seit dem Speichern des Geheimnisses geändert. | Geben Sie das Client-Geheimnis erneut ein oder stellen Sie den früheren Wert wieder her. |
| **Geben Sie die Scopes als durch Leerzeichen getrennte Wörter ein, zum Beispiel openid profile email.** | Das Feld enthält ein unzulässiges Zeichen, etwa ein Anführungszeichen. | Leeren oder korrigieren Sie das Feld. |
| **Trennen Sie die Verbindung, bevor Sie die Serveradresse ändern.** | Die Anmeldung ist eingeschaltet. | Siehe [Einstellungen ändern](#change). |
| **Speichern Sie zuerst die Einstellungen.** | Die Einstellungen wurden inzwischen entfernt. | Geben Sie sie erneut ein und speichern Sie sie. |
| **Testen Sie zuerst die gespeicherten Einstellungen.** | Die Einstellungen haben sich seit dem letzten erfolgreichen Test geändert. | Klicken Sie auf **Testen**. |
| **Dieser Arbeitsbereich verwendet bereits einen anderen Anmeldeanbieter. Trennen Sie ihn zuerst.** | Der Arbeitsbereich ist mit Microsoft Entra ID verbunden. | Trennen Sie Microsoft Entra ID und schalten Sie dann ein. |
| **Personen melden sich mit diesen Einstellungen an. Trennen Sie zuerst die Verbindung.** | Die Anmeldung wurde inzwischen eingeschaltet. | Laden Sie die Seite neu und verwenden Sie dann **Trennen**. |
| **Single Sign-On ist für diesen Arbeitsbereich nicht verbunden.** | Die Verbindung des Arbeitsbereichs wurde inzwischen getrennt. | Laden Sie die Seite neu. |
| **Legen Sie zuerst ein Passwort mit mindestens 8 Zeichen für Ihr eigenes Konto fest.** | Sie trennen die Verbindung, und Ihr eigenes Konto hat kein Passwort. | Geben Sie in der Bestätigung ein Passwort ein. |
| **Die OpenID Connect-Einstellungen konnten nicht geladen werden.** / **Die OpenID Connect-Einstellungen konnten nicht gespeichert werden.** / **Der Test konnte nicht gestartet werden.** / **Die Anmeldung konnte nicht eingeschaltet werden.** | Kadratis hat nicht geantwortet, oder es wurden zu viele Tests innerhalb einer Minute gestartet (höchstens 10). | Warten Sie eine Minute, laden Sie die Seite neu und versuchen Sie es erneut. |
| **Die Adresse der Anwendung ist nicht konfiguriert. Bitten Sie Ihren Administrator, sie festzulegen.** | On-Premise fehlt `APP_BASE_URL`. | Siehe [Bevor Sie beginnen](#on-premise-prerequisites). |

Auch eine Einladung kann abgelehnt werden, mit **Diese Anmeldung ist für den Arbeitsbereich nicht eingerichtet.** Die Anmeldung ist dann ausgeschaltet oder geschlossen, bis ein Test erfolgreich ist. Testen Sie die Einstellungen oder laden Sie die Person mit einem Passwort ein.

### Auf der Anmeldeseite { #messages-sign-in }

| Meldung | Ursache | Was zu tun ist |
|---------|---------|----------------|
| **Ein Bestätigungslink wurde an {E-Mail} gesendet. Öffnen Sie ihn, um Ihr Konto zu verknüpfen, und melden Sie sich dann erneut an.** | Es gibt ein Konto mit dieser Adresse. Sein Inhaber muss die Verknüpfung bestätigen. | Die Person öffnet die E-Mail, bestätigt und meldet sich erneut an. |
| **Ihr Konto ist verknüpft. Sie können sich jetzt damit anmelden.** | Die Verknüpfung ist bestätigt. | Die Person klickt auf die Schaltfläche Ihres Servers. |
| **Dieser Bestätigungslink ist abgelaufen oder wurde bereits verwendet. Melden Sie sich erneut an, um einen neuen zu erhalten.** | Der Link ist zu alt, schon verwendet oder durch einen neueren ersetzt. | Die Person meldet sich erneut an und öffnet die neueste E-Mail. |
| **Ihr Konto kann nicht verknüpft werden, da dieser Arbeitsbereich keine E-Mails zur Bestätigung sendet. Wenden Sie sich an Ihren Administrator.** | Es gibt ein Konto mit dieser Adresse, und die Installation hat keinen E-Mail-Dienst. | Richten Sie den [E-Mail-Dienst](../email.md) ein. Bis dahin meldet sich die Person mit ihrem Passwort an. |
| **Dieses Konto ist bereits mit einem anderen Anmeldekonto verknüpft. Wenden Sie sich an Ihren Administrator.** | Das Kadratis-Konto mit dieser Adresse ist mit einem anderen Konto des Servers verknüpft. Das geschieht, wenn das Konto auf dem Server neu angelegt wurde. | Wählen Sie unter **[Benutzer](../users.md)** im Menü der Zeile **Vom Single Sign-On trennen**. Die Person meldet sich erneut an und bestätigt per E-Mail. |
| **Ihr Konto darf sich nicht anmelden. Wenden Sie sich an Ihren Administrator.** | Das Kadratis-Konto ist deaktiviert, hat den Status **Kontakt** oder teilt seine Adresse, abgesehen von der Groß-/Kleinschreibung, mit einem anderen Konto. | Aktivieren Sie das Konto oder laden Sie die Person ein. Bei zwei Konten mit derselben Adresse korrigieren Sie die Adresse des Kontos, das nicht mehr verwendet wird. |
| **Der Anmeldeserver hat für Ihr Konto keine verwendbare E-Mail-Adresse geliefert. Wenden Sie sich an Ihren Administrator.** | Das Konto auf dem Server hat keine oder eine ungültige Adresse. | Korrigieren Sie die Adresse auf dem Server. |
| **Der Anmeldeserver hat Ihre E-Mail-Adresse nicht bestätigt, daher kann sie nicht zur Anmeldung verwendet werden. Wenden Sie sich an Ihren Administrator.** | Die Adresse ist auf dem Server nicht als bestätigt markiert. | Siehe [Schritt 3](#keycloak-accounts). |
| **Diese Anmeldung ist abgelaufen. Versuchen Sie es erneut.** | Mehr als 10 Minuten auf der Seite des Servers, eine als Lesezeichen gespeicherte Seite des Servers oder inzwischen geänderte Einstellungen. On-Premise auch eine andere Adresse als `APP_BASE_URL`. | Die Person öffnet die Adresse von Kadratis und klickt erneut auf die Schaltfläche. |
| **Der Anmeldeserver antwortet nicht. Versuchen Sie es später erneut, oder melden Sie sich mit Ihrem Passwort an, falls Sie eines haben.** | Der Server ist gestoppt oder nicht erreichbar. | Prüfen Sie den Server und starten Sie dann **Testen** auf der Seite Authentifizierung. |
| **Diese Anmeldung ist für den Arbeitsbereich nicht eingerichtet. Wenden Sie sich an Ihren Administrator.** | Die Anmeldung wurde ausgeschaltet oder wegen geänderter Einstellungen geschlossen, nachdem die Person die Seite geöffnet hatte. | Die Person lädt die Anmeldeseite neu. Fehlt die Schaltfläche oder kommt die Meldung wieder, prüfen Sie die Karte auf der Seite Authentifizierung. |
| **Die Anmeldung wurde nicht abgeschlossen. Versuchen Sie es erneut oder wenden Sie sich an Ihren Administrator.** | Jede andere Ursache: ein erneuertes Geheimnis, ein abgelaufenes Zertifikat, eine falsch gehende Uhr. | Starten Sie **Testen** auf der Seite Authentifizierung: Er nennt die Ursache. On-Premise nennt sie auch das Protokoll der API, in einer Zeile mit `OpenID Connect sign-in refused`. |

Abgelehnte Anmeldungen werden im [Audit-Protokoll](../audit-log.md) festgehalten.

### Auf den Seiten von Keycloak { #messages-keycloak }

Manche Ablehnungen enden auf einer Seite von Keycloak, und Kadratis erfährt nichts davon.

| Meldung | Was zu tun ist |
|---------|----------------|
| **Invalid parameter: redirect_uri** | Die Rückkehradresse fehlt unter **Valid redirect URIs**. Siehe [Schritt 2](#keycloak-client). |
| **Client not found** | Die Client-ID ist falsch, oder der Client wurde gelöscht. |
| Die Person kann sich nicht anmelden | Das Passwort oder das Konto ist in Keycloak zu korrigieren. |

## Ein anderer OpenID Connect-Server { #other-servers }

Diese Anmeldung ist mit Keycloak 26 getestet. Ein anderer Server funktioniert, wenn er dem OpenID Connect-Standard in diesen Punkten folgt:

- Er veröffentlicht seine Konfiguration unter seiner Adresse, gefolgt von `/.well-known/openid-configuration`, über HTTPS und ohne Weiterleitung.
- Er akzeptiert den Autorisierungscode-Ablauf mit PKCE (S256) für einen Client mit Geheimnis. Das Geheimnis wird im Inhalt der Anfrage (`client_secret_post`) oder in ihrem Header (`client_secret_basic`) gesendet.
- Er signiert seine ID-Token mit einem RS-, PS- oder ES-Algorithmus: RS256, PS256 oder ES256 oder deren Varianten 384 und 512.
- Er liefert eine E-Mail-Adresse und `email_verified`, im ID-Token oder in seiner Userinfo-Antwort.

Tragen Sie die Rückkehradresse auf diesem Server ein und folgen Sie dann den Schritten 4 bis 6. Sendet der Server kein `email_verified`, meldet der Test, dass die Adresse nicht bestätigt ist. Lesen Sie den Hinweis zu **Nur bestätigte E-Mail-Adressen akzeptieren** in [Schritt 4](#settings), bevor Sie diese Einstellung ausschalten.
