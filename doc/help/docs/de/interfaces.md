# Schnittstellen

Schnittstellen dokumentieren die logischen Datenflüsse zwischen Ihren Anwendungen. Jede Schnittstelle beschreibt, welche Daten die Anwendungen zu welchem Zweck austauschen, unabhängig von der technischen Umsetzung. Im Arbeitsbereich beschreiben Sie die Schnittstelle, zeichnen ihre Flüsse und dokumentieren über die Instanzen, wie sie in jeder Umgebung laufen. Außerdem legen Sie die Nachrichten und die Zuordnung ihrer Felder fest und verknüpfen zugehörige Schnittstellen, Dokumente und Anhänge.

## Erste Schritte

Navigieren Sie zu **IT-Landschaft > Schnittstellen**, um Ihr Integrationsverzeichnis zu sehen. Klicken Sie auf **Schnittstelle hinzufügen**, um einen neuen Eintrag zu erstellen, oder öffnen Sie einen vorhandenen, um ihn zu bearbeiten.

**Schnittstelle hinzufügen** öffnet die Seite der Schnittstelle im Reiter **Fluss**, wo ihre Pflichtfelder stehen:

- Der Titel: ein beschreibender Name für die Integration
- **Quellanwendung** und **Zielanwendung**, im Reiter **Fluss**

Sie können sie in beliebiger Reihenfolge ausfüllen. Nichts wird gespeichert, solange nicht alle drei ausgefüllt sind. Sobald sie es sind, erstellt Kadratis die Schnittstelle mit allem, was der Entwurf enthält, und vergibt ihre Referenz (`INT-4`). Die Seite wechselt zur Schnittstelle, und **Instanzen**, **Datenzuordnung**, **Beziehungen** und **Verlauf** öffnen sich.

Legen Sie den **Routentyp** frühzeitig fest. Er bestimmt, welche Abschnitte automatisch entstehen und was die Reiter **Fluss** und **Instanzen** anzeigen.

### Erstellen oder abbrechen { #cancelling-a-creation }

Solange die Schnittstelle erstellt wird, zeigt ihre Kopfzeile **Erstellen** und **Abbrechen**. Beide bleiben, bis Sie die Schnittstelle verlassen. **Strg+S** wirkt wie die angezeigte Schaltfläche.

- **Erstellen** speichert die Schnittstelle, sobald der Entwurf vollständig ist, und lässt sie geöffnet. Fehlt noch etwas, zeigt ein leerer Titel seine Meldung, die Beschriftung jedes fehlenden Felds wird rot mit einem Warnsymbol, und der Titel oder das erste fehlende Feld erhält den Fokus
- Sobald die Schnittstelle erstellt ist, wird **Erstellen** zu **Fertig**. **Fertig** speichert, was Sie gerade eingeben, und bringt Sie dorthin zurück, wo Sie begonnen haben
- **Abbrechen** löscht die Schnittstelle. Wenn Sie nach ihrer Erstellung etwas hinzugefügt haben, nennt eine Bestätigung, was gelöscht wird. Sie können Ihre eigene Erstellung auch ohne das Recht zum Löschen von Schnittstellen abbrechen
- Sobald eine andere Person etwas daran geändert hat oder ein anderer Datensatz damit verknüpft ist, wird **Abbrechen** abgelehnt

Verlassen Sie die Schnittstelle auf andere Weise (über das Menü oder den Zurück-Pfeil), bleibt sie erhalten: Sie ist vollständig.

Bevor die Schnittstelle erstellt ist, verlassen **Abbrechen**, der Zurück-Pfeil oder Escape im Titel die Seite, ohne zu speichern. Enthält der Entwurf etwas, fragt eine Bestätigung, bevor er verworfen wird. Ein Link im Menü fragt ebenso.

---

<a id="arbeiten-mit-der-liste"></a>

## Arbeiten mit der Liste { #working-with-the-list }

Suchen Sie nach einer Anwendung, der Bezeichnung eines Datenflusses, dem Namen eines Jobs, dem Titel einer Zuordnungsregel oder einem zugeordneten Feld. Jede passende Schnittstelle erscheint einmal. Für die Anzeige und Änderung von Netzwerkverknüpfungen benötigen Sie Leserechte für die Infrastruktur. Kadratis prüft Ihre Rechte erneut, wenn Sie die Änderung bestätigen.

**Standardspalten**:

- **Referenz**: Die Referenz, die Kadratis vergibt (`INT-4`)
- **Name**: Schnittstellenname
- **Umgebungen** markiert mit farbigen Punkten die Umgebungen, in denen die Schnittstelle eine Instanz hat (z. B. PROD, QA, DEV)
- **Quellanwendung** und **Zielanwendung** zeigen alle Quell- und Zielanwendungen.
- **Routentyp** zeigt beide Typen, wenn die Daten direkt und über Middleware fließen. Beide Filter finden diese Schnittstelle.
- **Middleware** zeigt die beteiligten Middleware-Anwendungen in alphabetischer Reihenfolge.
- **Muster** und **Format** zeigen die Werte aller Abschnitte. Bewegen Sie den Mauszeiger über die Zelle, um die vollständige Liste zu sehen.
- **Unternehmen**: Die Unternehmen, für die ihre Instanzen laufen, über alle Umgebungen hinweg. **Gesamter Konzern** ersetzt eine Liste, die alle verwendeten Unternehmen nennen würde. Eine Schnittstelle ohne genutzte Instanz zeigt die Unternehmen, denen sie dienen könnte (siehe [Unternehmen einer Schnittstelle](#companies-of-an-interface))
- **Lebenszyklus**: Aktueller Status
- **Kritikalität**: Geschäftliche Bedeutung
- **Erstellt am**: Wann der Datensatz erstellt wurde

**Zusätzliche Spalten** (über die Spaltenauswahl):

- **Geschäftsprozess**: Verknüpfter Geschäftsprozess
- **Schnittstellencode**: Ihr eigener Kurzcode, sofern festgelegt
- **Schnittstellentyp**: Ihre eigene Einteilung der Schnittstelle
- **Datenkategorie**: Datentyp, der übertragen wird
- **Enthält PII**: Ob die Schnittstelle personenbezogene Daten verarbeitet
- **Beschränkt auf**: Die Unternehmen, auf die die Schnittstelle beschränkt ist, falls sie es ist
- **Unternehmen außerhalb der Anwendungen**: **Ja**, wenn die Beschränkung ein Unternehmen keiner der beiden Anwendungen nennt
- **Umgebungsabdeckung** zeigt die Anzahl der Umgebungen, in denen die Schnittstelle eine Instanz hat
- **Abschnitte** zeigt die Anzahl der in ihren Instanzen konfigurierten Abschnitte
- **Instanzen** zeigt die Anzahl ihrer Instanzen
- **Halbschnittstellen** zeigt die Anzahl der [Halbschnittstellen](#half-interfaces), die ihre Abschnitte nutzen

Die Punkte unter **Umgebungen** und die vier Zählwerte folgen den Filtern **Umgebung** und **Bereitstellungen** oberhalb der Tabelle. Bewegen Sie den Mauszeiger über die Überschrift einer Zählspalte, um Details zu sehen. Klicken Sie zum Sortieren darauf.

**Filterung**:

- Schnellsuche nach Name, Referenz, Schnittstellencode oder Geschäftszweck
- Spaltenfilter auf den Textspalten
- Wählen Sie unter **Middleware** eine oder mehrere Anwendungen aus. Jede Schnittstelle, die mindestens eine davon nutzt, erscheint einmal. Die Referenz (`APP-7`) unterscheidet gleichnamige Anwendungen. Mit **Ohne Middleware** finden Sie Schnittstellen ohne zugewiesene Middleware. Kombinieren Sie diesen Filter mit **Routentyp**, um die Ergebnisse einzugrenzen.
- Wählen Sie unter **Muster** oder **Format** einen oder mehrere Werte aus. Ein Treffer pro Spalte genügt. Die Kombination aus REST und XML findet auch Schnittstellen, die beides auf unterschiedlichen Abschnitten verwenden. Jede Schnittstelle erscheint nur einmal.
- **Unternehmen** und **Beschränkt auf** filtern nach Unternehmen. **Keine** findet die Schnittstellen ohne Unternehmen
- **Unternehmen außerhalb der Anwendungen** filtert auf **Ja**, um die zu prüfenden Beschränkungen zu finden
- **Lebenszyklus**, **Kritikalität**, **Geschäftsprozess**, **Schnittstellentyp**, **Datenkategorie** und **Enthält PII** verwenden Kontrollkästchen-Filter, sodass Sie mehrere Werte auf einmal wählen können. Die Filter **Kritikalität**, **Schnittstellentyp** und **Datenkategorie** bieten außerdem **(Leer)** für Schnittstellen ohne Wert

Zwei Filter oberhalb der Tabelle beziehen sich auf die [Instanzen](#instances) der Schnittstellen. Das Kreuz setzt sie zurück.

- **Umgebung** filtert nach der Umgebung der Instanz (Standard **Alle**)
- **Bereitstellungen** filtert danach, wo die Bereitstellungen der Instanz liegen (Standard **Alle**)
    - **Außerhalb der Umgebung der Instanz** findet zum Beispiel eine QA-Instanz, die Daten aus einer Produktionsquelle liest
    - **Über zwei Umgebungen** findet eine Instanz mit einem Abschnitt, der von einer Umgebung in eine andere führt
    - **Mindestens eine in Prod**, ebenso für jede andere Umgebung, findet die Instanzen, die dort eine Bereitstellung nutzen

Beide Filter müssen auf dieselbe Instanz zutreffen. Um Tests mit Produktionssystemen zu finden, wählen Sie unter **Umgebung** den Wert **QA** und unter **Bereitstellungen** den Wert **Mindestens eine in Prod**. Eine Schnittstelle mit einer eigenen Produktionsinstanz erscheint nur, wenn auch ihre QA-Instanz die Produktion nutzt. Die [Schnittstellenkarte](interface-map.md) und der Reiter **Abschnitte** einer Middleware-Anwendung bieten dieselben Filter.

**Sortierung**:

- **Kritikalität** sortiert nach Schweregrad, in der Reihenfolge der Stufen unter [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Schnittstellen ohne Wert stehen am Ende

**Aktionen**:

- **Schnittstelle hinzufügen**: Eine neue Schnittstelle erstellen (erfordert `applications:member`)
- **Schnittstelle duplizieren**: Eine Kopie einer ausgewählten Schnittstelle erstellen (erfordert `applications:member`). Wählen Sie genau eine Zeile aus, um diese Aktion zu aktivieren. Ein Dialog ermöglicht es Ihnen zu wählen, ob die Instanzen kopiert werden sollen und ob die Kopie für ein Unternehmen erstellt wird. Siehe [Schnittstellen kopieren](#schnittstellen-kopieren) unten.
- Mit **Löschen** entfernen Sie die ausgewählten Schnittstellen (`applications:admin`). Vor der Bestätigung zeigt das Fenster, welche Schnittstellen wegen ihrer Instanzen erhalten bleiben. Aktivieren Sie **Auch die Instanzen löschen**, um auch diese Schnittstellen samt ihren Instanzen zu löschen. Die Verbindungen bleiben erhalten. Anschließend zeigt eine Meldung, welche Schnittstellen gelöscht wurden und welche aus welchem Grund erhalten bleiben.
- Über **Importieren** und **Exportieren** lesen und schreiben Sie die [Schnittstellendatei](#the-interface-file)

### Nach Halbschnittstelle

Wählen Sie über der Tabelle **Nach Halbschnittstelle**, um die Ergebnisse nach gemeinsamem Abschnitt zu gruppieren. Klappen Sie eine Gruppe auf, um die zugehörigen Schnittstellen zu sehen. Die übrigen stehen unter **Ohne Halbschnittstelle**. Mit **Nach Schnittstelle** kehren Sie zur Liste zurück. Beide Ansichten verwenden dieselbe Suche, dieselben Spaltenfilter und dieselben Filter **Umgebung** und **Bereitstellungen**.

**Alle N in der Liste anzeigen** öffnet die Liste mit einem Filter für diese Halbschnittstelle. Der Filter erscheint als Markierung mit **Halbschnittstelle:** und dem Namen. Über eine Schaltfläche entfernen Sie den Filter. Wenn Sie eine Schnittstelle aus einer Gruppe öffnen, blättern Sie mit den Pfeilen auf der Schnittstellenseite innerhalb dieser Gruppe vor und zurück.

---

## Die Schnittstellendatei { #the-interface-file }

Die Schnittstellendatei ist eine CSV-Datei oder eine Excel-Arbeitsmappe mit einem Tabellenblatt. Jede Zeile beschreibt eine Schnittstelle, einen Abschnitt, eine Halbschnittstelle, eine gemeinsame Konfiguration, eine Instanz, einen in einer Instanz konfigurierten Abschnitt oder eine Verknüpfung mit einer Netzwerkverbindung. Die Spalte `row_type` gibt den Typ an. Die Spaltennamen bleiben in allen Sprachen englisch. Für Werte aus den Listen in den Einstellungen verwendet die Datei Codes. Bei einer Schnittstelle sind `interface_type` und `data_category` optional.

Mit der Stufe Leser für Anwendungen laden Sie über **Exportieren** die Ergebnisse als CSV- oder Excel-Datei herunter. Der Export berücksichtigt die Suche, die Spaltenfilter, **Umgebung**, **Bereitstellungen** und den Filter für die Halbschnittstelle. Er enthält die Abschnitte, die Instanzen mit ihren Konfigurationen, die Halbschnittstellen und die gemeinsamen Konfigurationen. Für Netzwerkverknüpfungen und die Server, auf denen Jobs laufen, benötigen Sie Leserechte für die Infrastruktur. Ein Hinweis informiert Sie, wenn diese Angaben fehlen.

Einfache Schnittstellen behalten das bisherige Dateiformat. Wenn eine Instanz zum Beispiel denselben Abschnitt mehrmals nutzt, fügt Kadratis Zeilen für die Verbindungen zwischen den Schritten hinzu. Die Spalte `file_version` enthält dann den Wert 2. Sie können diese Datei im selben Arbeitsbereich prüfen. Lassen Sie alle Zeilen, Spalten und Referenzen auf einem Blatt. Im erweiterten Editor können Sie den Status einer Nutzung, die Einstellungen einer privaten Verarbeitung oder die Auswahl eines vorhandenen Eingangs ändern. Prüfen Sie vor dem Laden den Bericht. Kadratis berechnet den Instanzstatus aus den Nutzungen.

Um den gesamten Arbeitsbereich mit den Feldzuordnungen zu übertragen, bitten Sie Ihre Administration um einen Mandantentransfer einschließlich des Verlaufs.

Mit der Stufe Mitglied für Anwendungen klicken Sie auf **Importieren** und wählen eine Datei aus oder ziehen sie in das Fenster **Schnittstellendatei importieren**. Enthält die Datei Netzwerkverknüpfungen oder Server, auf denen Jobs laufen, benötigen Sie auch Leserechte für die Infrastruktur.

1. Prüfen Sie den Bericht. Er listet die anzulegenden oder zu aktualisierenden Datensätze auf und erklärt, warum Zeilen abgelehnt wurden. Unter **Zu bestätigen** sehen Sie Zeilen, die eine Bereitstellung außerhalb der Umgebung ihrer Instanz nutzen. Sie sehen auch, wie viele weitere Schnittstellen von einer Änderung an einer Halbschnittstelle oder gemeinsamen Konfiguration betroffen sind.
2. Klicken Sie auf **Laden** oder bei Änderungen, die Sie bestätigen müssen, auf **Bestätigen und laden**.

Sie können bis zu 100 Schnittstellen pro Datei importieren. Schon eine abgelehnte Zeile verhindert den gesamten Import. Beim erneuten Laden derselben Daten entstehen keine Duplikate. Datensätze, die in der Datei fehlen, bleiben erhalten. Ändern sich die Daten nach der Prüfung, prüfen Sie vor dem erneuten Laden den aktualisierten Bericht.

Exportieren Sie einige einfache Schnittstellen, um die Datei als Vorlage zu verwenden.

---

## Der Schnittstellen-Arbeitsbereich

Klicken Sie auf eine Zeile, um den Arbeitsbereich zu öffnen. Den Namen bearbeiten Sie in der Kopfzeile, die Schnittstelleneigenschaften im rechten Seitenpanel. Drei der sechs Reiter beschreiben den Austausch, von der Idee bis zum Detail:

- **Fluss** zeichnet die logischen Flüsse: die Eingänge, die Ausgänge und das, was die Daten dazwischen befördert
- **Instanzen** dokumentiert, wie diese Flüsse in jeder Umgebung laufen: Bereitstellungen, Jobs, Adressen und Netzwerkverbindungen
- **Datenzuordnung** legt die übermittelten Nachrichten und ihre Felder fest

**Übersicht** enthält die Spezifikation, **Beziehungen** die Verknüpfungen mit anderen Datensätzen und **Verlauf** die [Änderungen am Datensatz](record-history.md).

Für **nicht mehr angebotene Werte** gilt folgende Regel. Schnittstellentyp, Datenkategorie, Lebenszyklus, Kritikalität, Datenklasse sowie Status und Authentifizierungsmodus einer Instanz bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Schnittstellen und Instanzen, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere können ihn nicht übernehmen, weder auf dieser Seite noch über Kad. Im Reiter **Fluss** bleibt ein nicht mehr angebotener Auslöser, ein Muster oder ein Format verfügbar, solange ein Abschnitt der Schnittstelle ihn verwendet.

In der Kopfzeile finden Sie **In Karte anzeigen**, **Serie erstellen** (siehe [Eine Serie erstellen](#creating-a-series)) und **Löschen** (Papierkorbsymbol mit Tooltip, `applications:admin`). Vor der Bestätigung führt Kadratis dieselbe Prüfung durch wie bei **Löschen** in der Liste. Ein Hinweis erklärt, dass sich das Löschen nicht rückgängig machen lässt. Hat die Schnittstelle Instanzen, weist das Fenster darauf hin. Aktivieren Sie **Auch die Instanzen löschen**, um die Schnittstelle mit ihren Instanzen zu löschen. Die Verbindungen bleiben erhalten. Danach öffnet sich wieder die Liste.

### Schnittstelleneigenschaften (Seitenpanel)

Das Seitenpanel bleibt in jedem Reiter sichtbar. Klicken Sie auf seinen Reiter **Eigenschaften**, um es ein- oder auszuklappen. Ziehen Sie seinen linken Rand, um es zu verbreitern; ein Doppelklick auf diesen Rand stellt die übliche Breite wieder her, und Ihr Browser merkt sich die gewählte Breite. Es enthält drei Feldgruppen:

**Identifikation**:

- **Referenz**: Von Kadratis vergeben, schreibgeschützt
- **Schnittstellencode**: Ihr eigener Kurzcode
- **Unternehmen**: Die Unternehmen, denen die Schnittstelle dient. Siehe [Unternehmen einer Schnittstelle](#companies-of-an-interface)
- **Geschäftsprozess**: Verknüpfung mit einem Geschäftsprozess aus den Stammdaten
- **Lebenszyklus**
- **Erstellt am** und **Aktualisiert am**: Schreibgeschützte Datumsangaben

**Team**:

- **Fachliche Verantwortliche**: Geschäftliche Stakeholder, die für die Integration rechenschaftspflichtig sind
- **IT-Verantwortliche**: Technische Teammitglieder, die für die Wartung verantwortlich sind

**Daten und Compliance**:

- **Schnittstellentyp** (optional): Ihre eigene Einteilung der Schnittstelle. Die Werte stammen aus der Liste **Schnittstellentypen** in den [IT-Landschaft-Einstellungen](it-ops-settings.md#interface-types)
- **Datenkategorie** (optional): Die Art der übertragenen Daten
- **Kritikalität**: Geschäftliche Bedeutung
- **Datenklasse**: Sensibilitätsstufe
- **Enthält PII**: Wenn eingeschaltet, erscheint ein Feld **Beschreibung der PII**, in dem Sie angeben, welche PII enthalten sind
- **Datenresidenz**: Länder, durch die die Daten fließen

Feldänderungen im Seitenpanel werden automatisch gespeichert, sodass Sie Eigenschaften aus jedem Reiter aktualisieren können, ohne den Kontext zu wechseln. Quell- und Zielanwendung, Routentyp und Middleware legen Sie im Reiter Fluss fest.

### Unternehmen einer Schnittstelle { #companies-of-an-interface }

Kadratis fasst die Unternehmen aller Lieferungen zusammen. Bei einer einzigen Quelle und einem einzigen Ziel berücksichtigt es die beiden Anwendungen (siehe [Anwendungen](applications.md#eigenschaftenbereich)):

- die Unternehmen, die Quelle und Ziel gemeinsam haben;
- ohne gemeinsames Unternehmen die Unternehmen beider.

Zum Beispiel dient SAP, genutzt von A, B und C, das an Salesforce, genutzt von A und B, sendet, A und B. Eine Anwendung von A, die an eine Anwendung von B sendet, dient A und B. Die Unternehmen folgen den Änderungen der beiden Anwendungen. Im Feld **Unternehmen** ist dann **Automatisch** angehakt, gefolgt von diesen Unternehmen. Es ist standardmäßig angehakt. Wird allen im Arbeitsbereich verwendeten Unternehmen gedient, zeigen die Seiten **Gesamter Konzern**, statt sie aufzuzählen.

**Eine Schnittstelle beschränken**: Wenn dieselben beiden Anwendungen für jedes Unternehmen andere Daten austauschen, legen Sie eine Schnittstelle pro Unternehmen an und haken Sie ihre Unternehmen im Feld **Unternehmen** an. Ein angehaktes Unternehmen entfernt den Haken bei **Automatisch** und beschränkt die Schnittstelle auf die angehakten Unternehmen. Das Feld bietet nur die Unternehmen der Quell- und Zielanwendungen an. Haken Sie **Automatisch** wieder an oder entfernen Sie den Haken beim letzten Unternehmen, um zu den berechneten Unternehmen zurückzukehren. Das Ändern einer Quelle oder eines Ziels wird abgelehnt, wenn die Beschränkung ein Unternehmen nennt, das dann zu keiner Quell- oder Zielanwendung mehr gehören würde.

Wenn die Daten gleich sind und sich nur die Bereitstellungen je nach Unternehmen unterscheiden, verwenden Sie eine einzige Schnittstelle mit einer [Instanz](#instances) pro Unternehmen.

Ein Unternehmen der Beschränkung, das zu keiner Quell- oder Zielanwendung mehr gehört, trägt ein Warnsymbol. Entfernen Sie das Häkchen, um es zu entfernen. Der Filter **Unternehmen außerhalb der Anwendungen** der Liste findet diese Schnittstellen.

Wird ein Unternehmen aus einer Anwendung entfernt, verlieren die darauf beschränkten Schnittstellen es oder werden gelöscht, wenn es ihr einziges Unternehmen war. Die Seite der Anwendung listet sie auf, bevor etwas gespeichert wird. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

**Unternehmen und Instanzen**: Jeder Abschnitt einer Instanz verbindet Bereitstellungen, die einem Unternehmen dieser Instanz dienen. Maßgeblich sind die Unternehmen, auf die die Instanz beschränkt ist, andernfalls alle Unternehmen der Schnittstelle (siehe [Instanzen](#instances)). Ändern Sie die Unternehmen der Schnittstelle, kann es vorkommen, dass eine Bereitstellung keinem dieser Unternehmen mehr dient. Dann wird der Abschnitt aus seiner Instanz entfernt. Entfällt ein Unternehmen, auf das eine Instanz beschränkt war, wird es aus deren Beschränkung entfernt. Vor dem Speichern zeigt ein Fenster die betroffenen Instanzen, die Abschnitte ohne Instanz und die Verbindungen, die ihre Schnittstelle verlieren. Würde die Beschränkung einer Instanz kein Unternehmen mehr umfassen, lehnt Kadratis die Änderung ab. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

---

### Übersicht

Der Reiter Übersicht enthält die **Spezifikation**, ein verwaltetes Rich-Text-Dokument, in dem Sie die Schnittstelle End-to-End beschreiben: geschäftlicher Kontext, Umfang, Vertrag, Beispiele. Es ist das primäre narrative Dokument für die Schnittstelle.

Beschreiben Sie in der **Spezifikation** den Zweck und Umfang der Schnittstelle und fassen Sie den Ablauf zusammen. Für Zuordnungsregeln und technische Abschnitte stehen eigene Reiter zur Verfügung.

---

### Fluss { #flow }

Wählen Sie beim Anlegen die Quell- und die Zielanwendung sowie die Route. Wählen Sie bei einer Route über Middleware die Anwendungen aus, die die Daten weiterleiten. Die Liste enthält Anwendungen, die als ETL oder Middleware gekennzeichnet sind.

Folgen Sie nach dem Speichern der Linie von links nach rechts. Zeigen Sie mit der Maus auf einen Ausgang oder setzen Sie den Tastaturfokus darauf. Die zugehörigen Eingänge werden hervorgehoben. Eine Middleware kann Daten unverändert weiterleiten.

Direkte Flüsse werden gruppiert. Jede Anwendung erscheint auf jeder Seite einmal, mit einem Feld **Direkt** zwischen den Quellen und den Zielen, die sie versorgen. Sendet SAP Daten an Schulung, Ausweise und Abwesenheiten, zeigt das Diagramm einen Eingang und drei Ausgänge. Ziele teilen sich ein Feld nur, wenn dieselben Quellen sie versorgen. Teilen sich Flüsse mit unterschiedlichen Bezeichnungen eine Karte, zeigt diese ihre Bezeichnungen an, ebenso die Auswahl **Fluss**.

Die Quelle, das Feld und das Ziel öffnen dasselbe Fenster. Enthält das Feld mehrere Flüsse, wählen Sie oben im Fenster unter **Fluss** den gewünschten aus.

Im Fenster eines bestehenden Eingangs, Ausgangs, einer Middleware oder eines direkten Flusses speichert sich jedes Feld selbst: eine Auswahl sofort, ein Text beim Verlassen des Feldes. Das Fenster bleibt offen, bis Sie auf **Schließen** klicken. Entfernt eine Änderung auch Einstellungen von Instanzen oder betrifft sie Zuordnungsregeln, fragt Kadratis zuerst nach einer Bestätigung. **Zurück** stellt die Felder wieder her.

Um eine Quelle hinzuzufügen, klicken Sie neben **Eingänge** auf **+**. Um ein Ziel hinzuzufügen, klicken Sie neben **Ausgänge** auf **+**. Wenn Sie etwas hinzufügen oder zwischen **Direkt** und **Über Middleware** wechseln, klicken Sie auf **Speichern**, um Ihre Auswahl zu übernehmen.

- Bei **Direkt** fragt das **+** der Ausgänge nach der Zielanwendung und einer oder mehreren Quellanwendungen. Das **+** der Eingänge fragt nach der Quellanwendung und einer oder mehreren Zielanwendungen. Hat die Schnittstelle nur eine Quelle oder nur ein Ziel, schlägt Kadratis diese Anwendung vor. Jedes Anwendungspaar erhält einen eigenen Fluss. Bei einem direkten Fluss liest eine Zuordnungsregel die Felder einer einzigen Quelle. Um Felder mehrerer Quellen in einer Regel zu kombinieren, nutzen Sie eine Middleware.
- Bei **Über Middleware** führt ein neuer Eingang von der Quelle zur Middleware und ein neuer Ausgang von der Middleware zum Ziel. Hat die Schnittstelle hinter der Middleware nur einen Ausgang, öffnet sich ein neuer Eingang auf **Über Middleware** und versorgt diesen Ausgang, auch wenn andere Eingänge ihn bereits versorgen. Bei mehreren Ausgängen listet das Fenster sie auf: Aktivieren Sie die Ausgänge, die der neue Eingang versorgt.

Wählen Sie unter **Fluss** die Middleware aus. Nutzt die Schnittstelle bereits eine einzige Middleware, wählt Kadratis sie vorab aus. Wählen Sie unter **Instanzen** eine ihrer Bereitstellungen aus. Bei einem bestehenden Fluss bedeutet **Je nach Instanz**, dass jede Instanz eine andere Middleware nutzen kann.

Öffnen Sie einen Eingang, um seine Ausgänge auszuwählen, oder einen Ausgang, um seine Eingänge auszuwählen. Um eine Verbindung zu entfernen, die eine aktive Regel benötigt, bearbeiten Sie zuerst die Regel unter **Datenzuordnung**.

Sie können bei einem bestehenden Eingang **Direkt** wählen, wenn er allein einen unabhängigen Ausgang versorgt. Kommen mehrere Ausgänge infrage, wählen Sie den gewünschten Ausgang aus. Der Eingang bleibt über Middleware verfügbar.

Um einen Eingang, einen Ausgang oder einen direkten Fluss zu entfernen, öffnen Sie das Element und klicken Sie auf **Entfernen**. Vor der Bestätigung zeigt das Fenster die Konfigurationen, Netzwerkverknüpfungen und leeren Instanzen, die mit entfallen, die Nachrichten ohne Ziel und die Zuordnungsregeln, die den entfernten Eingang lesen. Die Nachrichten und ihre Regeln bleiben unter **Datenzuordnung** erhalten. Wählen Sie in den genannten Regeln den Eingang neu aus: Bis dahin zeigt das Feld **Zu klären**. Enthält ein Feld im Diagramm mehrere direkte Flüsse, wird nur der unter **Fluss** gewählte entfernt. Beim letzten Eingang und beim letzten Ausgang fehlt die Schaltfläche **Entfernen**: Löschen Sie stattdessen die Schnittstelle.

Öffnen Sie die Middleware oder den direkten Fluss, um die Nachrichten für dieses Ziel zu sehen. Wählen Sie **Nachricht erstellen**, geben Sie einen Namen ein und klicken Sie auf **Erstellen und verknüpfen**. Mit **Nachricht verknüpfen** fügen Sie eine vorhandene Nachricht hinzu. Mit **Verknüpfung aufheben** bleiben die Nachricht und ihre Regeln unter **Datenzuordnung** erhalten. **Zuordnung anzeigen** öffnet die gewählte Nachricht. Im Diagramm zeigt ein Nachrichtensymbol im mittleren Feld, dass Nachrichten verknüpft sind. Zeigen Sie darauf, um sie aufzulisten, oder klicken Sie darauf, um die erste unter **Datenzuordnung** zu öffnen.

#### Die Route ändern { #changing-the-route }

Um eine einzelne Lieferung zu ändern, öffnen Sie deren Ziel. Wählen Sie **Direkt** oder eine Middleware und prüfen Sie die Eingänge für dieses Ziel. Eine Änderung der Route zur Schulung erhält zum Beispiel die Lieferungen für Ausweise und Abwesenheiten. Prüfen Sie vor der Bestätigung die betroffenen Regeln und Bereitstellungen.

Wenn Sie den Routentyp, die Quelle, das Ziel oder die Middleware ändern, kann sich eine Vorschau öffnen. Kadratis verlangt eine Bestätigung, wenn eine Instanz oder die Konfiguration eines Abschnitts entfällt oder eine Zuordnungsregel für einen entfallenden Abschnitt betroffen ist. Die Vorschau zeigt folgende Angaben.

- Die Instanzen und Konfigurationen, die entfernt werden, oder den Hinweis **Nichts wird entfernt. Die Instanzen und ihre Konfigurationen bleiben erhalten.**
- Die Netzwerkverbindungen, die danach mit keiner Schnittstelle mehr verknüpft sind
- Die Abschnitte, die durch Abschnitte der neuen Route ersetzt werden, mit Auslösertyp, Muster, Format und Jobname
- Die Zuordnungsregeln, die auf einen entfallenden Abschnitt beschränkt sind. Wählen Sie für jede Regel einen Abschnitt der neuen Route oder **Regel entfernen**. Mit **Für jede Regel ohne Auswahl** und **Anwenden** treffen Sie dieselbe Wahl für alle übrigen Regeln
- Hindernisse für die Änderung, etwa eine Bereitstellung, die nicht zur neuen Anwendung gehört, oder eine Halbschnittstelle, die nicht zu den neuen Anwendungen passt

Bei einer Vorschau speichert Kadratis erst nach Ihrer Bestätigung. Änderungen ohne Vorschau werden sofort gespeichert. Wenn Sie ohne Bestätigung zurückgehen, bleibt die Schnittstelle unverändert.

---

<a id="umgebungen"></a>

### Instanzen { #instances }

Eine Instanz ist eine Art, wie die Schnittstelle läuft: in einer Umgebung, mit eigenen Bereitstellungen, Jobs und Adressen. Jede Instanz hat ein eigenes Diagramm. Klicken Sie zum Ein- oder Ausklappen auf ihren Namen. Ein Link aus der [Schnittstellenkarte](interface-map.md) führt zur zugehörigen Instanz. Die Überschrift zeigt ihre Umgebung. Eine QA-Instanz kann eine Bereitstellung aus der Produktion lesen.

Öffnen Sie die gewünschte Quelle oder das gewünschte Ziel. Bei einem direkten Fluss öffnen die Quelle, das Feld und das Ziel dasselbe Fenster. Wählen Sie unter **Adressen, Format und Netzwerk** Auslöser, Muster und Format für diesen Abschnitt in dieser Instanz. Sie können beispielsweise CSV empfangen und XML senden. Ihr Browser merkt sich, ob dieser Bereich zuletzt geöffnet war.

Im Fenster eines bestehenden Abschnitts speichert sich jedes Feld selbst, wie unter [Fluss](#flow). Sie schließen es mit **Schließen**. Eine Änderung mit weiter reichenden Folgen, zum Beispiel an einer gemeinsamen Konfiguration, verlangt zuerst eine Bestätigung.

**Zu ergänzen** kennzeichnet einen fehlenden Abschnitt. Öffnen Sie ihn und wählen Sie die Bereitstellungen aus. Benötigt diese Instanz den Abschnitt nicht, wählen Sie **Für diese Instanz ausschließen**. Abschnitte **Außerhalb des Umfangs** haben keinen Einfluss auf den Status oder die abgedeckten Unternehmen.

##### Quellen und Ziele { #sources-and-destinations }

Eine Instanz kann mehrere Bereitstellungen derselben Anwendung nutzen, zum Beispiel die beiden Produktionsbereitstellungen eines Werkssystems. Klicken Sie neben **Eingänge** (**Quelle hinzufügen**) oder **Ausgänge** (**Ziel hinzufügen**) auf **+**. Wählen Sie dann die Bereitstellung, ihren Status und, falls bekannt, ihren Job. Kadratis verbindet sie mit allen Flüssen, die ihre Anwendung in dieser Instanz bereits hat. Das **+** ist sichtbar, solange in der Umgebung der Instanz noch eine Bereitstellung frei ist.

Über eine Middleware liest ein Ziel alle Bereitstellungen jeder seiner Quellen: **Eingang von** zeigt **Alle Bereitstellungen**. Wählen Sie eine oder mehrere Bereitstellungen, um nur diese zu lesen.

##### Jobs { #jobs }

Geben Sie den **Jobnamen** ein und unter **Ausgeführt auf** die Anwendung oder den Server, auf dem der Job läuft. Ein Job ist optional.

- **Direkt**: Geben Sie den Job einmal für alle Flüsse des Feldes ein. Jeder Fluss behält seine eigenen Bereitstellungen, seinen Status, seine Nachrichten, Adressen und Netzwerkverbindungen. Flüsse mit unterschiedlichen Jobnamen werden getrennt dargestellt, jeweils mit eigener Quelle und eigenen Zielen. Dasselbe gilt für einen Jobnamen, der an verschiedenen Orten ausgeführt wird. Flüsse ohne Jobnamen bleiben mit den anderen gruppiert, solange nur ein Jobname bekannt ist.
- **Middleware**: Ein einziges Feld zeigt die Middleware und die Ziele, die sie versorgt. Ihr Fenster listet die Jobs auf, die sie ausführt. **Ausgeführt auf** bietet zuerst die Middleware, die Quellen, die sie versorgen, und die Ziele, die sie versorgt. **Job hinzufügen** fügt danach einen weiteren hinzu: Die Jobs laufen nacheinander in der angezeigten Reihenfolge. Beschreiben Sie die Berechnung unter **Datenzuordnung**.
- **Quelle oder Ziel hinter einer Middleware**: Das Fenster zeigt den eigenen Job und die Jobs der Middleware, die auf dieser Bereitstellung laufen. **Job hinzufügen** fügt einen Job der Middleware hinzu, der dort ausgeführt wird.

Versorgt ein Feld mehrere Ziele, legt **Gilt für** fest, ob der Job für alle gilt oder **Nur dieser Fluss**. Die Auswahl ist verfügbar, sobald ein Jobname eingegeben ist. Um ein Ziel abzutrennen, öffnen Sie es, wählen **Nur dieser Fluss** und geben einen anderen Jobnamen ein. Der Pfeil am Ende eines Jobs öffnet seine Details. Das Kreuz entfernt ihn.

Ein kleines Terminalsymbol kennzeichnet die Anwendung oder die Middleware, auf der Jobs laufen. Läuft ein direkter Job außerhalb der dargestellten Anwendungen oder ist sein Ort nicht angegeben, steht das Symbol im mittleren Feld. Zeigen Sie darauf, um die Jobnamen zu sehen, und den Ort, wenn er außerhalb des Diagramms liegt. Klicken Sie darauf, um das Fenster mit den Jobs zu öffnen.

Zwei Instanzen derselben Umgebung können dieselben Bereitstellungen für dieselben Unternehmen verwenden, solange etwas sie unterscheidet, meist der Jobname. Würde eine Änderung sie zu Duplikaten machen, etwa das Leeren eines Jobnamens, lehnt Kadratis sie ab und nennt beide Instanzen. Geben Sie einer davon einen anderen Job oder löschen Sie eine.

##### Nachrichten einer Instanz { #instance-messages }

Die Middleware und der direkte Fluss übernehmen die Nachrichten aus **Fluss**. Sobald Sie hier eine Nachricht hinzufügen oder entfernen, hat diese Instanz eine eigene Liste für dieses Ziel. Wenn Sie die letzte Nachricht entfernen, bleibt die Liste leer. Mit **Zur Liste des Flusses zurückkehren** folgen Sie wieder den Änderungen im Fluss. Das Nachrichtensymbol im mittleren Feld listet die Nachrichten dieser Instanz auf. Änderungen an den Regeln gelten für alle Wege, die diese Nachricht verwenden.

#### Halbschnittstellen { #half-interfaces }

Eine Halbschnittstelle ist ein gemeinsamer Abschnitt für die Extraktion oder das Laden von Daten. Die beteiligten Schnittstellen nutzen dieselbe Fachanwendung und dieselbe Middleware in derselben Richtung. Die Halbschnittstelle liefert Standardwerte für jede Instanz. Ihre [gemeinsamen Konfigurationen](#shared-configurations) enthalten Bereitstellungen und technische Werte. Jede Instanz kann einen eigenen Auslöser und ein eigenes Muster haben.

Öffnen Sie unter **Fluss** den Eingang oder Ausgang. Klicken Sie auf den Namen der Halbschnittstelle, um die Anwendung, die Middleware, die Verwendungen und den Verlauf zu sehen. Eine ungenutzte Halbschnittstelle oder Konfiguration löschen Sie auf dem [Reiter Abschnitte der Middleware](applications.md#legs). Dafür benötigen Sie Administratorrechte für Anwendungen.

Eine Halbschnittstelle entsteht durch eine [Serie](#creating-a-series) mit **Gemeinsamen Abschnitt teilen**, durch die [Schnittstellendatei](#the-interface-file) oder durch Kad. Soll ein Job für mehrere Schnittstellen laufen, öffnen Sie unter **Instanzen** den Eingang oder Ausgang und wählen Sie **Verarbeitung wiederverwenden**. Die Schaltfläche erscheint, wenn eine andere Instanz bereits eine Verarbeitung zwischen denselben Bereitstellungen und im selben Format hat.

Nutzt ein Abschnitt eine Halbschnittstelle, bietet das Fenster des Eingangs oder Ausgangs mit `applications:member` zwei Aktionen.

- **Für alle bearbeiten** ändert den Namen und die vier Werte der Halbschnittstelle. Die Vorschau nennt die betroffenen Schnittstellen und Instanzen. Bestätigen Sie mit **Für alle speichern**
- **Unabhängig machen** übernimmt die aktuellen Werte als eigene Werte des Abschnitts, in jeder Instanz, die eine gemeinsame Konfiguration genutzt hat. Die Netzwerkverknüpfungen werden dorthin kopiert. Die Halbschnittstelle bleibt für die anderen Schnittstellen erhalten

#### Instanz hinzufügen oder ändern { #environments }

Mit `applications:member` wählen Sie **Instanz hinzufügen** und füllen das Fenster aus.

1. **Umgebung**: Die Liste bietet die Umgebungen an, in denen die Anwendungen der Schnittstelle bereitgestellt sind.
2. **Status**: Er gilt für die Instanz und alle ihre Abschnitte. Danach können Sie jeden Abschnitt in seinem eigenen Fenster ändern.
3. **Name** und die Beschränkung auf bestimmte Unternehmen sind optional.
4. Wählen Sie die Bereitstellungen von Quelle und Ziel und, falls vorhanden, die der Middleware. Gibt es in dieser Umgebung genau eine passende Bereitstellung, ist sie vorausgewählt. Bereitstellungen anderer Umgebungen wählen Sie ausdrücklich aus. Bei direkten Flüssen wählen Sie eine Bereitstellung pro Quellanwendung und eine pro Ziel. Fehlende Abschnitte können Sie später ergänzen.
5. **Jobname** und **Ausgeführt auf**: Suchen Sie den Ort, an dem der Job läuft. Die Liste beginnt mit den Bereitstellungen, die der Job liest oder versorgt. Danach folgen die anderen bereitgestellten Anwendungen (zum Beispiel ein Scheduler) und dann die Server (zum Beispiel für eine geplante Aufgabe). Um einen Server auszuwählen oder zu sehen, benötigen Sie Zugriff auf Infrastruktur. Ohne diesen Zugriff meldet das Feld, dass der Server ausgeblendet ist, und Sie können es nicht ändern. Ein Server kann nicht gelöscht werden, solange ein Job darauf läuft. Hat die Instanz mehrere Jobs, öffnen Sie **Jobs** und füllen jeden einzeln aus.

Für einen gemeinsamen Start wählen Sie neben dem ersten Ziel **Ziel hinzufügen** und dann jede weitere Bereitstellung. Für getrennte Starts legen Sie eine Instanz pro Standort an.

Die Instanz ist aktiv, sobald einer ihrer Abschnitte aktiv ist. Wenn Sie einen Abschnitt ändern oder entfernen, wird der Status neu berechnet. Die Bereitstellungen bestimmen die abgedeckten Unternehmen. Eine Einschränkung verkleinert diesen Umfang. Eine zweite Instanz in derselben Umgebung braucht andere Bereitstellungen, andere Unternehmen oder einen anderen Job. Ein anderer Name oder Status reicht nicht aus.

Rechts im Kopf einer Instanz stehen zwei Symbole: die Instanz bearbeiten und die Instanz löschen. **Bearbeiten** ändert ihre Umgebung, ihren Namen und ihre Einschränkung. Eine neue Umgebung behält die Bereitstellungen bei: Prüfen Sie die Abweichungen zwischen Umgebungen und die Zuordnungsregeln, die neu gelten oder entfallen. Entfernen Sie den letzten Abschnitt, entfällt auch die Instanz.

#### Bereitstellungen und Netzwerkverbindungen

Öffnen Sie eine Quelle oder ein Ziel, um Bereitstellungen, Job, Authentifizierung, Endpunkte, Auslöser, Überwachung und Notizen zu prüfen. Eine orange Warnung kennzeichnet eine Bereitstellung außerhalb der erwarteten Umgebung oder des Unternehmensbereichs. Ein orangefarbenes unterbrochenes Kettenglied kennzeichnet einen aktiven Abschnitt ohne Netzwerkverbindung. Über das Symbol sehen Sie mit Zugriff auf Infrastruktur die Verbindungen. Beim Entfernen einer Verknüpfung bleibt die [Verbindung](connections.md) im Verzeichnis.

Um eine Verbindung zu verknüpfen, klicken Sie im Fenster des Abschnitts bei den Netzwerkverbindungen auf **Hinzufügen**. Die Liste bietet zuerst die Verbindungen an, an denen ein Server der Quell- oder Zielbereitstellung beteiligt ist. Deaktivieren Sie **Nur Server dieser Bereitstellungen**, um alle zu sehen. Gibt es für diese Server keine passende Verbindung, zeigt die Liste von Anfang an alle Verbindungen.

#### Gemeinsame Konfigurationen { #shared-configurations }

Wenn Kadratis ein vorhandenes Ergebnis vorschlägt, prüfen Sie Job, Format, Adressen und Netzwerkverbindungen. Wählen Sie das Ergebnis zur Wiederverwendung oder **Getrennt verarbeiten**. Beim Zurückgehen bleiben Ihre Eingaben erhalten. Jede Nutzung behält ihren Status.

Eine Änderung der gemeinsamen Adresse betrifft alle Nutzungen in der Vorschau, auch außerhalb des Filters. Wählen Sie zuerst **Unabhängig machen**, um nur diese Nutzung zu ändern. Sie behält ihre Einstellungen und die Verknüpfungen zu denselben Verbindungen.

---

### Datenzuordnung { #data-mapping }

Eine Nachricht steht für eine Art des Datenaustauschs, etwa eine Bestellung oder eine Stornierung. Jede Nachricht hat eigene Gruppen und Regeln. Wählen Sie eine Nachricht im Band über den Regeln oder klicken Sie auf **Nachricht erstellen**. Sie können das Ziel sofort wählen oder die Nachricht später unter **Fluss** verknüpfen. Eine Nachricht kann mehrere Ziele haben. Die Zeile unter dem Band nennt die geöffnete Nachricht und ihre Ziele. Mit dem Stift benennen Sie sie um, mit dem Papierkorb löschen Sie sie. Eine Nachricht, die noch Regeln enthält, bleibt bestehen: Löschen Sie zuerst ihre Regeln. Wenn Sie eine Nachricht löschen, wird sie aus allen Routen entfernt, mit denen sie verknüpft war.

Lesen Sie jede Regel vom Quellfeld über den Vorgang bis zum Zielfeld. Sie können die Gruppen einzeln auf- und zuklappen. Mit den Pfeilen im Gruppenkopf blättern Sie durch die Regeln.

Suchen Sie nach Titel, Gruppe oder Feld. Mit `Währung` finden Sie zum Beispiel die Währung der Bestellung im Kopf und dasselbe Quellfeld in den Positionen. Löschen Sie den Suchtext, um wieder alle Regeln zu sehen.

1. Wählen Sie **+** neben der Gruppe oder **Regel hinzufügen**. Prüfen Sie die vorgeschlagenen Präfixe und ergänzen Sie die Feldnamen. Sie können ein Feld mit seiner Struktur angeben, zum Beispiel `bestellung.währung`.
2. Geben Sie Titel, Vorgang sowie Quell- und Zielfelder an. Feldtypen sind optional. Eine Regel kann mehrere Felder lesen oder einen Standardwert ohne Quelle setzen.
3. Unter **Geschäftsregel, Bedingung und Geltungsbereich** beschreiben Sie die Bedingung, wählen die Umgebungen und legen den Status fest. Eine leere Auswahl gilt für alle angegebenen Umgebungen. **Umsetzung und Beispiele** enthält technische Hinweise und Beispielwerte.
4. Speichern Sie die Regel. Klicken Sie zum Bearbeiten auf ihre Zeile. **Duplizieren** legt eine separate Regel mit denselben Feldern und Einstellungen an. Geben Sie ihr einen eigenen Titel und prüfen Sie die Felder vor dem Speichern.

Unter **Gruppen verwalten** können Sie Gruppen anlegen, umbenennen oder löschen. **Kopf** und **Position** bleiben bestehen. Beim Wechsel der Gruppe bleiben die Felder der Regel erhalten. Nach dem Löschen einer eigenen Gruppe finden Sie deren Regeln unter **Ohne Gruppe**.

---

### Beziehungen

Der Reiter Beziehungen zeigt, wovon diese Schnittstelle abhängt und was von ihr abhängt, zusammen mit ihren Links und Dateien. Zuerst kommen die mit der Schnittstelle verknüpften Wissensdokumente, dann die vorgelagerten Schnittstellen, die nachgelagerten Schnittstellen sowie die Links und Dateien. Das Badge des Reiters zählt die vor- und nachgelagerten Schnittstellen sowie die Links und Dateien. Wissensdokumente werden nicht gezählt.

**Vorgelagerte Schnittstellen** und **Nachgelagerte Schnittstellen**: je eine Tabelle mit Referenz (`INT-4`), Name, Quellanwendung, Zielanwendung und Lebenszyklus. Klicken Sie auf eine Zeile, um die Schnittstelle zu öffnen. Eine stillgelegte Schnittstelle bleibt aufgeführt, ihre Zeile ist ausgegraut. Nutzen Sie diese Abschnitte, um eine Reihenfolge zu dokumentieren, etwa „Auftragssync muss vor Rechnungssync laufen“.

Eine Abhängigkeit gilt in eine Richtung. Wenn Sie Schnittstelle B als vorgelagert zu Schnittstelle A hinzufügen, erscheint B nur bei A als vorgelagert. A erscheint bei B nicht als nachgelagert.

**Schnittstellen hinzufügen und entfernen** (`applications:member`): **Hinzufügen** rechts in einem Abschnitt öffnet eine Suche nach Schnittstellen. Geben Sie einen Namen oder eine Referenz ein und wählen Sie ein Ergebnis: Die Verknüpfung wird sofort gespeichert. Die Suche lässt diese Schnittstelle und die bereits im Abschnitt vorhandenen Schnittstellen aus. Um eine Verknüpfung zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz am Ende. Das Entfernen einer Verknüpfung löscht keine der beiden Schnittstellen. Leser sehen die Tabellen schreibgeschützt.

**Links und Dateien**: die Weblinks der Schnittstelle (Spezifikationen, Dokumentationsseiten, Monitoring-Dashboards) und ihre Dateien, je eine Zeile mit Name, Domain des Links oder Größe der Datei und dem Datum des Hinzufügens. Klicken Sie auf einen Link, um ihn in einem neuen Tab zu öffnen, oder auf eine Datei, um sie herunterzuladen. Mit `applications:member`:

- **Link hinzufügen** öffnet einen Dialog für eine URL und einen optionalen Namen; der Link wird sofort gespeichert. Um einen Link zu ändern, fahren Sie mit der Maus über seine Zeile und klicken Sie auf den Stift.
- **Datei anhängen** öffnet die Dateiauswahl. Sie können Dateien auch auf den Abschnitt ziehen.
- Um einen Link oder eine Datei zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz. Das Entfernen eines Links zeigt eine Meldung und bietet **Rückgängig** an, womit der Link wieder angelegt wird. Vor dem Löschen einer Datei wird eine Bestätigung abgefragt.

**Tipp**: Hängen Sie die Spezifikation und die Mapping-Dokumente an die Schnittstelle an, damit die Personen, die sie betreiben, alles an einem Ort finden.

---

## Schnittstellen kopieren

Sie können Schnittstellen in Kadratis auf drei Arten kopieren.

### Schnittstelle duplizieren (aus dem Schnittstellenraster)

Verwenden Sie dies, wenn Sie eine unabhängige Kopie einer Schnittstelle wünschen, typischerweise um eine ähnliche Integration zwischen denselben oder anderen Anwendungen zu erstellen.

1. Wählen Sie eine Schnittstelle im Raster aus
2. Klicken Sie auf **Schnittstelle duplizieren**
3. Wählen Sie, ob die Instanzen kopiert werden sollen (**Instanzen kopieren**):
   - **Ohne die Instanzen** übernehmen Sie nur die Schnittstellendefinition, Abschnitte, Verantwortlichen und Metadaten
   - **Mit den Instanzen** übernehmen Sie auch die Instanzen mit allem, was darin eingerichtet ist. Prüfen Sie vor der Bestätigung die Beschreibung der Kopie.
4. Wählen Sie bei Bedarf ein Unternehmen unter **Für ein Unternehmen** (siehe unten). **Nein, Unternehmen beibehalten** ist die Voreinstellung

Die Reihenfolge der Zuordnungsgruppen und Regeln bleibt erhalten. Feldzuordnungen, Bedingungen und Verarbeitungsorte beziehen sich auf die entsprechenden Schritte der Kopie. Für die Auswahl eines Unternehmens benötigen Sie Leserechte für Unternehmen. Wenn sich die Schnittstelle vor der Bestätigung ändert, prüfen Sie die aktualisierten Kopieroptionen.

Eine Kopie mit den Instanzen behält deren Bereitstellungen, Einstellungen, Status, Ausschlüsse und Netzwerkverknüpfungen. Die Kopie ist unabhängig vom Original.

**Für ein Unternehmen**: Verwenden Sie es, wenn dieselben zwei Anwendungen dieselben Daten für ein anderes Unternehmen austauschen, über andere Bereitstellungen. Das Feld bietet die Unternehmen der Quelle und des Ziels an und erscheint, wenn sie welche haben. Die Kopie wird auf das gewählte Unternehmen beschränkt. Jeder kopierte Abschnitt geht, Seite für Seite, auf die Bereitstellung über, die dem Unternehmen in ihrer Umgebung dient: unter denen, die ihm dienen, die mit den wenigsten Unternehmen. Er bleibt auf einer vom gesamten Konzern genutzten Bereitstellung, wenn keine andere dem Unternehmen gezielter dient. Eine Seite, deren Anwendung das Unternehmen nicht nutzt, behält ihre Bereitstellung, ebenso die der Middleware.

Wenn Sie **Instanzen kopieren** aktivieren und ein Unternehmen auswählen, listet **Zu kopierende Instanzen** alle Instanzen der Schnittstelle auf. Anfangs sind alle ausgewählt. Entfernen Sie das Häkchen bei den Instanzen, die Sie auslassen möchten. Vor der Bestätigung zeigt der Dialog die Abschnitte, Instanz für Instanz.

- Die Abschnitte, die auf die Bereitstellungen des Unternehmens kopiert werden, jeweils mit ihren beiden Bereitstellungen
- Die Abschnitte, die nicht kopiert werden, mit Begründung. Auf einer Seite kommen mehrere Bereitstellungen gleichermaßen infrage oder keine Bereitstellung dient dem Unternehmen
- **Keiner ihrer Abschnitte kann kopiert werden: Diese Instanz wird nicht angelegt.**
- **Nicht kopiert (nicht ausgewählt)** nennt die abgewählten Instanzen

**Was kopiert wird**:

| Daten | Kopiert |
|------|--------|
| Schnittstellendefinition (Name, Apps, Routentyp) | Ja |
| Abschnitte (Extraktion / Transformation / Laden / Direkt) | Ja |
| Middleware-Anwendungen | Ja |
| Verantwortliche (Business und IT) | Ja |
| Unternehmen der Beschränkung | Ja |
| Abhängigkeiten | Ja |
| Schlüsselkennungen | Ja |
| Externe URL-Links | Ja |
| Datenhaltung | Ja |
| Spezifikation | Ja, mit ihren Bildern |
| Instanzen und ihre Einstellungen | Optional |
| Zuordnungsgruppen und -regeln | Ja |
| Anhänge | Nein |

Die Kopie erhält eine eigene Referenz. Auf Deutsch endet der Name mit „ - Kopie“. Der Schnittstellencode behält den technischen Zusatz `-copy`. Ein leerer Code bleibt leer.

### Eine Serie erstellen { #creating-a-series }

Wählen Sie in der Kopfzeile einer Schnittstelle **Serie erstellen**, wenn eine Anwendung dieselben Daten an mehrere andere sendet oder von mehreren anderen empfängt. Die geöffnete Schnittstelle dient als Vorlage. Sie benötigen `applications:member`.

Wählen Sie ein Ende eines Datenflusses. Jede neue Anwendung erhält eine eigene Kopie der Schnittstelle. Die übrigen Datenflüsse bleiben unverändert. Geben Sie jeder Kopie einen Namen und wählen Sie die neuen Bereitstellungen aus. Prüfen Sie die Vorschau, bevor Sie die Serie erstellen.

Fragt der Dialog nach den sendenden oder empfangenden Anwendungen, gehen Sie wie bei einer einfachen Serie vor.

1. Wählen Sie unter **Diese Schnittstelle** entweder **Versorgt mehrere Ziele** (die Quelle bleibt gleich, die Ziele wechseln) oder **Empfängt von mehreren Quellen**.
2. Wählen Sie unter **Anwendungen auf der anderen Seite** die Anwendungen aus. Für jede Anwendung erscheint eine Zeile.
3. Treffen Sie für jede Zeile unter **Schnittstelle erstellen oder ergänzen** eine Auswahl. Wählen Sie **Neue Schnittstelle** und geben Sie einen Namen und optional einen Fachcode ein. Sie können auch eine bestehende Schnittstelle mit derselben Route zwischen den beiden Anwendungen wählen. Wählen Sie dann für jede Instanz der Vorlage die Bereitstellung der jeweiligen Anwendung. Die Bereitstellungen aus der Umgebung der Instanz stehen zuerst.
4. Bei einer Route über Middleware nutzt die ganze Serie mit **Gemeinsamen Abschnitt teilen** dieselbe Halbschnittstelle. War der Abschnitt privat, erhalten nur die in der Serie wiederverwendeten Instanzen eine gemeinsame Konfiguration. Ihre Netzwerkverknüpfungen gehen mit über. War der Abschnitt bereits geteilt, bleiben seine privaten Konfigurationen privat.
5. Mit **Prüfen** öffnen Sie die Vorschau. Sie sehen für jede Zeile die erstellte oder ergänzte Schnittstelle, die neuen Instanzen und ihre Abschnitte mit ihren tatsächlichen Umgebungen und möglichen Abweichungen. Die Vorschau zeigt auch, was noch zu ergänzen ist und welche Schnittstellen der gemeinsame Abschnitt betrifft. Bestätigen Sie mit **N Schnittstellen erstellen** oder **Schnittstellen ergänzen**.

Eine neue Schnittstelle übernimmt aus der Vorlage die Route, Middleware, den Schnittstellentyp, die Datenkategorie, den Geschäftszweck, den Geschäftsprozess, die Datenklasse, Felder zu personenbezogenen Daten, Geschäftsobjekte, die wichtigsten Anwendungsfälle und die fachlichen Regeln. Nur der Abschnitt auf der unveränderten Seite behält seine Werte. Die Serie kopiert keine Endpunkte, Transformationen, Datenzuordnungen, Netzwerkverknüpfungen oder Abhängigkeiten. Instanzen mit einer gemeinsamen Konfiguration nutzen deren Endpunkte und Netzwerkverknüpfungen direkt. Eine Serie umfasst höchstens 50 Zeilen, 10 Instanzen pro Zeile und insgesamt 100 Instanzen.

### Versionsmigration (aus der Anwendungsversionierung)

Verwenden Sie dies beim Upgrade einer Anwendung auf eine neue Version, wenn Sie Schnittstellen zur neuen Version migrieren müssen. Siehe [Anwendungen > Versionsverwaltung](applications.md#versionsverwaltung) für Details.

**Wichtige Unterschiede zu Duplizieren**:

| Aspekt | Duplizieren | Versionsmigration |
|--------|-----------|-------------------|
| Zweck | Unabhängige Kopie erstellen | Zu neuer App-Version migrieren |
| App-Referenzen | Unverändert | Auf neue Version aktualisiert |
| Middleware-Referenzen | Unverändert | Aktualisiert, wenn App Middleware ist |
| Abhängigkeiten | Kopiert | Nicht kopiert |
| Instanzen | Optional (Bereitstellungen unverändert, oder die des gewählten Unternehmens) | Optional (Bereitstellungen der neuen App zugeordnet) |
| Lebenszyklus | Erhalten | Auf Vorgeschlagen zurückgesetzt |
| Namenssuffix | „ - Kopie" | „ (new version)" |

---

## Den Assistenten fragen

Fragen Sie Kad, welche Instanzen eine Schnittstelle hat, in welchen Umgebungen sie laufen und welche Bereitstellungen sie Abschnitt für Abschnitt nutzen.

Kad liest auch die Jobs: ihren Namen, ihren Zeitplan, ihren Authentifizierungsmodus und ihre Notizen sowie die Anwendung oder den Server, auf dem sie laufen. Auch den Inhalt der Zuordnungsregeln liest Kad. Fragen Sie zum Beispiel: „Welche Schnittstelle startet den Job Nachtaufträge?“ oder „Welche Regeln von INT-12 haben eine Bedingung?“

Wenn Kad eine Schnittstelle oder ihren Verlauf liest, erhält Kad weder die Quell- und Zieladressen noch die Monitoring-URL. Diese Angaben finden Sie auf dem Reiter **Instanzen**.

[Kad](ai-assistant.md) liest den Typ jeder Schnittstelle und kann Schnittstellen nach Typ finden. Er liest auch ihre Unternehmen, berechnet oder beschränkt. Er kann eine Schnittstelle auf einige Unternehmen beschränken oder die Beschränkung aufheben, als Vorschau, die Sie genehmigen. Entfernt die Änderung Abschnitte aus Instanzen, listet die Vorschau sie auf, und die Genehmigung prüft sie erneut. Eine solche Änderung kann nicht rückgängig gemacht werden: Ändern Sie die Unternehmen erneut mit einer neuen Vorschau.

Kad kann eine Instanz in eine andere Umgebung verschieben und dabei ihre Bereitstellungen beibehalten, die Konfiguration einer Instanz über eine Halbschnittstelle teilen oder eine Serie zum Erstellen oder Ergänzen von Schnittstellen vorbereiten. Prüfen Sie die Vorschau und genehmigen Sie die Änderung. Auch eine Route kann Kad ändern. Geben Sie an, welche Zuordnungsregeln auf einen neuen Abschnitt wechseln und welche entfallen sollen. Prüfen Sie vor der Genehmigung die betroffenen Instanzen, Konfigurationen und Netzwerkverbindungen.

Bitten Sie Kad, den Status einer einzelnen Nutzung zu ändern. Bei mehreren Nutzungen eines Abschnitts bitten Sie Kad um eine Liste der Nutzungen dieser Instanz und geben die gewünschte Nummer an. Prüfen Sie vor der Freigabe die Bereitstellungen und den vorgeschlagenen Status.

---

## Tipps

- **Dokumentieren Sie zuerst den Zweck** der Schnittstelle in der **Spezifikation** auf dem Reiter Übersicht, bevor Sie die Abschnitte und Instanzen einrichten.
- **Verwenden Sie das Seitenpanel von jedem Reiter aus**: Verantwortliche, Kritikalität, PII-Flag und der Rest werden sofort gespeichert, sodass Sie sie aktualisieren können, während Sie Regeln oder Instanzen überprüfen.
- Verwenden Sie **eine Schnittstelle für mehrere Umgebungen** und richten Sie je eine Instanz pro Umgebung ein. Legen Sie weitere Instanzen an, wenn Standorte oder Unternehmen eigene Bereitstellungen nutzen.
- **Teilen Sie, was gemeinsam ist**: Dient ein Job mehreren Schnittstellen, wählen Sie unter **Instanzen** die Option **Verarbeitung wiederverwenden**. Beim Erstellen einer Serie erhalten mit **Gemeinsamen Abschnitt teilen** alle Schnittstellen dieselbe Halbschnittstelle.
- **Gruppieren Sie Ihre Zuordnungsregeln** bei umfangreichen Schnittstellen nach Themen wie Kopfzeile, Positionen und Fußzeile. Das erleichtert die Prüfung und die Analyse der Auswirkungen.
- **Halten Sie Middleware explizit**: Wenn Daten durch Middleware fließen, setzen Sie den Routentyp im Reiter Fluss auf **Über Middleware** und wählen Sie die Middleware-Anwendungen aus. Die Schnittstellenkarte rendert dann den echten Datenpfad.
- Für **ähnliche Schnittstellen** kopieren Sie mit **Schnittstelle duplizieren** die Einstellungen einer bestehenden Schnittstelle und passen anschließend die Unterschiede an. Bei einem Sender und mehreren Empfängern wählen Sie **Serie erstellen**.
- **Verknüpfen Sie jede Quelle und jedes Ziel** unter **Instanzen** mit ihrer Netzwerkverbindung. So können Sie den gesamten Pfad von der fachlichen Schnittstelle bis zur Netzwerkverbindung verfolgen.
