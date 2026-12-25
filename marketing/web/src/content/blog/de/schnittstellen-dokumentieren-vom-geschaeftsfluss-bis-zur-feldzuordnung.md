---
title: "Schnittstellen dokumentieren, vom Geschäftsfluss bis zur Feldzuordnung"
description: "Wer sendet was an wen, mit welchem Job und auf welchen Servern: wie Sie eine Schnittstelle in Kadratis beschreiben, sich zwischen einem Datensatz und mehreren entscheiden und die Auswirkungen eines Ausfalls oder einer Änderung leicht ermitteln."
date: 2026-12-24
topic: mapping
features: [it-landscape]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: documenting-interfaces
---

Der Job, der die Preise verteilt, ist letzte Nacht fehlgeschlagen. Welche Anwendungen sind betroffen? Der Scheduler zeigt den Job als fehlerhaft an, sagt aber nichts über die Auswirkungen. Das Architekturschema zeigt die Anwendungen, aber nicht die Jobs. Bleibt die Tabelle der Datenflüsse, aber ist sie aktuell?

Dieselbe Suche beginnt von vorn, wenn sich das Format eines Exports ändert, wenn eine Middleware ersetzt wird oder wenn eine Tochtergesellschaft den Konzern verlässt.

Kadratis führt diese Informationen im Datensatz der Schnittstelle zusammen. Nehmen wir ein Beispiel: Die Preise gehen von SAP über eine Middleware an den Onlineshop und das CRM, und direkt an das Data Warehouse.

## Eine Ebene oder zwei, je nach Organisation

Eine Schnittstelle wird auf zwei Ebenen beschrieben, und die zweite ist optional.

**Die Flüsse allein** genügen für eine einfache Struktur: wer was an wen sendet, über welche Middleware. Auf dieser Ebene zeichnet die Karte bereits Ihren gesamten Datenaustausch, und Sie können die Feldzuordnung dokumentieren.

**Flüsse und Instanzen** eignen sich für einen Konzern, in dem jedes Unternehmen oder jeder Standort eigene Bereitstellungen hat. Der Fluss bleibt gemeinsam, und jede Instanz bildet die Realität vor Ort ab: ihre Bereitstellungen, ihre Jobs, die Server, auf denen sie laufen, und die Netzwerkverbindungen.

Sie entscheiden für jede Schnittstelle einzeln. Eine Schnittstelle, die nur mit ihren Flüssen beschrieben ist, kann später Instanzen erhalten, ohne dass Sie etwas neu machen müssen.

## Der Fluss: wer was an wen sendet

![Der Reiter „Fluss“ der Schnittstelle „Preise“ (Prices): SAP als Eingang, drei Ausgänge, zwei über die Middleware und einer direkt.](/screenshots/blog/interface-flow-2026-12-24.png)

**Eine Zeichnung für den ganzen Austausch.** Der Reiter **Fluss** zeigt SAP als Eingang und drei Ausgänge. Klicken Sie auf **+** neben **Eingänge** oder **Ausgänge**, um einen hinzuzufügen. Zeigen Sie auf einen Ausgang, um die Eingänge zu erkennen, die ihn versorgen. Das hilft, wenn sich mehrere Quellen in der Middleware kreuzen.

**Direkt und über Middleware in derselben Schnittstelle.** Das Data Warehouse läuft vielleicht eines Tages über die Middleware: Öffnen Sie dieses Ziel, ändern Sie seinen Weg, und die beiden anderen bleiben unverändert.

**Die Folgen werden vor der Bestätigung angezeigt.** Wenn eine Änderung des Wegs Konfigurationen und ihre Jobs löscht oder Zuordnungsregeln betrifft, listet eine Vorschau sie auf, zusammen mit den Netzwerkverbindungen, zu denen dann keine Schnittstelle mehr gehört.

## Die Instanzen: wo die Schnittstelle läuft

![Der Reiter „Instanzen“: zwei Produktionsinstanzen, eine pro Shop, mit ihren Bereitstellungen.](/screenshots/blog/interface-instances-2026-12-24.png)

Der Fluss sagt, was fachlich ausgetauscht wird. Eine Instanz sagt, wie das technisch funktioniert: in welcher Umgebung, mit welcher Bereitstellung, welchen Jobs, welchen Adressen. Jede Instanz hat ihre eigene Zeichnung.

**Eine Umgebung kann mehrere Instanzen haben.** Das ist typischerweise der Fall, wenn dieselbe Schnittstelle technisch für mehrere Unternehmen des Konzerns bereitgestellt ist. Zum Beispiel, wenn ein Unternehmen zwei unabhängige Onlineshops hat. Versorgt ein einziger Job beide zusammen, genügt eine Instanz mit zwei Zielen. Hat jeder Shop eigene Jobs, die getrennt gestartet werden, legen Sie eine Schnittstelleninstanz pro Shop an.

**Was fehlt, ist sichtbar.** **Zu ergänzen** kennzeichnet einen Teil des Austauschs, der in der Instanz noch nicht beschrieben ist. Wenn die QA das Data Warehouse nicht versorgt, sagt **Für diese Instanz ausschließen** das eindeutig. Eine orange Warnung kennzeichnet eine Bereitstellung außerhalb der erwarteten Umgebung, zum Beispiel eine QA, die aus der Produktion liest.

## Die Jobs und das Netzwerk

![Das Fenster des Jobs SAP_PRICES: die beiden Schnittstellen, die ihn verwenden, sein Ausführungsort und seine Einstellungen.](/screenshots/blog/interface-job-2026-12-24.png)

**Jobs haben ihren festen Platz.** Geben Sie den **Jobnamen** ein und unter **Ausgeführt auf** die Anwendung oder den Server, auf dem er läuft: die Middleware, Ihren Scheduler, einen Server mit einer geplanten Aufgabe. Mehrere Jobs können aufeinander folgen, in der angezeigten Reihenfolge.

**Jeder Job hat sein Fenster**, das sich über den Pfeil hinter seinem Namen öffnet. Es fasst seine technischen Einstellungen zusammen: Rolle, Auslöser, Format, Authentifizierung, Adressen, Monitoring-URL. Dort verknüpfen Sie auch die Nachrichten, die er verarbeitet.

Zurück zum fehlerhaften Job: Geben Sie seinen Namen in die Suche der Schnittstellenliste ein. Die Schnittstelle „Preise“ erscheint. Unter **Instanzen** zeigt die Zeichnung, wo dieser Job zum Einsatz kommt und welche Anwendungen er versorgt.

**Vom Fluss zum Netzwerk.** Ordnen Sie jedem Austausch seine Netzwerkverbindung zu: Kadratis schlägt zuerst die der beteiligten Server vor. Ein orangefarbenes unterbrochenes Kettenglied kennzeichnet einen aktiven Austausch ohne Verbindung. In der anderen Richtung listet der Datensatz einer Verbindung die Schnittstellen auf, die sie nutzen: Sehen Sie dort nach, bevor Sie einen Port schließen. So lassen sich fachliche und technische Flüsse einander zuordnen und in Auswirkungsanalysen verbinden.

## Die Feldzuordnung, Nachricht für Nachricht

![Der Reiter „Datenzuordnung“: die Nachricht „Price list“, ihre Gruppen „Kopf“ und „Position“ und deren Regeln.](/screenshots/blog/interface-mapping-2026-12-24.png)

Eine Nachricht steht für eine Art des Austauschs: eine Bestellung, einen Preis, einen Fertigungsauftrag... Sie hat ihre eigenen Regeln und kann mehreren Zielen dienen.

**Eine Regel liest sich von links nach rechts**, vom Quellfeld über den Vorgang zum Zielfeld. Sie kann mehrere Felder lesen, eine Bedingung tragen, sich auf bestimmte Umgebungen beschränken und Beispielwerte festhalten. Die Suche findet ein Feld in allen Gruppen: `Währung` zeigt die im Kopf und die in jeder Position.

Zusammen dokumentieren die Regeln genau, welche Datenstrukturen durch Ihre Schnittstellen laufen und welche Zuordnungsregeln dafür gelten.

**Vom Fluss zur Zuordnung mit einem Klick.** Unter **Fluss** kennzeichnet ein Symbol die Flüsse, die Nachrichten tragen. Klicken Sie darauf, um deren Zuordnung zu öffnen.

## Eine Schnittstelle oder mehrere?

Die Frage stellt sich schon beim zweiten Empfänger. Verantwortliche, Kritikalität und Lebenszyklus gelten für die ganze Schnittstelle: Das ist das erste Kriterium.

| Ihre Situation | In Kadratis |
| --- | --- |
| Dieselben Daten, an mehreren Standorten oder für mehrere Unternehmen | Eine Schnittstelle, eine Instanz pro Standort |
| Dieselben zwei Anwendungen, mit unterschiedlichen Daten je nach Unternehmen | Eine Schnittstelle pro Unternehmen, auf dieses Unternehmen beschränkt |
| Mehrere Empfänger, mit denselben Verantwortlichen und derselben Kritikalität | Eine Schnittstelle, mehrere Ziele |
| Mehrere Empfänger, jeder mit eigenen Verantwortlichen, eigener Kritikalität oder eigenem Zeitplan | Eine Schnittstelle pro Empfänger |

**Derselbe Job kann mehreren Schnittstellen dienen.** Wenn eine einzige SAP-Extraktion zehn Schnittstellen versorgt, beschreiben Sie ihren Job einmal. In den anderen Schnittstellen geben Sie seinen Namen unter **Jobname** ein und wählen ihn in der Liste aus: Er bringt seine Einstellungen mit. Eine Änderung im Fenster des Jobs gilt für alle Schnittstellen, die unter seinem Titel genannt sind. Ändern Sie seinen Namen aus einem Fluss heraus, erhält nur die geöffnete Schnittstelle einen eigenen Job.

## Vor einer Änderung: Welche Auswirkungen hat sie?

![Die Schnittstellenkarte in der Ansicht „Fluss“: Der ganze Weg der Schnittstelle „Preise“ ist hervorgehoben, mit ihren Nachrichten und Jobs im Panel.](/screenshots/blog/interface-map-flows-2026-12-24.png)

**Die Karte folgt beiden Ebenen.** Die Ansicht **Fluss** zeigt jeden beschriebenen Austausch, auch ohne Instanz. Die Ansicht **Instanzen** zeigt die tatsächlich genutzten Bereitstellungen. Klicken Sie auf eine Kante: Der ganze Weg der Schnittstelle wird hervorgehoben, mit ihren Nachrichten und ihren Jobs.

- **Das Format einer Extraktion ändert sich.** Suchen Sie den Namen ihres Jobs in der Schnittstellenliste: Alle Schnittstellen, die ihn verwenden, erscheinen.
- **Eine Middleware muss ersetzt werden.** Filtern Sie in der Schnittstellenliste die Spalte **Middleware** nach dieser Anwendung: Übrig bleibt alles, was über sie läuft. **Exportieren** macht daraus eine Arbeitsdatei.
- **Nutzen Tests die Produktion?** Wählen Sie **QA** unter **Umgebung** und **Mindestens eine in Prod** unter **Bereitstellungen**, in der Liste oder in der Ansicht **Instanzen** der Karte.
- **Eine Tochtergesellschaft verlässt den Konzern.** Filtern Sie die Schnittstellenkarte nach diesem Unternehmen: Übrig bleiben die Datenflüsse, die es versorgen, und die Anwendungen, die sie verbinden.

**Oder fragen Sie Kad.** „Welche Schnittstelle startet den Job Nachtbestellungen?“, „Welche Regeln von INT-12 haben eine Bedingung?“ Kad, der KI-Agent, liest Instanzen, Jobs und Zuordnungsregeln mit Ihren Rechten. Kad kann auch eine Instanz, eine Änderung des Wegs oder die Änderung eines Jobs vorbereiten, die Sie vor dem Speichern genehmigen. Technische Adressen und die Monitoring-URL werden nicht an Kad übermittelt.

## Womit Sie anfangen

1. Exportieren Sie zwei oder drei Schnittstellen aus der Liste: Die Datei, als CSV oder Excel, dient als Vorlage. Ergänzen Sie sie mit Ihrer Tabelle der Datenflüsse und importieren Sie sie. Kadratis zeigt vor dem Laden einen Bericht. Eine Datei kann bis zu 100 Schnittstellen enthalten.
2. Beginnen Sie mit den Flüssen: Die Karte zeigt sie sofort. Wenn Sie die zweite Ebene brauchen, beschreiben Sie danach die Produktionsinstanzen Ihrer kritischsten Schnittstellen: Bereitstellungen, Jobs, Netzwerkverbindungen. QA und Zuordnung können folgen.
3. Suchen Sie den Namen eines Jobs, den Sie kennen, und prüfen Sie, ob die Antwort stimmt.

Alle Einzelheiten zu den Bildschirmen finden Sie auf den Seiten [Schnittstellen](https://doc.kadratis.com/de/interfaces/) und [Schnittstellenkarte](https://doc.kadratis.com/de/interface-map/) des Handbuchs. Die weiteren Neuerungen der Version stehen im [Artikel zur 26.12.4](/de/blog/kadratis-26-12-4). Kadratis ist Open Source und kostenlos testbar, [online](/de/trial/start) oder auf Ihren eigenen Servern.
