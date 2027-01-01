# On-Premise-Konfiguration

Dieser Leitfaden beschreibt die Umgebungsvariablen einer On-Premise-Installation. Die [Konfigurationsreferenz](configuration-reference.md) listet jede Variable auf, mit ihrem Standardwert und dem Zeitpunkt, zu dem eine Änderung wirkt.
Eine vollständige Vorlage liegt unter `infra/.env.onprem.example`. Kopieren Sie sie nach `.env` im Wurzelverzeichnis des Repositorys und machen Sie sie nur für ihren Eigentümer lesbar (`chmod 600 .env`): Sie enthält alle Geheimnisse der Installation.

Eine Änderung an `.env` wird wirksam, wenn der API-Container neu erstellt wird. Führen Sie nach jeder Änderung Folgendes aus:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

`docker compose -f infra/compose.onprem.yml restart api` behält die alten Werte.

**Administration → Installation → Konfigurationsdatei** zeigt die Werte, die die API beim Start gelesen hat, und die Herkunft jedes Werts, Geheimnisse verborgen ([Konfigurationsdatei](configuration-file.md)).

## Erforderlich: Bereitstellungsmodus

| Variable | Beschreibung | Beispiel |
|----------|-------------|---------|
| `DEPLOYMENT_MODE` | **Muss `single-tenant` sein** für On-Premise-Bereitstellungen | `single-tenant` |

Schreiben Sie `single-tenant` oder `multi-tenant`. Lassen Sie die Variable ungesetzt für multi-tenant, den Standard der Cloud. Jeder andere Wert, auch ein Tippfehler wie `single_tenant`, stoppt die API beim Start. Die Meldung nennt die akzeptierten Werte.

## Optional: Mandantenidentität

| Variable              | Erforderlich | Standard          | Beschreibung                                                    |
| --------------------- | -------- | ----------------- | --------------------------------------------------------------- |
| `DEFAULT_TENANT_SLUG` | Nein     | `default`         | Interne Kennung des Mandanten (URL-tauglich, Kleinbuchstaben)   |
| `DEFAULT_TENANT_NAME` | Nein     | `My Organization` | Der anfängliche Name des Arbeitsbereichs, angezeigt in der Kopfzeile, im Browser-Tab und in E-Mails ([wo er erscheint](../branding.md#wo-der-name-des-arbeitsbereichs-erscheint)) |
| `DEFAULT_TENANT_LANGUAGE` | Nein | `en` | Die Sprache der Analysedimensionen, mit denen der Arbeitsbereich startet: `en`, `fr`, `de` oder `es` |

Beim ersten Start legt Kadratis mit diesen Werten einen Mandanten an. Die Standardwerte passen für die meisten Bereitstellungen. Eine neue Installation erhält außerdem den Standard-IFRS-Kontenplan, eingerichtet als Standard- und Konsolidierungskontenplan (ein Upgrade einer bestehenden Installation fügt ihn nicht hinzu).

Setzen Sie diese Werte vor dem ersten Start:

- Eine spätere Änderung von `DEFAULT_TENANT_SLUG` lässt Kadratis einen zweiten, leeren Arbeitsbereich anlegen und diesen bereitstellen. Der erste Arbeitsbereich bleibt unerreichbar in der Datenbank.
- Eine spätere Änderung von `DEFAULT_TENANT_NAME` hat keine Wirkung. Ein Administrator ändert den Namen des Arbeitsbereichs unter **Administration → Branding**. Die Adresse des Arbeitsbereichs bleibt unverändert.
- Eine spätere Änderung von `DEFAULT_TENANT_LANGUAGE` hat keine Wirkung: Die Dimensionen behalten ihre Namen. Sie können sie unter **Stammdaten > Analysedimensionen** umbenennen.

Um Kadratis das Erscheinungsbild Ihrer Organisation zu geben, legen Sie unter **Administration → Branding** den Namen, das Logo und die Farben fest.

## Erforderlich: Admin-Zugangsdaten

| Variable | Beschreibung | Beispiel |
|----------|-------------|---------|
| `ADMIN_EMAIL` | E-Mail-Adresse des ersten Administratorkontos | `admin@company.com` |
| `ADMIN_PASSWORD` | Passwort des ersten Administratorkontos. Verwenden Sie einen eigenen Wert mit mindestens 12 Zeichen (siehe unten) | `ChangeMe123!` |
| `JWT_SECRET` | Signaturschlüssel für Anmelde-Tokens. Erzeugen Sie ihn mit `openssl rand -hex 32` (mindestens 32 Zeichen) | 64 Hex-Zeichen |
| `APP_BASE_URL` | Die genaue Adresse, unter der Benutzer Kadratis öffnen: Schema, Host und Port, wenn er nicht dem Standard entspricht (wird in jedem Link verwendet, den Kadratis versendet) | `https://kadratis.company.com` |
| `CORS_ORIGINS` | Die genaue Adresse, unter der Benutzer Kadratis öffnen, bei mehreren durch Kommas getrennt (Browser-Origins, die die API aufrufen dürfen) | `https://kadratis.company.com` |

**Das Administratorpasswort wählen.** Der Beispielwert in der Tabelle ist veröffentlicht. Ersetzen Sie ihn durch einen eigenen Wert mit mindestens 12 Zeichen, zum Beispiel die Ausgabe von `openssl rand -base64 18`. Ein Beispielwert oder ein kürzerer Wert lässt die API bei jedem Start eine `[SECURITY]`-Warnung ausgeben, bis das Passwort des Kontos geändert ist. Ein `JWT_SECRET` mit weniger als 32 Zeichen oder aus einem Beispiel übernommen löst ebenfalls eine `[SECURITY]`-Warnung aus.

**Das Administratorkonto wird einmal angelegt.** Kadratis liest `ADMIN_EMAIL` und `ADMIN_PASSWORD` beim ersten Start und legt das Konto an. Danach gilt:

- Eine Änderung einer der beiden Variablen bewirkt nichts, solange ein aktiver Administrator existiert. Ändern Sie das Passwort unter **Mein Konto** → **Sicherheit** oder mit **Passwort vergessen** auf der Anmeldeseite, wenn der E-Mail-Versand eingerichtet ist.
- Bleibt kein aktiver Administrator übrig (alle deaktiviert oder keiner hat die Rolle Administrator), stellt der nächste Start das Konto `ADMIN_EMAIL` als aktivierten Administrator wieder her. Sein bestehendes Passwort bleibt unverändert. Existiert das Konto nicht, wird es mit `ADMIN_PASSWORD` angelegt.
- Ist `ADMIN_EMAIL` oder `ADMIN_PASSWORD` leer, wird kein Konto angelegt, und das Protokoll erwähnt es nicht.

**Anwendungsadresse (`APP_BASE_URL`).** E-Mails zur Passwortzurücksetzung und Einladung, Benachrichtigungs-E-Mails, die Weiterleitung der Microsoft-Entra-Anmeldung und die Links in Exporten gehen alle von `APP_BASE_URL` aus. Schreiben Sie die Adresse genau so, wie Benutzer sie eingeben, mit dem Port, wenn er nicht 443 für HTTPS oder 80 für HTTP ist (zum Beispiel `https://kadratis.company.com:8443`). Kadratis liest die Header `Host` oder `X-Forwarded-Host` einer Anfrage nicht, um diese Links zu bauen, außer auf einem lokalen Entwicklungsrechner (`APP_ENV=development`). Ohne `APP_BASE_URL`:

- antworten Passwortzurücksetzung, Einladung und Microsoft-Entra-Anmeldung mit "application URL is not configured: set APP_BASE_URL";
- werden die geplanten Erinnerungen übersprungen, mit einer Zeile im API-Protokoll.

**Erlaubte Browser-Origins (`CORS_ORIGINS`).** `CORS_ORIGINS` legt fest, welche Webadressen die API aus einem Browser aufrufen dürfen. Tragen Sie die genaue Adresse ein: Schema, Host und Port, wenn er nicht dem Standard entspricht.

```bash
# Dieselbe Adresse wie APP_BASE_URL
CORS_ORIGINS=https://kadratis.company.com
```

Kadratis akzeptiert außerdem, ohne Eintrag in `CORS_ORIGINS`:

- die Anwendungsadresse (`APP_BASE_URL`);
- die Adresse der Anfrage selbst: Host und Port der Browseradresse entsprechen dem Header `Host`, der Kadratis erreicht. Wenn Ihr Reverse Proxy `Host` ohne Port weitergibt, zählt derselbe Hostname auf jedem Port, außer bei `APP_ENV=production`. Tragen Sie in der Produktion die genaue Adresse mit ihrem Port in `CORS_ORIGINS` ein.

Eine Anfrage von jeder anderen Adresse erhält eine 403-Antwort, und die API protokolliert eine Zeile `[CORS] Rejected origin` pro Adresse und pro Minute. Anfragen zur Sitzungsaktualisierung und Abmeldung folgen derselben Regel: Eine Aktualisierung oder Abmeldung von einer nicht erlaubten Adresse wird mit 403 abgelehnt.

Ein Muster wie `https://*.company.com` funktioniert auf einer Single-Tenant-Installation und erlaubt jede Adresse, die darauf passt. Die API gibt beim Start eine Warnung aus: Ersetzen Sie das Muster durch die genaue Adresse.

Fehlen `CORS_ORIGINS` und die Anwendungsadresse (`APP_BASE_URL`) beide und ist `APP_ENV` nicht gesetzt, sind alle Origins erlaubt, und die API gibt beim Start eine Warnung aus. Setzen Sie beide: `APP_ENV=production` macht sie verpflichtend.

## Optional: Ausführungsmodus (`APP_ENV`)

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `APP_ENV` | Ausführungsmodus der API: `production`, `development` oder nicht gesetzt | *nicht gesetzt* |

`APP_ENV` kennt drei Zustände:

| Zustand | Werte | Was sich ändert |
|-------|--------|--------------|
| Produktion | `production`, `prod` | Die API startet nicht ohne `APP_BASE_URL` und `CORS_ORIGINS`. Das Sitzungs-Cookie ist immer als Secure markiert und funktioniert daher nur über HTTPS. |
| Entwicklung | `development`, `dev`, `local`, `test` | Erleichterungen für den Arbeitsplatzrechner: Links können einem lokalen Entwicklungshost folgen, jede Origin ist erlaubt, wenn `CORS_ORIGINS` leer ist, und `PLATFORM_ADMIN_EMAILS=*` wird akzeptiert. Nicht auf einem Server verwenden. |
| Nicht angegeben | jeder andere Wert oder kein `APP_ENV` | Dieselben Regeln für Links und Origins wie in der Produktion. Ein fehlendes `APP_BASE_URL` oder `CORS_ORIGINS` erzeugt eine Warnung beim Start, und die API startet trotzdem. Das Sitzungs-Cookie richtet sich nach der Anfrage: Secure, wenn die Anfrage über HTTPS eintrifft. |

Setzen Sie `APP_ENV=production`, wenn Benutzer Kadratis über HTTPS erreichen, wie in der dokumentierten Einrichtung. Ist `NODE_ENV` gesetzt und `APP_ENV` nicht, liest Kadratis stattdessen `NODE_ENV`.

**Prüfungen beim Start.** Die API startet nicht, wenn `DEPLOYMENT_MODE` einen anderen Wert als `single-tenant`, `multi-tenant` oder ungesetzt hat, wenn `JWT_SECRET` oder `DATABASE_URL` fehlt oder leer ist, und mit `APP_ENV=production` auch nicht, wenn `APP_BASE_URL` oder `CORS_ORIGINS` fehlt. Vor jeder Migration prüft sie außerdem die PostgreSQL-Rolle aus `DATABASE_URL`. Eine dedizierte Rolle mit `SUPERUSER` oder `BYPASSRLS` wird zuerst auf `NOSUPERUSER NOBYPASSRLS` geändert. Eine geschützte Rolle wie `postgres` mit einem dieser Attribute stoppt den Start, und keine Migration läuft (siehe „Erforderlich: Datenbank“ weiter unten).

## Was das API-Protokoll beim Start zeigt

Lesen Sie das API-Protokoll nach jedem Start und nach jeder Änderung an `.env`:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
```

Der Filter behält die unten aufgeführten Zeilen und lässt die Details des Frameworks weg. Ohne ihn zeigt `docker compose -f infra/compose.onprem.yml logs api` alles. Auf [Kubernetes](installation-kubernetes.md) stehen die Zeilen der Migrationen (`[entrypoint] Migrations complete ...`) im Protokoll des Containers `migrate` (`kubectl -n kadratis logs deployment/kadratis-api -c migrate`), die übrigen Zeilen im Protokoll des Containers `api` (`-c api`).

**Reihenfolge.** Die Zeilen, die Kadratis selbst schreibt (`[entrypoint]`, `[VERSION]`, `[ENV]`, `[SECRETS]`, `[RATE-LIMIT]`, `[CORS]`, `[DB]`, `[on-prem]`, `[SECURITY]`, `[DATA-ACCESS]`, `[markdown]`), kommen zuerst. Die Zeilen des Frameworks (`Starting Nest application...`, E-Mail, geplante Jobs, `Nest application successfully started`) folgen. Die Zeile `[DB] pool budget` kommt zuletzt. Mit `API_WORKERS` über 1 nennen `[cluster]`-Zeilen die API-Prozesse, und die Zeilen des Frameworks erscheinen einmal pro Prozess. Beim Stoppen zeigen `[shutdown]`-Zeilen, wie die laufenden Anfragen geendet haben.

**Ein sauberer erster Start** des [Installationsbeispiels](installation-example.md#7-herunterladen-und-starten) zeigt diese Zeilen in dieser Reihenfolge (die erste `[SECRETS]`-Zeile ist hier gekürzt):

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

Der Block lässt die Migrationszeilen weg: Auf einer neuen Installation folgen auf `Running migrations...` einige hundert Zeilen, die mit `[Migration]` oder `[migration:` beginnen. Einige wenige beginnen stattdessen mit der Nummer ihrer Migration, zum Beispiel `[1854170000000] ...` oder `[migration 1854350000000] ...`. Sie dienen der Information. Auf einer neuen Datenbank melden einige davon Änderungen an mitgelieferten Referenzdaten oder nennen eine Mandanten-ID, die nicht Ihre ist: Kadratis führt einen Systemmandanten für Plattformfunktionen. Sie erfordern keine Maßnahme. `...` steht für das Präfix `[Nest]` mit Prozess-ID und Uhrzeit sowie für die Quelle in Klammern (zum Beispiel `LOG [NestApplication]`). Einige dieser Zeilen enden mit einer Dauer wie `+0ms`. Die letzte Zeile der gefilterten Ausgabe ist `[DB] pool budget ...`. Eine in eine Datei gespeicherte Protokollausgabe kann Farbcodes wie `[33m` enthalten.

Die Zeile `[DATA-ACCESS]` ist normal, solange niemand auf einen Teil der Daten begrenzt ist. Nach dem optionalen Schritt [Datenzugriff nach Bereich](installation.md#optional-data-scoped-access) lautet sie `data-scoped access available`. Eine Zeile `data-scoped access unavailable, missing: ...` bedeutet, dass der Schritt unvollständig ist: Führen Sie ihn erneut aus und starten Sie dann die API neu. Bis dahin werden begrenzte Personen abgewiesen.

Die Zahl der Migrationen ändert sich von Version zu Version. Bei späteren Starts lautet sie `0 executed` (oder die Zahl der neuen Migrationen nach einem Upgrade), und an die Stelle der vier `[on-prem]`-Zeilen zur Anlage tritt `Administrator account ... left unchanged`. Die E-Mail-Zeile hängt von Ihren Einstellungen ab: Mit einem E-Mail-Versandweg lautet sie `LOG [EmailService] Email transport selected: ...` statt der Warnung.

**Wichtige Zeilen.**

| Zeile | Bedeutung |
|------|---------|
| `[entrypoint] Migrations complete (N executed).` | Die Datenbank ist aktuell. N ist die Zahl der Migrationen, die bei diesem Start gelaufen sind. |
| `[VERSION] Kadratis <version>` | Zur Information. Die Version, die die API ausführt, dieselbe wie im Feld `version` von `/api/config/public`. |
| `[entrypoint] DB not ready (attempt N): ... Retrying in 2000ms...` | Die API kann die Datenbank nicht erreichen. Sie versucht es 30 Mal im Abstand von 2 Sekunden und stoppt dann mit `[entrypoint] DB not ready after 30 attempts: ...`. Prüfen Sie `DATABASE_URL`, die PostgreSQL-Regeln und `sslmode` (siehe [Erforderlich: Datenbank](#erforderlich-datenbank)). |
| `[entrypoint] DATABASE_URL resolves to ... PostgreSQL role ...`, dann `[entrypoint] No migration ran.` | Die Anwendungsrolle hat `SUPERUSER` oder `BYPASSRLS`, und Kadratis konnte sie nicht entfernen. Der Start wurde vor den Migrationen beendet. Folgen Sie der Meldung (siehe die Regeln zur Rolle in [Erforderlich: Datenbank](#erforderlich-datenbank)). |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...`, dann beendet sich die API mit Code `1` | Die Anwendungsrolle hat `SUPERUSER` oder `BYPASSRLS` (`\du` in `psql` listet die Attribute), und mit `SKIP_MIGRATIONS=true` hat nichts sie vor der API entfernt. Lassen Sie einen PostgreSQL-Superuser den `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS`-Befehl aus der Meldung ausführen, oder führen Sie den Migrationsschritt aus, der sie von einer Rolle mit `SUPERUSER` entfernt: Eine Rolle, die nur `BYPASSRLS` hat, kann es sich nicht selbst entziehen. Für `postgres` oder eine andere Cluster-Admin-Rolle verwenden Sie eine eigene Anwendungsrolle. |
| `[entrypoint] A migration failed, not retried: ...` | Die Zeilen danach geben die Erklärung von PostgreSQL, wenn es eine liefert (`[entrypoint] Detail: ...`, `[entrypoint] Hint: ...`), und die fehlgeschlagene SQL-Anweisung (`[entrypoint] Failed statement: ...`). Die ausstehenden Migrationen wurden zurückgerollt: Keine von ihnen ist angewendet. Beheben Sie die Ursache oder stellen Sie die vorherige Version bereit. |
| `[ENV] run mode: ...` | Wird immer ausgegeben. Zeigt den Modus, in dem die API läuft: `development`, `production` oder `unspecified`. |
| `[ENV] APP_ENV is not set: production rules apply to links, browser origins and platform administration. Set APP_ENV=production (or development on a workstation).` | Wird im nicht angegebenen Modus ausgegeben (die Meldung zeigt den Wert, wenn `APP_ENV` auf etwas anderes gesetzt ist). Setzen Sie `APP_ENV=production`, wenn Benutzer Kadratis über HTTPS erreichen. |
| `[CONFIG] APP_BASE_URL is not set: ...` | E-Mails zur Passwortzurücksetzung und Einladung, Benachrichtigungslinks und Anmelde-Weiterleitungen werden verweigert. Setzen Sie `APP_BASE_URL`. |
| `[CONFIG] APP_BASE_URL is not a valid http(s) address: ...` | Der Wert ist keine Webadresse. Schreiben Sie ihn mit `https://` oder `http://`. |
| `[SECRETS] token families: ...` und `[SECRETS] Access tokens must carry purpose="access" ...` | Zur Information. Sie nennen die Herkunft jedes Signaturschlüssels (nie seinen Wert). Nichts zu tun. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY=true)` | Zur Information. Zeigt, wie Kadratis die Client-Adresse ermittelt. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY not set, single-tenant default; ...)` | Eine Warnung. `RATE_LIMIT_TRUST_PROXY` ist nicht gesetzt. Setzen Sie es (siehe [Optional: Erweitert](#optional-erweitert)). |
| `[CORS] Configured N origin pattern(s)` | Zur Information. N ist die Zahl der Einträge in `CORS_ORIGINS`. |
| `[CORS] CORS_ORIGINS is not set: browsers are allowed only from APP_BASE_URL and from the address of each request. ...` | Setzen Sie `CORS_ORIGINS` auf die genaue Adresse, die Benutzer öffnen. |
| `[CORS] CORS_ORIGINS and APP_BASE_URL are not set: browsers are allowed from every origin. ...` | Setzen Sie beide. Dann sind nur die konfigurierten Adressen erlaubt. |
| `[CORS] CORS_ORIGINS entry ... is a pattern: it allows every address that matches it. ...` | Ersetzen Sie das Muster durch die genaue Adresse. |
| `[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement` | Zur Information. Die API verwendet die Anwendungsrolle. |
| `[on-prem] Default chart of accounts created`, `[on-prem] Created tenant '...'`, `[on-prem] Created administrator account ...`, `[on-prem] Created default subscription (On-Prem)` | Nur beim ersten Start. |
| `[on-prem] Administrator account ... left unchanged: the workspace has an active administrator` | Spätere Starts. Nichts zu tun. |
| `[on-prem] Restored ... as an enabled administrator: the workspace had no active administrator (password unchanged)` | Eine Warnung. Es war kein aktiver Administrator mehr vorhanden, daher hat Kadratis das Konto `ADMIN_EMAIL` wiederhergestellt. |
| `[SECURITY] JWT_SECRET is shorter than 32 characters. ...` | Setzen Sie einen längeren Zufallswert (`openssl rand -hex 32`) und erstellen Sie die API neu: Alle Benutzer melden sich erneut an, und offene Links zur Passwortzurücksetzung funktionieren nicht mehr. |
| `[SECURITY] JWT_SECRET is an example value from the documentation. ...` | Setzen Sie einen eigenen Zufallswert (`openssl rand -hex 32`) und erstellen Sie die API neu: Alle Benutzer melden sich erneut an, und offene Links zur Passwortzurücksetzung funktionieren nicht mehr. |
| `[SECURITY] The account of ADMIN_EMAIL still has the password from ADMIN_PASSWORD, which is an example value from the documentation or shorter than 12 characters. ...` | Ändern Sie das Passwort des Administrators in der Anwendung oder folgen Sie [Passwort zurücksetzen](operations.md#passwort-zurucksetzen). Die Zeile verschwindet, sobald das Passwort geändert ist. |
| `[markdown] Text processing workers ready` | Zur Information. Die API kann formatierte Texte (Beschreibungen, Kommentare) speichern. Lautet die Zeile stattdessen `the text processing workers could not start`, lehnt die API das Speichern formatierter Texte ab und versucht es alle paar Sekunden erneut: Die Zeilen davor nennen den Grund. |
| `LOG [EmailService] Email transport selected: smtp (<host>:<port>, secure=false)` | E-Mail ist aktiv, über das angezeigte SMTP-Relay. `secure=true` bedeutet implizites TLS (`SMTP_SECURE`). Mit Resend endet die Zeile mit `selected: resend`. Zum Testen siehe [E-Mail testen](#e-mail-testen). |
| `WARN [EmailService] No outbound email transport configured; email sending is disabled.` | Kein E-Mail-Versandweg ist gesetzt. Einladungen, Passwortzurücksetzung und Benachrichtigungen versenden nichts. Siehe [Optional: E-Mail über SMTP](#optional-e-mail-uber-smtp-nur-single-tenant-on-premise). |
| `[DB] pool budget: ...` | Zur Information. Eine Warnung `pool budget exceeded` bedeutet, dass `API_WORKERS` × `DB_POOL_MAX` für `max_connections` von PostgreSQL zu hoch ist. |

## Upgrade einer Installation aus der Zeit vor Version 26.10.1

Die erste offizielle Version, 26.10.1, ändert, wie Kadratis Links baut und welche Browser-Origins es akzeptiert. Prüfen Sie Ihre `.env`-Datei, bevor Sie eine ältere Installation aktualisieren:

1. Setzen Sie `APP_BASE_URL` auf die genaue Adresse, die Benutzer öffnen (Schema, Host und Port, wenn er nicht dem Standard entspricht). Sie ist die einzige Quelle der Links in E-Mails, Anmelde-Weiterleitungen und Exporten. Die Header der Anfrage ändern sie nicht mehr. Ohne sie funktionieren Passwortzurücksetzung, Einladung und Microsoft-Entra-Anmeldung nicht mehr, und geplante Erinnerungen werden übersprungen.
2. Tragen Sie genau diese Adresse in `CORS_ORIGINS` ein, anstelle jedes Musters. Wenn Ihr Proxy den Header `Host` nicht beibehält oder die Adresse einen Nicht-Standard-Port verwendet, ist die genaue Origin mit ihrem Port erforderlich.
3. Setzen Sie `APP_ENV=production` nur, wenn Benutzer Kadratis über HTTPS erreichen. Das Sitzungs-Cookie trägt dann immer das Attribut Secure, und die API startet nicht ohne `APP_BASE_URL` und `CORS_ORIGINS`.
4. Lesen Sie nach dem Upgrade die Zeilen `[ENV]`, `[CONFIG]` und `[CORS]` im API-Protokoll und beheben Sie jede Warnung.
5. Anfragen zur Sitzungsaktualisierung und Abmeldung von einer nicht erlaubten Adresse erhalten jetzt 403, und `PLATFORM_ADMIN_EMAILS=*` wird nur akzeptiert, wenn `APP_ENV` ein Entwicklungswert ist.

Weitere sichtbare Änderungen:

- Beginnt `APP_BASE_URL` mit `app.`, verwenden die Microsoft-Entra-Anmeldung und die Wissenslinks die Adresse genau wie konfiguriert.
- Ohne `CORS_ORIGINS` und ohne Anwendungsadresse und mit nicht gesetztem `APP_ENV` ändert sich nichts: Jede Origin bleibt erlaubt, und die API gibt eine Warnung aus.
- Ohne `CORS_ORIGINS`, aber mit einer Anwendungsadresse, sind außerhalb der Entwicklung nur die Anwendungsadresse und die Adresse der Anfrage erlaubt (vorher: jede Origin).
- Die Test-E-Mail des Wochenrückblicks liefert einen Fehler, wenn keine Anwendungsadresse konfiguriert ist.

## Erforderlich: Datenbank

| Variable | Beschreibung | Beispiel |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL-Verbindungszeichenfolge | `postgres://kanap:<password>@host.docker.internal:5432/kanap?sslmode=disable` |

**Anforderungen an die Datenbank:**

- PostgreSQL 16 oder höher (16 und 18 sind getestet)
- Erweiterungen: `citext`, `pgcrypto`, `uuid-ossp`, `pg_trgm`, `unaccent`. Auf PostgreSQL 16 sind alle fünf vertrauenswürdige Erweiterungen (trusted): Die Migrationen legen sie an, wenn die Anwendungsrolle Eigentümer der Datenbank ist oder dort das Recht `CREATE` hat. Andernfalls legen Sie sie vorab mit einer Rolle an, die dieses Recht hat. Ein verwalteter PostgreSQL-Dienst kann die Erweiterungen auflisten, die er erlaubt: Erlauben Sie zuerst diese fünf.
- Der Benutzer braucht die Rechte CREATE TABLE / ALTER TABLE für die Migrationen
- Empfohlen: eine eigene Datenbank
- `DATABASE_URL` muss eine dedizierte Anwendungsrolle verwenden
- Empfohlen: die Anwendungsrolle von Anfang an als `NOSUPERUSER NOBYPASSRLS` anlegen

**Einrichtung der Datenbank (Beispiel):**

```sql
-- 1. Create database and dedicated app role
--    (ALL PRIVILEGES includes CREATE: the migrations create the extensions)
CREATE DATABASE kanap;
CREATE USER kanap WITH PASSWORD '<password>' NOSUPERUSER NOBYPASSRLS;
GRANT ALL PRIVILEGES ON DATABASE kanap TO kanap;

-- 2. Connect to kanap database and grant schema permissions (for migrations)
\c kanap
GRANT ALL ON SCHEMA public TO kanap;
```

Bei jedem Start ändert Kadratis die Anwendungsrolle vor den Migrationen auf `NOSUPERUSER NOBYPASSRLS`, wenn sie eines dieser Attribute hat oder wieder erhalten hat. Zeigt `DATABASE_URL` auf eine geschützte Cluster-Admin-Rolle (`postgres`, ein Name, der mit `pg_` beginnt, oder die Rolle, die den Cluster angelegt hat) mit einem dieser Attribute, stoppt der Start vor den Migrationen, und Sie müssen auf eine dedizierte Anwendungsrolle wechseln. Lehnt PostgreSQL die Änderung ab, etwa bei einer `BYPASSRLS`-Rolle ohne Superuser-Recht, stoppt der Start ebenfalls vor den Migrationen. Das Log nennt dann den Befehl `ALTER ROLE "<role>" NOSUPERUSER NOBYPASSRLS`, den Sie als PostgreSQL-Superuser ausführen.

**Das Passwort in der URL.** Das Passwort ist Teil der URL. Ein Passwort, das `@ : / # ?` oder `%` enthält, macht die URL ungültig, wenn Sie diese Zeichen nicht prozentkodieren. Erzeugen Sie das Passwort stattdessen mit `openssl rand -hex 24`: Buchstaben und Ziffern brauchen keine Kodierung. Dasselbe gilt für jedes Geheimnis, das Sie in eine URL schreiben.

**Verschlüsselung der Verbindung (`sslmode`).** Das Ende der URL legt fest, wie die API mit PostgreSQL spricht:

| Wert | Verwenden Sie ihn, wenn |
|-------|-------------|
| `sslmode=disable` | PostgreSQL auf demselben Server wie Kadratis läuft (das Installationsbeispiel). Der Verkehr bleibt auf dem Server. |
| `sslmode=require` | PostgreSQL ein separater Server oder ein verwalteter Dienst ist, dessen Zertifikat von einer öffentlichen Zertifizierungsstelle stammt. Die API prüft das Zertifikat. |
| `sslmode=no-verify` | die Verbindung verschlüsselt sein soll, die API das Zertifikat aber nicht prüft. Für ein privates oder selbstsigniertes Zertifikat. |

`require` prüft das Zertifikat vollständig. Ein Server mit einem privaten oder selbstsignierten Zertifikat lässt den Start der API dann scheitern: Sie versucht es 30 Mal und stoppt. Hat die Zertifizierungsstelle Ihres Unternehmens dieses Zertifikat signiert, lassen Sie die API dieser Zertifizierungsstelle vertrauen (siehe [Zertifikate einer internen Zertifizierungsstelle](#optional-zertifikate-einer-internen-zertifizierungsstelle)) und behalten `require`. Andernfalls verwenden Sie `no-verify`. Ohne `sslmode` ist die Verbindung nicht verschlüsselt.

## Erforderlich: Speicher

| Variable | Beschreibung | Beispiel |
|----------|-------------|---------|
| `S3_ENDPOINT` | S3-kompatibler Endpunkt | `https://s3.amazonaws.com` |
| `S3_BUCKET` | Name des Buckets (muss existieren) | `kanap-files` |
| `S3_REGION` | Region | `us-east-1` |
| `AWS_ACCESS_KEY_ID` | Zugriffsschlüssel | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | Geheimer Schlüssel | `secret` |
| `S3_FORCE_PATH_STYLE` | `true` für RustFS, MinIO, Garage und die meisten selbst betriebenen Speicher; `false` für AWS S3 und Cloudflare R2 | `false` |

**Region.** Ohne `S3_REGION` verwendet Kadratis `nbg1`. Verwenden Sie `us-east-1` mit RustFS. Ein Anbieter kann seine eigene Region verlangen (die in seiner Konsole angezeigte). Bei Garage muss die Region der in seiner Konfiguration gesetzten entsprechen. Eine falsche Region führt zu Fehlern wie "Authorization header malformed".

**Anforderungen an den Bucket:**

- Legen Sie den Bucket vor dem Start von Kadratis an (er wird nicht automatisch angelegt). Ein fehlendes `S3_BUCKET` wird beim Start in einer `[CONFIG]`-Warnung genannt. Ein Bucket, der im Speicher nicht existiert, zeigt sich weiterhin beim ersten Hoch- oder Herunterladen.
- Kadratis ruft `PutObject`, `GetObject`, `HeadObject`, `DeleteObject` und `ListObjectsV2` auf, alles auf diesem einen Bucket. Es baut keine vorsignierten Links. Die passenden Berechtigungen sind `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` und `s3:ListBucket`.

**Verschlüsselung im Ruhezustand.** Kadratis bittet den Speicher, jeden Upload zu verschlüsseln (serverseitige Verschlüsselung `AES256`). Unterstützt ein Speicher das nicht, schreibt die API die Warnung `PutObject fallback used: provider rejected explicit SSE header; upload retried without SSE request header` und speichert die Datei wie gesendet. RustFS nimmt die Anfrage an, wenn `RUSTFS_SSE_S3_MASTER_KEY` gesetzt ist, was das [Installationsbeispiel](installation-example.md#5-objektspeicher-rustfs) tut. Bewahren Sie diesen Schlüssel mit der Sicherung Ihrer Konfiguration auf: Mit ihm verschlüsselte Dateien sind ohne ihn nicht lesbar.

Kadratis verwendet den S3-Client des AWS SDK v3; jeder Anbieter mit S3-kompatiblem Verhalten wird unterstützt.

**Kompatible Speicher:**

- RustFS (`S3_ENDPOINT=http://host.docker.internal:9000`, `S3_FORCE_PATH_STYLE=true`), im Installationsbeispiel verwendet
- AWS S3 (`S3_ENDPOINT=https://s3.amazonaws.com`, `S3_FORCE_PATH_STYLE=false`)
- Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`)
- Hetzner Object Storage (`https://<region>.your-objectstorage.com`)
- Garage (`S3_FORCE_PATH_STYLE=true`, Region wie in seiner Konfiguration gesetzt)
- Ein vorhandenes MinIO (`S3_FORCE_PATH_STYLE=true`). MinIO veröffentlicht keine neuen Downloads oder Images mehr, daher verwenden neue Installationen einen anderen Speicher. Eine Installation, die bereits MinIO betreibt, funktioniert weiterhin mit Kadratis, ohne Änderung.

## Optional: E-Mail über Resend

Sie können Resend auf der Seite [E-Mail](../email.md) (**Administration → Installation → E-Mail**) statt in der Datei einrichten. Sobald die Datei eine der beiden Variablen unten setzt, zeigt die Seite die Resend-Einstellungen gesperrt an, und die Datei wählt den Anbieter.

| Variable | Beschreibung | Beispiel |
|----------|-------------|---------|
| `RESEND_API_KEY` | Resend-API-Schlüssel | `re_xxxxx` |
| `RESEND_FROM_EMAIL` | Absenderadresse. Setzen Sie eine Adresse, in deren Namen Ihr Resend-Konto senden darf: Ohne sie wird von einer Kadratis-Adresse aus gesendet. | `Kadratis <noreply@company.com>` |

Ist Resend nicht konfiguriert, kann Kadratis in Single-Tenant-Bereitstellungen weiterhin über SMTP senden. Ist weder Resend noch SMTP konfiguriert, in der Datei oder auf der Seite E-Mail, sind die E-Mail-Funktionen deaktiviert, auch Benutzereinladungen und Passwortzurücksetzung. Die Ausweichlösung steht unter [Passwort zurücksetzen](operations.md#passwort-zurucksetzen).

## Optional: E-Mail über SMTP (nur Single-Tenant / On-Premise)

SMTP wird nur mit `DEPLOYMENT_MODE=single-tenant` unterstützt. Multi-Tenant- bzw. Cloud-Bereitstellungen verwenden weiterhin Resend.

Sie können den SMTP-Server auf der Seite [E-Mail](../email.md) (**Administration → Installation → E-Mail**) statt in der Datei einrichten, ohne Neustart. Sobald die Datei eine der Variablen unten setzt, zeigt die Seite den ganzen SMTP-Server gesperrt an, und die Datei wählt den Anbieter. Ein auf der Seite eingegebenes Passwort braucht `SETTINGS_ENCRYPTION_SECRET` (siehe [Optional: KI-Funktionen](#optional-ki-funktionen)).

| Variable        | Beschreibung                         | Beispiel                      |
| --------------- | ------------------------------------ | ----------------------------- |
| `SMTP_HOST`     | Hostname des SMTP-Servers            | `smtp.company.com`            |
| `SMTP_PORT`     | SMTP-Port                            | `587`                         |
| `SMTP_USER`     | SMTP-Benutzername                    | `kanap`                       |
| `SMTP_PASSWORD` | SMTP-Passwort                        | `secret`                      |
| `SMTP_FROM`     | Absenderadresse                      | `Kadratis <noreply@company.com>` |
| `SMTP_SECURE`   | `true` für implizites TLS (465), `false` für STARTTLS bzw. eine unverschlüsselte Verbindung (587/25) | `false` |

Hinweise:

- `SMTP_HOST` und `SMTP_FROM` sind beide erforderlich. Mit nur einem davon bleibt SMTP aus.
- `SMTP_USER` und `SMTP_PASSWORD` gehören zusammen: Setzen Sie beide, oder lassen Sie beide leer für Relays, die dem Quellhost bzw. der Quell-IP vertrauen. Ist nur eines gesetzt, startet die API nicht.
- Ist `SMTP_SECURE` nicht gesetzt, verwendet Kadratis `true` für Port `465` und sonst `false`.
- Konfiguriert die Datei im Single-Tenant-Modus sowohl SMTP als auch Resend, hat SMTP Vorrang. Auf der Seite E-Mail wählt **Senden über**.
- `SMTP_FROM` sollte eine Adresse sein, in deren Namen Ihr SMTP-Server senden darf.
- Ein Relay auf dem Kadratis-Server selbst: Setzen Sie `SMTP_HOST=host.docker.internal`, so erreicht der API-Container den Server. Das Relay muss auf der Docker-Bridge-Adresse lauschen (standardmäßig `172.17.0.1`). Ein auf dem Server installiertes Relay braucht außerdem eine Firewall-Regel, die seinen Port aus den Docker-Netzwerken erlaubt (siehe den Befehl unten). Ein Relay, das als Docker-Container mit veröffentlichtem Port läuft, braucht keine.
- Die Adresse `172.17.0.1` existiert erst, wenn Docker läuft. Ein auf dem Server installiertes Relay, das auf ihr lauscht, muss nach Docker starten, wie der Speicher im [Installationsbeispiel](installation-example.md#5-objektspeicher-rustfs). Legen Sie mit systemd die Datei `/etc/systemd/system/<relay service>.service.d/override.conf` an (mit dem Namen des Relay-Dienstes anstelle von `<relay service>`), mit zwei Zeilen, `[Unit]` und dann `After=docker.service`, und führen Sie `sudo systemctl daemon-reload` aus.
- Ein Relay, dessen TLS-Zertifikat von der Zertifizierungsstelle Ihres Unternehmens stammt, braucht diese Zertifizierungsstelle: siehe [Zertifikate einer internen Zertifizierungsstelle](#optional-zertifikate-einer-internen-zertifizierungsstelle).
- Werden E-Mails außerhalb Ihres Netzwerks versendet, richten Sie über Ihren Mail-Administrator oder Anbieter SPF, DKIM und DMARC für die Absenderdomain ein.

**Gängige SMTP-Profile**

Internes Relay ohne Authentifizierung:

```env
SMTP_HOST=mail.company.local
SMTP_PORT=25
SMTP_SECURE=false
SMTP_FROM=Kadratis <noreply@company.com>
```

Authentifiziertes Relay oder Anbieter:

```env
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

SMTP-Versand über Microsoft 365:

```env
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Verwenden Sie das Microsoft-365-Profil nur, wenn SMTP AUTH für das Postfach und den Mandanten erlaubt ist.

**Ein Relay auf dem Kadratis-Server.** Erlauben Sie dem API-Container, es zu erreichen. Tragen Sie in der ersten Zeile den Port Ihres Relays ein:

```bash
SMTP_PORT=25   # der SMTP_PORT aus .env
sudo ufw allow from 172.16.0.0/12 to any port "$SMTP_PORT" proto tcp
```

Diese Regel gilt für ein auf dem Server installiertes Relay. Ein Relay, das in einem Docker-Container mit veröffentlichtem Port läuft, braucht keine Regel: Docker veröffentlicht seine Ports an `ufw` vorbei.

### E-Mail testen

Erstellen Sie nach einer Änderung der E-Mail-Variablen der Datei die API neu (`docker compose -f infra/compose.onprem.yml up -d api`). Das API-Protokoll zeigt dann `Email transport selected` (siehe [Was das API-Protokoll beim Start zeigt](#was-das-api-protokoll-beim-start-zeigt)). Eine Änderung auf der Seite E-Mail gilt sofort.

Um eine Testnachricht zu senden, öffnen Sie **Administration → Installation → E-Mail** und wählen **Testen** auf der Karte Ihres Anbieters. Kadratis sendet eine Nachricht an Ihre eigene Anmeldeadresse, mit den Werten der Karte, und nennt auf der Karte den Grund eines Fehlschlags. Siehe [Testen](../email.md#testen).

Schlägt der Versand einer Einladung oder einer Passwortzurücksetzung fehl, kommt die Nachricht nicht an, und das API-Protokoll enthält eine `ERROR`-Zeile mit dem Grund. Bei einem Relay, dessen Zertifikat die API nicht vertraut, lautet der Grund `unable to verify the first certificate` (oder `self-signed certificate`) und der Code `ESOCKET`. Die API vertraut der Zertifizierungsstelle nicht, die das Zertifikat des Relays signiert hat: siehe [Zertifikate einer internen Zertifizierungsstelle](#optional-zertifikate-einer-internen-zertifizierungsstelle). Die Zertifizierungsstelle auf dem Server selbst zu installieren, ändert am Container nichts.

## Optional: Zertifikate einer internen Zertifizierungsstelle

Die API prüft das Zertifikat jedes Servers, den sie über TLS erreicht. Ihr SMTP-Relay, ein PostgreSQL-Server mit `sslmode=require` oder ein S3-Speicher über HTTPS kann ein Zertifikat verwenden, das die eigene Zertifizierungsstelle Ihres Unternehmens signiert hat. Die API lehnt die Verbindung dann ab, bis sie dieser Zertifizierungsstelle vertraut. Geben Sie ihr das Zertifikat der Zertifizierungsstelle als PEM-Datei:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

- Die Datei enthält die Stammzertifizierungsstelle, gefolgt von den Zwischenzertifizierungsstellen, wenn Ihre Server diese nicht mitsenden. Legen Sie nur Zertifikate hinein, keinen privaten Schlüssel.
- Der Modus `644` lässt die API die Datei lesen. Das Zertifikat einer Zertifizierungsstelle ist öffentlich.
- Git ignoriert die Dateien in `infra/certs/`, ein Upgrade lässt sie also an Ort und Stelle.
- Ihre Zertifizierungsstelle kommt zu den öffentlichen hinzu: Verbindungen zu öffentlichen Diensten funktionieren weiterhin.

Prüfen Sie, dass die API die Datei liest:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'require("tls").createSecureContext()' </dev/null
```

Der Befehl gibt nichts aus, wenn alles in Ordnung ist. Eine Zeile, die mit `Warning: Ignoring extra certs from` beginnt, bedeutet, dass die API die Datei nicht lesen kann: Prüfen Sie den Pfad in `.env`, den Dateinamen und den Modus. Das API-Protokoll zeigt dieselbe Zeile nach seiner ersten TLS-Verbindung.

## Optional: Entra SSO

Siehe den eigenen Leitfaden: [Microsoft Entra SSO](sso-entra.md).

Er behandelt die App-Registrierung, die delegierten und die Anwendungsberechtigungen sowie die tägliche Verzeichnissynchronisierung, die Benutzerattribute aktualisiert und aus dem Verzeichnis entfernte Konten deaktiviert. Die Variablen sind `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` und `ENTRA_REDIRECT_URI`; alle vier sind nötig. Sie lassen sich auch unter **Administration → Authentifizierung** eingeben, und die Datei hat Vorrang vor der Seite. Legt die Datei einige davon fest, aber nicht alle, nennt die API die fehlenden in einer `[CONFIG]`-Warnung beim Start. Ohne `ENTRA_REDIRECT_URI` ist der Umleitungs-URI `APP_BASE_URL`, gefolgt von `/api/auth/entra/callback`. Die API braucht ausgehenden Zugriff auf `login.microsoftonline.com` und `graph.microsoft.com`.

## Optional: OpenID Connect-SSO

Siehe den eigenen Leitfaden: [OpenID Connect-SSO](sso-openid-connect.md).

Personen melden sich mit Ihrem eigenen OpenID Connect-Server an, zum Beispiel Keycloak. Alles wird unter **Administration → Authentifizierung** eingestellt: Eine eigene Variable gibt es dafür nicht. Die Installation braucht drei Dinge:

- `APP_BASE_URL`, woraus die Rückkehradresse gebildet wird.
- `SETTINGS_ENCRYPTION_SECRET`, das das Client-Geheimnis verschlüsselt. Erzeugen Sie es mit `openssl rand -hex 32`.
- Ausgehenden Zugriff der API auf Ihren Server über HTTPS. Signiert eine interne Zertifizierungsstelle sein Zertifikat, fügen Sie diese Stelle hinzu, wie unter [Zertifikate einer internen Zertifizierungsstelle](#optional-zertifikate-einer-internen-zertifizierungsstelle) beschrieben.

## Optional: KI-Funktionen

Alle KI-Funktionen sind auf einer On-Premise-Installation standardmäßig ausgeschaltet. Drei Schalter schalten sie ein, und ein Geheimnis erlaubt Kadratis, die Schlüssel Ihres KI-Anbieters zu speichern.

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `AI_CHAT_ENABLED` | Schaltet den [Kad-Chat-Assistenten](../ai-assistant.md) für die Installation ein. | `false` |
| `AI_MCP_ENABLED` | Schaltet den MCP-Server ein: API-Schlüssel und Verbindungen ohne Schlüssel. Siehe [KI-Assistenten über MCP verbinden](#connecting-ai-assistants-over-mcp). | `false` |
| `AI_SETTINGS_ENABLED` | Öffnet **Administration → Künstliche Intelligenz** (KI-Modelle, Kad-Einstellungen) und die [Agenten](../agents-overview.md) für Administratoren. Ohne diesen Schalter kann niemand einen Anbieter einrichten. | `false` |
| `SETTINGS_ENCRYPTION_SECRET` | Geheimnis, das die Anbieterschlüssel, Verbindungstokens, das SMTP-Passwort und den Resend-Schlüssel verschlüsselt, die Sie in Kadratis eingeben. Erzeugen Sie es mit `openssl rand -hex 32`. Sein früherer Name, `AI_SETTINGS_ENCRYPTION_SECRET`, funktioniert weiterhin. | *nicht gesetzt* |

Hinweise:

- Ohne `SETTINGS_ENCRYPTION_SECRET` verweigert Kadratis das Speichern eines Anbieterschlüssels ("AI secret storage is not configured on this instance"), eines SMTP-Passworts oder eines Resend-Schlüssels. Wenn bereits Schlüssel gespeichert sind, meldet die API dies in ihrem Protokoll beim Start.
- Eine spätere Änderung von `SETTINGS_ENCRYPTION_SECRET` macht die gespeicherten Schlüssel unlesbar. Sichern Sie es zusammen mit `.env`, und geben Sie die Schlüssel erneut ein, wenn Sie es verlieren.
- Wenn Ihre `.env` noch `AI_SETTINGS_ENCRYPTION_SECRET` verwendet, behalten Sie die Variable, oder benennen Sie sie mit demselben Wert um. Die API startet nicht, wenn beide Namen mit unterschiedlichen Werten gesetzt sind.
- Eine On-Premise-Installation enthält kein Modell: Sie fügen Ihren eigenen Anbieter oder Modellserver unter **Administration → Künstliche Intelligenz → KI-Modelle** hinzu. Siehe [KI-Modelle](../ai-models.md) und [Kad-Einstellungen](../ai-settings.md). Dort hat außerdem jeder Mandant seine eigenen Schalter.
- Die API braucht ausgehenden Zugriff auf den gewählten Anbieter (siehe [Firewall-Regeln](#firewall-regeln)).

### KI-Assistenten über MCP verbinden { #connecting-ai-assistants-over-mcp }

Mit `AI_MCP_ENABLED=true` lesen KI-Assistenten die Daten von Kadratis über seinen MCP-Server unter `https://<your-name>/api/ai/mcp`. Jeder Mandant schaltet MCP außerdem unter **Administration → Künstliche Intelligenz → Kad** ein. Benutzer verbinden sich auf eine von zwei Arten, verglichen unter [Verbindung oder API-Schlüssel](../ai-settings.md#connection-or-api-key):

- **API-Schlüssel**: Ein Administrator erstellt einen Schlüssel in Kadratis, und der Benutzer fügt ihn in den Client ein (Claude Code, Cursor, Skripte). Dafür genügt ein Client, der den Server erreicht, über HTTPS oder innerhalb Ihres Netzes auch über einfaches HTTP.
- **Verbindung (OAuth)**: Claude, Claude Desktop, Claude Code, ChatGPT oder Grok meldet sich ohne Schlüssel mit dem Konto des Benutzers bei Kadratis an. Dafür braucht es die folgende Einrichtung.

**Reverse Proxy.** Die Discovery für Verbindungen stellt die API unter `/.well-known/oauth-` bereit. Das nginx-Beispiel in der [Installationsanleitung](installation.md#reverse-proxy-example-nginx) leitet sie an die API weiter:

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

`proxy_pass` hat keinen abschließenden Schrägstrich: Der Pfad erreicht die API unverändert. Halten Sie das Präfix exakt, damit andere `/.well-known/`-Adressen (Zertifikatserneuerung, `security.txt`) bleiben, wo sie sind. Wenden Sie bei einem anderen Proxy dieselbe Regel an, behalten Sie den Header `Host` bei und reichen Sie den Header `WWW-Authenticate` der Antworten der API unverändert durch: Er teilt dem Client mit, wo er sich anmelden muss.

**Für jede Verbindung:**

- **HTTPS** mit einem Zertifikat, dem der Client vertraut. Der Anmeldeaustausch braucht es, auch für Claude Code.
- **Ausgehendes HTTPS vom Server zum Host der Anwendung.** Wenn ein Benutzer eine Anwendung verbindet, liest die API die öffentliche Beschreibung der Anwendung unter der Adresse, die die Anwendung angibt: `claude.ai` für Claude, Claude Desktop und Claude Code, `chatgpt.com` für ChatGPT, `grok.com` für Grok.

**Zusätzlich für Claude, Claude Desktop, ChatGPT und Grok.** Diese Anwendungen rufen Kadratis von den Servern ihres Anbieters aus auf:

- Die Kadratis-Adresse wird im öffentlichen DNS zu einer IPv4-Adresse aufgelöst (ein `A`-Eintrag).
- Der Server nimmt HTTPS von den Servern des Anbieters an. Für Claude sind das die Adressen von Anthropic, `160.79.104.0/21`. Für ChatGPT und Grok prüfen Sie die aktuellen Adressen bei OpenAI oder xAI, oder nehmen Sie HTTPS aus dem Internet an.
- Die Adresse, die Benutzer eingeben, antwortet direkt, ohne Weiterleitung auf einen anderen Host: Bei einer Weiterleitung verwirft Claude die Anmeldedaten.
- Keine Prüfung durch eine Web Application Firewall und keine Bot-Erkennung auf `/.well-known/oauth-*`, `/api/oauth/*` und `/api/ai/mcp`.

Eine Instanz, die nur aus Ihrem internen Netz erreichbar ist, kann nicht von Claude, Claude Desktop, ChatGPT oder Grok aus verbunden werden.

Damit die Benutzer nichts abtippen müssen, teilen Sie einen Link, der den Dialog **Add custom connector** von Claude bereits ausgefüllt öffnet. Setzen Sie Ihre eigene Serveradresse URL-kodiert an das Ende (`:` wird zu `%3A`, `/` wird zu `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.company.com%2Fapi%2Fai%2Fmcp
```

Jeder Benutzer öffnet ihn, bestätigt und meldet sich dann bei Kadratis an, wie unter [Einen MCP-Client verbinden](../ai-settings.md#connecting-an-mcp-client) beschrieben.

**Ohne Erreichbarkeit aus dem Internet** funktionieren weiterhin zwei Wege:

- API-Schlüssel, von jedem Client aus, der den Server erreicht.
- Claude Code über OAuth, wenn der Computer des Benutzers den Server über HTTPS erreicht und der Server `claude.ai` über HTTPS erreicht. Die Anmeldung kehrt zum eigenen Computer des Benutzers zurück.

## Optional: Schwachstellen { #optional-vulnerabilities }

Die Seite [Schwachstellen](../vulnerabilities.md), ihre E-Mail-Benachrichtigungen, die Schwachstellenzähler der Technologien, Assets und Anwendungen, die Dashboard-Kachel **Schwachstellen im Bestand** und die Antworten von Kad zu Schwachstellen sind On-Premise standardmäßig aus. Eingeschaltet liest Kadratis alle 6 Stunden drei Quellen: die von der NVD (der US-amerikanischen National Vulnerability Database) veröffentlichten Schwachstellen, für die CPE-Produkte, die Ihre Technologien nennen, die CVE.org-Liste, in der die Hersteller die Einträge ihrer eigenen Produkte schreiben, und die von Herstellern angekündigten Korrekturen, eine öffentliche, von Kadratis signierte Datei, die nur einige Produkte abdeckt. Derselbe Schalter liest die Ausnutzungssignale: den CISA-Katalog bekannter ausgenutzter Schwachstellen, die europäische Schwachstellendatenbank der ENISA (europäischer Katalog und EUVD-Kennungen) und die täglichen EPSS-Werte.

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `VULNERABILITY_FEED_ENABLED` | Schaltet die Schwachstellen ein. | `false` On-Premise |
| `NVD_API_BASE_URL` | Adresse eines Spiegels der CVE API 2.0 der NVD, wenn der Server die NVD nicht erreicht. | `https://services.nvd.nist.gov/rest/json/cves/2.0` |
| `NVD_API_KEY` | Optionaler Schlüssel, der die Rate von 5 auf 50 Anfragen pro 30 Sekunden anhebt, sodass das erste Einlesen schneller fertig ist. Beantragen Sie ihn kostenlos auf der [Website der NVD](https://nvd.nist.gov/developers/request-an-api-key). | *nicht gesetzt* |
| `KEV_FEED_URL` | Adresse eines Spiegels des CISA-Katalogs bekannter ausgenutzter Schwachstellen. Standard ist der GitHub-Spiegel der CISA, weil `www.cisa.gov` Adressen von Rechenzentren abweist. | `https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json` |
| `EPSS_FEED_URL` | Adresse eines Spiegels der täglichen EPSS-Werte. EPSS ist bei [FIRST](https://www.first.org/epss) beschrieben. | `https://epss.empiricalsecurity.com/epss_scores-current.csv.gz` |
| `EUVD_BASE_URL` | Adresse eines Spiegels der europäischen Schwachstellendatenbank der ENISA (europäischer Katalog und EUVD-Zuordnung). | `https://euvdservices.enisa.europa.eu` |
| `LINUX_PACKAGES_FEED_ENABLED` | Schaltet nur die Korrekturen der Pakete der Linux-Distributionen aus (`false`), während die anderen Quellen weiterlaufen. | Der Wert von `VULNERABILITY_FEED_ENABLED` |
| `LINUX_PACKAGES_FEED_URL` | Ein Spiegel der Hinweise und Paketlisten der Linux-Distributionen: eine http(s)-Adresse oder der absolute Pfad eines Ordners, der im Container `api` eingebunden ist. Siehe [Linux-Pakete von einem Spiegel](#linux-packages-mirror). | *nicht gesetzt* |
| `KADRATIS_FEED_ENABLED` | Schaltet nur die von Herstellern angekündigten Korrekturen aus (`false`), während die anderen Quellen weiterlaufen. | Der Wert von `VULNERABILITY_FEED_ENABLED` |
| `KADRATIS_FEED_URL` | Adresse eines Spiegels der Kadratis-Hinweise: der Ordner, der `feed.json.gz` und `feed.json.gz.sig` unverändert bereitstellt, ohne den Header `Content-Encoding`. | `https://raw.githubusercontent.com/kanap-hq/kadratis-advisories/main/feed` |
| `CVE_LIST_FEED_ENABLED` | Schaltet nur die CVE.org-Liste aus (`false`), während die anderen Quellen weiterlaufen. | Der Wert von `VULNERABILITY_FEED_ENABLED` |
| `CVE_LIST_EXPORT_URL` | Ein Spiegel der CVE.org-Liste: eine http(s)-Adresse oder der absolute Pfad einer Datei, die im Container `api` eingebunden ist. Er bezeichnet das Zip des vollständigen Exports von cvelistV5: die Datei `*_all_CVEs_at_midnight.zip.zip` der GitHub-Releases oder das Zip, das sie enthält. Kadratis liest die ganze Datei bei jeder Änderung neu, ohne die täglichen Änderungen dazwischen. | *nicht gesetzt* |
| `CVE_LIST_RELEASES_URL` | Adresse der GitHub-Releases-API der CVE.org-Liste. Nur hinter einem Proxy ändern, der sie umschreibt. | `https://api.github.com/repos/CVEProject/cvelistV5/releases` |
| `CVE_LIST_DOWNLOAD_URL` | Adresse, von der die Release-Dateien geladen werden. Nur hinter einem Proxy ändern, der sie umschreibt. | `https://github.com/CVEProject/cvelistV5/releases/download` |

Hinweise:

- Die API braucht ausgehenden HTTPS-Zugriff, Port 443, auf `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com` und `euvdservices.enisa.europa.eu`, oder auf Ihre Spiegel (siehe [Firewall-Regeln](#firewall-regeln)).
- Für Linux-Server, deren Inventar ihre Pakete aufführt, und für die Container der Anwendungen liest die API auch die Hinweise ihrer Distributionen: ausgehender HTTPS-Zugriff, Port 443, auf `security-metadata.canonical.com` und `archive.ubuntu.com` (Ubuntu), `osv-vulnerabilities.storage.googleapis.com` (Debian, Red Hat, AlmaLinux, SUSE, Alpine), `deb.debian.org` (Debian) und `dl-cdn.alpinelinux.org` (Alpine). Ohne sie und ohne [Spiegel](#linux-packages-mirror) werden die Pakete nicht untersucht, und der Datensatz jedes Servers oder jeder Anwendung sagt es.
- Das Lesen der Hinweise von Ubuntu braucht weniger als eine Minute am Tag Arbeitsspeicher: etwa 150 MB mehr in der API und 65 MB für das Programm `unxz`, das sie im selben Container ausführt.
- Eine Adresse, die die Hinweise oder die Paketlisten auf einen anderen Host umleitet, wird abgelehnt: `LINUX_PACKAGES_FEED_URL` nennt die endgültige Adresse eines Spiegels. Eine Adresse mit Benutzername und Passwort (`https://user:password@…`) wird ebenfalls abgelehnt, und die API meldet es beim Start.
- Ohne Spiegel kommt die CVE.org-Liste aus den GitHub-Releases: beim ersten Lesen der vollständige Export (etwa 640 MB, in etwa einer Minute gelesen), danach die täglichen Änderungen, 0,5 bis 13 MB pro Tag. Die API braucht ausgehenden HTTPS-Zugriff, Port 443, auf `api.github.com`, `github.com` und `release-assets.githubusercontent.com`.
- Die CVE.org-Liste belegt etwa 700 MB zusätzlich in der Datenbank. Während des ersten Lesens braucht der Container `api` etwa 1,4 GB temporären Speicherplatz.
- Ein Server ohne Netzzugang liest die Liste aus einer Datei: Tragen Sie ihren Pfad in `CVE_LIST_EXPORT_URL` ein und legen Sie dort so oft Sie möchten einen neuen Export ab. Die Daten sind so aktuell wie die zuletzt abgelegte Datei, und Kadratis zeigt das Datum dieser Datei als Datum des Lesens an.
- Eine leere Spiegeladresse behält die Standardadresse. Eine Quelle, die der Server nicht erreicht, lässt ihre Spalten unverändert und wird in der Zusammenfassung der Aufgabe genannt. Die anderen Quellen laufen weiter.
- Die E-Mail-Benachrichtigungen setzen außerdem einen eingerichteten E-Mail-Versand voraus (Resend oder SMTP).
- `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED` und `NVD_API_KEY` lassen sich auch auf der Seite [Externe Datenquellen](../external-feeds.md) festlegen, die sie sofort anwendet. Ein in dieser Datei festgelegter Wert hat Vorrang und wird dort gesperrt angezeigt.
- Starten Sie die API nach einer Änderung dieser Werte in der Datei neu.

### Linux-Pakete von einem Spiegel { #linux-packages-mirror }

`LINUX_PACKAGES_FEED_URL` nennt einen Webserver oder einen Ordner, der die folgenden Dateien enthält, jede unter ihrem Host und ihrem Pfad. Kopieren Sie nur die Dateien der Distributionen und Versionen, die Ihre Server und Container nutzen.

| Distribution | Dateien |
|--------------|-------|
| Ubuntu | `security-metadata.canonical.com/osv/osv-all.tar.xz`, einmal für alle Versionen |
| Jede Version von Ubuntu | `archive.ubuntu.com/ubuntu/dists/<name>/<part>/binary-amd64/Packages.xz`, acht Dateien: `<name>` ist die Version (`noble` für 24.04), dann dieselbe mit `-updates` (`noble-updates`), und `<part>` ist `main`, `universe`, `restricted` und `multiverse` |
| Debian | `osv-vulnerabilities.storage.googleapis.com/Debian/all.zip`, einmal für alle Versionen |
| Jede Version von Debian | `deb.debian.org/debian/dists/<name>/main/binary-amd64/Packages.xz` und `deb.debian.org/debian-security/dists/<name>-security/main/binary-amd64/Packages.xz` (`bookworm` für 12) |
| Red Hat | `osv-vulnerabilities.storage.googleapis.com/Red Hat/all.zip` |
| AlmaLinux | `osv-vulnerabilities.storage.googleapis.com/AlmaLinux/all.zip` |
| SUSE | `osv-vulnerabilities.storage.googleapis.com/SUSE/all.zip`, einmal für alle Versionen |
| Alpine | `osv-vulnerabilities.storage.googleapis.com/Alpine/all.zip`, einmal für alle Versionen |
| Jede Version von Alpine | `dl-cdn.alpinelinux.org/alpine/v<version>/main/x86_64/APKINDEX.tar.gz` und dieselbe mit `community` (`v3.22` für 3.22) |

Auf einem Computer mit Internetzugang legt `wget -x -N` die Dateien in dieser Struktur ab und lädt nur die geänderten erneut herunter:

```bash
wget -x -N https://osv-vulnerabilities.storage.googleapis.com/Debian/all.zip \
  https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz \
  https://deb.debian.org/debian-security/dists/bookworm-security/main/binary-amd64/Packages.xz
```

Eine Webadresse wird einmal am Tag abgefragt. Die Dateien eines Ordners werden nach einer Änderung bei der nächsten Ausführung der Aufgabe `vulnerability-feed` gelesen, und die Daten sind so aktuell wie die zuletzt kopierten Dateien. Eine fehlende Datei wird auf der Seite [Externe Datenquellen](../external-feeds.md) genannt.

Kadratis zeigt das Datum der kopierten Hinweise (`Last-Modified` auf einem Webserver, das Änderungsdatum in einem Ordner) als Datum des Lesens an und warnt, wenn es mehr als 14 Tage zurückliegt. `wget -N` behält das Datum des Herausgebers bei, und manche Distributionen, etwa AlmaLinux und Alpine, veröffentlichen mitunter mehrere Tage nichts. Bei einer Kopie der CVE.org-Liste, die täglich veröffentlicht wird, kommt die Warnung nach drei Tagen.

## Optional: Technologiekatalog { #optional-technology-catalog }

Aus dem Katalog übernommene Technologien folgen seinen neuen Versionen, Supportende-Daten und CPE-Kennungen (siehe [Versionen aus dem Katalog](../technologies.md#versionen-aus-dem-katalog)). On-Premise bringt standardmäßig jede Kadratis-Version ihren eigenen Katalog mit: Die übernommenen Technologien erhalten beim ersten Start dieser Version, was er hinzufügt. Schalten Sie die tägliche Prüfung ein, um den Herstellern zwischen zwei Kadratis-Versionen zu folgen.

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `TECHNOLOGY_CATALOG_SYNC_ENABLED` | Liest täglich auf endoflife.date die Versionen und Supportende-Daten der Katalogprodukte, aus denen Ihre Technologien stammen. | `false` On-Premise |
| `ENDOFLIFE_API_BASE_URL` | Adresse eines Spiegels der API v1 von endoflife.date, wenn der Server endoflife.date nicht erreicht. | `https://endoflife.date/api/v1` |

Hinweise:

- Die API braucht ausgehenden HTTPS-Zugriff auf `endoflife.date` oder auf Ihren Spiegel (siehe [Firewall-Regeln](#firewall-regeln)).
- Die tägliche Prüfung liest nur endoflife.date. Die Produkte, deren Daten Kadratis auf den Seiten der Hersteller erhebt, werden mit jeder Kadratis-Version aktualisiert.
- Beide Modi laufen über die geplante Aufgabe **technology-catalog** (täglich und beim Start). Solange diese Aufgabe in den geplanten Aufgaben deaktiviert ist, wird nichts aktualisiert.
- Ein in Kadratis geänderter Wert oder eine dort gelöschte Version wird nie überschrieben oder wiederhergestellt.
- `TECHNOLOGY_CATALOG_SYNC_ENABLED` lässt sich auch auf der Seite [Externe Datenquellen](../external-feeds.md) festlegen, die ihn sofort anwendet. Ein in dieser Datei festgelegter Wert hat Vorrang und wird dort gesperrt angezeigt.
- Starten Sie die API nach einer Änderung dieser Werte in der Datei neu.

## Optional: Excel-Importe { #optional-excel-imports }

Jeder Datenimport liest eine Excel-Arbeitsmappe (`.xlsx`) ebenso wie eine CSV-Datei: die Stammdatenlisten, die IT- und Portfolio-Register, die Budgetdatei, die Verknüpfungsdateien der Technologien, den Datenzugriff und den Kontenplan. Kadratis liest das erste Blatt einer Arbeitsmappe auf dem Server, mit denselben Spalten und Prüfungen wie bei einer CSV-Datei. Siehe [CSV- und Excel-Dateien](../csv-files.md).

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `IMPORT_XLSX` | Erlaubt den Importen, Excel-Arbeitsmappen zu lesen. Setzen Sie `false`, um nur CSV-Dateien anzunehmen. | `true` |

Mit `IMPORT_XLSX=false` heißen die Import-Schaltflächen **CSV importieren**, die Importdialoge bieten nur CSV-Dateien an, und eine Arbeitsmappe wird mit einer Meldung abgelehnt, die erklärt, wie man sie als CSV speichert. Excel-Exporte und Importvorlagen bleiben unverändert. Starten Sie die API nach einer Änderung des Werts neu.

## Optional: Erweitert

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `RATE_LIMIT_TRUST_PROXY` | Wie Kadratis die Client-Adresse für seine Anmelde- und Anfragelimits ermittelt. `true`: Ein Reverse Proxy steht vor Kadratis und fügt die Client-Adresse zu `X-Forwarded-For` hinzu (das nginx dieses Leitfadens). `false`: Nichts steht davor, die Adresse der Verbindung wird verwendet. `1` bis `3`: so viele solcher Proxys hintereinander. Der Web-Container von Kadratis zählt nicht mit. | Nicht gesetzt bedeutet bei Single-Tenant ein vertrauenswürdiger Proxy, mit einer `[RATE-LIMIT]`-Warnung bei jedem Start. Setzen Sie den Wert ausdrücklich. |
| `RATE_LIMIT_ENABLED` | Schalter für die Anfragebegrenzung auf Anwendungsebene | `true` |
| `JWT_ACCESS_TOKEN_TTL` | Lebensdauer des Zugriffstokens: eine Zahl gefolgt von `s`, `m`, `h` oder `d`. Bei einem anderen Format bleibt der Standardwert (15 Minuten), und die API nennt den Wert in einer `[CONFIG]`-Warnung beim Start. | `15m` |
| `JWT_REFRESH_TOKEN_TTL` | Inaktivität bis zur Abmeldung (die Lebensdauer des Aktualisierungstokens), gleiches Format. Sie kann stattdessen auf der Seite [Sicherheit](../security.md) festgelegt werden; ein Wert hier sperrt sie dort. Ein anderes Format, `0` oder ein negativer Wert wird ignoriert, mit einer `[CONFIG]`-Warnung beim Start: Es gilt der auf der Seite festgelegte Wert oder der Standardwert (4 Stunden). | `4h` |
| `PASSWORD_RESET_TTL` | Gültigkeitsdauer eines Links zur Passwortzurücksetzung: eine Zahl von Sekunden oder eine Dauer wie `30m` oder `2h`. Sie kann stattdessen auf der Seite [Sicherheit](../security.md) festgelegt werden; ein Wert hier sperrt sie dort. Ein anderer Wert, `0` oder ein negativer Wert wird ignoriert, mit einer `[CONFIG]`-Warnung beim Start: Es gilt der auf der Seite festgelegte Wert oder der Standardwert (1 Stunde). | `1h` |
| `INVITE_LINK_TTL` | Gültigkeitsdauer des Links zum Festlegen eines Passworts in einer Einladungs-E-Mail: eine Zahl von Sekunden oder eine Dauer wie `72h` oder `7d`. Sie kann stattdessen auf der Seite [Sicherheit](../security.md) festgelegt werden; ein Wert hier sperrt sie dort. Ein anderer Wert, `0` oder ein negativer Wert wird ignoriert, mit einer `[CONFIG]`-Warnung beim Start: Es gilt der auf der Seite festgelegte Wert oder der Standardwert (7 Tage). | `7d` |
| `LOG_LEVEL` | `debug` oder `verbose` ergänzt das Protokoll um die Details jedes Laufs eines geplanten Jobs. Jeder andere Wert ändert nichts. | *nicht gesetzt* |
| `SKIP_MIGRATIONS` | `true` (oder `1`, `yes`, `y`, `on`): Weder das Startskript noch die API führen die Datenbankmigrationen aus. Verwenden Sie es nur, wenn die Migrationen als eigener Schritt laufen (siehe [Die Images selbst betreiben](#running-the-images-yourself)). Die API lehnt eine Rolle mit `SUPERUSER` oder `BYPASSRLS` weiterhin ab, ohne sie zu ändern. | `false` |
| `INTEGRATED_DOCS_AUTO_ROLLOUT` | Repariert beim Start die mit Anfragen und Projekten verknüpften Dokumente. On-Premise ausgeschaltet, sofern Sie es nicht setzen: `if-needed` führt die Reparatur nur aus, wenn die Zählungen abweichen, `always` bei jedem Start. | *aus* |
| `APP_URL` | Nur Multi-Tenant (Cloud). **On-Premise nicht nötig**: `APP_BASE_URL` wird verwendet. | *nicht gesetzt* |
| `EMAIL_OVERRIDE` | Leitet alle E-Mails an diese Adresse um (nur Entwicklung/QA, **niemals in der Produktion**) | *nicht gesetzt* |

**Client-Adresse.** Mit der dokumentierten Einrichtung (nginx auf demselben Server, API-Port an `127.0.0.1` gebunden) setzen Sie `RATE_LIMIT_TRUST_PROXY=true`. Der Proxy muss `X-Forwarded-For` senden; das nginx-Beispiel tut das. Setzen Sie `false`, wenn nichts vor der API steht. Zählen Sie nur die Proxys, die eine Adresse zu `X-Forwarded-For` hinzufügen. Der Web-Container gibt den Header so weiter, wie er ihn erhalten hat, und zählt daher nicht mit: Ein Proxy oder ein Ingress vor dem Web-Container zählt als ein einziger Proxy: `true`. Wer einen Proxy zu viel zählt oder Clients den Web-Container ohne einen Proxy erreichen lässt, der `X-Forwarded-For` setzt, lässt einen Client die Adresse wählen, unter der seine Anfragen gezählt und protokolliert werden. Ein zu niedriger Wert gibt allen Benutzern dieselbe Adresse: Die 60 Passwort-Anmeldeanfragen und die 120 Sitzungsaktualisierungen pro Minute teilen sich dann alle, und 5 Fehlversuche für ein Konto sperren dieses Konto 15 Minuten lang für alle.

## Optional: Kapazität und Leistung

Die Standardwerte passen für einige Dutzend Benutzer. Für mehr gleichzeitige Benutzer führen Sie mehrere API-Prozesse aus und dimensionieren die Datenbankverbindungen.

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `API_WORKERS` | Anzahl der API-Prozesse im API-Container (1 bis 16). Ein Wert, der keine ganze Zahl ist, startet 1 Prozess. Ein Wert über 16 startet 16. Die API nennt diesen Wert in einer `[CONFIG]`-Warnung beim Start. Mit mehr als einem lässt eine rechenintensive Anfrage nicht mehr alle anderen warten. | `1` |
| `DB_POOL_MAX` | Datenbankverbindungen pro API-Prozess (mindestens 2: Ein niedrigerer Wert wird auf 2 angehoben) | `20` |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | Wie lange die API beim Stoppen oder bei einem Upgrade laufende Anfragen, die von ihnen gestarteten Benachrichtigungen, laufende Hintergrundjobs und E-Mails in der Warteschlange abschließen lässt (Millisekunden, höchstens 120000). Mit Docker Compose wird der Container in jedem Fall nach 30 s gestoppt. Mit dem [Kubernetes-Chart](installation-kubernetes.md#probes-and-stops) hat der Pod mit dem Standardwert 35 s, und ein längerer Wert verlängert diese Frist. | `20000` |
| `OPS_METRICS_TOKEN` | Aktiviert `GET /api/ops/metrics` für Ihr Monitoring-Tool (mindestens 24 Zeichen, zum Beispiel `openssl rand -hex 32`; ein kürzerer Wert lässt es deaktiviert, und die API meldet das beim Start). Siehe [Betrieb](operations.md#api-metriken-fur-ein-monitoring-tool). | *nicht gesetzt (deaktiviert)* |

**Was jede Einstellung kostet.** Jeder API-Prozess belegt beim Start etwa 0,3 GB Arbeitsspeicher des Containers und unter Last etwa 0,4 GB (gemessen mit 50 aktiven Benutzern auf 5.000 Budgetzeilen). Bei mehreren Prozessen kommt der überwachende Prozess mit wenigen MB hinzu. Jeder API-Prozess kann bis zu `DB_POOL_MAX` Verbindungen zu PostgreSQL öffnen. Rechnen Sie:

- Arbeitsspeicher: `API_WORKERS` × 0,4 GB für die API, plus den Bedarf von PostgreSQL, wenn es auf demselben Server läuft. 4 GB sind das Minimum für jeden Server. Wenn Sie [die Images selbst bauen](installation.md#build-the-images-yourself), rechnen Sie mit 6 GB: Der gleichzeitige Build beider Images brauchte in der Spitze etwa 3,2 GB;
- Verbindungen: `API_WORKERS` × `DB_POOL_MAX` muss unter `max_connections` von PostgreSQL (standardmäßig 100) minus etwa 15 bleiben. Die API prüft das beim Start und schreibt eine Warnung in ihr Protokoll, wenn es nicht passt, mit einem Wert, der passen würde.

**Empfohlene Werte.** Für etwa 50 gleichzeitig arbeitende Personen starten Sie zwei API-Prozesse.

| Gleichzeitig arbeitende Personen | `API_WORKERS` | Arbeitsspeicher des API-Containers in der Spitze | Herkunft der Zahlen |
|---|---|---|---|
| Bis 50, nur kurze Anfragen | 1 | 0,6 GB | Gemessen mit 50 simulierten Benutzern |
| Bis 50, mit Importen, Exporten oder Berichten im Laufe des Tages | 2 | 0,9 GB | Gemessen mit 50 simulierten Benutzern, ohne lange Anfragen |
| Mehr als 50 | 4 | 1,6 GB | Schätzung. Der Arbeitsspeicher wurde mit 50 simulierten Benutzern gemessen, eine größere Zahl wurde nicht geprüft |

Die Messung lief mit 5.000 Budgetzeilen auf einem einzigen Rechner mit 8 Kernen, mit PostgreSQL neben der API. Das Öffnen einer Budgetzeile dauerte 100 ms (95. Perzentil) mit einem Prozess, 83 ms mit zwei und 79 ms mit vier. Der zweite Prozess ist für lange Anfragen da (ein Import, ein Export, ein Bericht): Während eine läuft, beantwortet der andere Prozess weiter alle anderen. [Die API dimensionieren](installation-kubernetes.md#size-the-api) nennt alle Zahlen und was die Messung nicht abdeckt.

**Verbindungen.** Lassen Sie `DB_POOL_MAX` auf dem Standardwert 20. Die Messung lief mit diesem Wert: Höchstens 22 Verbindungen waren gleichzeitig offen, und höchstens 8 Datenbankabfragen liefen gleichzeitig. Vier Prozesse können 80 Verbindungen öffnen, was in die Standardgrenze von PostgreSQL passt. Ab fünf Prozessen senken Sie `DB_POOL_MAX` oder erhöhen Sie `max_connections`.

**Arbeitsspeicher des Servers.** Die Messung betrifft nur den API-Container. Für den ganzen Server sind 8 GB mit PostgreSQL auf demselben Rechner eine Schätzung (siehe [Voraussetzungen](installation.md#voraussetzungen)). Lange Anfragen kommen zum Arbeitsspeicher der Tabelle hinzu.

Halten Sie `API_WORKERS` höchstens bei der Zahl der CPU-Kerne, die der Server Kadratis zur Verfügung stellt. Änderungen werden wirksam, wenn der API-Container neu erstellt wird (`docker compose -f infra/compose.onprem.yml up -d api`).

## Die Images selbst betreiben { #running-the-images-yourself }

Die Installation dieser Anleitung betreibt die Images mit `infra/compose.onprem.yml` und braucht nichts aus diesem Abschnitt. Das Kubernetes-Chart setzt ihn bereits um: siehe [Installation auf Kubernetes](installation-kubernetes.md). Lesen Sie ihn, wenn Sie die Images mit einem eigenen Orchestrator betreiben.

**Migrationen als eigener Schritt.** Standardmäßig führt der API-Container die Datenbankmigrationen aus, bevor die API startet. Um sie getrennt auszuführen (ein Kubernetes-Job vor jedem Upgrade), starten Sie das API-Image mit dem Befehl `node scripts/migrate-and-start.js --migrate-only` und die API mit `SKIP_MIGRATIONS=true`.

- Der Migrationsschritt führt dieselben Prüfungen aus wie ein normaler Start (er wartet auf die Datenbank, prüft die Rolle, migriert in einer einzigen Transaktion) und beendet sich dann, ohne die API zu starten. Exit-Code `0`: erledigt, auch wenn nichts ausstand. `1`: ein Fehler, das Protokoll nennt ihn. Die Migrationen eines Laufs werden gemeinsam festgeschrieben oder gar nicht: Schlägt eine fehl, wird keine angewendet. Die Rollenprüfung davor kann `SUPERUSER` und `BYPASSRLS` bereits von der Rolle entfernt haben, und ein Fehler danach (die Dokumentreparatur mit `INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=true`) lässt sie angewendet. `2`: `SKIP_MIGRATIONS` ist in seiner Umgebung eingeschaltet. `143`: Der Schritt wurde gestoppt (`SIGTERM`); eine laufende Migration wird zurückgerollt.
- Zwei gleichzeitige Läufe kommen nacheinander an die Reihe: Der wartende meldet es in seinem Protokoll (`Another instance holds the migration lock, waiting...`) und findet danach nichts zu tun. Jeder Lauf migriert auf der Datenbanksitzung, die seine Reihe hält: Endet diese Sitzung, werden seine Migrationen zurückgerollt, und der nächste Lauf wendet sie an. Ein wiederholter oder doppelt gestarteter Job wendet nichts zweimal an. In `pg_stat_activity` heißen die Sitzungen des Migrationsschritts `kadratis-migrate`.
- Verbinden Sie den Migrationsschritt direkt mit PostgreSQL oder über einen Pool im Session-Modus (PgBouncer `pool_mode = session`). Ein Pool im Transaktionsmodus hält die Reihe zwischen zwei Anweisungen nicht.
- Geben Sie dem Migrationsschritt und der API dieselbe `DATABASE_URL`. Der Migrationsschritt entfernt `SUPERUSER` und `BYPASSRLS` von einer Rolle, die `SUPERUSER` hat, wie ein normaler Start; eine Rolle, die nur `BYPASSRLS` hat, kann es sich nicht selbst entziehen. Mit `SKIP_MIGRATIONS=true` prüft die API die Rolle nur: Sie startet nicht mit einer Rolle, die eines der beiden Attribute hat.
- Die Organisation und ihr Administrator (`ADMIN_EMAIL`) werden beim ersten Start der API angelegt, nach den Migrationen. Eine API, die mit `SKIP_MIGRATIONS=true` auf einer Datenbank startet, auf der noch keine Migration gelaufen ist, schreibt `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...` und beendet sich mit Code `1`. Der Orchestrator startet sie nach seiner eigenen Neustartverzögerung erneut, die auf Kubernetes bis zu 5 Minuten betragen kann: Starten Sie die API-Instanzen neu, sobald der Migrationsschritt gelaufen ist (`kubectl rollout restart`, oder löschen Sie den Pod), um diese Wartezeit zu vermeiden. Auf einer Datenbank, der einige Migrationen fehlen, schreibt sie, wie viele ausstehen, und bedient Anfragen: `/health/ready` antwortet `503`, bis der Migrationsschritt gelaufen ist, dann `200`, ohne Neustart.

**Probes.** Die API lauscht auf Port 8080.

| Probe | Route | Antwort |
|-------|-------|---------|
| Liveness und Start | `GET /health` | `200`, solange der Prozess Anfragen bedient. Sie liest keine Datenbank. |
| Readiness | `GET /health/ready` | `200`, wenn die Datenbank innerhalb von 2 Sekunden antwortet und keine Migration aussteht. `503`, wenn die Datenbank nicht antwortet, die Verbindung oder das Passwort ablehnt oder eine Migration aussteht: Die Instanz erhält keinen Verkehr. Eine Instanz, die bereits bereit war und deren Datenbankverbindungen alle belegt sind, antwortet `200` mit `"database": "busy"`, damit eine ausgelastete Instanz in Betrieb bleibt. Die Instanz liest bei jeder Prüfung die Migrationen, bis sie keine ausstehende mehr findet, und prüft danach nur noch ihre Datenbankverbindung: Eine Instanz, die bereits bereit war, bleibt bereit, wenn später eine Migration aussteht. |

Die Readiness-Prüfung dauert bis zu 2 Sekunden, und eine Kubernetes-Probe gibt standardmäßig nach 1 Sekunde auf: Setzen Sie `timeoutSeconds: 3` auf der Readiness-Probe. Der erste Start der API auf einer neuen Datenbank legt auch die Organisation an: Geben Sie der Startup-Probe zwei Minuten, wie es die Compose-Datei tut. Das Web-Image antwortet auf `GET /` an seinem eigenen Port.

**Benutzer und Dateisystem.** Beide Images laufen unter jeder Benutzer-ID, ohne Capabilities, auf einem schreibgeschützten Root-Dateisystem (`runAsNonRoot`, `readOnlyRootFilesystem`, `capabilities: drop: [ALL]` und die Pod-Security-Stufe `restricted`). Das API-Image nennt seinen Benutzer per Nummer (`1000:1000`); das Web-Image läuft als `101`. Jedes schreibt nur nach `/tmp`: Binden Sie dort ein beschreibbares Volume ein (ein `emptyDir` auf der Festplatte). Für die API genügt 1 GB ohne den [Schwachstellen-Feed](#optional-vulnerabilities). Mit eingeschalteter CVE.org-Quelle rechnen Sie mit 4 GB: Ihr täglicher Export (etwa 700 MB im Oktober 2026) wird dort heruntergeladen und entpackt. Für das Web-Image rechnen Sie mit 1 GB: nginx hält dort Uploads (bis zu 80 MB je Datei) und große Antworten, während es sie weitergibt.

**Das Web-Image.**

| Variable | Beschreibung | Standard |
|----------|-------------|---------|
| `KANAP_WEB_PORT` | Port, auf dem der Webserver in seinem Container lauscht, 1 bis 65535. Ein anderer Benutzer als root kann nicht immer unterhalb von 1024 lauschen: Setzen Sie `8080` für einen Container ohne Capabilities. | `80` |
| `KANAP_API_UPSTREAM` | Host und Port, unter denen der Web-Container die API erreicht: auf Kubernetes der Name des Service der API und sein Port, zum Beispiel `kadratis-api:8080`. Der Name wird einmal aufgelöst, beim Start des Web-Containers: Der Service muss dann bereits existieren, und der Web-Container muss neu gestartet werden, wenn sich seine Adresse ändert. | `api:8080` |

Ein ungültiger Wert stoppt den Web-Container sofort, mit einer Zeile, die die Variable nennt. Diese beiden Variablen gehören zur Umgebung des Web-Containers: Die `.env`-Datei der API erreicht ihn nicht.

## Vollständiges Beispiel (.env)

<!-- env-example:start. Generated by "npm run env:generate" in backend/ from backend/src/config/env-registry.ts: change the registry, not this block. -->
```bash
# =============================================================================
# On-Premise-Konfiguration von Kadratis
# =============================================================================

# BEREITSTELLUNGSMODUS (erforderlich)
DEPLOYMENT_MODE=single-tenant

# MANDANTENKONFIGURATION (optional, Standardwerte angegeben)
# Setzen Sie sie vor dem ersten Start.
DEFAULT_TENANT_SLUG=default
DEFAULT_TENANT_NAME=My Organization
DEFAULT_TENANT_LANGUAGE=en

# ADMIN-ZUGANGSDATEN (erforderlich)
# Sie ändern nichts, solange ein aktiver Administrator existiert. Ersetzen Sie das Beispielpasswort
# durch einen eigenen Wert mit mindestens 12 Zeichen.
ADMIN_EMAIL=admin@company.com
ADMIN_PASSWORD=ChangeThisPassword123!

# SICHERHEIT (erforderlich)
# Erzeugen Sie JWT_SECRET mit: openssl rand -hex 32
JWT_SECRET=
# PASSWORD_RESET_SECRET=
# ENTRA_STATE_SECRET=
# MCP_OAUTH_CODE_SECRET=
# MCP_ACCESS_TOKEN_SECRET=
# CREATION_TOKEN_SECRET=
# PROVISIONING_TOKEN_SECRET=

# AUSFÜHRUNGSMODUS (empfohlen)
# Setzen Sie APP_ENV=production, sobald Benutzer Kadratis über HTTPS erreichen.
# APP_ENV=production

# ANWENDUNGS-URL (erforderlich: die Adresse, die Benutzer öffnen)
APP_BASE_URL=https://kadratis.your-domain.com

# CORS (erforderlich: die genaue Adresse, unter der Benutzer Kadratis öffnen, mehrere mit Kommas)
CORS_ORIGINS=https://kadratis.your-domain.com

# CLIENT-ADRESSE HINTER DEM PROXY (empfohlen)
# true: ein Reverse Proxy vor der API. false: nichts davor.
RATE_LIMIT_TRUST_PROXY=true

# DATENBANK (erforderlich)
# Eine eigene Anwendungsrolle, nicht postgres. sslmode: disable (derselbe Server), require
# (öffentliches Zertifikat), no-verify (privates Zertifikat).
DATABASE_URL=postgres://kanap:password@your-postgres:5432/kanap?sslmode=require

# INTERNE ZERTIFIZIERUNGSSTELLE (optional)
# NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem

# SPEICHER (erforderlich: S3-kompatibler Objektspeicher, der Bucket muss existieren)
# S3_FORCE_PATH_STYLE: true für RustFS, MinIO, Garage; false für AWS S3 und R2. S3_REGION: nbg1,
# wenn nicht gesetzt.
S3_ENDPOINT=https://s3.amazonaws.com
S3_BUCKET=kanap-files
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
# FILES_STORAGE=s3

# E-MAIL (optional: wählen Sie einen Transport)
# SMTP funktioniert nur bei Single-Tenant und hat Vorrang vor Resend, wenn beide gesetzt sind.
# RESEND_API_KEY=re_xxxxx
# RESEND_FROM_EMAIL=Kadratis <noreply@your-domain.com>
# SMTP_HOST=smtp.your-domain.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=
# SMTP_PASSWORD=
# SMTP_FROM=Kadratis <noreply@your-domain.com>

# SSO (optional: Microsoft Entra ID, alle vier gemeinsam; On-Premise auch unter Administration > Authentifizierung einstellbar)
# ENTRA_CLIENT_ID=
# ENTRA_CLIENT_SECRET=
# ENTRA_AUTHORITY=https://login.microsoftonline.com/<tenant-id>
# ENTRA_REDIRECT_URI=https://kadratis.your-domain.com/api/auth/entra/callback
# ENTRA_ENRICH_PROFILE=true

# TECHNOLOGIEKATALOG (optional, On-Premise standardmäßig aus)
# TECHNOLOGY_CATALOG_SYNC_ENABLED=false
# ENDOFLIFE_API_BASE_URL=

# SCHWACHSTELLEN (optional, On-Premise standardmäßig aus)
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

# EXCEL-IMPORTE (optional, standardmäßig ein)
# IMPORT_XLSX=true

# WECHSELKURSE (optional, die Standardwerte passen)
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

# KI-FUNKTIONEN (optional, alle standardmäßig aus)
# Mit BRAVE_SEARCH_API_KEY sendet jede Websuche ihre Suchbegriffe an Brave Search.
# AI_CHAT_ENABLED=false
# AI_MCP_ENABLED=false
# AI_SETTINGS_ENABLED=false
# SETTINGS_ENCRYPTION_SECRET=
# BRAVE_SEARCH_API_KEY=

# KI-GRENZEN (optional, die Standardwerte passen)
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

# AUSGEHENDE ADRESSEN UND EXPORTE (optional, standardmäßig leer)
# SSRF_ALLOWED_HOSTS=
# EXPORT_ALLOWED_IMAGE_HOSTS=
# EXPORT_ALLOW_LOOPBACK_IMAGE_HOSTS=false
# EXPORT_MEDIA_BASE_URL=

# ERWEITERT (optional, die Standardwerte passen für die meisten Bereitstellungen)
# JWT_ACCESS_TOKEN_TTL=15m
# JWT_REFRESH_TOKEN_TTL=4h
# PASSWORD_RESET_TTL=1h
# INVITE_LINK_TTL=7d
# JWT_LEGACY_ACCESS_TOKEN_DEADLINE=<YYYY-MM-DDTHH:MM:SSZ>
# RATE_LIMIT_ENABLED=true
# LOG_LEVEL=
# NO_COLOR=
# ATTACHMENT_CLEANUP_DRY_RUN=false

# START UND MIGRATIONEN (optional, die Standardwerte passen)
# SKIP_MIGRATIONS=false
# MIGRATION_MAX_ATTEMPTS=30
# MIGRATION_RETRY_DELAY_MS=2000
# DEBUG_MIGRATIONS=
# INTEGRATED_DOCS_AUTO_ROLLOUT=off
# INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=false
# INTEGRATED_DOCS_BATCH_SIZE=100
# INTEGRATED_DOCS_BATCH_PAUSE_MS=0
# INTEGRATED_DOCS_VERIFY_BATCH_SIZE=200

# E-MAIL-WARTESCHLANGE (optional, die Standardwerte passen)
# EMAIL_QUEUE_MIN_INTERVAL_MS=
# EMAIL_RATE_LIMIT_MAX_RETRIES=5
# EMAIL_RATE_LIMIT_RETRY_BASE_MS=1500
# EMAIL_RATE_LIMIT_RETRY_MAX_MS=30000
# EMAIL_RATE_LIMIT_RETRY_JITTER_MS=250

# KAPAZITÄT (optional)
# API_WORKERS=1
# DB_POOL_MAX=20
# SHUTDOWN_DRAIN_TIMEOUT_MS=20000
# OPS_METRICS_TOKEN=

# DATENBANKVERBINDUNGEN (optional, die Standardwerte passen)
# DB_POOL_MIN=2
# DB_POOL_IDLE_TIMEOUT=30000
# DB_POOL_CONNECTION_TIMEOUT=10000
# DB_APP_NAME=cio-api
# DB_LOCK_TIMEOUT_MS=5000
# DB_STATEMENT_TIMEOUT_MS=30000
# DB_IDLE_IN_TRANSACTION_TIMEOUT_MS=60000
```
<!-- env-example:end -->

## Firewall-Regeln

Nach der Installation kann Kadratis vollständig vom Netz getrennt laufen, wenn E-Mail, SSO, KI, Wechselkurs-, Schwachstellen- und Technologiekatalogfunktionen alle deaktiviert sind.

### Eingehend

| Port | Protokoll | Zweck |
|------|----------|---------|
| 443 | TCP | HTTPS: nginx-Reverse-Proxy, der die Anwendung bereitstellt |
| 80 | TCP | HTTP: leitet auf HTTPS um (und beantwortet Zertifikatserneuerungen, wenn Sie Let's Encrypt verwenden) |
| 22 | TCP | SSH für die Administration. Erlauben Sie es, bevor Sie eine Firewall aktivieren |
| 443 | TCP | Von `160.79.104.0/21`, nur um Claude und Claude Desktop ohne Schlüssel über MCP zu verbinden (siehe [KI-Assistenten über MCP verbinden](#connecting-ai-assistants-over-mcp)) |
| 443 | TCP | Von den Servern von OpenAI oder xAI, nur um ChatGPT oder Grok ohne Schlüssel über MCP zu verbinden (gleicher Abschnitt) |

Sonst muss nichts aus dem Netzwerk erreichbar sein. Insbesondere sind PostgreSQL (5432) und der Objektspeicher (9000) nur für die Docker-Netzwerke des Servers bestimmt.

### Ausgehend: Installation und Upgrades { #outbound-installation-and-upgrades }

Diese Ziele werden bei der Installation, bei jedem Upgrade und bei jedem Zurücksetzen auf eine frühere Version sowie beim ersten Lauf des Smoke-Tests gebraucht. Zwischen diesen Vorgängen können sie geschlossen werden.

| Ziel | Port | Zweck |
|-------------|------|---------|
| `github.com`, `*.githubusercontent.com` | 443 | Kadratis-Quellcode klonen; die Release-Dateien von RustFS herunterladen (das Installationsbeispiel) |
| `ghcr.io`, `pkg-containers.githubusercontent.com` | 443 | Die Kadratis-Images herunterladen (`docker compose pull`) |
| `download.docker.com` | 443 | APT-Repository von Docker |
| `registry-1.docker.io`, `auth.docker.io` | 443 | Das Image des Smoke-Tests (`node:24-alpine`) beim ersten Lauf des Tests laden, und die Basis-Images, wenn Sie die Images selbst bauen. Jeder Pull holt sich zuerst ein Token von `auth.docker.io` |
| `production.cloudflare.docker.com`, `production.cloudfront.docker.com` | 443 | Die Image-Layer herunterladen: Docker Hub leitet jeden Pull auf diese Hosts um |
| `registry.npmjs.org` | 443 | npm-Abhängigkeiten, nur wenn Sie die Images selbst bauen |
| `dl-cdn.alpinelinux.org` | 80/443 | Alpine-Pakete, nur wenn Sie die Images selbst bauen |
| Ubuntu-APT-Spiegel | 80/443 | Systempakete (PostgreSQL, nginx usw.) |
| `acme-v02.api.letsencrypt.org` | 443 | Zertifikate, nur mit Let's Encrypt (auch bei jeder Erneuerung) |

Docker kann die Download-Hosts von Docker Hub ändern. Docker pflegt die aktuelle Liste in seiner [Allowlist](https://docs.docker.com/desktop/enterprise/allow-list/). Ein Pull nutzt zwei Zeilen dieser Seite: "Docker Pull/Push" (`registry-1.docker.io`, `production.cloudfront.docker.com`) und "Authentication" (`auth.docker.io`). Diese Zeilen gelten auch für einen Server mit Docker Engine.

### Ausgehend: Laufzeit (bedingt)

Nur erforderlich, wenn die entsprechende Funktion aktiviert ist.

| Ziel | Port | Zweck | Wann |
|-------------|------|---------|------|
| `api.resend.com` | 443 | Transaktions-E-Mails | Wenn `RESEND_API_KEY` gesetzt ist |
| Ihr SMTP-Relay oder Anbieter | 25 / 465 / 587 | Transaktions-E-Mails über SMTP | Wenn `SMTP_HOST` gesetzt ist |
| `login.microsoftonline.com` | 443 | Metadaten und Tokens für Entra ID SSO | Wenn Entra SSO konfiguriert ist |
| `graph.microsoft.com` | 443 | Profilanreicherung bei der Anmeldung und die tägliche Verzeichnissynchronisierung | Wenn Entra SSO konfiguriert ist |
| Ihr OpenID Connect-Server | 443 oder der Port Ihres Servers | Seine Konfiguration, seine Schlüssel und der Anmeldeaustausch | Wenn OpenID Connect-SSO konfiguriert ist |
| Der KI-Anbieter, den Sie konfigurieren (oder Ihr eigener Modellserver) | 443 oder der Port Ihres Servers | Chat, Agenten | Wenn KI-Funktionen aktiviert sind und ein Modell eingerichtet ist |
| `claude.ai` | 443 | Liest die Beschreibung von Claude, Claude Desktop oder Claude Code, wenn ein Benutzer es ohne Schlüssel über MCP verbindet | Wenn `AI_MCP_ENABLED=true` und Benutzer sich über OAuth verbinden (für API-Schlüssel nicht nötig) |
| `chatgpt.com`, `grok.com` | 443 | Liest die Beschreibung von ChatGPT oder Grok, wenn ein Benutzer es ohne Schlüssel über MCP verbindet | Wie bei `claude.ai` |
| `services.nvd.nist.gov` oder Ihr Spiegel | 443 | Veröffentlichte Schwachstellen (NVD) | Wenn `VULNERABILITY_FEED_ENABLED=true` |
| `raw.githubusercontent.com` oder Ihr Spiegel | 443 | CISA-Katalog bekannter ausgenutzter Schwachstellen (GitHub-Spiegel der CISA) und die Kadratis-Hinweise | Wenn `VULNERABILITY_FEED_ENABLED=true` |
| `epss.empiricalsecurity.com` oder Ihr Spiegel | 443 | Tägliche EPSS-Werte | Wenn `VULNERABILITY_FEED_ENABLED=true` |
| `euvdservices.enisa.europa.eu` oder Ihr Spiegel | 443 | Europäische Schwachstellendatenbank (ENISA): europäischer Katalog und EUVD-Kennungen | Wenn `VULNERABILITY_FEED_ENABLED=true` |
| `api.github.com`, `github.com`, `release-assets.githubusercontent.com` | 443 | Die CVE.org-Liste (von den Herstellern geschriebene Einträge) | Wenn `VULNERABILITY_FEED_ENABLED=true`, außer bei `CVE_LIST_FEED_ENABLED=false` oder wenn `CVE_LIST_EXPORT_URL` einen Spiegel nennt |
| `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` | 443 | Sicherheitshinweise von Ubuntu, Debian, Red Hat, AlmaLinux, SUSE und Alpine sowie die Paketlisten von Ubuntu, Debian und Alpine | Wenn `VULNERABILITY_FEED_ENABLED=true` und ein Inventar die Pakete von Linux-Servern aufführt oder eine Anwendung Container hat, außer wenn `LINUX_PACKAGES_FEED_ENABLED=false` gesetzt ist oder `LINUX_PACKAGES_FEED_URL` einen Spiegel nennt |
| `endoflife.date` oder Ihr Spiegel | 443 | Versionen und Supportende-Daten des Technologiekatalogs | Wenn `TECHNOLOGY_CATALOG_SYNC_ENABLED=true` |
| `api.worldbank.org` | 443 | Jährliche Wechselkurse | Optional |
| `open.er-api.com` | 443 | Tageswechselkurse | Optional |

### Intern (keine Firewall-Regel von außen nötig)

Diese Verbindungen bleiben auf dem Server: Loopback oder die Docker-Netzwerke.

| Verbindung | Port | Hinweise |
|------------|------|-------|
| nginx → API-Container | 8080 | An `127.0.0.1` gebunden |
| nginx → Web-Container | 8081 | An `127.0.0.1` gebunden |
| API-Container → PostgreSQL | 5432 | Über `host.docker.internal`, die Docker-Bridge-Adresse des Servers (standardmäßig `172.17.0.1`). Nur aus den Docker-Netzwerken erlauben (`172.16.0.0/12`). |
| API-Container → Objektspeicher | 9000 | Derselbe Weg. Im Installationsbeispiel lauscht der Speicher nur auf `172.17.0.1`. |
| API-Container → Mail-Relay auf dem Server | Sein `SMTP_PORT` | Nur wenn das Relay auf dem Kadratis-Server läuft. Derselbe Weg: Das Relay lauscht auf `172.17.0.1`, und die Regel erlaubt seinen Port aus `172.16.0.0/12`. |

Standardmäßig gibt Docker seinen ersten 15 Netzwerken Bereiche innerhalb von `172.16.0.0/12` (`172.17.0.0/16` bis `172.31.0.0/16`), danach `/20`-Blöcke aus `192.168.0.0/16`. Auf einem frisch installierten Server verwenden die Kadratis-Container `172.18.0.0/16`. Ein Server, der bereits viele Docker-Netzwerke hat, kann sie in `192.168.x.x` legen, außerhalb dieser Regeln. Nach dem ersten Start zeigt `docker network inspect infra_default` ihr Subnetz. Liegt es außerhalb von `172.16.0.0/12`, ergänzen Sie es in den Firewall-Regeln und in der `pg_hba.conf`-Zeile von PostgreSQL. Mit demselben Subnetz lässt sich auch eine engere Regel schreiben.

## Hintergrundjobs

Die API führt die folgenden geplanten Jobs aus. Die folgenden Zeiten sind die Standardwerte, in UTC (die Uhr des API-Containers). Administratoren sehen die Jobs unter **Administration → Installation → Geplante Aufgaben** (siehe [Geplante Aufgaben](../scheduled-tasks.md)), wo jeder einzelne ausgeschaltet, neu geplant oder auf Anforderung ausgeführt werden kann.

| Job | Wann | Was er tut |
|-----|------|--------------|
| `check-expirations` | Täglich 08:00 | Schreibt den Verantwortlichen von Verträgen und Budgetzeilen 30, 14, 7 und 1 Tag(e) vor dem nächsten Kündigungstermin eines Vertrags, dem Ende eines Vertrags, der sich nicht verlängert, oder dem Ende der Gültigkeit einer Zeile eine E-Mail. Nur Benutzer, die diese Benachrichtigungen eingeschaltet haben, erhalten sie, einmal pro Tag. |
| `contract-renewal-tasks` | Täglich 07:30 | Legt für den Verantwortlichen jedes Vertrags, dessen Kündigungstermin, oder bei einem Vertrag ohne Verlängerung dessen Ende, in den Entscheidungszeitraum fällt, eine Aufgabe zur Verlängerungsentscheidung an. Eine Aufgabe pro Vertrag und Periode. Siehe [Verträge](../contracts.md#verlangerungsentscheidungen). |
| `send-weekly-reviews` | Stündlich | Sendet den Wochenrückblick an Benutzer, die ihn abonniert haben, an ihrem eigenen Tag und in ihrer eigenen Zeitzone. |
| `lifecycle-status-sync` | Stündlich und einmal beim Start | Setzt Stammdaten, Verträge, OPEX- und CAPEX-Zeilen auf deaktiviert, sobald ihr Gültigkeitsende überschritten ist. |
| `entra-directory-sync` | Täglich 03:00 | Aktualisiert Benutzerattribute und deaktiviert Konten, die im Verzeichnis entfernt oder deaktiviert wurden. Funktioniert nur, wenn Entra SSO verbunden und genehmigt ist. Siehe [Microsoft Entra SSO](sso-entra.md). |
| `attachment-orphan-cleanup` | Täglich 03:00 | Entfernt die Anhangsdatensätze eingebetteter Bilder, die kein Text mehr verwendet. Verschiebt die Dokumente eines gelöschten Datensatzes (zum Beispiel die Übersicht einer Anwendung) zu den nicht abgelegten Dokumenten der Bibliothek Verwaltete Dokumente, mit einem Eintrag im Audit-Protokoll, damit ein Administrator sie prüfen kann. |
| `storage-ghost-cleanup` | Sonntag 04:00 | Entfernt gespeicherte Dateien ohne Anhangsdatensatz, die älter als 7 Tage sind. |
| `list-context-purge` | Täglich 03:30 | Löscht gespeicherte Listenfilter, die 90 Tage lang niemand verwendet hat. |
| `auth-event-retention` | Täglich 03:40 | Löscht Anmeldeereignisse, die älter als die auf der Seite [Sicherheit](../security.md) festgelegte Aufbewahrung sind (standardmäßig 365 Tage), aus dem Audit-Protokoll. |
| `ai-conversation-retention` | Täglich 02:00 | Archiviert und löscht KI-Gespräche gemäß den Aufbewahrungseinstellungen. |
| `ai-search-index-reindex` | Täglich 03:00 | Baut den Suchindex neu auf, den die KI-Funktionen verwenden. |
| `ai-agent-activity-retention-purge` | Täglich 03:25 | Löscht Agentenaktivität, die älter als die Aufbewahrungsdauer des jeweiligen Agenten ist. |
| `ai-mutation-preview-expiration` | Alle 5 Minuten | Lässt KI-Änderungsvorschauen ablaufen, die niemand rechtzeitig genehmigt hat. |
| `ai-helpdesk-glpi-new-ticket-ingestion` | Alle 5 Minuten | Liest neue GLPI-Tickets für den Helpdesk-Agenten. |
| `ai-sre-monitoring-alert-ingestion` | Alle 5 Minuten | Liest neue Alarme des verbundenen Monitoring-Tools für den SRE-Agenten. |
| `glpi-inventory-read` | Alle 6 Stunden | Liest das Software-Inventar des verbundenen GLPI und aktualisiert die Server, über die bereits entschieden wurde. |
| `kad-inventory-review` | Alle 5 Minuten und beim Start | Setzt die Inventarprüfungen von Kad fort, die ein Stopp oder ein Limit unterbrochen hat. |
| `netbox-inventory-sync` | Stündlich | Hält die Assets mit dem verbundenen Netbox-Inventar abgeglichen. |

Die Jobs der Funktionen Entra, Netbox, GLPI, Monitoring und KI haben nichts zu tun, solange die jeweilige Funktion nicht eingerichtet ist.

Mit mehreren API-Prozessen (`API_WORKERS`) läuft jeder Job trotzdem einmal pro geplantem Zeitpunkt: Die Prozesse einigen sich über die Datenbank, welcher ihn ausführt. Wenn die API stoppt (bei einem Upgrade), erhält ein laufender Job die Abschlusszeit, um fertig zu werden; ein Job, der danach noch läuft, erscheint in der Liste der geplanten Aufgaben als fehlgeschlagen ("interrupted") und läuft zu seinem nächsten Zeitpunkt erneut.

Die Jobs setzen voraus, dass die API als dauerhaft laufender Prozess arbeitet, was die Container tun. `check-expirations` und `send-weekly-reviews` bauen ihre E-Mail-Links aus `APP_BASE_URL`. Ist sie nicht gesetzt, überspringen sie ihre Arbeit, und die API schreibt eine Protokollzeile ("application URL is not configured"). Ist kein E-Mail-Versandweg konfiguriert, überspringen sie den Versand.
