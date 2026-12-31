# Dienstprogramme

Ein Dienstprogramm ist ein gängiges Werkzeug auf Ihren Servern, etwa ein Browser, 7-Zip, Notepad++ oder ein Backup-Agent. Niemand verwaltet es als Anwendung, und nichts hängt davon ab. Es kann trotzdem Schwachstellen haben: Es lohnt sich also zu wissen, welche Server es haben und in welcher Version.

Die Liste Dienstprogramme hält diese Werkzeuge getrennt von Ihren Anwendungen und Ihren Technologien.

## Wo Sie sie finden

- Pfad: **IT-Landschaft > Dienstprogramme**, in der Gruppe **Anwendungen**, unter **Anwendungen**
- Route: `/it/utilities`
- Berechtigungen:

| Aktion | Berechtigung |
|---|---|
| Die Liste und die Datensätze sehen, exportieren | `infrastructure:reader` |
| Erstellen, bearbeiten, den Typ ändern | `infrastructure:member` |
| Löschen | `infrastructure:admin` |

[Den Typ zu ändern](#change-type), von einer Anwendung oder zu einer Anwendung, erfordert mehr Rechte.

## Die drei Typen { #three-types }

Jede Software in Kadratis hat einen von drei Typen:

| Typ | Wie Sie wählen |
|---|---|
| **Anwendung** | Ihre Teams nutzen sie und Sie verwalten sie: Verantwortliche, Budget, Bereitstellungen. |
| **Technologie** | Andere Anwendungen hängen davon ab: Datenbank, Webserver, Programmiersprache. |
| **Dienstprogramm** | Ein gängiges Werkzeug auf Ihren Servern: erfassen und überwachen, mehr nicht. |

Die drei Typen haben dieselbe Grundlage: Versionen, Server, Supportenden und Schwachstellen. Sie unterscheiden sich darin, was Sie darum herum verwalten:

| | Anwendung | Technologie | Dienstprogramm |
|---|---|---|---|
| **Versionen, Server, Supportenden, Schwachstellen** | Ja, über ihre [verfolgte Software](applications.md#tracked-software) | Ja | Ja |
| **Verantwortliche, Verträge, Budgetzeilen** | Ja | Ja | Nein |
| **Umgebungen und Bereitstellungen** | Ja | Nein | Nein |
| **Schwachstellenwarnungen standardmäßig** | Ein | Ein, außer Betriebssysteme und Cloud-Dienste | Aus |

Sie wählen den Typ, wenn Sie den Datensatz anlegen. Der [Inventarimport](inventory-import.md) schlägt für jede gefundene Software einen vor. Erweist sich die Wahl als falsch, [ändern Sie den Typ](#change-type): Die Versionen, die Server und die Schwachstellen bleiben.

## Die Liste { #list }

Jede Zeile ist ein Dienstprogramm mit seiner Referenz (`UTI-12`).

| Spalte | Was sie zeigt |
|---|---|
| **Referenz** | Die Referenz des Dienstprogramms |
| **Name** | Der Name. Ein Klick öffnet den Datensatz |
| **Hersteller** | Der Hersteller, mit einem Filter. Wenn Schwachstellen verfolgt werden, öffnet ein Klick die Seite [Schwachstellen](vulnerabilities.md) für die Produkte dieses Herstellers |
| **Versionen** | Die Version, oder die Anzahl der Versionen, wenn es mehrere gibt, zum Beispiel „3 Versionen“. Fahren Sie mit der Maus darüber, um jede Version mit ihren Servern zu sehen |
| **Server** | Die Anzahl der Server, die es haben |
| **Schwachstellen** | Die zu prüfenden Schwachstellen, die in Ihren Warnungen sind. **Ohne Kennung** bedeutet, dass nach keiner Schwachstelle gesucht werden kann. Vorhanden, wenn Schwachstellen verfolgt werden |

Die Spalte **Schwachstellen** bleibt leer, solange das Dienstprogramm außerhalb der Warnungen ist, was standardmäßig der Fall ist. Siehe [Schwachstellen und Warnungen](#alerts).

Die Suche umfasst Name, Hersteller und Referenz.

**Aktionen**:

- **Neues Dienstprogramm** (`infrastructure:member`): legt ein Dienstprogramm an. Siehe [Ein Dienstprogramm anlegen](#create).
- **Exportieren** (`infrastructure:reader`): lädt die Liste mit Ihren Filtern als CSV- oder Excel-Datei herunter, bis zu 10.000 Zeilen. Die Datei sagt auch, ob jedes Dienstprogramm in den Warnungen ist.
- **Typ ändern** (`infrastructure:member`): ändert den Typ der angehakten Dienstprogramme. Siehe [Den Typ ändern](#change-type).
- **Löschen** der ausgewählten Zeilen (`infrastructure:admin`): Die Bestätigung zählt, was mitgelöscht wird, etwa die Verknüpfungen mit Servern. Eine Löschung lässt sich nicht rückgängig machen.

## Ein Dienstprogramm anlegen { #create }

Die meisten Dienstprogramme kommen aus dem [Inventarimport](inventory-import.md), mit ihren Versionen und ihren Servern. Um eines von Hand hinzuzufügen, klicken Sie auf **Neues Dienstprogramm** und geben seinen Namen ein.

- **Es ist ein veröffentlichtes Produkt**: **Bekannte Produkte** listet bis zu fünf davon unter dem Namen auf. Klicken Sie auf eines, um das Dienstprogramm mit seinem Hersteller, seinen Kennungen und, bei einem Produkt des Katalogs, seinen Versionen anzulegen. Ein Produkt, das Sie schon haben, zeigt seine Referenz, und ein Klick öffnet es.
- **Es steht nicht in der Liste**: Geben Sie den Namen ein, dann den Hersteller, wenn Sie ihn kennen.

Ein Name ist unter Ihren Technologien und Dienstprogrammen zusammen eindeutig. Ist der Name vergeben, sagt Kadratis das: Öffnen Sie den vorhandenen Datensatz und ändern Sie bei Bedarf seinen Typ.

## Der Datensatz eines Dienstprogramms { #record }

Der Datensatz ist eine einzige Seite. Seine Kopfzeile enthält den Namen, die Referenz (ein Klick kopiert sie), die Schaltfläche **Verlauf**, **Typ ändern** und den Papierkorb für Administratoren der Infrastruktur. Die Pfeile öffnen das vorherige und das nächste Dienstprogramm der Liste. Der **Hersteller** steht im Eigenschaftenbereich.

Die Seite zeigt dann, von oben nach unten:

- **Versionen**: jede Version im Einsatz, mit ihren Supportenden und ihrem Schalter für Warnungen. **Versionen vorschlagen** bietet veröffentlichte Versionen zum Anhaken an.
- **Server**: die Server, die das Dienstprogramm haben, jeweils mit der Version.
- **Schwachstellen**: die für diese Versionen gefundenen Schwachstellen. Vorhanden, wenn Schwachstellen verfolgt werden.
- **Schwachstellenkennungen**: die CPE-Produktkennungen und die CVE.org-Namen, mit denen Kadratis nach den Schwachstellen sucht. Die Gruppe ist eingeklappt, und ihr Titel sagt, was sie enthält.
- **Notizen**: freier Text.

Diese Abschnitte funktionieren wie bei einer Technologie: siehe [Technologien](technologies.md). Ist kein Produkt mit dem Dienstprogramm verknüpft, schlägt der obere Teil der Seite Produkte mit ähnlichem Namen oder eine Suche vor. Siehe [Eine Technologie mit ihrem Produkt verknüpfen](technologies.md#known-product).

Ein Dienstprogramm hat keine Verantwortlichen, Supportkontakte, Verträge, Budgetzeilen, Projekte, Links oder Dokumente. Braucht eines Ihrer Dienstprogramme sie, ändern Sie es in eine Technologie oder eine Anwendung.

Das Supportende eines Dienstprogramms steht in seinem Datensatz. Der Bericht [Supportende](end-of-support.md) lässt Dienstprogramme aus.

## Schwachstellen und Warnungen { #alerts }

Kadratis sucht nach den Schwachstellen Ihrer Dienstprogramme wie nach denen Ihrer Technologien. Standardmäßig sind Dienstprogramme außerhalb der Schwachstellenwarnungen: Ihre Schwachstellen erhöhen weder die Zähler noch die Badges noch die Zahlen im Dashboard. Sie können sie jederzeit lesen:

- im Datensatz des Dienstprogramms
- auf der Seite [Schwachstellen](vulnerabilities.md): Haken Sie **Dienstprogramm** in der Spalte **Typ** an. Ist kein Dienstprogramm in Ihren Warnungen, sagt die Seite das und bietet **Alle anzeigen** an.

Um sie genauer zu verfolgen, haben Sie zwei Möglichkeiten:

- **Alle Dienstprogramme**: Schalten Sie **Dienstprogramme in die Schwachstellenwarnungen aufnehmen** in den [Einstellungen der IT-Landschaft](it-ops-settings.md#vulnerabilities) ein.
- **Ein Dienstprogramm oder eine Version**: Verwenden Sie die Schalter im Abschnitt **Versionen** seines Datensatzes. Ihre Wahl bleibt bestehen, wenn sich die allgemeine Einstellung ändert.

Für ein Dienstprogramm geht keine E-Mail hinaus, auch wenn es in den Warnungen ist: Die E-Mails gehen an die IT-Verantwortlichen, und ein Dienstprogramm hat keine. Um E-Mails zu einem Werkzeug zu erhalten, ändern Sie es in eine Technologie und tragen Sie dort den IT-Verantwortlichen ein.

## Den Typ ändern { #change-type }

**Typ ändern** steht in der Kopfzeile einer Anwendung, einer Technologie und eines Dienstprogramms sowie über den drei Listen für die angehakten Einträge, bis zu 200 auf einmal.

| Änderung | Berechtigung |
|---|---|
| Zwischen Technologie und Dienstprogramm | `infrastructure:member` |
| Zu einer Anwendung | `infrastructure:member` und `applications:member` |
| Von einer Anwendung | `infrastructure:member` und `applications:admin` |

Wählen Sie den neuen Typ. Bevor Sie bestätigen, sagt das Fenster, was bleibt, was an den neuen Eintrag geht, was nicht mehr sichtbar ist und was verloren geht. Wenn Sie mehrere Einträge ändern, behalten diejenigen, die sich nicht ändern lassen, ihren Typ, mit dem Grund, und die anderen werden geändert.

Die Versionen, die Server, die Schwachstellen mit Ihren Entscheidungen und der Verlauf bleiben. Der Eintrag erhält eine neue Referenz, und Links zur alten öffnen den neuen Eintrag. Eine [Zusammenführung](#merge) behält weniger: siehe unten. Die Änderung steht im Verlauf. Der [Inventarimport](inventory-import.md) folgt dem Eintrag: Der nächste aktualisiert ihn unter seinem neuen Typ.

### Zwischen Technologie und Dienstprogramm

Die Nummer bleibt: `TEC-29` wird zu `UTI-29`. Nichts wird gelöscht.

- **Von Technologie zu Dienstprogramm**: Die Familie, der Hosting-Typ, die Beschreibung, die Kritikalität, die Wiederanlauffelder, die Support-Notizen, die Verantwortlichen, die Supportkontakte, die Verträge, die Budgetzeilen, die Projekte, die Links und die Dokumente sind nicht mehr sichtbar. Sie kommen zurück, wenn der Eintrag wieder eine Technologie wird.
- **Von Dienstprogramm zu Technologie**: Wählen Sie eine Familie, wenn der Eintrag nie eine hatte. Den Rest ergänzen Sie bei der Technologie.

Eine Anwendung, die die Software deklariert, behält ihre Verknüpfung damit.

### Zu einer Anwendung { #to-application }

Kadratis legt eine Anwendung an, und der Eintrag wird zu ihrer [verfolgten Software](applications.md#tracked-software).

- Die Beschreibung, die Notizen, der Lebenszyklus, die Verantwortlichen, die Supportkontakte, die Verträge, die Budgetzeilen, die Projekte, die Links, die Dokumente und die Vorfälle gehen an die Anwendung.
- Kadratis legt eine Bereitstellung pro Umgebung der Server an.
- Sie ergänzen noch die Kritikalität und die Unternehmen sowie die Verantwortlichen, wenn es keine gab.
- Die Familie, der Hosting-Typ und die Nachfolgetechnologie einer Technologie sind nicht mehr sichtbar.
- Technologien, die diese als Nachfolgetechnologie angaben, haben keine mehr. **Rückgängig** stellt diese Verknüpfung nicht wieder her.

Wenn **eine Anwendung diesen Namen bereits trägt** und keine Software verfolgt, legt Kadratis keine an: Der Eintrag wird zur verfolgten Software dieser Anwendung. Das Fenster nennt sie.

- Die Anwendung behält ihre eigenen Felder. Die Beschreibung, die Notizen und die Wiederherstellungswerte des Eintrags sind nicht mehr sichtbar.
- Die Verantwortlichen, die Verträge, die Vorfälle und die anderen Verknüpfungen des Eintrags kommen zu denen der Anwendung hinzu.
- Server, auf denen sie noch nicht bereitgestellt ist, kommen zur Bereitstellung ihrer Umgebung. Fehlende Bereitstellungen legt Kadratis an.
- **Diese Änderung lässt sich nicht rückgängig machen.**

#### Dasselbe Produkt zusammenführen { #merge }

Wenn eine Anwendung dasselbe Produkt bereits verfolgt, wird der Eintrag mit ihrer verfolgten Software zusammengeführt. Klicken Sie in der [verfolgten Software](applications.md#tracked-software) der Anwendung auf **Zusammenführen** oder verwenden Sie **Typ ändern** beim Eintrag. Kadratis erkennt dasselbe Produkt an seinem Katalogeintrag, an einer gemeinsamen Kennung oder an seinem Namen.

- **Versionen, Server und Schwachstellen** werden zusammengelegt. Ein Server, der dieselbe Version zweimal hatte, behält eine Zeile, mit seiner genauen Nummer.
- **Entscheidungen**: Hat die Anwendung zu einer Schwachstelle schon eine, bleibt diese. Sonst wird die Entscheidung des Eintrags behalten.
- **Die Anwendung** behält ihre eigenen Felder. Die Verantwortlichen, Supportkontakte, Verträge, Budgetzeilen, Projekte, Links, Dokumente und Vorfälle des Eintrags gehen an sie.
- **Server, auf denen sie noch nicht ist**, kommen in die Bereitstellung ihrer Umgebung. Kadratis legt die fehlenden Bereitstellungen an.
- **Was verloren geht**: der Verlauf des Eintrags und seine Entscheidungen dort, wo die Anwendung eigene hatte. Hatte die Anwendung schon einen anderen Eintrag übernommen, funktionieren alte Links zu diesem hier nicht mehr: Die Zeile **Referenz** des Fensters sagt es.
- **Eine Zusammenführung lässt sich nicht rückgängig machen.**

### Von einer Anwendung

Die Anwendung wird gelöscht, und ihre Software wird zu einer Technologie oder einem Dienstprogramm. **Diese Änderung lässt sich nicht rückgängig machen.** Das Fenster sagt es zuerst.

- **Was an den neuen Eintrag geht**: die Verantwortlichen, Supportkontakte, Verträge, Budgetzeilen, Projekte, Links, Dokumente und Vorfälle. Bei einem Dienstprogramm bleiben sie erhalten, ohne angezeigt zu werden, und die Vorfälle behalten ihre Verknüpfung damit.
- **Der Name**: Der neue Eintrag übernimmt den Namen der verfolgten Software, oder den der Anwendung, wenn es keine gibt.
- **Die Versionen**: Die verfolgte Software behält ihre Versionen. Ist keine bekannt oder hatte die Anwendung keine verfolgte Software, wird die bei der Anwendung eingegebene Version auf den Servern ihrer aktiven Bereitstellungen erfasst.
- **Was verloren geht**: Bereitstellungen und Umgebungen, Zugehörigkeit zu einer Suite, Vorgänger und Nachfolger, Datenresidenz, die nutzenden Unternehmen und Abteilungen, Links ohne Adresse, Wissensverknüpfungen, verknüpfte Aufgaben und Anfragen, Geschäftsprozesse, Container, die Technologien, von denen sie abhängt, und die anwendungsspezifischen Felder (Kritikalität, Kategorie, Benutzer, Zugriffsarten, personenbezogene Daten).
- **Verwaltete Dokumente** bleiben in ihrer Bibliothek, bei den nicht abgelegten Dokumenten.
- **Zu einer Technologie**: Wählen Sie eine Familie. Der Hosting-Typ kommt von den Standorten der Server, sonst **On-Premise**. Ohne Server ist es der der Anwendung, sonst **SaaS**. Sie können ihn danach ändern.

Mehrere Anwendungen können dieselbe Software verfolgen:

- **Sie ändern sie zusammen**: Sie werden zu einem einzigen Eintrag, unter dem Namen der verfolgten Software. Das Fenster sagt es in der Zeile **Ein Eintrag**.
- **Sie ändern nur einige davon**: Die anderen bleiben Anwendungen. Sie behalten ihre Verknüpfung mit der Software und deklarieren sie von da an.

### Wenn die Änderung abgelehnt wird { #refusals }

Das Fenster nennt den Grund. Ein Eintrag behält seinen Typ in diesen Fällen:

- **Betriebssystem**: Es bleibt eine Technologie.
- **Name oder Katalogprodukt bereits vergeben** an einen Eintrag des neuen Typs.
- **Anwendung dieses Namens, die eine andere Software verfolgt**, zu einer Anwendung: Klicken Sie zuerst neben ihrer verfolgten Software auf **Entfernen** oder löschen Sie den Eintrag.
- **Technologie oder Dienstprogramm, das Anwendungen deklarieren**, zu einer Anwendung: Entfernen Sie zuerst diese Verknüpfungen.
- **Notizen, die zusammen zu lang sind**, bei einer Zusammenführung: Das Fenster nennt sie. Kürzen Sie eine und versuchen Sie es erneut.
- **Von Schnittstellen verwendete Anwendung**: Sie ist Quelle, Ziel oder Middleware einer Schnittstelle, oder Schnittstellenflüsse laufen über ihre Bereitstellungen.
- **Suite**, die Anwendungen enthält.
- **Vertrag oder Budgetzeile, die Sie nicht sehen**, mit dem Eintrag verknüpft, wenn die Änderung von einer Anwendung ausgeht oder zu ihr führt. Bitten Sie jemanden, der sie sieht, die Änderung vorzunehmen.
- **Wert, den der neue Eintrag nicht annehmen kann**, oder **fehlende Dateien** im Speicher.

### Rückgängig machen

Nach der Änderung bietet die Meldung einige Sekunden lang **Rückgängig** an. Sie bietet es nicht an, wenn eine Anwendung gelöscht wurde oder der Eintrag zu einer Anwendung hinzukam, und auch nicht nach einer Änderung in eine Anwendung, wenn Sie nicht das Recht haben, Anwendungen zu löschen. Zwischen Technologie und Dienstprogramm können Sie den Typ auch jederzeit zurückändern.

## Dienstprogramme nicht mehr erfassen { #stop }

Wenn Sie diese Werkzeuge nicht verfolgen möchten, schalten Sie ihre Erfassung aus. Sie brauchen das Recht, die Einstellungen der IT-Landschaft zu verwalten (`settings:admin`). Es gibt zwei Wege:

- Im [Inventarimport](inventory-import.md#utilities): **Dienstprogramme nicht mehr erfassen** in der Gruppe **Dienstprogramme**. Die Schaltfläche erscheint, wenn Schwachstellen verfolgt werden.
- In den [Einstellungen der IT-Landschaft](it-ops-settings.md#vulnerabilities): der Schalter **Im Inventar gelesene Dienstprogramme erfassen**.

Die nächsten Importe lassen neue Dienstprogramme dann beiseite. Die vorhandenen bleiben, und die Importe halten ihre Versionen aktuell. Um sie zu entfernen, wählen Sie sie in der Liste aus und löschen sie.

Um ein einzelnes beiseitegelassenes Werkzeug zu behalten, verwenden Sie **Aufheben** im Import. Um alle wieder zu erfassen, verwenden Sie **Dienstprogramme wieder erfassen** im Import oder schalten Sie den Schalter wieder ein.

## Den Assistenten fragen

[Kad](ai-assistant.md) liest die Dienstprogramme und legt sie mit Ihrer Genehmigung an, ändert und löscht sie, verknüpft sie mit ihrem Produkt, ändert den Typ eines Eintrags und führt ihn mit der Anwendung zusammen, die dasselbe Produkt verfolgt. Fragen Sie zum Beispiel: „Welche Server haben 7-Zip, und in welcher Version?“ oder „Ändere TEC-29 in ein Dienstprogramm.“ Tragen eine Anwendung und eine Technologie denselben Namen, fragt Kad, welche gemeint ist. Wie auf dem Bildschirm lassen sich eine Zusammenführung und die Änderung einer Anwendung in eine Technologie oder ein Dienstprogramm nicht rückgängig machen.

## Tipps

- **Fragen Sie sich, was ausfallen würde**: Bleibt eine Anwendung ohne die Software stehen, ist sie eine Technologie. Bemerkt es niemand, ist sie ein Dienstprogramm.
- **Beginnen Sie ohne die Warnungen**: Gängige Werkzeuge haben viele Schwachstellen. Schalten Sie die Warnungen für die wenigen Dienstprogramme ein, die Ihre exponierten Server tragen.
