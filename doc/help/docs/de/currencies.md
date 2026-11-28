# Währungen

Die Seite Währungen (**Budgetverwaltung > Einstellungen > Währungen**) ist der Ort, an dem Sie konfigurieren, wie Währungen in Ihrem Arbeitsbereich gespeichert, angezeigt und umgerechnet werden. Sie steuert die mandantenweite Berichtswährung, die Standardwährung neuer Budgetzeilen und Verträge und optionale Einschränkungen, welche Währungen verwendet werden können.

## Wer sie sehen und ändern kann

Währungen sind eine Budgeteinstellung. Die Seite steht bei den anderen Budgeteinstellungen in den [Budget-Einstellungen](budget-operations.md).

- **Die Seite öffnen**: Budgeteinstellungen und -operationen auf Stufe Leser (`budget_ops:reader`), wie die integrierte Rolle Budget-Mitglied. Ein Leser sieht dieselben Felder und Kurse, schreibgeschützt, ohne den Abschnitt **Vorgänge** und ohne **Kurs eingeben**. Die integrierte Rolle Budget-Leser liest die Budgetzeilen und nicht ihre Einstellungen: Sie sieht die Seite nicht.
- **Einstellungen ändern, die Kurse aktualisieren und manuelle Kurse eingeben**: Budgeteinstellungen und -operationen auf Stufe Administrator (`budget_ops:admin`).
- **Währungen bei Zeilen verwenden**: OPEX- und CAPEX-Benutzer wählen in ihren Zeilenformularen aus den erlaubten Währungen, ohne diese Seite zu öffnen.

Eine Person mit eingeschränktem Datenzugriff sieht die Seite nicht. Das Recht **Einstellungen** der IT-Landschaft gibt keinen Zugriff auf Währungen. Es umfasst nur die Einstellungen der IT-Landschaft.

Für Hintergrundinformationen zu Währungskonzepten und Umrechnungsmechanismen siehe den Leitfaden zur Währungsverwaltung.

## Die Einstellungen

Die drei Währungen werden aus der Liste der ISO-Währungen gewählt: Geben Sie einen Code oder einen Namen ein, zum Beispiel `CHF` oder `Schweizer`, und wählen Sie dann die Währung.

### Berichtswährung
Die **mandantenweite Währung**, die für alle Berichte, Summen und Listenanzeigen verwendet wird. Wenn Sie diese Währung ändern:
  - Werden alle OPEX- und CAPEX-Jahresspalten in die neue Berichtswährung umgerechnet
  - Berechnen sich Summen in Berichten mit der neuen Basis neu
  - **Ihre gespeicherten Zeilendaten bleiben unverändert**: nur Anzeige und Umrechnung sind betroffen

**Beispiel**: Wenn Sie von EUR auf USD wechseln, werden Ihre OPEX-Listensummen in USD angezeigt, aber die gespeicherte Währung jeder Budgetzeile (EUR, GBP usw.) bleibt gleich.

**Tipp**: Wählen Sie eine Berichtswährung, die dem Finanzberichtsstandard Ihres Konzerns entspricht (z. B. EUR für europäische Hauptsitze, USD für US-basierte Gruppen).

### Standardwährung
Die Währung, die beim Erstellen einer neuen Budgetzeile, OPEX oder CAPEX, oder eines neuen Vertrags **vorausgefüllt** wird. Dies schränkt nicht ein, welche Währungen Sie auswählen können. Es spart nur Zeit, indem ein sinnvoller Standard angeboten wird.

**Beispiel**: Wenn der Großteil Ihrer Budgetzeilen und Verträge in EUR geführt wird, setzen Sie dies auf EUR. Benutzer können weiterhin manuell GBP, USD oder jede andere zugelassene Währung auswählen.

### Erlaubte Währungen
Die Währungen, die Benutzer beim Erstellen oder Bearbeiten von OPEX- und CAPEX-Zeilen auswählen können. Das Feld zeigt ihre Codes in einer Zeile, mit **+N**, wenn sie nicht hineinpassen. Öffnen Sie es und kreuzen Sie eine Währung an, um sie hinzuzufügen, oder entfernen Sie das Häkchen, um sie zu entfernen; geben Sie einen Code oder einen Namen ein, um eine zu finden.

  - **Leer (Standard)**: Benutzer können jede ISO-Währung auswählen. Das leere Feld zeigt **Alle Währungen**
  - **Eine Liste** (z. B. EUR, USD, GBP): Nur diese Währungen erscheinen in den Zeilenformularen
  - **Die Berichtswährung und die Standardwährung sind immer erlaubt**: Sobald die Liste eine Währung enthält, fügt Kadratis ihr die Berichtswährung und die Standardwährung hinzu. Ihre Zeilen bleiben angekreuzt und inaktiv, mit dem Grund rechts. Eine neu gewählte Standardwährung wird der Liste hinzugefügt
  - **Zurück zu allen Währungen**: Kreuzen Sie **Alle Währungen** oben in der Liste an. Die Liste wird geleert, und alle Währungen sind wieder erlaubt. Werden die Häkchen der anderen Währungen einzeln entfernt, bleiben die Berichtswährung und die Standardwährung in der Liste

**Warum dies verwenden?**
Die Einschränkung zugelassener Währungen hilft, wenn:
  - Ihre FX-Datenquelle exotische Währungen nicht abdeckt
  - Sie Standardisierung über Teams hinweg durchsetzen möchten
  - Sie Fehler durch falsch eingegebene oder veraltete Codes verhindern müssen

**Tipp**: Lassen Sie dieses Feld leer, es sei denn, Sie haben einen bestimmten Grund zur Einschränkung. Wenn Sie einschränken, schließen Sie alle Währungen ein, die Ihre Teams aktiv verwenden (z. B. EUR, USD, GBP, CHF, PLN).

## Änderungen speichern

Jedes Feld wird gespeichert, sobald Sie einen Wert wählen: Es gibt keine Schaltfläche Speichern. Die Kopfzeile der Seite zeigt **Wird gespeichert…**, dann **Gespeichert**. Jede Änderung wird im Audit-Protokoll festgehalten, mit den Einstellungen vorher und nachher.

Lehnt der Server einen Wert ab, zeigt das Feld wieder den gespeicherten Wert, und der Grund erscheint darunter.

Bringt eine Änderung eine Währung hinzu, die weder Berichtswährung noch Standardwährung noch erlaubte Währung war, ruft Kadratis für sie die Kurse des laufenden Jahres ab und schreibt das Ergebnis neben **Kurse aktualisieren** (siehe [Kurse aktualisieren](#kurse-aktualisieren)). Für die erlaubten Währungen beginnt der Abruf, wenn Sie die Liste schließen, einmal für alle angekreuzten Währungen. Das Entfernen einer Währung oder das Leeren der Liste der erlaubten Währungen ruft nichts ab.

**Wichtig**: Ein Wechsel der Berichtswährung wirkt sich sofort auf die Anzeige aller Listen und Berichte aus. Planen Sie ihn für einen Zeitpunkt, an dem keine Berichtsperiode läuft.

### Berichtswährung wechseln

Wenn Sie eine neue Berichtswährung wählen, öffnet sich zuerst ein Bestätigungsdialog, zum Beispiel **Reporting-Währung in USD ändern?**. Er zeigt, was der Wechsel bewirkt:

  - Jeder Betrag wird zum Kurs seines Jahres in die neue Währung umgerechnet. Die Kurse werden für die verwendeten Jahre abgerufen.
  - Die manuellen Kurse, die für die aktuelle Berichtswährung erfasst wurden, gelten nicht mehr. Der Dialog listet sie mit Währung, Jahr und Kurs auf. Sie gelten wieder, wenn Sie später die aktuelle Währung erneut wählen.
  - Für jedes Jahr mit eingefrorenen Budgetversionen: Diese Versionen behalten die Kurse ihres Einfrierens, zum Kurs des Jahres in die neue Währung umgerechnet (siehe [Eingefrorene Jahre](#eingefrorene-jahre)).
  - Die neue Währung wird zu den erlaubten Währungen hinzugefügt, wenn die Liste sie noch nicht enthält.

Die letzten drei Punkte erscheinen nur, wenn sie zutreffen. Klicken Sie auf **Währung ändern**, um zu speichern. **Abbrechen** oder die Escape-Taste setzt die aktuelle Währung wieder ins Feld und speichert nichts.

Kadratis ruft dann die Kurse der neuen Währung für jedes verwendete Jahr ab: die Budgetjahre (eingefrorene eingeschlossen), die Jahre mit einem Unternehmensumsatz, die Jahre, die die Vertragsseite zeigt, sowie das laufende Kalenderjahr mit dem Vorjahr und dem Folgejahr. Die Seite wartet auf das Ergebnis und schreibt es neben **Kurse aktualisieren**, wie bei einer [Aktualisierung](#kurse-aktualisieren).

## Kurse aktualisieren

Im Abschnitt **Vorgänge** ruft **Kurse aktualisieren** die Kurse sofort ab: für das vorherige, das laufende und das nächste Kalenderjahr, für jedes Jahr im Block der fehlenden Kurse und für jedes Jahr, das bereits Budgetbeträge hat. Es läuft ohne Bestätigung.

**Wann verwenden**:
  - Wenn Sie aktuelle Tageskurse für das laufende Jahr benötigen
  - Wenn Sie veraltete oder fehlende Kurse vermuten
  - Vor der Erstellung von Berichten für die Geschäftsleitung

**Was passiert**:
  - Die Schaltfläche bleibt deaktiviert, während Kadratis die Kurse abruft, höchstens 20 Sekunden
  - Das Ergebnis steht dann neben der Schaltfläche: die Zahl der abgerufenen Kurse, zum Beispiel **12 Kurse abgerufen.**, gefolgt von den Paaren, die noch keinen Kurs haben, zum Beispiel **Weiterhin fehlend: BRL 2026.**, oder von **Jede verwendete Währung hat einen Kurs.**
  - Wenn der Abruf keinen neuen Kurs bringt und jede verwendete Währung bereits einen Kurs hat, lautet das Ergebnis **Die Wechselkurse sind aktuell.** Wenn noch Paare fehlen, lautet sie **Es wurde kein neuer Kurs abgerufen.** und nennt sie.
  - Wenn die Quellen nicht geantwortet haben, sagt das Ergebnis das in Rot, und die bereits gespeicherten Kurse bleiben bestehen. Auf einer Installation ohne Zugang zu den Kursquellen ist das jedes Mal die Antwort: Geben Sie die Kurse von Hand ein (siehe [Manuelle Kurse](#manuelle-kurse))
  - Dauert der Abruf länger, lautet das Ergebnis **Die Synchronisierung läuft im Hintergrund weiter.** Die Tabelle und der Block der fehlenden Kurse aktualisieren sich, sobald er endet
  - Läuft bereits eine Aktualisierung, fügt Kadratis ihr Ihre Jahre hinzu, sodass keine Anfrage verloren geht

**Automatische Aktualisierung**: Das System aktualisiert die Kurse außerdem alle 30 Tage automatisch, wenn sich ein Benutzer anmeldet (J-1, J, J+1). Braucht eine Liste, ein Bericht oder die Vertragsseite einen Kurs, den der Snapshot seines Jahres nicht hat (eine seither verwendete Währung oder ein Jahr ohne Snapshot), ruft das System dieses Jahr im Hintergrund ab, sobald es gelesen wird, und die nächste Anzeige verwendet den neuen Kurs. **Kurse aktualisieren** liefert das Ergebnis sofort, wenn Sie es brauchen.

**Welche Währungen abgerufen werden**: die Währungen der Budgetzeilen, Unternehmen und Verträge sowie die Berichtswährung, die Standardwährung und die erlaubten Währungen.

**Bereits bekannte Kurse bleiben erhalten**: Liefert eine Quelle eine Währung bei einer späteren Aktualisierung nicht mehr, bleibt der für dieses Jahr gespeicherte Kurs bestehen.

**Noch nicht veröffentlichte Jahre**: Die Weltbank veröffentlicht den Durchschnitt eines Jahres einige Monate nach dessen Ende (das gerade abgelaufene Jahr meist um die Jahresmitte). Bis dahin verwendet ein vergangenes Jahr das nächstgelegene veröffentlichte Jahr, und die Tabelle kennzeichnet diesen Kurs als **Schätzung**. Der echte Wert ersetzt ihn bei der ersten Aktualisierung nach der Veröffentlichung. Das laufende Jahr verwendet den Tageskurs. Ist er nicht verfügbar, verwendet es das zuletzt veröffentlichte Jahr, ebenfalls als Schätzung gekennzeichnet.

**Tipp**: Wenn Sie eine Währung zu den erlaubten Währungen hinzufügen, ruft Kadratis ihre Kurse des laufenden Jahres ab, wenn Sie die Liste schließen. Führen Sie **Kurse aktualisieren** aus, um die übrigen Jahre abzurufen, bevor Benutzer Budgetzeilen in dieser Währung anlegen.

## Wechselkurse

Unter den Einstellungen zeigt der Abschnitt **Wechselkurse** die zuletzt erfassten Wechselkurse jedes Geschäftsjahres in der aktuellen Berichtswährung. Die Berichtswährung steht zuerst, danach die übrigen Währungen in alphabetischer Reihenfolge. Eine Zeile ist eine verwendete Währung: die Standardwährung, eine erlaubte Währung oder die Währung einer Budgetzeile, eines Unternehmens oder eines Vertrags. Eine Währung mit manuellem Kurs bleibt in der Tabelle, auch wenn sie nicht mehr verwendet wird. Nach einem Wechsel der Berichtswährung erscheint die frühere auch für die Jahre eingefrorener Versionen, da deren Umrechnung über sie läuft. Kurse, die für eine frühere Berichtswährung gespeichert wurden, werden nicht angezeigt.

**Spalten**:
  - **Währung**: Der 3-stellige ISO-Code
  - **Geschäftsjahresspalten**: Eine Spalte pro Jahr mit Daten (z. B. 2023, 2024, 2025)
  - **Kurswerte**: Wechselkurs zu Ihrer Berichtswährung, im Zahlenformat Ihrer Sprache, mit höchstens 6 Dezimalstellen und ohne überflüssige Nullen
  - **Quellenbezeichnung**: Zeigt die Datenquelle für jedes Jahr:
      - **Jahresdurchschnitt**: Jahresdurchschnitt der Weltbank (vergangene Jahre)
      - **Quartalsdurchschnitt**: Quartalsdurchschnitt der Weltbank (falls verfügbar)
      - **Live-Spot**: Aktueller Tageskurs von ExchangeRate-API (laufendes Jahr)
      - **Terminschätzung**: Kurs des laufenden Jahres, für künftige Jahre übernommen
  - **Markierungen in den Zellen**: ein Sternchen (*) nach einem von Hand erfassten Kurs, erklärt durch den Hinweis **Manuell erfasster Kurs** unter der Tabelle (nur sichtbar, wenn die Tabelle einen solchen Kurs enthält); **Schätzung** neben einem Kurs aus dem nächstgelegenen veröffentlichten Jahr (Maus über die Markierung für den Grund)
  - **Fehlender Kurs**: Ein Paar ohne Kurs zeigt `—` in der Warnfarbe

**Beispiel**:
Wenn Ihre Berichtswährung EUR ist:

| Währung | 2024 (Jahresdurchschnitt) | 2025 (Live-Spot) | 2026 (Terminschätzung) |
|---------|---------------------------|------------------|------------------------|
| EUR     | 1                         | 1                | 1                      |
| CHF     | 0,9621                    | 0,9655           | 0,9655                 |
| GBP     | 1,1753                    | 1,182            | 1,182                  |
| USD     | 0,92582                   | 0,9312           | 0,9312                 |

**Die Tabelle lesen**:
  - Kurse zeigen, wie viele Einheiten Ihrer Berichtswährung 1 Einheit der aufgeführten Währung entsprechen
  - Zeigt ein Kurs `—`, liegen keine Daten vor. Budgetzeilenbeträge in dieser Währung sind für dieses Jahr in keiner Summe enthalten (siehe [Umrechnungsmechanismen](#umrechnungsmechanismen-kurzreferenz))
  - Kurse werden zum Zeitpunkt der Synchronisierung erfasst und bleiben bis zur nächsten Aktualisierung stabil

**Tipp**: Wenn Sie fehlende Kurse (`—`) sehen, prüfen Sie, ob der Währungscode gültig ist und üblicherweise veröffentlicht wird. Erwägen Sie, die erlaubten Währungen zu beschränken, um seltene Codes ohne Daten zu vermeiden. Sie können den Kurs auch selbst eingeben (siehe [Manuelle Kurse](#manuelle-kurse)).

### Fehlende Kurse

Über der Tabelle listet ein Block jede verwendete Währung und jedes Jahr ohne Kurs auf, unter einem Titel wie **2 Wechselkurse fehlen**. Jede Zeile erklärt, dass noch keine Quelle diesen Kurs veröffentlicht und Beträge in dieser Währung daher nicht in den Summen enthalten sind, bis sie einen Kurs hat. Fehlt nichts, lautet der Block **Jede verwendete Währung hat einen Kurs.**

Ein Paar gilt als verwendet, wenn eine Budgetzeile, die Zahlen eines Unternehmens oder ein Vertrag es benötigen. Für einen Vertrag sind das die Jahre, die die Vertragsseite zeigt (das laufende Jahr, die beiden folgenden und das Vorjahr, wenn das Budget Zeilen dafür hat), in denen der Vertrag läuft. Die Vertragsseite und dieser Block nennen daher dieselben fehlenden Jahre. Beim Öffnen der Seite fragt Kadratis außerdem die Quellen für die Jahre der Liste erneut ab.

### Manuelle Kurse

Wenn keine Quelle einen Kurs veröffentlicht oder Ihre Finanzabteilung eigene Kurse verwendet, können Sie einen Kurs für eine Währung und ein Jahr eingeben.

  1. Klicken Sie in der Tabelle auf die Zelle der Währung und des Jahres oder auf **Kurs eingeben** neben einer Zeile des Blocks der fehlenden Kurse. Der Link **Kurs eingeben** eines Hinweises an anderer Stelle in Kadratis führt ebenfalls hierher: Er öffnet den Dialog direkt, wenn der Hinweis nur eine Währung und ein Jahr nennt, und hebt sonst den Block der fehlenden Kurse einige Sekunden hervor.
  2. Geben Sie im Dialog **Manueller Wechselkurs** den Kurs in Ihrer Berichtswährung für 1 Einheit der gewählten Währung ein (zum Beispiel **Kurs in EUR für 1 USD**), mit dem Dezimaltrennzeichen Ihrer Sprache. Hat das Vor- oder Folgejahr einen automatischen Kurs, zeigt das Feld ihn als Anhaltspunkt, zum Beispiel **Automatischer Kurs 2025: 0,9312**. Sonst empfiehlt es den Jahresdurchschnittskurs Ihrer Zentralbank oder Ihres Treasury.
  3. Klicken Sie auf **Speichern**. Die Zelle zeigt dann den Kurs, gefolgt von einem Sternchen (*).

Der Dialog prüft den Wert vor dem Speichern: Ein Kurs ist erforderlich, muss eine Zahl größer als 0 sein, darf 1.000.000.000 nicht überschreiten und darf auf 6 Dezimalstellen gerundet nicht 0 ergeben. Die Meldung unter dem Feld nennt die betroffene Regel.

Ein manueller Kurs ersetzt den automatischen Kurs für dieses Jahr, bis Sie ihn entfernen. Spätere Aktualisierungen überschreiben ihn nicht. Um zum automatischen Kurs zurückzukehren, öffnen Sie die Zelle und klicken Sie auf **Manuellen Kurs entfernen**: Der automatische Kurs wird erneut abgerufen.

Hat das Jahr eingefrorene Budgetversionen, erreicht ein neuer oder entfernter manueller Kurs sie nicht, und die Seite weist darauf hin, zum Beispiel **Die 2 eingefrorenen Versionen von 2026 behalten den Kurs ihres Einfrierens.**

Gut zu wissen:
  - Nur Personen mit der Stufe Administrator für Budgeteinstellungen und -operationen können einen manuellen Kurs eingeben, ändern oder entfernen.
  - Jede Eingabe, Änderung und Entfernung wird im Audit-Protokoll festgehalten.
  - Ein eingefrorenes Jahr behält die beim Einfrieren erfassten Kurse, manuelle und geschätzte eingeschlossen (siehe [Eingefrorene Jahre](#eingefrorene-jahre)).
  - Ein manueller Kurs wird gegenüber der aktuellen Berichtswährung erfasst. Nach einem Wechsel der Berichtswährung gelten die für die frühere erfassten manuellen Kurse nicht mehr. Sie gelten wieder, wenn Sie zu dieser Berichtswährung zurückkehren.
  - Die Berichtswährung hat immer den Kurs 1 und nimmt keinen manuellen Kurs an.

## CSV-Import und -Export

### Export
Die aus der Liste der Budgetzeilen exportierte [Budgetdatei](budget-file.md#export) schreibt die Beträge jeder Zeile in der **eigenen Währung** der Zeile. Die Spalte `currency` nennt sie. Die Datei rechnet nichts in die Berichtswährung um, Sie können sie also unverändert wieder importieren.

**Beispiel** (CSV auf Englisch, Jahressummen der Spalte `budget` für 2026 und 2027, einige Spalten als `...` ausgelassen):
```
nature,item_number,name,...,currency,effective_start,end_of_validity,notes,budget_2026,budget_2027,kanap_token
opex,BL-12,SaaS licence,...,GBP,2026-01-01,,,12000.00,12000.00,...
```

### Import
Wenn Sie [ein Budget aus einer Tabellenkalkulation laden](budget-file.md), muss die Spalte `currency` **Standard-3-stellige ISO-Codes** enthalten.

**Validierung**:
  - Wenn **erlaubte Währungen** konfiguriert sind, wird eine Zeile mit einem nicht gelisteten Code abgelehnt
  - Die Berichtswährung und die Standardwährung werden immer akzeptiert, da die Liste sie immer enthält

**Beispiel**:
Enthalten die erlaubten Währungen EUR, USD und GBP und hat eine Zeile der Datei `CHF` in ihrer Zelle `currency`, führt die Prüfung diese Zeile unter ihren **Fehlern** auf, in der Spalte `currency`, mit der Meldung **Die Währung CHF ist nicht zugelassen.** Eine Datei mit einem Fehler lädt nichts.

**Tipp**: Exportieren Sie eine Vorlage, prüfen Sie die Liste der erlaubten Währungen und stellen Sie sicher, dass Ihre Importdatei nur diese Codes verwendet.

## Status und historische Daten

Wenn Sie Einstellungen ändern:
  - **Berichtswährung**: Wirkt sich sofort auf die Anzeige aus; gespeicherte Beträge ändern sich nicht, und jedes Jahr wird mit den unter [Umrechnungsmechanismen](#umrechnungsmechanismen-kurzreferenz) beschriebenen Kursen in die neue Währung umgerechnet
  - **Standardwährung**: Betrifft nur neue Budgetzeilen und Verträge; bestehende behalten ihre Währungen
  - **Erlaubte Währungen**: Bestehende Budgetzeilen werden nicht rückwirkend validiert. Einschränkungen gelten nur für neue oder bearbeitete Budgetzeilen

## Umrechnungsmechanismen (Kurzreferenz)

Beträge werden in ihrer eigenen Währung gespeichert und bei der Anzeige umgerechnet. Jedes Jahr verwendet die zuletzt für dieses Jahr erfassten Kurse, unabhängig davon, wann die Beträge eingegeben wurden. Erfasst eine Synchronisation neue Kurse für ein Jahr, werden die Beträge dieses Jahres ab dann damit umgerechnet, außer das Jahr ist eingefroren (siehe [Eingefrorene Jahre](#eingefrorene-jahre)).

### Vergangene Jahre
Es werden Weltbank-Jahresdurchschnittskurse verwendet. Diese sind stabil und ändern sich nach Veröffentlichung nicht mehr. Solange die Weltbank ein Jahr noch nicht veröffentlicht hat, tritt das nächstgelegene veröffentlichte Jahr an seine Stelle, als Schätzung gekennzeichnet.

### Aktuelles Jahr
Es wird der Live-Kassakurs von ExchangeRate-API verwendet (Fallback auf den neuesten Jahreskurs, als Schätzung gekennzeichnet, falls nicht verfügbar). Aktualisiert sich, wenn Sie **Kurse aktualisieren** ausführen, oder bei der automatischen 30-Tage-Aktualisierung.

### Zukünftige Jahre
Der Kurs des aktuellen Jahres wird als Forward-Schätzung wiederverwendet. Dies bietet Orientierung für die Budgetplanung, sollte aber überprüft werden, wenn diese Jahre näher rücken.

### Eingefrorene Jahre
Das Einfrieren der Standard-Budgetspalte eines Jahres schreibt die Kurse dieses Jahres für den eingefrorenen Typ (OPEX oder CAPEX) fest: Kadratis aktualisiert die Kurse des Jahres und behält diesen Satz dann für alle Beträge des Jahres, auch wenn neuere Kurse eintreffen. Wechselt die Berichtswährung später, behalten diese Beträge die eingefrorenen Kurse und werden dann zum Kurs der früheren Berichtswährung im selben Jahr in die neue umgerechnet. Fehlt dieser Kurs, sind sie in keiner Summe enthalten und werden wie jeder fehlende Kurs genannt: Die frühere Berichtswährung erscheint dann für dieses Jahr im Block der fehlenden Kurse, und ein manueller Kurs schließt die Lücke. Das Auftauen der Standardspalte gibt sie wieder frei. Siehe [Das Einfrieren der Standardspalte schreibt die Wechselkurse fest](budget-operations.md#das-einfrieren-der-standardspalte-schreibt-die-wechselkurse-fest).

**Fehlender Kurs**: Hat ein Jahr keinen Kurs für eine verwendete Währung, sind die Beträge der Budgetzeilen in dieser Währung für dieses Jahr in keiner Summe in der Berichtswährung enthalten. Das betrifft die Liste der Budgetzeilen, den Bereich Budgetverwaltung der Startseite, die Budget- und Leistungsverrechnungsberichte, die Verträge und die Reiter Beziehungen der Anwendungen und Technologien. Der Bildschirm weist dort darauf hin, wo es zählt:

- Ein einzeiliger Hinweis nennt, was ausgeschlossen ist, zum Beispiel „3 Zeilen ohne Wechselkurs ausgeschlossen: USD 2026.“ Er erscheint unter den Summen der Liste der Budgetzeilen, auf den Kacheln der Übersicht, oben in jedem Budget- und Leistungsverrechnungsbericht und unter den Budgetzahlen von Verträgen, Anwendungen und Technologien. Personen mit der Stufe Administrator für Budgeteinstellungen und -operationen sehen außerdem **Kurs eingeben**, das diese Seite beim fehlenden Kurs öffnet.
- In der Zeile selbst erscheint der Betrag in seiner eigenen Währung mit einer kleinen orangefarbenen Markierung. Fahren Sie mit der Maus über die Markierung, um zum Beispiel „Kein Wechselkurs für USD im Jahr 2026: nicht in den Summen enthalten.“ zu lesen.

Kadratis ruft die Kurse dieses Jahres im Hintergrund ab (höchstens einmal alle sechs Stunden je Jahr), sodass die nächste Anzeige den neuen Kurs verwendet, sobald die Quelle ihn veröffentlicht. Um fehlende Kurse zu erkennen, prüfen Sie den Block der fehlenden Kurse über der Wechselkurstabelle und führen Sie **Kurse aktualisieren** aus, um die Kurse sofort abzurufen. Ein [manueller Kurs](#manuelle-kurse) behebt das Problem umgehend.

## Den Assistenten fragen

[Kad](ai-assistant.md#tool-calls) liest die Währungen und Kurse dieser Seite für alle mit Leserecht auf das Budget. Fragen Sie zum Beispiel: „Wie hoch ist der USD-Kurs für 2026?“

## Tipps

  - **Berichtswährung einmal festlegen**: Eine Änderung mitten im Jahr betrifft alle Berichte. Wenn Sie sie ändern müssen, tun Sie dies am Jahresende.
  - **Die Standardwährung spart Zeit**: Setzen Sie sie auf die Währung, die Ihre Teams am häufigsten verwenden.
  - **Währungen bewusst einschränken**: Verwenden Sie erlaubte Währungen nur, wenn Sie einen klaren Grund haben (z. B. FX-Datenabdeckung, Compliance, Standardisierung).
  - **Kurse vorausschauend aktualisieren**: Vor der Berichtserstellung oder wenn Kurse veraltet erscheinen.
  - **Wechselkurstabelle prüfen**: Verwenden Sie sie, um zu überprüfen, ob Kurse plausibel und vollständig sind, bevor Sie Berichte finalisieren.
  - **Konsistente ISO-Codes verwenden**: Verwenden Sie immer 3-stellige Codes (EUR, USD, GBP), niemals Symbole (€, $, £) oder numerische Codes.

## Häufige Szenarien

### Szenario 1: Berichtswährung ändern
Ihr Konzern wechselt von EUR-basierter zu USD-basierter Berichterstattung.

**Schritte**:
  1. Gehen Sie zu **Budgetverwaltung > Einstellungen > Währungen**
  2. Wählen Sie `USD` als Berichtswährung
  3. Lesen Sie den Bestätigungsdialog (manuelle Kurse, die nicht mehr gelten, eingefrorene Versionen) und klicken Sie dann auf **Währung ändern**
  4. Lesen Sie das Ergebnis des Kursabrufs neben **Kurse aktualisieren**. Geben Sie für jedes noch fehlende Paar einen manuellen Kurs ein oder führen Sie später **Kurse aktualisieren** aus
  5. Prüfen Sie, dass die Wechselkurstabelle jetzt Kurse in USD zeigt (jeder Kurs ist relativ zu USD)
  6. Prüfen Sie OPEX- und CAPEX-Listen: Summen und Jahresspalten zeigen nun USD

**Ergebnis**: Alle Berichte, Dashboards und Listen zeigen USD. Ihre gespeicherten Zeilendaten (eigene Währung jeder Budgetzeile) bleiben unverändert.

### Szenario 2: Währungen aus Compliance-Gründen einschränken
Ihre Finanzabteilung verlangt, dass alle Ausgaben nur in EUR, USD oder GBP erfasst werden.

**Schritte**:
  1. Gehen Sie zu **Budgetverwaltung > Einstellungen > Währungen**
  2. Kreuzen Sie EUR, USD und GBP bei den erlaubten Währungen an. Jedes Häkchen wird sofort gespeichert. Wenn Sie die Liste schließen, werden die Kurse des laufenden Jahres für die neuen Währungen in einem Schritt abgerufen
  3. Führen Sie **Kurse aktualisieren** aus, damit auch für die übrigen Jahre Kurse verfügbar sind

**Ergebnis**: Benutzer können beim Erstellen oder Bearbeiten von Budgetzeilen nur EUR, USD oder GBP auswählen. Versuche, andere Währungen zu importieren, schlagen mit einer klaren Fehlermeldung fehl.

### Szenario 3: Neue Währung mitten im Jahr hinzufügen
Ihr Unternehmen beginnt Geschäftstätigkeit in der Schweiz und muss CHF-Ausgaben erfassen.

**Schritte**:
  1. Gehen Sie zu **Budgetverwaltung > Einstellungen > Währungen**
  2. Fügen Sie CHF zu den erlaubten Währungen hinzu. Kadratis speichert sie und ruft ihre Kurse des laufenden Jahres ab, wenn Sie die Liste schließen
  3. Klicken Sie auf **Kurse aktualisieren**, um die übrigen Jahre abzurufen
  4. Überprüfen Sie, dass CHF in der Wechselkurstabelle mit gültigen Kursen erscheint

**Ergebnis**: Benutzer können jetzt CHF für neue Budgetzeilen auswählen. Die FX-Kurs-Tabelle enthält CHF mit aktuellen und historischen Kursen für genaue Umrechnungen.

### Szenario 4: Vorbereitung auf jährliche Budgetzyklen
Es ist Dezember, und Sie bereiten die Budgetplanung für das nächste Jahr vor.

**Schritte**:
  1. Gehen Sie zu **Budgetverwaltung > Einstellungen > Währungen**
  2. Klicken Sie auf **Kurse aktualisieren**, um die Kurse für das kommende Jahr zu aktualisieren
  3. Prüfen Sie die Wechselkurstabelle, um die Forward-Schätzungen für das nächste Jahr zu sehen
  4. Beachten Sie, dass Kurse für zukünftige Jahre Forward-Schätzungen sind (Wiederverwendung des Kurses des aktuellen Jahres). Überprüfen Sie sie, wenn das Jahr näher rückt

**Ergebnis**: Ihre Budgetprognosen für das nächste Jahr verwenden die aktuellsten verfügbaren Kurse. Teams können CAPEX und OPEX mit vernünftigen Währungsannahmen planen.

## Häufig gestellte Fragen

**F: Was passiert, wenn ich die Berichtswährung mitten im Jahr ändere?**
A: Alle Berichte und Listen werden sofort in die neue Währung umgerechnet. Historische Daten bleiben erhalten: nur die Anzeigewährung ändert sich. Eingefrorene Budgetversionen behalten ihre eingefrorenen Kurse, zum Kurs des jeweiligen Jahres umgerechnet, und für die frühere Währung erfasste manuelle Kurse gelten nicht mehr, bis Sie diese Währung erneut wählen. Planen Sie diese Änderung sorgfältig, um Verwirrung während aktiver Berichtszeiträume zu vermeiden.

**F: Kann ich verschiedene Berichtswährungen für verschiedene Unternehmen festlegen?**
A: Nein. Die Berichtswährung ist mandantenweit. Alle Unternehmen, Berichte und Summen verwenden dieselbe Berichtswährung. Einzelne Budgetzeilen speichern ihre eigene Währung, aber Umrechnungen zielen immer auf die Berichtswährung des Mandanten.

**F: Warum sehe ich keine Kurse für eine bestimmte Währung?**
A: Die Datenquelle (Weltbank oder ExchangeRate-API) veröffentlicht diese Währung möglicherweise nicht. Prüfen Sie, ob der ISO-Code korrekt und allgemein veröffentlicht ist. Erwägen Sie bei Bedarf, erlaubte Währungen auf Codes mit zuverlässiger Datenabdeckung zu beschränken.

**F: Wie oft werden FX-Kurse automatisch aktualisiert?**
A: Alle 30 Tage, wenn sich ein Benutzer anmeldet, aktualisiert das System die Kurse für J-1, J und J+1. Ein Jahr, dem der Kurs einer verwendeten Währung fehlt, wird außerdem abgerufen, sobald eine Liste, ein Bericht oder die Vertragsseite ihn braucht, und wenn Sie diese Seite öffnen. Sie können auch jederzeit mit **Kurse aktualisieren** eine Aktualisierung auslösen.

**F: Beeinflussen FX-Kursänderungen meine gespeicherten Daten?**
A: Nein. Wechselkurse beeinflussen nur **Umrechnung und Anzeige**. Jede OPEX- und CAPEX-Zeile speichert ihre eigene Währung und Beträge, die sich bei Kursaktualisierungen nie ändern. Nur die angezeigten umgerechneten Werte in Berichten und Listen ändern sich.

**F: Kann ich historische Kurse manuell importieren?**
A: Ein Import von Kursen aus einer Datei ist nicht verfügbar. Sie können auf dieser Seite für jede Währung und jedes Jahr einen manuellen Kurs eingeben (siehe [Manuelle Kurse](#manuelle-kurse)). Ein manueller Kurs ersetzt den automatischen Kurs, bis Sie ihn entfernen.

**F: Was, wenn ich eine Währung verwenden muss, die nicht in der erlaubten Liste steht?**
A: Fügen Sie sie entweder zu den erlaubten Währungen hinzu oder leeren Sie die Liste mit ihrer Schaltfläche zum Leeren (was alle Währungen zulässt). Das Hinzufügen einer Währung ruft ihre Kurse des laufenden Jahres ab; führen Sie **Kurse aktualisieren** für die übrigen Jahre aus.

**F: Sind Forward-Schätzungen für zukünftige Jahre genau?**
A: Forward-Schätzungen verwenden den Kurs des aktuellen Jahres wieder und sollten als **Planungsannahmen** behandelt werden, nicht als Prognosen. Überprüfen Sie sie, wenn zukünftige Jahre näher rücken und Kurse aus offiziellen Quellen verfügbar werden.
