# Supportende

Der Bericht Supportende listet, was das Ende seines Supports erreicht hat oder bald erreicht, und was jedes Element betrifft: die Server, auf denen es läuft, und die Anwendungen, die davon abhängen. Er nennt auch die Projekte, die jede Frist behandeln, und Sie können dort eines zuordnen oder erstellen. Eine zweite Ansicht listet die fehlenden Daten, die den Bericht an einer Antwort hindern.

Öffnen Sie ihn über **IT-Landschaft > Supportende**, in der Gruppe **Betrieb**. Sie benötigen `infrastructure:reader`. Die Spalten und Zeilen zu Anwendungen erscheinen nur, wenn Sie auch Anwendungen lesen dürfen. Die Projekte erfordern das Recht, alle Projekte zu lesen (siehe [Projekte](#projekte)).

## Fristen

Die Ansicht **Fristen** zeigt eine Zeile pro Element, dessen Support beendet ist oder innerhalb des Zeitraums endet.

Was der Bericht überwacht:

| Typ | Was endet | Woher das Datum stammt |
|---|---|---|
| **Technologie** | Eine Version im Einsatz auf einem Server in Betrieb oder von einer Anwendung in Betrieb deklariert | Das Ende des Standard- und des erweiterten Supports der Version, auf der [Technologie](technologies.md#ubersicht) |
| **Betriebssystem** | Eine Version eines Betriebssystems, die auf einem Server in Betrieb läuft | Das Ende des Standard- und des erweiterten Supports der Version, an der Technologie der Familie **Betriebssystem** |
| **Anwendung** | Eine Anwendung in Betrieb | Ihr Supportende-Datum |
| **Hardware** | Ein physisches Asset in Betrieb | Sein Lebensende oder das Ende seines Supportvertrags, in der Spalte **Version** angezeigt |

Ausgemusterte Assets, deaktivierte Anwendungen und Versionen, die niemand nutzt, bleiben außen vor.

**Filter**:

- **Typ**: Haken Sie einen oder mehrere der vier Typen an. **Alle Typen** entfernt den Filter.
- **Zeitraum**: 6, 12, 24 oder 36 Monate. Standardmäßig 12 Monate.
- **Projekt**: Haken Sie **Kein Projekt**, **Endet zu spät** oder beides an. **Alle** entfernt den Filter.

**Spalten**: **Typ**, **Element** (öffnet den Datensatz), **Version**, **Enddatum**, **Status**, **Projekt**, **Server** und **Anwendungen** (wie viele jedes Element betrifft).

**Status**:

- **Ohne Support**: Alle Enddaten sind überschritten.
- **Erweiterter Support**: Der Standardsupport ist beendet, der erweiterte Support läuft noch. **Enddatum** nennt das Ende des Standardsupports, und der Status sagt, bis wann der erweiterte Support läuft.
- **Endet bald**: Der Support endet innerhalb des Zeitraums.

**Was ein Element betrifft**: Klicken Sie auf eine Zeile, um die Server und Anwendungen hinter ihren Zählern sowie ihre Projekte aufzuklappen. Jeder Name öffnet seinen Datensatz.

- Eine Technologieversion betrifft die Server, auf denen sie installiert ist, und die Anwendungen, die sie deklarieren oder auf einem Server gehostet werden, der sie trägt (einschließlich der virtuellen Maschinen in einem solchen Server).
- Ein Betriebssystem betrifft die Server, die diese Version nutzen, die Anwendungen, die auf ihnen und auf dem, was sie enthalten, bereitgestellt sind, und die Anwendungen, die es in ihrem Reiter **Betrieb** angeben. Seine Zeile öffnet die Technologie.
- Eine Hardware betrifft ihre Server, was diese enthalten, und die Anwendungen, die auf all diesen bereitgestellt sind. Die Hardware selbst ist keiner ihrer Server.
- Eine Anwendung betrifft die Server, auf denen sie bereitgestellt ist. Bei einem Cluster sind das der Cluster und seine Mitglieder in Betrieb.

Die Server einer Technologie oder eines Betriebssystems werden wie in der Spalte **Server** der [Technologieliste](technologies.md) gezählt: die Server in Betrieb, auf denen die Version installiert ist, ohne Cluster. Die Server einer Hardware sind die Assets, die sie trägt, ohne Cluster. Die Anwendungen eines Clusters zählen weiterhin.

### Projekte

Die Spalte **Projekt** zeigt die offenen Projekte, die jeder Frist zugeordnet sind: die Projekte, die sie behandeln. Sie ordnen sie selbst zu, denn ein mit einer Technologie verknüpftes Projekt sagt weder, warum es verknüpft ist, noch welche Version es betrifft. Ein Projekt ist offen, solange sein Status nicht **Erledigt** oder **Abgebrochen** ist: Ein Projekt im Status **Pausiert** zählt weiterhin.

**Ein Projekt zuordnen**: Klicken Sie in der Spalte **Projekt** auf **+**. Dann haben Sie zwei Möglichkeiten:

- Wählen Sie ein offenes Projekt in der Liste, über seinen Namen oder seine Referenz.
- Oder wählen Sie **Projekt „…“ erstellen**, die letzte Zeile der Liste. Kadratis schlägt einen Namen vor, zum Beispiel „Supportende: PostgreSQL 14“. Geben Sie einen anderen ein, wenn Sie möchten. Das Projekt übernimmt Ihre Klassifizierungsstandards und das Enddatum der Zeile als Frist, wenn dieses Datum noch in der Zukunft liegt. Während des erweiterten Supports ist die Frist das Ende des erweiterten Supports.

Ordnen Sie so viele Projekte zu, wie Sie brauchen: zum Beispiel eines für die Produktionsserver und eines für die anderen. Die Zuordnung gilt nur für diese eine Frist: Eine andere Version derselben Technologie oder das andere Datum derselben Hardware behält jeweils die eigenen Projekte. Das Projekt erscheint auch im Reiter **Beziehungen** des Elements.

**Die Zuordnung eines Projekts aufheben**: Klappen Sie die Zeile auf und klicken Sie auf das Kreuz am Ende der Projektzeile. Das Projekt bleibt mit dem Element verknüpft. Ebenso hebt das Entfernen der Verknüpfung im Tab **Beziehungen** die Zuordnung zur Frist nicht auf.

Was die Spalte sagt:

- **Ein einziges Projekt**: seine Referenz und sein Name. Klicken Sie darauf, um das Projekt zu öffnen.
- **Mehrere Projekte**: ihre Anzahl, zum Beispiel „3 Projekte“.
- **Kein Projekt**: Es ist kein offenes Projekt zugeordnet. Eine Frist, deren Projekte alle erledigt oder abgebrochen sind, erscheint wieder hier, solange das Element noch im Einsatz ist.
- **Endet zu spät**: Mindestens ein zugeordnetes Projekt hat ein geplantes Ende nach dem Supportende. Die Frist ist eingehalten, wenn alle Projekte abgeschlossen sind. Deshalb zählt das Projekt, das zuletzt endet. Solange der erweiterte Support läuft, wird mit dem Ende des erweiterten Supports verglichen. Fahren Sie mit der Maus über den Hinweis, um die geplanten Enden zu lesen. Ein Element, das bereits ohne Support ist, trägt diesen Hinweis nie.

Kadratis weiß nicht, welche Server jedes Projekt abdeckt. Bei einer Technologie oder einem Betriebssystem zeigt die Spalte **Server** den Fortschritt: Ihre Zahl sinkt, wenn Server die Version verlassen.

Klappen Sie die Zeile auf, um Folgendes zu sehen:

- **Zugeordnete Projekte**: jedes Projekt mit seinem Status und seinem geplanten Ende.
- **Weitere verknüpfte Projekte**: die offenen Projekte, die mit dem Element verknüpft, aber dieser Frist nicht zugeordnet sind. Bei einer Technologie oder einem Betriebssystem enthält die Liste auch die Projekte, die mit den in der Zeile gezählten Servern verknüpft sind, und nennt deren Anzahl, zum Beispiel „4 von 6 Servern“. Sie zählen nicht in der Spalte **Projekt**. Wenn eines davon die Frist behandelt, klicken Sie in seiner Zeile auf **Zuordnen**.

Das Budget lesen Sie am Projekt, in seinem Reiter [Kosten](portfolio-projects.md#costs).

Die Spalte, der Filter und die Liste der Projekte erfordern `portfolio_projects:reader`. Ein Business Contributor, der nur die Projekte liest, an denen er beteiligt ist, sieht sie nicht. Um ein Projekt zuzuordnen oder die Zuordnung aufzuheben, benötigen Sie außerdem `infrastructure:member` oder, bei einer Anwendung, `applications:member`. Um eines aus der Zeile zu erstellen, benötigen Sie zusätzlich `portfolio_projects:member`.

Jede Änderung erscheint im Verlauf des Elements und des Projekts.

## Fehlende Daten

Die Ansicht **Fehlende Daten** listet die Datensätze, die zu ergänzen sind, damit die Fristen stimmen. Klicken Sie auf eine Zeile, um den Datensatz zu öffnen.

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

## Export und Druck

**Tabelle exportieren** lädt die angezeigte Liste als CSV- oder Excel-Datei herunter: die Fristen mit dem aktuellen Zeitraum, Typ und Projektfilter oder die fehlenden Daten. Die Spaltenköpfe folgen der Sprache Ihres Bildschirms, und Datumsangaben sind in der Excel-Datei echte Datumswerte; sie fügt ein Blatt **Parameter** hinzu. Wenn Sie die Spalte **Projekt** sehen, enden die Fristen mit vier weiteren Spalten: **Projektreferenzen**, **Projektnamen**, **Spätestes geplantes Ende** und **Projektstatus** (**Kein Projekt**, **Endet zu spät** oder **Projekt zugeordnet**). Sie enthalten die zugeordneten Projekte. Siehe [Berichte](reports.md#export-options). **Drucken / Als PDF speichern** druckt den Bericht.

## Den Assistenten fragen

[Kad](ai-assistant.md) liest beide Ansichten, **Fristen** und **Fehlende Daten**, mit denselben Rechten wie der Bericht. Es nennt jedes Element mit seiner Referenz (`APP-4`, `AST-12`, `TEC-3`) und liest einen Zeitraum auf einmal: 6, 12, 24 oder 36 Monate. Kad listet die Fristen 30 auf einmal und kann die folgenden Seiten lesen; seine Anzahlen und Summen decken jede Frist ab. Wenn Sie keine Anwendungen lesen dürfen, sagt Kad, dass es die Zeilen der Anwendungen ausgelassen hat.

Kad liest auch die offenen Projekte, die jeder Frist zugeordnet sind: ihre Anzahl, ihre Referenzen und Namen, und ob es keines gibt oder ob eines davon zu spät endet. Die weiteren verknüpften Projekte nennt es getrennt. Es kann die Fristen danach filtern und zählen. Den Status und das geplante Ende liest es am Projekt selbst. Wenn Sie nicht alle Projekte lesen dürfen, sagt Kad, dass es die Projekte der Fristen nicht kennt.

Mit Ihrer Genehmigung ordnet Kad ein Projekt einer Frist zu oder hebt die Zuordnung auf, mit denselben Rechten wie auf der Seite.

Kad kann auch Versionen von Technologien hinzufügen und ihre Supportdaten korrigieren, mit Ihrer Genehmigung. Das Supportende einer Anwendung ist ein Feld der Anwendung: Kad ändert es, wie es die Anwendung ändert, mit den Rechten der Seite [Anwendungen](applications.md).

Fragen Sie zum Beispiel: „Welche Anwendungen erreichen in den nächsten sechs Monaten ihr Supportende?“, „Fristen zum Supportende der nächsten zwölf Monate nach Typ“, „Welche Fristen zum Supportende der nächsten 24 Monate haben kein Projekt?“, „Ordne PRJ-12 dem Supportende von PostgreSQL 14 zu“, „Welche Datensätze muss ich für den Bericht zum Supportende vervollständigen?“, „Die Version 16 von PostgreSQL endet im Support am 31.12.2028“ oder „Lösche das Ende des erweiterten Supports der Version 14 von TEC-3“.

## Tipps

- **Zuerst die fehlenden Daten klären**: Ein Server ohne seine Technologien oder eine Version ohne Datum erscheint nie in den Fristen.
- **24 Monate vorausschauen**: Stellen Sie **Zeitraum** auf 24 Monate und **Projekt** auf **Kein Projekt**. Die Liste zeigt die Elemente, die noch ein Projekt brauchen, rechtzeitig für die Planung seines Budgets. Erstellen Sie es direkt aus der Zeile.
- **Den Katalog nutzen**: Aus dem Katalog hinzugefügte Technologien bringen ihre Supportende-Daten mit. Sie stammen von endoflife.date oder, für die von Kadratis gepflegten Produkte, von den offiziellen Seiten des Herstellers (siehe [Versionen aus dem Katalog](technologies.md#versionen-aus-dem-katalog)).
