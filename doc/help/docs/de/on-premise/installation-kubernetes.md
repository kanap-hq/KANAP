# Installation auf Kubernetes

Kadratis liefert ein Helm-Chart für einen Kubernetes-Cluster, den Sie betreiben. Es liegt im Repository, in `infra/helm/kadratis`, und jede Version hat ihr eigenes: Das Chart einer Version installiert die Images dieser Version. Vor der Veröffentlichung jeder Version installiert ein Abnahmelauf sie auf einem Testcluster, aktualisiert von der vorherigen Version auf sie und kehrt wieder zurück.

Das Chart installiert:

- die API als **eine einzige Instanz**. Ihre Last wird mit `API_WORKERS` eingestellt, der Zahl der API-Prozesse in dieser Instanz: zwei für etwa 50 Personen, die gleichzeitig arbeiten (siehe [Die API dimensionieren](#size-the-api));
- den Web-Container, der die Anwendung ausliefert und `/api` an die API weiterleitet;
- einen Ingress als einzigen Einstiegspunkt: Alle Pfade gehen an den Web-Container.

Sie stellen PostgreSQL, den S3-kompatiblen Speicher und, falls Sie sie nutzen, das Mail-Relay und das Verzeichnis bereit. Die Befehle unten verwenden den Release-Namen `kadratis` im Namespace `kadratis`. Mit einem anderen Release-Namen heißen die Deployments `<release>-kadratis-api` und `<release>-kadratis-web`.

## Voraussetzungen

| Komponente | Anforderung |
|------------|-------------|
| Cluster | Kubernetes 1.29 oder neuer, mit einem Ingress-Controller und einem TLS-Zertifikat für den Namen, den die Benutzer öffnen. Die Pods des Charts laufen unter Benutzern ohne Root-Rechte, mit schreibgeschütztem Dateisystem: Sie erfüllen die Pod-Security-Stufe `restricted`. |
| Werkzeuge | `kubectl`, Helm und Git auf dem Rechner, von dem aus Sie installieren. Der Abnahmelauf verwendet Helm 4. |
| PostgreSQL | Version 16 oder neuer, außerhalb oder innerhalb des Clusters, mit den Erweiterungen und der dedizierten Anwendungsrolle aus den [Voraussetzungen](installation.md#voraussetzungen). |
| Speicher | Ein S3-kompatibler Bucket und seine Schlüssel, wie in den [Voraussetzungen](installation.md#voraussetzungen). |
| Images | Die Nodes laden `ghcr.io/kanap-hq/kadratis-api` und `kadratis-web` herunter, die öffentlich sind. Das Chart braucht Images der Version 26.12.1 oder neuer. |

## Das Chart beziehen

Der Branch `stable` zeigt immer auf die zuletzt veröffentlichte Version:

```bash
git clone https://github.com/kanap-hq/KANAP.git kadratis
cd kadratis
git checkout stable
```

Um eine bestimmte Version zu installieren, checken Sie stattdessen ihren Tag aus (zum Beispiel `git checkout v26.12.2`). Das Chart nennt dann die Images dieser Version.

## Minimale Werte

Schreiben Sie Ihre Werte in eine eigene Datei, zum Beispiel `kadratis-values.yaml`. `infra/helm/kadratis/values.yaml` beschreibt jede Einstellung; die Seite [Konfiguration](configuration.md) beschreibt jede Variable.

```yaml
config:
  DEPLOYMENT_MODE: single-tenant
  ADMIN_EMAIL: admin@company.com
  APP_BASE_URL: https://kadratis.company.com
  CORS_ORIGINS: https://kadratis.company.com
  S3_ENDPOINT: https://s3.company.com
  S3_BUCKET: kadratis-files

existingSecret: kadratis-env

env:
  RATE_LIMIT_TRUST_PROXY: "true"
  APP_ENV: production
  S3_FORCE_PATH_STYLE: "true"

ingress:
  className: my-ingress-class
  host: kadratis.company.com
  annotations: {}
  tls:
    - secretName: kadratis-tls
      hosts: [kadratis.company.com]
```

- **`config`**: die sechs erforderlichen Einstellungen, die nicht geheim sind. Jede muss gesetzt sein: Eine leere stoppt `helm install` mit `config.<name> is required`. `ADMIN_EMAIL` legt den ersten Administrator an, nur beim ersten Start.
- **Secrets**: `existingSecret` nennt ein eigenes Secret im Namespace. Es enthält `ADMIN_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`, `AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY` sowie jede weitere geheime Variable (zum Beispiel `SMTP_PASSWORD`). Ohne `existingSecret` setzen Sie dieselben fünf Schlüssel unter `secrets` (und die übrigen unter `secretEnv`): Das Chart schreibt das Secret dann selbst, und ein geänderter Wert startet die API neu.
- **`env`**: jede weitere Variable, mit Namen, als Text. `RATE_LIMIT_TRUST_PROXY: "true"` zählt den Ingress-Controller als den einen Proxy vor der API. Setzen Sie `API_WORKERS` hier und dimensionieren Sie `api.resources` entsprechend (siehe [Die API dimensionieren](#size-the-api)).
- **`ingress`**: die Klasse, der Hostname und das TLS-Secret Ihres Clusters. Die Annotationen sind standardmäßig leer. Setzen Sie die Ihres Controllers, damit er Anfragekörper von 80 MB (das Laden einer Budgetdatei sendet bis zu 72 MB) und Anfragen von 300 Sekunden (Exporte und Importe) durchlässt. Die Namen dieser Annotationen hängen vom Controller ab: siehe seine Dokumentation.

Legen Sie das Secret vor der Installation an:

```bash
kubectl create namespace kadratis
kubectl -n kadratis create secret generic kadratis-env \
  --from-literal=ADMIN_PASSWORD='<12 characters or more>' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL='postgres://kanap:<password>@<host>:5432/kanap?sslmode=require' \
  --from-literal=AWS_ACCESS_KEY_ID='<access key>' \
  --from-literal=AWS_SECRET_ACCESS_KEY='<secret key>'
```

`DATABASE_URL` nennt die dedizierte Anwendungsrolle: Siehe [Erforderlich: Datenbank](configuration.md#erforderlich-datenbank) für die Rolle und den zu verwendenden `sslmode`.

## Die API dimensionieren { #size-the-api }

Für etwa 50 Personen, die gleichzeitig arbeiten, betreiben Sie zwei API-Prozesse und geben dem API-Container diese Ressourcen:

```yaml
env:
  API_WORKERS: "2"

api:
  resources:
    requests:
      cpu: 500m
      memory: 1Gi
    limits:
      memory: 1536Mi
```

Gemessen mit 50 aktiven Benutzern auf 5.000 Budgetzeilen, auf einer Maschine mit 8 Kernen, mit PostgreSQL im selben Cluster:

| `API_WORKERS` | Arbeitsspeicher des Containers im Ruhezustand | Unter Last | Spitze | Durchschnittliche CPU | Antwortzeit, Median / 95. Perzentil |
|---|---|---|---|---|---|
| 1 | 318 Mi | 419 Mi | 530 Mi | 0,32 Kerne | 7 / 43 ms |
| 2 | 644 Mi | 830 Mi | 896 Mi | 0,39 Kerne | 5 / 39 ms |
| 4 | 1.254 Mi | 1.556 Mi | 1.569 Mi | 0,47 Kerne | 5 / 38 ms |

- **Prozesse.** Jeder belegt im Ruhezustand etwa 0,3 GB und unter Last 0,4 GB. Ab zwei Prozessen kommt der überwachende Prozess mit wenigen MB hinzu. Ein Prozess trägt diese Last. Der zweite ist für lange Anfragen da (Importe, Exporte, Berichte): Während eine läuft, beantwortet der andere Prozess weiter alle anderen.
- **Arbeitsspeicher.** Das Standardlimit des Charts, `1536Mi`, lässt über der Spitze von zwei Prozessen etwa 640 Mi für schwere Anfragen. Vier Prozesse brauchen `limits.memory: 2Gi`. Die Standardanforderungen des Charts sind niedriger: `250m` liegt unter dem Durchschnitt schon eines Prozesses, `512Mi` unter dem Arbeitsspeicher von zwei. Setzen Sie sie wie oben.
- **CPU.** Ein Kern reicht der API für diese Last.
- **`DB_POOL_MAX`.** Der Standardwert (20) passt. Höchstens 8 Abfragen liefen gleichzeitig, und höchstens 22 Verbindungen waren offen. Zwei Prozesse können 2 × 20 = 40 Verbindungen öffnen, deutlich unter `max_connections` von PostgreSQL, 100, minus etwa 15 (siehe [Kapazität und Leistung](configuration.md#optional-kapazitat-und-leistung)).

Die Messung deckt keine schweren Anfragen ab (Importe, Exporte, Berichte, Kad), keine Datenbank auf einem anderen Server und nicht mehr Budgetzeilen. Um sie zu wiederholen, starten Sie `KUBE_BENCH_WORKERS="1 2 4" scripts/onprem/kube-bench.sh` aus dem Repository: Es installiert das Chart auf einem kind-Wegwerfcluster, lädt dieselben Testdaten und schreibt diese Zahlen in `summary.md`.

## Installieren

```bash
helm install kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
kubectl -n kadratis rollout status deployment/kadratis-api
kubectl -n kadratis logs deployment/kadratis-api -c migrate
```

Der API-Pod startet mit einem eigenen Container, `migrate`, der die Datenbankmigrationen ausführt und sich dann beendet. Die API startet erst, wenn er erfolgreich beendet ist: Während der Migrationen wird keine Anfrage bedient. Auf einer neuen Datenbank endet das Protokoll von `migrate` mit `[entrypoint] Migrations complete (N executed).`, und der erste Start der API legt die Organisation und den Administrator an.

Öffnen Sie die Adresse aus `APP_BASE_URL` und melden Sie sich mit `ADMIN_EMAIL` und `ADMIN_PASSWORD` an. Ändern Sie dieses Passwort danach unter **Mein Konto** → **Sicherheit** (siehe [Erste Anmeldung](installation.md#erste-anmeldung)). Der [Smoke-Test](operations.md#upgrade-verfahren) der Seite Betrieb läuft auch gegen eine Kubernetes-Installation: Setzen Sie `KANAP_URL` auf die Adresse, die die Benutzer öffnen.

**Datenzugriff nach Bereich (optional).** Führen Sie das Skript aus [Datenzugriff nach Bereich](installation.md#optional-data-scoped-access) gegen Ihr PostgreSQL aus und starten Sie die API dann mit `kubectl -n kadratis rollout restart deployment/kadratis-api` neu.

## Aktualisieren { #upgrade }

1. Lesen Sie die Changelog-Einträge der neuen Version, wie in Schritt 1 des [Upgrade-Verfahrens](operations.md#upgrade-verfahren). Tun Sie, was die mit „Action required“ markierten Einträge verlangen.
2. Sichern Sie die Datenbank und den Bucket (siehe [Sicherung und Wiederherstellung](#backup-and-restore) unten). Migrationen laufen nur vorwärts: Diese Kopie ist der Weg zurück.
3. Checken Sie die neue Version aus und aktualisieren Sie das Release mit derselben Wertedatei:

    ```bash
    git fetch --tags origin stable
    git checkout stable
    git pull origin stable
    helm upgrade kadratis infra/helm/kadratis -n kadratis -f kadratis-values.yaml --wait --timeout 15m
    ```

4. Prüfen Sie die Aktualisierung: `kubectl -n kadratis rollout status deployment/kadratis-api`, dann das Protokoll von `migrate`, das `Migrations complete (N executed).` mit der Zahl der neuen Migrationen zeigt. Führen Sie den Smoke-Test aus.

Die Aktualisierung stoppt zuerst die API der vorherigen Version. Dann führt der neue Pod seinen Container `migrate` aus, und die neue API startet, sobald er beendet ist. Die vorherige Version bedient nie das neue Schema. Zwischen dem Stopp und dem Start der neuen API erhalten Benutzer keine Antwort von der API: Planen Sie die Aktualisierung für eine ruhige Zeit. Eine lange Migration lässt die Aktualisierung nicht scheitern. Dauert sie länger als das `--timeout` von `helm`, meldet `helm` einen Fehler, während die Migration weiterläuft: Verfolgen Sie sie mit dem Protokoll von `migrate` und `kubectl rollout status`.

**Eine fehlgeschlagene Migration** wendet keine der Migrationen ihres Durchlaufs an. Der Container `migrate` startet dann nach einer Pause erneut, und sein Protokoll nennt die Ursache. Beheben Sie die Ursache, dann gelingt der nächste Versuch, oder kehren Sie zurück.

## Zurückkehren { #roll-back }

Eine Rückkehr stellt zuerst die vor der Aktualisierung erstellte Datenbankkopie wieder her, dann die vorherige Version. Die vorherige Version startet nie auf dem neuen Schema. Der Abnahmelauf des Charts spielt diese Schritte in dieser Reihenfolge:

1. Stoppen Sie die API und warten Sie, bis ihr Pod verschwunden ist. Der zweite Befehl gibt nichts mehr aus, sobald er verschwunden ist:

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 0
    kubectl -n kadratis get pods -l app.kubernetes.io/instance=kadratis,app.kubernetes.io/component=api
    ```

2. Legen Sie die Datenbank neu an und stellen Sie die Kopie wieder her, als PostgreSQL-Administrator (siehe [Wiederherstellen](#restore) unten).
3. Listen Sie die Revisionen des Releases auf und kehren Sie dann zu der vor der Aktualisierung zurück:

    ```bash
    helm history kadratis -n kadratis
    helm rollback kadratis <revision> -n kadratis
    ```

4. Starten Sie die API wieder und warten Sie, bis sie bereit ist. Helm kann die Zahl der Instanzen nach der Änderung mit `kubectl` in Schritt 1 auf 0 lassen: Der erste Befehl setzt sie wieder auf 1.

    ```bash
    kubectl -n kadratis scale deployment/kadratis-api --replicas 1
    kubectl -n kadratis rollout status deployment/kadratis-api
    ```

Der Container `migrate` findet auf der wiederhergestellten Datenbank keine ausstehende Migration. Wurden seit der Sicherung Dateien hinzugefügt oder gelöscht, stellen Sie auch die Kopie des Buckets wieder her.

## Sicherung und Wiederherstellung { #backup-and-restore }

Was aufzubewahren ist und die Regeln einer Wiederherstellung sind die aus [Sicherung und Wiederherstellung](operations.md#sicherung-und-wiederherstellung). Auf Kubernetes:

- **Datenbank.** Verwenden Sie die Sicherungen Ihres PostgreSQL-Dienstes oder einen Dump: `pg_dump -Fc -f kadratis.dump kanap` als PostgreSQL-Administrator.
- **Dateien.** Kopieren Sie den Bucket mit den Werkzeugen Ihres Speichers oder mit `rclone`, wie die Seite Betrieb zeigt.
- **Konfiguration.** Bewahren Sie Ihre Wertedatei und den Inhalt des Secrets außerhalb des Clusters auf. Sie enthalten alle Geheimnisse der Installation.

`helm uninstall kadratis -n kadratis` entfernt alle Objekte des Releases. Datenbank und Bucket bleiben unverändert.

### Wiederherstellen { #restore }

Bei gestoppter API (Schritt 1 von [Zurückkehren](#roll-back)) legen Sie die Datenbank mit der Anwendungsrolle als Eigentümer neu an und stellen den Dump als PostgreSQL-Administrator wieder her:

```bash
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'DROP DATABASE IF EXISTS kanap WITH (FORCE)' -c 'CREATE DATABASE kanap OWNER kanap TEMPLATE template0'
pg_restore -d kanap kadratis.dump
```

Führen Sie `pg_restore` ohne `--no-owner` aus und legen Sie zuerst die Rolle `kanap_data_limited` an, wenn Sie den Datenzugriff nach Bereich nutzen: Der Abschnitt [Wiederherstellen](operations.md#wiederherstellen) der Seite Betrieb erklärt beides und nennt die Prüfungen nach der Wiederherstellung. Kehren Sie dann zur vorherigen Version zurück und starten Sie die API (Schritte 3 und 4 von [Zurückkehren](#roll-back)).

## Proben und Stopps { #probes-and-stops }

| Container | Probe | Einstellungen |
|-----------|-------|---------------|
| `migrate` | keine | Läuft einmal bei jedem Start des API-Pods, egal wie lange. |
| `api` | Start: `GET /health` | Alle 5 Sekunden, höchstens zwei Minuten lang: Der erste Start auf einer neuen Datenbank legt die Organisation an. |
| `api` | Liveness: `GET /health` | Alle 10 Sekunden. |
| `api` | Readiness: `GET /health/ready` | Alle 5 Sekunden, 3 Sekunden für die Antwort. Sie antwortet `503`, wenn die Datenbank nicht antwortet oder eine Migration aussteht: Die API erhält dann keinen Verkehr und wird nicht neu gestartet. |
| `web` | Liveness und Readiness: `GET /` | Alle 10 und 5 Sekunden. |

[Monitoring](operations.md#monitoring) erklärt die Antworten von `/health` und `/health/ready`.

**Stopps.** Wenn ein Pod der API oder des Web-Containers stoppt, wartet er zuerst 5 Sekunden (`preStopSeconds`), damit der Service ihm keine neue Verbindung mehr schickt. Die API beendet dann ihre laufenden Anfragen, ihre E-Mails in der Warteschlange und ihre laufenden Hintergrundaufgaben. Mit den Standardwerten hat jeder Pod insgesamt 35 Sekunden. `SHUTDOWN_DRAIN_TIMEOUT_MS` in `env` verlängert den Anteil der API, und das Chart verlängert die Frist des Pods entsprechend.

## Fehlerbehebung

| Symptom | Ursache | Was tun |
|---------|---------|---------|
| `helm install` stoppt mit `config.<name> is required` oder `secrets.<name> is required` | Ein erforderlicher Wert ist leer | Setzen Sie ihn in der Wertedatei oder, mit `existingSecret`, in Ihrem Secret |
| Der API-Pod bleibt in `Init` oder `Init:CrashLoopBackOff` | Die Migrationen schlagen fehl, oder die Datenbank ist nicht erreichbar | Lesen Sie `kubectl -n kadratis logs deployment/kadratis-api -c migrate` und für die `[entrypoint]`-Meldungen die [Fehlerbehebungstabelle](operations.md#fehlerbehebung) der Seite Betrieb |
| `ImagePullBackOff` | Die Nodes erreichen `ghcr.io` nicht, oder der Image-Tag existiert nicht | Öffnen Sie den ausgehenden Zugang zu `ghcr.io`. Prüfen Sie `image.api.tag` und `image.web.tag`: Version 26.12.1 oder neuer |
| Der API-Pod läuft, ist aber nicht bereit | `/health/ready` antwortet `503`: Die Datenbank antwortet nicht, oder eine Migration steht aus | Lesen Sie `kubectl -n kadratis logs deployment/kadratis-api -c api` |
| `413` bei einem Upload oder `504` bei einem langen Export | Die Grenzen des Ingress-Controllers | Setzen Sie die Annotationen Ihres Controllers für 80 MB und 300 Sekunden |
| Alle teilen sich ein Anmeldelimit (`429` für viele Benutzer) | Die Client-Adresse erreicht die API nicht | Behalten Sie `RATE_LIMIT_TRUST_PROXY: "true"` und prüfen Sie, dass der Ingress-Controller `X-Forwarded-For` sendet |
| Ein geänderter Wert Ihres eigenen Secrets wirkt nicht | Die API liest ihr Secret beim Start | `kubectl -n kadratis rollout restart deployment/kadratis-api` |
