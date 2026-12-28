# Inventarimport

Der Inventarimport bringt die Software Ihrer Server mit den genauen Versionen in Ihre Datensätze. Ihre Schwachstellen werden dann mit dem verglichen, was wirklich auf jedem Server läuft: Eine auf einem Server bereits behobene Schwachstelle zählt dort nicht mehr.

Das Inventar kommt aus einer Datei, aus GLPI oder aus Netbox. Kadratis erkennt die meiste Software selbst und fragt Sie nach dem Rest. Jede Frage kommt nur einmal: Ihre Antwort gilt auch für die nächsten Importe und die nächsten Versionen.

Nichts, was Sie auf dieser Seite tun, ändert Ihre Server, Technologien oder Anwendungen, bevor Sie auf **Anwenden** klicken. Es gibt drei Ausnahmen: **Aktualisieren** unter **Abweichungen**, das Ihnen zuerst zeigt, was sich ändert, **Jetzt stilllegen** bei einem Netbox-Objekt und die automatische Aktualisierung aus GLPI oder Netbox, sobald Sie sie einschalten.

## Wo Sie ihn finden

- Pfad: **IT-Landschaft > Inventarimport**, in der Gruppe **Infrastruktur**, unter **Assets**
- Route: `/it/inventory`
- Berechtigung: `infrastructure:admin`, um die Seite zu sehen und für alles, was sie bietet. Um Software mit einer Ihrer Anwendungen zu verknüpfen, brauchen Sie außerdem `applications:member`.

Eine Anwendung, die Sie nicht lesen dürfen, erscheint als „Eine Anwendung, die Sie nicht sehen können“. Um diese Zeile kümmert sich jemand, der sie sehen kann.

## Die Quellen

- **Datei**: eine CSV- oder Excel-Datei, aus einem beliebigen Inventarwerkzeug exportiert oder von Hand ausgefüllt. Sie nennt die Server und ihre Software.
- **GLPI**: die Computer eines verbundenen GLPI und ihre Software, direkt gelesen. Siehe [GLPI](#glpi) weiter unten.
- **Netbox**: die Geräte und virtuellen Maschinen eines verbundenen Netbox. Siehe [Netbox](#netbox) weiter unten.

Wenn GLPI oder Netbox verbunden ist, wechseln Sie oben auf der Seite zwischen den Quellen. Jede Ansicht hat ihre eigenen Listen, und **Anwenden** schreibt, was die Ansicht zeigt. Die Zeile unter dem Titel nennt das Datum des letzten Lesens und die Anzahl der Server und Installationen.

## Eine Datei laden

1. Klicken Sie auf **Datei laden**.
2. Klicken Sie auf **Vorlage herunterladen**, um eine leere Datei mit den richtigen Spaltentiteln zu erhalten, und füllen Sie sie aus.
3. Legen Sie Ihre Datei im Fenster ab. **Vorabprüfung** liest sie und zeigt, was sie findet, ohne etwas zu laden.
4. Laden Sie die Datei. Die Listen der Seite füllen sich.

Eine Datei enthält höchstens 20 MB und 200.000 Zeilen. Wenn eine Zeile einen Fehler hat, wird nichts geladen, und das Fenster nennt die Zeile. Teilen Sie eine größere Datei in mehrere auf und lassen Sie **Die Datei enthält alle Server** bei jeder ohne Häkchen.

### Spalten

Schreiben Sie eine Zeile pro Software und Server. Nur die Spalte **Server** ist Pflicht. Eine Zeile ohne Software fügt nur den Server hinzu.

| Spalte | Was Sie eingeben |
|--------|---------------|
| **Server** | Der Name des Servers. |
| **Server-ID** | Seine Kennung in Ihrem Inventarwerkzeug. An ihr wird der Server von einer Datei zur nächsten erkannt, auch nach einer Umbenennung. |
| **Vollständiger Name (FQDN)** | Zum Beispiel `srv-app-01.example.com`. An ihm wird der Server erkannt, wenn es keine Kennung gibt. |
| **Seriennummer** | Der sicherste Weg, den Server unter Ihren Assets zu finden. |
| **Maschinentyp** | Zum Beispiel `Server` oder `Laptop`. Er unterscheidet die Arbeitsplatzrechner. |
| **Betriebssystem**, **Systemversion**, **System-Build** | Das Betriebssystem des Servers mit seiner genauen Nummer. Bei Linux ist der Build der laufende Kernel, wie `uname -r` ihn ausgibt. |
| **Hersteller**, **Software-Name**, **Version** | Was installiert ist, so wie Ihr Werkzeug es schreibt. Geben Sie die vollständige Versionsnummer an: Mit ihr werden die Schwachstellen verglichen. Ein Text wie `latest` oder `installed` ist keine Versionsnummer: siehe [Versionen ohne Nummer](#versionen-ohne-nummer). |
| **Paketformat** | Bei einem Linux-Paket: `deb`, `rpm` oder `apk`. Ist es angegeben und enthält die Datei alle Pakete des Servers, werden die [Linux-Pakete](vulnerabilities.md#linux-packages) einzeln untersucht. |
| **Komponente** | `System`, `integriert` oder `Aktualisierung` für einen Teil des Betriebssystems. Lassen Sie die Zelle bei einem Programm leer. |

Die Titel werden auf Englisch, Französisch, Deutsch und Spanisch angenommen, mit oder ohne Großbuchstaben, Akzente und Leerzeichen. Die Angaben zum Server können in jeder seiner Zeilen stehen.

Sie können den Export eines anderen Werkzeugs unverändert laden. Nur seine Spalte mit den Servernamen muss **Server** heißen. Spalten, die Kadratis nicht kennt, werden ausgelassen, und die Prüfung nennt sie. Wenn zwei Spalten denselben Titel haben, wird die erste gelesen.

### Versionen ohne Nummer

Ein Werkzeug schreibt manchmal ein Wort wie `latest` oder `installed` statt einer Nummer. Kadratis legt dafür keine Version an, und die Zeile sagt es vor dem **Anwenden**: „latest: keine Versionsnummer, ignoriert“. `n/a`, `unknown`, `none` und Ähnliches zählen als leere Zelle, und die Zeile zeigt keine Version.

In beiden Fällen bleiben die Version und die genaue Nummer, die schon im Datensatz stehen, erhalten. Ein Server, der die Software noch nicht hatte, erhält sie mit unbekannter Version.

Wenn eine Version Ihrer Technologie einen Namen ohne Ziffer hat, etwa `XP`, wird sie an diesem Namen erkannt. Ein Server, dessen Datensatz bereits eine Versionsnummer hat, behält diese Nummer.

### In der Datei fehlende Server

Setzen Sie das Häkchen bei **In dieser Datei fehlende Server melden**, wenn die Datei Ihren gesamten Bestand abdeckt. Ein bereits gelesener Server, der darin fehlt, erscheint dann unter **Abweichungen** als **Server nicht mehr gelesen**. Lassen Sie das Feld bei einer unvollständigen Datei leer: Die Server, die sie nicht nennt, bleiben unverändert.

Der Import löscht nichts, ob mit oder ohne Häkchen. Ein verschwundener Server behält seinen Datensatz, bis Sie ihn selbst ändern.

Das Feld betrifft nur die Server. Bei einem Server, der in der Datei steht, nennen seine Zeilen immer seine gesamte Software: Was eine neue Datei für ihn nicht mehr nennt, erscheint unter **Abweichungen**.

## Die Listen

### Zu entscheiden

**Zu entscheiden** enthält alles, wobei Kadratis nicht sicher ist. Zuerst kommen die Server, dann die Software, die mit den meisten Schwachstellen zuerst. Jede Zeile zeigt, was die Quelle gesehen hat, einen Vorschlag und den Grund der Frage, zum Beispiel „Gleicher Name, anderer Hersteller.“ oder „Kein Datensatz mit diesem Namen.“

Klicken Sie auf den Namen einer Zeile, um ihre Server, ihre Versionen und die bisherigen Entscheidungen zu sehen.

### Bereit

**Bereit** enthält, was das nächste **Anwenden** schreibt: was Kadratis sicher erkannt hat und was Sie angenommen haben. Sie können alles noch ändern.

### Zu aktualisierende Server

Unter **Bereit** listet **Zu aktualisierende Server** die Server auf, die bereits einen Datensatz haben und deren Betriebssystem neu ist oder sich geändert hat, auch wenn nur seine genaue Nummer anders ist. Jede Zeile zeigt, was der Datensatz enthält und was **Anwenden** schreibt. Ein von einer Person erfasstes Betriebssystem bleibt, wie es ist: Weicht es ab, erscheint es unter **Abweichungen**.

### Warten auf einen Server

Unter **Bereit** listet **Warten auf einen Server** die Software auf, die Kadratis auf Servern erkannt hat, über die Sie noch nicht entschieden haben. Die Zahl auf dem Tab **Bereit** enthält sie. **Anwenden** schreibt für sie nichts, und seine eigene Zahl lässt sie aus. Ein Link führt zu den Servern, über die zu entscheiden ist.

### Aussortiert

**Aussortiert** enthält, was nicht geschrieben wird, gruppiert nach Grund. Klicken Sie auf eine Gruppe, um sie zu öffnen. Kadratis sortiert von selbst aus: Komponenten des Systems, mitgelieferte Anwendungen, Updates, Bibliotheken, die üblichen Pakete der Linux-Distributionen und Arbeitsplatzrechner.

Was aussortiert ist, bleibt auch bei späteren Importen aussortiert, unabhängig von der Version, bis Sie es aufheben. Eine Ausnahme ist eine Komponente, die Kad aussortiert hat: siehe [Die Prüfung durch Kad](#kad).

### Abweichungen

**Abweichungen** erscheint, wenn das Inventar und Ihre Datensätze nicht übereinstimmen. **Anwenden** ändert daran nichts: Was eine Person erfasst hat, bleibt, bis Sie anders entscheiden.

Wenn das Inventar recht hat, klicken Sie in der Zeile auf **Aktualisieren**, oder markieren Sie mehrere Zeilen und klicken Sie über der Liste auf **Aktualisieren**. Das Fenster **Was sich ändert** zeigt, was geschrieben wird. Klicken Sie im Fenster auf **Aktualisieren**, um zu bestätigen.

Was **Aktualisieren** bewirkt, hängt von der Abweichung ab:

- **Andere Version**: Der Server übernimmt die Version des Inventars. Die nächsten Importe halten sie dann aktuell.
- **Anderes Betriebssystem**, **Anderer Name**, **Andere Seriennummer**, **Andere IP-Adresse**, **Anderes Rack**: Der Datensatz übernimmt den Wert des Inventars.
- **Nicht mehr gelesen**, **Wird nicht mehr aktualisiert**: Die Software wird in Kadratis vom Server entfernt. Sie kommt zurück, wenn ein Import sie wieder liest.
- **Verknüpfung von einer Person gelöscht**, **Betriebssystem von einer Person gelöscht**: Der Eintrag wird wiederhergestellt.
- **Keine Bereitstellung für diesen Server**: Die Bereitstellung wird angelegt und der Server mit ihr verknüpft.

Eine Zeile ohne **Aktualisieren** wird im Datensatz selbst geklärt: Öffnen Sie den Server, die Technologie oder die Anwendung aus der Zeile. Das gilt, wenn mehrere Antworten möglich sind, wenn ein Server nicht mehr gelesen wird, und für die Felder, die Netbox ausfüllt.

Die Liste wird bei jedem Import und bei jeder Änderung eines Datensatzes neu gelesen. Vergangene Abweichungen behält sie nicht: Eine Zeile verschwindet von selbst, sobald Datensatz und Inventar übereinstimmen. Eine Abweichung, die Sie so lassen, bleibt mit ihrem Datum stehen.

Eine im Datensatz leer gelassene genaue Nummer steht unter **Bereit**: siehe [Genaue Nummern](#genaue-nummern).

| Abweichung | Was es bedeutet |
|------------|---------------|
| **Andere Version** | Eine von einer Person oder einer anderen Quelle erfasste Verknüpfung nennt eine andere Version oder eine andere genaue Nummer. |
| **Mehrere genaue Nummern gelesen** | Eine Verknüpfung hat die richtige Version ohne ihre genaue Nummer, und das Inventar liest auf demselben Server mehrere dafür. Die Zeile nennt sie, und keine wird geschrieben: Tragen Sie die richtige am Server ein. |
| **Anderes Betriebssystem** | Der Datensatz des Servers nennt ein anderes Betriebssystem, oder eine Person hat dafür eine andere genaue Nummer eingetragen. |
| **Nicht mehr gelesen** | Das Inventar hatte diese Verknüpfung geschrieben und sieht die Software oder diese Version davon nicht mehr auf dem Server. Das Datum zeigt, seit wann die Software fehlt. |
| **Wird nicht mehr aktualisiert** | Das Inventar hatte diese Verknüpfung geschrieben, dann hat jemand die Entscheidung zur Software oder zum Server aufgehoben, sie aussortiert oder etwas anderes gewählt. Die Verknüpfung bleibt unverändert im Datensatz, und Importe ändern sie nicht mehr. |
| **Verknüpfung von einer Person gelöscht** | Jemand hat die Technologie vom Server entfernt, und das Inventar sieht sie weiterhin. |
| **Betriebssystem von einer Person gelöscht** | Dasselbe für das Betriebssystem. |
| **Server nicht mehr gelesen** | GLPI oder eine Datei, die mit **In dieser Datei fehlende Server melden** geladen wurde, nennt diesen nicht mehr. **Noch in Netbox** bedeutet, dass Netbox ihn noch führt. |
| **Netbox nennt ein anderes Betriebssystem** | GLPI und Netbox stimmen nicht überein. Das von GLPI gelesene Betriebssystem bleibt erhalten. |
| **Anderer Name**, **Andere Seriennummer**, **Andere IP-Adresse**, **Anderes Rack** | GLPI nennt einen anderen Wert als der Datensatz. Die Seite des Servers zeigt ebenfalls beide Werte. |
| **Keine Bereitstellung für diesen Server** | Die Software ist eine Ihrer Anwendungen und hat keine Bereitstellung in der Umgebung des Servers. |
| **Mehrere Bereitstellungen möglich** | Die Anwendung hat mehrere Bereitstellungen in dieser Umgebung. Wählen Sie eine in der Anwendung aus. |

## Entscheiden

| Aktion | Taste | Was sie bewirkt |
|---------|-----|--------------|
| **Annehmen** | `A` | Übernimmt den angezeigten Vorschlag. |
| **Etwas anderes wählen** | `C` | Öffnet die anderen Vorschläge und eine Suche in Ihren Technologien, Ihren Anwendungen, dem Katalog und den Namen auf CVE.org. Sie können auch eine neue Technologie oder eine [neue Anwendung](#new-application) anlegen. |
| **Aussortieren** | `E` | Lässt die Zeile weg, jetzt und bei den nächsten Importen. |
| **Rückgängig** | `Z` | Nimmt die letzte Entscheidung zurück, dann die davor. |
| **Aufheben** | | Hebt eine Entscheidung unter **Bereit** oder **Aussortiert** auf. Die Zeile kehrt zu dem zurück, was Kadratis gefunden hatte. Bei einer Zeile, die Kadratis selbst aussortiert hat, wählen Sie, worum es sich handelt. |

Mit den Pfeiltasten nach oben und unten gehen Sie von Zeile zu Zeile. Wählen Sie mehrere Zeilen aus, um sie zusammen anzunehmen, auszusortieren oder mit einer Technologie zu verknüpfen.

Wenn Sie eine bereits angewendete Zeile aufheben, aussortieren oder ändern, wird keine Verknüpfung aus Ihren Datensätzen entfernt. Die Verknüpfungen, die sie geschrieben hatte, bleiben unverändert, die Meldung nennt ihre Anzahl, und sie erscheinen unter **Abweichungen** als **Wird nicht mehr aktualisiert**. Wählen Sie dieselbe Technologie erneut, und das nächste **Anwenden** aktualisiert sie wie zuvor. Nur eine genaue Nummer, die ein Import in einer von einer Person erfassten Verknüpfung eingetragen hatte, wird wieder geleert.

Ihre Entscheidungen werden sofort gespeichert. Sie können die Seite verlassen und später zurückkommen. **Rückgängig** funktioniert, bis Sie anwenden, eine Datei laden oder die Seite verlassen. Danach verwenden Sie **Aufheben**.

### Neue Anwendung { #new-application }

Manche Software ist eine Ihrer Anwendungen: ein für Sie geschriebenes Programm oder ein Dienst mit eigenen Verantwortlichen. Wenn sie noch keinen Datensatz hat, wählen Sie **Neue Anwendung** in dem Fenster, das sich mit **Wählen** oder **Etwas anderes wählen** öffnet.

Soll sie anders heißen als die Software, geben Sie den Namen zuerst in die Suche ein. Die Zeile kommt nach **Bereit**, wie Ihre anderen Entscheidungen. **Anwenden** legt dann die Anwendung an, mit einer Bereitstellung in der Umgebung jedes Servers, auf dem die Software läuft, und verknüpft die Server mit ihr. Sie brauchen die Berechtigung `applications:member`.

**Neue Technologie** ist für Software, die Sie über ihre Versionen und Schwachstellen verfolgen. Auch sie wird beim **Anwenden** angelegt.

### Die Prüfung durch Kad { #kad }

Wenn Ihr Arbeitsbereich den Assistenten hat, geht Kad nach jedem Import **Zu entscheiden** durch. Sie können währenddessen weiterarbeiten: Ein Banner über den Listen zeigt, wie viele Zeilen noch übrig sind, und danach, was Kad getan hat. Was er klärt, kommt unter **Bereit** oder **Aussortiert**, mit dem Vermerk „Kad“ und seiner Begründung. Vor dem **Anwenden** wird nichts in einen Datensatz geschrieben, und **Aufheben** nimmt jede seiner Entscheidungen zurück.

Kad wählt unter den Vorschlägen einer Zeile oder sortiert eine Komponente aus, deren Name sagt, was sie ist, etwa einen Treiber, ein Update oder eine Bibliothek. Er prüft jede Wahl zweimal. Wenn er eine Zeile nicht klären kann, überlässt er sie Ihnen und sagt, was fehlt.

Wenn er eine Antwort hat, aber ein Zweifel bleibt, etwa bei einem anderen Hersteller oder einer möglichen Testmaschine, schlägt er sie vor. Die Zeile bleibt unter **Zu entscheiden**, mit seinem Vorschlag an erster Stelle und einer Begründung, die mit „Vorschlag, zu bestätigen“ beginnt. **Annehmen** übernimmt den Vorschlag als Ihre Entscheidung. Wenn er vorschlägt, eine Software auszusortieren, steht als Vorschlag **Aussortieren**, und **Annehmen** sortiert sie aus. Aktivieren Sie **Nur Vorschläge von Kad**, um sie zusammen zu sehen, wählen Sie dann die passenden aus und nehmen Sie sie in einem Schritt an. Ein Vorschlag verschwindet, wenn ein späterer Import ändert, was die Zeile sein kann.

Einige Entscheidungen treffen immer Sie:

- einen Server anlegen;
- eine Verknüpfung, die zwei Server zusammenführen könnte;
- eine Laufzeitumgebung wie Java, die eigene Schwachstellen hat;
- was eine Person bereits entschieden oder aufgehoben hat.

Eine Komponente, die Kad aussortiert hat, wird erneut geprüft, wenn ein Import ein Produkt findet, das sie sein könnte.

Aktivieren Sie unter **Bereit** die Option **Nur Entscheidungen von Kad**, um seine Wahl durchzusehen.

Wenn Kad vor dem Ende aufhört, sagt die Seite, warum, und **Kad prüfen lassen** startet ihn erneut. Wenn er sein Tageslimit erreicht hat, macht er am nächsten Tag von selbst weiter. Wenn die enthaltenen Nachrichten des Monats aufgebraucht sind, macht er weiter, sobald es wieder Nachrichten gibt. Mit dem enthaltenen KI-Modell verbrauchen seine Prüfungen die [enthaltenen Nachrichten](ai-models.md) des Arbeitsbereichs, die er sich mit dem Assistenten teilt. Damit er nur auf Ihre Anfrage prüft, schalten Sie **Kad prüft jeden Import** in den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities) aus. Eine laufende Prüfung, die niemand angefordert hat, endet dann.

Das KI-Modell erhält Hersteller, Name, Versionen und Systeme einer Software sowie ihre Vorschläge. Bei einem Server erhält es den vollständigen Namen der Maschine samt Domäne, ihr System sowie Name und System der Datensätze, zu denen sie gehören kann. Es erhält nie eine Adresse oder eine Seriennummer.

### Server

Kadratis sucht jeden Server unter Ihren Assets nach der Seriennummer, dann nach dem vollständigen Namen, dann nach dem Namen. Findet es einen ohne Widerspruch, ist der Server bereit. Bei einem Zweifel, etwa einer anderen Seriennummer oder einem Datensatz außer Betrieb, fragt es Sie.

Ein Server wird nur angelegt, wenn Sie es verlangen. Nehmen Sie einen Server ohne Datensatz an und geben Sie dann seinen Typ, seine Umgebung und seinen Standort an. Wenn Sie mehrere annehmen, gilt die Antwort für alle.

### Arbeitsplatzrechner

Arbeitsplatzrechner werden nicht importiert. Gelesen werden nur die, die bereits einen Datensatz in Ihren Assets haben. Die anderen stehen unter **Aussortiert**, in der Gruppe **Arbeitsplatzrechner**.

## Die Spalte Schwachstellen

Die Spalte **Schwachstellen** hilft Ihnen, mit dem Wichtigsten anzufangen. Sie zählt die für das Produkt veröffentlichten Schwachstellen, unabhängig von der Version, und zeigt, wie viele bekanntermaßen ausgenutzt werden. Nach dem **Anwenden** vergleicht die Seite [Schwachstellen](vulnerabilities.md) die genaue Version jedes Servers und behält die, die ihn betreffen.

- **Zu bestätigen**: Die Software ist ein Paket einer Linux-Distribution. Die Distribution ergänzt Korrekturen in ihren Paketen, ohne die Nummer des Herstellers zu ändern. Die Version allein klärt die Frage daher nicht. Nach dem **Anwenden** wird ein Server, der alle seine Pakete aufführt, mit den Hinweisen der Distribution selbst verglichen: siehe [Linux-Pakete](vulnerabilities.md#linux-packages).
- **Nicht gezählt**: Es gibt noch kein Produkt, für das sie gezählt werden können.

Die Spalte erscheint, wenn Ihr Arbeitsbereich die CVE.org-Liste verfolgt.

Was ein Inventar zum ersten Mal bringt, löst keine E-Mail aus. Eine später veröffentlichte Schwachstelle wird wie gewohnt gemeldet.

## Anwenden

1. Klicken Sie auf **Anwenden**. Das Fenster **Was sich ändert** listet die Server, Technologien, Versionen, Verknüpfungen und Betriebssysteme auf, die geschrieben werden, mit ihren Namen. Jede Zeile zeigt die ersten Namen, auf Wunsch bis zu hundert, und die Gesamtzahl. Noch ist nichts geschrieben.
2. Klicken Sie im Fenster auf **Anwenden**, um sie zu schreiben.
3. Der **Importbericht** zeigt, was geschrieben wurde.

Wenn sich das Inventar während des Lesens geändert hat, wird nichts geschrieben: Das Fenster zeigt die neue Liste, und Sie bestätigen erneut.

Was noch auf eine Entscheidung wartet, bleibt für das nächste Mal. Sie können so oft anwenden, wie Sie möchten.

### Genaue Nummern

Wenn eine Person eine genaue Nummer leer gelassen hat, trägt ein Import sie ein, sobald Sie auf **Anwenden** klicken, und hält sie bei den nächsten Importen aktuell. Er überschreibt nie eine Nummer, die eine Person eingetragen hat.

Ein Beispiel: Sie haben Grafana 13.2 auf einem Server erfasst, ohne die genaue Nummer, und das Inventar liest 13.2.9. Die Zeile steht unter **Bereit** und zeigt „Genaue Nummer einzutragen: 13.2.9“. Bei einem Betriebssystem steht sie in **Zu aktualisierende Server**. Sie können sie wie jede andere Zeile aussortieren.

- **Anwenden** schreibt nur die Nummer. Die Version, die Notiz und der Autor der Verknüpfung bleiben, und die Historie des Servers sagt, welcher Import die Nummer eingetragen hat.
- Die nächsten Importe halten die Nummer aktuell, über **Bereit** und **Anwenden**. Sie entfernen nie die Verknüpfung und ändern nie ihre Version.
- Sobald Sie die Nummer ändern oder leeren, gehört sie Ihnen. Ein Import schreibt sie nicht mehr, und eine andere gelesene Nummer erscheint unter **Abweichungen**.
- Wenn Sie die Entscheidung zur Software oder zum Server aufheben, wird eine von einem Import eingetragene Nummer wieder geleert. Eine von Ihnen eingetragene bleibt.
- Die automatische Aktualisierung aus GLPI wartet bei einer von Ihnen erfassten Verknüpfung auf Ihr erstes **Anwenden**. Danach hält sie die Nummer von selbst aktuell.

### Abgelehnte Zeilen

Ein Datensatz kann eine Änderung ablehnen, zum Beispiel weil sein Standort gelöscht wurde oder sein Name bereits vergeben ist. Der Rest wird trotzdem geschrieben. Der Bericht nennt jede abgelehnte Zeile mit dem Grund, und die Zeile kehrt zu **Zu entscheiden** zurück. Ein abgelehntes Betriebssystem wird beim nächsten **Anwenden** erneut versucht.

### Verlauf

Die Schaltfläche **Verlauf** oben rechts auf der Seite zeigt die geladenen Dateien, die Lesevorgänge von GLPI und die angewendeten Änderungen, mit Datum und Person. Jeder Eintrag sagt, was sich geändert hat, zum Beispiel die angelegten oder aktualisierten Verknüpfungen, oder dass sich nichts geändert hat. **Details anzeigen** öffnet den vollständigen Bericht.

## Der nächste Import

Laden Sie eine neue Datei oder lesen Sie GLPI erneut, wann immer Sie aktuelle Versionen möchten. Nur das Neue verlangt Ihre Aufmerksamkeit.

- **Aktualisiertes Betriebssystem**: Der Server erscheint unter **Bereit**, in **Zu aktualisierende Server**, und **Anwenden** schreibt die neue Version.
- **Aktualisierte Software**: Sie wechselt zu **Bereit**, und **Anwenden** schreibt die neue Version auf den Server.
- **Verschwundene Software**: Die Verknüpfung bleibt im Datensatz und erscheint unter **Abweichungen**. **Aktualisieren** entfernt sie.
- **Von einer Person erfasste Verknüpfungen**: Ein Import trägt nur ihre [genaue Nummer](#genaue-nummern) ein, wenn sie leer ist und sobald Sie es anwenden. Weicht die Version ab, erscheint sie unter **Abweichungen**, wo **Aktualisieren** die Version des Inventars übernimmt.
- **Technologien, die Sie von einem Server entfernt haben**: Sie kommen auf diesem Server nicht zurück, außer Sie klicken unter **Abweichungen** auf **Aktualisieren**.
- **Was Sie aussortiert haben**: Es bleibt aussortiert.

## GLPI

Die Ansicht **GLPI** liest das Inventar, das Ihre GLPI-Agenten bereits senden. In GLPI wird nichts geschrieben.

### Einschalten

1. Verbinden Sie GLPI unter **Administration > Integrationen**: seine Adresse und ein Benutzer-Token. Es ist dieselbe Verbindung wie für die Tickets, und das Inventar wird auch gelesen, wenn der Ticketimport ausgeschaltet ist.
2. Schalten Sie **Software-Inventar lesen** ein und speichern Sie.
3. Öffnen Sie im Inventarimport die Ansicht **GLPI** und klicken Sie auf **Jetzt lesen**. Die Zeile unter dem Titel nennt das Datum des Lesens und was gefunden wurde.

In Kadratis verlangt die GLPI-Karte die Berechtigung `ai_settings:admin`, und ihre beiden Inventarschalter verlangen `infrastructure:admin`.

In GLPI braucht das Konto das Recht, Computer und Software zu lesen, in allen Entitäten. Wenn es nicht alle Computer sieht, sagt die Seite es, und die Server, die es nicht sieht, werden nicht als verschwunden gemeldet.

### Automatische Aktualisierung

Schalten Sie **Automatisch aktualisieren** ein, damit GLPI alle 6 Stunden gelesen wird. Das beginnt, nachdem eine Person zum ersten Mal gelesen hat. Die Server, die Sie bereits angewendet haben, bleiben aktuell: ihr Betriebssystem und die Software, die Sie bereits auf mindestens einem Server angewendet haben. Neue Server und neue Software warten in den Listen auf Sie, ebenso ein Betriebssystem, das noch nicht zu Ihren Technologien gehört.

### Wenn sich GLPI ändert

- **Ein erneut hinzugefügter Computer.** GLPI gibt ihm eine neue Nummer. Kadratis erkennt ihn an seiner Seriennummer, oder an seinem Namen, wenn er keine hat, und behält seinen Datensatz. Die Details des Servers zeigen die Änderung unter **Entscheidungen**.
- **Eine andere GLPI-Adresse.** Lesen Sie sie einmal selbst. Die Server werden auf dieselbe Weise erkannt. Die anderen werden als neue Server gelesen, und die, die es unter der neuen Adresse nicht gibt, erscheinen unter **Abweichungen**. Die automatische Aktualisierung wartet, bis Sie die Server geprüft und auf **Anwenden** geklickt haben.
- **Ein fehlgeschlagenes Lesen.** Ihre Datensätze bleiben, wie sie sind. Ein Lesevorgang umfasst höchstens 20 Minuten, 200 MB und 300.000 Zeilen pro GLPI-Tabelle (die Arbeitsplatzrechner und ihre Software zählen mit).

### GLPI und Netbox zusammen

Jedes liefert, was es am besten kennt:

| Information | Netbox und GLPI kennen beide den Server | Nur GLPI kennt ihn |
|-------------|--------------------------------------|---------------------|
| Name, Typ, Standort, Rack, Seriennummer, IP-Adresse | Netbox | GLPI füllt, was leer ist (Hostname, Seriennummer, IP-Adresse, Rack) |
| Betriebssystem und seine Version | GLPI | GLPI |
| Software | GLPI | GLPI |
| Was eine Person eingegeben hat | Bleibt erhalten (GLPI trägt eine leere genaue Nummer ein, beim **Anwenden**) | Bleibt erhalten (GLPI trägt eine leere genaue Nummer ein, beim **Anwenden**) |

- Bei einem Server, den Netbox nicht hat, steht **Netbox kennt ihn nicht.**
- Wenn ein Server aus einem der beiden verschwindet, wird er gemeldet. Sie können ihn stilllegen, sobald auch das andere ihn nicht mehr sieht.
- Wenn GLPI getrennt wird, das Lesen seines Inventars ausgeschaltet ist oder seit sieben Tagen kein Lesen erfolgreich war, liefert Netbox das Betriebssystem bei seiner nächsten Synchronisierung wieder.

## Netbox

Die Ansicht **Netbox** enthält die Geräte und virtuellen Maschinen Ihres Netbox. Sie funktioniert genauso, mit einigen Unterschieden:

- **Verknüpft** ersetzt **Abweichungen**: Die Liste zeigt die Objekte, die bereits mit einem Asset verbunden sind.
- **Netbox neu lesen** aktualisiert die Listen. **Zuordnungen** öffnet die Einstellungen, die festlegen, welche Rollen und Standorte importiert werden.
- Ihre Entscheidungen bleiben im offenen Browser-Tab, bis Sie anwenden. Wenn Sie den Tab schließen, gehen sie verloren.
- **Jetzt stilllegen** setzt ein Asset, das nicht mehr in Netbox ist, auf „Außer Betrieb“. Sie werden um eine Bestätigung gebeten, dann wird sofort geschrieben, ohne auf **Anwenden** zu warten.
- Wenn die automatische Synchronisierung eingeschaltet ist, wendet der stündliche Lauf an, was keine Frage aufwirft. Was eine Entscheidung braucht, wartet hier auf Sie.

Die Abgleichsregeln und die Felder, die Netbox ausfüllt, stehen unter [Netbox-Synchronisierung](netbox.md).
