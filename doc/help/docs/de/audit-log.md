# Audit-Protokoll

Die Seite Audit-Protokoll bewahrt die Historie der Datenänderungen und der Sicherheitsereignisse Ihres Arbeitsbereichs auf. Sie sehen hier, wer was wann geändert hat, wer sich angemeldet hat, wer Daten exportiert hat und wer den Link zu einem Datensatz gesendet hat.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Audit-Protokoll**
- Route: `/admin/audit-logs`
- Berechtigung: `organization:reader` und Zugriff auf alle Daten. Eine Person mit eingeschränktem Datenzugriff sieht das Audit-Protokoll nicht, unabhängig von ihren Rollen.
- Das Protokoll ist schreibgeschützt. Sie können es durchsuchen, filtern und exportieren, aber keine Einträge bearbeiten oder löschen.

## Was aufgezeichnet wird

**Datenänderungen**: Erstellen, Aktualisieren, Löschen und Deaktivieren von Datensätzen, mit Benutzer, Zeitpunkt sowie den Werten vorher und nachher. Das Speichern eines Datensatzes ohne Änderung schreibt keine Zeile. Ein in Wissen gespeichertes Dokument erhält jedes Mal eine neue Revision, daher schreibt jedes Speichern seine Zeile. Ein ersetztes Passwort oder Geheimnis schreibt seine Zeile, die angibt, dass es ersetzt wurde. Sein Wert wird nicht ins Protokoll geschrieben. Ein Speichern, das nur eine mit dem Datensatz geführte Liste ändert (die Protokolle oder Server einer Verbindung, die Middleware-Anwendungen einer Schnittstelle, die Mitwirkenden, Klassifizierungen oder Beziehungen eines Dokuments), schreibt seine Zeile, die die geänderte Liste nennt.

**Rollenänderungen**: Erstellen, Umbenennen und Löschen einer Rolle sowie jede Änderung ihrer Berechtigungen.

**Änderungen des Datenzugriffs** (Tabelle **Datenzugriff**): Modus und Knoten einer Person vorher und nachher, mit der Quelle **Bildschirm** oder **Import**. Siehe [Datenzugriff](data-access.md#audit-log).

**Anmelde- und Sitzungsereignisse** (Tabelle **Anmeldung und Sitzung**):

| Ereignis | Aufgezeichnet, wenn |
|----------|---------------------|
| **Anmeldung** | sich jemand anmeldet |
| **Fehlgeschlagene Anmeldung** | eine Anmeldung abgelehnt wird. Der **Grund** nennt die Ursache, zum Beispiel falsches Passwort, deaktiviertes Konto oder kein Konto mit dieser Adresse |
| **Abmeldung** | sich jemand abmeldet |
| **Sitzungsverlängerung abgelehnt** | die Sitzung nicht verlängert werden konnte, zum Beispiel weil sie abgelaufen ist |
| **Zurücksetzen des Passworts angefordert** / **Passwort zurückgesetzt** | jemand einen Link zum Zurücksetzen anfordert und danach mit diesem Link ein neues Passwort festlegt. Konnte die E-Mail mit dem Link nicht gesendet werden, nennt der **Grund** dies |
| **Passwort geändert** / **Passwortänderung abgelehnt** | jemand sein eigenes Passwort unter **Mein Konto** → **Sicherheit** ändert, oder die Änderung wegen des aktuellen Passworts abgelehnt wird. Nach fünf Ablehnungen innerhalb von 15 Minuten nennt der **Grund** **Zu viele Versuche**, und die Änderung ist 15 Minuten lang gesperrt |
| **Single Sign-On** / **Fehlgeschlagenes Single Sign-On** | eine Anmeldung über Microsoft Entra ID oder OpenID Connect gelingt oder fehlschlägt |
| **Bestätigung der Kontoverknüpfung angefordert** | ein Single Sign-On hat ein bestehendes Konto mit derselben E-Mail-Adresse gefunden, und ihm wurde ein Bestätigungslink gesendet. Konnte die E-Mail nicht gesendet werden, sagt der **Grund** es |

**Exporte** (Tabelle **Export**): jede Datei, die Kadratis aus Ihren Daten erzeugt: Listen- und Berichtsexporte als CSV oder Excel, Dokumente und PDF-Berichte. Die Zeile zeigt, was exportiert wurde und von wem. Ihre Details nennen das Format, die Parameter des Exports (Filter, Suche, Sortierung, Jahr usw.) und, bei einer Datei mit Zeilen, die Zahl der geschriebenen Zeilen. Ein Parameter, den Kadratis nicht benennen kann, steht unter **Weitere Parameter**, so wie er gesendet wurde. Ein Spaltenfilter, den Kadratis nicht vollständig lesen kann, erscheint so, wie er gesendet wurde, nach dem Namen der Spalte. Auch der Export des Audit-Protokolls wird aufgezeichnet.

**Importe** (Tabelle **Import**): jede Datei, die über einen Import geladen wird: die Listen, die Budgetdatei, Benutzer und Datenzugriff. Die Zeile zeigt, welche Liste importiert wurde und von wem: von der Person selbst oder von Kad für diese Person, wenn der Import im KI-Chat genehmigt wurde. Ihre Details nennen den Dateinamen und die Zahl der erstellten, aktualisierten und unveränderten Zeilen. Eine Datei nur zu prüfen, ohne sie zu laden, schreibt keine Zeile.

**Linkversand** (Tabelle **Linkversand**): jeder Link, der mit **Link senden** aus einem Datensatz gesendet wird. Die Zeile mit der Aktion **Link gesendet** nennt den Datensatz und die Person, die den Link gesendet hat. Ihre Details nennen **Empfänger**: die Zahl der Personen, an die die E-Mail ging. Die Adressen der Empfänger und die Nachricht werden nicht ins Protokoll geschrieben. Ein abgelehnter Versand schreibt keine Zeile.

Anmelde-, Sitzungs-, Export- und Linkversand-Zeilen halten außerdem die **IP-Adresse** fest, von der die Anfrage kam, sowie den verwendeten **Browser**. Öffnen Sie die Zeile, um beides in den Zeilen **IP-Adresse** und **Browser** ihrer Tabelle zu lesen. Hinter einem Reverse Proxy ist es die IP-Adresse der Person selbst, sofern der Proxy sie weitergibt (On-Premise: siehe das [Reverse-Proxy-Beispiel](on-premise/installation.md#reverse-proxy-example-nginx)).

Passwörter, Anmelde-Links und Tokens werden nie ins Protokoll geschrieben. Versucht sich jemand mit einer E-Mail-Adresse anzumelden, zu der es kein Konto gibt, zeigt die Zeile **Unbekanntes Konto** und speichert die eingegebene Adresse nicht.

## Wie lange Einträge aufbewahrt werden

Anmelde- und Sitzungsereignisse werden standardmäßig nach **365 Tagen** gelöscht; die Installation legt diese Aufbewahrung auf ihrer Seite [Sicherheit](security.md) fest. Datenänderungen, Rollenänderungen, Exporte, Importe und Linkversand werden ohne zeitliche Begrenzung aufbewahrt.

## Was Sie tun können

- Suche über die Tabelle (ihr angezeigter Name in Ihrer Sprache, zum Beispiel **Lieferanten**), Aktion und Akteur (E-Mail/Name)
- Filtern nach:
  - Datum
  - Tabelle. **Einstellungen** fasst die Änderungen auf den Einstellungsseiten zusammen, die jede Seite auch unter ihrer Schaltfläche **Verlauf** zeigt (siehe [Verlauf eines Datensatzes](record-history.md#settings-pages)). Benutzer, Rollen und Datenzugriff behalten ihre eigenen Werte
  - Aktion
  - Quelle (`user`, `system`, `webhook`)
- Beliebige Zeile öffnen, um vollständige Details anzuzeigen:
  - Metadaten-Chips (Datum, Tabelle, Aktion, Quelle, Grund eines Anmeldeereignisses, Datensatz, Benutzer). Bei einem Export oder Import steht die Liste anstelle der Tabelle. Die Quelle nennt auch ein Inventar, den Technologiekatalog oder das Verzeichnis, wenn die Änderung daher stammt.
  - Der Datensatz in der Kopfzeile: seine Geschäftsreferenz und sein Name (zum Beispiel `SUP-25 Adobe` oder `APP-12 Atlas`), oder das, was davon bekannt ist (bei einer Integrationsverbindung das System, mit dem sie verbindet). Eine Zeile, die zu einem anderen Datensatz gehört, etwa die Rollen einer Person oder die Phase eines Projekts, nennt diesen Datensatz. Ist nichts bekannt, hat die Kopfzeile keine Datensatzzeile
  - Eine Tabelle der Felder: **Feld**, **Vorher** und **Nachher** bei einer Änderung, **Feld** und **Wert** bei jedem anderen Eintrag. Feldnamen erscheinen in Ihrer Sprache, sofern bekannt. Datumsangaben, Ja/Nein-Werte und Personen werden lesbar dargestellt. Ein verknüpfter Datensatz (ein Lieferant, eine Quelle, ein Unternehmen) zeigt seine Referenz und seinen Namen, wenn Sie sein Modul lesen dürfen, **Gelöschter Datensatz**, wenn er nicht mehr existiert, und sonst **Kennung**, mit dem Wert in einem Tooltip. Technische Felder wie `id`, `tenant_id` und `updated_at` werden ausgelassen
  - Einstellungen erscheinen mit einer Zeile pro Wert, die Teile des Namens durch `›` verbunden (zum Beispiel **Labels › Budget** für eine Budgetspalte). Eine Änderung zeigt nur die Werte, die sich geändert haben. In einer Liste wie den IT-Einstellungen zeigt ein hinzugefügter oder entfernter Wert auf der anderen Seite einen Strich. Ein Feld, das eine Liste von Einträgen enthält (die CVE-Namen einer Technologie, die bepreisten Zeilen einer Spalte), zeigt einen Eintrag pro Zeile
  - Monatsbeträge, Aufteilungen, Verantwortliche und Verknüpfungen eines Datensatzes erscheinen wie im Tab **Verlauf** des Datensatzes: der Datensatz, zu dem sie gehören, dann eine Zeile pro Änderung (zum Beispiel **Budget**, 100,00 dann 250,00, für einen Monat von 2026). Ein verknüpfter Datensatz, dessen Modul Sie nicht lesen dürfen, zeigt seine Art ohne seinen Namen
  - **Rohdaten anzeigen** zeigt das vollständige JSON vorher und nachher
  - **Schließen** oder `Escape` schließt die Details
- Das Protokoll als gezippte CSV-Datei oder als Excel exportieren (siehe unten)

## Spalten

**Standardspalten**:
- **Datum**: Wann die Änderung oder das Ereignis stattfand
- **Tabelle**: Die Art des betroffenen Datensatzes, unter ihrem Namen in der Anwendung (zum Beispiel **Lieferanten** oder **Vertragslinks**). Filter und Details zeigen dieselben Namen. Anmelde- und Sitzungsereignisse zeigen **Anmeldung und Sitzung**, ein Export zeigt, was exportiert wurde (zum Beispiel **Lieferanten**)
- **Aktion**: Art der Änderung oder des Ereignisses (Erstellen, Aktualisieren, Löschen, Deaktivieren, Wiederherstellen, Anmeldung, Export, Link gesendet usw.). **Wiederherstellen** kennzeichnet eine Budgetspalte, die im Budget-Tab einer Zeile auf ihre Werte beim Öffnen zurückgesetzt wurde
- **Quelle**: Wer oder was die Änderung ausgelöst hat (Benutzer, System, Webhook)
- **Benutzer**: Name des Benutzers, der die Änderung vorgenommen hat, oder seine E-Mail-Adresse, wenn er keinen Namen hat. Zeigt „System" oder „Webhook" für Nicht-Benutzer-Quellen und „Unbekanntes Konto" für einen Anmeldeversuch mit unbekannter Adresse.

**Zusätzliche Spalten** (über Spaltenauswahl):
- **Datensatz-ID**: Kennung des betroffenen Datensatzes
- **Benutzer-ID**: UUID des handelnden Benutzers
- **Benutzername**: Anzeigename des handelnden Benutzers
- **Quellreferenz**: Woher die Änderung stammt, wenn eine Synchronisierung oder ein Inventar sie vorgenommen hat (zum Beispiel das Microsoft-Entra-Verzeichnis), oder Grund einer abgelehnten Anmeldung. Die technische Referenz steht im Export
- **Mandanten-ID**: Der Mandant, zu dem dieser Eintrag gehört

## Paginierung

- Das Grid verwendet explizite Paginierung mit **100 Zeilen pro Seite**.
- Filter und Suche gelten für den gesamten Datensatz, nicht nur für die aktuelle Seite.

## Export

Klicken Sie oben auf der Seite auf **Exportieren** und wählen Sie **CSV (gezippt)** oder **Excel (.xlsx)**, um das Protokoll als Datei herunterzuladen. Ihr Browser merkt sich die Wahl für den nächsten Export.

- Die Datei enthält die Einträge, die zu den auf dem Bildschirm angezeigten Filtern, der Suche und der Sortierung passen. Entfernen Sie die Filter, um das gesamte Protokoll zu exportieren.
- **CSV (gezippt)** enthält alle passenden Einträge, unabhängig von ihrer Anzahl, standardmäßig die neuesten zuerst. Der Download ist ein ZIP-Archiv mit einer einzigen CSV-Datei. Bei einem großen Protokoll dauert es länger: Lassen Sie die Seite geöffnet, bis die Datei da ist.
- **Excel** enthält höchstens **100.000 Einträge**. Gibt es mehr passende Einträge, weist Kadratis darauf hin, dass die Datei dort endet. Exportieren Sie die gezippte CSV-Datei, um alle zu erhalten.
- Sie können nur wenige Exporte pro Minute starten. Klicken Sie zu früh erneut, bittet Kadratis Sie, eine Minute zu warten.
- Der Export wird wie jeder andere Export im Protokoll aufgezeichnet.

Die CSV-Datei hat unabhängig von Ihrer Sprache immer dasselbe Format, damit ein Werkzeug zur Protokollsammlung sie ohne Einrichtung lesen kann:

- durch Kommas getrennt, UTF-8 ohne Byte-Order-Mark;
- englische Spaltennamen: `date`, `action`, `table`, `record_id`, `user`, `source`, `source_ref`, `ip`, `user_agent`, `before`, `after`;
- englische Codes für Aktionen und Tabellen (zum Beispiel `login_failed`), wie gespeichert;
- Datumsangaben nach ISO 8601, in UTC (zum Beispiel `2026-10-09T14:32:05.000Z`);
- die Spalten `before` und `after` als kompaktes JSON.

Verwendet Excel auf Ihrem Rechner das Semikolon als Listentrennzeichen (üblich bei deutschen oder französischen Regionaleinstellungen), öffnen Sie die CSV-Datei nach dem Entpacken nicht per Doppelklick. Verwenden Sie **Daten > Aus Text/CSV**, wählen Sie UTF-8 als Dateiursprung und das Komma als Trennzeichen, oder exportieren Sie stattdessen als Excel.

Die Excel-Datei enthält dieselben Spalten und dieselben Werte auf einem Blatt, alle als Text: Die Datumsangaben behalten ihre ISO-8601-Form, mit der Uhrzeit.

## Wer was sehen kann

Die Werte **Vorher** und **Nachher** enthalten den vollständigen Datensatz, wie er gespeichert wurde, einschließlich personenbezogener Daten wie Namen, E-Mail-Adressen und Telefonnummern. Die Detailansicht und die exportierte Datei zeigen dieselben Werte, und beide erfordern `organization:reader`: Die Stufe Leser von Organisation zeigt das gesamte Protokoll, personenbezogene Daten eingeschlossen. Passwort-Hashes und Geheimnisse der Mehrfaktor-Authentifizierung werden nie ins Protokoll geschrieben. Behandeln Sie eine exportierte Datei wie das Protokoll selbst: Bewahren Sie sie mit derselben Sorgfalt auf.

## Quelle und Akteur verstehen

- **Quelle = user**: Änderung wurde durch eine authentifizierte Benutzeraktion ausgelöst. Auch Anmelde-, Sitzungs- und Export-Ereignisse verwenden diese Quelle.
- **Quelle = webhook**: Änderung wurde durch einen externen Webhook ausgelöst (z. B. Abrechnungs-Sync-Ereignisse). Die Spalte `source_ref` des Exports enthält die Referenz des vorgelagerten Ereignisses.
- **Quelle = system**: Interner Plattformprozess ohne direkten Benutzerakteur.

Wenn ein Benutzerkonto im aktuellen Kontext nicht mehr aufgelöst werden kann, zeigt die Benutzer-Spalte möglicherweise einen UUID-Fallback (`Unbekannt (xxxx...)`) anstelle eines Namens an.
