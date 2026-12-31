# Supportende

Der Bericht Supportende listet, was das Ende seines Supports erreicht hat oder bald erreicht, und was jedes Element betrifft: die Server, auf denen es läuft, und die Anwendungen, die davon abhängen. Er nennt auch die Projekte, Anfragen und Aufgaben, die jede Frist behandeln, und Sie können dort welche zuordnen oder erstellen. Eine zweite Liste zeigt die fehlenden Daten, die den Bericht an einer Antwort hindern.

Öffnen Sie ihn über **IT-Landschaft > Supportende**, in der Gruppe **Sicherheit und Risiken**. Sie benötigen `infrastructure:reader`. Die Spalten, Zeilen und Filterwerte zu Anwendungen erscheinen nur, wenn Sie auch Anwendungen lesen dürfen. Für das, was jede Frist behandelt, gelten eigene Rechte (siehe [Bearbeitet durch](#bearbeitet-durch)).

## Fristen

Die Liste **Fristen** zeigt eine Zeile pro Element, dessen Support beendet ist oder innerhalb des Zeitraums endet.

Was der Bericht überwacht:

| Typ | Was endet | Woher das Datum stammt |
|---|---|---|
| **Technologie** | Eine Version im Einsatz auf einem Server in Betrieb oder von einer Anwendung in Betrieb deklariert | Das Ende des Standard- und des erweiterten Supports der Version, auf der [Technologie](technologies.md#ubersicht) |
| **Betriebssystem** | Eine Version eines Betriebssystems, die auf einem Server in Betrieb läuft | Das Ende des Standard- und des erweiterten Supports der Version, an der Technologie der Familie **Betriebssystem** |
| **Anwendung** | Eine Anwendung in Betrieb | Ihr Supportende-Datum. Ohne Datum das früheste Supportende ihrer [verfolgten Software](applications.md#tracked-software), mit dieser Version in der Spalte **Version** |
| **Hardware** | Ein physisches Asset in Betrieb | Sein Lebensende oder das Ende seines Supportvertrags, in der Spalte **Version** angezeigt |

Ausgemusterte Assets, deaktivierte Anwendungen und Versionen, die niemand nutzt, bleiben außen vor. Das gilt auch für [Dienstprogramme](utilities.md): Ihre Supportenden stehen in ihren eigenen Datensätzen.

**Zeitraum**, über der Liste: 6, 12, 24 oder 36 Monate. Standardmäßig 12 Monate.

**Spalten**: **Typ**, **Element** (seine Referenz und sein Name), **Version**, **Enddatum**, **Status**, **Bearbeitet durch**, **Server** und **Anwendungen** (wie viele jedes Element betrifft). **Spalten auswählen** fügt **Erweiterter Support bis**, **Servernamen**, **Anwendungsnamen**, **Spätestes geplantes Ende** (das späteste Datum unter dem, was die Frist behandelt) und **Nicht abgedeckte Server** (ihre Namen) hinzu.

**Sortieren, filtern und suchen** Sie wie in jeder Liste: Klicken Sie zum Sortieren auf eine Spaltenüberschrift, filtern Sie mit dem Feld darunter, und finden Sie ein Element über das Suchfeld nach Name, Version oder Referenz.

- **Typ** und **Status**: Haken Sie einen oder mehrere Werte an.
- **Bearbeitet durch**: Haken Sie einen oder mehrere der Werte **Nichts geplant**, **Anfrage offen**, **Endet zu spät**, **Geplant**, **Für Sie nicht sichtbar** und **Nicht abgedeckte Server** an.
- **Enddatum** sortiert und filtert nach dem Datum, das die Spalte zeigt.
- **Servernamen**, **Anwendungsnamen** und **Nicht abgedeckte Server** lassen sich filtern. Eine Sortierung haben diese Spalten nicht.

Die Adresse der Seite behält den Zeitraum, die Suche, die Filter und die Sortierung. Kopieren Sie sie, um die Liste zu teilen.

**Status**:

- **Ohne Support**: Alle Enddaten sind überschritten.
- **Erweiterter Support**: Der Standardsupport ist beendet, der erweiterte Support läuft noch. **Enddatum** nennt das Ende des Standardsupports. Fahren Sie mit der Maus über den Status oder öffnen Sie die Zeile, um zu sehen, bis wann der erweiterte Support läuft.
- **Endet bald**: Der Support endet innerhalb des Zeitraums.

**Was ein Element betrifft**: Klicken Sie auf eine Zeile, um rechts einen Bereich mit den Servern und Anwendungen hinter ihren Zählern sowie den Projekten, Anfragen und Aufgaben zu öffnen, die sie behandeln. Jeder Name öffnet seinen Datensatz. Der Name oben im Bereich öffnet den Datensatz des Elements. Schließen Sie den Bereich, um zur Liste an derselben Stelle zurückzukehren.

- Eine Technologieversion betrifft die Server, auf denen sie installiert ist, und die Anwendungen, die sie deklarieren oder auf einem Server gehostet werden, der sie trägt (einschließlich der virtuellen Maschinen in einem solchen Server).
- Ein Betriebssystem betrifft die Server, die diese Version nutzen, die Anwendungen, die auf ihnen und auf dem, was sie enthalten, bereitgestellt sind, und die Anwendungen, die es in ihrem Reiter **Betrieb** angeben. Der Link oben in seinem Bereich öffnet die Technologie.
- Eine Hardware betrifft ihre Server, was diese enthalten, und die Anwendungen, die auf all diesen bereitgestellt sind. Die Hardware selbst ist keiner ihrer Server.
- Eine Anwendung betrifft die Server, auf denen sie bereitgestellt ist. Bei einem Cluster sind das der Cluster und seine Mitglieder in Betrieb.

Die Server einer Technologie oder eines Betriebssystems werden wie in der Spalte **Server** der [Technologieliste](technologies.md) gezählt: die Server in Betrieb, auf denen die Version installiert ist, ohne Cluster. Die Server einer Hardware sind die Assets, die sie trägt, ohne Cluster. Die Anwendungen eines Clusters zählen weiterhin.

### Bearbeitet durch

Die Spalte **Bearbeitet durch** zeigt, was jede Frist behandelt: Projekte, Anfragen und Aufgaben. Sie ordnen sie selbst zu, denn ein mit einer Technologie verknüpftes Projekt sagt weder, warum es verknüpft ist, noch welche Version es betrifft.

Was Sie wählen:

- **Eine Aufgabe**: für eine einfache Arbeit.
- **Eine Anfrage**: wenn die Arbeit durch die Genehmigung und die Roadmap gehen muss.
- **Ein Projekt**: wenn die Arbeit bereits beschlossen ist.

**Zuordnen**: Klicken Sie in der Spalte oder im Bereich auf **+**. Dann haben Sie zwei Möglichkeiten:

- Suchen Sie unter den offenen Projekten, Anfragen und Aufgaben nach Name oder Referenz und wählen Sie einen Eintrag.
- Oder wählen Sie unter der Liste **Neue Aufgabe**, **Neue Anfrage** oder **Neues Projekt**. Der Name lautet zum Beispiel „Supportende: PostgreSQL 14“ oder so, wie Sie ihn eingegeben haben.

**Erstellen**: Es öffnet sich ein bereits ausgefülltes Fenster, und ein Klick auf **Erstellen** genügt:

- Name und Datum. Ändern Sie sie bei Bedarf.
- **Server** und **Anwendungen**: was das Element berührt, alles angehakt. Entfernen Sie die Haken bei allem, was dieses Projekt, diese Anfrage oder diese Aufgabe nicht behandelt. Das Kästchen über jeder Liste hakt die ganze Liste an oder ab.

Was Sie erstellen, wird mit den angehakten Servern und Anwendungen verknüpft und der Frist zugeordnet.

Vorgeschlagen wird das Datum der Frist, wenn es noch in der Zukunft liegt: als Fälligkeitsdatum einer Aufgabe, als Ziellieferdatum einer Anfrage, als Frist eines Projekts. Während des erweiterten Supports ist das das Ende des erweiterten Supports.

Ordnen Sie so viele zu, wie Sie brauchen, gleich welcher Art: zum Beispiel ein Projekt für die Produktionsserver und eine Aufgabe für den letzten Testserver. Die Zuordnung gilt nur für diese eine Frist: Eine andere Version derselben Technologie oder das andere Datum derselben Hardware behält jeweils die eigenen Zuordnungen.

**Umwandlungen werden für Sie verfolgt**: Wenn eine zugeordnete Anfrage genehmigt und [in ein Projekt umgewandelt](portfolio-requests.md#eine-anfrage-in-ein-projekt-umwandeln) wird, ersetzt das Projekt sie im Bericht, mit dem Hinweis „Aus REQ-12“. Ist die Anfrage mit mehreren Projekten verknüpft, erscheinen alle. Eine [in eine Anfrage umgewandelte](tasks.md#eine-aufgabe-in-eine-anfrage-umwandeln) Aufgabe wird ebenso verfolgt. Sie müssen nichts erneut zuordnen.

Die Spalte nennt den Datensatz, der die Frist behandelt, oder zählt sie nach Art, wenn es mehrere sind. Fahren Sie mit der Maus darüber, um Namen und Daten zu sehen.

**Was die Spalte sagt**:

- **Nichts geplant**: Nichts Offenes behandelt die Frist.
- **Anfrage offen**: Nur Anfragen behandeln sie, und noch keine ist umgewandelt.
- **Endet zu spät**: Mindestens ein Eintrag endet nach dem Supportende. Gelesen wird das geplante Ende eines Projekts, das Ziellieferdatum einer Anfrage oder das Fälligkeitsdatum einer Aufgabe. Es zählt der Eintrag, der zuletzt endet. Solange der erweiterte Support läuft, wird mit dem Ende des erweiterten Supports verglichen. Ein Element, das bereits ohne Support ist, trägt diesen Hinweis nie.
- **Geplant**: Ein Projekt oder eine Aufgabe behandelt sie, und kein Datum liegt zu spät.

Ein Projekt oder eine Aufgabe im Status **Erledigt** oder **Abgebrochen** zählt nicht mehr, ebenso wenig eine Anfrage im Status **Abgelehnt**. Stammte diese Anfrage aus einer noch offenen Aufgabe, zählt die Aufgabe wieder. Wenn nichts anderes offen ist, steht die Zeile wieder auf **Nichts geplant**, solange das Element noch im Einsatz ist.

**Nicht abgedeckte Server**: Bei einer Technologie oder einem Betriebssystem vergleicht Kadratis die Server der Zeile mit denen, die mit den zugeordneten Projekten, Anfragen und Aufgaben verknüpft sind. Sind Server mit keinem dieser Einträge verknüpft, nennt die Spalte ihre Anzahl, zum Beispiel „2 Server nicht abgedeckt“. So decken Sie sie ab:

- Verknüpfen Sie sie mit einem der bereits zugeordneten Projekte, Anfragen oder Aufgaben: Öffnen Sie die Zeile und klicken Sie am Ende des Eintrags auf das Verknüpfungssymbol. Die noch fehlenden Server und Anwendungen sind im Fenster angehakt, die bereits verknüpften bleiben unverändert.
- Oder ordnen Sie ihnen ein weiteres Projekt, eine weitere Anfrage oder eine weitere Aufgabe zu, oder erstellen Sie sie.

Verknüpfungen, die Sie auf der Seite des Projekts, der Anfrage oder der Aufgabe hinzufügen oder entfernen, zählen ebenfalls. Auch was Sie nicht lesen dürfen, zählt mit. Eine Anwendung und eine Hardware werden als Ganzes behandelt: Für sie werden keine Server gezählt.

**Öffnen Sie die Zeile**, um Folgendes zu sehen:

- **Bearbeitet durch**: jedes Projekt, jede Anfrage oder jede Aufgabe mit Status, Datum und, bei einer Technologie oder einem Betriebssystem, der Anzahl der verknüpften Server, zum Beispiel „3 von 8 Servern“. Das Verknüpfungssymbol verknüpft weitere Server und Anwendungen damit. Das Kreuz am Ende der Zeile hebt die Zuordnung auf. Bei einem Projekt, das aus einer Anfrage stammt, hebt das Kreuz die Zuordnung der Anfrage auf.
- **Weitere verknüpfte Projekte und Anfragen**: diejenigen, die aus einem anderen Grund mit dem Element oder mit den in der Zeile gezählten Servern verknüpft sind. Bei Servern nennt die Zeile deren Anzahl. Sie zählen nicht in der Spalte. Wenn einer dieser Einträge die Frist behandelt, klicken Sie in seiner Zeile auf **Zuordnen**.
- **Server**: Diejenigen, die nichts abdeckt, tragen den Hinweis **Nicht abgedeckt**.

**Verknüpfungen mit dem Element**: Das Zuordnen verknüpft das Projekt, die Anfrage oder die Aufgabe auch mit der Anwendung oder dem Asset. Bei einer Technologie oder einem Betriebssystem wird nur ein Projekt mit der Technologie verknüpft. Wenn Sie die Zuordnung aufheben, bleibt diese Verknüpfung bestehen. Das Entfernen der Verknüpfung im Reiter **Beziehungen** hebt keine Zuordnung zur Frist auf.

**Rechte**:

- Um hier Projekte, Anfragen oder Aufgaben zu sehen, benötigen Sie das Recht, alle zu lesen, für jede Art einzeln: `portfolio_projects:reader`, `portfolio_requests:reader` oder `tasks:reader`. Ein Business Contributor, der nur das liest, woran er beteiligt ist, hat es nicht.
- Was Sie nicht lesen dürfen, wird ohne Namen gezählt, zum Beispiel „2 Elemente, auf die Sie keinen Zugriff haben“. Der Stand der Zeile beruht dann auf dem, was Sie lesen dürfen. Wenn Sie nichts von dem lesen dürfen, was zugeordnet ist, lautet er **Für Sie nicht sichtbar**.
- Wenn Sie keine der drei Arten lesen dürfen, erscheinen die Spalte und ihr Filter nicht.
- Um zuzuordnen oder eine Zuordnung aufzuheben, benötigen Sie außerdem `infrastructure:member` oder, bei einer Anwendung, `applications:member`. Um etwas aus der Zeile zu erstellen, benötigen Sie zusätzlich das Recht, diese Art von Datensatz zu erstellen. Um weitere Server zu verknüpfen, benötigen Sie das Recht, dieses Projekt, diese Anfrage oder diese Aufgabe zu bearbeiten.

Das Zuordnen und das Aufheben erscheinen im Verlauf des Elements und in dem des Projekts, der Anfrage oder der Aufgabe.

## Fehlende Daten

Die Liste **Fehlende Daten** zeigt die Datensätze, die zu ergänzen sind, damit die Fristen stimmen. Sie lässt sich nach **Fehlende Daten**, **Datensatz**, **Verknüpft mit** und **Version** sortieren und filtern; **Spalten auswählen** fügt **Datensatztyp** hinzu. Klicken Sie auf eine Zeile, um den Datensatz zu öffnen.

| Fehlende Daten | Was es bedeutet |
|---|---|
| **Gehostete Anwendung ohne Server** | Eine On-Premises oder in einer Private Cloud gehostete Anwendung hat keinen Server auf einer Bereitstellung in Betrieb |
| **Virtuelle Maschine ohne Host** | Kein Asset enthält diese virtuelle Maschine |
| **On-Premises-Technologie auf keinem Server** | Eine Technologie mit einem Hosting-Typ vor Ort (On-Premise, Colocation) läuft auf keinem Server |
| **Technologie ohne Hosting-Typ der IT-Einstellungen** | Der Hosting-Typ der Technologie steht nicht mehr in der Liste **Hosting-Typen** der Einstellungen. Wählen Sie bei der Technologie einen anderen |
| **Datenbankserver ohne Datenbanktechnologie** | Ein Server hat eine Datenbankrolle für eine Anwendung, trägt aber keine Technologie der Familie **Datenbank** |
| **Anwendung mit SSO ohne Identitätstechnologie** | Eine Anwendung nutzt SSO und hat keine Technologie der Familie **Verzeichnis und Identität** |
| **Technologieverknüpfung ohne Version** | Ein Server oder eine Anwendung nutzt eine Technologie, ohne die Version anzugeben |
| **Version im Einsatz ohne Supportende-Datum** | Der Bericht kann nicht sagen, wann diese Version endet |

Die Zeilen zu Anwendungen erfordern das Recht, Anwendungen zu lesen.

## Export

**Exportieren** lädt die angezeigte Liste als CSV- oder Excel-Datei herunter: die Zeilen, die Zeitraum, Filter und Suche übrig lassen, in der Reihenfolge der Liste und mit den Spalten, die Sie sehen. Die Spaltenköpfe folgen der Sprache Ihres Bildschirms, und Datumsangaben sind in der Excel-Datei echte Datumswerte; sie fügt ein Blatt **Parameter** mit den Filtern hinzu. **Element** und **Datensatz** ergeben je zwei Spalten: die Referenz und den Namen. **Bearbeitet durch** ergibt vier Spalten: **Bearbeitet durch: Referenzen**, **Bearbeitet durch: Namen**, **Für Sie nicht sichtbar** (wie viele weitere Sie nicht lesen dürfen) und **Bearbeitung** (der Stand). Die Schaltfläche ist ausgegraut, bis die angezeigte Liste geladen ist. Siehe [CSV- und Excel-Dateien](csv-files.md).

## Den Assistenten fragen

[Kad](ai-assistant.md) liest beide Listen, **Fristen** und **Fehlende Daten**, mit denselben Rechten wie der Bericht. Es nennt jedes Element mit seiner Referenz (`APP-4`, `AST-12`, `TEC-3`) und liest einen Zeitraum auf einmal: 6, 12, 24 oder 36 Monate. Kad listet die Fristen 30 auf einmal und kann die folgenden Seiten lesen; seine Anzahlen und Summen decken jede Frist ab. Wenn Sie keine Anwendungen lesen dürfen, sagt Kad, dass es die Zeilen der Anwendungen ausgelassen hat.

Kad liest auch, was jede Frist behandelt: die Projekte, Anfragen und Aufgaben, ihre Referenzen und Namen, den Stand der Frist und die nicht abgedeckten Server. Die weiteren verknüpften Projekte und Anfragen nennt es getrennt. Es kann die Fristen danach filtern und zählen. Es sagt, wenn einige davon außerhalb Ihrer Rechte liegen.

Mit Ihrer Genehmigung ordnet Kad ein Projekt, eine Anfrage oder eine Aufgabe einer Frist zu oder hebt die Zuordnung auf, mit denselben Rechten wie auf der Seite.

Kad kann auch Versionen von Technologien hinzufügen und ihre Supportdaten korrigieren, mit Ihrer Genehmigung. Das Supportende einer Anwendung ist ein Feld der Anwendung: Kad ändert es, wie es die Anwendung ändert, mit den Rechten der Seite [Anwendungen](applications.md).

Fragen Sie zum Beispiel: „Welche Anwendungen erreichen in den nächsten sechs Monaten ihr Supportende?“, „Fristen zum Supportende der nächsten zwölf Monate nach Typ“, „Für welche Supportenden ist nichts geplant?“, „Welche Server deckt kein Projekt und keine Aufgabe ab?“, „Ordne PRJ-12 dem Supportende von PostgreSQL 14 zu“, „Welche Datensätze muss ich für den Bericht zum Supportende vervollständigen?“, „Die Version 16 von PostgreSQL endet im Support am 31.12.2028“ oder „Lösche das Ende des erweiterten Supports der Version 14 von TEC-3“.

## Tipps

- **Zuerst die fehlenden Daten klären**: Ein Server ohne seine Technologien oder eine Version ohne Datum erscheint nie in den Fristen.
- **24 Monate vorausschauen**: Stellen Sie **Zeitraum** auf 24 Monate und **Bearbeitet durch** auf **Nichts geplant**. Die Liste zeigt die Elemente, die noch eine Entscheidung brauchen, rechtzeitig für die Budgetplanung. Erstellen Sie die Aufgabe, die Anfrage oder das Projekt direkt aus der Zeile.
- **Den Katalog nutzen**: Aus dem Katalog hinzugefügte Technologien bringen ihre Supportende-Daten mit. Sie stammen von endoflife.date oder, für die von Kadratis gepflegten Produkte, von den offiziellen Seiten des Herstellers (siehe [Versionen aus dem Katalog](technologies.md#versionen-aus-dem-katalog)).
