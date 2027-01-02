# Schnittstellen

Schnittstellen dokumentieren die logischen Datenflüsse zwischen Ihren Anwendungen. Jede Schnittstelle beschreibt, welche Daten die Anwendungen zu welchem Zweck austauschen, unabhängig von der technischen Umsetzung. Im Arbeitsbereich beschreiben Sie die Schnittstelle, zeichnen ihre Flüsse und dokumentieren über die Instanzen, wie sie in jeder Umgebung laufen. Außerdem legen Sie die Nachrichten und die Zuordnung ihrer Felder fest und verknüpfen zugehörige Schnittstellen, Dokumente und Anhänge.

## Erste Schritte

Navigieren Sie zu **IT-Landschaft > Schnittstellen**, um Ihr Integrationsverzeichnis zu sehen. Klicken Sie auf **Schnittstelle hinzufügen**, um einen neuen Eintrag zu erstellen, oder öffnen Sie einen vorhandenen, um ihn zu bearbeiten.

**Schnittstelle hinzufügen** öffnet die Seite der Schnittstelle im Reiter **Fluss**, wo ihre Pflichtfelder stehen:

- Der Titel: ein beschreibender Name für die Integration
- **Quellanwendung** und **Zielanwendung**, im Reiter **Fluss**

Sie können sie in beliebiger Reihenfolge ausfüllen. Nichts wird gespeichert, solange nicht alle drei ausgefüllt sind. Sobald sie es sind, erstellt Kadratis die Schnittstelle mit allem, was der Entwurf enthält, und vergibt ihre Referenz (`INT-4`). Die Seite wechselt zur Schnittstelle, und **Instanzen**, **Datenzuordnung**, **Beziehungen** und **Verlauf** öffnen sich.

Legen Sie den **Routentyp** frühzeitig fest. Er bestimmt, welche Flüsse automatisch entstehen und was die Reiter **Fluss** und **Instanzen** anzeigen.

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
- **Muster** und **Format** zeigen die Werte, die ihre Instanzen in allen Flüssen verwenden. Sie bleiben leer, solange niemand einen Wert gewählt hat. Bewegen Sie den Mauszeiger über die Zelle, um die vollständige Liste zu sehen.
- **Unternehmen**: Die Unternehmen, für die ihre Instanzen laufen, über alle Umgebungen hinweg. **Gesamter Konzern** ersetzt eine Liste, die alle verwendeten Unternehmen nennen würde. Eine Schnittstelle ohne genutzte Instanz zeigt die Unternehmen, denen sie dienen könnte (siehe [Unternehmen einer Schnittstelle](#companies-of-an-interface))
- **Lebenszyklus**: Aktueller Status
- **Kritikalität**: Geschäftliche Bedeutung
- **Erstellt am**: Wann der Datensatz erstellt wurde

**Zusätzliche Spalten** (über die Spaltenauswahl):

- **Geschäftsprozess**: Verknüpfter Geschäftsprozess. Ohne Leserecht auf Geschäftsprozesse zeigt eine Schnittstelle mit Geschäftsprozess **Wert, den Sie nicht anzeigen können**, und die Spalte hat weder Filter noch Sortierung
- **Schnittstellencode**: Ihr eigener Kurzcode, sofern festgelegt
- **Schnittstellentyp**: Ihre eigene Einteilung der Schnittstelle
- **Datenkategorie**: Datentyp, der übertragen wird
- **Enthält PII**: Ob die Schnittstelle personenbezogene Daten verarbeitet
- **Beschränkt auf**: Die Unternehmen, auf die die Schnittstelle beschränkt ist, falls sie es ist
- **Unternehmen außerhalb der Anwendungen**: **Ja**, wenn die Beschränkung ein Unternehmen keiner der beiden Anwendungen nennt
- **Umgebungsabdeckung** zeigt die Anzahl der Umgebungen, in denen die Schnittstelle eine Instanz hat
- **Flüsse** zeigt die Anzahl der in ihren Instanzen konfigurierten Flüsse
- **Instanzen** zeigt die Anzahl ihrer Instanzen

Die Punkte unter **Umgebungen** und die drei Zählwerte folgen den Filtern **Umgebung** und **Bereitstellungen** oberhalb der Tabelle. Bewegen Sie den Mauszeiger über die Überschrift einer Zählspalte, um Details zu sehen. Klicken Sie zum Sortieren darauf.

**Filterung**:

- Schnellsuche nach Name, Referenz, Schnittstellencode, Geschäftszweck, Anwendung, Middleware, Job oder Nachricht
- Spaltenfilter auf den Textspalten
- Wählen Sie unter **Middleware** eine oder mehrere Anwendungen aus. Jede Schnittstelle, die mindestens eine davon nutzt, erscheint einmal. Die Referenz (`APP-7`) unterscheidet gleichnamige Anwendungen. Mit **Ohne Middleware** finden Sie Schnittstellen ohne zugewiesene Middleware. Kombinieren Sie diesen Filter mit **Routentyp**, um die Ergebnisse einzugrenzen.
- Wählen Sie unter **Muster** oder **Format** einen oder mehrere Werte aus. Ein Treffer pro Spalte genügt. Die Kombination aus REST und XML findet auch Schnittstellen, die beides auf unterschiedlichen Flüssen verwenden. Jede Schnittstelle erscheint nur einmal.
- **Unternehmen** und **Beschränkt auf** filtern nach Unternehmen. **Keine** findet die Schnittstellen ohne Unternehmen
- **Unternehmen außerhalb der Anwendungen** filtert auf **Ja**, um die zu prüfenden Beschränkungen zu finden
- **Lebenszyklus**, **Kritikalität**, **Geschäftsprozess**, **Schnittstellentyp**, **Datenkategorie** und **Enthält PII** verwenden Kontrollkästchen-Filter, sodass Sie mehrere Werte auf einmal wählen können. Die Filter **Kritikalität**, **Schnittstellentyp** und **Datenkategorie** bieten außerdem **(Leer)** für Schnittstellen ohne Wert

Zwei Filter oberhalb der Tabelle beziehen sich auf die [Instanzen](#instances) der Schnittstellen. Das Kreuz setzt sie zurück.

- **Umgebung** filtert nach der Umgebung der Instanz (Standard **Alle**)
- **Bereitstellungen** filtert danach, wo die Bereitstellungen der Instanz liegen (Standard **Alle**)
    - **Mindestens eine außerhalb der Umgebung der Instanz** findet zum Beispiel eine QA-Instanz, die Daten aus einer Produktionsquelle liest
    - **Fluss zwischen zwei Umgebungen** findet eine Instanz mit einem Fluss, der von einer Umgebung in eine andere führt
    - **Mindestens eine in Prod**, ebenso für jede andere Umgebung, findet die Instanzen, die dort eine Bereitstellung nutzen

Beide Filter müssen auf dieselbe Instanz zutreffen. Um Tests mit Produktionssystemen zu finden, wählen Sie unter **Umgebung** den Wert **QA** und unter **Bereitstellungen** den Wert **Mindestens eine in Prod**. Eine Schnittstelle mit einer eigenen Produktionsinstanz erscheint nur, wenn auch ihre QA-Instanz die Produktion nutzt. Die [Schnittstellenkarte](interface-map.md) bietet dieselben Filter.

**Sortierung**:

- **Kritikalität** sortiert nach Schweregrad, in der Reihenfolge der Stufen unter [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Schnittstellen ohne Wert stehen am Ende

**Aktionen**:

- **Schnittstelle hinzufügen**: Eine neue Schnittstelle erstellen (erfordert `applications:member`)
- **Schnittstelle duplizieren**: Eine Kopie einer ausgewählten Schnittstelle erstellen (erfordert `applications:member`). Wählen Sie genau eine Zeile aus, um diese Aktion zu aktivieren. Ein Dialog ermöglicht es Ihnen zu wählen, ob die Instanzen kopiert werden sollen und ob die Kopie für ein Unternehmen erstellt wird. Siehe [Schnittstellen kopieren](#schnittstellen-kopieren) unten.
- Mit **Löschen** entfernen Sie die ausgewählten Schnittstellen (`applications:admin`). Vor der Bestätigung zeigt das Fenster, welche Schnittstellen wegen ihrer Instanzen erhalten bleiben. Aktivieren Sie **Auch die Instanzen löschen**, um auch diese Schnittstellen samt ihren Instanzen zu löschen. Die Verbindungen bleiben erhalten. Anschließend zeigt eine Meldung, welche Schnittstellen gelöscht wurden und welche aus welchem Grund erhalten bleiben.
- Über **Importieren** und **Exportieren** lesen und schreiben Sie die [Schnittstellendatei](#the-interface-file)

---

## Die Schnittstellendatei { #the-interface-file }

Die Schnittstellendatei ist eine CSV-Datei oder eine Excel-Arbeitsmappe mit einem Tabellenblatt. Jede Zeile beschreibt eine Schnittstelle, einen Fluss (`leg`), eine Instanz, einen Job, einen in einer Instanz konfigurierten Fluss oder eine Verknüpfung mit einer Netzwerkverbindung. Die Spalte `row_type` gibt den Typ an. Die Spaltennamen bleiben in allen Sprachen englisch. Für Werte aus den Listen in den Einstellungen verwendet die Datei Codes. Bei einer Schnittstelle sind `interface_type` und `data_category` optional.

Jeder Job hat genau eine Zeile (`job`), unabhängig davon, wie viele Flüsse ihn nutzen. Sie enthält seinen Namen, seinen Ort (`runs_on`) und seine Einstellungen. In der Zeile eines in einer Instanz konfigurierten Flusses (`usage`) nennt die Spalte `jobs` dessen Jobs in ihrer Reihenfolge: Tragen Sie die `ref` ihrer Zeilen ein, getrennt durch `|`. Die Verknüpfungen zwischen Jobs und Nachrichten stehen nicht in der Datei. Ein Import behält die vorhandenen bei.

Mit der Stufe Leser für Anwendungen laden Sie über **Exportieren** die Ergebnisse als CSV- oder Excel-Datei herunter. Der Export berücksichtigt die Suche, die Spaltenfilter, **Umgebung** und **Bereitstellungen**. Er enthält die Flüsse und die Instanzen mit ihren Jobs. Für Netzwerkverknüpfungen und die Server, auf denen Jobs laufen, benötigen Sie Leserechte für die Infrastruktur. Ein Hinweis informiert Sie, wenn diese Angaben fehlen.

Einfache Schnittstellen behalten das bisherige Dateiformat. Wenn eine Instanz zum Beispiel denselben Fluss mehrmals nutzt, fügt Kadratis Zeilen für die Verbindungen zwischen den Schritten hinzu. Die Spalte `file_version` enthält dann den Wert 2. Sie können diese Datei im selben Arbeitsbereich prüfen. Lassen Sie alle Zeilen, Spalten und Referenzen auf einem Blatt. Im erweiterten Editor können Sie den Status einer Nutzung, die Einstellungen eines Jobs, die Jobs einer Nutzung oder die Auswahl eines vorhandenen Eingangs ändern. Prüfen Sie vor dem Laden den Bericht. Kadratis berechnet den Instanzstatus aus den Nutzungen.

Um den gesamten Arbeitsbereich mit den Feldzuordnungen zu übertragen, bitten Sie Ihre Administration um einen Mandantentransfer einschließlich des Verlaufs.

Mit der Stufe Mitglied für Anwendungen klicken Sie auf **Importieren** und wählen eine Datei aus oder ziehen sie in das Fenster **Schnittstellendatei importieren**. Enthält die Datei Netzwerkverknüpfungen oder Server, auf denen Jobs laufen, benötigen Sie auch Leserechte für die Infrastruktur.

1. Prüfen Sie den Bericht. Er listet die anzulegenden oder zu aktualisierenden Datensätze auf und erklärt, warum Zeilen abgelehnt wurden. Unter **Zu bestätigen** sehen Sie Zeilen, die eine Bereitstellung außerhalb der Umgebung ihrer Instanz nutzen, Jobs, deren Einstellungen oder Nachrichtenverknüpfungen gelöscht würden, und die anderen Schnittstellen, die von einem geänderten Job betroffen sind.
2. Klicken Sie auf **Laden** oder bei Änderungen, die Sie bestätigen müssen, auf **Bestätigen und laden**.

Sie können bis zu 100 Schnittstellen pro Datei importieren. Schon eine abgelehnte Zeile verhindert den gesamten Import. Beim erneuten Laden derselben Daten entstehen keine Duplikate. Datensätze, die in der Datei fehlen, bleiben erhalten. Ändern sich die Daten nach der Prüfung, prüfen Sie vor dem erneuten Laden den aktualisierten Bericht. Eine Datei, die exportiert wurde, bevor Jobs eigene Zeilen hatten, wird abgelehnt: Exportieren Sie die Schnittstellen erneut.

Der Importdialog bietet zwei Dateien für den Einstieg. **Vorlage herunterladen** liefert nur die Spalten. **Beispiel herunterladen** liefert eine Excel-Arbeitsmappe mit einer vollständigen Schnittstelle: zwei Flüsse über Middleware, eine Instanz für jedes der beiden Unternehmen und ein Job, den sie teilen. Das Blatt **Hinweise** sagt, was jede Spalte aufnimmt und in welchen Zeilentypen. Die Referenzen, etwa `APP-11`, sind die der Beispieldaten von Fromage & Co: Ersetzen Sie sie durch Ihre eigenen. Sie können auch einige Ihrer eigenen Schnittstellen exportieren.

---

## Der Schnittstellen-Arbeitsbereich

Klicken Sie auf eine Zeile, um den Arbeitsbereich zu öffnen. Den Namen bearbeiten Sie in der Kopfzeile, die Schnittstelleneigenschaften im rechten Seitenpanel. Drei der sechs Reiter beschreiben den Austausch, von der Idee bis zum Detail:

- **Fluss** zeichnet die logischen Flüsse: die Eingänge, die Ausgänge und das, was die Daten dazwischen befördert
- **Instanzen** dokumentiert, wie diese Flüsse in jeder Umgebung laufen: Bereitstellungen, Jobs und Netzwerkverbindungen
- **Datenzuordnung** legt die übermittelten Nachrichten und ihre Felder fest

**Übersicht** enthält die Spezifikation, **Beziehungen** die Verknüpfungen mit anderen Datensätzen und **Verlauf** die [Änderungen am Datensatz](record-history.md).

Für **nicht mehr angebotene Werte** gilt folgende Regel. Schnittstellentyp, Datenkategorie, Lebenszyklus, Kritikalität, Datenklasse, der Status einer Instanz sowie Auslösertyp, Muster, Ausgabeformat und Authentifizierungsmodus eines Jobs bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Schnittstellen, Instanzen und Jobs, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere können ihn nicht übernehmen, weder auf dieser Seite noch über Kad.

In der Kopfzeile finden Sie **In Karte anzeigen** und **Löschen** (Papierkorbsymbol mit Tooltip, `applications:admin`). Vor der Bestätigung führt Kadratis dieselbe Prüfung durch wie bei **Löschen** in der Liste. Ein Hinweis erklärt, dass sich das Löschen nicht rückgängig machen lässt. Hat die Schnittstelle Instanzen, weist das Fenster darauf hin. Aktivieren Sie **Auch die Instanzen löschen**, um die Schnittstelle mit ihren Instanzen zu löschen. Die Verbindungen bleiben erhalten. Danach öffnet sich wieder die Liste.

### Schnittstelleneigenschaften (Seitenpanel)

Das Seitenpanel bleibt in jedem Reiter sichtbar. Klicken Sie auf seinen Reiter **Eigenschaften**, um es ein- oder auszuklappen. Ziehen Sie seinen linken Rand, um es zu verbreitern; ein Doppelklick auf diesen Rand stellt die übliche Breite wieder her, und Ihr Browser merkt sich die gewählte Breite. Es enthält drei Feldgruppen:

**Identifikation**:

- **Referenz**: Von Kadratis vergeben, schreibgeschützt
- **Schnittstellencode**: Ihr eigener Kurzcode
- **Unternehmen**: Die Unternehmen, denen die Schnittstelle dient. Siehe [Unternehmen einer Schnittstelle](#companies-of-an-interface)
- **Geschäftsprozess**: Verknüpfung mit einem Geschäftsprozess aus den Stammdaten. Die Auswahl erfordert das Leserecht auf Geschäftsprozesse: Ohne dieses zeigt das Feld **Wert, den Sie nicht anzeigen können**, wenn ein Geschäftsprozess gesetzt ist, und beim Speichern der Schnittstelle bleibt er erhalten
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

Zum Beispiel dient SAP, genutzt von A, B und C, das an Salesforce, genutzt von A und B, sendet, A und B. Eine Anwendung von A, die an eine Anwendung von B sendet, dient A und B. Die Unternehmen folgen den Änderungen der beiden Anwendungen. Im Feld **Unternehmen** ist dann **Automatisch** angehakt, gefolgt von diesen Unternehmen. Es ist standardmäßig angehakt. Wird allen im Arbeitsbereich verwendeten Unternehmen gedient, zeigen die Seiten **Gesamter Konzern**, statt sie aufzuzählen. Laufen ihre Instanzen für andere Unternehmen als diese, nennt ein Informationssymbol neben dem Feld diese Unternehmen: Liste und Karte zeigen sie.

**Eine Schnittstelle beschränken**: Wenn dieselben beiden Anwendungen für jedes Unternehmen andere Daten austauschen, legen Sie eine Schnittstelle pro Unternehmen an und haken Sie ihre Unternehmen im Feld **Unternehmen** an. Ein angehaktes Unternehmen entfernt den Haken bei **Automatisch** und beschränkt die Schnittstelle auf die angehakten Unternehmen. Das Feld bietet nur die Unternehmen der Quell- und Zielanwendungen an. Haken Sie **Automatisch** wieder an oder entfernen Sie den Haken beim letzten Unternehmen, um zu den berechneten Unternehmen zurückzukehren. Das Ändern einer Quelle oder eines Ziels wird abgelehnt, wenn die Beschränkung ein Unternehmen nennt, das dann zu keiner Quell- oder Zielanwendung mehr gehören würde.

Wenn die Daten gleich sind und sich nur die Bereitstellungen je nach Unternehmen unterscheiden, verwenden Sie eine einzige Schnittstelle mit einer [Instanz](#instances) pro Unternehmen.

Ein Unternehmen der Beschränkung, das zu keiner Quell- oder Zielanwendung mehr gehört, trägt ein Warnsymbol. Entfernen Sie das Häkchen, um es zu entfernen. Der Filter **Unternehmen außerhalb der Anwendungen** der Liste findet diese Schnittstellen.

Wird ein Unternehmen aus einer Anwendung entfernt, verlieren die darauf beschränkten Schnittstellen es oder werden gelöscht, wenn es ihr einziges Unternehmen war. Die Seite der Anwendung listet sie auf, bevor etwas gespeichert wird. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

**Unternehmen und Instanzen**: Jeder Fluss einer Instanz verbindet Bereitstellungen, die einem Unternehmen dieser Instanz dienen. Maßgeblich sind die Unternehmen, auf die die Instanz beschränkt ist, andernfalls alle Unternehmen der Schnittstelle (siehe [Instanzen](#instances)). Ändern Sie die Unternehmen der Schnittstelle, kann es vorkommen, dass eine Bereitstellung keinem dieser Unternehmen mehr dient. Dann wird der Fluss aus seiner Instanz entfernt. Entfällt ein Unternehmen, auf das eine Instanz beschränkt war, wird es aus deren Beschränkung entfernt. Vor dem Speichern zeigt ein Fenster die betroffenen Instanzen, die Flüsse ohne Instanz und die Verbindungen, die ihre Schnittstelle verlieren. Würde die Beschränkung einer Instanz kein Unternehmen mehr umfassen, lehnt Kadratis die Änderung ab. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

---

### Übersicht

Der Reiter Übersicht enthält die **Spezifikation**, ein verwaltetes Rich-Text-Dokument, in dem Sie die Schnittstelle End-to-End beschreiben: geschäftlicher Kontext, Umfang, Vertrag, Beispiele. Es ist das primäre narrative Dokument für die Schnittstelle.

Beschreiben Sie in der **Spezifikation** den Zweck und Umfang der Schnittstelle und fassen Sie den Ablauf zusammen. Für Zuordnungsregeln und technische Flüsse stehen eigene Reiter zur Verfügung.

---

### Fluss { #flow }

Wählen Sie beim Anlegen die Quell- und die Zielanwendung sowie die Route. Wählen Sie bei einer Route über Middleware die Anwendungen aus, die die Daten weiterleiten. Die Liste enthält Anwendungen, die als ETL oder Middleware gekennzeichnet sind.

Folgen Sie nach dem Speichern der Linie von links nach rechts. Zeigen Sie mit der Maus auf einen Ausgang oder setzen Sie den Tastaturfokus darauf. Die zugehörigen Eingänge werden hervorgehoben. Eine Middleware kann Daten unverändert weiterleiten.

Direkte Flüsse werden gruppiert. Jede Anwendung erscheint auf jeder Seite einmal, mit einem Feld **Direkt** zwischen den Quellen und den Zielen, die sie versorgen. Sendet SAP Daten an Schulung, Ausweise und Abwesenheiten, zeigt das Diagramm einen Eingang und drei Ausgänge. Ziele teilen sich ein Feld nur, wenn dieselben Quellen sie versorgen. Teilen sich Flüsse mit unterschiedlichen Bezeichnungen eine Karte, zeigt diese ihre Bezeichnungen an, ebenso die Auswahl **Fluss**.

Die Quelle, das Feld und das Ziel öffnen dasselbe Fenster. Enthält das Feld mehrere Flüsse, wählen Sie oben im Fenster unter **Fluss** den gewünschten aus.

Im Fenster eines bestehenden Eingangs, Ausgangs, einer Middleware oder eines direkten Flusses speichert sich jedes Feld selbst: eine Auswahl sofort, ein Text beim Verlassen des Feldes. Das Fenster bleibt offen, bis Sie auf **Schließen** klicken. Entfernt eine Änderung auch Einstellungen von Instanzen oder betrifft sie Zuordnungsregeln, fragt Kadratis zuerst nach einer Bestätigung. **Zurück** stellt die Felder wieder her.

Um eine Quelle hinzuzufügen, klicken Sie neben **Eingänge** auf **+**. Um ein Ziel hinzuzufügen, klicken Sie neben **Ausgänge** auf **+**. Wenn Sie etwas hinzufügen oder zwischen **Direkt** und **Über Middleware** wechseln, klicken Sie auf **Speichern**, um Ihre Auswahl zu übernehmen.

- Bei **Direkt** fragt das **+** der Ausgänge nach der Zielanwendung und einer oder mehreren Quellanwendungen. Das **+** der Eingänge fragt nach der Quellanwendung und einer oder mehreren Zielanwendungen. Hat die Schnittstelle nur eine Quelle oder nur ein Ziel, schlägt Kadratis diese Anwendung vor. Jedes Anwendungspaar erhält einen eigenen Fluss. Bei einem direkten Fluss liest eine Zuordnungsregel die Felder einer einzigen Quelle. Um Felder mehrerer Quellen in einer Regel zu kombinieren, nutzen Sie eine Middleware.
- Bei **Über Middleware** führt ein neuer Eingang von der Quelle zur Middleware und ein neuer Ausgang von der Middleware zum Ziel. Hat die Schnittstelle hinter der Middleware bereits einen Ausgang, öffnet sich ein neuer Eingang auf **Über Middleware** und versorgt alle Ausgänge. Ein neuer Ausgang übernimmt alle Eingänge seiner Middleware. Deaktivieren Sie, was nicht zutrifft.

Wählen Sie unter **Fluss** die Middleware aus. Nutzt die Schnittstelle bereits eine einzige Middleware, wählt Kadratis sie vorab aus. Wählen Sie unter **Instanzen** eine ihrer Bereitstellungen aus. Bei einem bestehenden Fluss bedeutet **Je nach Instanz**, dass jede Instanz eine andere Middleware nutzen kann.

Öffnen Sie einen Eingang, um seine Ausgänge auszuwählen, oder einen Ausgang, um seine Eingänge auszuwählen. Um eine Verbindung zu entfernen, die eine aktive Regel benötigt, bearbeiten Sie zuerst die Regel unter **Datenzuordnung**.

Sie können bei einem Eingang, einem Ausgang oder im Feld der Middleware **Direkt** wählen, wenn ein einziger Eingang den Ausgang versorgt. Versorgt ein Eingang mehrere Ausgänge, wählen Sie den gewünschten Ausgang aus. Der Eingang verlässt den Fluss, außer er versorgt einen anderen Ausgang. Kadratis fragt nur dann nach einer Bestätigung, wenn Instanzen auf diesem Fluss bereits eine Konfiguration haben: Sie richten sie danach neu ein.

Um einen Eingang, einen Ausgang oder einen direkten Fluss zu entfernen, öffnen Sie das Element und klicken Sie auf **Entfernen**. Vor der Bestätigung zeigt das Fenster die Konfigurationen, Netzwerkverknüpfungen und leeren Instanzen, die mit entfallen, die Nachrichten ohne Ziel und die Zuordnungsregeln, die den entfernten Eingang lesen. Die Nachrichten und ihre Regeln bleiben unter **Datenzuordnung** erhalten. Wählen Sie in den genannten Regeln den Eingang neu aus: Bis dahin zeigt das Feld **Zu klären**. Enthält ein Feld im Diagramm mehrere direkte Flüsse, wird nur der unter **Fluss** gewählte entfernt. Beim letzten Eingang und beim letzten Ausgang fehlt die Schaltfläche **Entfernen**: Löschen Sie stattdessen die Schnittstelle.

Öffnen Sie die Middleware oder den direkten Fluss, um die Nachrichten für dieses Ziel zu sehen. Wählen Sie **Nachricht erstellen**, geben Sie einen Namen ein und klicken Sie auf **Erstellen und verknüpfen**. Mit **Nachricht verknüpfen** fügen Sie eine vorhandene Nachricht hinzu. Mit **Verknüpfung aufheben** bleiben die Nachricht und ihre Regeln unter **Datenzuordnung** erhalten. **Zuordnung anzeigen** öffnet die gewählte Nachricht. Im Diagramm zeigt ein Nachrichtensymbol im mittleren Feld, dass Nachrichten verknüpft sind. Zeigen Sie darauf, um sie aufzulisten, oder klicken Sie darauf, um die erste unter **Datenzuordnung** zu öffnen.

#### Die Route ändern { #changing-the-route }

Um eine einzelne Lieferung zu ändern, öffnen Sie deren Ziel. Wählen Sie **Direkt** oder eine Middleware und prüfen Sie die Eingänge für dieses Ziel. Eine Änderung der Route zur Schulung erhält zum Beispiel die Lieferungen für Ausweise und Abwesenheiten. Prüfen Sie vor der Bestätigung die betroffenen Regeln und Bereitstellungen.

Wenn Sie den Routentyp, die Quelle, das Ziel oder die Middleware ändern, kann sich eine Vorschau öffnen. Kadratis verlangt eine Bestätigung, wenn eine Instanz oder die Konfiguration eines Flusses entfällt oder eine Zuordnungsregel für einen entfallenden Fluss betroffen ist. Die Vorschau zeigt folgende Angaben.

- Die Instanzen und Konfigurationen, die entfernt werden, oder den Hinweis **Nichts wird entfernt. Die Instanzen und ihre Konfigurationen bleiben erhalten.**
- Die Netzwerkverbindungen, die danach mit keiner Schnittstelle mehr verknüpft sind
- Die Flüsse, die durch Flüsse der neuen Route ersetzt werden, mit Auslösertyp, Muster, Format und Jobname
- Die Zuordnungsregeln, die auf einen entfallenden Fluss beschränkt sind. Wählen Sie für jede Regel einen Fluss der neuen Route oder **Regel entfernen**. Mit **Für jede Regel ohne Auswahl** und **Anwenden** treffen Sie dieselbe Wahl für alle übrigen Regeln
- Hindernisse für die Änderung, etwa eine Bereitstellung, die nicht zur neuen Anwendung gehört

Bei einer Vorschau speichert Kadratis erst nach Ihrer Bestätigung. Änderungen ohne Vorschau werden sofort gespeichert. Wenn Sie ohne Bestätigung zurückgehen, bleibt die Schnittstelle unverändert.

---

<a id="umgebungen"></a>

### Instanzen { #instances }

Eine Instanz ist eine Art, wie die Schnittstelle läuft: in einer Umgebung, mit ihren Bereitstellungen und Jobs. Jede Instanz hat ein eigenes Diagramm. Klicken Sie zum Ein- oder Ausklappen auf ihren Namen. Ein Link aus der [Schnittstellenkarte](interface-map.md) führt zur zugehörigen Instanz. Die Überschrift zeigt ihre Umgebung. Eine QA-Instanz kann eine Bereitstellung aus der Produktion lesen.

Öffnen Sie die gewünschte Quelle oder das gewünschte Ziel. Bei einem direkten Fluss öffnen die Quelle, das Feld und das Ziel dasselbe Fenster. Es enthält die Bereitstellungen, den Status, die [Jobs](#jobs) und die Netzwerkverbindungen dieses Flusses in dieser Instanz.

Im Fenster eines bestehenden Flusses speichert sich jedes Feld selbst, wie unter [Fluss](#flow). Sie schließen es mit **Schließen**. Eine Änderung mit weiter reichenden Folgen, zum Beispiel die Wahl einer Bereitstellung aus einer anderen Umgebung, verlangt zuerst eine Bestätigung.

**Zu ergänzen** kennzeichnet einen fehlenden Fluss. Öffnen Sie ihn und wählen Sie die Bereitstellungen aus. Benötigt diese Instanz den Fluss nicht, wählen Sie **Für diese Instanz ausschließen**. Flüsse **Außerhalb des Umfangs** haben keinen Einfluss auf den Status oder die abgedeckten Unternehmen.

##### Quellen und Ziele { #sources-and-destinations }

Eine Instanz kann mehrere Bereitstellungen derselben Anwendung nutzen, zum Beispiel die beiden Produktionsbereitstellungen eines Werkssystems. Klicken Sie neben **Eingänge** (**Quelle hinzufügen**) oder **Ausgänge** (**Ziel hinzufügen**) auf **+**. Wählen Sie dann die Bereitstellung, ihren Status und, falls bekannt, ihren Job. Kadratis verbindet sie mit allen Flüssen, die ihre Anwendung in dieser Instanz bereits hat. Das **+** ist sichtbar, solange in der Umgebung der Instanz noch eine Bereitstellung frei ist.

Über eine Middleware liest ein Ziel alle Bereitstellungen jeder seiner Quellen: **Eingang von** zeigt **Alle Bereitstellungen**. Wählen Sie eine oder mehrere Bereitstellungen, um nur diese zu lesen.

##### Jobs { #jobs }

Ein Job besteht aus einem Namen und dem Ort, an dem er läuft: einer Bereitstellung oder einem Server. Er hat eigene technische Einstellungen, und mehrere Flüsse und Schnittstellen können ihn gemeinsam nutzen. Ein Job ist optional.

Geben Sie den **Jobnamen** ein und unter **Ausgeführt auf** die Anwendung oder den Server, auf dem der Job läuft. Während Sie den Namen eingeben, schlägt Kadratis die vorhandenen Jobs vor, jeweils mit ihrem Ort und den Schnittstellen, die sie verwenden. Die Jobs, die mit den Bereitstellungen des Feldes verknüpft sind, stehen zuerst, unter einer eigenen Überschrift. Geben Sie einen Namen, einen Ort oder die Referenz einer Schnittstelle (`INT-33`) ein, um einen Job zu finden. Wählen Sie einen aus, um ihn mit seinen Einstellungen zu verknüpfen. Geben Sie Namen und Ort eines vorhandenen Jobs ein, verknüpft Kadratis diesen Job. Ein Name ohne Ort legt einen neuen Job an, sofern Sie keinen aus der Liste auswählen.

**Job hinzufügen** fügt in jedem Fenster einen weiteren hinzu. Die Jobs laufen nacheinander in der angezeigten Reihenfolge.

- **Quelle oder Ziel**: Ein hier hinzugefügter Job gehört zu diesem Fluss. Ein neuer Job erhält bei einer Quelle die Rolle **Extraktion** und bei einem Ziel die Rolle **Laden**. Hinter einer Middleware zeigt das Fenster auch die Jobs der Middleware, die auf dieser Bereitstellung laufen.
- **Direkt**: Geben Sie die Jobs einmal für alle Flüsse des Feldes ein. Jeder Fluss behält seine eigenen Bereitstellungen, seinen Status, seine Nachrichten und Netzwerkverbindungen. Flüsse ohne gemeinsamen Job werden getrennt dargestellt, jeweils mit eigener Quelle und eigenen Zielen. Flüsse ganz ohne Job bleiben mit den anderen gruppiert, solange das Feld nicht aufgeteilt wird.
- **Middleware**: Ein einziges Feld zeigt die Middleware und die Ziele, die sie versorgt. Ihr Fenster listet die Jobs auf, die sie ausführt, sowie die Jobs ihrer Quellen und Ziele, die nicht auf deren eigener Bereitstellung laufen. **Ausgeführt auf** bietet zuerst die Middleware, die Quellen, die sie versorgen, und die Ziele, die sie versorgt. Beschreiben Sie die Berechnung unter **Datenzuordnung**.

Versorgt ein Feld mehrere Ziele, legt **Gilt für** fest, ob die Jobs für alle gelten oder **Nur dieser Fluss**. Die Auswahl ist verfügbar, sobald ein Job eingegeben ist. Ein Fluss ohne Job zeigt einen leeren Namen, auch wenn die anderen Flüsse seines Feldes einen haben. Um ein Ziel abzutrennen, öffnen Sie es, wählen **Nur dieser Fluss** und geben einen anderen Job ein: Die anderen Flüsse behalten ihren.

In diesen Fenstern können Sie den Namen oder den Ort eines Jobs ändern. Verwendet eine andere Schnittstelle den Job, erhält die geöffnete Schnittstelle einen eigenen Job mit denselben Einstellungen und Nachrichtenverknüpfungen, und die anderen Schnittstellen behalten ihren. Andernfalls ändert sich der Job selbst. Um einen Job für alle seine Schnittstellen umzubenennen, nutzen Sie [sein Fenster](#job-window).

Das Kreuz entfernt einen Job aus dem Fluss. Kadratis verlangt beim Entfernen oder Ersetzen eine Bestätigung, wenn Einstellungen oder Nachrichtenverknüpfungen verloren gingen. Ein Job, den kein Fluss mehr verwendet, wird gelöscht.

Ein kleines Terminalsymbol kennzeichnet die Anwendung oder die Middleware, auf der Jobs laufen. Läuft ein direkter Job außerhalb der dargestellten Anwendungen oder ist sein Ort nicht angegeben, steht das Symbol im mittleren Feld. Zeigen Sie darauf, um die Jobnamen zu sehen, und den Ort, wenn er außerhalb des Diagramms liegt. Klicken Sie darauf, um das Fenster mit den Jobs zu öffnen.

Zwei Instanzen derselben Umgebung können dieselben Bereitstellungen für dieselben Unternehmen verwenden, solange etwas sie unterscheidet, meist der Job. Würde eine Änderung sie zu Duplikaten machen, etwa das Entfernen eines Jobs, lehnt Kadratis sie ab und nennt beide Instanzen. Geben Sie einer davon einen anderen Job oder löschen Sie eine.

##### Das Fenster eines Jobs { #job-window }

Der Pfeil am Ende eines Jobs öffnet sein Fenster. Unter dem Titel nennt **Verwendet von** die Schnittstellen, die den Job verwenden. Jedes Feld speichert sich selbst und gilt für alle diese Schnittstellen.

- **Jobname** und **Ausgeführt auf**: Ein Name und ein Ort, die bereits ein anderer Job hat, werden abgelehnt
- **Rolle**: **Extraktion**, **Transformation**, **Laden**, eine oder mehrere
- **Auslösertyp**, **Auslöserdetails**, **Muster** und **Ausgabeformat**. Der erste Job eines Flusses übernimmt dessen Auslösertyp, Muster und Format, sofern vorhanden
- **Authentifizierungsmodus** und **Monitoring-URL**
- **Quelladressen** und **Zieladressen**: eine Adresse pro Zeile
- **Notizen**

**Nachrichten in INT-4** listet die Nachrichten der geöffneten Schnittstelle auf, die dieser Job verarbeitet. Mit **Nachricht verknüpfen** fügen Sie eine hinzu, mit **Verknüpfung aufheben** entfernen Sie sie, und **Zuordnung anzeigen** öffnet ihre Regeln. Sie wählen jede Verknüpfung selbst.

##### Nachrichten einer Instanz { #instance-messages }

Die Middleware und der direkte Fluss übernehmen die Nachrichten aus **Fluss**. Sobald Sie hier eine Nachricht hinzufügen oder entfernen, hat diese Instanz eine eigene Liste für dieses Ziel. Wenn Sie die letzte Nachricht entfernen, bleibt die Liste leer. Mit **Zur Liste des Flusses zurückkehren** folgen Sie wieder den Änderungen im Fluss. Das Nachrichtensymbol im mittleren Feld listet die Nachrichten dieser Instanz auf. Änderungen an den Regeln gelten für alle Flüsse, die diese Nachricht verwenden.

#### Instanz hinzufügen oder ändern { #environments }

Mit `applications:member` wählen Sie **Instanz hinzufügen** und füllen das Fenster aus.

1. **Umgebung**: Die Liste bietet die Umgebungen an, in denen die Anwendungen der Schnittstelle bereitgestellt sind.
2. **Status**: Er gilt für die Instanz und alle ihre Flüsse. Danach können Sie jeden Fluss in seinem eigenen Fenster ändern.
3. **Name** und die Beschränkung auf bestimmte Unternehmen sind optional.
4. Wählen Sie die Bereitstellungen von Quelle und Ziel und, falls vorhanden, die der Middleware. Gibt es in dieser Umgebung genau eine passende Bereitstellung, ist sie vorausgewählt. Bereitstellungen anderer Umgebungen wählen Sie ausdrücklich aus. Hat eine Anwendung in dieser Umgebung keine Bereitstellung, fügt **+ Bereitstellung … anlegen** sie aus der Liste hinzu. Bei direkten Flüssen wählen Sie eine Bereitstellung pro Quellanwendung und eine pro Ziel. Fehlende Flüsse können Sie später ergänzen.
5. **Jobname** und **Ausgeführt auf**: Wählen Sie einen vorhandenen Job, oder geben Sie einen neuen Namen ein und suchen Sie den Ort, an dem der Job läuft (siehe [Jobs](#jobs)). Die Liste der Orte beginnt mit den Bereitstellungen, die der Job liest oder versorgt. Danach folgen die anderen bereitgestellten Anwendungen (zum Beispiel ein Scheduler) und dann die Server (zum Beispiel für eine geplante Aufgabe). Um einen Server auszuwählen oder zu sehen, benötigen Sie Zugriff auf Infrastruktur. Ohne diesen Zugriff meldet das Feld, dass der Server ausgeblendet ist, und Sie können es nicht ändern. Ein Server kann nicht gelöscht werden, solange ein Job darauf läuft. Hat die Instanz mehrere Jobs, öffnen Sie **Jobs** und füllen jeden einzeln aus.

Für einen gemeinsamen Start wählen Sie neben dem ersten Ziel **Ziel hinzufügen** und dann jede weitere Bereitstellung. Für getrennte Starts legen Sie eine Instanz pro Standort an.

Die Instanz ist aktiv, sobald einer ihrer Flüsse aktiv ist. Wenn Sie einen Fluss ändern oder entfernen, wird der Status neu berechnet. Die Bereitstellungen bestimmen die abgedeckten Unternehmen. Eine Einschränkung verkleinert diesen Umfang. Eine zweite Instanz in derselben Umgebung braucht andere Bereitstellungen, andere Unternehmen oder einen anderen Job. Ein anderer Name oder Status reicht nicht aus.

Rechts im Kopf einer Instanz stehen zwei Symbole: die Instanz bearbeiten und die Instanz löschen. **Bearbeiten** ändert ihre Umgebung, ihren Namen und ihre Einschränkung. Eine neue Umgebung behält die Bereitstellungen bei: Prüfen Sie die Abweichungen zwischen Umgebungen und die Zuordnungsregeln, die neu gelten oder entfallen. Entfernen Sie den letzten Fluss, entfällt auch die Instanz.

#### Bereitstellungen und Netzwerkverbindungen

Öffnen Sie eine Quelle oder ein Ziel, um Bereitstellungen, Status, Jobs und Netzwerkverbindungen zu prüfen. Eine orange Warnung kennzeichnet eine Bereitstellung außerhalb der erwarteten Umgebung oder des Unternehmensbereichs. Ein orangefarbenes unterbrochenes Kettenglied kennzeichnet einen aktiven Fluss ohne Netzwerkverbindung. Über das Symbol sehen Sie mit Zugriff auf Infrastruktur die Verbindungen. Beim Entfernen einer Verknüpfung bleibt die [Verbindung](connections.md) im Verzeichnis.

Um eine Verbindung zu verknüpfen, klicken Sie im Fenster des Flusses bei den Netzwerkverbindungen auf **Hinzufügen**. Die Liste bietet zuerst die Verbindungen an, an denen ein Server der Quell- oder Zielbereitstellung beteiligt ist. Deaktivieren Sie **Nur Server dieser Bereitstellungen**, um alle zu sehen. Gibt es für diese Server keine passende Verbindung, zeigt die Liste von Anfang an alle Verbindungen.

---

### Datenzuordnung { #data-mapping }

Eine Nachricht steht für eine Art des Datenaustauschs, etwa eine Bestellung oder eine Stornierung. Jede Nachricht hat eigene Gruppen und Regeln. Wählen Sie eine Nachricht im Band über den Regeln oder klicken Sie auf **Nachricht erstellen**. Sie können das Ziel sofort wählen oder die Nachricht später unter **Fluss** verknüpfen. Eine Nachricht kann mehrere Ziele haben. Die Zeile unter dem Band nennt die geöffnete Nachricht und ihre Ziele. Mit dem Stift benennen Sie sie um, mit dem Papierkorb löschen Sie sie. Wenn Sie eine Nachricht löschen, werden ihre Regeln gelöscht, und sie wird aus allen Flüssen entfernt, mit denen sie verknüpft war. Enthält sie Regeln, zeigt das Fenster zuerst, was jeder Ausgang verliert: die Anzahl der Regeln, die betroffenen Instanzen und die Eingänge, die er nicht mehr erhält. Wenn einige Regeln ihren Ausgang nicht nennen, erscheint nur die Gesamtzahl der Regeln. Mit oder ohne Regeln nennt es die von Ihnen hinzugefügten Gruppen, die mit der Nachricht gelöscht werden, und die Jobs, die nicht mehr mit ihr verknüpft sind. Die Jobs selbst und die Bereitstellungen bleiben bestehen. Die Schaltfläche heißt **Trotzdem löschen**, wenn die Nachricht Regeln, hinzugefügte Gruppen oder Verknüpfungen mit Flüssen oder Jobs hat, sonst **Löschen**.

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
   - **Ohne die Instanzen** übernehmen Sie nur die Schnittstellendefinition, Flüsse, Verantwortlichen und Metadaten
   - **Mit den Instanzen** übernehmen Sie auch die Instanzen mit allem, was darin eingerichtet ist. Prüfen Sie vor der Bestätigung die Beschreibung der Kopie.
4. Behalten Sie unter **Unternehmen der Kopie** den Wert **Dieselben wie beim Original** bei, oder beschränken Sie die Kopie auf ein Unternehmen (siehe unten)

Die Reihenfolge der Zuordnungsgruppen und Regeln bleibt erhalten. Feldzuordnungen, Bedingungen und Verarbeitungsorte beziehen sich auf die entsprechenden Schritte der Kopie. Für die Auswahl eines Unternehmens benötigen Sie Leserechte für Unternehmen. Wenn sich die Schnittstelle vor der Bestätigung ändert, prüfen Sie die aktualisierten Kopieroptionen.

Eine Kopie mit den Instanzen behält deren Bereitstellungen, Status, Ausschlüsse und Netzwerkverknüpfungen. Sie verwendet dieselben Jobs wie das Original: Die Änderung eines gemeinsamen Jobs gilt für beide. Ersetzt die Kopie die Bereitstellung, auf der ein Job läuft, verwendet sie den gleichnamigen Job auf der neuen Bereitstellung oder legt ihn mit denselben Einstellungen an. Die Nachrichtenverknüpfungen der Jobs führen zu den Nachrichten der Kopie.

**Eine Kopie für ein Unternehmen**: Verwenden Sie sie, wenn dieselben zwei Anwendungen dieselben Daten für ein anderes Unternehmen austauschen, über andere Bereitstellungen. Das Feld bietet die Unternehmen der Quelle und des Ziels an und erscheint, wenn sie welche haben. Die Kopie wird auf das gewählte Unternehmen beschränkt. Jeder kopierte Fluss geht, Seite für Seite, auf die Bereitstellung über, die dem Unternehmen in ihrer Umgebung dient: unter denen, die ihm dienen, die mit den wenigsten Unternehmen. Er bleibt auf einer vom gesamten Konzern genutzten Bereitstellung, wenn keine andere dem Unternehmen gezielter dient. Eine Seite, deren Anwendung das Unternehmen nicht nutzt, behält ihre Bereitstellung, ebenso die der Middleware.

Wenn Sie **Instanzen kopieren** aktivieren und ein Unternehmen auswählen, listet **Zu kopierende Instanzen** alle Instanzen der Schnittstelle auf. Anfangs sind alle ausgewählt. Entfernen Sie das Häkchen bei den Instanzen, die Sie auslassen möchten. Vor der Bestätigung zeigt der Dialog die Flüsse, Instanz für Instanz.

- Die Flüsse, die auf die Bereitstellungen des Unternehmens kopiert werden, jeweils mit ihren beiden Bereitstellungen
- Die Flüsse, die nicht kopiert werden, mit Begründung. Auf einer Seite kommen mehrere Bereitstellungen gleichermaßen infrage oder keine Bereitstellung dient dem Unternehmen
- **Keiner ihrer Flüsse kann kopiert werden: Diese Instanz wird nicht angelegt.**
- **Nicht kopiert (nicht ausgewählt)** nennt die abgewählten Instanzen

**Was kopiert wird**:

| Daten | Kopiert |
|------|--------|
| Schnittstellendefinition (Name, Apps, Routentyp) | Ja |
| Flüsse (Extraktion / Transformation / Laden / Direkt) | Ja |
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
| Namenssuffix | „ - Kopie" | „ (neue Version)", in Ihrer Sprache |

---

## Den Assistenten fragen

Fragen Sie Kad, welche Instanzen eine Schnittstelle hat, in welchen Umgebungen sie laufen und welche Bereitstellungen sie Fluss für Fluss nutzen.

Kad liest auch die Jobs: ihren Namen, die Anwendung oder den Server, auf dem sie laufen, ihre Einstellungen, die mit ihnen verknüpften Nachrichten und die anderen Schnittstellen, die sie verwenden. Auch den Inhalt der Zuordnungsregeln liest Kad. Fragen Sie zum Beispiel: „Welche Schnittstelle startet den Job Nachtaufträge?“ oder „Welche Regeln von INT-12 haben eine Bedingung?“

Wenn Kad eine Schnittstelle oder ihren Verlauf liest, erhält Kad weder die Quell- und Zieladressen noch die Monitoring-URL. Diese Angaben finden Sie im Fenster des Jobs auf dem Reiter **Instanzen**.

Änderungen an den Jobs bereitet Kad als Vorschau vor, die Sie genehmigen: einen neuen oder bereits von einer Schnittstelle verwendeten Job hinzufügen, ihn ändern oder entfernen, eine Nachricht verknüpfen oder ihre Verknüpfung aufheben. Eine Änderung gilt für alle Schnittstellen, die den Job verwenden, und die Vorschau nennt sie. Sie können auch einen anderen Namen oder Ort für nur eine Schnittstelle verlangen. Kad kann diese Änderungen nicht rückgängig machen: Verlangen Sie eine neue.

[Kad](ai-assistant.md) liest den Typ jeder Schnittstelle und kann Schnittstellen nach Typ finden. Er liest auch ihre Unternehmen, berechnet oder beschränkt. Er kann eine Schnittstelle auf einige Unternehmen beschränken oder die Beschränkung aufheben, als Vorschau, die Sie genehmigen. Entfernt die Änderung Flüsse aus Instanzen, listet die Vorschau sie auf, und die Genehmigung prüft sie erneut. Eine solche Änderung kann nicht rückgängig gemacht werden: Ändern Sie die Unternehmen erneut mit einer neuen Vorschau.

Kad kann eine Instanz in eine andere Umgebung verschieben und dabei ihre Bereitstellungen beibehalten. Prüfen Sie die Vorschau und genehmigen Sie die Änderung. Auch eine Route kann Kad ändern. Geben Sie an, welche Zuordnungsregeln auf einen neuen Fluss wechseln und welche entfallen sollen. Prüfen Sie vor der Genehmigung die betroffenen Instanzen, Konfigurationen und Netzwerkverbindungen.

Bitten Sie Kad, den Status einer einzelnen Nutzung zu ändern. Bei mehreren Nutzungen eines Flusses bitten Sie Kad um eine Liste der Nutzungen dieser Instanz und geben die gewünschte Nummer an. Prüfen Sie vor der Freigabe die Bereitstellungen und den vorgeschlagenen Status.

---

## Tipps

- **Dokumentieren Sie zuerst den Zweck** der Schnittstelle in der **Spezifikation** auf dem Reiter Übersicht, bevor Sie die Flüsse und Instanzen einrichten.
- **Verwenden Sie das Seitenpanel von jedem Reiter aus**: Verantwortliche, Kritikalität, PII-Flag und der Rest werden sofort gespeichert, sodass Sie sie aktualisieren können, während Sie Regeln oder Instanzen überprüfen.
- Verwenden Sie **eine Schnittstelle für mehrere Umgebungen** und richten Sie je eine Instanz pro Umgebung ein. Legen Sie weitere Instanzen an, wenn Standorte oder Unternehmen eigene Bereitstellungen nutzen.
- **Gruppieren Sie Ihre Zuordnungsregeln** bei umfangreichen Schnittstellen nach Themen wie Kopfzeile, Positionen und Fußzeile. Das erleichtert die Prüfung und die Analyse der Auswirkungen.
- **Halten Sie Middleware explizit**: Wenn Daten durch Middleware fließen, setzen Sie den Routentyp im Reiter Fluss auf **Über Middleware** und wählen Sie die Middleware-Anwendungen aus. Die Schnittstellenkarte rendert dann den echten Datenpfad.
- Für **ähnliche Schnittstellen** kopieren Sie mit **Schnittstelle duplizieren** die Einstellungen einer bestehenden Schnittstelle und passen anschließend die Unterschiede an. Bei einem Sender und mehreren Empfängern behalten Sie eine einzige Schnittstelle und fügen jedes Ziel im Reiter **Fluss** mit **+** neben **Ausgänge** hinzu.
- **Verknüpfen Sie jede Quelle und jedes Ziel** unter **Instanzen** mit ihrer Netzwerkverbindung. So können Sie den gesamten Pfad von der fachlichen Schnittstelle bis zur Netzwerkverbindung verfolgen.
