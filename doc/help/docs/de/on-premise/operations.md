# On-Premise-Betrieb

Die Befehle auf dieser Seite laufen auf dem Kadratis-Server, in `/opt/kanap`, sofern nicht anders angegeben. Mehrere davon verwenden zwei Shell-Variablen. Setzen Sie diese einmal in Ihrer Terminalsitzung, mit Ihren Werten:

```bash
KANAP_HOST=kanap.example.internal    # der Name, den Benutzer eingeben, um Kadratis zu öffnen, ohne https://
ADMIN_EMAIL=admin@example.internal   # die E-Mail-Adresse eines Administratorkontos
```

Die `curl`-Befehle auf dieser Seite verwenden `-k`. Sie prüfen, was Kadratis antwortet, und akzeptieren daher auch ein Zertifikat, dem der Server nicht vertraut (selbstsigniert oder von einer internen Zertifizierungsstelle, die nicht auf dem Server installiert ist).

## Upgrade-Verfahren

Die Schritte dieses Abschnitts gelten für eine Installation mit Docker Compose. Auf Kubernetes laufen Upgrade und Zurücksetzen über Helm: siehe [Installation auf Kubernetes](installation-kubernetes.md#upgrade). Schritt 1 gilt für beide.

Kadratis veröffentlicht etwa einmal im Monat eine neue Version. Der Branch `stable` zeigt immer auf die neueste veröffentlichte Version. Jede Version hat einen Eintrag in `CHANGELOG.md` im Wurzelverzeichnis des Repositorys. Ein Eintrag, der etwas von Ihnen verlangt (eine zu ändernde Einstellung, ein auszuführender Schritt), trägt "Action required" im Titel.

**1. Lesen Sie das Changelog vor dem Pull.** Holen Sie den neuen Stand von `stable` mit den Versions-Tags und zeigen Sie nur die Einträge an, die Sie noch nicht haben. Lesen Sie die mit "Action required" markierten Einträge zuerst und tun Sie, was sie verlangen. Dieselben Einträge stehen auf der GitHub-Release-Seite des Repositorys.

```bash
cd /opt/kanap
git fetch --tags origin stable
git diff HEAD origin/stable -- CHANGELOG.md
```

Behalten Sie `--tags` bei. Ein `git fetch` oder `git pull`, das einen Branch nennt, holt die Versions-Tags nicht. Ohne sie zeigt `git describe --tags` eine ältere Version mit einer Anzahl von Commits (zum Beispiel `v26.10.8-254-gcec464031`), und `git checkout v<Version>` findet die neueren Versionen nicht. Derselbe Befehl holt die fehlenden Tags auch auf eine Installation, die ohne ihn aktualisiert wurde.

**2. Sichern Sie die Datenbank, die Dateien und die Konfiguration.** Führen Sie die Befehle aus [Vor einem Upgrade](#vor-einem-upgrade) aus. Sie schreiben in ein eigenes Verzeichnis, das die tägliche Sicherung nie berührt. Migrationen gehen nur vorwärts: Diese Sicherung ist der Weg zurück.

**3. Pullen und starten.**

```bash
cd /opt/kanap
git checkout stable
git pull origin stable
docker compose -f infra/compose.onprem.yml pull
docker compose -f infra/compose.onprem.yml up -d
# Der alte API-Container schließt zuerst die laufenden Anfragen, die von ihm eingereihten E-Mails und
# seine laufenden Hintergrundjobs ab (bis zu 20 s) und stoppt dann innerhalb von 30 s. Die
# Migrationen laufen beim Start des neuen.
```

`infra/compose.onprem.yml` nennt die Images der ausgecheckten Version. `pull` lädt sie von `ghcr.io` herunter, und `up -d` erstellt die Container darauf neu. Wenn Sie die Images selbst bauen (siehe [Die Images selbst bauen](installation.md#build-the-images-yourself)), führen Sie statt `pull` und `up -d` die Befehle `build` und `up -d` dieses Abschnitts aus. Ab dieser Version heißen die Images `kadratis-*`. Das übliche Upgrade lädt sie herunter, sonst ist nichts zu tun. Frühere Versionen behalten ihre Images `kanap-*`.

**Erstes Upgrade auf eine Version mit veröffentlichten Images.** Versionen bis 26.10.7 wurden auf dem Server gebaut. Für den Wechsel auf eine spätere Version genügt das obige Verfahren. Sobald die neue Version läuft und die Prüfungen aus Schritt 4 besteht, geben Sie den Build-Cache und die alten Images frei. Auf einem Server, der Kadratis gebaut hat, belegen sie oft 20 GB oder mehr, je nachdem, wie viele Builds er ausgeführt hat. Ergänzen Sie `kanap-api-tools` in der zweiten Zeile, wenn Sie das Image der Wartungswerkzeuge gebaut hatten.

```bash
docker builder prune -a
docker image rm infra-api infra-web
docker image prune
```

`docker builder prune -a` und `docker image prune` fragen jeweils nach einer Bestätigung: Antworten Sie mit `y`. Ohne `-a` lässt `docker builder prune` einen Teil des Build-Caches stehen. Behalten Sie diese Reihenfolge bei: `docker image rm` allein gibt fast nichts frei, der Platz kommt erst mit `docker image prune` zurück. Die von Docker angezeigte Summe liegt über dem tatsächlichen Gewinn auf der Platte, weil Images Schichten teilen: Vergleichen Sie `df -h /` vorher und nachher. `docker image rm` entfernt nur den Tag `latest`: Wenn `docker images "infra-*"` weitere Tags anzeigt, entfernen Sie jeden davon.

Ab dieser Version brauchen Upgrades ausgehenden Zugang zu `ghcr.io` statt zu `registry.npmjs.org` und den Spiegeln der Alpine-Pakete (siehe [Firewall-Regeln](configuration.md#outbound-installation-and-upgrades)).

**Von einem Checkout von `main` vor 26.10.1.** Eine Installation, die vor der ersten Version eingerichtet wurde, folgt `main`. So wechseln Sie zu den veröffentlichten Versionen:

1. Sichern Sie wie in Schritt 2.
2. Holen Sie den Stand und wechseln Sie auf den Branch der veröffentlichten Versionen. `git checkout stable` geht von jedem Commit von `main` aus vorwärts.

    ```bash
    cd /opt/kanap
    git fetch origin
    git diff HEAD origin/stable -- CHANGELOG.md
    git checkout stable
    ```

3. Lesen Sie jeden Changelog-Eintrag, den `git diff` zeigt, und tun Sie, was die Zeilen „Action required“ verlangen. Prüfen Sie besonders in `.env`: `DEPLOYMENT_MODE` ist `single-tenant` (ein unbekannter Wert stoppt die API beim Start, siehe [Bereitstellungsmodus](configuration.md#erforderlich-bereitstellungsmodus)), und `APP_BASE_URL` ist gesetzt (siehe [Upgrade einer Installation aus der Zeit vor Version 26.10.1](configuration.md#upgrade-einer-installation-aus-der-zeit-vor-version-26101)). Prüfen Sie im nginx des Servers `client_max_body_size 80m` (siehe das [Reverse-Proxy-Beispiel](installation.md#reverse-proxy-example-nginx)).
4. Führen Sie `docker compose -f infra/compose.onprem.yml pull` aus, dann `docker compose -f infra/compose.onprem.yml up -d`. Die Migrationen aller Versionen dazwischen laufen beim ersten Start. Die Migration, die die Betriebssysteme der Server in Technologien umwandelt, dauert umso länger, je mehr Server es gibt: Die API zeigt bis zu ihrem Ende `starting`.
5. Prüfen Sie das Upgrade wie in Schritt 4, Smoke-Test eingeschlossen, und geben Sie dann den Build-Cache wie oben frei.

Testen Sie einen Sprung über mehrere Versionen zuerst auf einer Kopie der Datenbank.

**Eine bestimmte Version.** Um eine andere veröffentlichte Version als die neueste zu betreiben, holen Sie die Tags und checken einen davon aus. Der Checkout ist losgelöst (detached). Das `git checkout stable` aus Schritt 3 bringt ihn beim nächsten Upgrade zurück auf den Branch.

```bash
cd /opt/kanap
git fetch --tags
git checkout v26.10.9
docker compose -f infra/compose.onprem.yml pull
docker compose -f infra/compose.onprem.yml up -d
```

**`main` folgen.** Der Branch `main` enthält jede gemergte Änderung, bevor sie als Version veröffentlicht wird. Sie können ihm folgen, mit Images, die Sie selbst bauen (siehe [Die Images selbst bauen](installation.md#build-the-images-yourself)); empfohlen sind die veröffentlichten Versionen.

**Welche Version läuft.**

```bash
cd /opt/kanap
git describe --tags
docker compose -f infra/compose.onprem.yml images
curl -sSk -w '\n' "https://${KANAP_HOST}/api/config/public"
```

Der erste Befehl gibt die Version des Checkouts aus. Der zweite listet die Images der Container auf, mit ihrer Version in der Spalte `TAG`. Der dritte antwortet mit einem JSON-Dokument, dessen Feld `version` die Version ist, die die API meldet.

Die veröffentlichten Images tragen einen signierten Nachweis ihres Builds: aus dem Tag der Version, durch den Workflow des Kadratis-Repositorys selbst. Mit der GitHub-CLI prüft ihn `gh attestation verify oci://ghcr.io/kanap-hq/kadratis-api:<version> -R kanap-hq/KANAP`.

**4. Das Upgrade prüfen.**

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
```

- `ps` zeigt `api` und `web` nach etwa einer Minute als `healthy`.
- Das API-Protokoll zeigt die Migrationen (`[entrypoint] Migrations complete (N executed).`), die Version (`[VERSION] Kadratis <Version>`) und dann den Start der API (`Nest application successfully started`). Lesen Sie auch die anderen Startzeilen: Die [Konfiguration](configuration.md#was-das-api-protokoll-beim-start-zeigt) erklärt jede davon. Der Filter behält etwa 20 Zeilen pro Start. Das Protokoll umfasst jeden Start des Containers seit dem Upgrade: Nach einem Neustart erscheinen dieselben Zeilen noch einmal.
- Die Health-Adresse antwortet `{"status":"ok","text_processing":"ready"}` (siehe [Monitoring](#monitoring)).

**Datenzugriff nach Bereich.** Nach einem Upgrade auf eine Version mit [Datenzugriff](../data-access.md) arbeiten alle weiterhin mit allen Daten. Um Personen auf einen Teil des Budgets und der Verträge zu begrenzen, führen Sie einmal den optionalen Schritt [Datenzugriff nach Bereich](installation.md#optional-data-scoped-access) aus und starten Sie dann die API neu. Der Schritt erfolgt einmal pro PostgreSQL-Server: Spätere Upgrades erfordern nichts weiter, denn die API setzt die Berechtigungen der Rolle bei jedem Start.

Führen Sie dann den Smoke-Test aus. Er prüft die Datenbank, die Anmeldung, die wichtigsten Listen und die Exporte über die öffentliche API. Der Server hat kein Node.js, daher läuft der Test in einem Container. Der erste Lauf auf einem Server lädt das Image `node:24-alpine` von Docker Hub (etwa 65 MB, etwa 240 MB auf der Festplatte) und behält es: Führen Sie den Test einmal aus, solange der ausgehende Zugriff offen ist (siehe [Firewall-Regeln](configuration.md#outbound-installation-and-upgrades)). Geben Sie an der Eingabeaufforderung das aktuelle Passwort des Kontos `ADMIN_EMAIL` ein; beim Tippen wird nichts angezeigt. Das `ADMIN_PASSWORD` aus `.env` wird nur beim ersten Start gelesen und ist daher möglicherweise nicht mehr das richtige. Behalten Sie `-e KANAP_INSECURE_TLS=1`, wenn das Zertifikat selbstsigniert ist (der Container vertraut ihm nicht); entfernen Sie es bei einem Zertifikat einer öffentlichen Zertifizierungsstelle. Bei einem Zertifikat Ihrer internen Zertifizierungsstelle behalten Sie es oder ersetzen es durch `-v /opt/kanap/infra/certs:/certs:ro -e NODE_EXTRA_CA_CERTS=/certs/company-ca.pem`, damit der Container das Zertifikat gegen die Datei der Zertifizierungsstelle in `/opt/kanap/infra/certs/` prüft (siehe [Zertifikate einer internen Zertifizierungsstelle](configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle)). Fügen Sie auf einer Produktionsinstallation nicht `-e KANAP_WRITE=1` hinzu: Diese Option legt eine temporäre Aufgabe mit einem Anhang an, um den Speicher zu prüfen, was nur zu einer neuen Installation passt.

```bash
read -rsp 'Administrator password: ' KANAP_PASSWORD; echo; export KANAP_PASSWORD
docker run --rm --network host \
  -e KANAP_URL="https://${KANAP_HOST}" -e KANAP_EMAIL="${ADMIN_EMAIL}" -e KANAP_PASSWORD \
  -e KANAP_INSECURE_TLS=1 \
  -v /opt/kanap/scripts/smoke:/smoke:ro node:24-alpine node /smoke/recette.mjs
unset KANAP_PASSWORD
```

Die letzte Zeile der Ausgabe lautet `0 failed`. Mit `KANAP_INSECURE_TLS=1` sind zwei TLS-Warnungen am Anfang der Ausgabe erwartet: die des Skripts selbst und die Node.js-Warnung zu `NODE_TLS_REJECT_UNAUTHORIZED`.

**Images älterer Versionen entfernen.** Jedes Upgrade lädt neue Images herunter und lässt die der früheren Versionen auf der Festplatte, etwa 1,4 GB pro Version (2,8 GB mit dem Image der Wartungswerkzeuge). `docker images "ghcr.io/kanap-hq/*"` listet sie mit ihrem Platzbedarf auf. Das Skript `scripts/onprem/prune-images.sh` behält die laufende Version und die davor, für ein Zurücksetzen, und entfernt die älteren (die `kadratis-*`-Images und die `kanap-*`-Images der Versionen bis 26.11.3). Es behält auch eine neuere Version, die heruntergeladen, aber noch nicht gestartet ist. Ohne `--yes` listet es nur auf, was es entfernen würde:

```bash
cd /opt/kanap
bash scripts/onprem/prune-images.sh
bash scripts/onprem/prune-images.sh --yes
```

Die erste Zeile lautet `Kept: version <version> and later.` Führen Sie das Skript aus, sobald die neue Version läuft und die Prüfungen oben besteht. Images, die Sie selbst gebaut haben, bleiben. Ein Zurücksetzen auf eine Version, deren Images Sie entfernt haben, lädt sie erneut herunter (Schritt 2 des Zurücksetzens unten).

**Zurücksetzen auf die vorherige Version.** Migrationen gehen nur vorwärts, daher spielt ein Zurücksetzen die vor dem Upgrade erstellte Sicherung unter der vorherigen Version wieder ein. Mit Docker Compose (auf Kubernetes siehe [Zurückkehren](installation-kubernetes.md#roll-back)):

1. Stoppen Sie Kadratis: `cd /opt/kanap`, dann `docker compose -f infra/compose.onprem.yml down`. Ein Zurücksetzen beginnt oft in einem neuen Terminal, außerhalb von `/opt/kanap`.
2. Checken Sie die vorherige Version aus und laden Sie ihre Images herunter. Das braucht den ausgehenden Zugriff eines Upgrades: Haben Sie ihn nach dem Upgrade geschlossen, öffnen Sie ihn zuerst (siehe [Firewall-Regeln](configuration.md#outbound-installation-and-upgrades)). Führen Sie `git checkout v<previous version>` aus (zum Beispiel `git checkout v26.10.9`), danach `docker compose -f infra/compose.onprem.yml pull`. Eine Version bis 26.10.7 hat keine veröffentlichten Images: Bauen Sie sie, wie es die Anleitung dieser Version beschreibt.
3. Stellen Sie die Datenbank und die Dateien aus dem Verzeichnis `before-upgrade-...` dieses Upgrades wieder her: Wählen Sie die Sicherung und führen Sie dann die Schritte 1 bis 3 aus [Wiederherstellen](#wiederherstellen) im selben Terminal aus. Haben Sie `.env` für die neue Version geändert, vergleichen Sie die Datei mit der Kopie im Verzeichnis `config` der Sicherung. Dieser Befehl vergleicht die Namen der Einstellungen beider Dateien, ohne ihre Werte auszugeben:

    ```bash
    diff <(cut -d= -f1 /opt/kanap/.env | sort) <(sudo cut -d= -f1 "$BACKUP/config/.env" | sort)
    ```

    Er listet nur die Namen auf, die sich unterscheiden. Um die Werte zu vergleichen, öffnen Sie beide Dateien.
4. Starten Sie Kadratis: `docker compose -f infra/compose.onprem.yml up -d --wait`.
5. Prüfen Sie es wie in Schritt 4 oben (**Das Upgrade prüfen**). Dessen Befehle verwenden `KANAP_HOST` und `ADMIN_EMAIL` vom Anfang dieser Seite: Setzen Sie diese in einem neuen Terminal zuerst. Die wiederhergestellte Datenbank enthält die Konten und Passwörter zum Zeitpunkt der Sicherung: Ein seitdem geändertes Passwort hat wieder seinen früheren Wert. Der Smoke-Test braucht daher das Passwort, das bei der Sicherung gültig war.

Checken Sie die vorherige Version aus, bevor Sie Kadratis starten: Ein Start mit der neueren Version würde ihre Migrationen erneut auf der wiederhergestellten Datenbank ausführen.

Bleiben Sie nach dem Zurücksetzen auf dem Tag der Version, zu der Sie zurückgekehrt sind. Das `git checkout stable` des Upgrade-Verfahrens (dessen Schritt 3) bringt den Checkout beim nächsten Upgrade zurück auf den Branch. Der Checkout (`git describe --tags`) und die laufende API (`/api/config/public`, siehe [Welche Version läuft](#upgrade-verfahren)) müssen dieselbe Version zeigen. Weichen sie ab, ändern die nächsten `pull` und `up -d` die laufende Version.

### Upgrade mit einem eigenen Migrationsschritt

Das obige Verfahren ändert sich nicht: Der API-Container führt die Migrationen beim Start aus. Das Kubernetes-Chart führt sie in einem Container des API-Pods vor der API aus: Sein Upgrade steht in [Installation auf Kubernetes](installation-kubernetes.md#upgrade). Wenn Sie die Images mit einem eigenen Orchestrator und die Migrationen als eigenen Schritt betreiben (siehe [Die Images selbst betreiben](configuration.md#running-the-images-yourself)), läuft ein Upgrade in dieser Reihenfolge ab:

1. Sichern Sie, wie in Schritt 2.
2. Stoppen Sie die API der laufenden Version: Skalieren Sie ihre Instanzen auf null. Die Migrationen einer Version können entfernen, was die vorherige Version liest (eine Spalte, eine Tabelle), also darf die vorherige Version nicht auf dem neuen Schema arbeiten. Das ist dieselbe Unterbrechung wie beim Upgrade mit Compose, bei dem der alte API-Container stoppt, bevor der neue migriert.
3. Führen Sie den Migrationsschritt mit dem Image der neuen Version aus: `node scripts/migrate-and-start.js --migrate-only`, mit derselben `DATABASE_URL` wie die API und ohne `SKIP_MIGRATIONS`. Warten Sie, bis er mit `0` endet. Bei `1` nennt sein Protokoll die Ursache, und keine der Migrationen dieses Laufs ist angewendet: Beheben Sie die Ursache und führen Sie den Schritt erneut aus, oder starten Sie wieder die vorherige Version.
4. Starten Sie die API der neuen Version mit `SKIP_MIGRATIONS=true` und die Web-Container der neuen Version. Jede API-Instanz erhält Verkehr, sobald `/health/ready` mit `200` antwortet.

Eine API-Instanz der neuen Version, die startet, bevor Schritt 3 beendet ist, antwortet auf `/health/ready` mit `503` und erhält keinen Verkehr, bis die Migrationen gelaufen sind, und erhält ihn danach ohne Neustart. Zwei gleichzeitig gestartete Migrationsschritte, oder ein Migrationsschritt und eine API ohne `SKIP_MIGRATIONS`, kommen nacheinander an die Reihe: Der wartende meldet es in seinem Protokoll (`Another instance holds the migration lock, waiting...`), und der spätere wendet nichts an.

## Versionsunterstützung

Kadratis ist eine Lösung, die sich schnell weiterentwickelt. Versionen erscheinen etwa einmal im Monat, und wir empfehlen, mindestens monatlich zu aktualisieren.
Bei Kunden mit Supportvertrag kann vor der Bearbeitung einer Supportanfrage ein Upgrade auf die neueste Version verlangt werden.

## Sicherung und Wiederherstellung

Sichern Sie drei Dinge: die Datenbank, die Dateien im Speicher und die Konfiguration. Die folgenden Befehle passen zum [Installationsbeispiel](installation-example.md): PostgreSQL und RustFS auf dem Server. Bei einem verwalteten PostgreSQL-Dienst oder einem S3-Anbieter verwenden Sie deren Snapshots, Versionierung oder Replikation und sichern trotzdem die Konfiguration.

**Das Sicherungsverzeichnis vorbereiten** (einmalig). Es enthält personenbezogene Daten und Geheimnisse: Nur `root` und `postgres` können es lesen. `postgres` schreibt die Datenbank-Dumps in `db/` und kann sonst nichts ändern: Die Kopien, die `root` anlegt, laufen daher nie über einen Pfad, den `postgres` kontrolliert.

```bash
sudo install -d -o root -g postgres -m 0710 /var/backups/kanap
sudo install -d -o postgres -g postgres -m 0700 /var/backups/kanap/db
sudo install -d -m 0700 /var/backups/kanap/files /var/backups/kanap/config
```

**Ein Server, der mit einer früheren Fassung dieser Seite vorbereitet wurde,** hat ein `/var/backups/kanap`, das `postgres` gehört, mit den Dumps auf oberster Ebene. `postgres` könnte dann `files` oder `config` durch einen Link ersetzen, dem `root` folgen würde. Übergeben Sie das Verzeichnis an `root`, verschieben Sie die Dumps nach `db/` und schreiben Sie dann die Cron-Datei neu (unten):

```bash
sudo chown root:postgres /var/backups/kanap
sudo chmod 0710 /var/backups/kanap
sudo find /var/backups/kanap -mindepth 1 -maxdepth 1 -type d -name 'before-upgrade-*' -exec chown root:postgres {} + -exec chmod 0710 {} +
sudo install -d -o postgres -g postgres -m 0700 /var/backups/kanap/db
sudo find /var/backups/kanap -maxdepth 1 -type f -name 'db-*.dump' -exec mv -t /var/backups/kanap/db/ {} +
```

**Datenbank.** `pg_dump -Fc` schreibt einen komprimierten Dump, den `pg_restore` wieder einliest.

```bash
sudo -u postgres pg_dump -Fc -f /var/backups/kanap/db/db-$(date +%F).dump kanap
sudo -u postgres pg_restore --list /var/backups/kanap/db/db-$(date +%F).dump | head -5
```

**Dateien.** Das Werkzeug `rc` aus dem Installationsbeispiel kopiert den Bucket in ein Verzeichnis. Es verwendet den Alias `kanapstore`, den die Installation in der Konfiguration von root angelegt hat. Die Kopie spiegelt den Bucket: In Kadratis gelöschte Dateien verschwinden beim nächsten Lauf auch aus ihr. Die Kopie entsteht über die S3-Schnittstelle des Speichers und enthält die Dateien daher unverschlüsselt. Schützen Sie das Verzeichnis entsprechend.

```bash
sudo rc mirror --overwrite --remove kanapstore/kanap-files /var/backups/kanap/files
```

Für jeden anderen S3-Speicher erledigt `rclone` dieselbe Aufgabe (`sudo apt-get install -y rclone`). Ersetzen Sie die Beispielwerte durch die Ihres Speichers. `sudo` gibt nur die Variablen weiter, die `KEEP` nennt, und schreibt ihre Werte in das Systemprotokoll. Die beiden Schlüssel werden daher in der `sudo`-Shell an den Eingabeaufforderungen eingegeben (`AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY` aus `.env`). `rclone check` vergleicht dann die Kopie mit dem Bucket:

```bash
export RCLONE_S3_PROVIDER=Other
export RCLONE_S3_ENDPOINT='https://s3.example.com'   # S3_ENDPOINT aus .env, so wie der Server ihn erreicht
export RCLONE_S3_REGION='us-east-1'                   # S3_REGION aus .env
export RCLONE_S3_FORCE_PATH_STYLE=true                # S3_FORCE_PATH_STYLE aus .env
export BUCKET=kanap-files                             # S3_BUCKET aus .env
export DEST=/var/backups/kanap/files
KEEP=RCLONE_S3_PROVIDER,RCLONE_S3_ENDPOINT,RCLONE_S3_REGION,RCLONE_S3_FORCE_PATH_STYLE,BUCKET,DEST
sudo --preserve-env="$KEEP" bash -c '
  read -rp "Access key: " RCLONE_S3_ACCESS_KEY_ID
  read -rsp "Secret key: " RCLONE_S3_SECRET_ACCESS_KEY; echo
  export RCLONE_S3_ACCESS_KEY_ID RCLONE_S3_SECRET_ACCESS_KEY
  rclone sync ":s3:${BUCKET}" "$DEST" && rclone check ":s3:${BUCKET}" "$DEST"'
```

`rclone check` endet mit `0 differences found`. rclone kann außerdem `Config file "/root/.config/rclone/rclone.conf" not found - using defaults` ausgeben: Die Variablen ersetzen diese Datei. Verwenden Sie `RCLONE_S3_PROVIDER=AWS` für AWS S3. Für RustFS auf dem Server ist der Endpunkt `http://172.17.0.1:9000`: `host.docker.internal` existiert nur in den Containern.

**Konfiguration.** Bewahren Sie eine Kopie von `/opt/kanap/.env` und von `/etc/default/rustfs` auf. Die erste enthält alle Geheimnisse der Installation, einschließlich `SETTINGS_ENCRYPTION_SECRET` (oder seines früheren Namens `AI_SETTINGS_ENCRYPTION_SECRET`), wenn Sie es verwenden. Die zweite enthält den Verschlüsselungsschlüssel von RustFS: Mit ihm verschlüsselte Dateien sind ohne ihn nicht lesbar. Bewahren Sie auch die nginx-Site-Datei (`/etc/nginx/sites-available/kanap`) und die Zertifikatsdateien auf.

```bash
sudo cp -p /opt/kanap/.env /etc/default/rustfs /var/backups/kanap/config/
```

**Täglich, mit 30 Tagen Historie.** Diese cron-Datei führt die drei Sicherungen nachts aus und löscht Datenbank-Dumps, die älter als 30 Tage sind. Sie schreibt einen Dump pro Tag; die Kopie der Dateien und die Kopie der Konfiguration behalten den jeweils neuesten Stand.

```bash
sudo tee /etc/cron.d/kanap-backup >/dev/null <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 2 * * * postgres pg_dump -Fc -f /var/backups/kanap/db/db-$(date +\%F).dump kanap
30 2 * * * root rc mirror --overwrite --remove kanapstore/kanap-files /var/backups/kanap/files
45 2 * * * root cp -p /opt/kanap/.env /etc/default/rustfs /var/backups/kanap/config/
0 3 * * * postgres find /var/backups/kanap/db -maxdepth 1 -name 'db-*.dump' -mtime +30 -delete
EOF
```

**Die Sicherung vom Server wegkopieren.** Eine Sicherung auf derselben Festplatte übersteht den Verlust des Servers nicht. Die [nächtliche verschlüsselte Sicherung](#nachtliche-verschlusselte-sicherung-in-einen-s3-bucket) weiter unten sendet die Datenbank, die Dateien und die Konfiguration jede Nacht in einen S3-Bucket. Mit einem anderen Werkzeug kopieren Sie `/var/backups/kanap` täglich auf einen anderen Rechner, zum Beispiel mit `rsync -a /var/backups/kanap/ <user>@<backup host>:<directory>/` aus einem geplanten Job. Die Kopie enthält Geheimnisse und personenbezogene Daten: Schützen Sie ihr Ziel.

**Testen Sie alle paar Monate eine Wiederherstellung** auf einem Ersatzserver, damit Sie wissen, dass die Sicherungen funktionieren, bevor Sie sie brauchen.

### Nächtliche verschlüsselte Sicherung in einen S3-Bucket

Das Skript `infra/backup/kadratis-backup` läuft jede Nacht und legt drei Objekte in einem Ordner ab, der nach Datum und Uhrzeit (UTC) benannt ist: `database.dump.age` (die Datenbank, wie `pg_dump -Fc` sie schreibt), `attachments.tar.age` (alle Dateien des Speichers) und `config.tar.age` (die Konfigurationsdateien). `age` verschlüsselt sie für Ihren öffentlichen Schlüssel, bevor sie den Server verlassen. Mit dem weiter unten beschriebenen Schreibbenutzer lädt der Server hoch und listet auf, kann das Abgelegte aber weder lesen noch löschen. Jede Nacht lädt alle Dateien des Speichers erneut hoch.

**Den Bucket vorbereiten.** Nutzen Sie einen S3-Dienst bei einem anderen Anbieter als dem, der Ihren Server hostet:

- Ein Bucket nur für diese Sicherung, mit aktivierter Versionierung und Objektsperre, im Compliance-Modus, mit einer Standard-Aufbewahrung von der Anzahl Tage, die Sie behalten möchten (zum Beispiel 30). Im Compliance-Modus kann niemand ein Objekt löschen oder seine Aufbewahrung vor dem Ablaufdatum verkürzen, auch nicht der Eigentümer des Buckets.
- Eine Lebenszyklusregel, die die Objekte und ihre älteren Versionen löscht, sobald die Aufbewahrung abgelaufen ist (zum Beispiel nach 31 Tagen) und unvollendete Uploads in mehreren Teilen abbricht (eine Nacht, die während des Hochladens stoppt, hinterlässt Teile, die berechnet werden).
- Ein Schreibbenutzer für den Server, auf diesen Bucket beschränkt, mit nur diesen Aktionen: `s3:PutObject`, `s3:ListBucket` und `s3:AbortMultipartUpload`. `s3:PutObject` deckt auch das Hochladen in mehreren Teilen ab, das große Objekte nutzen.
- Ein Lesebenutzer für Wiederherstellungen, auf diesen Bucket beschränkt: `s3:GetObject`, `s3:GetObjectVersion` (wo der Anbieter diese Aktion hat), `s3:GetObjectRetention`, `s3:ListBucket` und `s3:ListBucketVersions`.

Dieser Schreibbenutzer genügt mit dem `rclone` der Distribution. `rclone` vor 1.61 (Ubuntu 24.04 liefert 1.60) fügt jedem Upload einen ACL-Header hinzu, und eine Richtlinie, die dem Schreibbenutzer zusätzlich ACL-Schreibvorgänge verweigert, lehnt diese Uploads ab. Installieren Sie in diesem Fall `rclone` 1.61 oder neuer ([rclone-Installation](https://rclone.org/install/)), oder verweigern Sie die ACL-Schreibvorgänge nicht.

Notieren Sie den Endpunkt (mit `https://`), die Region und den Namen des Buckets. Nur die Schlüssel des Schreibbenutzers kommen auf den Server. Die Schlüssel des Bucket-Eigentümers und des Lesebenutzers bleiben woanders.

**Den Verschlüsselungsschlüssel erzeugen**, auf einem anderen Rechner als dem Server, auf dem `age` installiert ist:

```bash
age-keygen -o kadratis-backup-key.txt
```

Der Befehl gibt `Public key: age1...` aus: Der Server braucht diesen öffentlichen Schlüssel. Die Datei enthält den privaten Schlüssel. Er bleibt außerhalb des Servers, außer während einer [Wiederherstellung](#wiederherstellen), und verlässt ihn danach wieder. Ohne ihn lässt sich keine Sicherung lesen: Bewahren Sie zwei Kopien an zwei getrennten sicheren Orten auf. `age-keygen -y kadratis-backup-key.txt` gibt den öffentlichen Schlüssel erneut aus.

**Das Skript installieren**, auf dem Server:

```bash
sudo apt-get install -y rclone age
cd /opt/kanap
sudo install -m 0755 -o root -g root infra/backup/kadratis-backup /usr/local/sbin/kadratis-backup
sudo install -m 0644 -o root -g root infra/backup/kadratis-backup.service infra/backup/kadratis-backup.timer /etc/systemd/system/
sudo install -m 0600 -o root -g root infra/backup/kadratis-backup.env.example /etc/kadratis-backup.env
sudo nano /etc/kadratis-backup.env
sudo systemctl daemon-reload
```

Jede Einstellung in `/etc/kadratis-backup.env` hat einen Kommentar. Für das [Installationsbeispiel](installation-example.md):

- `BACKUP_AGE_RECIPIENTS`: der öffentliche Schlüssel `age1...`.
- `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION` und `BACKUP_S3_BUCKET`: die des Buckets. `BACKUP_S3_ACCESS_KEY_ID` und `BACKUP_S3_SECRET_ACCESS_KEY`: die Schlüssel des Schreibbenutzers. `BACKUP_S3_PREFIX` benennt den Ordner im Bucket (standardmäßig `kadratis`).
- `BACKUP_DB_NAME=kanap`.
- `ATTACHMENTS_S3_ENDPOINT=http://172.17.0.1:9000`. `ATTACHMENTS_S3_REGION`, `ATTACHMENTS_S3_BUCKET`, `ATTACHMENTS_S3_ACCESS_KEY_ID` und `ATTACHMENTS_S3_SECRET_ACCESS_KEY`: `S3_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY` aus `/opt/kanap/.env`.
- `BACKUP_CONFIG_FILES` nennt `/opt/kanap/.env` und `/etc/default/rustfs`. Fügen Sie die nginx-Site-Datei und die Zertifikatsdateien hinzu, durch Leerzeichen getrennt, um sie ebenfalls zu sichern. Ein Pfad, der ein Link ist, wird mit dem Inhalt gesichert, auf den er zeigt (zum Beispiel die Zertifikate in `/etc/letsencrypt/live/`).

Der letzte Teil der Datei prüft die Serversicherungen von Hetzner Cloud: Lassen Sie ihn leer, außer Ihr Server läuft dort mit aktivierten Sicherungen. Diese Prüfung braucht `jq` (`sudo apt-get install -y jq`). Das Skript verweigert den Start, wenn andere Benutzer die Datei lesen können, wenn sie einen privaten Schlüssel (`AGE-SECRET-KEY-...`) oder eine unbekannte Einstellung enthält.

**Nach einem Upgrade** prüfen Sie, ob die installierten Kopien zur neuen Version passen:

```bash
cd /opt/kanap
cmp infra/backup/kadratis-backup /usr/local/sbin/kadratis-backup
cmp infra/backup/kadratis-backup.service /etc/systemd/system/kadratis-backup.service
cmp infra/backup/kadratis-backup.timer /etc/systemd/system/kadratis-backup.timer
```

Keine Ausgabe heißt: Sie passen. Eine Zeile wie `... differ: byte 1201, line 40` nennt eine Datei, die das Upgrade geändert hat: Führen Sie ihre `install`-Zeile erneut aus, dann `sudo systemctl daemon-reload`. Das Changelog nennt jede neue Einstellung.

**Die erste Nacht von Hand starten.** Der erste Befehl kehrt zurück, wenn die Nacht beendet ist:

```bash
sudo systemctl start kadratis-backup.service
sudo journalctl -u kadratis-backup.service -o cat --since -10min
```

Das Journal zeigt die Schritte, dann `stored and listed`:

```
kadratis-backup: backup 2026-11-14T092950Z started
kadratis-backup: database: 2.4MB encrypted in 0 s
kadratis-backup: attachments: 303 files, 301MB copied, 301MB encrypted in 2 s
kadratis-backup: configuration: 2 paths, 11KB encrypted
kadratis-backup: upload: 3 objects in 26 s
kadratis-backup: backup 2026-11-14T092950Z stored and listed in 28 s
```

Zwei `pam_unix`-Zeilen zum Benutzer `postgres` gehören zum Datenbankschritt: Sie sind normal.

**Den Timer aktivieren.**

```bash
sudo systemctl enable --now kadratis-backup.timer
systemctl list-timers kadratis-backup.timer
```

Die Liste zeigt den nächsten Lauf. Die Sicherung startet jede Nacht um 02:00 Uhr Serverzeit, plus bis zu 20 Minuten. Eine Nacht, die verpasst wurde, während der Server aus war, läuft beim nächsten Start.

**Monitoring (optional).** Setzen Sie `BACKUP_SUCCESS_URL` auf die Adresse eines Monitoring-Dienstes, der alarmiert, wenn ein erwarteter Aufruf ausbleibt. Das Skript ruft sie auf, sobald die Nacht abgelegt und aufgelistet ist. Eine fehlgeschlagene Nacht ruft nichts auf.

**Die Sicherung von einem anderen Rechner prüfen**, dem, der den privaten Schlüssel hat, mit installiertem `rclone` und `age`. Setzen Sie die Leseschlüssel einmal pro Terminal: Die Werte sind die Ihres Buckets, die Schlüssel des Lesebenutzers tippen Sie an den Eingabeaufforderungen.

```bash
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_BACKUP_TYPE=s3 RCLONE_CONFIG_BACKUP_PROVIDER=Other
export RCLONE_CONFIG_BACKUP_ENDPOINT='https://s3.example.com'   # BACKUP_S3_ENDPOINT
export RCLONE_CONFIG_BACKUP_REGION='us-east-1'                  # BACKUP_S3_REGION
export RCLONE_CONFIG_BACKUP_FORCE_PATH_STYLE=true
BUCKET=example-backup-bucket                                    # BACKUP_S3_BUCKET
PREFIX=kadratis                                                 # BACKUP_S3_PREFIX
read -rp 'Read access key: ' RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID
read -rsp 'Read secret key: ' RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY; echo
export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY
rclone lsf --dirs-only "backup:$BUCKET/$PREFIX/"
```

Der letzte Befehl listet einen Ordner pro Nacht. Eine vollständige Nacht enthält drei Objekte, und `config.tar.age` wird zuletzt hochgeladen: Eine Nacht, die während des Hochladens stoppt, hinterlässt einen Ordner mit einem oder zwei Objekten. Wählen Sie eine Nacht mit ihren drei Objekten, listen Sie dann diese Objekte auf, zeigen Sie ihre Sperre an und entschlüsseln Sie den Anfang der Datenbank:

```bash
NIGHT=2026-11-14T092950Z   # a folder of the list, without the final /
rclone lsf --format sp "backup:$BUCKET/$PREFIX/$NIGHT/"
for f in database.dump.age attachments.tar.age config.tar.age; do
  printf 'user = "%s:%s"\n' "$RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID" "$RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY" \
    | curl -sS -K - -I --aws-sigv4 "aws:amz:${RCLONE_CONFIG_BACKUP_REGION}:s3" \
      "${RCLONE_CONFIG_BACKUP_ENDPOINT}/${BUCKET}/${PREFIX}/${NIGHT}/${f}" | grep -i '^x-amz-object-lock'
done
rclone cat "backup:$BUCKET/$PREFIX/$NIGHT/database.dump.age" | age -d -i kadratis-backup-key.txt | head -c 5; echo
```

Die Liste zeigt Größe und Namen der drei Objekte. Jedes Objekt zeigt `x-amz-object-lock-mode: COMPLIANCE` und das Datum, bis zu dem es gesperrt ist. Die letzte Zeile gibt `PGDMP` aus, den Anfang eines Datenbank-Dumps.

**Grenzen.**

- Volumen: Jede Nacht lädt alle Dateien des Speichers hoch. Der Bucket hält eine vollständige Kopie pro Aufbewahrungstag. Während der Nacht braucht der Server freien Platz für die doppelte Größe der Dateien, und die Dauer des Hochladens wächst mit dieser Größe.
- Das Skript hält eine Kopie der Dateien in `/var/lib/kadratis-backup/files`, unverschlüsselt, wie die Dateikopie der lokalen Sicherung. Es legt `/var/lib/kadratis-backup` mit Modus 700 an und lehnt ein Arbeitsverzeichnis ab, das ein Link ist, einem anderen Konto gehört oder für andere Benutzer beschreibbar ist.
- Die lokale Kopie folgt dem Bucket des Speichers, bis sie keine Datei mehr enthält: Ein absichtlich geleerter Bucket ergibt eine Nacht mit `attachments: 0 files`. Ein Bucket, der nicht gelesen werden kann (falscher Name, falsche Schlüssel oder Adresse), stoppt die Nacht im Schritt `attachments` und löscht nichts aus der lokalen Kopie.
- Ein vom Bucket abgelehnter Upload stoppt die Nacht beim Schritt `upload`. Mit `rclone` vor 1.61 und einer Richtlinie, die ACL-Schreibvorgänge verweigert, meldet das Journal `ERROR : database.dump.age: Failed to copy: AccessDenied: Access Denied.` (siehe „Den Bucket vorbereiten“ in [Nächtliche verschlüsselte Sicherung in einen S3-Bucket](#nachtliche-verschlusselte-sicherung-in-einen-s3-bucket)).
- Eine fehlgeschlagene Nacht endet mit dem Exit-Code 1, der Zeile `backup FAILED during step '...'` im Journal, `failed` in `systemctl status kadratis-backup.service` und keinem Aufruf von `BACKUP_SUCCESS_URL`.

### Vor einem Upgrade

Erstellen Sie vor jedem Upgrade eine vollständige Sicherung in einem eigenen, datierten Verzeichnis, zum Beispiel `/var/backups/kanap/before-upgrade-20261009-1400/`. Es enthält `db/db.dump`, `files/` und `config/`. Die tägliche Sicherung schreibt andere Namen und überschreibt dieses Verzeichnis daher nie. Auf einem Server, auf dem `/var/backups/kanap` noch nicht existiert, [bereiten Sie zuerst das Sicherungsverzeichnis vor](#sicherung-und-wiederherstellung).

```bash
B=/var/backups/kanap/before-upgrade-$(date +%Y%m%d-%H%M)
sudo install -d -o root -g postgres -m 0710 "$B"
sudo install -d -o postgres -g postgres -m 0700 "$B/db"
sudo install -d -m 0700 "$B/files" "$B/config"
sudo -u postgres pg_dump -Fc -f "$B/db/db.dump" kanap
sudo -u postgres pg_restore --list "$B/db/db.dump" | head -5
sudo rc mirror --overwrite --remove kanapstore/kanap-files "$B/files"
sudo cp -p /opt/kanap/.env /etc/default/rustfs "$B/config/"
echo "$B"
```

Die letzte Zeile gibt das Verzeichnis aus. Notieren Sie es: Ein Zurücksetzen stellt daraus wieder her. Bei einem anderen S3-Speicher ersetzen Sie die Zeile `rc mirror` durch den `rclone`-Block aus der obigen Dateisicherung. Führen Sie ihn im selben Terminal nach den anderen Zeilen aus, mit `export DEST="$B/files"` anstelle seiner Zeile `DEST`.

Behalten Sie dieses Verzeichnis, bis die neue Version einige Wochen ohne Probleme gelaufen ist. Das tägliche `find ... -mtime +30 -delete` der cron-Datei entfernt nur alte tägliche Dumps. Löschen Sie ein altes Verzeichnis `before-upgrade-...` selbst: Listen Sie die Verzeichnisse mit `sudo ls /var/backups/kanap/` auf und führen Sie dann `sudo rm -r` gefolgt vom Pfad des Verzeichnisses aus.

### Wiederherstellen

Diese Schritte ersetzen die Datenbank und die Dateien durch den Inhalt einer Sicherung. Führen Sie sie der Reihe nach in einem Terminal aus: Jeder Schritt verwendet die Variablen, die Sie zuerst setzen.

**Die Sicherung wählen.** Listen Sie die Sicherungen auf:

```bash
sudo ls /var/backups/kanap/ /var/backups/kanap/db/
```

Die Liste zeigt die Verzeichnisse `before-upgrade-...` und die täglichen Dumps (`db-YYYY-MM-DD.dump`). Um eine vor einem Upgrade erstellte Sicherung wiederherzustellen, setzen Sie ihr Verzeichnis:

```bash
BACKUP=/var/backups/kanap/before-upgrade-20261009-1400   # Ihr Verzeichnis
DUMP="$BACKUP/db/db.dump"
FILES="$BACKUP/files"
```

Ein Verzeichnis, das mit einer früheren Fassung dieser Seite angelegt wurde, enthält seinen Dump unter `$BACKUP/db.dump`: Setzen Sie `DUMP` auf diesen Pfad.

Um stattdessen eine tägliche Sicherung wiederherzustellen, setzen Sie den Dump dieses Tages. Die tägliche Kopie der Dateien enthält den neuesten Stand der Dateien:

```bash
DUMP=/var/backups/kanap/db/db-2026-10-09.dump   # Ihr Datum
FILES=/var/backups/kanap/files
```

Um eine Nacht der [verschlüsselten Sicherung](#nachtliche-verschlusselte-sicherung-in-einen-s3-bucket) wiederherzustellen, laden Sie sie auf dem Server herunter und entschlüsseln sie dort. Auf einem neuen Server installieren Sie zuerst `rclone` und `age` (`sudo apt-get install -y rclone age`). Kopieren Sie die Datei mit dem privaten Schlüssel in Ihr Home-Verzeichnis auf dem Server (zum Beispiel mit `scp`). Setzen Sie die Leseschlüssel mit dem ersten Block von „Die Sicherung von einem anderen Rechner prüfen“ (in [Nächtliche verschlüsselte Sicherung in einen S3-Bucket](#nachtliche-verschlusselte-sicherung-in-einen-s3-bucket)), in diesem Terminal. Dann:

```bash
NIGHT=2026-11-14T092950Z   # the folder of the night to restore
rclone copy "backup:$BUCKET/$PREFIX/$NIGHT/" ~/kadratis-night/
BACKUP=/var/backups/kanap-restore-$NIGHT
sudo install -d -o root -g postgres -m 0710 "$BACKUP"
sudo install -d -o postgres -g postgres -m 0700 "$BACKUP/db"
sudo install -d -m 0700 "$BACKUP/files" "$BACKUP/config"
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/database.dump.age | sudo -u postgres tee "$BACKUP/db/db.dump" >/dev/null
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/attachments.tar.age | sudo tar -xf - -C "$BACKUP/files"
age -d -i ~/kadratis-backup-key.txt ~/kadratis-night/config.tar.age | sudo tar -xf - -C "$BACKUP/config"
DUMP="$BACKUP/db/db.dump"
FILES="$BACKUP/files"
```

`$BACKUP/config` enthält die Konfigurationsdateien unter ihrem vollständigen Pfad (`opt/kanap/.env`, `etc/default/rustfs`). Auf einem neuen Server kopieren Sie sie an ihren Platz, bevor Sie Kadratis installieren. Sobald Kadratis wieder läuft, entfernen Sie den Schlüssel und die heruntergeladenen Objekte vom Server (`shred -u ~/kadratis-backup-key.txt` und `rm -r ~/kadratis-night`) und schließen das Terminal: Die Leseschlüssel verschwinden mit ihm. Löschen Sie `$BACKUP`, wenn Sie es nicht mehr brauchen.

Die Schreibschlüssel können ein neues Objekt unter einem vorhandenen Namen hochladen, und die Versionierung behält das frühere. Lässt sich eine Nacht nicht entschlüsseln, listen Sie die Versionen ihrer Objekte auf und laden Sie die Nacht so herunter, wie sie zu einem bestimmten Zeitpunkt war (UTC, nach der Nacht und vor dem Ersetzen), anstelle der `rclone copy`-Zeile oben:

```bash
rclone lsf --s3-versions --format tsp "backup:$BUCKET/$PREFIX/$NIGHT/"
rclone copy --s3-version-at 2026-11-14T09:46:22Z "backup:$BUCKET/$PREFIX/$NIGHT/" ~/kadratis-night/
```

Laden Sie den Ordner mit `rclone copy` herunter: `rclone copyto --s3-version-at` auf ein einzelnes Objekt kopiert nichts und meldet keinen Fehler.

**Datenzugriff nach Bereich.** Stammt die Sicherung von einem Server, der den [Datenzugriff nach Bereich](installation.md#optional-data-scoped-access) nutzt, muss die Rolle `kanap_data_limited` vor Schritt 1 existieren. Dieser Befehl gibt `1` aus, wenn sie existiert:

```bash
sudo -u postgres psql -XAtc "SELECT count(*) FROM pg_roles WHERE rolname = 'kanap_data_limited'"
```

Bei `0` führen Sie zuerst das Skript dieses Abschnitts aus. Auf einem neuen Server führen Sie es nach dem Anlegen der Rolle `kanap` aus, mit `-d postgres`, da die Datenbank `kanap` noch nicht existiert.

**1. Die Datenbank wiederherstellen.** Dieser Block stoppt Kadratis, legt die Datenbank im Besitz der Anwendungsrolle neu an und spielt den Dump ein. Er führt nichts aus, solange die Dump-Datei nicht existiert und `pg_restore` sie nicht lesen kann:

```bash
cd /opt/kanap
sudo test -s "$DUMP" \
  && sudo -u postgres pg_restore --list "$DUMP" </dev/null >/dev/null \
  && docker compose -f infra/compose.onprem.yml down \
  && sudo -u postgres psql -X -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS kanap' \
  && sudo -u postgres psql -X -v ON_ERROR_STOP=1 -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0' \
  && sudo -u postgres pg_restore -d kanap "$DUMP" </dev/null \
  && echo 'Database restored' \
  || echo 'Stopped. Read the message above; with no message, DUMP is empty or the file is missing.'
```

Die letzte Zeile lautet `Database restored`. Lautet sie `Stopped`, ist nach dem fehlgeschlagenen Befehl nichts mehr gelaufen.

Führen Sie `pg_restore` als `postgres` und ohne `--no-owner` aus. Der Dump hält den Eigentümer jedes Objekts fest (`kanap`), daher gibt die Wiederherstellung die Tabellen mit ihren Einstellungen zur Sicherheit auf Zeilenebene an die Anwendungsrolle zurück. Mit `--no-owner` gehörten die Tabellen `postgres`, und die API könnte sie nicht verwenden. Die Rolle `kanap` muss existieren: Legen Sie sie auf einem neuen Server vor diesem Schritt wie in [Schritt 4 des Installationsbeispiels](installation-example.md#4-postgresql) an.

**Ohne die Rolle wiederhergestellt.** Fehlt `kanap_data_limited`, meldet `pg_restore` für jedes Recht und jede Zugriffsregel der Rolle einen Fehler, mehrere Hundert: `role "kanap_data_limited" does not exist`, dann `policy "..._data_access_..." does not exist`. Es endet mit `errors ignored on restore: N`, und der Block zeigt `Stopped`. Der Rest der Datenbank ist wiederhergestellt. Legen Sie die Rolle mit dem Skript aus [Datenzugriff nach Bereich](installation.md#optional-data-scoped-access) an und fahren Sie mit Schritt 2 fort: Beim Start der API (Schritt 4) setzt sie die Rechte und Zugriffsregeln der Rolle wieder. Dasselbe gilt für einen Dump mit `pg_dump --no-privileges`, der die Rechte weglässt. Begrenzte Personen werden abgewiesen, bis die API mit vorhandener Rolle gestartet ist.

**2. Die Dateien wiederherstellen.** Die Kopie ersetzt den Inhalt des Buckets. Der Befehl läuft nur, wenn die Kopie existiert:

```bash
sudo test -d "$FILES" \
  && sudo rc mirror --overwrite --remove "$FILES" kanapstore/kanap-files \
  && echo 'Files restored' \
  || echo 'Files not restored. Read the message above; with no message, FILES is empty or the directory is missing.'
```

Ging auch der Speicher verloren, richten Sie ihn vor diesem Schritt wie in [Schritt 5 des Installationsbeispiels](installation-example.md#5-objektspeicher-rustfs) neu ein, mit derselben `/etc/default/rustfs`.

**3. Das Ergebnis prüfen.** Die erste Abfrage gibt `0` aus (keine Tabelle im Besitz einer anderen Rolle) und die zweite eine Zahl größer als `0` (die Tabellen mit Sicherheit auf Zeilenebene):

```bash
sudo -u postgres psql -d kanap -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'kanap'"
sudo -u postgres psql -d kanap -Atc "SELECT count(*) FROM pg_class WHERE relrowsecurity AND relforcerowsecurity"
```

**4. Kadratis starten.**

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d --wait
```

Führen Sie dann den Smoke-Test aus [Das Upgrade prüfen](#upgrade-verfahren) aus und öffnen Sie Kadratis in einem Browser. Konten und Passwörter entsprechen dem Stand der Sicherung: Melden Sie sich mit dem Passwort an, das damals gültig war.

## Image für Wartungswerkzeuge

Das API-Image enthält nur die kompilierte Anwendung. Ein Wartungsbefehl, der TypeScript braucht, etwa `npm run typeorm`, läuft in einem zweiten Image derselben Version, `kadratis-api-tools`. Der Dienst `tools` von `infra/compose.onprem.yml` verwendet es, mit derselben `.env`, demselben Zugang zu `host.docker.internal` und demselben Zertifikatsverzeichnis wie die API (siehe [Zertifikate einer internen Zertifizierungsstelle](configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle)). `up` startet ihn nie. Der erste `run` lädt das Image herunter. Dieses Beispiel listet die Migrationen auf und zeigt, ob sie angewendet sind:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml run --rm tools npm run typeorm -- migration:show
```

Es dauert etwa eine halbe Minute, bis die Liste erscheint: Der Befehl kompiliert zuerst die TypeScript-Quellen.

## PostgreSQL-Einstellungen

Die Standardwerte von PostgreSQL sind für eine kleine Maschine ausgelegt. `infra/postgres/kanap-pg-tune.sh` gibt Einstellungen passend zum Arbeitsspeicher Ihres Servers aus (Arbeitsspeicher, SSD-Kosten, Protokoll langsamer Anweisungen, Anweisungsstatistiken). Führen Sie es auf dem PostgreSQL-Server aus und lesen Sie die Datei, bevor Sie sie anwenden: Ihr Kopf erklärt jeden Wert. Das Installationsbeispiel wendet sie in [Schritt 4](installation-example.md#postgresql-fur-diesen-server-dimensionieren) an.

```bash
cd /opt/kanap
PGVER=18   # 16 unter Ubuntu 24.04
# Die Bibliotheken, die PostgreSQL bereits vorlädt (oft keine): Das Skript behält sie bei.
CURRENT=$(sudo -u postgres psql -XAtc 'SHOW shared_preload_libraries')
# PostgreSQL auf demselben Server wie Kadratis (--dedicated ergänzen, wenn es den Server für sich allein hat)
sh infra/postgres/kanap-pg-tune.sh --preload "$CURRENT" | sudo tee /etc/postgresql/${PGVER}/main/conf.d/kanap.conf >/dev/null
sudo systemctl restart postgresql
sudo -u postgres psql -d kanap -c 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements'
```

Hat die Datenbank die Erweiterung bereits, wie nach dem Installationsbeispiel, gibt der letzte Befehl `NOTICE:  extension "pg_stat_statements" already exists, skipping` aus. Das ist erwartet.

Zwei Prüfungen vor dem Neustart, beide vom Skript erledigt, das die Zeile `shared_preload_libraries` auskommentiert schreibt, wenn eine davon fehlschlägt:

- **Die Liste der vorgeladenen Bibliotheken.** `shared_preload_libraries` ist eine einzige Liste, und der Wert in `kanap.conf` ersetzt den in `postgresql.conf`. Ohne `--preload` stellen Sie den Wert von `SHOW shared_preload_libraries` selbst voran (zum Beispiel `'pg_cron,pg_stat_statements'`) und entfernen dann das `#`.
- **Die Bibliothek selbst.** PostgreSQL startet nicht, wenn eine vorgeladene Bibliothek fehlt. Unter Debian und Ubuntu wird sie mit PostgreSQL ausgeliefert; unter RHEL und abgeleiteten Systemen installieren Sie das contrib-Paket (`postgresql16-contrib`). Prüfen Sie mit `ls "$(pg_config --pkglibdir)/pg_stat_statements.so"`.

Der Neustart ist einmal nötig, für die Speichereinstellung und die Anweisungsstatistiken: Planen Sie ihn in einem Wartungsfenster ein, denn Kadratis erreicht seine Datenbank nicht, während PostgreSQL neu startet. Anweisungen, die länger als 500 ms dauern, erscheinen danach im PostgreSQL-Protokoll, ohne ihre Parameter (`log_parameter_max_length = 0`: Sie können personenbezogene Daten enthalten). `pg_stat_statements` listet die aufwendigsten Anweisungen:

```sql
SELECT calls, round(mean_exec_time) AS avg_ms, left(query, 80) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;
```

Die Migrationen von Kadratis lassen außerdem den Autovacuum auf den beiden größten Tabellen (Budgetbeträge) früher starten. Das braucht keinen Neustart und keinen Arbeitsspeicher.

## Monitoring

**Health.** Die API antwortet auf `GET /health` an ihrem eigenen Port und auf `GET /api/health` über den Reverse Proxy. Beide liefern `{"status":"ok","text_processing":"ready"}`:

```bash
curl -sSk -w '\n' http://127.0.0.1:8080/health
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
```

`text_processing` lautet nach einem Start einige Sekunden lang `starting`. Es lautet `unavailable`, wenn die API die Verarbeitung formatierter Texte nicht starten konnte: Die API arbeitet weiter, lehnt das Speichern formatierter Texte (Beschreibungen, Kommentare) ab und versucht es alle paar Sekunden erneut. Das API-Protokoll nennt den Grund.

**Readiness.** `GET /health/ready` (`/api/health/ready` über den Proxy) antwortet `{"status":"ok"}`, wenn die Datenbank antwortet und keine Migration aussteht, und sonst `503` mit `{"status":"unavailable"}`. Richten Sie die Readiness-Probe eines Orchestrators darauf, und lassen Sie die Liveness-Probe auf `/health`: Ein Datenbankausfall nimmt die API dann aus dem Betrieb, ohne sie neu zu starten. [Die Images selbst betreiben](configuration.md#running-the-images-yourself) nennt die Einstellungen der Probe und wann die Prüfung die Migrationen liest.

**Container.** `docker compose -f infra/compose.onprem.yml ps` zeigt `healthy` für `api` und `web`, sobald sie antworten. Docker meldet diesen Status nur: Er löst keinen Neustart aus.

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
docker compose -f infra/compose.onprem.yml logs -f api
```

Docker behält pro Container höchstens 5 Protokolldateien zu 10 MB (etwa 50 MB), das Protokoll reicht also nur so weit zurück.

**Wichtige Kennzahlen:**

- Laufende Container (`api`, `web`)
- API-Arbeitsspeicher unter ~1 GB pro API-Prozess
- Datenbankverbindungen
- Speicherbelegung

### Nach einem Neustart

Nichts zu tun: Alles startet von selbst. PostgreSQL und nginx starten als Dienste, der Speicher des Installationsbeispiels startet nach Docker, und Docker startet die Container `api` und `web` wieder. Die API antwortet etwa 10 Sekunden nach dem Hochfahren des Servers. Ist PostgreSQL langsamer als Docker, versucht die API die Datenbank erneut (30 Mal im Abstand von 2 Sekunden). Drei Prüfungen:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml ps
curl -sSk -w '\n' "https://${KANAP_HOST}/api/health"
ss -ltn | grep 172.17.0.1:9000
```

- `ps` zeigt `api` und `web` als `healthy`. In den ersten etwa 30 Sekunden nach dem Hochfahren kann es noch `health: starting` zeigen: Führen Sie den Befehl erneut aus.
- Die Health-Adresse antwortet `{"status":"ok","text_processing":"ready"}`.
- Der letzte Befehl zeigt eine Zeile mit `172.17.0.1:9000`: Der Speicher des Installationsbeispiels lauscht. Bei einem anderen Speicher prüfen Sie ihn auf Ihre eigene Weise.

### API-Metriken für ein Monitoring-Tool

Setzen Sie `OPS_METRICS_TOKEN` in `.env` (mindestens 24 Zeichen, zum Beispiel `openssl rand -hex 32`) und erstellen Sie die API neu (`docker compose -f infra/compose.onprem.yml up -d api`). Ihr Monitoring-Tool kann dann Folgendes lesen:

```bash
OPS_METRICS_TOKEN=$(grep '^OPS_METRICS_TOKEN=' /opt/kanap/.env | cut -d= -f2-)
curl -sSk -w '\n' -H "Authorization: Bearer ${OPS_METRICS_TOKEN}" "https://${KANAP_HOST}/api/ops/metrics"
```

Die Antwort ist JSON. Ohne die Einstellung antwortet die Adresse mit 404. Sie antwortet auch, wenn die API überlastet ist: Die Werte, die die Datenbank brauchen, sind dann mit `db.statsStale` markiert. Die zu beobachtenden Felder:

| Feld | Was es aussagt |
|---|---|
| `health.status` | `ok`, `warn` oder `critical`, nach den folgenden Schwellenwerten. `health.alerts` listet, was nicht stimmt und was zu tun ist |
| `topRoutes` | Anfragen pro Route über 5 Minuten, mit den Antwortzeiten p50, p95 und p99 in Millisekunden |
| `process.eventLoopLagMs.p95` | Wie lange der Haupt-Thread der API Anfragen in der letzten Minute warten ließ (direkt nach einem Start der bisherige Teil einer Minute) |
| `db.pool.inUse`, `db.pool.inUseMax1m`, `db.pool.waitingCount` | Aktuell genutzte Datenbankverbindungen, das Maximum der letzten Minute, Anfragen, die auf eine Verbindung warten |
| `db.pool.wait.p95Ms1m`, `db.pool.wait.failures5m` | Zeit bis zum Erhalt einer Datenbankverbindung; Anfragen, die keine erhalten haben (mit "busy" beantwortet) |
| `windows.5m.statusClasses` | Antworten pro Statusklasse über 5 Minuten |
| `processes`, `aggregate` | Bei mehreren API-Prozessen: jeder einzeln und alle zusammen |

Alarmschwellen (`health` wendet sie an; bei mehreren API-Prozessen auf alle zusammen, beim Datenbank-Pool auf den vollsten). Ein Alarm wird oberhalb der Schwelle ausgelöst:

| Alarm | Warnung | Kritisch | Was zu tun ist |
|---|---|---|---|
| Event-Loop p95 (1 min) | 100 ms | 500 ms | API-Prozesse hinzufügen (`API_WORKERS`), wenn der Server freie Kerne hat |
| Warten auf eine Datenbankverbindung, p95 (1 min) | 50 ms | 1 s | `DB_POOL_MAX` innerhalb von `max_connections` von PostgreSQL erhöhen |
| Genutzte Verbindungen, Höchstwert über 1 min | 90 % des Pools | | Dasselbe |
| Anfragen, die keine Verbindung erhalten haben (5 min) | | jede | Prüfen, dass PostgreSQL läuft und `max_connections` nicht erreicht ist |
| Serverfehler (5 min, ab 20 Anfragen) | 1 % | 5 % | Das API-Protokoll lesen |
| p95 einer Route (5 min, ab 20 Anfragen) | 1 s | 3 s | Mit dem Namen der Route melden; Importe, Exporte und KI-Routen werden nicht gezählt |
| Arbeitsspeicher eines API-Prozesses | 1 GB | | Die API neu starten; melden, wenn es wieder auftritt |

## Fehlerbehebung

Beginnen Sie mit dem API-Protokoll: `docker compose -f infra/compose.onprem.yml logs --no-log-prefix --tail=200 api`.

| Symptom | Prüfen | Lösung |
|---------|-------|----------|
| Container starten nicht | `docker compose -f infra/compose.onprem.yml logs api` | Auf Fehler beim Start prüfen |
| Das Protokoll wiederholt `[entrypoint] DB not ready (attempt N): ...` und zeigt dann `DB not ready after 30 attempts` | Den Text nach `attempt N`, `DATABASE_URL`, `pg_hba.conf`, die Firewall | Die API versucht es 30 Mal im Abstand von 2 Sekunden und stoppt dann. Beheben Sie die in der Meldung genannte Ursache, dann `docker compose -f infra/compose.onprem.yml up -d api` |
| Die obige Meldung lautet `self-signed certificate`, `unable to verify the first certificate` oder `unable to get local issuer certificate` | Das Ende von `DATABASE_URL` | `sslmode=require` prüft das Serverzertifikat vollständig. Verwenden Sie `sslmode=disable` für ein PostgreSQL auf demselben Server. Hat die Zertifizierungsstelle Ihres Unternehmens das Zertifikat signiert, behalten Sie `require` und lassen die API dieser Zertifizierungsstelle vertrauen (siehe [Zertifikate einer internen Zertifizierungsstelle](configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle)). Andernfalls verwenden Sie `sslmode=no-verify` für eine verschlüsselte Verbindung ohne Prüfung. Siehe [Konfiguration](configuration.md#erforderlich-datenbank) |
| Die obige Meldung lautet `The server does not support SSL connections` | Das Ende von `DATABASE_URL` | Verwenden Sie `sslmode=disable` oder aktivieren Sie TLS in PostgreSQL |
| `curl: (6) Could not resolve host` | Den Namen in der Adresse | Der Server löst den Namen über DNS oder `/etc/hosts` auf. Ergänzen Sie den Eintrag oder eine Zeile `127.0.0.1 <name>` (Ihr Name anstelle von `<name>`) in `/etc/hosts` für die Prüfungen auf dem Server |
| `[DB] pool budget exceeded` im API-Protokoll | `API_WORKERS`, `DB_POOL_MAX`, `max_connections` von PostgreSQL | Senken Sie `DB_POOL_MAX` auf den Wert aus der Meldung (oder `API_WORKERS`) oder erhöhen Sie `max_connections` |
| "Database connection failed" | `DATABASE_URL` prüfen | Erreichbarkeit und Zugangsdaten von PostgreSQL prüfen. Ein Passwort mit `@ : / # ? %` muss in der URL prozentkodiert werden |
| Hoch- oder Herunterladen schlägt fehl ("S3 error", `S3_BUCKET is not configured`) | Die `S3_*`-Variablen | Stellen Sie sicher, dass der Bucket existiert und die Schlüssel und Berechtigungen stimmen |
| `Authorization header malformed` oder `unexpected scope` in einem Speicherfehler | `S3_REGION` | Verwenden Sie die Region, die Ihr Speicher erwartet (`us-east-1` für RustFS, bei Garage die in seiner Konfiguration gesetzte) |
| `getaddrinfo ENOTFOUND <bucket>.host.docker.internal` | `S3_FORCE_PATH_STYLE` | Setzen Sie `S3_FORCE_PATH_STYLE=true` für RustFS, MinIO, Garage und andere selbst betriebene Speicher |
| Warnung `PutObject fallback used` | Die Verschlüsselung des Speichers | Der Speicher hat die Verschlüsselungsanfrage abgelehnt. Setzen Sie bei RustFS `RUSTFS_SSE_S3_MASTER_KEY` in `/etc/default/rustfs` und starten Sie den Dienst neu (`sudo systemctl restart rustfs`) |
| Warnung `[RATE-LIMIT] ... RATE_LIMIT_TRUST_PROXY not set` | `.env` | Setzen Sie `RATE_LIMIT_TRUST_PROXY=true` (nginx davor) oder `false` (nichts davor), dann `up -d api`. Siehe [Konfiguration](configuration.md#optional-erweitert) |
| Alle teilen sich ein Anmeldelimit (`429` für viele Benutzer) | `RATE_LIMIT_TRUST_PROXY` und den Proxy | Mit einem Proxy davor setzen Sie `true` und lassen den Proxy `X-Forwarded-For` senden |
| `[SECURITY]`-Warnung bei jedem Start | `ADMIN_PASSWORD`, `JWT_SECRET` | Ändern Sie das Passwort des Administrators unter **Mein Konto** → **Sicherheit**, oder siehe [Passwort zurücksetzen](#passwort-zurucksetzen). Verwenden Sie ein eigenes, zufälliges `JWT_SECRET` mit mindestens 32 Zeichen |
| `[entrypoint] No migration ran.` nach einer Meldung zur PostgreSQL-Rolle | Die Zeile darüber, die Rolle in `DATABASE_URL` | Die Rolle ist eine Cluster-Admin-Rolle, oder sie hat `SUPERUSER` oder `BYPASSRLS`, und Kadratis konnte sie nicht entfernen. Verwenden Sie eine eigene Anwendungsrolle, oder führen Sie als PostgreSQL-Superuser den `ALTER ROLE`-Befehl aus der Meldung aus, dann `up -d api`. Siehe [Konfiguration](configuration.md#erforderlich-datenbank) |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...` im API-Protokoll, dann beendet sich die API mit Code `1` | Die Attribute der Rolle in `DATABASE_URL` (`\du` in `psql`) | Die Rolle hat `SUPERUSER` oder `BYPASSRLS`, und mit `SKIP_MIGRATIONS=true` hat nichts sie vor der API entfernt. Führen Sie als PostgreSQL-Superuser den `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS`-Befehl aus der Meldung aus und starten Sie dann die API erneut. Der Migrationsschritt entfernt sie von einer Rolle, die `SUPERUSER` hat; eine Rolle, die nur `BYPASSRLS` hat, kann es sich nicht selbst entziehen. Für `postgres` oder eine andere Cluster-Admin-Rolle verwenden Sie eine eigene Anwendungsrolle. Siehe [Konfiguration](configuration.md#erforderlich-datenbank) |
| `[migrations] SKIP_MIGRATIONS is on and N migration(s) are pending: run the migration step ...` im API-Protokoll | Ob der Migrationsschritt für diese Version gelaufen ist | Führen Sie den Migrationsschritt aus (`node scripts/migrate-and-start.js --migrate-only`), oder entfernen Sie `SKIP_MIGRATIONS`. Die API bedient inzwischen Anfragen, und `/health/ready` antwortet `503`, bis die Migrationen gelaufen sind |
| `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...`, dann beendet sich die API mit Code `1` | Ob der Migrationsschritt auf dieser Datenbank gelaufen ist | Auf ihr ist noch nie eine Migration gelaufen. Führen Sie den Migrationsschritt aus und starten Sie dann die API erneut |
| `[entrypoint] --migrate-only with SKIP_MIGRATIONS on: no migration ran.` (Exit-Code `2`) | Die Umgebung des Migrationsschritts | Entfernen Sie `SKIP_MIGRATIONS` aus dem Migrationsschritt: Es gehört nur zur API |
| `[entrypoint] A migration failed, not retried: ...` | Die Meldung, die Zeilen `[entrypoint] Detail: ...`, `[entrypoint] Hint: ...` und `[entrypoint] Failed statement: ...` danach, die PostgreSQL-Version (16 oder höher) und ihre Erweiterungen | Die ausstehenden Migrationen wurden zurückgerollt: Keine von ihnen ist angewendet. Bei `permission denied to create extension "..."` darf die Anwendungsrolle diese Erweiterung nicht anlegen: Geben Sie ihr das Recht `CREATE` auf der Datenbank, oder legen Sie die Erweiterung mit einer Rolle an, die dieses Recht hat. Die Zeile `Hint` nennt das fehlende Recht. Bei einer anderen Ursache beheben Sie diese. Führen Sie dann `up -d api` erneut aus, oder stellen Sie die vorherige Version bereit |
| 502 vom Reverse Proxy | `docker compose -f infra/compose.onprem.yml ps` | Stellen Sie sicher, dass der api-Container auf Port 8080 läuft |
| 413 vom Reverse Proxy bei einem Upload | `client_max_body_size` | Setzen Sie `client_max_body_size 80m;` in der nginx-Datei |
| Eine E-Mail zum Zurücksetzen kommt nicht an, und das API-Protokoll enthält eine `ERROR`-Zeile mit `unable to verify the first certificate` oder `self-signed certificate` und dem Code `ESOCKET` | Das Zertifikat des Mail-Relays | Die API vertraut der Zertifizierungsstelle nicht, die das Zertifikat des Relays signiert hat. Geben Sie ihr die Datei der Zertifizierungsstelle (siehe [Zertifikate einer internen Zertifizierungsstelle](configuration.md#optional-zertifikate-einer-internen-zertifizierungsstelle)). Die Zertifizierungsstelle auf dem Server selbst zu installieren, ändert am Container nichts |
| Anmeldung nicht möglich | Das Passwort | `.env` legt den Administrator nur beim ersten Start an. Ändern Sie das Passwort unter **Mein Konto** → **Sicherheit** oder verwenden Sie [Passwort zurücksetzen](#passwort-zurucksetzen) |

## Passwort zurücksetzen

**Empfohlen:** Konfigurieren Sie E-Mail (Resend-API oder Single-Tenant-SMTP) und verwenden Sie **Passwort vergessen** auf der Anmeldeseite.

**Ausweichlösung (SQL):** Ist E-Mail nicht konfiguriert, setzen Sie das Passwort direkt in der Datenbank zurück. Das geschieht in zwei Schritten: das neue Passwort im API-Container hashen und dann den Hash als PostgreSQL-Superuser schreiben. Die Anwendungsrolle kann den zweiten Schritt nicht ausführen: Die Sicherheit auf Zeilenebene verbirgt jeden Benutzer vor ihr, wenn kein Arbeitsbereich ausgewählt ist.

Setzen Sie in der ersten Zeile die E-Mail-Adresse des Kontos und geben Sie dann an der Eingabeaufforderung das neue Passwort ein (beim Tippen wird nichts angezeigt):

```bash
cd /opt/kanap
USER_EMAIL=admin@example.internal   # das zurückzusetzende Konto
read -rsp 'New password: ' NEW_PASSWORD; echo
HASH=$(printf '%s' "$NEW_PASSWORD" | docker compose -f infra/compose.onprem.yml exec -T api node -e "let p='';process.stdin.on('data',d=>p+=d).on('end',()=>require('argon2').hash(p).then(console.log))")
unset NEW_PASSWORD
sudo -u postgres psql -d kanap -v email="${USER_EMAIL}" <<SQL
UPDATE users SET password_hash = '${HASH}' WHERE lower(email) = lower(:'email');
SQL
```

Das Passwort und sein Hash laufen über die Standardeingabe, daher erscheint keines von beiden in der Prozessliste oder im Systemprotokoll. `psql` antwortet `UPDATE 1`. `UPDATE 0` bedeutet, dass kein Konto diese E-Mail-Adresse hat.

Diese SQL-Methode ist eine letzte Ausweichlösung für ausgesperrte Administratoren.
