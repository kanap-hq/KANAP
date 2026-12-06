---
title: "Kadratis 26.12.1: das Budget ohne Überraschungen vorbereiten"
description: "Die Versionen 26.11.10 und 26.12.1 verfeinern die Budgetverwaltung weiter: Jede Zeile wird vor einer Massenoperation in der Vorschau gezeigt, die Erfassung nach Menge und Preis wird je Konto geprüft, und die Filter der integrierten Berichte werden erweitert. Und noch vieles mehr! Ein Rundgang durch die Neuerungen."
date: 2026-12-06
topic: release
features: [budget, ai]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: kadratis-26-12-1
---

Im Dezember bereitet man den Budgetwechsel vor: die Ist-Werte übernehmen, Spalten kopieren, prüfen, dass jede Zeile richtig erfasst ist. Die beiden seit 26.11.9 veröffentlichten Versionen machen diese Arbeit sicherer und einfacher:

- Die Budgetoperationen zeigen jede Zeile, bevor sie schreiben.
- Ein Konto kann die Erfassung nach Menge und Preis verlangen, und die Zeilen, die davon abweichen, werden gemeldet.
- Budgetberichte und Listen filtern auf mehrere Werte zugleich.
- Eine Massenänderung, die man Kad aufträgt, lässt sich vor der Freigabe Datensatz für Datensatz prüfen.
- Jede Einstellungsseite bewahrt den Verlauf ihrer Änderungen.
- Eine neue Seite versammelt alle Einstellungen, und auch Kad führt Sie zu ihnen.

## Sehen, bevor man im Budget handelt

![Budgetspalten kopieren: die Vorschau, gefiltert auf „Zu ersetzen“, der Satz, der die Wirkung zusammenfasst, und die Summen je Währung.](/screenshots/blog/budget-copy-preview-2026-12-06.png)

Die Ist-Werte des Jahres in das Budget des Folgejahres zu kopieren, betrifft Hunderte von Zeilen auf einmal. Bisher waren die Vorschaumöglichkeiten wenig ergonomisch.

**Jetzt** zeigen **Budgetspalten kopieren**, **Budgetspalte leeren** und **Jahreskennzahlen kopieren** die Vorschau, sobald die Optionen gewählt sind. Ein Satz fasst zusammen: wie viele Beträge und Aufteilungen in welche Spalte und welches Jahr geschrieben werden, wie viele einen vorhandenen Betrag ersetzen, wie viele Zeilen nicht kopiert werden.

**Filter, die die Prüfung erleichtern**: **Zu kopieren**, **Zu ersetzen**, **Nicht kopiert**, **Fehlerhaft** für das Kopieren; **Zu leeren** und **Ohne Betrag** für das Zurücksetzen. Die Summen je Währung am Fuß des Rasters folgen dem Filter. Die Vorschau lässt sich exportieren, um sie in Ruhe nachzulesen oder freigeben zu lassen.

**Eine Bestätigung, mit der man arbeiten kann.** Vor der Ausführung nennt die Bestätigung die Spalten und die Jahre, die Zahl der betroffenen Zeilen und die Zahl der ersetzten Beträge, und sie erinnert daran, dass die Aktion nicht rückgängig zu machen ist.

Siehe die Seite [Budget-Einstellungen](https://doc.kadratis.com/de/budget-operations/) des Handbuchs.

## Konten, die nach Menge und Preis erfasst werden

![Die Liste der Budgetzeilen mit eingeblendeter Spalte „Zu prüfen“, Zeilen mit dem Hinweis „Menge und Preis“.](/screenshots/blog/budget-lines-to-check-2026-12-06.png)

Manche Ausgaben ergeben nur als Menge und Preis einen Sinn: Beratertage zum Tagessatz, Lizenzen zum Stückpreis. Eine Zeile, die auf einem solchen Konto als Jahresbetrag erfasst ist, erklärt nicht viel; jetzt lässt sich prüfen, dass die Erfassung korrekt erfolgt.

**Die Einstellung liegt am Konto.** Im Kontenplan gibt **Erfassung nach Menge und Preis** an, dass die Zeilen dieses Kontos als Menge und Preis erwartet werden, mit ihren Einheiten: Personen, Tage oder Stück. Auf einem Konsolidierungskonto gesetzt, gilt sie für die darunterliegenden Konten, außer für jene mit eigener Einstellung, und jedes Konto zeigt, woher seine Einstellung stammt.

**Abweichungen werden gemeldet, nichts wird abgelehnt.** Eine Zeile, in der eine Spalte als einfacher Betrag erfasst ist, wird „zu prüfen“: ein orangefarbener Punkt auf dem betroffenen Jahr und der betroffenen Spalte, eine Spalte **Zu prüfen** in der Liste der Zeilen, eine Zählung in der Kachel **Datenqualität** des Dashboards. Dieselbe Spalte meldet auch eine Zeile, deren Konto nicht zum Kontenplan der zahlenden Gesellschaft gehört.

**Auf allen Wegen, die schreiben.** Das Laden einer Budgetdatei, die Massenänderung, das Kopieren von Spalten und die Vorschauen von Kad melden die Zeilen, die die Regel nicht einhalten, ohne zu blockieren.

Siehe die Seiten [Kontenpläne](https://doc.kadratis.com/de/chart-of-accounts/) und [Budgetzeilen](https://doc.kadratis.com/de/budget-lines/) des Handbuchs.

## Auf mehrere Werte filtern

![Ein Budgetbericht, gefiltert auf zwei Kostenstellen und einen Dimensionswert, die Auswahlliste mit Kästchen geöffnet.](/screenshots/blog/report-multi-filter-2026-12-06.png)

Ein Budgetbericht zeigte nur eine Kostenstelle, eine Art Run oder Build, einen Wert je Dimension. Zwei Abteilungen zu vergleichen, verlangte zwei Berichte.

**In den Budgetberichten.** Die Kostenstelle, Run oder Build und jede analytische Dimension nehmen jetzt mehrere Werte an. Eine angekreuzte Kostenstelle schließt ihre Unterkostenstellen ein. Eine Zeile wird übernommen, wenn sie einem der angekreuzten Werte jedes Filters entspricht. Der Export nennt im Klartext alle angekreuzten Werte in seinem Parameterblatt.

**In den Listen und im Portfolio.** Anwendungen lassen sich nach ihren Lieferanten, ihren Verantwortlichen und dem Ort der Datenhaltung filtern; Aufgaben nach Priorität, Phase, Bearbeiter und Anforderer. Roadmap, Planung, Mitwirkende und der Bericht zum Supportende folgen. Angeboten werden weiterhin nur die Werte, die die Person sehen darf.

**Ein einziges Feld überall.** Geschlossen passt es mit „+N“ in eine Zeile; geöffnet listet es Kästchen unter einer Suche. Vor der Version gespeicherte Links öffnen sich weiterhin.

Siehe die Seite [Berichte](https://doc.kadratis.com/de/reports/) des Handbuchs.

## Kad: eine Massenänderung, Datensatz für Datensatz geprüft

![In Kad die Karte einer Änderung des Verantwortlichen für vier Anwendungen, ein Kästchen abgewählt und die Zählung „3 von 4 behalten“.](/screenshots/blog/kad-bulk-card-2026-12-06.png)

Seit 26.11.9 ändert Kad ein Feld für eine ganze Auswahl von Anwendungen oder Budgetzeilen. Seine Karte gab eine Zählung und einen Satz: Man gab frei, ohne die betroffenen Datensätze zu sehen.

**Jetzt listet die Karte jeden Datensatz.** „Mach Nadia Lemaire zur IT-Verantwortlichen der Anwendungen der Kategorie Analytics“: Die Karte zeigt eine Zeile je Datensatz, mit Referenz, Name und dem Wert vorher und nachher. Datensätze, die diesen Wert bereits haben, und jene, die Sie nicht ändern dürfen, werden gesondert gezählt.

**Was man nicht anfassen will, nimmt man heraus.** Wird ein Datensatz abgewählt, verschwindet er aus der Karte, und die Zählung folgt: „3 von 4 behalten“. Die Freigabe schreibt nur die behaltenen Datensätze. Danach sagt jede Zeile der Karte **Geändert**, **Nicht geändert** oder **Ausgeschlossen**.

**Nichts Ungesehenes wird geschrieben.** Hat sich die Auswahl zwischen Karte und Freigabe geändert, etwa weil eine andere Person einen Datensatz bearbeitet hat, wird die Freigabe abgelehnt und nichts geschrieben: Man bittet Kad um eine neue Karte.

Kad liest und nennt Listenwerte jetzt mit ihrem Namen, wie die Bildschirme, und liest die Mitwirkenden des Portfolios, wie der MCP-Server.

Siehe [Datensätze in großer Zahl ändern](https://doc.kadratis.com/de/ai-assistant/#changing-records-in-bulk) auf der Kad-Seite des Handbuchs.

## Der Verlauf der Änderungen

![Die Seite Währungen mit geöffnetem Bereich Verlauf: die geänderten zulässigen Währungen, von wem, wann, vorher und nachher.](/screenshots/blog/settings-history-2026-12-06.png)

Ein geänderter Wechselkurs, eine aufgehobene Sperre, eine erweiterte Rolle: Um herauszufinden, wer es war, musste man das gesamte Audit-Protokoll durchsuchen, das nur Administratoren offensteht.

**Eine Schaltfläche Verlauf auf den Einstellungsseiten.** Die meisten Einstellungsseiten der Organisation, der Module und der Installation haben eine Schaltfläche **Verlauf**: wer was wann geändert hat, mit dem Wert vorher und nachher. Auf einer Seite, die eine Liste führt, nennt jeder Eintrag die geänderte Zeile.

**Ein lesbares Protokoll.** Feldnamen in Ihrer Sprache, lesbare Werte, verknüpfte Datensätze mit Referenz und Namen. Das Detail eines Exports nennt seine Suche, seine Sortierung und seine Filter.

**Personen und Rollen haben ihren Verlauf.** Identität, Rollen und Datenzugriff einer Person; Name und Rechte einer Rolle. Er lässt sich am Bildschirm lesen, und über Kad und den MCP-Server für alle, die Benutzer mit Zugriff auf alle Daten verwalten.

**Verknüpfungen sind auf beiden Seiten sichtbar.** Eine zwischen zwei Datensätzen gesetzte oder entfernte Verknüpfung erscheint im Verlauf des einen wie des anderen. Der Verlauf einer Budgetzeile sagt, was sich in ihren Mengen- und Preiszeilen geändert hat, und eine Änderung durch Kad schreibt dort nur einen Eintrag, wie am Bildschirm.

Siehe die Seiten [Audit-Protokoll](https://doc.kadratis.com/de/audit-log/) und [Verlauf der Datensätze](https://doc.kadratis.com/de/record-history/) des Handbuchs.

## Eine Einstellung finden und ohne Speichern-Schaltfläche ändern

![Die Seite Alle Einstellungen, eine Suche nach „API key“ und die gefundenen Seiten, unter Mein Konto und Administration, jede mit ihrem Menüpfad.](/screenshots/blog/all-settings-search-2026-12-06.png)

Einstellungen liegen auf mehreren Ebenen: im Konto des Benutzers, im Menü jedes Moduls, in der Administration, in der Installation. Nichts sagte, wo man suchen sollte.

**Eine Seite Alle Einstellungen.** Sie öffnet sich aus dem Menü Ihres Kontos und listet alle Einstellungsseiten, die Sie öffnen dürfen, geordnet nach Mein Konto, nach Modul, Administration und Installation, jede mit ihrem Menüpfad. Ihre Suche findet eine Seite über ihren Namen oder den ihrer wichtigsten Einstellungen.

**Kad weiß, wo welche Einstellung liegt.** „Wo ändert man die Standardwährung?“: Kad antwortet mit dem Menüpfad und dem Link zur Seite und sagt, ob Sie sie ändern dürfen. Wenn nicht, nennt Kad das fehlende Recht und wer es vergeben kann. MCP-Clients haben dieselbe Suche.

**Drei Wörter für drei Bereiche.** Administration für die Organisation, Einstellungen für ein Modul, Mein Konto für die Person: in den Menüs, auf den Seiten, bei Kad und im Handbuch. Die Modulnamen sind im oberen Menü kürzer.

**Einstellungen speichern sich selbst.** Das automatische Speichern gilt jetzt auf allen Seiten. Keine Schaltfläche Speichern mehr. Die Kopfzeile der Seite zeigt fortlaufend **Gespeichert** oder **Nicht gespeichert**.

**„Mein Konto“ hat einen Reiter Sicherheit.** Dort ändert man sein Passwort, ohne den Umweg über eine E-Mail, und die anderen Geräte werden innerhalb von fünfzehn Minuten abgemeldet. Personen mit Zugang zum MCP-Server erstellen ihre eigenen API-Schlüssel unter **Verbundene Apps**.

Siehe die Seiten [Alle Einstellungen](https://doc.kadratis.com/de/all-settings/) und [Wo welche Einstellung liegt](https://doc.kadratis.com/de/settings-map/) des Handbuchs.

## Weitere Verbesserungen

- **Ein Recht Organisation.** Das Branding, die Authentifizierung und das Audit-Protokoll unterliegen einem eigenen Recht, das alle Administrator-Rollen erhalten sowie jene, die Benutzer verwalteten. Die mitgelieferte Rolle Budget-Leser liest weiterhin alle Zeilen und alle Berichte, öffnet aber die Budget-Einstellungen nicht mehr.
- **Branding.** Ein Arbeitsbereich ohne eigenes Logo zeigt das von Kadratis, hell oder dunkel je nach Modus. **Namen des Arbeitsbereichs verwenden** zeigt den Namen anstelle jedes Logos.
- **Integrationen.** GLPI, PRTG und Netbox haben dieselbe Verbindungskarte: ein Status, **Testen** und **Speichern**, der letzte Test mit Datum und Antwort.
- **Auswahlfelder.** Gesellschaften, Abteilungen und Supportverträge zeigen ihre Referenz neben dem Namen, und wer im Auswahlfeld eine Referenz eingibt, findet den Datensatz.
- **Erste Schritte.** Der Hinweis zum aktuellen Schritt wird zu einer Zeile unter der oberen Leiste und verdeckt die Seite nicht mehr.
- **Eingabe.** Ein Name mit zwei Leerzeichen, einem Tabulator oder einem geschützten Leerzeichen zwischen seinen Wörtern wird von Importen, Massenänderungen und Kad erkannt. Eine Aufgabe, die Sie sich selbst zuweisen, schickt Ihnen keine E-Mail mehr.

## Für On-Premise-Installationen

Einige Einstellungen der Installation wandern auf den Bildschirm, unter **Administration > Installation**, und gelten ohne Neustart. Ein in der Konfigurationsdatei gesetzter Wert hat weiterhin Vorrang und wird gesperrt angezeigt.

- **E-Mail**: ein SMTP-Server oder ein Resend-Konto, mit einer Testnachricht.
- **Sicherheit**: die Sitzungsdauer, die Gültigkeit der Passwort- und Einladungslinks, die Aufbewahrung der Anmeldeereignisse.
- **Externe Datenquellen**: die Schwachstellen-Feeds und der Technologiekatalog, aktiviert oder nicht, und der Test des NVD-Schlüssels.
- **Konfigurationsdatei**: schreibgeschützt, der Wert jeder Variablen und seine Herkunft; Geheimnisse erscheinen nur als gesetzt oder nicht gesetzt.
- **Microsoft Entra ID**: Die Microsoft-Anwendung wird auf der Seite Authentifizierung eingerichtet und getestet, und die Microsoft-Anmeldung wird ohne Neustart aktiviert. Ein Schalter deaktiviert die tägliche Verzeichnissynchronisierung für einen Arbeitsbereich.
- **Images**: Das API-Image kann die Migrationen als eigenen Schritt ausführen, und `GET /health/ready` sagt einem Orchestrator, ob eine Instanz Datenverkehr annehmen darf. Das Web-Image läuft ohne Root-Rechte. Eine Installation per Compose ändert nichts.

Empfohlen: `AI_SETTINGS_ENCRYPTION_SECRET` in `SETTINGS_ENCRYPTION_SECRET` umbenennen (der alte Name funktioniert weiterhin) und Ihre Konfigurationsdatei mit `infra/.env.onprem.example` vergleichen, das jetzt alle Variablen mit ihrem Standardwert auflistet. Das Handbuch erhält eine [Referenz der Konfiguration](https://doc.kadratis.com/de/on-premise/configuration-reference/).

## Aktualisieren

Im gehosteten Dienst ist nichts zu tun: Sie sind bereits auf 26.12.1.

Wenn Sie Kadratis selbst betreiben und dem stabilen Zweig folgen, wechseln Sie direkt zu 26.12.1. Es ist keine Aktion erforderlich, und die Migrationen laufen beim Start. Lesen Sie zuvor den On-Premise-Abschnitt der Versionshinweise zu [26.11.10](https://github.com/kanap-hq/KANAP/releases/tag/v26.11.10) und [26.12.1](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1). Das Verfahren steht im [Betriebsleitfaden](https://doc.kadratis.com/de/on-premise/operations/#upgrade-verfahren).

## Neue Versionen verfolgen

- **Auf GitHub**: Beobachten Sie das Repository und wählen Sie „Releases“, um bei jeder Version benachrichtigt zu werden.
- **Im Blog**: Abonnieren Sie den [RSS-Feed](/de/blog/rss.xml).
- **Auf der Website**: Das [Changelog](/de/changelog) listet alle Versionsartikel.

[Technische Details und vollständige Liste der Änderungen](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1)
