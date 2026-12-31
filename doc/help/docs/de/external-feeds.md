# Externe Datenquellen

Die Seite Externe Datenquellen schaltet die öffentlichen Quellen ein oder aus, die Kadratis liest: die veröffentlichten Schwachstellen, die CVE.org-Liste, die von Herstellern angekündigten Korrekturen, die Pakete der Linux-Distributionen und den Technologiekatalog. Sie zeigt, wann jede Quelle zuletzt abgerufen wurde, und enthält den NVD-Schlüssel.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Installation → Externe Datenquellen**
- Route: `/admin/installation/feeds`
- Zugriff: auf einer On-Premise-Installation die Rolle **Administrator** mit Zugriff auf alle Daten; im gehosteten Dienst der Plattformadministrator, auf dem Plattform-Host. Alle anderen sehen die Seite Zugriff verweigert.

Im gehosteten Dienst dienen die Datenquellen allen Arbeitsbereichen der Plattform.

## Quellen

Jede Quelle hat einen Schalter. Ein Schalter wird gespeichert, sobald Sie ihn umlegen, und gilt sofort, ohne Neustart: Die Seiten, Spalten, die Dashboard-Kachel, die Benachrichtigungen und die Antworten von Kad, die davon abhängen, erscheinen oder verschwinden. Ihre eigenen Menüs folgen sofort; die Menüs der anderen Personen folgen, wenn sie Kadratis das nächste Mal öffnen oder die Seite neu laden.

| Schalter | Was er abruft | Standard |
|----------|---------------|----------|
| **Schwachstellen (NVD, CISA, EPSS, ENISA)** | Alle 6 Stunden die von der NVD veröffentlichten Schwachstellen für die CPE-Produkte, die Ihre Technologien nennen, und für den Linux-Kernel, wenn ein Server einen untersuchten Kernel hat. Außerdem die Signale zur Ausnutzung: den Katalog der CISA der ausgenutzten Schwachstellen, die europäische Schwachstellendatenbank der ENISA und die täglichen EPSS-Werte. Siehe [Schwachstellen](vulnerabilities.md). | In der Cloud ein, On-Premise aus |
| **Veröffentlichte CVE-Liste (CVE.org)** | Die Datensätze, die Hersteller über ihre eigenen Produkte schreiben, mit den Schwachstellen abgerufen. Nur verfügbar, solange die Schwachstellen eingeschaltet sind. | Folgt den Schwachstellen |
| **Von Herstellern angekündigte Korrekturen, von Kadratis (CC BY-SA 4.0)** | Die Korrekturen, die Hersteller ankündigen und die öffentliche Datenbanken nicht immer angeben, für Produkte wie Grafana, NGINX oder Keycloak. Nur verfügbar, solange die Schwachstellen eingeschaltet sind. Siehe [Von Herstellern angekündigte Korrekturen](#vendor-fixes). | Folgt den Schwachstellen |
| **Linux-Pakete** | Die Korrekturen der Linux-Distributionen, die Ihre Server und Container nutzen, verglichen mit deren Paketen. Nur verfügbar, solange die Schwachstellen eingeschaltet sind. Siehe [Linux-Pakete](#linux-packages). | Folgt den Schwachstellen |
| **Technologiekatalog (endoflife.date)** | Die neuen Versionen und Supportende-Daten der Katalogprodukte, aus denen Ihre Technologien stammen, jeden Tag. Ausgeschaltet bringt jede Kadratis-Version beim Start ihren eigenen Katalog mit. Siehe [Versionen aus dem Katalog](technologies.md#versionen-aus-dem-katalog). | In der Cloud ein, On-Premise aus |

Das Einschalten der Schwachstellen oder des Technologiekatalogs startet sofort den ersten Abruf. Die Seite sagt es: Der erste Abruf kann mehrere Minuten dauern, bei den Schwachstellen mit der CVE.org-Liste länger. Die von Herstellern angekündigten Korrekturen sind in wenigen Sekunden abgerufen.

Im gehosteten Dienst verlangt das Ausschalten der Schwachstellen zuerst eine Bestätigung, weil ihre Seiten, Spalten und Warnungen aus allen Arbeitsbereichen verschwinden. **Abbrechen** oder **Escape** lässt sie eingeschaltet. Die bereits abgerufenen Daten bleiben erhalten.

### Linux-Pakete { #linux-packages }

**Linux-Pakete** wird mit den Schwachstellen abgerufen, in der Cloud und On-Premise. Diese Quelle hat ihren eigenen Schalter, der standardmäßig mit den Schwachstellen eingeschaltet ist. Unter dem Schalter erscheint eine Zeile je Distribution, sobald ein Server, dessen Inventar seine Pakete aufführt, oder ein [Container](vulnerabilities.md#containers) einer Anwendung eine Distribution nutzt, die Kadratis liest.

- **Was abgerufen wird**: die Sicherheitshinweise von Ubuntu, Debian, Red Hat, AlmaLinux, SUSE und Alpine und, für Ubuntu, Debian und Alpine, die Listen ihrer Pakete. Nur die Distributionen Ihrer Server und Container werden abgerufen, höchstens einmal am Tag und nur, wenn sich die Datei geändert hat. Die Datei von Ubuntu wird sofort erneut abgerufen, wenn ein Server eine Art von Kernel nutzt, die kein anderer Server hatte.
- **Wenn eine Datei fehlerhaft ist**: Eine abgeschnittene Datei, oder eine, die eine von Ihren Servern genutzte Version einer Distribution nicht mehr nennt, ersetzt nie den letzten Abruf. Die Zeile der Distribution sagt es auf dieser Seite. Ein Fehler bei einer Version lässt die anderen aktuell.
- **Was gesendet wird**: nichts über Ihre Server oder Container. Kadratis lädt die öffentlichen Dateien vollständig herunter und vergleicht sie auf dem eigenen Server mit Ihren Paketen.
- **Ohne Internetzugang**: On-Premise nennt `LINUX_PACKAGES_FEED_URL` einen Spiegel oder einen Ordner, in den Sie die Dateien kopieren (siehe [Linux-Pakete von einem Spiegel](on-premise/configuration.md#linux-packages-mirror)). Ohne diese Angabe wird nichts abgerufen, und der Datensatz jedes Servers oder jeder Anwendung sagt, dass die Pakete nicht untersucht werden. Mit einem Spiegel oder einem Ordner ist das Datum des Lesens das der kopierten Dateien. Wenn ein Web-Spiegel dieses Datum nicht angibt, zeigt die Zeile **Datum der Dateien unbekannt**: Prüfen Sie auf dem Spiegel, ob die Kopie aktuell ist.
- **Wenn Sie sie ausschalten**: Kadratis lädt nichts mehr von den Distributionen herunter und untersucht kein Paket mehr. Kurz darauf verlassen die zu aktualisierenden Pakete die Listen, und die betroffenen Server und Container stehen unter **Nicht geprüft**, mit dem Grund in ihrem Datensatz. Die anderen Quellen vergleichen weiterhin die Version ihres Systems, was nur wenige seiner Schwachstellen zeigt. Wenn Sie die Quelle wieder einschalten, kommen die Aktualisierungen sofort aus den bereits abgerufenen Dateien zurück, danach werden die Dateien erneut abgerufen. Ihre Status und Notizen bleiben erhalten. In beiden Fällen geht keine E-Mail hinaus. Eine Änderung in der Konfigurationsdatei gilt ab dem nächsten Abruf.
- **Lizenzen**: Jede Zeile nennt den Herausgeber der Daten und ihre Lizenz.

Die Wirkung auf Ihre Schwachstellen steht unter [Linux-Pakete](vulnerabilities.md#linux-packages).

### Von Herstellern angekündigte Korrekturen { #vendor-fixes }

**Von Herstellern angekündigte Korrekturen, von Kadratis (CC BY-SA 4.0)** wird alle 6 Stunden mit den Schwachstellen abgerufen, in der Cloud und On-Premise. Diese Quelle hat ihren eigenen Schalter, der standardmäßig mit den Schwachstellen eingeschaltet ist.

- **Was sie abruft**: eine einzige öffentliche Datei, von Kadratis veröffentlicht und signiert. Für ein Produkt und eine Schwachstelle sagt die Datei, in welchen Versionen der Hersteller sie behoben hat, mit der Seite und der Textstelle der Versionshinweise, die es ankündigen.
- **Was sie abdeckt**: nur einige Produkte, deren Hersteller ihre Korrekturen in öffentlichen Versionshinweisen oder Sicherheitshinweisen ankündigen, darunter Cisco. Ein fehlendes Produkt oder eine fehlende Schwachstelle sagt nichts aus: Ihre Version kann betroffen sein oder nicht.
- **Was gesendet wird**: nichts über Ihre Technologien. Kadratis lädt die ganze Datei herunter und vergleicht sie dann auf dem eigenen Server mit Ihren Versionen.
- **Woher sie kommt**: `raw.githubusercontent.com`. On-Premise nennt `KADRATIS_FEED_URL` einen Spiegel (siehe [On-Premise-Konfiguration](on-premise/configuration.md#optional-vulnerabilities)).
- **Was abgelehnt wird**: eine Datei, die beschädigt, falsch signiert, älter als die zuletzt abgerufene oder mehr als einen Tag vorausdatiert ist. Die bereits abgerufenen Korrekturen bleiben erhalten, und eine Zeile nennt den Grund.
- **Wenn Sie sie ausschalten**: Kadratis lädt die Datei nicht mehr herunter und entfernt die bereits gelesenen Korrekturen. Nach wenigen Augenblicken verlassen die Schwachstellen, die nur diese Quelle findet, die Listen; die übrigen folgen der NVD und CVE.org. Wenn Sie sie wieder einschalten, kommen sie mit Ihrem Status und Ihren Notizen zurück. Beim Umschalten geht keine E-Mail hinaus, auch nicht für das, was die Hersteller in der Zwischenzeit angekündigt haben. Eine Änderung in der Konfigurationsdatei gilt ab dem nächsten Abruf.
- **Lizenz**: Jeder darf die Datei unter CC BY-SA 4.0 weiterverwenden, mit Nennung von Kadratis. Sie ist öffentlich, im GitHub-Repository [kadratis-advisories](https://github.com/kanap-hq/kadratis-advisories).

Die Wirkung auf Ihre Schwachstellen steht unter [Wie Kadratis sie findet](vulnerabilities.md#wie-kanap-sie-findet).

### Stand der Abrufe

Unter jedem Schalter nennt eine Zeile Datum und Uhrzeit des letzten erfolgreichen Abrufs, oder **Noch nicht abgerufen**. Wurde eine Schwachstellenquelle seit mehr als 3 Tagen (14 Tagen bei einer Linux-Distribution) nicht abgerufen, wird die Zeile orange und sagt, dass diese Daten zu alt sind. Wenn ein späterer Abruf fehlgeschlagen ist, nennt eine zweite Zeile sein Datum und seine Ursache. Während ein Abruf läuft, steht in der Zeile **Abruf läuft…**. Die Zeilen werden alle 30 Sekunden aktualisiert.

Die von Herstellern angekündigten Korrekturen haben eine Zeile mehr: Datum und Uhrzeit, zu denen ihre Datei erstellt wurde. Nach mehr als 24 Stunden wird die Zeile orange und sagt, dass neue Korrekturen nicht mehr ankommen: Die Veröffentlichung der Datei oder Ihr Spiegel steht still. Die bereits abgerufenen Korrekturen zählen weiterhin.

Wenn E-Mails zu Schwachstellen nicht gesendet werden konnten, nennt eine Zeile unter dem Schalter der Schwachstellen ihre Anzahl, zum Beispiel „2 E-Mails warten auf den Versand“. Die nächste Zeile nennt Datum und Ursache des letzten Fehlers, etwa einen Mailserver, der die Verbindung ablehnt. Im gehosteten Dienst umfasst die Anzahl alle aktiven Arbeitsbereiche. Kadratis versucht es bei den nächsten Abrufen erneut, 7 Tage lang. Danach werden die E-Mails aufgegeben: Die Zeile sagt „Einige E-Mails zu Schwachstellen wurden nicht versendet“, und die Ursache bleibt bis zum nächsten erfolgreichen Versand stehen. Siehe [E-Mail-Benachrichtigungen](vulnerabilities.md#e-mail-benachrichtigungen).

Wenn die geplante Aufgabe einer Quelle unter [Geplante Aufgaben](scheduled-tasks.md) ausgeschaltet ist, sagt eine Zeile es: Nur die auf Anforderung gestarteten Abrufe laufen. Die CVE.org-Liste, die Linux-Pakete und die von Herstellern angekündigten Korrekturen haben keine eigene Aufgabe; sie werden von der Aufgabe `vulnerability-feed` abgerufen.

## NVD-Schlüssel

Der NVD-Schlüssel ist optional. Mit ihm erlaubt die NVD 50 Anfragen pro 30 Sekunden statt 5, sodass der erste Abruf früher fertig ist. Fordern Sie ihn kostenlos auf der [Website der NVD](https://nvd.nist.gov/developers/request-an-api-key) an; er kommt per E-Mail.

- **Testen** sendet eine Anfrage mit dem eingegebenen Schlüssel an die NVD, oder mit dem gespeicherten Schlüssel, wenn das Feld leer ist, und sagt in einem Satz, ob die NVD den Schlüssel akzeptiert, ablehnt oder nicht antwortet.
- **Speichern** legt den Schlüssel verschlüsselt ab. Die Seite zeigt ihn nie wieder an: Sie zeigt nur, dass ein Schlüssel festgelegt ist. **Ersetzen** und dann **Speichern** mit leerem Feld entfernt ihn.

Zum Speichern eines Schlüssels braucht die Installation ihr Verschlüsselungsgeheimnis (`SETTINGS_ENCRYPTION_SECRET`). Ohne es sagt die Karte, dass der Schlüssel nicht gespeichert werden kann.

## Einstellungen aus der Konfigurationsdatei

Die Konfigurationsdatei hat Vorrang. Wenn sie `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED`, `TECHNOLOGY_CATALOG_SYNC_ENABLED` oder `NVD_API_KEY` festlegt, zeigt der passende Schalter oder die passende Karte den Wert aus der Datei, gesperrt, mit **In der Konfigurationsdatei festgelegt**. **Testen** bleibt für einen Schlüssel aus der Datei verfügbar. Um den Wert auf dieser Seite festzulegen, entfernen Sie die Zeile aus der Datei und starten Sie Kadratis neu. Die Variablen sind unter [On-Premise-Konfiguration](on-premise/configuration.md#optional-vulnerabilities) beschrieben.

Die Adressen der Spiegel (`NVD_API_BASE_URL`, `CVE_LIST_EXPORT_URL`, `ENDOFLIFE_API_BASE_URL` und die anderen) und der Schlüssel für die Wechselkurse bleiben in der Konfigurationsdatei.

## Ausgehende Adressen

Eine eingeschaltete Quelle braucht ausgehendes HTTPS, Port 443, von der API zu diesen Adressen oder zu Ihren Spiegeln:

| Quelle | Adressen |
|--------|----------|
| Schwachstellen | `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com`, `euvdservices.enisa.europa.eu` |
| CVE.org-Liste | `api.github.com`, `github.com`, `release-assets.githubusercontent.com` |
| Linux-Pakete | `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` |
| Von Herstellern angekündigte Korrekturen | `raw.githubusercontent.com` |
| Technologiekatalog | `endoflife.date` |

Die vollständige Liste steht unter [Firewall-Regeln](on-premise/configuration.md#firewall-regeln).

## Audit

Jede Änderung wird im Audit-Protokoll erfasst, mit den geänderten Schaltern. Für den NVD-Schlüssel sagt der Eintrag nur, dass ein Schlüssel festgelegt oder ersetzt wurde, nie seinen Wert.
