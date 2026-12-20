# Schnittstellen

Schnittstellen dokumentieren die logischen Datenflüsse zwischen Ihren Anwendungen. Jede Schnittstelle beschreibt, welche Daten die Anwendungen zu welchem Zweck austauschen, unabhängig von der technischen Umsetzung. Im Arbeitsbereich beschreiben Sie die Schnittstelle, definieren die Abschnitte des Datenflusses und richten für jede Umgebung die Instanzen ein, über die die Schnittstelle läuft. Außerdem erfassen Sie Zuordnungsregeln für einzelne Felder und verknüpfen zugehörige Schnittstellen, Dokumente und Anhänge.

## Erste Schritte

Navigieren Sie zu **IT-Landschaft > Schnittstellen**, um Ihr Integrationsverzeichnis zu sehen. Klicken Sie auf **Schnittstelle hinzufügen**, um einen neuen Eintrag zu erstellen, oder öffnen Sie einen vorhandenen, um ihn zu bearbeiten.

**Schnittstelle hinzufügen** öffnet die Seite der Schnittstelle im Reiter **Fluss**, wo ihre Pflichtfelder stehen:

- Der Titel: ein beschreibender Name für die Integration
- **Quellanwendung** und **Zielanwendung**, im Reiter **Fluss**
- **Datenkategorie**, im Seitenpanel: der Datentyp, der übertragen wird

Sie können sie in beliebiger Reihenfolge ausfüllen. Nichts wird gespeichert, solange nicht alle vier ausgefüllt sind. Sobald sie es sind, erstellt Kadratis die Schnittstelle mit allem, was der Entwurf enthält, und vergibt ihre Referenz (`INT-4`). Die Seite wechselt zur Schnittstelle, und **Umgebungen**, **Datenzuordnung**, **Beziehungen** und **Verlauf** öffnen sich.

Legen Sie den **Routentyp** frühzeitig fest. Er bestimmt, welche Abschnitte automatisch entstehen und was die Reiter **Fluss** und **Umgebungen** anzeigen.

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

Das Schnittstellenraster zeigt Ihr Integrationsverzeichnis auf einen Blick.

**Standardspalten**:

- **Referenz**: Die Referenz, die Kadratis vergibt (`INT-4`)
- **Name**: Schnittstellenname
- **Umgebungen** markiert mit farbigen Punkten die Umgebungen, in denen die Schnittstelle eine Instanz hat (z. B. PROD, QA, DEV)
- **Quellanwendung** und **Zielanwendung**: Die verbundenen Anwendungen
- **Routentyp** gibt an, ob die Daten direkt oder über Middleware fließen.
- **Middleware** zeigt die beteiligten Middleware-Anwendungen in alphabetischer Reihenfolge.
- **Muster** und **Format** zeigen die Werte aller Abschnitte. Bewegen Sie den Mauszeiger über die Zelle, um die vollständige Liste zu sehen.
- **Unternehmen**: Die Unternehmen der Schnittstelle (siehe [Unternehmen einer Schnittstelle](#companies-of-an-interface))
- **Lebenszyklus**: Aktueller Status
- **Kritikalität**: Geschäftliche Bedeutung
- **Erstellt am**: Wann der Datensatz erstellt wurde

**Zusätzliche Spalten** (über die Spaltenauswahl):

- **Geschäftsprozess**: Verknüpfter Geschäftsprozess
- **Schnittstellencode**: Ihr eigener Kurzcode, sofern festgelegt
- **Datenkategorie**: Datentyp, der übertragen wird
- **Enthält PII**: Ob die Schnittstelle personenbezogene Daten verarbeitet
- **Beschränkt auf**: Die Unternehmen, auf die die Schnittstelle beschränkt ist, falls sie es ist
- **Unternehmen außerhalb der Anwendungen**: **Ja**, wenn die Beschränkung ein Unternehmen keiner der beiden Anwendungen nennt
- **Umgebungsabdeckung** zeigt die Anzahl der Umgebungen, in denen die Schnittstelle eine Instanz hat
- **Bindungen** zeigt die Anzahl der Bindungen ihrer Instanzen
- **Instanzen** zeigt die Anzahl ihrer Instanzen
- **Halbschnittstellen** zeigt die Anzahl der [Halbschnittstellen](#half-interfaces), die ihre Abschnitte nutzen

Die Punkte unter **Umgebungen** und die vier Zählwerte berücksichtigen die Filter im Menü **Instanzen**. Bewegen Sie den Mauszeiger über die Überschrift einer Zählspalte, um Details zu sehen. Klicken Sie zum Sortieren darauf.

**Filterung**:

- Schnellsuche nach Name, Referenz, Schnittstellencode oder Geschäftszweck
- Spaltenfilter auf den Textspalten
- Wählen Sie unter **Middleware** eine oder mehrere Anwendungen aus. Jede Schnittstelle, die mindestens eine davon nutzt, erscheint einmal. Die Referenz (`APP-7`) unterscheidet gleichnamige Anwendungen. Mit **Ohne Middleware** finden Sie Schnittstellen ohne zugewiesene Middleware. Kombinieren Sie diesen Filter mit **Routentyp**, um die Ergebnisse einzugrenzen.
- Wählen Sie unter **Muster** oder **Format** einen oder mehrere Werte aus. Ein Treffer pro Spalte genügt. Die Kombination aus REST und XML findet auch Schnittstellen, die beides auf unterschiedlichen Abschnitten verwenden. Jede Schnittstelle erscheint nur einmal.
- **Unternehmen** und **Beschränkt auf** filtern nach Unternehmen. **Keine** findet die Schnittstellen ohne Unternehmen
- **Unternehmen außerhalb der Anwendungen** filtert auf **Ja**, um die zu prüfenden Beschränkungen zu finden
- **Lebenszyklus**, **Kritikalität**, **Geschäftsprozess**, **Datenkategorie** und **Enthält PII** verwenden Kontrollkästchen-Filter, sodass Sie mehrere Werte auf einmal wählen können. Der Filter **Kritikalität** bietet außerdem **(Leer)** für Schnittstellen ohne Kritikalität

Über **Instanzen** oberhalb der Tabelle filtern Sie die Schnittstellen nach ihren [Instanzen](#instances). Die Schaltfläche zeigt die Anzahl der aktiven Filter. Klicken Sie auf das Kreuz, um sie zurückzusetzen.

- **Umgebung der Instanz** filtert nach der Umgebung der Instanz (Standard **Alle**)
- **Nutzt eine Bereitstellung in** filtert nach der Umgebung einer Bereitstellung, die eine Bindung der Instanz nutzt (Standard **Beliebig**)
- **Nutzt eine andere Umgebung als die eigene** findet Instanzen mit einer Bereitstellung außerhalb ihrer Umgebung, etwa eine QA-Instanz, die Daten aus einer Produktionsquelle liest
- **Wechsel zwischen Umgebungen** findet Instanzen mit einer Bindung, deren Bereitstellungen in verschiedenen Umgebungen liegen

Alle gewählten Bedingungen müssen auf dieselbe Instanz zutreffen. Um Tests mit Produktionssystemen zu finden, wählen Sie unter **Umgebung der Instanz** den Wert **QA** und unter **Nutzt eine Bereitstellung in** den Wert **Produktion**. Eine Schnittstelle mit einer eigenen Produktionsinstanz erscheint nur, wenn auch ihre QA-Instanz die Produktion nutzt. Dasselbe Menü filtert die [Schnittstellenkarte](interface-map.md) und den Reiter **Abschnitte** einer Middleware-Anwendung.

**Sortierung**:

- **Kritikalität** sortiert nach Schweregrad, in der Reihenfolge der Stufen unter [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Schnittstellen ohne Wert stehen am Ende

**Aktionen**:

- **Schnittstelle hinzufügen**: Eine neue Schnittstelle erstellen (erfordert `applications:member`)
- **Schnittstelle duplizieren**: Eine Kopie einer ausgewählten Schnittstelle erstellen (erfordert `applications:member`). Wählen Sie genau eine Zeile aus, um diese Aktion zu aktivieren. Ein Dialog ermöglicht es Ihnen zu wählen, ob Umgebungs-Bindungen kopiert werden sollen und ob die Kopie für ein Unternehmen erstellt wird. Siehe [Schnittstellen kopieren](#schnittstellen-kopieren) unten.
- Mit **Löschen** entfernen Sie die ausgewählten Schnittstellen (`applications:admin`). Vor der Bestätigung zeigt das Fenster, welche Schnittstellen wegen ihrer Bindungen erhalten bleiben und wie viele Bindungen sie haben. Aktivieren Sie **Zugehörige Bindungen ebenfalls löschen**, um auch diese Schnittstellen samt Bindungen zu löschen. Die Verbindungen bleiben erhalten. Anschließend zeigt eine Meldung, welche Schnittstellen gelöscht wurden und welche aus welchem Grund erhalten bleiben.
- Über **Importieren** und **Exportieren** lesen und schreiben Sie die [Schnittstellendatei](#the-interface-file)

### Nach Halbschnittstelle

Wählen Sie über der Tabelle **Nach Halbschnittstelle**, um die Ergebnisse nach gemeinsamem Abschnitt zu gruppieren. Klappen Sie eine Gruppe auf, um die zugehörigen Schnittstellen zu sehen. Die übrigen stehen unter **Ohne Halbschnittstelle**. Mit **Nach Schnittstelle** kehren Sie zur Liste zurück. Beide Ansichten verwenden dieselbe Suche, dieselben Spaltenfilter und dasselbe Menü **Instanzen**.

**Alle N in der Liste anzeigen** öffnet die Liste mit einem Filter für diese Halbschnittstelle. Der Filter erscheint als Markierung mit **Halbschnittstelle:** und dem Namen. Über eine Schaltfläche entfernen Sie den Filter. Wenn Sie eine Schnittstelle aus einer Gruppe öffnen, blättern Sie mit den Pfeilen auf der Schnittstellenseite innerhalb dieser Gruppe vor und zurück.

---

## Die Schnittstellendatei { #the-interface-file }

Die Schnittstellendatei ist eine CSV-Datei oder eine Excel-Arbeitsmappe mit einem Tabellenblatt. Jede Zeile beschreibt eine Schnittstelle, einen Abschnitt, eine Halbschnittstelle, eine gemeinsame Konfiguration, eine Instanz, eine Bindung oder eine Verknüpfung mit einer Netzwerkverbindung. Die Spalte `row_type` gibt den Typ an. Die Spaltennamen bleiben in allen Sprachen englisch. Für Werte aus den Listen in den Einstellungen verwendet die Datei Codes.

Mit der Stufe Leser für Anwendungen laden Sie über **Exportieren** die Ergebnisse als CSV- oder Excel-Datei herunter. Der Export berücksichtigt die Suche, die Spaltenfilter, das Menü **Instanzen** und den Filter für die Halbschnittstelle. Er enthält Abschnitte, Instanzen, Bindungen, Halbschnittstellen und gemeinsame Konfigurationen. Für Netzwerkverknüpfungen benötigen Sie Leserechte für die Infrastruktur. Ein Hinweis informiert Sie, wenn diese Verknüpfungen fehlen.

Mit der Stufe Mitglied für Anwendungen klicken Sie auf **Importieren** und wählen eine Datei aus oder ziehen sie in das Fenster **Schnittstellendatei importieren**. Enthält die Datei Netzwerkverknüpfungen, benötigen Sie auch Leserechte für die Infrastruktur.

1. Prüfen Sie den Bericht. Er listet die anzulegenden oder zu aktualisierenden Datensätze auf und erklärt, warum Zeilen abgelehnt wurden. Unter **Zu bestätigen** sehen Sie Bindungen, die eine Bereitstellung außerhalb ihrer Instanzumgebung nutzen. Sie sehen auch, wie viele weitere Schnittstellen von einer Änderung an einer Halbschnittstelle oder gemeinsamen Konfiguration betroffen sind.
2. Klicken Sie auf **Laden** oder bei Änderungen, die Sie bestätigen müssen, auf **Bestätigen und laden**.

Sie können bis zu 100 Schnittstellen pro Datei importieren. Schon eine abgelehnte Zeile verhindert den gesamten Import. Beim erneuten Laden derselben Daten entstehen keine Duplikate. Datensätze, die in der Datei fehlen, bleiben erhalten. Ändern sich die Daten nach der Prüfung, prüfen Sie vor dem erneuten Laden den aktualisierten Bericht.

Exportieren Sie einige Schnittstellen, um die Datei als Vorlage zu verwenden.

---

## Der Schnittstellen-Arbeitsbereich

Klicken Sie auf eine Zeile, um den Arbeitsbereich zu öffnen. Auf dem Reiter **Verlauf**, einem der sechs Reiter, sehen Sie die [Änderungen am Datensatz](record-history.md). Den Namen bearbeiten Sie in der Kopfzeile, die Schnittstelleneigenschaften im rechten Seitenpanel.

Für **nicht mehr angebotene Werte** gilt folgende Regel. Datenkategorie, Lebenszyklus, Kritikalität, Datenklasse sowie Status und Authentifizierungsmodus einer Bindung bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Schnittstellen und Bindungen, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere können ihn nicht übernehmen, weder auf dieser Seite noch über Kad. Im Reiter **Fluss** bleibt ein nicht mehr angebotener Auslöser, ein Muster oder ein Format verfügbar, solange ein Abschnitt der Schnittstelle ihn verwendet.

In der Kopfzeile finden Sie **In Karte anzeigen**, **Serie erstellen** (siehe [Eine Serie erstellen](#creating-a-series)) und **Löschen** (Papierkorbsymbol mit Tooltip, `applications:admin`). Vor der Bestätigung führt Kadratis dieselbe Prüfung durch wie bei **Löschen** in der Liste. Ein Hinweis erklärt, dass sich das Löschen nicht rückgängig machen lässt. Hat die Schnittstelle Bindungen, zeigt das Fenster diese an. Aktivieren Sie **Zugehörige Bindungen ebenfalls löschen**, um die Schnittstelle mit ihren Bindungen zu löschen. Die Verbindungen bleiben erhalten. Danach öffnet sich wieder die Liste.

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

- **Kritikalität**: Geschäftliche Bedeutung
- **Datenkategorie** (erforderlich): Die Art der übertragenen Daten
- **Datenklasse**: Sensibilitätsstufe
- **Enthält PII**: Wenn eingeschaltet, erscheint ein Feld **Beschreibung der PII**, in dem Sie angeben, welche PII enthalten sind
- **Datenresidenz**: Länder, durch die die Daten fließen

Feldänderungen im Seitenpanel werden automatisch gespeichert, sodass Sie Eigenschaften aus jedem Reiter aktualisieren können, ohne den Kontext zu wechseln. Quell- und Zielanwendung, Routentyp und Middleware legen Sie im Reiter Fluss fest.

### Unternehmen einer Schnittstelle { #companies-of-an-interface }

Kadratis berechnet die Unternehmen einer Schnittstelle aus ihren beiden Anwendungen (siehe [Anwendungen](applications.md#eigenschaftenbereich)):

- die Unternehmen, die Quelle und Ziel gemeinsam haben;
- ohne gemeinsames Unternehmen die Unternehmen beider.

Zum Beispiel dient SAP, genutzt von A, B und C, das an Salesforce, genutzt von A und B, sendet, A und B. Eine Anwendung von A, die an eine Anwendung von B sendet, dient A und B. Die Unternehmen folgen den Änderungen der beiden Anwendungen. Im Feld **Unternehmen** ist dann **Automatisch** angehakt, gefolgt von diesen Unternehmen. Es ist standardmäßig angehakt.

**Eine Schnittstelle beschränken**: Wenn dieselben beiden Anwendungen für jedes Unternehmen andere Daten austauschen, legen Sie eine Schnittstelle pro Unternehmen an und haken Sie ihre Unternehmen im Feld **Unternehmen** an. Ein angehaktes Unternehmen entfernt den Haken bei **Automatisch** und beschränkt die Schnittstelle auf die angehakten Unternehmen. Das Feld bietet nur die Unternehmen der Quelle und des Ziels an. Haken Sie **Automatisch** wieder an oder entfernen Sie den Haken beim letzten Unternehmen, um zu den berechneten Unternehmen zurückzukehren. Das Ändern der Quelle oder des Ziels wird abgelehnt, wenn die Beschränkung ein Unternehmen keiner der beiden neuen Anwendungen nennt.

Wenn die Daten gleich sind und sich nur die Bereitstellungen je nach Unternehmen unterscheiden, verwenden Sie eine einzige Schnittstelle mit einer [Instanz](#instances) pro Unternehmen.

Ein Unternehmen der Beschränkung, das weder ein Unternehmen der Quelle noch des Ziels mehr ist, trägt ein Warnsymbol. Entfernen Sie das Häkchen, um es zu entfernen. Der Filter **Unternehmen außerhalb der Anwendungen** der Liste findet diese Schnittstellen.

Wird ein Unternehmen aus einer Anwendung entfernt, verlieren die darauf beschränkten Schnittstellen es oder werden gelöscht, wenn es ihr einziges Unternehmen war. Die Seite der Anwendung listet sie auf, bevor etwas gespeichert wird. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

Für **Unternehmen und Bindungen** ist die Instanz entscheidend. Eine Bindung verbindet Bereitstellungen, die einem Unternehmen ihrer Instanz dienen. Maßgeblich sind die Unternehmen, auf die die Instanz beschränkt ist, andernfalls alle Unternehmen der Schnittstelle (siehe [Umgebungen](#environments)). Ändern Sie die Unternehmen der Schnittstelle, kann es vorkommen, dass eine Bereitstellung keinem dieser Unternehmen mehr dient. Dann wird die Bindung gelöscht. Entfällt ein Unternehmen, auf das eine Instanz beschränkt war, wird es aus deren Beschränkung entfernt. Vor dem Speichern zeigt ein Fenster die betroffenen Bindungen und Instanzen, die Abschnitte ohne verbleibende Bindung und die Verbindungen, die ihre Schnittstelle verlieren. Würde die Beschränkung einer Instanz kein Unternehmen mehr umfassen, lehnt Kadratis die Änderung ab. Siehe [Ein Unternehmen entfernen](applications.md#removing-a-company).

---

### Übersicht

Der Reiter Übersicht enthält die **Spezifikation**, ein verwaltetes Rich-Text-Dokument, in dem Sie die Schnittstelle End-to-End beschreiben: geschäftlicher Kontext, Umfang, Vertrag, Beispiele. Es ist das primäre narrative Dokument für die Schnittstelle.

Beschreiben Sie in der **Spezifikation** den Zweck und Umfang der Schnittstelle und fassen Sie den Ablauf zusammen. Für Zuordnungsregeln und technische Abschnitte stehen eigene Reiter zur Verfügung.

---

### Fluss

Auf dem Reiter Fluss legen Sie die Route der Schnittstelle und die einzelnen **Abschnitte** der Route fest.

**Logischer Fluss**:

- **Quellanwendung** und **Zielanwendung** (erforderlich)
- **Routentyp**: Direkt oder Über Middleware
- **Middleware-Anwendungen**: Nur angezeigt, wenn der Routentyp Über Middleware ist. Die Liste ist auf Anwendungen beschränkt, die als ETL/Middleware gekennzeichnet sind.

Die **Abschnittsvorlage** beschreibt die einzelnen Schritte für alle Umgebungen. Für jeden Abschnitt können Sie folgende Angaben prüfen und bearbeiten.

- **Abschnitt** zeigt den aus der Route abgeleiteten Typ (Extraktion, Transformation, Laden oder Direkt)
- **Von / nach** zeigt die Rolle an jedem Ende des Abschnitts (Quelle, Ziel oder Middleware)
- **Auslösertyp** gibt an, was den Abschnitt startet (z. B. Zeitplan, Ereignis oder manueller Start)
- **Muster**: Das Integrationsmuster (z. B. Batch, Echtzeit, Pub/Sub)
- **Format**: Das Datenformat (z. B. JSON, XML, CSV, Flat-File)
- **Jobname** gibt optional einen Standardnamen für den Job oder Prozess vor

Wenn noch keine Abschnitte angezeigt werden, wählen Sie Quell- und Zielanwendung aus. Kadratis erzeugt die Abschnitte aus **Quellanwendung**, **Zielanwendung** und **Routentyp**.

#### Die Route ändern { #changing-the-route }

Wenn Sie den Routentyp, die Quelle, das Ziel oder die Middleware ändern, kann sich eine Vorschau öffnen. Kadratis verlangt eine Bestätigung, wenn eine Instanz oder Bindung entfällt oder eine Zuordnungsregel für einen entfallenden Abschnitt betroffen ist. Die Vorschau zeigt folgende Angaben.

- Die Instanzen und Bindungen, die entfernt werden, oder den Hinweis **Nichts wird entfernt. Die Instanzen und ihre Bindungen bleiben erhalten.**
- Die Netzwerkverbindungen, die danach mit keiner Schnittstelle mehr verknüpft sind
- Die Abschnitte, die durch Abschnitte der neuen Route ersetzt werden, mit Auslösertyp, Muster, Format und Jobname
- Die Zuordnungsregeln, die auf einen entfallenden Abschnitt beschränkt sind. Wählen Sie für jede Regel einen Abschnitt der neuen Route oder **Regel entfernen**. Mit **Für jede Regel ohne Auswahl** und **Anwenden** treffen Sie dieselbe Wahl für alle übrigen Regeln
- Hindernisse für die Änderung, etwa eine Bereitstellung, die nicht zur neuen Anwendung gehört, oder eine Halbschnittstelle, die nicht zu den neuen Anwendungen passt

Bei einer Vorschau speichert Kadratis erst nach Ihrer Bestätigung. Änderungen ohne Vorschau werden sofort gespeichert. Mit **Abbrechen** oder Escape lassen Sie die Schnittstelle unverändert.

#### Halbschnittstellen { #half-interfaces }

Eine Halbschnittstelle ist ein gemeinsamer Abschnitt für die Extraktion oder das Laden von Daten. Die beteiligten Schnittstellen nutzen dieselbe Fachanwendung und dieselbe Middleware in derselben Richtung. Name, Auslösertyp, Muster, Format und Jobname werden einmal festgelegt und gelten für alle Schnittstellen, die diese Halbschnittstelle nutzen. Die [gemeinsamen Konfigurationen](#shared-configurations) enthalten die Bereitstellungen und technischen Werte für die jeweilige Umgebung.

Unter dem Typ eines solchen Abschnitts stehen **Halbschnittstelle** und ihr Name. Die Werte sind auf diesem Reiter schreibgeschützt. Klicken Sie auf den Namen, um die Halbschnittstelle zu öffnen. Sie sehen die Seite der Route, die Anwendung, die Middleware, die zugehörigen Schnittstellen und Instanzen (**Verwendet von**) sowie den Verlauf. Eine ungenutzte Halbschnittstelle oder Konfiguration löschen Sie auf dem [Reiter Abschnitte der Middleware](applications.md#legs). Dafür benötigen Sie Administratorrechte für Anwendungen.

Mit `applications:member` bietet das Menü am Ende eines Abschnitts folgende Aktionen.

- **Diesen Abschnitt teilen** ist für die Extraktion oder das Laden verfügbar, wenn Anwendung und Middleware bekannt sind. Geben Sie der Halbschnittstelle einen Namen. Bei einer einzigen Middleware schlägt Kadratis „Anwendung → Middleware · Schnittstelle“ vor. Der Abschnitt behält seine Werte. Bestätigen Sie mit **Teilen**
- **Eine Halbschnittstelle wiederverwenden** erscheint unter einem privaten Abschnitt, wenn es für dieselbe Seite, Anwendung und Middleware eine Halbschnittstelle gibt. Wählen Sie eine aus. Die Vorschau zeigt, welche Werte des Abschnitts ersetzt werden und welche Instanzen die Schnittstelle hat. Bestätigen Sie mit **Wiederverwenden**
- **Für alle bearbeiten** ändert den Namen und die vier Werte eines gemeinsamen Abschnitts. Die Vorschau nennt die betroffenen Schnittstellen und Instanzen. Bestätigen Sie mit **Für alle speichern**
- **Unabhängig machen** übernimmt die aktuellen Werte als eigene Werte des Abschnitts. Dasselbe gilt für seine Bindungen, die eine gemeinsame Konfiguration genutzt haben. Sie erhalten eine Kopie der Netzwerkverknüpfungen. Die Halbschnittstelle bleibt für die anderen Schnittstellen erhalten

---

<a id="umgebungen"></a>

### Umgebungen { #environments }

Der Reiter Umgebungen zeigt anhand der Instanzen, wo und wie die Schnittstelle läuft.

#### Instanzen { #instances }

Eine Instanz steht für den Betrieb der Schnittstelle in einer Umgebung. Meist gibt es pro Umgebung eine Instanz, etwa eine in der Produktion und eine in QA. Nutzt dieselbe Schnittstelle getrennte Bereitstellungen, kann eine Umgebung mehrere Instanzen enthalten, etwa für die Standorte Nord und Süd oder für die Produktion jedes einzelnen Unternehmens. Zu jeder Instanz gehören folgende Angaben.

- **Umgebung** der Instanz. Ihre Bereitstellungen können in anderen Umgebungen liegen. Liest etwa eine QA-Instanz aus einer Produktionsquelle, weist der Reiter darauf hin
- **Name** (optional). Gibt es in dieser Umgebung bereits eine Instanz, ist zur Unterscheidung ein Name erforderlich, etwa „Standort Nord“. Für eine einzelne Instanz ohne Namen erscheint der Name der Umgebung
- **Lebenszyklus** der Instanz, standardmäßig der Lebenszyklus der Schnittstelle
- **Unternehmen** der Instanz. Ohne Auswahl gelten alle Unternehmen der Schnittstelle. Wählen Sie einzelne dieser Unternehmen aus, um die Instanz auf sie zu beschränken
- Höchstens eine Bindung pro Abschnitt

Für dieselbe Umgebung und dieselben Unternehmen prüft Kadratis beim Speichern, Kopieren oder Importieren einer Instanz den gesamten Pfad. Ein anderer Name oder Status allein unterscheidet zwei identische Übertragungen nicht. Geben Sie bei parallelen Übertragungen an, was sich unterscheidet, etwa den Jobnamen oder eine Adresse.

Bei jeder Instanz sehen Sie den Namen, den Lebenszyklus, die Beschränkung und die Abdeckung der Abschnitte (**2 von 3 Abschnitten**). Endet ein Abschnitt an einer anderen Bereitstellung als der, an der der nächste Abschnitt beginnt, erscheint **Unterbrochener Pfad**.

Unter **Ansicht** zeigt **Spalten** eine Spalte pro Instanz, gruppiert nach Umgebung, und eine Zeile pro Abschnitt. **Zeilen** zeigt eine Zeile pro Bindung und bietet Filter nach Umgebung und Unternehmen. Bei bis zu acht Instanzen öffnet sich der Reiter in der Ansicht **Spalten**, bei mehr Instanzen in der Ansicht **Zeilen**. Öffnen Sie eine Instanz über die [Schnittstellenkarte](interface-map.md), wird sie auf diesem Reiter hervorgehoben.

Mit `applications:member` können Sie die **Instanzen verwalten**.

- Klicken Sie auf **Instanz hinzufügen** oder auf **+** bei einer Umgebungsgruppe. Geben Sie im Fenster die Umgebung, den Namen, den Lebenszyklus und die Unternehmen an. Wählen Sie dann einen Abschnitt und seine beiden Bereitstellungen. Eine Instanz beginnt mit einer Bindung
- Das Menü einer Instanz bietet **Bearbeiten** (Name, Lebenszyklus, Unternehmen), **Bindung hinzufügen** für jeden noch offenen Abschnitt, **Instanz für ein Unternehmen hinzufügen**, **Verschieben nach** für eine andere Umgebung und **Löschen**
- **Instanz für ein Unternehmen hinzufügen** erstellt aus dieser Instanz in derselben Umgebung eine neue Instanz für das gewählte Unternehmen. Wie bei einer [Kopie für ein Unternehmen](#schnittstellen-kopieren) wechselt jede Bindung auf die Bereitstellung dieses Unternehmens. Das Fenster listet auf, was übernommen wird und was aus welchem Grund entfällt. Die neuen Bindungen sind auch dann privat, wenn die ursprünglichen Bindungen eine gemeinsame Konfiguration nutzen
- **Verschieben nach** ändert die Umgebung der Instanz. Die Bindungen behalten ihre Bereitstellungen. Die Vorschau zeigt, welche Zuordnungsregeln nun gelten oder entfallen und welche Abweichungen zwischen den Umgebungen entstehen oder wegfallen. Bestätigen Sie mit **Verschieben**
- **Löschen** entfernt die Instanz samt Bindungen und deren Verknüpfungen mit Netzwerkverbindungen. Die Vorschau nennt diese Elemente sowie die Halbschnittstellen und gemeinsamen Konfigurationen, die erhalten bleiben

Wenn Sie die letzte Bindung einer Instanz entfernen, entfällt auch die Instanz. Die Vorschau weist Sie darauf hin.

#### Zellen und Bindungen

Eine Zelle steht für einen Abschnitt einer Instanz. Eine Bindung ordnet der Zelle die beiden Bereitstellungen zu, die den Abschnitt ausführen. Die Zelle zeigt folgende Angaben.

- Den Status der Bindung oder **Fehlende Bindung**
- Die beiden Bereitstellungen mit ihrer jeweiligen Anwendung und [Bezeichnung](applications.md#deployments)
- Bei gemeinsamer Nutzung **Halbschnittstelle** oder **Gemeinsame Konfiguration von** mit dem jeweiligen Namen
- Die erste Netzwerkverbindung und die Anzahl der weiteren Verbindungen (`+2`). Eine Bindung mit dem Status **Aktiv** ohne Netzwerkverbindung trägt ein orangefarbenes Symbol mit dem Tooltip **Verbindung fehlt**
- Orangefarbene Hinweise auf Abweichungen zwischen den Umgebungen wie **Verbindet zwei verschiedene Umgebungen**, **Nutzt eine andere Umgebung als die der Instanz** oder **Produktion außerhalb der Produktion genutzt**
- Ein orangefarbenes Warnsymbol, wenn eine Bereitstellung keinem Unternehmen der Schnittstelle dient. Der Tooltip nennt die betroffene Seite. Kadratis behält die Bindung unverändert bei


Das **Bindungsfenster** öffnen Sie über **+** in einer leeren Zelle oder über **Bearbeiten** im Menü einer Zelle. Der Untertitel nennt Auslösertyp, Muster und Format des Abschnitts. Im Fenster finden Sie folgende Angaben.

- Die beiden Bereitstellungen, die Sie nach Rolle auswählen. Zur Wahl stehen Bereitstellungen, die einem Unternehmen der Instanz dienen. Zuerst sehen Sie die Bereitstellungen aus der Umgebung der Instanz. Über **Andere Umgebungen anzeigen** sehen Sie die übrigen. Ein **Vorschlag** richtet sich nach den benachbarten Abschnitten der Instanz. Klicken Sie auf **Übernehmen**, um ihn anzunehmen. Steht an einem Ende keine Bereitstellung zur Wahl, erläutert das Fenster den Grund
- Den Pfad der Instanz mit allen Bereitstellungen in der Reihenfolge des Datenflusses und möglichen Lücken
- **Integrationswerkzeug**, wenn mehrere Middleware-Anwendungen den Abschnitt ausführen können
- **Status** aus der Liste der [Lebenszyklus-Status](it-ops-settings.md#lebenszyklus-status). Neue Bindungen beginnen mit **Vorgeschlagen**
- **Authentifizierungsmodus**, **Quellendpunkt**, **Zielendpunkt**, **Auslöserdetails**, **Abweichender Jobname** (ersetzt den Jobnamen des Abschnitts), **Monitoring-URL** und **Notizen**
- **Netzwerkverbindungen** aus Ihrem [Verbindungsverzeichnis](connections.md). Hinzugefügte und entfernte Verknüpfungen werden sofort wirksam. Damit können Sie den Pfad von der Schnittstelle bis zum Netzwerk verfolgen. Dafür benötigen Sie Leserechte für die Infrastruktur

Klicken Sie auf **Speichern**, um die Bindung zu aktualisieren. **Entfernen** zeigt eine Vorschau, bevor die Bindung und ihre Verknüpfungen gelöscht werden. Die Netzwerkverbindungen bleiben im Verzeichnis. Mit Leserechten können Sie dieselben Angaben in einem schreibgeschützten Fenster prüfen.

#### Gemeinsame Konfigurationen { #shared-configurations }

Eine gemeinsame Konfiguration bündelt die Angaben für die Bindung einer Halbschnittstelle. Dazu gehören die beiden Bereitstellungen, die technischen Werte (Status, Authentifizierungsmodus, Endpunkte, Auslöserdetails, Jobname, Monitoring-URL, Notizen und Integrationswerkzeug) und die Netzwerkverbindungen. Bindungen mehrerer Schnittstellen nutzen diese Konfiguration. Eine Änderung gilt für alle diese Bindungen.

Wenn Sie eine Bindung teilen, behält die Konfiguration das aktuelle Ausgabeformat und den aktuellen Jobnamen. Diese Werte bleiben erhalten, wenn Sie die Vorgaben der Halbschnittstelle ändern. Die Liste bietet kompatible Konfigurationen an, die eine andere Instanz verwendet. Ungenutzte Konfigurationen finden Sie auf dem [Reiter Abschnitte der Middleware](applications.md#legs).

In diesem **Beispiel** sendet SAP einen Kundenextrakt an die Integrationsplattform. Diese leitet ihn an das CRM, den Onlineshop und das Data Warehouse weiter. Die drei Schnittstellen haben denselben Extraktionsabschnitt. Teilen Sie diesen Abschnitt einmal als Halbschnittstelle „SAP → Integrationsplattform · Kundenstamm“. In der Produktion enthält eine gemeinsame Konfiguration die Produktionsbereitstellungen von SAP und der Plattform, den Extraktionsjob und den Endpunkt. Die Produktionsbindungen aller drei Schnittstellen nutzen diese Konfiguration. Ändert sich der Endpunkt, passen Sie ihn mit **Für alle bearbeiten** für alle drei Schnittstellen an. Die Vorschau nennt die betroffenen Schnittstellen.

Bei einem Abschnitt mit Halbschnittstelle stehen Ihnen folgende Aktionen zur Verfügung.

- Bei einer leeren oder privaten Zelle bietet das Fenster **Gemeinsame Konfiguration verwenden** an. Wählen Sie eine der passenden Konfigurationen. Konfigurationen aus der Umgebung der Instanz stehen zuerst. Sie sehen jeweils den Status und die Schnittstellen, Instanzen und Umgebungen, die sie nutzen. Die Vorschau vergleicht die Werte der Bindung und der Konfiguration und nennt alle Verluste einschließlich der Netzwerkverknüpfungen. Bestätigen Sie mit **Verwenden** oder **Ersetzen**. Passt keine Konfiguration, erscheint der Hinweis **Keine passende gemeinsame Konfiguration.**
- Eine gemeinsam genutzte Zelle öffnen Sie mit **Ansehen**. Das Fenster zeigt die Bindung und die Netzwerkverbindungen ihrer Konfiguration. Fügen Sie dort eine Verbindung hinzu oder entfernen Sie eine, gilt die Änderung nach der Vorschau für alle Bindungen mit dieser Konfiguration
- **Für alle bearbeiten** im Menü einer gemeinsam genutzten Zelle ändert die Bereitstellungen und Werte der Konfiguration. Die Vorschau nennt die betroffenen Schnittstellen und Instanzen sowie Abweichungen zwischen ihren Umgebungen
- **Unabhängig machen** gibt der Bindung eine eigene Kopie der Werte und Netzwerkverknüpfungen. Für die anderen Bindungen bleibt die Konfiguration erhalten. Bevor Sie eine gemeinsam genutzte Bindung entfernen, machen Sie sie unabhängig

Um eine private Bindung zu teilen, speichern Sie Ihre Änderungen und wählen Sie **Diese Konfiguration teilen**. Die Vorschau zeigt, wie viele Netzwerkverknüpfungen auf die gemeinsame Konfiguration übergehen. Bereitstellungen, Werte und Status bleiben gleich. Andere Instanzen können diese Konfiguration anschließend nutzen. Sie können eine gemeinsame Konfiguration auch über [eine Serie](#creating-a-series), die [Schnittstellendatei](#the-interface-file) oder [Kad](ai-assistant.md) erstellen.

---

### Datenzuordnung

Der Reiter Datenzuordnung ist der Ort, an dem Sie beschreiben, wie Quellfelder zu Zielfeldern werden. Er ist um zwei Konzepte herum organisiert:

- **Zuordnungsregeln** verknüpfen ein oder mehrere Quellfelder mit einem oder mehreren Zielfeldern. Jede Regel legt eine Operation fest (direkte Übernahme, Transformation, Nachschlagen, Aufteilung, Zusammenführung, Filter, Standardwert oder eine benutzerdefinierte Operation). Sie können eine Bedingung, eine Geschäftsregel und Hinweise zur Middleware ergänzen.
- **Zuordnungsgruppen** bündeln Regeln nach Themen, etwa „Kopfzeile“, „Kundenblock“, „Positionen“ oder „Fußzeile“. Sie können Regeln einer Gruppe zuweisen oder ohne Gruppe belassen. Die Basisgruppen **Head** und **Item** sind immer vorhanden. Sie können weitere Gruppen hinzufügen.

Der Reiter arbeitet mit dem **Standard-Zuordnungssatz** der Schnittstelle. Die Kopfzeilenleiste zeigt den Namen des Satzes, die aktuelle Revisionsnummer sowie die Regel- und Gruppenanzahl.

**Regeln filtern**:

Verwenden Sie das Dropdown **Gruppenansicht** über der Regeltabelle, um sich auf Folgendes zu konzentrieren:

- **Alle Regeln** (Standard)
- **Ungruppierte** Regeln (mit Anzahl)
- Eine bestimmte Gruppe (zeigt die Reihenfolge, den Titel und die Regelanzahl)

**Gruppen verwalten**:

Klicken Sie auf **Gruppen verwalten**, um den Gruppen-Manager zu öffnen. Von dort aus können Sie:

- Eine neue Gruppe hinzufügen (Titel, optionale Beschreibung, Reihenfolge)
- Eine vorhandene Gruppe bearbeiten
- Eine Nicht-Basisgruppe löschen (zugewiesene Regeln werden zu Ungruppiert verschoben)

Die Basisgruppen **Head** und **Item** können ausgewählt, aber nicht bearbeitet oder gelöscht werden.

**Eine Regel hinzufügen oder bearbeiten**:

Klicken Sie auf **Regel hinzufügen** oder klicken Sie auf eine beliebige Regelzeile, um die Regelleiste auf der rechten Seite zu öffnen. Regelfelder:

- **Regeltitel** (erforderlich) und optionaler **Regelschlüssel** (eine stabile technische Kennung für Exporte oder nachgelagerte Systeme)
- **Gruppe**: Einer Gruppe zuweisen oder Ungruppiert lassen
- **Quellfeld(er)**: Eine Zeile pro Quellbindung. Jede Zeile hat einen **Pfad** (z. B. `origin.customerId`) und einen optionalen **Typ** (string, number, date usw. oder einen beliebigen Freitext-Deskriptor). Verwenden Sie mehrere Zeilen, um 1:N- oder N:1-Mappings zu modellieren.
- **Zielfeld(er)**: Gleiche Struktur, eine Zeile pro Zielbindung
- **Operation**: Direktes Kopieren, Transformieren, Lookup, Aufteilen, Zusammenführen, Filtern, Standardwert oder **Andere** (mit einer Freitext-Bezeichnung)
- **Gilt für Abschnitt** beschränkt die Regel auf einen bestimmten Abschnitt (z. B. die Extraktion). Für die gesamte Route lassen Sie **Alle Abschnitte** ausgewählt
- **Umgebungen** beschränkt die Regel auf einzelne Umgebungen, in denen die Schnittstelle Bindungen hat. Andernfalls lassen Sie **Alle angegebenen Umgebungen** ausgewählt
- **Reihenfolge**: Anzeigereihenfolge innerhalb der Gruppe
- **Bedingung**: Wann die Regel gilt
- **Geschäftsregel**: Klare Erklärung der Geschäftslogik
- **Middleware- / Transformations-Notiz**: Implementierungsnotizen für das Middleware- oder ETL-Team
- **Anmerkungen**: Alles andere, was es wert ist, festgehalten zu werden

Die Zuordnungstabelle zeigt für jede Regel die Quellbindungen, einen Pfeil, die Zielbindungen, die Operation, die Gruppe und den betroffenen Abschnitt. Klicken Sie zum Bearbeiten auf eine Zeile oder verwenden Sie die Symbole in der Zeile zum Bearbeiten oder Löschen.

**Tipp**: Behalten Sie eine Regel pro logischer Entscheidung anstatt einer Regel pro Feld. Eine Regel, die drei Quellfelder nimmt und ein verkettetes Zielfeld erzeugt, ist klarer als drei nahezu identische Zeilen, und das Operationsfeld macht die Absicht explizit.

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
3. Wählen Sie, ob Umgebungs-Bindungen kopiert werden sollen:
   - **Ohne Bindungen** übernehmen Sie nur die Schnittstellendefinition, Abschnitte, Verantwortlichen und Metadaten
   - **Mit Bindungen** (**Umgebungs-Bindungen kopieren**) übernehmen Sie auch die Instanzen und ihre Bindungen. Jede Bindung behält ihre Quell- und Zielbereitstellung und ihr Integrationswerkzeug. Sie startet mit dem Status **Vorgeschlagen**. Endpunkte, Authentifizierungsdaten, Jobnamen und weitere umgebungsspezifische Angaben bleiben leer
4. Wählen Sie bei Bedarf ein Unternehmen unter **Für ein Unternehmen** (siehe unten). **Nein, Unternehmen beibehalten** ist die Voreinstellung

Die Kopie ist unabhängig. Aus einem gemeinsamen Abschnitt wird ein privater Abschnitt mit derselben Definition. Alle kopierten Bindungen sind privat. Bei ursprünglich privaten und gemeinsam genutzten Bindungen werden dieselben Felder geleert. Jede Instanz behält ihren Namen, ihre Umgebung und ihre Unternehmen. Die Netzwerkverknüpfungen bleiben beim Original.

**Für ein Unternehmen**: Verwenden Sie es, wenn dieselben zwei Anwendungen dieselben Daten für ein anderes Unternehmen austauschen, über andere Bereitstellungen. Das Feld bietet die Unternehmen der Quelle und des Ziels an und erscheint, wenn sie welche haben. Die Kopie wird auf das gewählte Unternehmen beschränkt. Jede kopierte Bindung geht, Seite für Seite, auf die Bereitstellung über, die dem Unternehmen in ihrer Umgebung dient: unter denen, die ihm dienen, die mit den wenigsten Unternehmen. Eine Seite, deren Anwendung das Unternehmen nicht nutzt, behält ihre Bereitstellung, ebenso die der Middleware.

Wenn Sie **Umgebungs-Bindungen kopieren** aktivieren und ein Unternehmen auswählen, listet **Zu kopierende Instanzen** alle Instanzen der Schnittstelle auf. Anfangs sind alle ausgewählt. Entfernen Sie das Häkchen bei den Instanzen, die Sie auslassen möchten. Vor der Bestätigung zeigt der Dialog für jede Instanz folgende Angaben.

- Die Bindungen, die auf die Bereitstellungen des Unternehmens kopiert werden, jeweils mit ihrem Abschnitt und ihren beiden Bereitstellungen
- Die Bindungen, die nicht kopiert werden, mit Begründung. Auf einer Seite kommen mehrere Bereitstellungen gleichermaßen infrage oder keine Bereitstellung dient dem Unternehmen
- **Keine ihrer Bindungen kann kopiert werden: Diese Instanz wird nicht angelegt.**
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
| Instanzen und Bindungen | Optional |
| Zuordnungsgruppen und -regeln | Nein |
| Anhänge | Nein |

Die Kopie erhält eine eigene Referenz. Auf Deutsch endet der Name mit „ - Kopie“. Der Schnittstellencode behält den technischen Zusatz `-copy`. Ein leerer Code bleibt leer.

### Eine Serie erstellen { #creating-a-series }

Wählen Sie in der Kopfzeile einer Schnittstelle **Serie erstellen**, wenn eine Anwendung dieselben Daten an mehrere andere sendet oder von mehreren anderen empfängt. Die geöffnete Schnittstelle dient als Vorlage. Sie benötigen `applications:member` und eine Schnittstelle mit Quelle und Ziel.

1. Wählen Sie unter **Diese Schnittstelle** entweder **Versorgt mehrere Ziele** (die Quelle bleibt gleich, die Ziele wechseln) oder **Empfängt von mehreren Quellen**.
2. Wählen Sie unter **Anwendungen auf der anderen Seite** die Anwendungen aus. Für jede Anwendung erscheint eine Zeile.
3. Treffen Sie für jede Zeile unter **Schnittstelle erstellen oder ergänzen** eine Auswahl. Wählen Sie **Neue Schnittstelle** und geben Sie einen Namen und optional einen Fachcode ein. Sie können auch eine bestehende Schnittstelle mit derselben Route zwischen den beiden Anwendungen wählen. Wählen Sie dann für jede Instanz der Vorlage die Bereitstellung der jeweiligen Anwendung. Die Bereitstellungen aus der Umgebung der Instanz stehen zuerst.
4. Bei einer Route über Middleware nutzt die ganze Serie mit **Gemeinsamen Abschnitt teilen** dieselbe Halbschnittstelle. War der Abschnitt privat, werden nur die in der Serie wiederverwendeten Bindungen zu gemeinsamen Konfigurationen. Ihre Netzwerkverknüpfungen gehen mit ihnen über. War der Abschnitt bereits geteilt, bleiben seine privaten Bindungen privat.
5. Mit **Prüfen** öffnen Sie die Vorschau. Sie sehen für jede Zeile die erstellte oder ergänzte Schnittstelle, die neuen Instanzen und Bindungen mit ihren tatsächlichen Umgebungen und möglichen Abweichungen. Die Vorschau zeigt auch, was noch zu ergänzen ist und welche Schnittstellen der gemeinsame Abschnitt betrifft. Bestätigen Sie mit **N Schnittstellen erstellen** oder **Schnittstellen ergänzen**.

Eine neue Schnittstelle übernimmt aus der Vorlage die Route, Middleware, Datenkategorie, den Geschäftszweck, den Geschäftsprozess, die Datenklasse, Felder zu personenbezogenen Daten, Geschäftsobjekte, die wichtigsten Anwendungsfälle und die fachlichen Regeln. Nur der Abschnitt auf der unveränderten Seite behält seine Werte. Die Serie kopiert keine Endpunkte, Transformationen, Datenzuordnungen, Netzwerkverknüpfungen oder Abhängigkeiten. Instanzen mit einer gemeinsamen Konfiguration nutzen deren Endpunkte und Netzwerkverknüpfungen direkt. Eine Serie umfasst höchstens 50 Zeilen, 10 Instanzen pro Zeile und insgesamt 100 Instanzen.

### Versionsmigration (aus der Anwendungsversionierung)

Verwenden Sie dies beim Upgrade einer Anwendung auf eine neue Version, wenn Sie Schnittstellen zur neuen Version migrieren müssen. Siehe [Anwendungen > Versionsverwaltung](applications.md#versionsverwaltung) für Details.

**Wichtige Unterschiede zu Duplizieren**:

| Aspekt | Duplizieren | Versionsmigration |
|--------|-----------|-------------------|
| Zweck | Unabhängige Kopie erstellen | Zu neuer App-Version migrieren |
| App-Referenzen | Unverändert | Auf neue Version aktualisiert |
| Middleware-Referenzen | Unverändert | Aktualisiert, wenn App Middleware ist |
| Abhängigkeiten | Kopiert | Nicht kopiert |
| Bindungen | Optional (Bereitstellungen unverändert, oder die des gewählten Unternehmens) | Optional (Bereitstellungen der neuen App zugeordnet) |
| Lebenszyklus | Erhalten | Auf Vorgeschlagen zurückgesetzt |
| Namenssuffix | „ - Kopie" | „ (new version)" |

---

## Den Assistenten fragen

Fragen Sie Kad, welche Instanzen eine Schnittstelle hat, in welchen Umgebungen sie laufen und welche Bereitstellungen die Bindungen der einzelnen Abschnitte nutzen.

[Kad](ai-assistant.md) liest die Unternehmen jeder Schnittstelle, berechnet oder beschränkt. Er beschränkt eine Schnittstelle auch auf einige Unternehmen oder hebt die Beschränkung auf, als Vorschau, die Sie genehmigen. Löscht die Änderung Bindungen, listet die Vorschau sie auf, und die Genehmigung prüft sie erneut. Eine solche Änderung kann nicht rückgängig gemacht werden: Ändern Sie die Unternehmen erneut mit einer neuen Vorschau.

Kad kann eine Instanz in eine andere Umgebung verschieben und dabei ihre Bereitstellungen beibehalten, eine gespeicherte Bindung einer Halbschnittstelle teilen oder eine Serie zum Erstellen oder Ergänzen von Schnittstellen vorbereiten. Prüfen Sie die Vorschau und genehmigen Sie die Änderung. Auch eine Route kann Kad ändern. Geben Sie an, welche Zuordnungsregeln auf einen neuen Abschnitt wechseln und welche entfallen sollen. Prüfen Sie vor der Genehmigung die betroffenen Instanzen, Bindungen und Netzwerkverbindungen.

---

## Tipps

- **Dokumentieren Sie zuerst den Zweck** der Schnittstelle in der **Spezifikation** auf dem Reiter Übersicht, bevor Sie die Abschnitte und Bindungen einrichten.
- **Verwenden Sie das Seitenpanel von jedem Reiter aus**: Verantwortliche, Kritikalität, PII-Flag und der Rest werden sofort gespeichert, sodass Sie sie aktualisieren können, während Sie Regeln oder Bindungen überprüfen.
- Verwenden Sie **eine Schnittstelle für mehrere Umgebungen** und richten Sie je eine Instanz pro Umgebung ein. Legen Sie weitere Instanzen an, wenn Standorte oder Unternehmen eigene Bereitstellungen nutzen.
- **Teilen Sie gemeinsame Abschnitte**, wenn eine Middleware denselben Extrakt für mehrere Schnittstellen empfängt. Verwenden Sie dafür eine Halbschnittstelle mit einer gemeinsamen Konfiguration pro Umgebung.
- **Gruppieren Sie Ihre Zuordnungsregeln** bei umfangreichen Schnittstellen nach Themen wie Kopfzeile, Positionen und Fußzeile. Das erleichtert die Prüfung und die Analyse der Auswirkungen.
- **Halten Sie Middleware explizit**: Wenn Daten durch Middleware fließen, setzen Sie den Routentyp im Reiter Fluss auf **Über Middleware** und wählen Sie die Middleware-Anwendungen aus. Die Schnittstellenkarte rendert dann den echten Datenpfad.
- Für **ähnliche Schnittstellen** kopieren Sie mit **Schnittstelle duplizieren** die Einstellungen einer bestehenden Schnittstelle und passen anschließend die Unterschiede an. Bei einem Sender und mehreren Empfängern wählen Sie **Serie erstellen**.
- **Verknüpfen Sie jede Bindung** im Bindungsfenster mit ihrer Netzwerkverbindung. So können Sie den gesamten Pfad von der fachlichen Schnittstelle bis zur Netzwerkverbindung verfolgen.
