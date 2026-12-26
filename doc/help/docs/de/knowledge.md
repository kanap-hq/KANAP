# Wissen

Das Modul Wissen ist Kadratis' Dokumenten-Arbeitsbereich für Richtlinien, Verfahren, technische Notizen, Referenzmaterial und die Dokumentation, die mit der tatsächlichen Arbeit verbunden bleiben muss. Sie kombiniert freies Schreiben mit Governance-Funktionen wie Vorlagen, Verantwortlichkeit, Review, Versionshistorie und Verknüpfungen zu Anwendungen, Assets, Projekten, Anfragen und Aufgaben.

Anders als ein Dateifreigabesystem ist das Modul Wissen nicht nur ein Ort zum Speichern von Dokumenten. Die wichtige Designentscheidung ist, dass jeder Artikel klassifiziert, geprüft, versioniert, exportiert und mit operativen Objekten auf der gesamten Plattform verknüpft werden kann. Das macht den Artikel leichter auffindbar und gibt ihm Kontext, wenn Personen ihn aus einem anderen Arbeitsbereich öffnen.

## Wo Sie es finden

- Modul: **Wissen**
- Berechtigungen:
  - `knowledge:reader` ermöglicht das Öffnen und Lesen von Dokumenten
  - `knowledge:member` ermöglicht das Erstellen, Bearbeiten, Kommentieren, Organisieren von Ordnern und Verwalten von Dokumentmetadaten
  - `knowledge:admin` fügt die Bibliotheksverwaltung und bibliotheksübergreifende Verschiebungen hinzu

Wenn Sie ein Dokument lesen, aber nicht bearbeiten können, bleibt der Arbeitsbereich im schreibgeschützten Modus verfügbar.

## Wie das Modul Wissen organisiert ist

Das Modul Wissen ist um vier Organisationsschichten herum aufgebaut: Bibliotheken, Ordner, Dokumenttypen und Beziehungen.

### Bibliotheken

Bibliotheken sind die Container der höchsten Ebene. Sie trennen Dokumentpopulationen, die unterschiedlich verwaltet werden sollen.

Typische Muster:
- Verwenden Sie eine reguläre Bibliothek für die Arbeitsdokumentation Ihres Teams.
- Verwenden Sie die Bibliothek **Vorlagen** für wiederverwendbare Dokumentvorlagen.
- Verwenden Sie die Bibliothek **Verwaltete Dokumente** für Dokumente, die aus einem anderen Arbeitsbereich stammen und teilweise dort gesteuert werden.

Konsequenzen der Bibliothekswahl:
- Wissen öffnet sich mit **Alle Bibliotheken**.
- Die Bibliothek oder der Ordner, den Sie im Baum links auswählen, bestimmt, welche Dokumente Sie sehen und wo neue Dokumente angelegt werden.
- In einer normalen Bibliothek verhalten sich Dokumente wie Standard-Wissensartikel.
- In **Vorlagen** werden veröffentlichte Dokumente zu wiederverwendbaren Ausgangspunkten für neue Artikel und werden im Vorlagen-Picker nach Dokumenttyp gruppiert.
- In **Verwaltete Dokumente** sind Artikel möglicherweise immer noch lesbar und bearbeitbar, aber einige Metadaten werden vom Quell-Arbeitsbereich gesteuert anstatt vom Modul Wissen selbst.

Jede Person mit `knowledge:member` kann mit **Neue Bibliothek**, dem Plus-Symbol über dem Baum, eine Bibliothek anlegen und wird deren Verantwortlicher. **Bibliothek verwalten**, das Symbol in der Zeile der Bibliothek, öffnet ihre Einstellungen: Name, Verantwortlicher, Zugriff und Löschen. Es steht dem Verantwortlichen der Bibliothek und Administratoren zur Verfügung. Integrierte Bibliotheken haben es nicht.

Die Standardbibliothek (die erste im Baum) kann nicht gelöscht werden. Ebenso wenig eine integrierte Bibliothek oder die letzte Bibliothek, die Sie verwenden können: Legen Sie zuerst eine andere an.

### Eingeschränkte Bibliotheken

Standardmäßig ist jede Bibliothek für jeden mit der `knowledge`-Berechtigung offen. Ein Bibliotheks-Administrator kann eine Bibliothek im Einstellungs-Dialog der Bibliothek auf **Eingeschränkten** Zugriff umschalten. Eingeschränkte Bibliotheken sind mit einem kleinen Schloss-Symbol neben ihrem Namen im Baum gekennzeichnet.

In einer eingeschränkten Bibliothek:

- Nur der Bibliotheks-Verantwortliche, die als **Leser** aufgeführten Personen und die als **Schreiber** aufgeführten Personen können die Bibliothek und ihre Dokumente sehen.
- Leser können Artikel in der Bibliothek öffnen und lesen, aber nicht bearbeiten.
- Schreiber können Artikel lesen und bearbeiten. Schreiber benötigen außerdem die Standardberechtigung `knowledge:member`, um tatsächlich Dokumente zu erstellen oder zu ändern.
- Der Verantwortliche kann die Bibliothek immer lesen und verwalten.
- Der Wechsel von **Eingeschränkt** zurück zu **Standard** löscht die Leser- und Schreiberlisten. Der Dialog fragt vor dem Verwerfen der Mitgliedschaft um Bestätigung.

Verwenden Sie eingeschränkte Bibliotheken für sensible Inhalte (Sicherheitsverfahren, HR-Dokumente, Führungskräftematerial), bei denen Sie eine feinkörnige Zugriffskontrolle innerhalb des Moduls Wissen wünschen, anstatt sich nur auf globale Rollen zu verlassen.

Eingeschränkte Bibliotheken begrenzen auch, was ein KI-Agent lesen kann. Wenn ein Administrator einen Agenten in dessen Einstellungen **Wissens- und Webquellen** auf eine ausgewählte Gruppe von Bibliotheken beschränkt, wird diese Auswahl mit den Bibliotheken kombiniert, die der konfigurierende Administrator bereits lesen kann. Ein Agent sieht nie mehr als die Person, die ihn eingerichtet hat. Eine eingeschränkte Bibliothek, auf die der Administrator keinen Zugriff hat, bleibt auch für den Agenten unsichtbar.

### Ordner

Ordner organisieren Dokumente innerhalb einer Bibliothek. Sie sind nicht kosmetisch: Sie prägen, wie Benutzer die Bibliothek durchsuchen und wie Teams im Laufe der Zeit eine gemeinsame Struktur pflegen.

Wichtiges Verhalten:
- Ordner existieren innerhalb einer Bibliothek. Sie werden nicht zwischen Bibliotheken geteilt.
- Wenn Sie einen Ordner auswählen, sehen Sie seine Dokumente und die seiner Unterordner.
- Mit den Symbolen in der Zeile eines Ordners im Baum legen Sie einen Unterordner an, benennen den Ordner um oder löschen ihn. Das Symbol in der Zeile einer Bibliothek legt einen Ordner auf oberster Ebene an. Die Symbole erscheinen in der ausgewählten Zeile und in der Zeile unter dem Mauszeiger, in den Bibliotheken, in denen Sie schreiben dürfen.
- Ordner können verschachtelt werden, um eine Browsing-Struktur zu erstellen.
- Das Löschen eines Ordners löscht nicht seine Dokumente. Dokumente werden stattdessen zurück nach **Nicht abgelegt** verschoben.
- Ein Ordner mit Unterordnern kann nicht gelöscht werden: Kadratis sagt es, bevor Sie bestätigen. Verschieben oder löschen Sie zuerst seine Unterordner.

Verwenden Sie Ordner für stabile Themenbereiche, nicht für temporäre Workflow-Status. Status und Workflow existieren bereits dafür.

### Bereichsfilter

Der Bereichsfilter der obersten Ebene ändert, welche Dokumente aufgelistet werden:

- **Meine Dokumente** konzentriert sich auf Dokumente, die Ihnen gehören.
- **Dokumente meines Teams** konzentriert sich auf Dokumente, die Ihrem Team gehören.
- **Alle Dokumente** entfernt den Verantwortlichkeits-Bereich und zeigt die vollständige Population an, die Sie sehen dürfen.

Wenn Sie keinem Team zugewiesen sind, ist der Team-Bereich nicht verfügbar. Die Seite öffnet sich mit **Alle Dokumente**, und Ihre letzte Bereichswahl wird gespeichert, was bequem ist, wenn sie zu Ihrem normalen Arbeitsmodus passt, und etwas verwirrend, wenn Sie vergessen, dass Sie sie gestern geändert haben.

### Vorlagen und Dokumenttypen

Vorlagen sind gewöhnliche Wissensdokumente, die in der Bibliothek **Vorlagen** gespeichert und zur Wiederverwendung veröffentlicht werden. Das Erstellen eines Dokuments aus einer Vorlage kopiert den veröffentlichten Inhalt der Vorlage in einen neuen Artikel und bewahrt die Vorlagenreferenz.

Dokumenttypen sind wichtig, weil sie:
- den Artikel für Filterung und Berichterstattung klassifizieren
- Vorlagen im Erstellungs-Picker gruppieren
- Lesern helfen zu verstehen, welche Art von Dokument sie öffnen

Ein subtiles, aber wichtiges Verhalten: Wenn ein Dokument aus einer Vorlage erstellt wurde und Sie später seinen Dokumenttyp in einen anderen Typ ändern, wird die Vorlagenverknüpfung gelöscht. Das verhindert, dass der Artikel vorgibt, einer Vorlage zu folgen, der er nicht mehr entspricht.

Administratoren öffnen **Typen verwalten**, das Symbol in der Zeile der Bibliothek **Vorlagen** im Baum, um die Dokumenttypen zu ändern. Jede Änderung wird von selbst gespeichert, und unten im Dialog steht, wann sie gespeichert ist.

- **Typ hinzufügen** fügt unten eine Zeile hinzu, mit dem Cursor in ihrem Namen. Der Typ wird angelegt, sobald sein Name gespeichert ist; eine leer gelassene Zeile wird nie angelegt. Ein Name, den bereits ein anderer Typ trägt, wird abgelehnt.
- Name, Beschreibung und Reihenfolge werden gespeichert, wenn Sie das Feld verlassen oder kurz nachdem Sie aufgehört haben zu tippen. **Nicht mehr anbieten** wird sofort gespeichert: Der Typ bleibt an den Dokumenten, die ihn haben, und wird für neue nicht mehr angeboten.
- Ein integrierter Typ behält seinen Namen, angezeigt mit **Integriert**; seine Beschreibung und seine Reihenfolge lassen sich weiterhin ändern. Integrierte Typen werden immer angeboten, weil Kadratis sie selbst verwendet. Der Standardtyp ist mit **Standard** gekennzeichnet.
- Das Löschsymbol entfernt ohne Rückfrage einen Typ, den kein Dokument verwendet. Ein Typ, den Dokumente verwenden, lässt sich nicht löschen: Kadratis nennt die Zahl der Dokumente, die ihn verwenden, und bietet stattdessen an, ihn nicht mehr anzubieten. Integrierte Typen haben kein Löschsymbol.
- **Schließen** oder Escape sendet zuerst, was noch wartet. Wird eine Änderung in diesem Moment abgelehnt, bleibt der Dialog offen, das Feld zeigt wieder seinen gespeicherten Wert und der Grund erscheint darunter. Eine bereits angezeigte Ablehnung hält nichts zurück: **Schließen** oder Escape schließt den Dialog, und der abgelehnte Wert bleibt zurück.

Jede Änderung an einem Dokumenttyp wird im Audit-Protokoll festgehalten.

### Verwaltete Dokumente

Einige Wissensartikel werden aus Anfragen, Projekten, Anwendungen, Assets, Aufgaben oder Vorfällen erstellt. Diese erscheinen als **Integrierte** Dokumente, in der Bibliothek **Verwaltete Dokumente** nach dem Arbeitsbereich gruppiert, aus dem sie stammen.

Verwaltete Dokumente halten das Schreiberlebnis innerhalb des Moduls Wissen, aber der Quell-Arbeitsbereich kontrolliert weiterhin einen Teil ihrer Metadaten. In der Praxis bedeutet das:
- Status kann vom Quellobjekt gesteuert werden
- Ordnerplatzierung kann vom Quell-Arbeitsbereich festgelegt werden
- Dokumenttyp oder Vorlage kann fixiert sein
- Direkte Beziehungen können im Modul Wissen schreibgeschützt sein
- Der Wissens-Review-Workflow ist für diese Dokumente nicht verfügbar
- Verwaltete Dokumente können nicht aus dem Modul Wissen verschoben oder aus der Wissensliste gelöscht werden

Dies schützt die Verknüpfung zwischen dem Dokument und dem operativen Datensatz, dem es gehört.

Auch der Zugriff folgt dem Quellobjekt. Wer eine Anwendung, eine Schnittstelle, ein Projekt oder eine Anfrage bearbeiten darf, darf auch ihre verwalteten Dokumente von diesem Datensatz aus bearbeiten, ohne Berechtigung für Wissen. Der deutlichste Fall ist der Ordner **Vorfälle**: Eine Vorfallanalyse kann nur öffnen, wer den zugehörigen Vorfall sehen darf, unabhängig von seinen Berechtigungen in Wissen. Sie wird schreibgeschützt, sobald der Vorfall geschlossen oder abgebrochen ist, und sie verschwindet aus Listen, Suche, Exporten und dem Assistenten für alle, die von einem eingeschränkten Vorfall ausgeschlossen sind. Siehe [Vorfälle](incidents.md).

## Arbeiten mit der Wissensliste

Die Hauptseite des Moduls Wissen ist ein Dokumentenregister mit Navigations- und Organisationswerkzeugen drumherum.

### Was die Liste zeigt

Das Standardraster konzentriert sich auf Dokumentidentität und Governance:

- **Ref**: die permanente `DOC-{Nummer}`-Referenz
- **Titel**
- **Status**
- **Typ**
- **Version**
- **Verantwortlicher**
- **Ordner**
- **Aktualisiert**

**Zusätzliche Spalten** (standardmäßig ausgeblendet, über die Spaltenauswahl verfügbar):
- **Vorlage**: zeigt die Vorlage, aus der das Dokument erstellt wurde, falls vorhanden
- **Bibliothek**: erscheint automatisch, wenn im Baum **Alle Bibliotheken** ausgewählt ist, und kann ansonsten manuell angezeigt werden

### Suche, Filter und Browsing

Der Baum links zeigt, wo Sie sich befinden. Er bleibt auch während einer Suche sichtbar, und eine seiner Zeilen ist ausgewählt:

- **Alle Bibliotheken** zeigt alle Dokumente, die Sie lesen dürfen.
- Eine Bibliothek zeigt alle ihre Dokumente, auch die in ihren Ordnern. Wenn Sie eine Bibliothek auswählen, öffnet sie sich, und es ist immer nur eine geöffnet. Der Pfeil öffnet oder schließt sie, ohne sie auszuwählen.
- **Nicht abgelegt**, unter der geöffneten Bibliothek, zeigt ihre Dokumente ohne Ordner.
- Ein Ordner zeigt seine Dokumente und die seiner Unterordner.

Wenn Sie Wissen über das Menü öffnen, ist die erste Bibliothek ausgewählt. Der Titel über der Liste nennt den ausgewählten Ort und die Zahl der angezeigten Dokumente. Auf dem Telefon steht der Baum über der Liste: Der Pfeil neben **Bibliotheken** öffnet und schließt ihn.

Das Suchfeld über der Liste durchsucht alle Bibliotheken, die Sie lesen dürfen. Sobald Sie suchen, wechselt der Baum zu **Alle Bibliotheken**:
- Geben Sie Wörter aus Titel, Zusammenfassung oder Text ein, oder eine Referenz wie `DOC-12`. Die Nummer allein genügt ebenfalls. Die Suche liest den veröffentlichten Text: Wörter aus nicht veröffentlichten Änderungen werden gefunden, sobald sie veröffentlicht sind.
- Wählen Sie im Baum eine Bibliothek, **Nicht abgelegt** oder einen Ordner aus, um nur die Ergebnisse von dort zu behalten. Ihr Text bleibt im Feld, und wenn Sie ihn ändern, bleibt Ihre Auswahl bestehen.
- Die Spalten **Bibliothek** und **Ordner** zeigen, wo jedes Ergebnis abgelegt ist.
- **Meine Dokumente**, **Dokumente meines Teams** und die Spaltenfilter gelten weiterhin.
- Leeren Sie das Feld, um dorthin zurückzukehren, wo Sie vor der Suche waren. Wenn Sie während der Suche einen Ort ausgewählt haben, bleiben Sie dort.

Die Spalten **Status**, **Typ**, **Verantwortlicher**, **Ordner**, **Vorlage** und **Bibliothek** haben einen Filter mit Kontrollkästchen. Wenn Sie im Baum einen Ort wählen, werden die Filter der Spalten **Bibliothek** und **Ordner** entfernt. Die anderen bleiben erhalten.

### Dokumente und Ordner verschieben

Um ein Dokument zu verschieben, ziehen Sie es am Ziehgriff am Anfang seiner Zeile und legen es im Baum auf einem Ordner oder auf **Nicht abgelegt** ab. Sind mehrere Dokumente ausgewählt, werden sie zusammen verschoben. Das geht auch während einer Suche und in **Alle Bibliotheken**. Bei einem Dokument, das Sie nicht verschieben können, ist der Ziehgriff ausgegraut.

Um einen Ordner zu verschieben, ziehen Sie ihn im Baum auf einen anderen Ordner. Legen Sie ihn auf **Nicht abgelegt** oder auf dem Namen seiner Bibliothek ab, um ihn auf die oberste Ebene zu setzen.

Um in eine andere Bibliothek zu verschieben, legen Sie das Dokument oder den Ordner auf dem Namen dieser Bibliothek ab, oder auf einem ihrer Ordner, wenn sie geöffnet ist. Ein Fenster öffnet sich, in dem Sie den Zielordner auswählen und bestätigen. Für diese Verschiebungen gelten Bedingungen:
- sie erfordern die Berechtigung `knowledge:admin`
- Sie müssen in beiden Bibliotheken schreiben dürfen
- verwaltete Dokumente lassen sich nicht verschieben
- in die Bibliothek **Vorlagen** und aus ihr heraus lässt sich nichts ziehen
- in die Bibliothek **Verwaltete Dokumente** lässt sich nichts verschieben

Das Verschieben eines Ordners ändert den Baum für alle, die die Bibliothek verwenden.

### Listenaktionen

- **Neues Dokument**: erstellt ein leeres Dokument in der Bibliothek oder dem Ordner, der im Baum ausgewählt ist. In **Alle Bibliotheken** kommt es ohne Ordner in die erste Bibliothek, in der Sie schreiben dürfen. Der Pfeil daneben bietet auch an, mit einer veröffentlichten Vorlage zu beginnen
- **Verschieben**: verschiebt ausgewählte Dokumente in einen anderen Ordner oder eine andere Bibliothek
- **Löschen**: entfernt ausgewählte Dokumente dauerhaft (nur Admin; nicht verfügbar für verwaltete Dokumente). Vor dem Löschen nennt die Bestätigung die behaltenen Dokumente mit dem Grund
- **Typen verwalten**: das Symbol in der Zeile der Bibliothek **Vorlagen** im Baum, für Administratoren; öffnet die Liste der Dokumenttypen

## Ein Dokument erstellen und gestalten

Neue Artikel können auf zwei Arten beginnen:

- **Leeres Dokument**: am besten, wenn Sie die Struktur, die Sie benötigen, bereits kennen
- **Aus Vorlage**: am besten, wenn das Team konsistente Bereiche, Sprache oder Review-Erwartungen wünscht

Wenn Sie aus einer Vorlage erstellen, wird der Vorlageninhalt in das neue Dokument kopiert. Ab diesem Zeitpunkt ist der neue Artikel unabhängig. Eine spätere Aktualisierung der Vorlage schreibt vorhandene Dokumente nicht neu.

Ein neues Dokument öffnet sich mit seinem Titel zur Eingabe oben auf der Seite. Drücken Sie die Eingabetaste oder die Tabulatortaste, um das Dokument zu erstellen und mit dem Text zu beginnen. Das Dokument öffnet sich schreibbereit, mit der Formatierungsleiste, den Schaltflächen der Kopfzeile und dem Eigenschaftenbereich. **Erstellen** wirkt wie die Eingabetaste. Sobald das Dokument erstellt ist, wird **Erstellen** zu **Fertig**: Klicken Sie darauf, um zu speichern und dorthin zurückzukehren, wo Sie begonnen haben, oder zur Bibliothek. Klicken Sie stattdessen auf **Abbrechen**, um das Dokument zu löschen. Kadratis fragt zuerst nach, wenn Sie mehr als den Titel eingegeben haben. **Abbrechen** wird abgelehnt, sobald eine andere Person etwas daran geändert, es kommentiert, sein Review angefordert oder darin zu schreiben begonnen hat, sobald ein anderes Dokument es zitiert oder sobald nach seiner Erstellung eine Beziehung hinzugefügt wird, auch von Ihnen. Bei jedem Dokument, das Sie bearbeiten dürfen, klicken Sie auf den Titel, um ihn zu ändern. Der Titel eines verwalteten Dokuments lässt sich hier nicht ändern.

Die Seite zeigt den Text in der Mitte und die Eigenschaften in einem Bereich rechts: siehe [Die Dokumentseite](#die-dokumentseite).

Kerneigenschaften umfassen:
- **Titel**: die primäre Bezeichnung, nach der Leser suchen und die sie zitieren
- **Status**: der Lebenszyklus des Artikels
- **Ordner**: wo der Artikel innerhalb seiner Bibliothek lebt
- **Typ**: welche Art von Dokument es ist
- **Basiert auf Vorlage**: die Vorlagenherkunft, falls relevant
- **Zusammenfassung**: eine kurze Beschreibung für den Kontext

Sobald das Dokument erstellt ist, wird das vollständige Dokumenten-Governance-Modell verfügbar. Dann können Sie Mitwirkende, Klassifizierungen, Beziehungen, Kommentare und Versionshistorie gegen eine stabile Dokumentreferenz verwalten.

### Status und was er bedeutet

Status ist keine Dekoration. Er sagt Lesern, wie ernst sie den Artikel nehmen sollten.

| Status | Bedeutung | Praktische Konsequenz |
|--------|---------|-----------------------|
| **Entwurf** | In Arbeit | Geeignet für Autorenschaft und interne Iteration |
| **In Prüfung** | In formaler Überprüfung | Bearbeitung ist blockiert, während der Workflow aktiv ist. Ein veröffentlichtes Dokument bleibt während seines Reviews **Veröffentlicht**, daneben steht **In Prüfung** |
| **Veröffentlicht** | Genehmigt für normale Verwendung | Beste Wahl für Inhalte, auf die sich Personen verlassen sollen |
| **Archiviert** | Für Aufzeichnungen aufbewahrt | Normalerweise immer noch nützlich für die Historie, nicht für aktive Anleitung |
| **Veraltet** | Ersetzt oder nicht mehr gültig | Leser sollten ihm nicht als aktuelle Praxis folgen |

KI-Agenten lesen und zitieren nur veröffentlichte Dokumente. Kad liest jedes Dokument, das Sie öffnen können, und nennt den Status eines nicht veröffentlichten Dokuments, das er zitiert. Für Änderungen, die Sie noch nicht veröffentlicht haben, gilt eine eigene Regel: siehe [Veröffentlichter Text und nicht veröffentlichte Änderungen](#veroffentlichter-text-und-nicht-veroffentlichte-anderungen).

Das Modul Wissen erlaubt direktes Veröffentlichen auch ohne formalen Review-Workflow. Das ist nützlich für risikoarmes Material, bedeutet aber auch, dass Teams Disziplin brauchen, wann Review optional ist und wann er zu erwarten ist.

## Schreiben und speichern

Klicken Sie in den Text und schreiben Sie. Titel und Eigenschaften funktionieren genauso: Klicken Sie auf den Titel oder in ein Feld des Eigenschaftenbereichs und ändern Sie den Inhalt. Ein Dokument öffnen, hineinklicken, Text markieren oder kopieren ändert nichts.

- **Das Speichern erfolgt automatisch**, ein paar Sekunden nachdem Sie aufgehört haben zu tippen. Der Stand erscheint rechts in der Kopfzeile: **Wird gespeichert…**, **Gespeichert** oder **Nicht gespeichert**. Wird ein Speichern abgelehnt, steht der Grund unter dem Titel.
- **Strg+S** (**Cmd+S** auf einem Mac) speichert sofort.
- **Wenn Sie die Seite verlassen**, wird Ausstehendes zuerst gespeichert. Wird dieses Speichern abgelehnt, bleibt die Seite geöffnet und zeigt den Grund. Nach der Zurück-Schaltfläche des Browsers sind Sie bereits auf der anderen Seite: Dort nennt eine Meldung das Dokument und den Grund.
- **Wenn Sie das Fenster schließen**, während Änderungen ausstehen, bittet der Browser Sie um eine Bestätigung.

Sie können Bilder in den Text einfügen, auch über die Formatierungsleiste. Sie werden mit dem Dokument gespeichert. Ein Bild von einer Webadresse wird in das Dokument kopiert und bleibt so verfügbar, wenn das Original verschwindet.

### Wenn mehrere Personen dasselbe Dokument öffnen

Es schreibt immer nur eine Person, und alle anderen können lesen.

- Das Dokument wird mit Ihrer ersten Änderung für Sie reserviert. Es wird zwei Minuten nach Ihrer letzten Änderung wieder freigegeben oder wenn Sie es verlassen. Ihre nächste Änderung reserviert es erneut, ohne dass Sie etwas anklicken müssen.
- Während eine andere Person schreibt, nennt eine Meldung unter dem Titel ihren Namen. Text, Titel, Eigenschaften und Verknüpfungen sind schreibgeschützt. Die Seite prüft das Dokument alle 10 Sekunden, zeigt, was diese Person gespeichert hat, und lässt Sie wieder schreiben, sobald das Dokument freigegeben ist.
- Eine geöffnete Seite folgt dem Dokument: Ein anderswo gespeicherter oder veröffentlichter Text erscheint innerhalb von 10 Sekunden oder sobald Sie zum Fenster zurückkehren oder in den Text klicken. Eine Meldung beim Text weist darauf hin, wenn der Text ersetzt wurde, in dem Sie gerade waren. Hatten Sie gerade zu tippen begonnen, wird Ihre Eingabe an derselben Stelle in den neuesten Text übernommen. Hat sich auch diese Stelle geändert, steht sie am Ende desselben Absatzes oder des nächstgelegenen.

### Archivierte und veraltete Dokumente

Titel, Zusammenfassung und Text eines archivierten oder veralteten Dokuments sind schreibgeschützt. Die übrigen Eigenschaften lassen sich weiterhin ändern. Um wieder darin zu schreiben, wählen Sie einen anderen Status.

## Veröffentlichter Text und nicht veröffentlichte Änderungen

Ein nie veröffentlichtes Dokument wird beim Schreiben gespeichert. Alle, die es öffnen können, lesen Ihren neuesten Text.

Bei einem veröffentlichten Dokument ändern sich Titel, Zusammenfassung und Text in zwei Schritten:

1. Was Sie schreiben, wird in einem Entwurf neben dem veröffentlichten Text gespeichert. Unter dem Titel erscheint dann **Nicht veröffentlichte Änderungen**.
2. **Veröffentlichen** in der Kopfzeile macht den Entwurf zum veröffentlichten Text und fügt eine Version hinzu.

Bis zur Veröffentlichung gilt:

- Personen, die das Dokument bearbeiten dürfen, öffnen es mit dem Entwurf. Sie lesen, bearbeiten und exportieren diesen Text. Während eines Reviews lesen auch die Personen, deren Entscheidung erwartet wird, den Entwurf.
- Alle anderen lesen den veröffentlichten Text und sehen **Nicht veröffentlichte Änderungen** nicht. Auch KI-Agenten und neue Dokumente aus einer Vorlage behalten den veröffentlichten Text.
- Alles Übrige ändert sich sofort für alle: Ordner, Typ, Klassifizierung, Mitwirkende und Beziehungen.

**Veröffentlichen** steht bereit, sobald es etwas zu veröffentlichen gibt: ein Dokument mit dem Status **Entwurf** oder nicht veröffentlichte Änderungen. Kadratis speichert zuerst, was noch aussteht, und Sie können danach weiterschreiben. Bei einem Dokument mit dem Status **Entwurf** bewirkt die Wahl des Status **Veröffentlicht** dasselbe. **Veröffentlichen** fehlt, solange Sie das Dokument noch erstellen, während eines Reviews, während jemand anderes schreibt, und bei einem verwalteten, archivierten oder veralteten Dokument.

**Zum veröffentlichten Text zurückkehren** unter dem Titel entfernt die nicht veröffentlichten Änderungen nach einer Bestätigung. Sie bleiben in den automatischen Sicherungen im [Reiter Verlauf](#reiter-verlauf).

Wenn Sie den Status ändern, während es nicht veröffentlichte Änderungen gibt:

- **Entwurf**: Die nicht veröffentlichten Änderungen werden zum Text des Dokuments, und alle, die es öffnen können, lesen sie. Was Sie danach schreiben, ist bis zur nächsten Veröffentlichung sofort lesbar.
- **Archiviert** oder **Veraltet**: Leser behalten den veröffentlichten Text, und Ihre Änderungen bleiben unveröffentlicht. Um sie zu veröffentlichen, wählen Sie den Status **Veröffentlicht**.

Kadratis bittet Sie um eine Bestätigung vor einem Status, der diese Änderungen allen Lesern zeigt.

Ein verwaltetes Dokument hat keine nicht veröffentlichten Änderungen: Was Sie schreiben, ist sofort lesbar.

## Ein Word-Dokument importieren

Sie können ein Word-Dokument (`.docx`) in einen vorhandenen Wissensartikel importieren. **Importieren** befindet sich in der Kopfzeile, wenn Sie im Dokument schreiben können. Bei einem neuen Dokument erscheint die Aktion, sobald das Dokument erstellt ist.

So funktioniert es:

- Wählen Sie **Importieren** und dann eine `.docx`-Datei von Ihrem Computer.
- Wenn der Artikel bereits Inhalt hat, fragt ein Bestätigungsdialog, ob Sie ihn ersetzen möchten. Die Auswahl von **Fortfahren** überschreibt das aktuelle Markdown mit dem importierten Inhalt.
- Der Word-Inhalt wird in Markdown konvertiert und in den Editor geladen. In der Word-Datei eingebettete Bilder werden extrahiert und als Inline-Anhänge gespeichert, sodass Sie sie nicht manuell erneut hochladen müssen.
- Was Sie gerade eingegeben haben, wird zuerst gespeichert, und der durch den Import ersetzte Text bleibt als automatische Sicherung erhalten.
- Der importierte Inhalt wird automatisch gespeichert, wie jede andere Änderung.

Wenn jemand anderes im Dokument schreibt, wird der Import abgelehnt, und eine Meldung unter dem Titel nennt die Person. Importieren Sie die Datei erneut, sobald das Dokument frei ist.

Importwarnungen (zum Beispiel nicht unterstützte Formatierung, die während der Konvertierung vereinfacht wurde) erscheinen kurz als Benachrichtigung am unteren Bildschirmrand.

Verwenden Sie die Importfunktion bei der Migration vorhandener Word-Dokumente in die Wissensdatenbank. Es ist schneller und sicherer als Kopieren-Einfügen und bewahrt eingebettete Bilder automatisch.

## Exportformate

Wissensartikel können exportiert werden als:

- **PDF**
- **DOCX**
- **ODT**

**Exportieren** steht in der Kopfzeile. Der Export ist verfügbar, wenn der Artikel Inhalt hat. Dies ist nützlich, wenn:
- ein Dokument außerhalb von Kadratis zirkulieren muss
- ein Prüfer Word-Format-Markup bevorzugt
- ein stabiler PDF-Snapshot zur Weitergabe oder zur Aufzeichnung benötigt wird

Der Export ersetzt nicht den Live-Artikel. Die Wissensdatenbank-Version bleibt die gesteuerte Quelle, während exportierte Dateien Verteilungsformate sind.

## Dokumente aus dem Chat generieren

Wenn der AI-Assistent in Ihrem Kadratis aktiviert ist, können Sie ihn bitten, einen Wissensartikel für Sie aus dem Chat zu entwerfen. Der Assistent bereitet eine Vorschau vor, die Sie überprüfen, bevor etwas gespeichert wird. Die Bestätigung der Vorschau erstellt ein echtes Wissensdokument mit dem Inhalt, dem Typ, der Vorlagenherkunft und allen von Ihnen angegebenen Beziehungen, genau so, als hätten Sie es selbst geschrieben.

Generierte Dokumente folgen den gleichen Governance-Regeln wie handgeschriebene: Verantwortlichkeit, Status, Versionshistorie und Review-Workflow gelten alle.

Kad ändert auch ein bestehendes Dokument, sobald Sie seine Vorschau genehmigen. Bei einem veröffentlichten Dokument geht eine Änderung von Titel, Zusammenfassung oder Text in die nicht veröffentlichten Änderungen ein, und die Vorschau sagt das. Bitten Sie Kad, das Dokument zu veröffentlichen, wenn es fertig ist: Eine zweite Vorschau zeigt, was die Veröffentlichung ändert, und auch sie genehmigen Sie. Kad braucht die Rechte, die Sie auf der Seite brauchen. Ein verwaltetes Dokument oder ein Dokument im Review veröffentlicht Kad nicht.

Kad liest den veröffentlichten Text. Dürfen Sie das Dokument bearbeiten, liest Kad auch seine nicht veröffentlichten Änderungen und bezeichnet sie als Entwurf. Über MCP verbundene Assistenten lesen dasselbe und ändern nichts.

## Mitwirkende und Review-Workflow

Jedes Dokument kann ein strukturiertes Mitwirkenden-Modell haben:

- **Verantwortlicher**: die rechenschaftspflichtige Person für den Artikel
- **Autoren**: Personen, die helfen, den Inhalt zu pflegen
- **Prüfer**: Stufe 1, sie geben eine Stellungnahme ab
- **Genehmiger**: Stufe 2, ihre Genehmigung veröffentlicht das Dokument

Der Verantwortliche ist operativ wichtig. Die Bereichsfilterung basiert auf der Verantwortlichkeit, und ein Dokument ohne klaren Verantwortlichen wird viel wahrscheinlicher zu „wichtigem Hintergrundmaterial", das niemand aktualisiert.

### Review-Workflow

Der Review-Workflow ist optional, aber gewollt:

- Prüfer arbeiten zuerst
- Genehmiger handeln nach Abschluss der Review-Stufe und werden dann benachrichtigt
- Genehmiger und Prüfer können Entscheidungsnotizen hinterlassen; für das Anfordern von Änderungen ist eine Notiz erforderlich
- Das Anfordern von Änderungen beendet den Review und sendet das Dokument zur Überarbeitung zurück
- Die Notiz der letzten Änderungsanforderung bleibt mit Verfasser und Datum im Eigenschaftenbereich sichtbar, bis der nächste Review angefordert wird
- Das Datum der letzten genehmigten Version bleibt im Eigenschaftenbereich sichtbar

Um einen Review zu starten, klicken Sie in der Kopfzeile auf **Review anfordern**. Ein Fenster öffnet sich mit den Prüfern und Genehmigern des Dokuments:

- Behalten Sie die Personen, die Sie fragen möchten, entfernen Sie die übrigen oder fügen Sie jemanden hinzu.
- Eine hinzugefügte Person wird mit dieser Rolle in das Dokument aufgenommen. Eine entfernte Person bleibt im Dokument eingetragen und wird nicht gefragt.
- Wählen Sie mindestens eine Person. In einer eingeschränkten Bibliothek wählen Sie Personen, die das Dokument öffnen können.

Die gewählten Personen bestimmen, was der Review bewirkt:

- **Mit Genehmigern**: Wenn alle genehmigt haben, wird das Dokument veröffentlicht, mit **Validiert** unter seinem Titel.
- **Nur mit Prüfern**: Wenn alle genehmigt haben, ist der Review abgeschlossen und nichts wird veröffentlicht. Die Person, die ihn angefordert hat, erhält eine E-Mail. Der Eigenschaftenbereich zeigt **Review abgeschlossen** mit den Stellungnahmen, bis der nächste Review angefordert wird.

Während des Reviews weist eine Meldung unter dem Titel darauf hin, dass die Bearbeitung deaktiviert ist, und der Eigenschaftenbereich zeigt den Fortschritt. Die Personen, deren Entscheidung erwartet wird, schreiben dort ihre Notiz und klicken auf **Genehmigen** oder **Änderungen anfordern**. Hat sich der Text geändert, seit sie ihn geöffnet haben, bittet Kadratis sie zuerst, ihn erneut zu lesen. Um den Review zu beenden und zum Text zurückzukehren, klicken Sie in der Kopfzeile auf **Review abbrechen und bearbeiten**.

Ein veröffentlichtes Dokument bleibt während seines Reviews für seine Leser verfügbar. Sein Status bleibt **Veröffentlicht**, und Leser wie KI-Agenten behalten den veröffentlichten Text, bis der neue veröffentlicht wird. **In Prüfung** und der Fortschritt erscheinen für Personen, die das Dokument bearbeiten dürfen, und für jene, deren Entscheidung erwartet wird. Werden Änderungen angefordert oder wird der Review abgebrochen, bleibt das Dokument veröffentlicht und behält seine nicht veröffentlichten Änderungen. Ein Dokument, das nicht veröffentlicht ist, kehrt zu **Entwurf** zurück, wenn sein Review ohne Genehmigung endet.

Wichtige Konsequenzen:
- Noch nicht Gespeichertes wird vor der Anforderung gespeichert: Wird ein Speichern abgelehnt, wird kein Review angefordert und die Seite zeigt den Grund
- Ein Review lässt sich nicht anfordern, während jemand anderes im Dokument schreibt
- Archivierte und veraltete Dokumente sind keine Kandidaten für eine neue Review-Anfrage
- Verwaltete (integrierte) Dokumente verwenden den Wissens-Review-Workflow nicht
- Sobald der Review beginnt, ist die normale Bearbeitung bis zu seinem Ende deaktiviert: Alle gefragten Personen haben genehmigt, Änderungen werden angefordert oder der Review wird abgebrochen

Dies macht den Review aussagekräftig. Wenn Autoren während der Genehmigung weiter am Inhalt arbeiten könnten, wäre das genehmigte Dokument ein bewegliches Ziel, was eine großartige Möglichkeit ist, Auseinandersetzungen zu schaffen, und eine schlechte Möglichkeit, Dokumentation zu erstellen.

## Die Dokumentseite

Die Kopfzeile bleibt beim Scrollen stehen. Auf einem Telefon scrollt sie mit der Seite. Links nennt der Navigationspfad die Bibliothek, die Ordner und die Referenz des Dokuments. Klicken Sie auf die Bibliothek oder einen Ordner, um dort die Liste zu öffnen. Rechts stehen die Aktionen:

- **Wenn Sie schreiben können**: **Teilen**, **Importieren**, **Exportieren**, **Review anfordern**, wenn ein Review möglich ist, und **Veröffentlichen**, wenn es etwas zu veröffentlichen gibt.
- **Während Sie das Dokument erstellen**: **Teilen**, **Importieren**, **Exportieren**, **Abbrechen** und **Fertig**.
- **Wenn jemand anderes schreibt**: **Teilen** und **Exportieren**. Eine Meldung unter dem Titel nennt die Person.
- **Während eines Reviews**: **Teilen** und **Exportieren**, dazu **Review abbrechen und bearbeiten** für Personen, die das Dokument bearbeiten dürfen.
- **Wenn das Dokument archiviert oder veraltet ist**: **Teilen** und **Exportieren**.
- **Wenn Sie nur lesen dürfen**: **Teilen** und **Exportieren**. **Nur Lesen** steht neben dem Titel. Bei einem verwalteten Dokument nennt stattdessen eine Meldung unter dem Titel den Grund.

Unter dem Titel zeigt eine Zeile die Referenz (zum Kopieren anklicken), den Status, die Nummer der letzten Version, den Verantwortlichen und das Datum der letzten Aktualisierung. **Integriert** kennzeichnet ein verwaltetes Dokument, **Validiert** ein Dokument, dessen aktueller Text in einem Review genehmigt wurde. Gibt es nicht veröffentlichte Änderungen und dürfen Sie das Dokument bearbeiten, zeigt die Zeile auch **Nicht veröffentlichte Änderungen** und **Zum veröffentlichten Text zurückkehren**.

Die Seite hat vier Reiter: **Dokument** (der Text), **Beziehungen**, **Kommentare** und **Verlauf**. Sie können beim Schreiben den Reiter wechseln, ohne etwas zu verlieren. Haben Sie einen Datensatz aus **Beziehungen** geöffnet, führt die Zurück-Schaltfläche des Browsers wieder zu diesem Reiter. Bei einem neuen Dokument lassen sich **Beziehungen** und **Kommentare** öffnen, sobald das Dokument erstellt ist.

### Text, Formatierung und Inhalt

Die Formatierungsleiste steht über dem Text, sobald Sie schreiben können, und bleibt beim Scrollen sichtbar. Sie enthält Formate, Listen, Links, Emojis, Bilder, Tabellen, Codeblöcke, Hinweise und Trennlinien. Die letzte Schaltfläche zeigt den Text als Markdown-Quelltext. In einem Codeblock zeigt die Leiste die Sprache des Codes.

Geben Sie `/` in einem leeren Absatz ein, um eine Überschrift, eine Liste, eine Tabelle, einen Hinweis oder einen Codeblock einzufügen. Tippen Sie weiter, um die Liste einzugrenzen, wählen Sie mit den Pfeiltasten und der Eingabetaste, oder schließen Sie sie mit Escape.

Auf einer breiten Seite listet **Inhalt** links vom Text die ersten drei Überschriftenebenen auf, ab zwei Überschriften. Klicken Sie auf eine Überschrift, um dorthin zu gelangen. Die Überschrift, die Sie gerade lesen, ist markiert.

Mit der Tastatur:

- **Tab** rückt einen Listeneintrag ein, und **Umschalt+Tab** rückt ihn zurück. In einer Tabelle führen diese Tasten zur nächsten oder vorherigen Zelle. In einem gewöhnlichen Absatz bewirken sie nichts.
- **Escape** verlässt den Text und führt zur ersten Schaltfläche der Kopfzeile. **Tab** führt dann zu den nächsten Schaltflächen. Drücken Sie erneut **Escape**, um zur Liste zurückzukehren.

### Eigenschaftenbereich

Der Bereich rechts wird mit seinem vertikalen Reiter **Eigenschaften** geöffnet und geschlossen, oder mit der Taste P, wenn der Cursor außerhalb eines Feldes steht. Kadratis merkt sich Ihre Wahl. Ziehen Sie am linken Rand des Bereichs, um seine Breite zu ändern.

Um eine Eigenschaft zu ändern, klicken Sie in ihr Feld. Jede Änderung wird von selbst gespeichert. Wenn Sie nur lesen dürfen, erscheinen die Eigenschaften als einfache Werte.

- **Status, Typ und Ordner**
- **Klassifizierung**: die Kategorien und Streams aus dem Klassifizierungsschema Ihrer Organisation. Ein Dokument kann mehrere haben.
- **Basiert auf Vorlage**: Die Vorlage erscheint nur, wenn das Dokument aus einer stammt, mit einem Link zu ihr.
- **Verantwortlicher und Zusammenfassung**
- **Autoren, Prüfer und Genehmiger**: Wenn Sie nur lesen dürfen, ist eine Rolle, die niemand innehat, ausgeblendet.
- **Workflow**: während eines Reviews, wer ihn wann angefordert hat, der Fortschritt jeder Stufe, die Entscheidungen und ihre Notizen. Nach einer Änderungsanforderung bleibt die Notiz mit Verfasser und Datum hier sichtbar, bis der nächste Review angefordert wird. Nach einem Review ohne Genehmiger bleiben **Review abgeschlossen** und die Stellungnahmen ebenso stehen. Danach folgen das Datum der letzten genehmigten Version und die jüngste Aktivität. Dieser Teil erscheint nur während eines Reviews, nach einer Änderungsanforderung oder einem abgeschlossenen Review oder sobald eine Version genehmigt wurde.
- **Version**: die letzten drei Versionen mit Nummer, Datum und Notiz. **Verlauf** öffnet die vollständige Liste im Reiter Verlauf. Dieser Teil fehlt, wenn das Dokument keine Version hat.

Bei einem verwalteten Dokument steuert der Quelldatensatz Status, Typ, Ordner und Vorlage: Sie sind hier schreibgeschützt.

### Reiter Beziehungen

Der Reiter Beziehungen zeigt die mit dem Dokument verknüpften Datensätze nach Art: Anwendungen, Assets, Projekte, Anfragen, Aufgaben und Vorfälle. Klicken Sie auf einen Datensatz, um ihn zu öffnen.

Um einen Datensatz zu verknüpfen, klicken Sie neben seiner Art auf **Hinzufügen**, suchen Sie den Datensatz und wählen Sie ihn aus. Um eine Verknüpfung zu entfernen, zeigen Sie auf die Zeile und klicken Sie auf das Symbol an ihrem Ende: Der Datensatz selbst bleibt bestehen. Beides wird sofort gespeichert. Bei einem verwalteten Dokument steuert der Quelldatensatz die Verknüpfungen, und sie sind schreibgeschützt.

Sie sehen nur die Arten von Datensätzen, die Sie lesen dürfen. Der Reiter fehlt, wenn Sie keine davon lesen dürfen.

### Reiter Kommentare

Der Reiter Kommentare zeigt, was zum Dokument geschrieben wurde: die Kommentare und die Notizen zu einer Review-Entscheidung. Versionen und Änderungen stehen im Reiter Verlauf. Verwenden Sie Kommentare für Review-Kontext, redaktionelle Klärung oder Änderungs-Begründung, die mit dem Artikel verbunden bleiben sollte. Bei einem veröffentlichten Dokument erscheinen diese Notizen nur für Personen, die es bearbeiten dürfen, und für jene, deren Entscheidung erwartet wird.

Sie können kommentieren, solange Sie das Dokument bearbeiten dürfen und niemand anderes darin schreibt.

### Reiter Verlauf

Der Reiter Verlauf hat drei Teile:

- **Versionen**: jede Version mit Nummer, Datum und Notiz. Alle, die das Dokument öffnen können, sehen sie.
- **Automatische Sicherungen**: frühere Stände des Textes mit Datum, Verfasser, sofern bekannt, und dem Anlass der Sicherung. Nur Personen, die das Dokument bearbeiten dürfen, sehen sie. Dieser Teil fehlt, wenn es keine gibt, und bei einem verwalteten Dokument.
- **Änderungen**: wer was wann im Dokument geändert hat. Siehe [Verlauf der Datensätze](record-history.md). Nicht veröffentlichte Änderungen kommen in diese Liste, wenn Sie sie veröffentlichen.

Die erste Version ist das Dokument, wie es erstellt wurde. Danach fügt jede Veröffentlichung eine hinzu. Auch eine Statusänderung fügt eine Version hinzu, wenn sich Titel, Zusammenfassung oder Text seit der letzten Version geändert haben.

Kadratis legt eine automatische Sicherung an:

- vor der ersten Änderung des Textes, jedes Mal, wenn jemand im Dokument zu schreiben beginnt. Kehren Sie innerhalb von zehn Minuten nach einer automatischen Sicherung zu Ihrem eigenen Text zurück, genügt diese
- bevor eine Version oder eine automatische Sicherung wiederhergestellt wird
- bevor ein Word-Dokument importiert wird
- wenn ein Review angefordert wird
- wenn Sie zum veröffentlichten Text zurückkehren
- wenn eine Veröffentlichung einen Text ersetzt, den keine Version enthält

Ein Text, den die letzte Version oder die letzte automatische Sicherung bereits enthält, wird nicht erneut gesichert. Kadratis behält die 20 neuesten automatischen Sicherungen eines Dokuments.

**Wiederherstellen** bringt Titel, Zusammenfassung und Text einer Version oder einer automatischen Sicherung zurück. Der ersetzte Text bleibt als automatische Sicherung erhalten. Bei einem veröffentlichten Dokument geht der wiederhergestellte Stand in die nicht veröffentlichten Änderungen ein: Klicken Sie auf **Veröffentlichen**, um ihn zum veröffentlichten Text zu machen. Bei einem Dokument, das nicht veröffentlicht ist und keine nicht veröffentlichten Änderungen hat, wird er zur neuesten Version. Bei einem verwalteten Dokument wird er ebenfalls zur neuesten Version, ohne automatische Sicherung. **Wiederherstellen** fehlt, wenn Sie den Text nur lesen können: während eines Reviews, während jemand anderes schreibt und bei einem archivierten oder veralteten Dokument.

## Beziehungen und arbeitsbereichübergreifender Kontext

Im Reiter **Beziehungen** lässt sich ein Dokument direkt verknüpfen mit:

- Anwendungen
- Assets
- Projekten
- Anfragen
- Aufgaben
- Vorfällen

Beziehungen sind nicht nur Tags. Sie steuern, wo das Dokument an anderer Stelle in Kadratis erscheint und wie Benutzer es aus operativen Arbeitsbereichen entdecken.

Jede Art von Beziehung erscheint nur für Personen, die ihr Modul lesen dürfen: Anwendungen erfordern die Anwendungen, Assets die Infrastruktur, Projekte die Projekte, Anträge die Anträge, Aufgaben die Aufgaben, Vorfälle die Vorfälle. Eine Art, die Sie nicht lesen dürfen, fehlt im Dokument, auch in Kad, und das Speichern des Dokuments lässt ihre Verknüpfungen unverändert. Ein Business Contributor fügt nur die Projekte, Anträge, Anwendungen und Aufgaben hinzu, an denen er beteiligt ist.

Konsequenzen des Hinzufügens von Beziehungen:
- das Dokument wird vom verknüpften Objekt aus leichter zu finden
- Leser, die das Objekt öffnen, erhalten kontextbezogene Dokumentation, ohne manuell suchen zu müssen
- Berichterstattung und Governance rund um das Objekt werden vollständiger

Konsequenzen schlechter Beziehungen:
- nützliche Dokumente bleiben außerhalb des Moduls Wissen unsichtbar
- Benutzer erstellen Duplikate, weil sie den vorhandenen Artikel nicht finden können
- dasselbe Thema beginnt über mehrere Dokumente zu driften

In verwandten Arbeitsbereichen unterscheiden Wissens-Panels zwischen:
- **Verknüpfte Dokumente**: direkt mit dem Objekt verbunden
- **Verwandte Dokumente**: durch Kontext und Herkunft aus verbundener Arbeit aufgetaucht

Diese Unterscheidung ist wichtig. Direkte Verknüpfungen drücken eine bewusste Beziehung aus. Verwandte Dokumente drücken nützlichen Kontext aus, aber nicht die gleiche Stufe der Verantwortlichkeit.

## Gute Betriebsgewohnheiten

- Verwenden Sie Bibliotheken für Governance-Grenzen, Ordner für Navigation und Beziehungen für geschäftlichen Kontext.
- Halten Sie die Verantwortlichkeit aktuell. Ein guter Artikel mit dem falschen Verantwortlichen lebt normalerweise auf geliehener Zeit.
- Verwenden Sie Vorlagen, wenn Konsistenz über Teams hinweg wichtig ist.
- Verwenden Sie Review für Dokumente, die Entscheidungen, Kontrollen oder wiederholbare Prozesse antreiben.
- Markieren Sie veraltete Inhalte als archiviert oder veraltet, anstatt Leser raten zu lassen.
- Importieren Sie Word-Dokumente bei der Migration vorhandener Inhalte in die Wissensdatenbank, anstatt sie zu kopieren und einzufügen, damit eingebettete Bilder automatisch erhalten bleiben.
- Greifen Sie zu eingeschränkten Bibliotheken, wenn der Zugriff auf Bibliotheksebene wichtig ist. Verlassen Sie sich nicht auf das Ordnerlayout, um sensible Inhalte zu verbergen.
