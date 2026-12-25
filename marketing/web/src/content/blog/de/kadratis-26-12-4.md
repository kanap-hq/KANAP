---
title: "Kadratis 26.12.4: Schnittstellen im Fokus"
description: "Der Datensatz einer Schnittstelle ist von Grund auf neu gestaltet: mehrere Quellen und mehrere Ziele, eine Instanz pro Umgebung oder Standort, die Jobs und die Zuordnung der Felder. Anwendungen werden standardmäßig vom gesamten Konzern genutzt, und Kad simuliert eine Roadmap und bereitet ihre Freigabe in derselben Anfrage vor."
date: 2026-12-24
topic: release
features: [it-landscape, ai]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: kadratis-26-12-4
---

Die 26.12.4 steht im Zeichen der Schnittstellen: Ihr Datensatz ist komplett neu aufgebaut, und ein [eigener Artikel](/de/blog/schnittstellen-dokumentieren-vom-geschaeftsfluss-bis-zur-feldzuordnung) stellt ihn im Detail vor. Drei weitere Änderungen sind wichtig:

- Eine Anwendung wird vom gesamten Konzern genutzt oder von den Unternehmen, die Sie auswählen. Sie steht nie mehr ohne Unternehmen da.
- Kad simuliert eine Roadmap und bereitet ihre Freigabe in derselben Anfrage vor.
- Datumsangaben und der Periodenrückblick sind leichter zu lesen.

## Schnittstellen: ein Datensatz für den ganzen Austausch

![Der Reiter „Fluss“ einer Schnittstelle: eine Quelle, drei Ziele, zwei über Middleware und eines direkt.](/screenshots/blog/interface-flow-2026-12-24.png)

Bisher verband eine Schnittstelle eine Quellanwendung mit einer Zielanwendung. Ein ERP, das dieselben Daten an drei Anwendungen sendet, brauchte drei Datensätze, die getrennt zu pflegen waren.

**Mehrere Quellen, mehrere Ziele.** Eine Schnittstelle beschreibt jetzt den ganzen Austausch, direkt oder über Middleware. Sie können den Weg eines Ziels ändern und die anderen unverändert lassen.

**Drei Reiter gliedern den Datensatz.** **Fluss** zeichnet, wer was an wen sendet. **Instanzen** dokumentiert den Betrieb in jeder Umgebung oder an jedem Standort: Bereitstellungen, Jobs und Netzwerkverbindungen. **Datenzuordnung** beschreibt die Nachrichten und ihre Felder.

**Eine Ebene oder zwei, je nach Organisation.** Für eine einfache Struktur genügen die Flüsse: wer was an wen sendet, über welche Middleware. In einem Konzern, in dem jedes Unternehmen eigene Bereitstellungen hat, fügen die Instanzen eine zweite Ebene hinzu, ganz nah an den Servern und den Jobs.

**Die Schnittstellenkarte folgt diesen beiden Ebenen.** Die Ansicht **Fluss** zeigt jeden beschriebenen Austausch, auch ohne Instanz. Die Ansicht **Instanzen** zeigt die tatsächlich genutzten Bereitstellungen, Umgebung für Umgebung.

**Ein Job wird nur einmal beschrieben.** Er hat seinen Namen, seinen Ausführungsort und seine Einstellungen: Auslöser, Format, Adressen. Mehrere Schnittstellen können ihn verwenden, und eine Änderung im Fenster des Jobs gilt für alle.

**Ein Schnittstellentyp.** Dieses neue optionale Feld ordnet Ihre Schnittstellen nach Ihrer eigenen Liste: Acht Typen sind zu Beginn vorgegeben, darunter intern, Kunde, Lieferant und Bank. Die Schnittstellenliste und die Schnittstellenkarte filtern nach Typ. Die Datenkategorie wird optional.

**Zum Weiterlesen**: Braucht es eine Schnittstelle oder mehrere, wie teilt man einen Job, wie misst man die Auswirkungen einer Änderung? Lesen Sie [Schnittstellen dokumentieren, vom Geschäftsfluss bis zur Feldzuordnung](/de/blog/schnittstellen-dokumentieren-vom-geschaeftsfluss-bis-zur-feldzuordnung).

## Anwendungen: standardmäßig der gesamte Konzern

Eine Anwendung konnte ganz ohne Unternehmen sein. Ihre berechnete Benutzerzahl blieb dann bei 0, und ihre Schnittstellen verschwanden von der Karte, sobald Sie ein Unternehmen auswählten.

**Eine neue Anwendung wird vom gesamten Konzern genutzt**, auch von später angelegten Unternehmen. Um sie einzuschränken, wählen Sie die Unternehmen ab, die sie nicht nutzen: Die anderen bleiben ausgewählt. **Alle** und **Keine** unter der Liste ersparen es Ihnen, die Unternehmen einzeln anzukreuzen.

**Das letzte Unternehmen lässt sich nicht mehr entfernen.** Wählen Sie ein anderes oder **Gesamter Konzern**. Dieselbe Regel gilt im Datensatz, beim Import und mit Kad.

Siehe die Seite [Anwendungen](https://doc.kadratis.com/de/applications/) des Handbuchs.

## Kad: simulieren und die Freigabe vorbereiten, in einer Anfrage

**Die Roadmap.** Bitten Sie Kad, jede Person auf ein Projekt gleichzeitig zu begrenzen und die Freigabe vorzubereiten: Kad simuliert die Variante und legt sie Ihnen in derselben Antwort vor. **Simulation öffnen** zeigt die Reihenfolge, die Einstellungen und die Termine, bevor Sie genehmigen. Lehnen Sie ab, bleiben die Projekttermine unverändert.

**Verträge.** Geben Sie Kad die Referenz eines Vertrags und ein Datum: Kad bereitet die Aufgabe für die Verlängerung vor, mit dem Vertrag verknüpft, und Sie genehmigen sie.

**Analysedimensionen.** Wenn Sie fragen, welcher Wert für eine Budgetzeile passt, schlägt Kad auch die Werte vor, die noch keine Zeile verwendet.

## Weitere Verbesserungen

- **Periodenrückblick.** Der Portfoliobericht beschreibt jede Änderung mit den Worten der Oberfläche und den Namen der Datensätze, auch in seinen Exporten.
- **Datumsangaben.** Sie sind auf allen Bildschirmen gleich geschrieben, zum Beispiel „13. Okt. 26“.
- **Projektfristen.** Zeigen Sie auf eine Frist, um zu sehen, mit welchem Enddatum sie verglichen wird: dem geplanten Ende auf der Zeitachse des Projekts, dem berechneten Ende auf der Roadmap.
- **Importe.** Enthält eine Datei dieselbe Spalte zweimal, nennt die Fehlermeldung sie, in Ihrer Sprache. Wenn Kad einen Import vorbereitet, wird jeder geänderte Wert angezeigt, vorher und nachher.
- **Verbindungskarte.** Sie öffnet sich auf der Produktion, mit einem Filter nach Umgebung. Klicken Sie auf eine Verbindung: Ihr ganzer Weg wird hervorgehoben, über alle durchlaufenen Geräte hinweg.
- **Supportende.** Eine Version im erweiterten Support erscheint zum Ende ihres Standardsupports, mit dem Enddatum des erweiterten Supports.
- **Barrierefreiheit.** Screenreader lesen die Feldnamen in Datensätzen, Filtern und Fenstern vor.

## Aktualisieren

**Ihre Schnittstellen werden übernommen.** Jede bereits konfigurierte Umgebung wird zu einer Instanz, mit ihren Netzwerkverbindungen. Die technischen Einstellungen jedes Flusses gehen in einen Job über. Die Zuordnungsregeln bleiben erhalten.

**Prüfen Sie Anwendungen ohne Unternehmen.** Sie wechseln zu **Gesamter Konzern**, und ihre berechnete Benutzerzahl steigt von 0 auf die des Konzerns. Um sie vor dem Upgrade durchzusehen, wählen Sie **Keine** im Filter **Unternehmen** der Anwendungsliste.

**Wenn Sie Kadratis selbst betreiben**, erstellen Sie vor dem Upgrade eine Sicherung: Die Migrationen laufen beim Start automatisch, und die Rückkehr zur vorherigen Version erfordert eine Wiederherstellung. Lesen Sie den On-Premise-Abschnitt der [Versionshinweise](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4) und folgen Sie dann dem Verfahren in der [Betriebsanleitung](https://doc.kadratis.com/de/on-premise/operations/#upgrade-verfahren).

## Neue Versionen verfolgen

- **Auf GitHub**: Beobachten Sie das Repository und wählen Sie „Releases“, um bei jeder Version benachrichtigt zu werden.
- **Im Blog**: Abonnieren Sie den [RSS-Feed](/de/blog/rss.xml).
- **Auf der Website**: Das [Changelog](/de/changelog) listet alle Versionsartikel.

[Technische Details und vollständige Liste der Änderungen](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4)
