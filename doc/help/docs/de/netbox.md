# Netbox-Synchronisierung

[Netbox](https://netboxlabs.com/docs/netbox/) beschreibt Ihre physische und virtuelle Infrastruktur: Geräte, virtuelle Maschinen, Racks, Standorte, Adressen. Kadratis liest dieses Inventar und hält seine eigenen Assets damit im Einklang.

Die Aufteilung der Zuständigkeiten ist bewusst gewählt. Netbox bleibt die Referenz für die dort beschriebenen Geräte. Der Name, die Seriennummer, die Rack-Position oder die primäre Adresse kommen also immer von dort. Kadratis führt die fachliche Ebene rund um jedes Asset: Umgebung, Anwendungen, Verträge und Kosten, Support, Termine, Beziehungen, Notizen. Sie tippen das Inventar nicht mehr ab und behalten alles, was Netbox nicht kennt.

## Wo Sie es finden

- Modul: **IT-Landschaft**
- Pfad: **IT-Landschaft > Inventarimport**, Ansicht **Netbox**, zum Prüfen und Anwenden. Die Zuordnungen stehen unter **IT-Landschaft > Einstellungen**, Tab **Netbox**.
- Route: `/it/inventory?source=netbox` für die Prüfung, `/it/settings/netbox` für die Zuordnungen. Die frühere Adresse `/it/netbox` öffnet die Prüfung, und `/it/settings?tab=netbox` öffnet den Tab.
- Verbindungseinstellungen: **Administration > Integrationen**
- Berechtigung: `infrastructure:admin`, für die Verbindungskarte, die Prüfung und den Tab **Netbox**. Mit dieser Berechtigung erscheint der Eintrag **Einstellungen** im Menü der IT-Landschaft, auch wenn Sie die Listen des Tabs **Listen** nicht sehen.
- Verfügbar in der Cloud und in der On-Premise-Edition. Es gibt kein Feature-Flag, das aktiviert werden muss.

---

## Bevor Sie beginnen

**Eine Netbox-Instanz, die Kadratis erreichen kann.** Kadratis ruft Netbox vom Server aus auf, nicht aus Ihrem Browser. Die Adresse, die Sie eintragen, muss dort auflösbar sein und antworten, wo Kadratis läuft. In der Cloud-Edition muss diese Adresse öffentlich sein: Eine private oder interne Adresse wird beim Speichern der Verbindung abgelehnt und ebenso vor jedem Aufruf. In der On-Premise-Edition ist eine Adresse in Ihrem eigenen Netz genau das, was erwartet wird.

**Ein API-Token mit Leserechten.** Öffnen Sie in Netbox oben rechts das Benutzermenü, dann **API tokens**, und legen Sie eines an. Ein Token mit reinen Leserechten genügt: Kadratis schreibt nie etwas nach Netbox zurück. Geben Sie dem Token eine Beschreibung, damit Sie es später wiedererkennen, und tauschen Sie es so regelmäßig aus wie jede andere Zugangsinformation eines Dienstes.

**Eine Entscheidung zum Zertifikat.** Wenn Ihre Netbox-Instanz ein Zertifikat verwendet, dem Kadratis nicht vertraut (typischerweise ein selbst signiertes oder internes Zertifikat), können Sie **Zertifikatsfehler ignorieren** aktivieren. Die Verbindung bleibt verschlüsselt, das Zertifikat wird aber nicht mehr geprüft. Nutzen Sie das nur für ein Zertifikat, das Sie kennen und dem Sie vertrauen, in einem Netz, das Sie kontrollieren. Installieren Sie bei einer öffentlichen Netbox-Instanz stattdessen ein vertrauenswürdiges Zertifikat.

---

## Kadratis mit Netbox verbinden

Gehen Sie zu **Administration > Integrationen** und öffnen Sie die Karte **Netbox-Inventar**.

| Feld | Was einzutragen ist |
|-------|---------------|
| **Netbox-Synchronisierung aktivieren** | Der Hauptschalter. Ist er aus, ruft Kadratis Netbox nie auf, weder manuell noch nach Zeitplan. |
| **Netbox-Adresse** | Die Adresse, mit der Sie Netbox im Browser öffnen, zum Beispiel `https://netbox.example.com`. Leeren und speichern Sie sie, um die Verbindung zu entfernen. |
| **API-Token** | Das Token, das Sie in Netbox angelegt haben: Öffnen Sie oben rechts das Benutzermenü, dann **API tokens**. Ein Token mit reinen Leserechten genügt. Ein gespeichertes Token wird nie wieder angezeigt: Das Feld zeigt Punkte, daneben **Ersetzen**, um ein neues einzugeben. Eine neue Adresse leert das gespeicherte Token: Das Feld fragt es erneut ab. |
| **Anfrage-Timeout (Sekunden)** | Wie lange auf Netbox gewartet wird, bevor abgebrochen wird, zwischen 5 und 120. Für 30 Sekunden leer lassen. |
| **Umgebung für neue Assets** | Gilt für die Assets, die diese Integration anlegt. Danach wird sie nie geändert. |
| **Zertifikatsfehler ignorieren** | Standardmäßig aus. Siehe oben. |
| **Automatische Synchronisierung** | Läuft stündlich und wendet die Änderungen selbstständig an. Lassen Sie sie aus, bis Ihr erster Lauf stimmig aussieht. |

Das Info-Symbol neben einem Feld sagt, wo Sie seinen Wert finden.

**Testen** führt mit den Werten auf der Karte, gespeichert oder nicht, einen reinen Leseaufruf aus, sobald Adresse und Token eingetragen sind. Die Statuszeile oben rechts auf der Karte nennt das Ergebnis: „Letzter Test erfolgreich am …“ mit der gefundenen Netbox-Version oder den Grund des Fehlschlags. Führen Sie den Test nach jeder Änderung der Adresse oder des Tokens aus. Ein Test der gespeicherten Werte bleibt erhalten und erscheint wieder, wenn Sie zur Seite zurückkehren, mit der Version oder dem Grund; ein Test nicht gespeicherter Werte bleibt sichtbar, bis Sie die Seite verlassen. Ohne Test zeigt die Statuszeile **Gespeichert, noch nicht getestet** oder **Nie getestet**, und **Änderungen nicht gespeichert**, solange die Karte Änderungen enthält. **Speichern** ist verfügbar, sobald sich etwas geändert hat. Sind die Einstellungen gespeichert, bietet die Karte den Link **Synchronisierung einrichten** an, der Sie zum Tab **Netbox** unter **IT-Landschaft > Einstellungen** führt.

**Die Verbindung entfernen.** Leeren Sie die Adresse, speichern Sie und bestätigen Sie. Kadratis löscht die Adresse und das Token, schaltet die Verbindung und die automatische Synchronisierung aus und schreibt einen Eintrag ins Audit-Protokoll. Importierte Assets bleiben mit ihrer Verknüpfung zu Netbox erhalten, ebenso Ihre Zuordnungen, außer denen der Cluster. Bei einer neuen Verbindung ordnen Sie die Cluster erneut zu, und sie beginnt wieder mit einer Synchronisierung, die Sie selbst anwenden, bevor der stündliche Lauf weitergeht.

---

## Auswählen, was importiert wird

Der Tab **Netbox** unter **IT-Landschaft > Einstellungen** enthält vier Tabellen. Die ersten beiden bestimmen den gesamten Umfang des Imports.

- **Netbox-Rolle > Asset-Typ**. Jede Geräterolle, die Netbox kennt, erhält einen Asset-Typ oder **Nicht importieren**.
- **Netbox-Standort > Standort**. Jeder Netbox-Standort erhält einen Ihrer Standorte oder **Nicht importieren**.

Alles, was auf **Nicht importieren** steht, wird übersprungen: Die zugehörigen Objekte werden nie angelegt, nie aktualisiert und nie als fehlend gemeldet. So lassen Sie Steckdosenleisten, Patchpanels oder einen Laborstandort weg und importieren trotzdem die Server daneben.

Ein Asset-Typ, der einer Rolle zugeordnet ist, gilt als verwendet, solange die Zuordnung gespeichert ist. Die Liste **Asset-Typen** unter **IT-Landschaft > Einstellungen** nennt die Netbox-Rollenzuordnungen unter seinen Verwendungen und entfernt ihn nicht, und das Wiederherstellen der Standardlisten behält ihn bei. Ändern Sie zuerst die Zuordnung.

Bei den Rollen steht eine zusätzliche Zeile: **Virtuelle Maschinen**. Jede virtuelle Maschine in Netbox läuft über diese eine Zeile, unabhängig von der Rolle, die Netbox ihr gibt. Eine Entscheidung deckt also alle ab. Eine virtuelle Maschine übernimmt den Standort ihres Clusters, wenn sie selbst keinen trägt.

Jede Zeile zeigt, wie viele Geräte und virtuelle Maschinen sie umfasst, damit Sie sehen, worum es bei einer Auswahl geht. Wenn ein Netbox-Name eindeutig einem Ihrer Namen entspricht, ist die Zeile vorbelegt und mit **Vorschlag** gekennzeichnet. Ein Vorschlag ist nur ein Vorschlag: Nichts wird verwendet, bevor es gespeichert ist. Eine Auswahl speichert sich, sobald Sie sie treffen. Ein Vorschlag wird erst gespeichert, wenn Sie ihn übernehmen. Solange Vorschläge warten, zeigt ein Hinweis oben im Tab an, wie viele es sind, mit **Vorschläge übernehmen** daneben. Solange keine Rolle oder kein Standort gespeichert ist, sagt die Prüfung das und führt Sie zu diesem Tab zurück.

Wird ein Netbox-Standort zugeordnet, werden seine Netbox-Locations als Unterstandorte des gewählten Standorts übernommen. Nur die Locations der ersten Ebene dieses Netbox-Standorts, und nur die, in denen tatsächlich ein importiertes Gerät steht. Ein Gerät, das tiefer steht, in „Gebäude A > Etage 1 > Raum 101“, wird „Gebäude A“ zugeordnet: Kadratis erfasst, wo sich ein Gerät befindet, auf der Ebene eines Standorts und eines Gebäudes, nicht eines Raums. Dafür gibt es nichts zu konfigurieren.

### Betriebssysteme

Die dritte Tabelle ordnet jeder Netbox-Plattform eine Technologie zu. Netbox sagt „Debian 12“, wo Ihre Technologien Debian mit der Version „12 (Bookworm)“ führen, und hier werden beide zusammengebracht. Jede Zeile zeigt, wie viele Objekte diese Plattform nutzen.

Die Liste bietet Ihre Technologien der Familie **Betriebssystem** an, allein und mit jeder ihrer Versionen, danach die Betriebssysteme des Technologiekatalogs, die Sie noch nicht hinzugefügt haben. Gespeichert wird der Name der Technologie, mit ihrer Version, wenn Sie eine wählen. Beim nächsten Lauf erfasst Kadratis diese Technologie und Version als Betriebssystem des Servers und fügt Ihren Technologien einen Katalogeintrag hinzu, wenn Sie einen gewählt haben.

Die Zeilen sind vorbelegt, wenn Kadratis die Antwort erkennt: derselbe Name oder die einzige Auswahl, deren Name mit dem Plattformnamen beginnt. „Debian 12“ schlägt „Debian 12 (Bookworm)“ vor. Wie bei den anderen Tabellen zählt ein Vorschlag erst, wenn er gespeichert ist.

Diese Tabelle ist kein Filter. Eine Plattform, die auf **Keine Zuordnung** bleibt, hält nie etwas vom Import ab. Das Gerät kommt herein, und sein Betriebssystem bleibt genau so, wie es ist. Ordnen Sie die Plattform später zu, und der nächste Lauf füllt das Feld.

Netbox vergibt Leserechte je Objekttyp. Ein Token, das Geräte, Rollen und Standorte lesen darf, kann bei den Plattformen trotzdem abgewiesen werden. Rollen und Standorte funktionieren weiter, und der Import ist davon nicht betroffen. Nur dieser Abschnitt bleibt leer, und er nennt den Grund.

### Cluster { #clusters }

Der Abschnitt **Cluster** ordnet jedem Netbox-Cluster einen Cluster in Ihrem Arbeitsbereich zu: ein Asset, das als Cluster markiert und in Betrieb ist. Jede Zeile zeigt, wie viele virtuelle Maschinen der Netbox-Cluster enthält. Ein Cluster mit demselben Namen wird vorgeschlagen, und wie überall zählt ein Vorschlag erst, wenn er gespeichert ist.

Beim nächsten Lauf wird jede virtuelle Maschine eines zugeordneten Clusters zu den Beziehungen **Enthält** des entsprechenden Clusters hinzugefügt. Eine auf dem Cluster installierte Technologie erreicht dann die Maschine und die darauf gehosteten Anwendungen. Eine Maschine, bei der sich nur der Cluster ändert, erscheint unter **Zu aktualisieren**, mit einer Zeile **Cluster**. Eine Maschine, die der Lauf anlegt, kommt sofort in ihren Cluster.

Wenn ein Mitglieds-Host des zugeordneten Clusters die Maschine heute enthält, ersetzt ihre Zuordnung zum Cluster die Verknüpfung des Hosts. Die Prüfung zeigt das in der Zeile der Maschine, mit einer Zeile **Platzierung** vom Host zum Cluster. Siehe [Virtuelle Maschinen auf einem Cluster](assets.md#virtual-machines-on-a-cluster).

Abgesehen davon fügt der Import nur hinzu:

- Eine Maschine, die bereits in einem anderen Cluster ist, bleibt dort. Das Fenster **Was sich ändert** weist vor dem Anwenden darauf hin, damit Sie diese Beziehung von Hand entfernen können, wenn sie veraltet ist.
- Wenn Sie eine Zuordnung ändern, kommen die Maschinen in den neuen Cluster und bleiben im alten.
- Eine Maschine, die Sie aus ihrem Cluster nehmen, kommt beim nächsten Lauf zurück, solange sie in diesem Netbox-Cluster ist und die Zuordnung besteht. Um sie dauerhaft herauszunehmen, entfernen Sie zuerst die Zuordnung, dann die Beziehung.

Ein Netbox-Cluster, der auf **Keine Zuordnung** bleibt, ordnet nichts zu und blockiert den Import nicht. Das Fenster **Was sich ändert** erwähnt ihn einmal. Eine Zuordnung zu einem Asset, das gelöscht, ausgemustert oder kein Cluster mehr ist, ordnet ebenfalls nichts zu, und jeder Lauf meldet sie als Warnung. Sie hindert Sie nicht daran, die anderen Zuordnungen zu speichern.

Die Hosts werden nicht zugeordnet: Die Mitglieder eines Clusters verwalten Sie weiterhin selbst auf der Seite des Clusters. Kann das API-Token keine Cluster lesen, sagt der Abschnitt das, und der Rest des Tabs funktioniert weiter.

---

## Die erste Synchronisierung

Klicken Sie im Tab **Netbox** auf **Jetzt synchronisieren**, oder öffnen Sie **IT-Landschaft > Inventarimport** und wählen Sie **Netbox**. Kadratis liest Netbox und zeigt, was es gefunden hat, ohne etwas zu schreiben. **Netbox neu lesen** aktualisiert die Listen.

Die Objekte sind auf vier Listen verteilt.

**Zu entscheiden**

- **Zu entscheiden**: Objekte, über die Kadratis nicht allein entscheidet. Mit ihnen geschieht nichts, bis Sie sie klären.
- **Konnten nicht gespeichert werden**: Objekte, die ein früherer Lauf nicht schreiben konnte, mit dem Grund. Sie werden beim nächsten **Anwenden** erneut versucht.
- **Fehlt in Netbox**: Assets, die ein früherer Lauf verknüpft hat und deren Netbox-Objekt verschwunden ist. Siehe [Fehlt in Netbox](#fehlt-in-netbox).

**Bereit**

- **Anzulegen**: Objekte ohne Gegenstück in Ihrem Arbeitsbereich.
- **Zu aktualisieren**: Objekte, die einem vorhandenen Asset zugeordnet sind und davon abweichen. Jedes listet die Felder auf, die sich ändern, als `vorher → nachher`.
- **Nicht mehr in Netbox**: Assets, deren Objekt gerade verschwunden ist. **Anwenden** vermerkt es, danach entscheiden Sie, was mit dem Asset geschieht.

**Aussortiert** gruppiert die weggelassenen Objekte nach Grund: Rolle nicht zugeordnet, Standort nicht zugeordnet, kein Name in Netbox, von Ihnen ignoriert. Klicken Sie auf einen Grund, um die ersten Namen zu sehen. Was Sie gerade aussortiert haben, steht unter **Von Ihnen ignoriert**, in **Beim nächsten Anwenden ausgelassen**, und **Anwenden** hält diese Wahl fest. **Verknüpft** listet die Objekte auf, die bereits mit einem Asset verbunden sind.

### Die Listen vor dem Anwenden korrigieren

Kadratis erkennt ein Asset an seiner Seriennummer, seinem Hostnamen oder seinem Namen. Ein Gerät, das Sie umbenannt haben und bei dem nichts davon übereinstimmt, erscheint unter **Anzulegen** und würde ein zweites Mal angelegt. Klären Sie das vorher. Ein erster Treffer nennt seine Grundlage („Erkannt an der Seriennummer“), so erkennen Sie einen falschen.

- **Annehmen**: übernimmt das vorgeschlagene Asset, wenn es nur eines gibt.
- **Etwas anderes wählen**: Suchen Sie das richtige Asset oder wählen Sie **Neues Asset**. Ein verknüpftes Objekt wandert zu **Zu aktualisieren** und zeigt, was Netbox an diesem Asset ändert.
- **Aussortieren**: Das Objekt bleibt bei dieser und den nächsten Synchronisierungen außen vor. Kein Asset wird verändert. Es verlässt **Bereit** sofort und steht dann unter **Aussortiert**, Grund **Von Ihnen ignoriert**.
- **Aufheben**: nimmt Ihre Entscheidung zurück.

Wählen Sie mehrere Zeilen aus, um sie zusammen anzunehmen oder auszusortieren. Die Tasten und **Rückgängig** sind dieselben wie bei der Software: siehe [Entscheiden](inventory-import.md#entscheiden). Ein Objekt, das ein früherer Lauf bereits verknüpft hat, hat keine Schaltfläche: Es ist geklärt, und die Zeile zeigt nur, was sich ändert.

Ihre Entscheidungen bleiben im offenen Browser-Tab, bis Sie anwenden. Der Browser warnt Sie, bevor Sie den Tab schließen oder neu laden, denn dabei gehen sie verloren. Einmal angewendet, bleiben sie bestehen: Die automatische Synchronisierung folgt den Verknüpfungen, die Sie gesetzt haben.

### Anwenden

Klicken Sie auf **Anwenden**. Das Fenster **Was sich ändert** nennt die Anzahl der Objekte, die angelegt und aktualisiert werden, die betroffenen Unterstandorte und die Warnungen, zum Beispiel ein Betriebssystem, das Kadratis nicht unter seinen Technologien findet. Klicken Sie im Fenster auf **Anwenden**, um sie zu schreiben. Bereits identische Objekte werden nicht angefasst.

Ein großes Inventar wird in Stapeln von 500 geprüft. Die Schaltfläche heißt dann **Diesen Stapel anwenden**, und der nächste Stapel wird von selbst gelesen, sobald der erste geschrieben ist. Eine Synchronisierung, die Sie starten, legt nur Objekte an oder ändert nur Objekte, die Ihnen gezeigt wurden.

Das Anwenden läuft im Hintergrund. Die Seite verfolgt es und aktualisiert sich am Ende von selbst.

---

## Wie Objekte vorhandenen Assets zugeordnet werden

Ein erster Import in ein bereits gefülltes Kadratis muss die vorhandenen Assets finden, statt sie zu verdoppeln. Kadratis versucht vier Dinge, in dieser Reihenfolge, und hört bei dem ersten auf, das einen Treffer liefert:

1. **Eine bestehende Verknüpfung**. Das Objekt wurde bei einem früheren Lauf bereits einem Asset zugeordnet.
2. **Die Seriennummer**. Sie übersteht eine Umbenennung auf beiden Seiten.
3. **Der Hostname**, ganz genommen. `par-esx-01.example.com` in Netbox ist das Asset, dessen Hostname genau so geschrieben ist. Es ist auch das Asset `par-esx-01`, wenn `example.com` eine Ihrer Domänen ist, denn diese Endung haben Sie selbst hinterlegt.
4. **Der Asset-Name**, ohne Beachtung von Groß- und Kleinschreibung, auf dieselbe Weise gelesen.

Findet ein Schritt genau ein Asset, ist das die Zuordnung. Findet er mehrere, hält Kadratis dort an und legt das Objekt unter **Zu entscheiden** ab, mit den aufgeführten Kandidaten. Auf Verdacht wird nie zusammengeführt.

**Zwei Hinweise sind Vorschläge, nie Zuordnungen.** Wenn keiner der vier Schritte das Objekt identifiziert, sucht Kadratis nach einer Ähnlichkeit, statt sofort anzulegen.

- **Ein Name, der gleich beginnt.** Ein Asset, dessen Name oder Hostname nur zum ersten Teil des Netbox-Namens passt, bis zum ersten Punkt, wird als Kandidat angeboten. In einem Inventar, das Geräte `dl3.robot-15ms.ie2000` nennt, ist dieser erste Teil ein Gebäude und keine Maschine, und ein einziges Asset namens `dl3` würde still die ganze Etage aufsaugen.
- **Eine bereits getragene Adresse.** Ein Asset, das die primäre Adresse des Objekts bereits trägt, wird genauso angeboten. Adressen werden wiederverwendet, unter Cluster-Mitgliedern geteilt oder sind schlicht veraltet.

In beiden Fällen wird das Objekt nicht angelegt. Es geht unter **Zu entscheiden** mit diesem Asset als Vorschlag, unter „Ein Asset hat einen ähnlichen Namen. Entscheiden Sie, ob es dasselbe Gerät ist.“ oder „Ein Asset nutzt die Adresse ... bereits.“, und ein Klick klärt die Sache. Keiner der beiden Hinweise verknüpft je von sich aus, auch dann nicht, wenn nur ein einziges Asset gefunden wird: Eine falsche Verknüpfung ließe Netbox das falsche Asset überschreiben. Die automatische Synchronisierung folgt derselben Regel und schreibt für ein solches Objekt nichts. Ein neues Netbox-Gerät wird also nie unbemerkt zum Duplikat.

Zwei weitere Regeln halten das Ergebnis sauber:

- **Ein Asset gehört zu genau einem Netbox-Objekt**, und umgekehrt. Die Datenbank erzwingt das. Ein Asset, das bereits einem anderen Objekt gehört, ist für alles andere unerreichbar, und das Verknüpfen eines bereits belegten Assets wird mit einer Meldung abgelehnt, die das haltende Objekt nennt. Greifen zwei Netbox-Objekte auf dasselbe freie Asset zu, werden beide Ihnen zur Entscheidung vorgelegt.
- **Ein in Netbox gelöschtes und neu angelegtes Gerät wird wiedererkannt.** Es kommt mit einer neuen Netbox-Kennung zurück. Der alte Datensatz gilt damit als fehlend, gibt sein Asset frei, und das neue Objekt übernimmt es im selben Lauf über den Hostnamen. Hat sich zwischenzeitlich ein anderes Objekt dieses Asset geholt, wird das zurückkehrende Gerät wie ein neues Objekt behandelt.

---

## Welche Felder Netbox verwaltet

| Von Netbox verwaltet | Bleibt Ihnen |
|-------------------|----------------------|
| Name | Umgebung |
| Hostname und Domäne | Notizen und Beschreibung |
| Seriennummer | Termine, Support und Garantie |
| Hersteller und Modell | Verträge und Kosten |
| Rack-Position und Höheneinheit | Anwendungen, die auf dem Asset laufen |
| Primäre IP-Adresse | Verbindungen und andere Beziehungen |
| Betriebssystem | Anhänge, Aufgaben, Vorfälle |
| Lebenszyklus | Alles Übrige am Asset |
| Standort | |
| Unterstandort | |

Bei einem Asset, das mit Netbox verknüpft ist, ist ein verwaltetes Feld mit **Wird von Netbox verwaltet** gekennzeichnet und kann nicht bearbeitet werden. Ändern Sie es in Netbox, und der nächste Lauf übernimmt es. Alles Übrige am Asset bleibt wie gewohnt bearbeitbar.

**Wenn auch das Inventar von GLPI gelesen wird, kommt das Betriebssystem aus GLPI.** Netbox behält die anderen Felder und liefert das Betriebssystem wieder, wenn GLPI den Server nicht mehr sieht. Siehe [GLPI und Netbox zusammen](inventory-import.md#glpi-und-netbox-zusammen).

**Gesperrt werden nur die Felder, die Netbox für dieses Objekt tatsächlich füllt.** Netbox kennt keine Domäne, ein Gerät hat oft keine Plattform und manchmal keine primäre Adresse. Diese Felder bleiben Ihnen zum Ausfüllen, und da eine Synchronisierung nie einen leeren Wert schreibt, wird das, was Sie dort eintragen, nie überschrieben. Die Asset-Seite sagt es in einer Zeile: „Netbox füllt die Felder, die es liefert. Die übrigen können Sie selbst ausfüllen.“

Jeder Lauf aktualisiert diese Liste, auch bei einem Objekt, an dem sich nichts geändert hat. Legen Sie in Netbox eine Plattform an, wird das Betriebssystem beim nächsten Lauf übernommen und ist von da an gesperrt. Ein Asset, das vor diesem Verhalten importiert wurde, behält alle Felder gesperrt, bis es das nächste Mal synchronisiert wird.

Die Asset-Seite trägt außerdem eine Zeile **Quelle**: wann die letzte Synchronisierung stattfand, ein Link **In Netbox öffnen** und ein Hinweis, wenn das Objekt nicht mehr vorhanden ist.

### Regeln, die man kennen sollte

**Ein leerer Netbox-Wert löscht nie einen vorhandenen Wert.** Hat Netbox keine Seriennummer und das Asset eine, bleibt die Seriennummer erhalten. Geschrieben wird nur ein Wert, den Netbox tatsächlich führt.

**Manuelle Änderungen werden korrigiert.** Jeder Lauf vergleicht mit den tatsächlichen Werten am Asset. Ein verwaltetes Feld, das auf anderem Weg geändert wurde, wird beim nächsten Lauf wieder angeglichen.

**Ein Punkt ist nur dann eine Domäne, wenn Sie es sagen.** Ein Netbox-Name wird in Hostname und Domäne geteilt, wenn er auf eine DNS-Endung aus Ihrer Domänenliste in **IT-Landschaft > Einstellungen** endet. Die längste Endung gewinnt, ein Name auf `corp.example.com` nimmt also diese Domäne und nicht `example.com`. Alles andere ist schlicht ein Name: `dl3.robot-15ms.ie2000` wird so, wie er ist, zum Hostnamen, Punkte inbegriffen, und die Domäne bleibt unberührt. Gemeldet wird nichts, denn nichts ist falsch. Damit eine Endung erkannt wird, legen Sie die Domäne in den Einstellungen an. Der nächste Lauf teilt den Namen von selbst.

Assets, die vor dieser Regel importiert wurden und deren Hostname am ersten Punkt abgeschnitten war, werden vom nächsten Lauf wieder angeglichen. Die Korrektur erscheint in der Prüfung als gewöhnliche Hostname-Änderung.

**Umbenennungen werden verstanden.** Ein Unterschied in der Groß- und Kleinschreibung ist keine Umbenennung. Eine Domänenendung, die Sie hinterlegt haben, ebenso wenig: `PAR-ESX-01` und `par-esx-01.example.com` sind dieselbe Maschine wie `par-esx-01`, wenn `example.com` eine Ihrer Domänen ist.

**Der Lebenszyklus folgt einer festen Tabelle.**

| Netbox-Status | Lebenszyklus |
|---------------|-----------------|
| Planned, Staged, Inventory | Vorgeschlagen |
| Active, Offline, Failed, Paused | Aktiv |
| Decommissioning | Veraltet |
| Alles andere | Bleibt unverändert, mit einer Warnung |

**Offline, Failed und Paused bleiben sichtbar.** Der Lebenszyklus bleibt Aktiv, denn das Gerät ist formal weiter in Betrieb. Kadratis merkt sich den Netbox-Status und zeigt ihn als Hinweis an: am Asset neben der Quelle („Netbox-Status: Ausgefallen“), in der Liste **Verknüpft** und unter den Warnungen, die vor dem Anwenden erscheinen. Ändert sich in Netbox nur dieser Status, wird das Asset nicht neu geschrieben.

Eine Synchronisierung setzt ein Asset nie auf **Außer Betrieb**. Geräte außer Betrieb zu nehmen ist eine Entscheidung, die Sie treffen, aus der Liste **Fehlt in Netbox**.

**Die Umgebung wird einmal gesetzt.** Neue Assets erhalten die auf der Integrationskarte gewählte Umgebung. Spätere Läufe fassen sie nie an, Sie können sie also korrigieren, und die Korrektur bleibt bestehen.

**Werte, die Kadratis nicht kennt, werden übersprungen, nie erfunden.** Ein Lebenszyklus-Status ohne Entsprechung, oder ein Betriebssystem ohne Zuordnung unter **Zuordnungen** und ohne Technologie dieses Namens in der Familie **Betriebssystem** oder im Katalog, bleibt unverändert und wird als Warnung gemeldet. Ordnen Sie die Plattform zu oder legen Sie die Technologie an, und starten Sie den Lauf erneut. Eine primäre IPv6-Adresse wird genauso ausgelassen, mit dem Hinweis „Die primäre Adresse ist eine IPv6-Adresse, die noch nicht importiert wird.“

**Unterstandorte werden zwischen Geräten geteilt.** Ein Unterstandort ist eine Zeile an einem Standort, und jedes dort platzierte Asset verweist darauf. Wird die Netbox-Location umbenannt, wird diese eine Zeile umbenannt, sodass alle Geräte, die sie tragen, auf einmal folgen, auch die, die Sie selbst dort eingeordnet haben. Nichts verschiebt sich Asset für Asset.

**Ein von Hand angelegter Unterstandort wird übernommen, nicht verdoppelt.** Hat eine Netbox-Location denselben Namen wie ein Unterstandort, den Sie an diesem Standort bereits verwenden, verknüpft Kadratis die beiden: Ihre Zeile behält ihre Identität, übernimmt die Schreibweise aus Netbox und ist von da an mit **Netbox** gekennzeichnet. Ihre Assets bleiben, wo sie sind.

**Nichts wird je gelöscht.** Eine aus Netbox entfernte Location lässt ihren Unterstandort bestehen, mit den Assets, die ihn tragen. Ein mit Netbox verknüpfter Unterstandort bleibt bearbeitbar: Benennen Sie ihn um oder löschen Sie ihn, und der nächste Lauf gleicht ihn wieder an, wobei er ihn neu anlegt, wenn ein Asset ihn noch braucht.

**Ein Gerät ohne Location behält seinen Unterstandort.** Geschrieben wird nur eine Location, die Netbox tatsächlich meldet, dieselbe Regel wie bei jedem anderen verwalteten Feld. Virtuelle Maschinen erhalten nie einen: Eine virtuelle Maschine in Netbox trägt keine Location.

**Zwei Locations mit demselben Namen an einem Standort.** Netbox erlaubt „Technikraum“ und „technikraum“ nebeneinander, Kadratis nicht. Der zuerst importierte gewinnt, der andere wird als Warnung gemeldet. Dasselbe passiert, wenn zwei Netbox-Standorte demselben Standort zugeordnet sind und beide eine Location desselben Namens führen.

**Wenn Netbox seine Locations nicht zurückgibt**, wird der Lauf mit den Geräten fortgesetzt und jeder Unterstandort unverändert gelassen, mit einem Hinweis darauf vor dem Anwenden. Eine teilweise Zuordnung wäre schlimmer als keine.

**Ein neues Asset übernimmt den Anbieter seines Standorts**, wenn dieser Anbieter in Ihren IT-Einstellungen vorhanden ist, sonst „Sonstige“. Netbox kennt keinen Hosting-Anbieter.

**Ein Lauf, der immer weiter scheitert, hört auf.** Wenn 10 Objekte nacheinander nicht gespeichert werden können, wird der Lauf abgebrochen und als fehlgeschlagen gemeldet, statt die Liste mit Fehlerzeilen zu füllen und am Ende Erfolg zu melden.

**Ein unvollständiger Lesevorgang meldet nie etwas als fehlend.** Hält Netbox mehr Seiten bereit, als Kadratis in einem Lauf liest, wird nichts als fehlend gemeldet, und neben dem Ergebnis steht ein Hinweis.

**Ein Serverneustart blockiert die Seite nicht.** **Jetzt synchronisieren** funktioniert sofort wieder. Ein Lauf, den der Neustart unterbrochen hat, wird als abgebrochen gemeldet.

---

## Automatische Synchronisierung

Aktivieren Sie **Automatische Synchronisierung** auf der Integrationskarte, und Kadratis führt denselben Lauf stündlich aus und wendet die Änderungen ohne Vorschau an. Der Schalter gilt pro Mandant, und nur Mandanten, die ihn aktiviert haben, werden angefahren. Der stündliche Lauf übernimmt nie den ersten Import: Er startet, sobald Sie selbst eine Synchronisierung angewendet haben und diese fehlerfrei beendet wurde. Bis dahin kann der Schalter eingeschaltet sein, ohne dass etwas läuft. Eine Adresse, die auf einen anderen Netbox-Server führt, gilt als neuer erster Import. Jedes Asset wird an seiner Seriennummer erkannt, oder an seinem Namen, wenn es keine hat. Die anderen durchlaufen die Prüfung erneut, und Sie ordnen die Cluster erneut zu. Der stündliche Lauf bleibt auch ausgesetzt, solange eine Prüfung nicht abgeschlossen ist und Objekte auf ihren Stapel warten, denn er würde importieren, was niemand gelesen hat. Er läuft wieder, sobald eine von Ihnen angewendete Synchronisierung nichts mehr warten lässt.

Objekte, die eine Entscheidung brauchen, werden nie automatisch aufgelöst. Sie sammeln sich unter **Zu entscheiden** und warten auf Sie.

Unterstandorte werden auch vom automatischen Lauf angelegt und umbenannt. Ein Mandant, dessen erster Import bereits erledigt ist, erhält sie beim nächsten stündlichen Lauf, ohne vorherige Vorschau.

Ein manueller und ein geplanter Lauf können sich nicht überschneiden: Läuft bereits einer, tut der andere für diesen Mandanten nichts und versucht es später erneut. In der Cloud-Edition wird ein Mandant übersprungen, dessen Abonnement eingefroren ist oder dessen Testphase abgelaufen ist, bis das Abonnement geklärt ist. On-Premise-Installationen sind davon nicht betroffen.

---

## Der Tab Netbox

Der Tab **Netbox** unter **IT-Landschaft > Einstellungen** zeigt den letzten Lauf: wann er stattfand, ob er manuell oder automatisch gestartet wurde, wie lange er dauerte, sein Ergebnis und wie viele Objekte verknüpft sind oder geprüft werden müssen. **Jetzt synchronisieren** öffnet die Prüfung. Darunter stehen die vier Zuordnungstabellen.

## Die Liste Verknüpft

In der Prüfung zeigt **Verknüpft** jedes mit einem Asset verbundene Objekt, mit seinem Typ, seinem Asset, der letzten Meldung und dem Datum, an dem es zuletzt gesehen wurde. Das Suchfeld durchsucht den Netbox-Namen, den Asset-Namen und die Asset-Referenz. Klicken Sie auf den Namen, um das Objekt in Netbox zu öffnen, oder auf das Asset, um seinen Datensatz zu öffnen.

## Fehlt in Netbox

**Kadratis löscht nie ein Asset.** Verschwindet ein Objekt aus Netbox, bleiben das Asset, seine Verknüpfungen und seine Historie genau so, wie sie sind. Das Objekt steht unter **Zu entscheiden**, in **Fehlt in Netbox**:

- **Jetzt stilllegen** setzt den Lebenszyklus des Assets auf Außer Betrieb und lässt alles Übrige unverändert. Sie werden um eine Bestätigung gebeten, dann wird sofort geschrieben, ohne auf **Anwenden** zu warten.
- **Aussortieren** lässt das Asset, wie es ist, und nimmt das Objekt von der Liste.

Unter **Aussortiert**, Grund **Von Ihnen ignoriert**, holt **Aufheben** ein Objekt in die Listen zurück.

Zwei Sicherungen greifen. Es wird nichts als fehlend gemeldet, wenn der Aufruf an Netbox fehlgeschlagen ist oder wenn Netbox ein leeres Inventar geliefert hat: Eine Störung ist keine Außerbetriebnahme. Und ein Asset, dessen Netbox-Objekt verschwunden ist, ist wieder frei, sodass dieselbe Maschine, in Netbox neu angelegt, wieder damit verknüpft wird, statt ein Duplikat zu erzeugen.

---

## Die Kachel auf der Startseite

Für Ihr persönliches Dashboard steht eine Kachel **Netbox-Synchronisierung** bereit. Sie ist standardmäßig aus. Zum Einschalten klicken Sie auf **Startseite anpassen**, dann im Abschnitt **IT-Landschaft** auf **Kachel hinzufügen**, und wählen Sie **Netbox-Synchronisierung**. Siehe [Ihr Dashboard anpassen](my-dashboard.md#customizing-the-budget-section). Die Kachel benötigt `infrastructure:admin`, wie der Rest der Integration.

Die Kachel hält sich zurück, wenn es nichts zu tun gibt: eine Zeile, dass die Synchronisierung aktuell ist, mit dem Zeitpunkt des letzten Laufs. Gibt es etwas zu prüfen, listet sie nur das auf: Objekte zu entscheiden, Assets, die in Netbox fehlen, Fehler oder einen fehlgeschlagenen Lauf. Jede Zeile öffnet die Prüfung, in der Sie es klären.

---

## Fehlerbehebung

| Was Sie sehen | Was es meist bedeutet |
|--------------|-----------------------|
| Netbox hat das API-Token abgelehnt | Das Token wurde beim Einfügen abgeschnitten, ist abgelaufen oder ist auf eine andere Adresse beschränkt. Legen Sie in Netbox ein neues an und speichern Sie es erneut. |
| Diese Adresse zeigt auf ein privates Netz | Die Cloud-Edition erreicht nur öffentliche Adressen. Veröffentlichen Sie Netbox unter einer Adresse, die Kadratis erreichen kann, oder betreiben Sie Kadratis on-premise daneben. |
| Das Netbox-Zertifikat konnte nicht geprüft werden | Netbox zeigt ein Zertifikat, dem Kadratis nicht vertraut. Installieren Sie ein vertrauenswürdiges Zertifikat oder aktivieren Sie **Zertifikatsfehler ignorieren**, wenn das Zertifikat eines Ihrer eigenen ist. |
| Der Netbox-Server hat nicht rechtzeitig geantwortet | Netbox ist langsam, nicht erreichbar oder hinter einer Firewall, die den Aufruf verwirft. Prüfen Sie es vom Kadratis-Server aus und erhöhen Sie dann das Anfrage-Timeout, wenn die Instanz einfach groß ist. |
| Objekte stehen unter **Aussortiert**, Grund „Rolle nicht zugeordnet“ oder „Standort nicht zugeordnet“ | Erwartet für alles, was Sie auf **Nicht importieren** gelassen haben. Wenn Sie sie haben möchten, ordnen Sie die Rolle oder den Standort zu und lesen Sie Netbox neu. |
| Eine Warnung meldet, dass ein Betriebssystem nicht in Ihrem Katalog steht | Die Netbox-Plattform hat keine Zuordnung unter **Zuordnungen > Betriebssysteme**, und ihr Name entspricht keiner Technologie der Familie **Betriebssystem** und keinem Betriebssystem des Katalogs. Ordnen Sie sie dort zu oder legen Sie die Technologie unter **IT-Landschaft > Technologien** an, und führen Sie den Lauf erneut aus. Bis dahin bleibt das Betriebssystem unverändert. |
| „Netbox hat seine Plattformen nicht zurückgegeben“ | Das API-Token darf keine Plattformen lesen. Geben Sie ihm in Netbox die Berechtigung auf `dcim.platform`, oder lassen Sie es: Geräte werden weiterhin importiert, nur die Zuordnung der Betriebssysteme ist nicht möglich. |
| Ein Asset trägt den vollständigen Netbox-Namen als Hostnamen | Der Name endet nicht auf eine DNS-Endung aus Ihrer Domänenliste, deshalb behält Kadratis ihn unverändert. Für einen Namen, dessen Punkte zum Namen gehören, ist das genau das erwartete Ergebnis. Handelt es sich doch um eine Domäne, legen Sie sie unter **IT-Landschaft > Einstellungen** an und führen Sie den Lauf erneut aus. |
| Der Lauf ist nach einer Handvoll Objekte fehlgeschlagen | Zehn Objekte nacheinander konnten nicht gespeichert werden, deshalb wurde der Lauf abgebrochen. Die Ursache ist meist bei allen dieselbe, die Details stehen im Serverprotokoll. |
| „Netbox hat mehr Seiten geliefert als erwartet. Einige Objekte wurden nicht geprüft.“ | Das Inventar ist größer, als ein Lauf liest. Was gelesen wurde, wird angewendet, und nichts wird als fehlend markiert. Grenzen Sie den Umfang unter **Zuordnungen** ein, damit der Lauf das abdeckt, was für Sie zählt. |
| Ein Unterstandort warnt, dass sein Name bereits verwendet wird | Zwei Netbox-Locations dieses Standorts teilen sich den Namen, oder zwei zugeordnete Netbox-Standorte zeigen auf denselben Standort und führen jeweils eine Location dieses Namens. Benennen Sie eine davon in Netbox um oder führen Sie sie dort zusammen. Die Geräte werden in jedem Fall importiert, ohne Unterstandort. |
| „Netbox hat seine Cluster nicht zurückgegeben“ | Das API-Token darf keine Cluster lesen. Geben Sie ihm in Netbox die Berechtigung auf `virtualization.cluster`, oder lassen Sie es: Die Geräte werden weiterhin importiert, nur die Zuordnung virtueller Maschinen zu ihrem Cluster ist nicht möglich. |
| Eine virtuelle Maschine wurde ihrem Cluster nicht zugeordnet | Ihr Netbox-Cluster hat keine Zuordnung unter **Zuordnungen > Cluster**, oder die Zuordnung zeigt auf ein Asset, das ausgemustert oder kein Cluster mehr ist. Korrigieren Sie die Zuordnung und starten Sie den Lauf erneut. |
| „Netbox hat seine Locations nicht zurückgegeben“ | Das API-Token darf keine Locations lesen. Geben Sie ihm in Netbox die Berechtigung auf `dcim.location`, oder lassen Sie es: Der Geräteimport ist davon nicht betroffen. |

---

## Tipps

- **Erst zuordnen, dann synchronisieren.** Die Zuordnung ist der Umfang. Beginnen Sie mit den Rollen und Standorten, bei denen Sie sicher sind, lassen Sie einen Lauf laufen und erweitern Sie danach.
- **Hinterlegen Sie zuerst Ihre DNS-Endungen.** Ein Netbox-Name wird nur dann in Hostname und Domäne geteilt, wenn er auf eine Endung aus **IT-Landschaft > Einstellungen** endet. Legen Sie die Domänen, die Sie nutzen, vor dem ersten Lauf an, dann kommen die Namen bereits geteilt an.
- **Lesen Sie die Listen beim ersten Lauf.** Es ist der einzige Lauf, bei dem jede Zuordnung neu ist, also der eine, den es Zeile für Zeile zu lesen lohnt.
- **Umbenannte Geräte: Prüfen Sie die Liste Anzulegen.** Alles, was Sie dort wiedererkennen, steht kurz davor, verdoppelt zu werden. Verknüpfen Sie es über **Etwas anderes wählen** mit seinem Asset, oder tragen Sie seine Seriennummer oder seinen Hostnamen an diesem Asset nach und klicken Sie auf **Netbox neu lesen**.
- **Pflegen Sie die Seriennummern.** Sie sind das stabilste Zuordnungsmerkmal. Assets mit Seriennummer überstehen Umbenennungen auf beiden Seiten, ohne je unter **Zu entscheiden** zu landen.
- **Warten Sie, bevor Sie den stündlichen Lauf einschalten.** Zwei saubere manuelle Läufe hintereinander, bei denen der zweite nichts mehr zu ändern hat, zeigen, dass Zuordnung und Treffer stimmen.
