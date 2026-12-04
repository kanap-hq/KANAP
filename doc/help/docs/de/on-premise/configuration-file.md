# Konfigurationsdatei

Die Seite Konfigurationsdatei zeigt die Umgebungsvariablen der Installation, die Herkunft jedes Werts und, wenn er nicht geheim ist, den Wert. Sie beantwortet „Welchen Wert verwendet Kadratis?“, ohne den Server zu öffnen. Die Seite ist schreibgeschützt. Die [Konfigurationsreferenz](configuration-reference.md) beschreibt jede Variable.

## Wo Sie sie finden

- Modul: **Administration**
- Pfad: **Administration → Installation → Konfigurationsdatei**
- Route: `/admin/installation/configuration-file`
- Zugriff: die Rolle **Administrator** mit Zugriff auf alle Daten. Alle anderen sehen die Seite „Zugriff verweigert“.

## Was die Seite zeigt

Der Satz oben nennt die Regel: Die Konfigurationsdatei hat Vorrang. Um einen Wert auf einer Seite von Kadratis einzustellen, entfernen Sie seine Zeile aus `.env` und erstellen den API-Container neu. Er nennt auch das Startdatum von Kadratis: Die Werte der Datei sind die zu diesem Zeitpunkt gelesenen.

Die Variablen sind nach Thema gruppiert (Bereitstellung, Adressen, Anmeldung und Token, Datenbank, Speicher, E-Mail usw.). Jede Zeile nennt:

- den Namen der Variable und ihre Beschreibung in Ihrer Sprache;
- den geltenden Wert;
- die Herkunft des Werts;
- einen Link zur Seite, die ihn einstellt, wenn eine Seite von Kadratis die Einstellung anbietet und Sie sie öffnen dürfen.

| Herkunft | Bedeutung |
|----------|-----------|
| **In der Datei festgelegt** | Die Datei `.env` legt die Variable fest. Keine Seite von Kadratis kann sie ändern. |
| **Am Bildschirm eingegeben** | Der Wert wurde auf einer Seite der Installation eingegeben (E-Mail, Sicherheit, der Websuche-Schlüssel und die Grenzen von Kad, die Microsoft-Anwendung der Authentifizierung), und die Datei legt ihn nicht fest. |
| **Standardwert** | Weder die Datei noch eine Seite legen ihn fest: Kadratis verwendet seinen Standardwert. |

„Der Wert in der Konfigurationsdatei ist nicht lesbar und wird ignoriert“ unter einer Zeile bedeutet, dass die Datei einen Wert festlegt, den Kadratis nicht annimmt, etwa eine Dauer, die es nicht lesen kann. Stattdessen gilt der am Bildschirm eingegebene Wert oder der Standardwert.

Ein früherer Name, der noch in der Datei steht (zum Beispiel `PUBLIC_APP_URL`), hat eine eigene Zeile mit dem Namen der Variable, für die er steht. Benennen Sie ihn bei Ihrer nächsten Änderung in `.env` um.

Das Filterfeld über der Liste behält die Variablen, deren Name oder Beschreibung die eingegebenen Wörter enthält.

## Geheimnisse und Zugangsdaten

Der Server sendet diese Werte nie an die Seite:

- Geheimnisse (Schlüssel, Passwörter, `JWT_SECRET`, `AWS_SECRET_ACCESS_KEY`, `SMTP_PASSWORD`, ...), ob in der Datei festgelegt oder auf einer Seite eingegeben: Die Zeile zeigt **Festgelegt** oder **Nicht festgelegt**;
- Adressen mit Benutzer und Passwort (`DATABASE_URL`) und die Kennung des Speicherschlüssels (`AWS_ACCESS_KEY_ID`): ebenfalls **Festgelegt** oder **Nicht festgelegt**;
- in jedem anderen Wert alles an einer Adresse außer ihrem Ursprung (Schema, Host und Port): kein Benutzer, kein Passwort, kein Pfad und keine Parameter, in denen ein Schlüssel oder eine Signatur stehen kann. Eine Adresse, die die Seite so nicht zeigen kann (mit Benutzer, oder ohne Schema und mit `@`), wird durch `***` ersetzt. Eine E-Mail-Adresse oder ein Absender (`Name <Adresse>`) bleibt unverändert.

Variablen, die Kadratis nicht kennt, werden nie aufgeführt, gleich was die Umgebung des Servers enthält.

## Was nicht auf der Seite steht

Einige Variablen werden außerhalb der API gelesen, und die Seite führt sie nicht auf: Port und Ziel des Web-Containers (`KANAP_WEB_PORT`, `KANAP_API_UPSTREAM`), die Version, die Compose startet (`KANAP_VERSION`), die Variablen von Node.js (`NODE_ENV`, `NODE_EXTRA_CA_CERTS`) sowie die Variablen für Entwicklung und Tests. Sie sind unter [Konfiguration](configuration.md) beschrieben.

## Einen Wert ändern

Bearbeiten Sie `.env` und erstellen Sie dann den API-Container neu:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

Die Seite zeigt die neuen Werte und das neue Startdatum, sobald die API wieder gestartet ist. Um einen Wert stattdessen auf einer Seite von Kadratis einzustellen, entfernen Sie seine Zeile aus `.env` und führen denselben Befehl aus.
