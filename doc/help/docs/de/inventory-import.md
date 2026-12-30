# Inventarimport

Der Inventarimport bringt die Software Ihrer Server mit den genauen Versionen in Ihre Datensätze. Ihre Schwachstellen werden dann mit dem verglichen, was wirklich auf jedem Server läuft: Eine auf einem Server bereits behobene Schwachstelle zählt dort nicht mehr.

Das Inventar kommt aus einer Datei, aus GLPI oder aus Netbox, auf einem Bildschirm, der für alle drei gleich funktioniert:

1. Kadratis liest die Quelle und erkennt, was es kann.
2. **Ihre Antwort** fragt Sie in einfachen Worten nach dem Rest.
3. **Was sich ändert** listet auf, was bereit ist.
4. **Kadratis aktualisieren** schreibt es.

Ihre Datensätze ändern sich nur mit dieser Schaltfläche. Es gibt eine Ausnahme: die automatische Aktualisierung aus GLPI oder Netbox, sobald Sie sie eingeschaltet haben.

## Wo Sie ihn finden

- Pfad: **IT-Landschaft > Inventarimport**, in der Gruppe **Infrastruktur**, unter **Assets**
- Route: `/it/inventory`
- Berechtigung: `infrastructure:admin`, um die Seite zu sehen und für alles, was sie bietet. Um Software mit einer Ihrer Anwendungen zu verknüpfen, brauchen Sie außerdem `applications:member`. Um die Erfassung der Dienstprogramme zu beenden oder wieder aufzunehmen, brauchen Sie `settings:admin`.

Eine Anwendung, die Sie nicht lesen dürfen, erscheint als „Eine Anwendung, die Sie nicht sehen können“. Diese Zeile beantwortet jemand, der sie sehen kann.

## Die Quellen

- **Datei**: eine CSV- oder Excel-Datei, aus einem beliebigen Inventarwerkzeug exportiert oder von Hand ausgefüllt. Sie nennt die Server und ihre Software.
- **GLPI**: die Computer eines verbundenen GLPI und ihre Software, direkt gelesen. Siehe [GLPI](#glpi) weiter unten.
- **Netbox**: die Geräte und virtuellen Maschinen eines verbundenen Netbox. Siehe [Netbox](#netbox) weiter unten.

Wenn GLPI oder Netbox verbunden ist, wechseln Sie oben auf der Seite zwischen den Quellen. Die Seite öffnet sich mit der Quelle, die Sie in diesem Browser zuletzt gewählt haben. Jede hat ihre eigenen Fragen und Änderungen, und **Kadratis aktualisieren** schreibt die der angezeigten Quelle. Die Zeile unter dem Titel nennt das Datum des letzten Lesens und die Anzahl der Server und Programme.

## Eine Datei laden

1. Klicken Sie auf **Vorlage herunterladen**, um eine leere Datei mit den richtigen Spaltentiteln zu erhalten, und füllen Sie sie aus. Sie können auch den Export Ihres eigenen Werkzeugs verwenden.
2. Wenn die Datei Ihren gesamten Bestand abdeckt, setzen Sie zuerst das Häkchen bei **In dieser Datei fehlende Server melden**: Die Datei wird gelesen, sobald Sie sie übergeben.
3. Legen Sie die Datei auf der Seite ab, oder klicken Sie auf **Datei auswählen**.

Kadratis liest die Datei sofort und zeigt dann seine Fragen und was sich ändert. Lehnt es die Datei ab, wird nichts geladen: Der Grund erscheint an Ort und Stelle, mit der betroffenen Zeile. Korrigieren Sie die Datei und übergeben Sie sie erneut.

Um später eine weitere zu laden, klicken Sie auf **Andere Datei**. **Zurück zur Liste** führt zur Seite zurück, ohne etwas zu laden.

Eine Datei enthält höchstens 20 MB und 200.000 Zeilen. Teilen Sie eine größere Datei in mehrere auf und lassen Sie **In dieser Datei fehlende Server melden** bei jeder ohne Häkchen.

### Spalten

Schreiben Sie eine Zeile pro Software und Server. Nur die Spalte **Server** ist Pflicht. Eine Zeile ohne Software fügt nur den Server hinzu.

| Spalte | Was Sie eingeben |
|--------|---------------|
| **Server** | Der Name des Servers. |
| **Server-ID** | Seine Kennung in Ihrem Inventarwerkzeug. An ihr wird der Server von einer Datei zur nächsten erkannt, auch nach einer Umbenennung. |
| **Vollständiger Name (FQDN)** | Zum Beispiel `srv-app-01.example.com`. An ihm wird der Server erkannt, wenn es keine Kennung gibt. |
| **Seriennummer** | Der sicherste Weg, den Server unter Ihren Assets zu finden. |
| **Maschinentyp** | Zum Beispiel `Server` oder `Laptop`. Er unterscheidet die Arbeitsplatzrechner. Maschinen mit Windows 10 und 11 sind Arbeitsplatzrechner, unabhängig von dieser Spalte. |
| **Standort** | Wo der Server steht. Der Name eines Ihrer Standorte wird erkannt. Bei einem anderen Namen fragt Kadratis Sie einmal, welcher Standort es ist. |
| **Betriebssystem**, **Systemversion**, **System-Build** | Das Betriebssystem des Servers mit seiner genauen Nummer. Bei Linux ist der Build der laufende Kernel, wie `uname -r` ihn ausgibt. |
| **Hersteller**, **Software-Name**, **Version** | Was installiert ist, so wie Ihr Werkzeug es schreibt. Geben Sie die vollständige Versionsnummer an: Mit ihr werden die Schwachstellen verglichen. Ein Text wie `latest` oder `installed` ist keine Versionsnummer: siehe [Versionen ohne Nummer](#versionen-ohne-nummer). |
| **Paketformat** | Bei einem Linux-Paket: `deb`, `rpm` oder `apk`. Ist es angegeben und enthält die Datei alle Pakete des Servers, werden die [Linux-Pakete](vulnerabilities.md#linux-packages) einzeln untersucht. |
| **Komponente** | `System`, `integriert` oder `Aktualisierung` für einen Teil des Betriebssystems. Lassen Sie die Zelle bei einem Programm leer. |

Die Titel werden auf Englisch, Französisch, Deutsch und Spanisch angenommen, mit oder ohne Großbuchstaben, Akzente und Leerzeichen. Die Angaben zum Server können in jeder seiner Zeilen stehen.

Sie können den Export eines anderen Werkzeugs unverändert laden. Nur seine Spalte mit den Servernamen muss **Server** heißen. Spalten, die Kadratis nicht kennt, werden ausgelassen, und die Seite nennt sie nach dem Lesen. Wenn zwei Spalten denselben Titel haben, wird die erste gelesen.

### Versionen ohne Nummer

Ein Werkzeug schreibt manchmal ein Wort wie `latest` oder `installed` statt einer Nummer. Kadratis legt dafür keine Version an, und die Zeile sagt es: „latest: keine Versionsnummer, ignoriert“. `n/a`, `unknown`, `none` und Ähnliches zählen als leere Zelle, und die Zeile zeigt keine Version.

In beiden Fällen bleiben die Version und die genaue Nummer, die schon im Datensatz stehen, erhalten. Ein Server, der die Software noch nicht hatte, erhält sie mit unbekannter Version.

Wenn eine Version Ihrer Technologie einen Namen ohne Ziffer hat, etwa `XP`, wird sie an diesem Namen erkannt. Ein Server, dessen Datensatz bereits eine Versionsnummer hat, behält diese Nummer.

### In der Datei fehlende Server

Setzen Sie das Häkchen bei **In dieser Datei fehlende Server melden**, wenn die Datei Ihren gesamten Bestand abdeckt. Zu jedem bereits gelesenen Server, der darin fehlt, fragt Kadratis Sie dann, ob sein Datensatz außer Betrieb gesetzt werden soll. Lassen Sie das Feld bei einer unvollständigen Datei leer: Die Server, die sie nicht nennt, bleiben unverändert.

Das Feld betrifft nur die Server. Bei einem Server, der in der Datei steht, nennen seine Zeilen immer seine gesamte Software: Kadratis fragt Sie nach dem, was eine neue Datei für ihn nicht mehr nennt.

Der Import löscht keinen Server, ob mit oder ohne Häkchen.

## Ihre Antwort { #your-input }

**Ihre Antwort** enthält nur, was Kadratis nicht weiß. Zuerst kommen die Server, dann die Software, die mit den meisten Schwachstellen zuerst, dann die [Abweichungen](#abweichungen). Jede Zeile ist eine Frage, mit dem Grund, aus dem sie gestellt wird, und ihren Antworten als Schaltflächen. Klicken Sie auf den Namen eines Servers oder einer Software, um die Details und die bisherigen Entscheidungen zu sehen. Eine Anzahl von Programmen oder Servern öffnet deren Liste.

Ohne Antwort wartet die Zeile. Alles andere kann geschrieben werden, und Sie können an einem anderen Tag antworten. Ihre Antworten werden sofort gespeichert und gelten auch für die nächsten Importe und die nächsten Versionen.

### Server

Kadratis sucht jeden Server unter Ihren Assets nach der Seriennummer, dann nach dem vollständigen Namen, dann nach dem Namen.

- **Es findet einen, ohne Widerspruch**: Der Server ist bereit, unter **Was sich ändert**.
- **Es findet nichts Ähnliches**: Der Server wird als neuer Server vorgeschlagen, ebenfalls unter **Was sich ändert**.
- **Es hat einen Zweifel**, etwa bei einer anderen Seriennummer, einem Datensatz außer Betrieb oder zwei Maschinen mit demselben Namen: Es fragt Sie. Antworten Sie mit Ja, oder wählen Sie **Neuer Server**, **Etwas anderes**, **Schon in Kadratis…** oder **Ignorieren**.

Die Software eines Servers, der auf eine Antwort wartet, wartet mit ihm.

### Software

Kadratis gibt jeder Software einen der [drei Typen](utilities.md#three-types): Anwendung, Technologie oder Dienstprogramm. Ein Produkt des Katalogs ist eine Technologie. Agenten, Browser, Büro- und Administrationswerkzeuge sind Dienstprogramme. Eine Software, die den Namen einer Ihrer Anwendungen trägt, wird dieser Anwendung zugeordnet. Der Import legt keine Technologie und kein Dienstprogramm mit dem Namen einer Ihrer Anwendungen an, außer Sie wählen es.

Kadratis fragt Sie nur nach der Software, die es nicht einordnen kann:

- **Wenn es ein Produkt vorschlagen kann**, bittet es Sie, es zu bestätigen.
- **Wenn es den Namen nicht kennt**, fragt es „Ein Dienstprogramm?“. **Ja, ein Dienstprogramm** legt eines an.
- **Etwas anderes** öffnet die anderen Vorschläge und eine Suche in Ihren Technologien, Dienstprogrammen und Anwendungen, im Katalog und in den Namen von CVE.org. Sie können dort auch eine Technologie, eine Anwendung oder ein Dienstprogramm neu anlegen. Um einen anderen Namen zu vergeben, geben Sie ihn zuerst ein. Eine neue Anwendung erhält eine Bereitstellung in der Umgebung jedes Servers, auf dem die Software läuft, und erfordert die Berechtigung `applications:member`.
- **Ignorieren**: lässt die Software beiseite, jetzt und bei den nächsten Importen.

### Abweichungen

Wenn das Inventar und ein Datensatz nicht übereinstimmen, ist das eine Frage wie die anderen. Was eine Person erfasst hat, bleibt, bis Sie anders entscheiden.

| Was abweicht | Ihre Antworten |
|--------------|--------------|
| Eine Version, ein Betriebssystem, ein Name, eine Seriennummer, eine IP-Adresse, ein Rack | **13.2.9 übernehmen** korrigiert den Datensatz. **13.2.1 behalten** lässt ihn, wie er ist. Bei einem langen Wert heißen die Schaltflächen **Inventar übernehmen** und **Behalten**. |
| Software, die das Inventar auf einem Server nicht mehr liest oder nicht mehr verfolgt | **Entfernen** nimmt sie in Kadratis vom Server. Sie kommt zurück, wenn ein Import sie wieder liest. **Behalten** lässt sie stehen. |
| Software oder ein Betriebssystem, das jemand aus dem Datensatz entfernt hat und das Inventar noch liest | **Wieder eintragen** oder **Weglassen**. |
| Ein Server, den das Inventar nicht mehr liest | **Datensatz außer Betrieb setzen** gibt ihm den Lebenszyklus „Außer Betrieb“ und löscht nichts. **Behalten** lässt den Datensatz, wie er ist. |
| Die Anwendung der Software hat keine Bereitstellung in der Umgebung des Servers oder mehrere | Wählen Sie die **Bereitstellung**, dann **Bestätigen**. Oder **Ignorieren**. |
| Mehrere Antworten sind möglich, etwa bei zwei genauen Nummern, die sich widersprechen, oder der Wert gehört zu einer anderen Quelle wie Netbox | **Datensatz öffnen**, um es dort zu klären, oder **Behalten**. |

**In welcher Bereitstellung ist dieser Server?** Das Menü listet die Bereitstellungen der Anwendung in Betrieb auf, dann eine neue Bereitstellung für jede Umgebung, die keine hat. **Andere Bereitstellung…** legt eine neben den anderen an, zum Beispiel eine zweite Produktionsbereitstellung für ein Unternehmen: Geben Sie ihre Umgebung, ihren Namen und ihre Unternehmen an. Angeboten werden die Unternehmen der Anwendung. Kadratis wählt die einzige Bereitstellung der Anwendung aus, oder eine neue in der Umgebung des Servers. Ändern Sie sie bei Bedarf. Hat die Anwendung in dieser Umgebung genau eine Bereitstellung, fragt Kadratis nichts: Die Zeile der Software zeigt sie unter **Was sich ändert**, und Sie können sie dort ändern. Ist die gewählte Bereitstellung bei der Aktualisierung nicht mehr in Betrieb, kommt die Frage zurück. Stellen mehrere Server dieselbe Frage zu einer Anwendung, setzen Sie das Häkchen bei **Auch für die anderen Server in diesem Fall**, um nur einmal zu antworten.

Wenn Sie das Inventar übernehmen, ändert sich der Datensatz bei der nächsten Aktualisierung. Bis dahin steht die Zeile unter **Aktualisierte Datensätze**. Sobald Sie eine Version übernommen haben, halten die nächsten Importe sie aktuell.

Wenn Sie Ihren Datensatz behalten, kommt die Frage nur zurück, wenn das Inventar oder Ihr Datensatz etwas anderes sagt.

### Die Prüfung durch Kad { #kad }

Wenn Ihr Arbeitsbereich den Assistenten hat, geht Kad nach jedem Import die Fragen durch. Sie warten, bis er fertig ist, und eine Zeile zeigt, wie viele noch übrig sind. **Fragen schon jetzt ansehen** zeigt sie sofort.

Was Kad klärt, kommt unter **Was sich ändert** oder zu dem, was beiseitegelassen ist, mit dem Vermerk „Kad“ und seiner Begründung. Vor **Kadratis aktualisieren** wird nichts geschrieben, und Sie können jede seiner Antworten korrigieren.

Er wählt unter den Vorschlägen einer Zeile oder lässt eine Komponente beiseite, deren Name sagt, was sie ist, etwa einen Treiber, ein Update oder eine Bibliothek. Er prüft jede Wahl zweimal. Wenn ein Zweifel bleibt, etwa bei einem anderen Hersteller oder einer möglichen Testmaschine, schlägt er eine Antwort vor: Die Frage bleibt, mit dem Vermerk „Kad“ und seiner Begründung. **Die 6 Vorschläge von Kad annehmen** nimmt sie alle zusammen an. Ohne Vorschlag sagt die Frage, was fehlt. Er schlägt auch den Typ einer Software vor, mit seiner Begründung.

Einige Entscheidungen treffen immer Sie:

- einen Server anlegen, wenn ein Datensatz ihm ähnelt;
- eine Verknüpfung, die zwei Server zusammenführen könnte;
- eine Laufzeitumgebung wie Java, die eigene Schwachstellen hat;
- was eine Person bereits entschieden oder aufgehoben hat.

Wenn Kad vor dem Ende aufhört, sagt die Seite, warum, und **Kad prüfen lassen** startet ihn erneut. Wenn er sein Tageslimit erreicht hat, macht er am nächsten Tag von selbst weiter. Wenn die enthaltenen Nachrichten des Monats aufgebraucht sind, macht er weiter, sobald es wieder Nachrichten gibt. Mit dem enthaltenen KI-Modell verbrauchen seine Prüfungen die [enthaltenen Nachrichten](ai-models.md) des Arbeitsbereichs, die er sich mit dem Assistenten teilt. Damit er nur auf Ihre Anfrage prüft, schalten Sie **Kad prüft jeden Import** in den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities) aus. Eine laufende Prüfung, die niemand angefordert hat, endet dann.

Das KI-Modell erhält Hersteller, Name, Versionen und Systeme einer Software sowie ihre Vorschläge. Bei einem Server erhält es den vollständigen Namen der Maschine samt Domäne, ihr System sowie Name und System der Datensätze, zu denen sie gehören kann. Es erhält nie eine Adresse oder eine Seriennummer.

## Was sich ändert

**Was sich ändert** enthält alles, was die nächste Aktualisierung schreibt. Korrigieren Sie bei Bedarf eine Zeile:

- **Neue Server**: Jeder hat einen Typ, eine Umgebung und einen Standort, vorgeschlagen nach dem Inventar, Ihrer letzten Wahl und Ihren anderen Servern. Ein Standort, den Sie hier anlegen, wird mit dem Rest geschrieben, wenn Sie auf **Kadratis aktualisieren** klicken. Ändern Sie sie in der Zeile, oder für alle neuen Server in der Zeile **Für alle**. **Ändern** verknüpft den Server mit einem vorhandenen Datensatz. **Ignorieren** lässt ihn beiseite, mit seiner Software.
- **Server, die schon in Kadratis sind**: der Datensatz, als der jeder Server erkannt wurde, und warum.
- **Aktualisierte Datensätze**: ein neues Betriebssystem oder eine neue genaue Nummer bei einem vorhandenen Server, die Abweichungen, bei denen Sie das Inventar übernommen haben, und die Technologien und Dienstprogramme, die zu ergänzen sind.
- **Anwendungen**, **Technologien** und **Dienstprogramme**: was aus jeder Software wird, mit den Servern, auf denen sie läuft. Siehe [Der Typ jeder Software](#utilities). Eine neue Anwendung zeigt auch die Umgebungen ihrer Bereitstellungen. Eine Anwendung, die Sie bereits haben, zeigt die Bereitstellung, in die ihre neuen Server kommen: Klicken Sie darauf, um eine andere zu wählen. Unter **Andere Bereitstellung…** wählen Sie auch, welche dieser Server dorthin kommen.

Eine von Hand ohne Kennung erfasste Technologie oder ein solches Dienstprogramm wird bei der nächsten Aktualisierung ergänzt, wenn Kadratis sich des Produkts sicher ist: derselbe Name und kein anderer Hersteller. Die Zeile zeigt zum Beispiel „Zu ergänzen: Hersteller Grafana Labs, Kennungen von Grafana“. Der Name bleibt, und Kennungen, die Sie entfernt haben, kommen nicht zurück. Die automatische Aktualisierung von GLPI ergänzt diese Datensätze nicht.

**Ändern** korrigiert, was Kadratis oder Kad gefunden hat. **Rückgängig** nimmt Ihre eigene Antwort zurück.

Wenn Sie Software ändern oder ignorieren, die bereits auf Ihren Servern eingetragen ist, bleiben ihre Verknüpfungen bestehen. Kadratis fragt Sie dann, ob sie entfernt werden sollen.

### Der Typ jeder Software { #utilities }

Eine Software, die die Aktualisierung anlegt, hat ein Menü für ihren Typ: **Neue Anwendung**, **Neue Technologie** oder **Neues Dienstprogramm**. Kadratis schlägt einen vor. Ändern Sie ihn vor der Aktualisierung, und der Import merkt sich Ihre Wahl.

Eine Software, die einer Ihrer Anwendungen zugeordnet wird, wird zu deren [verfolgter Software](applications.md#tracked-software). Die Aktualisierung verknüpft den Server mit der Anwendung und erfasst die Version. Sie brauchen die Berechtigung `applications:member`.

Nach **Entfernen** bei der verfolgten Software einer Anwendung führt der Import ihre Bereitstellungen weiter und verfolgt für sie keine Software, bis jemand eine wählt. Nach einem Wechsel der Software schreibt der nächste Import die Versionen zur neuen.

Wenn Sie keine Dienstprogramme erfassen möchten, klicken Sie auf **Dienstprogramme nicht mehr erfassen** in der Gruppe **Dienstprogramme**. Sie brauchen das Recht, die Einstellungen der IT-Landschaft zu verwalten (`settings:admin`), und die Schaltfläche erscheint, wenn Schwachstellen verfolgt werden. Neue Dienstprogramme werden dann beiseitegelassen, unter **Dienstprogramme, die Sie nicht erfassen**. Die vorhandenen bleiben aktuell. **Aufheben** erfasst ein einzelnes, und **Dienstprogramme wieder erfassen** holt alle zurück.

Nach der Aktualisierung öffnet **Dienstprogramme anzeigen** ihre Liste. Siehe [Dienstprogramme](utilities.md).

### Was beiseitegelassen ist

**Zeigen, was beiseitegelassen ist (128)** unten auf der Seite zeigt, was nicht geschrieben wird, gruppiert nach Grund. Kadratis lässt von selbst beiseite: Komponenten des Systems, mitgelieferte Anwendungen, Updates, Bibliotheken, die üblichen Pakete der Linux-Distributionen und Arbeitsplatzrechner. Gelesen werden nur die Arbeitsplatzrechner, die bereits einen Datensatz in Ihren Assets haben.

**Arbeitsplatzrechner**: Eine Maschine mit Windows 10 oder 11 ist ein Arbeitsplatzrechner. Die Zeile unter dem Titel zählt sie, zum Beispiel „3 Arbeitsplatzrechner mit Windows 11 ausgelassen“, mit **Aufheben**. Verwenden Sie es, wenn einige dieser Maschinen als Server dienen: Sie werden dann wie die anderen gelesen. Bei mehr als 200 kommt ihre Software mit dem nächsten Lesen.

Was beiseitegelassen ist, bleibt es auch bei späteren Importen, unabhängig von der Version, bis Sie auf **Aufheben** klicken. Bei einer Zeile, die Kadratis selbst beiseitegelassen hat, wählen Sie dann, worum es sich handelt. Eine Komponente, die Kad beiseitegelassen hat, wird erneut geprüft, wenn ein Import ein Produkt findet, das sie sein könnte.

Auch die Datensätze, die Sie unverändert behalten haben, stehen hier. **Aufheben** stellt die Frage erneut.

## Kadratis aktualisieren

**Kadratis aktualisieren (42)** nennt die Anzahl der bereiten Zeilen. Ein Klick schreibt sie alle. Eine Zeile sagt danach, was getan wurde und wie viele Fragen noch offen sind, und **Details ansehen** öffnet den **Importbericht**. Wenn es nichts zu schreiben gibt, fehlt die Schaltfläche.

Wenn sich das Inventar inzwischen geändert hat, wird nichts geschrieben. Die Seite zeigt die neue Liste: Prüfen Sie sie und klicken Sie erneut.

Sie können so oft aktualisieren, wie Sie möchten. Danach vergleicht die Seite [Schwachstellen](vulnerabilities.md) die genaue Version jedes Servers. Ein Linux-Server, der alle seine Pakete aufführt, wird mit den Hinweisen seiner Distribution verglichen: siehe [Linux-Pakete](vulnerabilities.md#linux-packages).

Was ein Inventar zum ersten Mal bringt, löst keine E-Mail aus. Eine später veröffentlichte Schwachstelle wird wie gewohnt gemeldet.

### Genaue Nummern

Wenn eine Person eine genaue Nummer leer gelassen hat, trägt die Aktualisierung sie ein, und die nächsten halten sie aktuell. Sie überschreibt nie eine Nummer, die eine Person eingetragen hat.

Ein Beispiel: Sie haben Grafana 13.2 auf einem Server erfasst, ohne die genaue Nummer, und das Inventar liest 13.2.9. Die Zeile zeigt „Genaue Nummer einzutragen: 13.2.9“.

- Nur die Nummer wird geschrieben. Die Version, die Notiz und der Autor der Verknüpfung bleiben, und die Historie des Servers sagt, welcher Import die Nummer eingetragen hat.
- Sobald Sie die Nummer ändern oder leeren, gehört sie Ihnen. Ein Import schreibt sie nicht mehr, und Kadratis fragt Sie, wenn es eine andere liest.
- Wenn zwei Felder oder zwei Inventare mehr oder weniger von derselben Nummer angeben, bleibt die genaueste erhalten. Eine spätere, weniger genaue Angabe entfernt sie nicht. Das ist bei Windows wichtig, wo der letzte Teil der Patchstand ist: `10.0.20348.2402` bleibt, wenn eine Angabe nur `10.0.20348` lautet.
- Wenn ein Windows-Server mit zwei Patchständen gelesen wird, die sich widersprechen, etwa `10.0.20348.2402` und `10.0.20348.2966`, übernimmt Kadratis keinen davon und bittet Sie, den richtigen im Datensatz einzutragen. Haben Sie bereits einen der beiden eingetragen, fragt es nicht.
- Wenn Sie die Entscheidung zur Software oder zum Server aufheben, wird eine von einem Import eingetragene Nummer wieder geleert. Eine von Ihnen eingetragene bleibt.
- Bei einer von Ihnen erfassten Verknüpfung wartet die automatische Aktualisierung aus GLPI, bis Sie selbst einmal aktualisiert haben. Danach hält sie die Nummer von selbst aktuell.

### Abgelehnte Zeilen

Ein Datensatz kann eine Änderung ablehnen, zum Beispiel weil sein Standort gelöscht wurde oder sein Name bereits vergeben ist. Der Rest wird trotzdem geschrieben. Der Bericht nennt jede abgelehnte Zeile mit dem Grund, und die Zeile wird wieder zu einer Frage. Ein abgelehntes Betriebssystem wird bei der nächsten Aktualisierung erneut versucht.

### Verlauf

Die Schaltfläche **Verlauf** oben rechts auf der Seite zeigt bei einer Datei und bei GLPI die geladenen Dateien, die Lesevorgänge von GLPI und die angewendeten Änderungen, mit Datum und Person. **Details anzeigen** öffnet den vollständigen Bericht.

## Der nächste Import

Übergeben Sie eine neue Datei oder lesen Sie GLPI erneut, wann immer Sie aktuelle Versionen möchten. Nur das Neue verlangt Ihre Aufmerksamkeit:

- Ein aktualisiertes Betriebssystem oder aktualisierte Software, die Sie schon haben, kommt direkt unter **Was sich ändert**.
- Verschwundene Software oder eine Version, die von der Eingabe einer Person abweicht, ist eine Frage.
- Eine Technologie, die Sie von einem Server entfernt haben, kommt nur zurück, wenn Sie **Wieder eintragen** antworten.
- Was Sie beiseitegelassen haben, bleibt es.

## GLPI

Die Ansicht **GLPI** liest das Inventar, das Ihre GLPI-Agenten bereits senden. In GLPI wird nichts geschrieben.

### Einschalten

1. Verbinden Sie GLPI unter **Administration > Integrationen**: seine Adresse und ein Benutzer-Token. Es ist dieselbe Verbindung wie für die Tickets, und das Inventar wird auch gelesen, wenn der Ticketimport ausgeschaltet ist.
2. Schalten Sie **Software-Inventar lesen** ein und speichern Sie.
3. Öffnen Sie im Inventarimport die Ansicht **GLPI** und klicken Sie auf **Jetzt lesen**. Die Zeile unter dem Titel nennt das Datum des Lesens und was gefunden wurde.

In Kadratis verlangt die GLPI-Karte die Berechtigung `ai_settings:admin`, und ihre beiden Inventarschalter verlangen `infrastructure:admin`.

In GLPI braucht das Konto das Recht, Computer und Software zu lesen, in allen Entitäten. Wenn es nicht alle Computer sieht, sagt die Seite es, und die Server, die es nicht sieht, werden nicht als verschwunden gemeldet.

### Standorte

GLPI nennt für jeden Computer einen Ort, zum Beispiel `Frankreich > Lyon > Raum 2`. Kadratis sucht einen Ihrer Standorte mit demselben Namen und beginnt mit dem genauesten: `Raum 2`, dann `Lyon`, dann `Frankreich`.

- **Der Name wird gefunden**: Der neue Server erhält diesen Standort.
- **Der Name wird nicht gefunden**: Kadratis fragt Sie einmal, unabhängig von der Zahl der Server an diesem Ort. Wählen Sie einen Standort oder legen Sie einen an: Er wird mit dem Rest geschrieben, wenn Sie auf **Kadratis aktualisieren** klicken. Ein Kontrollkästchen gibt dieselbe Antwort für die anderen Orte daneben, zum Beispiel für alle Räume eines Gebäudes.
- **GLPI nennt keinen Ort**: Der neue Server erhält den üblichen Vorschlag, mit dem Hinweis **Kein Ort in GLPI**.

Bei einem Server, der bereits einen Datensatz hat, ist ein anderer Standort eine Abweichung: Beide Werte werden angezeigt, und ohne Ihre Antwort ändert sich nichts. Ein Kontrollkästchen gibt dieselbe Antwort für alle Server im gleichen Fall.

Ihre Antworten bleiben unter **IT-Landschaft > Einstellungen** auf dem Tab **GLPI** gespeichert, neben **Netbox**. Die Schaltfläche **Zuordnungen** der Ansicht **GLPI** öffnet ihn. Die Tabelle zeigt die Orte von GLPI, die Zahl der Server und den Standort zu jedem Ort. Sie können eine Zeile jederzeit ändern: Die neuen Server folgen sofort, und bei vorhandenen Datensätzen entstehen Abweichungen im Import. Vor dem ersten Lesen bietet der Tab **Jetzt lesen** an.

In GLPI braucht das Konto das Recht, die Standorte zu lesen. Ohne dieses Recht werden die Server ohne Ort gelesen.

### Automatische Aktualisierung

Schalten Sie **Automatisch aktualisieren** ein, damit GLPI alle 6 Stunden gelesen wird. Das beginnt, nachdem eine Person zum ersten Mal gelesen hat. Die bereits geschriebenen Server bleiben aktuell: ihr Betriebssystem und die Software, die bereits auf mindestens einem Server geschrieben ist. Findet sich eine Anwendung auf einem weiteren dieser Server, fügt Kadratis ihn der einzigen Bereitstellung seiner Umgebung hinzu, oder der, die Sie hier gewählt haben. Neue Server, neue Software und Abweichungen warten auf der Seite auf Sie, ebenso ein Betriebssystem, das noch nicht zu Ihren Technologien gehört.

### Wenn sich GLPI ändert

- **Ein erneut hinzugefügter Computer.** GLPI gibt ihm eine neue Nummer. Kadratis erkennt ihn an seiner Seriennummer, oder an seinem Namen, wenn er keine hat, und behält seinen Datensatz. Die Details des Servers zeigen die Änderung unter **Entscheidungen**.
- **Eine andere GLPI-Adresse.** Lesen Sie sie einmal selbst. Die Server werden auf dieselbe Weise erkannt. Die anderen werden als neue Server gelesen, und Kadratis fragt Sie nach denen, die es unter der neuen Adresse nicht gibt. Es wird nichts automatisch geschrieben, bis Sie die Server geprüft und hier einmal bestätigt haben, mit **Kadratis aktualisieren** oder, wenn es nichts zu schreiben gibt, mit **Diese Server bestätigen**.
- **Ein fehlgeschlagenes Lesen.** Ihre Datensätze bleiben, wie sie sind. Ein Lesevorgang umfasst höchstens 20 Minuten, 200 MB und 300.000 Zeilen pro GLPI-Tabelle (die Arbeitsplatzrechner und ihre Software zählen mit).

### GLPI und Netbox zusammen

Jedes liefert, was es am besten kennt:

| Information | Netbox und GLPI kennen beide den Server | Nur GLPI kennt ihn |
|-------------|--------------------------------------|---------------------|
| Name, Typ, Standort, Rack, Seriennummer, IP-Adresse | Netbox | GLPI füllt, was leer ist (Hostname, Seriennummer, IP-Adresse, Rack). Ein anderer Standort ist eine Abweichung. |
| Betriebssystem und seine Version | GLPI | GLPI |
| Software | GLPI | GLPI |
| Was eine Person eingegeben hat | Bleibt erhalten (die Aktualisierung trägt eine leere genaue Nummer ein) | Bleibt erhalten (die Aktualisierung trägt eine leere genaue Nummer ein) |

- Bei einem Server, den Netbox nicht hat, steht **Netbox kennt ihn nicht.**
- Wenn ein Server aus einem der beiden verschwindet, fragt Kadratis Sie danach. Sie können seinen Datensatz außer Betrieb setzen, sobald auch das andere ihn nicht mehr sieht.
- Wenn GLPI getrennt wird, das Lesen seines Inventars ausgeschaltet ist oder seit sieben Tagen kein Lesen erfolgreich war, liefert Netbox das Betriebssystem bei seiner nächsten Synchronisierung wieder.

## Netbox

Die Ansicht **Netbox** enthält die Geräte und virtuellen Maschinen Ihres Netbox. Sie funktioniert genauso, mit einigen Unterschieden:

- **Netbox neu lesen** aktualisiert die Seite. **Zuordnungen** öffnet die Einstellungen, die festlegen, welche Rollen und Standorte importiert werden.
- **Ignorieren** und **Behalten** werden sofort gespeichert: Sie ändern kein Asset. Verknüpfen, Anlegen und Außerbetriebsetzen warten im offenen Browser-Tab auf **Kadratis aktualisieren**. Wenn Sie den Tab schließen, gehen sie verloren.
- Ein großes Inventar wird in Teilen von 500 Objekten bearbeitet. Der nächste Teil erscheint nach der Aktualisierung.
- Wenn die automatische Synchronisierung eingeschaltet ist, schreibt der stündliche Lauf, was keine Frage aufwirft. Der Rest wartet hier auf Sie.

Die Abgleichsregeln und die Felder, die Netbox ausfüllt, stehen unter [Netbox-Synchronisierung](netbox.md).
