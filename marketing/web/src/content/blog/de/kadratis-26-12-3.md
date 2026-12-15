---
title: "Kadratis 26.12.3: ein Roadmap-Update simulieren und freigeben"
description: "Die Portfolioplanung zeigt, welche Projekte voraussichtlich zu spät fertig werden, und warum. Ändern Sie Prioritäten, passen Sie eine Frist an, fügen Sie eine Anfrage hinzu und geben Sie die neuen Termine mit einem Klick frei. Die Projektkosten vergleichen außerdem jetzt die finanzierten, geplanten und erfassten Tage jedes externen Dienstleisters."
date: 2026-12-15
topic: release
features: [portfolio, ai, it-landscape]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: kadratis-26-12-3
---

Eine Roadmap entsteht oft in einer Tabellenkalkulation: Termine Projekt für Projekt gesetzt, der Aufwand getrennt geschätzt. Wenn ein Projekt aus dem Ruder läuft, ist schwer zu sagen, warum, und wenn sich die Prioritäten ändern, ist es noch schwerer, alles neu zu berechnen. Kadratis macht Ihnen das Leben leichter:

- Die Roadmap zeigt, welche Projekte voraussichtlich zu spät fertig werden und wer die Schlüsselressourcen sind.
- Die Simulation probiert andere Prioritäten aus, nimmt eine neue Anfrage oder eine Frist auf und ändert nichts vor der Freigabe.

Die Projektkosten vergleichen außerdem jetzt für jeden externen Dienstleister die finanzierten, geplanten und erfassten Tage.

## Welche Projekte zu spät fertig werden, und warum

![Die Roadmap des Portfolios: oben die vier Kennzahlen, rechts das Panel „Warum dieses Datum“ zu einem Projekt, das sieben Wochen im Verzug ist.](/screenshots/blog/roadmap-why-this-date-2026-12-15.png)

Über eine Roadmap wird oft auf Grundlage statischer Daten entschieden, auf Annahmen, deren Bestand sich kaum dauerhaft und vollständig pflegen lässt. Und selbst wenn man sie einmal sehr sorgfältig aufbaut, ist zwei Monate später alles neu zu machen: neue Prioritäten, mehr oder weniger Ressourcen, die unvermeidlichen Überraschungen... Die in Kadratis integrierte Planung erleichtert den Aufbau und die Aktualisierung einer realistischen Roadmap, gestützt auf die Verfügbarkeit Ihrer Mitwirkenden und den verbleibenden Aufwand jedes Projekts.

**Die Planung öffnet sich direkt auf der Roadmap.** Kadratis berechnet die Termine jedes Projekts aus seinem Rang, seinem Aufwand, seinen Abhängigkeiten und der Verfügbarkeit jeder Person. Vier Kennzahlen fassen das Ergebnis zusammen: **Verspätete Projekte**, **Kritische Ressourcen** (die Personen, deren Auslastung das Ende der verspäteten Projekte bestimmt), **Ende der Roadmap** und **Zu vervollständigen**.

**Jedes Datum wird erklärt.** Klicken Sie auf ein Projekt: Das Panel **Warum dieses Datum** nennt seine kritische Ressource und die ihr verbleibenden Tage, die Wochen, in denen das Projekt verschoben oder pausiert wurde und durch welche Projekte, die Projekte, von denen es abhängt, und seine Frist, eingehalten oder verfehlt. Klicken Sie auf eine Person: Ihre Projekte, ihre Tage auf jedem davon und die Woche, ab der sie wieder verfügbar ist, werden angezeigt.

**Neue Vorgaben für Projekte.** Ein Projekt kann eine **Frist** und einen frühesten Starttermin (**Nicht vor**) haben. Sein Feld **Teamarbeit** legt fest, wie es geführt wird: **Gemeinsam**, wenn die Mitwirkenden gleichzeitig vorankommen müssen, oder **Jeder für sich**, wenn jede Person ihren Teil beginnen kann, sobald sie verfügbar ist. Ein Projekt, das seine Frist zu verfehlen droht, erhält vorrangig Zeit, ohne seinen Rang zu ändern.

**Fehlende Daten werden aufgelistet.** **Zu vervollständigen** führt die Projekte ohne Aufwand oder ohne benannte Person auf, sowie die Verfügbarkeiten, die auf ihrem Standardwert geblieben sind. Jede Zeile führt zum Datensatz, der zu korrigieren ist.

Siehe die Seite [Portfolio-Planung](https://doc.kadratis.com/de/portfolio-planning/) des Handbuchs.

## Simulieren, bevor Sie freigeben

![Eine Simulation: Ohne PRJ-15 endet die Roadmap einen Monat früher, und PRJ-14 ist nur noch vier Wochen im Verzug.](/screenshots/blog/roadmap-simulation-2026-12-15.png)

**Arbeiten Sie an Ihrer Roadmap, ohne etwas zu ändern.** Wählen Sie **Simulation**: Ziehen Sie ein Projekt, um seinen Rang zu ändern, nehmen Sie eines heraus, ändern Sie die Zahl gleichzeitiger Projekte pro Person oder testen Sie eine Frist. Die Termine werden bei jeder Änderung neu berechnet. Die Zusammenfassung zeigt, wie viele Projekte früher, später oder in derselben Woche enden und wie viele Fristen der Plan einhält. **Vergleichen** misst die Wirkung einer Einstellung auf das Ende der Roadmap, die durchschnittliche Projektdauer und die eingehaltenen Fristen.

**Simulieren Sie eine Anfrage, bevor Sie sie annehmen.** Ein Fachbereich wünscht ein neues Projekt: **Anfrage simulieren** setzt es gemäß seiner Bewertung in die Roadmap, mit seinem Aufwand und seinem Team, auch wenn dieses unvollständig ist. Sie sehen, welche Projekte sich verschieben, bevor Sie antworten. Die Simulation legt kein Projekt an.

**Die Freigabe speichert eine Version.** **Link kopieren** bewahrt die Simulation auf, um sie später wieder aufzunehmen. **Freigeben** aktualisiert die geplanten Termine der Projekte und speichert eine Version der Roadmap. **Versionen** zeigt jeden freigegebenen Plan, **Spätere Endtermine** die Projekte, deren Ende sich seitdem verschoben hat, und eine neue Simulation kann von einer früheren Version ausgehen.

**Die Verfolgung über die Zeit.** Der Bericht **Periodenrückblick** fasst die Terminänderungen je Freigabe der Roadmap zusammen. Für abgeschlossene Projekte vergleicht **Fluss und Alter** den Abschlusstag mit dem beim Start geplanten Ende. Die Zeitachse eines Projekts kennzeichnet Phasen und Meilensteine, die außerhalb seiner geplanten Termine liegen.

**Kad und der MCP-Server kennen die Roadmap.** Fragen Sie Kad, warum ein Projekt im März endet oder welche Projekte später fertig würden, wenn jede Person nur ein Projekt gleichzeitig bearbeitet. Kad erklärt die Termine, simuliert eine Variante und schlägt die Freigabe zu Ihrer Genehmigung vor: **Simulation öffnen** zeigt die genaue Reihenfolge, die Einstellungen und die Termine, bevor Sie genehmigen.

**Wer sieht, wer freigibt.**

- Für das Öffnen der Roadmap und das Simulieren ist Lesezugriff auf **Portfolioplanung** und auf **Projekte** nötig.
- Lesezugriff auf **Portfolioberichte** zeigt die Auslastung jeder Person. Ohne dieses Recht wird die Auslastung je Team angezeigt.
- Für die Freigabe sind **Portfolioplanung** auf Administratorebene und **Projekte** auf Mitgliedsebene nötig. Prüfen Sie bei einer On-Premise-Installation Ihre benutzerdefinierten Rollen entsprechend.

## Die Projektkosten: finanzierte, geplante und erfasste Tage

![Ein externer Dienstleister, bezahlt über die Zeile BL-111 im Workday-Projekt: budgetierte, geplante und erfasste Tage je Geschäftsjahr, und die Beträge im Detail.](/screenshots/blog/project-funded-days-2026-12-15.png)

Die 26.12.2 hat den Reiter **Kosten** der Projekte in einer ersten Version geliefert. Die 26.12.3 ergänzt ihn um eine Frage, die sich jede Projektleitung mit externen Dienstleistern stellt: Reichen die eingekauften Tage?

**Die finanzierten Tage im Vergleich zum Aufwand.** Öffnen Sie im Reiter **Kosten** die Budgetzeile, die einen externen Dienstleister bezahlt. Für jedes Geschäftsjahr vergleichen zwei Abweichungen die geplanten und die erfassten Tage mit den für dieses Projekt budgetierten Tagen. Der Abschnitt **Beträge** zeigt, was die Zeile zu den Projektkosten beiträgt, sobald die Zeit der Person gezählt ist.

**Korrigieren Sie die eine oder die andere Seite.** **Aufwand anpassen** richtet den Aufwand der Person an den finanzierten Tagen aus, und die Roadmap berücksichtigt das bei der nächsten Berechnung. **Budget anpassen** ändert den Anteil des Projekts an der Zeile für ein Geschäftsjahr. Jede Anpassung wird vor der Bestätigung angezeigt. Der Vertrag, die anderen Projekte und die erfasste Zeit bleiben unverändert.

**Lücken werden vor dem Einfrieren des Budgets sichtbar.** Fehlende Tageskosten oder eine fehlende Zuordnung werden gemeldet, bevor das Projektbudget eingefroren wird. Kad gibt an, welcher Tagessatz in jedem Jahr galt und woher er stammt.

Siehe [Finanzierte Tage mit dem Aufwand vergleichen](https://doc.kadratis.com/de/portfolio-projects/#finanzierte-tage-mit-dem-aufwand-vergleichen) auf der Seite Projekte des Handbuchs.

## Weitere Verbesserungen

- **Schnittstellen.** Die Liste filtert nach Middleware, Muster und Format über alle Teilstrecken einer Schnittstelle, und **Ohne Middleware** findet die direkten Schnittstellen. Die Karte passt ihren Ausschnitt bei jedem Filter an, filtert nach Unternehmen und beschriftet die Verbindungen mit Schnittstellencode, Referenz oder Name. Der Export der Anwendungen bietet eine Kopie ihrer Unternehmen und Bereitstellungen, zum Lesen in einer Tabellenkalkulation.
- **Beispieldaten.** Sie zeigen jetzt Planungsvorgaben, die Finanzierung externer Dienstleister und Projektbudgets: Eine [Testversion](/de/trial/start) zeigt die Roadmap vom ersten Tag an.

## Neue Versionen verfolgen

- **Auf GitHub**: Beobachten Sie das Repository und wählen Sie „Releases“, um bei jeder Version benachrichtigt zu werden.
- **Im Blog**: Abonnieren Sie den [RSS-Feed](/de/blog/rss.xml).
- **Auf der Website**: Das [Changelog](/de/changelog) listet alle Versionsartikel.

[Technische Details und vollständige Liste der Änderungen](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.3)
