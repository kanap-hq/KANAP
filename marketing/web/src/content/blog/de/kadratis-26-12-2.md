---
title: "Kadratis 26.12.2: jede Menge Funktionen"
description: "Die Version 26.12.2 liefert die erste Version der Projektkosten und verbindet Ihr Portfolio eng mit dem IT-Budget. Außerdem bringt sie verknüpfte Werte für die Analysedimensionen, die die Erfassung beschleunigen, je Unternehmen bereitgestellte Anwendungen und Schnittstellen sowie ein Helm-Chart, das Kubernetes-Installationen erleichtert."
date: 2026-12-14
topic: release
features: [portfolio, budget, it-landscape, ai]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: kadratis-26-12-2
---

Kadratis verfolgte den Aufwand der Projekte in Tagen und das Budget in Beträgen, ohne beides zu verbinden. Die 26.12.2 führt sie in den Kosten jedes Projekts zusammen und bringt weitere Neuerungen:

- Ein Reiter Kosten bei Projekten und Anfragen: die bewertete Zeit, der Anteil der verknüpften Budgetzeilen, die erfassten Kosten, mit einem beim Start eingefrorenen Budget und einer verfolgten Abweichung.
- Die Analysedimensionen bieten verknüpfte Werte: Die Wahl eines Werts füllt die Felder, die davon abhängen.
- Anwendungen, Schnittstellen und Bereitstellungen geben an, welchen Unternehmen des Konzerns sie dienen.
- On-Premise-Installationen erhalten ein Helm-Chart für Kubernetes.

## Die Projektkosten direkt mit dem IT-Budget verbunden

![Der Reiter Kosten eines Projekts: das eingefrorene Budget, die Ist-Werte, die Hochrechnung und die Abweichung, dann die Übersicht nach Vertragsart und nach Kostenart.](/screenshots/blog/project-costs-2026-12-13.png)

Die Kosten eines Projekts entstehen meist in Excel: die aufgewendete Zeit aus dem Projektmanagement-Tool, multipliziert mit anderswo gepflegten Sätzen, dazu die Rechnungen der Dienstleister und der Einkäufe, im ERP zusammengesucht.

**Jetzt hat jedes Projekt und jede Anfrage einen Reiter Kosten.** Er zeigt die Schätzung, die Ist-Werte und die Hochrechnung, Geschäftsjahr für Geschäftsjahr, aus drei Quellen: die Zeit des Teams, bewertet mit den Tageskosten jeder Person oder ihrer Vertragsart, der Anteil der mit dem Projekt verknüpften Budgetzeilen und die direkt von Hand erfassten Kosten. Das Projektbudget wird beim Übergang zu **In Bearbeitung** eingefroren, und die Abweichung zur Hochrechnung wird aufgeschlüsselt: eine revidierte Zeile, hinzugekommene Kosten, die Zeit eines Teams oder einer Ressource, die abdriftet.

**Das IT-Budget und die Projekte in einem gemeinsamen Datenbestand.** Diese Berechnung ist dank der Integration der Kadratis-Module möglich: Budget und Projektportfolio teilen dieselben Zeilen, dieselben Personen und dieselben Vertragsarten. Eine mit einem Projekt verknüpfte Budgetzeile trägt ihren Anteil bei, und wer sie im Budget revidiert, revidiert die Projektkosten. Ein über eine Zeile bezahlter Dienstleister wird nur einmal gezählt, und seine Zeit kann mit dem Tagessatz bewertet werden, der auf seiner Budgetzeile erfasst ist. Das unterscheidet Kadratis von Tools, in denen Projektportfolio und Budget getrennt leben.

**Wer was sieht.** Ein eigenes Recht, **Portfolio-Kosten**, legt fest, wer die Beträge sieht und wer die Tageskosten jeder Person sieht. Kad, der KI-Agent, und der MCP-Server lesen diese Kosten mit den Rechten des angemeldeten Benutzers.

**Eine erste Version, die weiter wachsen wird.** Diese erste Umsetzung liefert das Wesentliche: die Schätzung, die Ist-Werte, die Hochrechnung, das eingefrorene Budget und die Abweichung. Sie wird in den nächsten Versionen erweitert.

Siehe die Seite [Projekte](https://doc.kadratis.com/de/portfolio-projects/#costs) des Handbuchs.

## Analysedimensionen: die verknüpften Werte

![Die Seite eines Werts der Dimension IT-Service, mit seinen verknüpften Feldern: dem IT-Bereich und Run oder Build.](/screenshots/blog/linked-values-2026-12-13.png)

Auf einer Budgetzeile ergeben sich mehrere Felder oft auseinander: Der IT-Service „E-Mail“ gehört immer zum IT-Bereich Arbeitsplatz und zum Run. Trotzdem musste jedes Feld auf jeder Zeile ausgefüllt werden, und nichts prüfte, ob sie zusammenpassen.

**Eine Dimension kann verknüpfte Felder einrichten.** Im Bereich Eigenschaften einer Dimension legt **Verknüpfte Felder** fest, was ihre Werte ausfüllen: **Run oder Build** oder eine andere Dimension. Jede Eingabe aktualisiert dann die anderen: Der Service E-Mail setzt den IT-Bereich „Arbeitsplatz“ und die Art „Run“.

**Schnellere Erfassung, weniger Fehler.** Wählen Sie den Service auf einer Budgetzeile: Der IT-Bereich und Run oder Build füllen sich von selbst. Zwei Felder weniger pro Zeile, und eine einzige Zuordnung, an einer Stelle für das ganze Budget gepflegt, statt einer wiederholten Erfassung, die irgendwann auseinanderläuft. Nichts wird erzwungen: Die Felder bleiben änderbar, und auf einer bestehenden Zeile bietet eine Wertänderung **Aktualisieren** oder **So lassen** an, wenn ein bereits ausgefülltes Feld nicht passt. Die Massenänderung, die Budgetdatei und Kad folgen derselben Regel.

**Abweichungen werden sichtbar und auf einmal korrigiert.** Eine Zeile, die von ihren verknüpften Werten abweicht, erscheint in der Spalte **Zu prüfen**, zählt in der Kachel **Datenqualität** und trägt eine Markierung neben dem Feld. **Verknüpfte Werte ausrichten** bringt die ausgewählten Zeilen wieder in Einklang, mit einer Vorschau Zeile für Zeile. Kad bereitet dieselbe Ausrichtung zu Ihrer Freigabe vor.

**Alle Dimensionen sind gleichwertig.** Die bisherige Standarddimension wird eine Dimension wie die anderen: Sie kann umbenannt, gelöscht oder deaktiviert werden. Folge: Eine vor dieser Version exportierte Budgetdatei wird abgelehnt; exportieren Sie eine neue.

Siehe [Verknüpfte Felder](https://doc.kadratis.com/de/analytics/#linked-fields) auf der Seite Analysedimensionen und [Verknüpfte Werte](https://doc.kadratis.com/de/budget-lines/#linked-values) auf der Seite Budgetzeilen des Handbuchs.

## Konzerne mit mehreren Unternehmen: Wer nutzt was?

![Der Reiter Bereitstellungen einer Anwendung mit zwei Produktionen, jede mit ihren Unternehmen und ihren Servern.](/screenshots/blog/deployments-per-company-2026-12-13.png)

In einem Konzern dient eine Anwendung nicht immer allen Tochtergesellschaften, und manchmal läuft sie in mehreren Instanzen: zum Beispiel eine MES-Installation pro Unternehmen oder pro Region.

**Die Unternehmen einer Anwendung.** Wählen Sie in den Eigenschaften einer Anwendung die Unternehmen, die sie nutzen, gegebenenfalls deren Abteilungen, oder **Gesamter Konzern**. Die Zahl der Benutzer kann aus der Belegschaft dieser Unternehmen und Abteilungen abgeleitet werden. Die Unternehmen werden in der Liste der Anwendungen angezeigt und gefiltert und laufen über Massenänderung, Import und Export.

**Die Unternehmen einer Schnittstelle** folgen denen ihrer beiden Quell- und Zielanwendungen (Modus „**Automatisch**“) oder werden auf einige davon beschränkt. Die Liste der Schnittstellen hat eine Spalte und einen Filter **Unternehmen**, und die Schnittstellenkarte einen Filter **Unternehmen**.

**Mehrere Bereitstellungen in einer Umgebung.** Jede Bereitstellung einer Anwendung hat einen optionalen Namen, zum Beispiel „Europa“ oder „Werk Lyon“, und erlaubt anzugeben, welche Unternehmen sie betrifft. Eine Bereitstellung ohne Unternehmen dient allen Unternehmen der Anwendung. Eine Bindung einer Schnittstelle verbindet Bereitstellungen, die einem Unternehmen der Schnittstelle dienen, und eine Schnittstelle lässt sich für ein Unternehmen duplizieren. Die Server zeigen ihre Unternehmen unter **Bediente Unternehmen**.

**Ein Unternehmen ohne Überraschung entfernen.** Bevor ein Unternehmen aus einer Anwendung entfernt wird, listet Kadratis die Schnittstellen, Bereitstellungen und Bindungen auf, die damit verbunden sind. Das ist der erste Schritt zu einem Bericht, der die vollständige Landkarte eines Unternehmens im Konzern zeigen wird; die unverzichtbare Bestandsaufnahme, wenn eine Tochtergesellschaft den Konzern verlässt, mit einem Klick.

Kad liest, filtert und ändert diese Unternehmen und Bereitstellungen, mit Ihrer Freigabe.

Siehe die Seiten [Anwendungen](https://doc.kadratis.com/de/applications/#deployments) und [Schnittstellen](https://doc.kadratis.com/de/interfaces/#companies-of-an-interface) des Handbuchs.

## Weitere Verbesserungen

- **Geschäftsprozesse.** Ein Projekt listet die Prozesse, denen es dient, in seinem Reiter **Beziehungen**, und eine umgewandelte Anfrage überträgt ihm ihre eigenen. Der Reiter Beziehungen eines Prozesses zeigt die Anwendungen seiner Teilprozesse sowie die Anfragen und Projekte, die ihn betreffen.
- **Zahlen in Ihrer Sprache.** Beträge, Mengen und Prozentsätze folgen der Sprache Ihres Profils auf allen Bildschirmen und in allen Berichten: „650.000“ auf Deutsch, „650,000“ auf Englisch. Die Achsen der Budgetdiagramme gruppieren die Tausender, und ihre Tooltips nennen den Betrag und den Anteil.
- **Suche nach Referenz.** Der Anfang einer Referenz (`CTR-1`, `COMP-`) findet die Datensätze in den Listen und Auswahlfeldern von Unternehmen, Abteilungen, Lieferanten, Kontakten, Verträgen, Projekten, Anfragen, Aufgaben und Dokumenten. Der Schnellfilter eines Kontenplans findet ein Konto über den Anfang seiner Nummer.
- **Mitwirkende.** Die Seite eines Mitwirkenden hat einen Reiter **Verlauf**.
- **Audit-Protokoll.** Jeder Link, der aus einem Datensatz mit **Link senden** verschickt wird, hinterlässt einen Eintrag: wer, welcher Datensatz, wie viele Empfänger. Die Adressen und die Nachricht werden nicht gespeichert.
- **Fenster.** In einem Fenster, das höher ist als der Bildschirm, bleiben Titel und Schaltflächen sichtbar, und nur der Inhalt scrollt.
- **Ablehnungen in Ihrer Sprache.** Ein bereits vergebener Name oder eine bereits vergebene Adresse, eine fehlerhafte Betragsspalte in der Budgetdatei: Die Ablehnungen sind übersetzt.
- **Testversion.** Der Testarbeitsbereich wird beim Klick auf **Meinen Arbeitsbereich aktivieren** angelegt: Die Sicherheitsfilter der E-Mail-Dienste, die Links vorab öffnen, verbrauchen das Token nicht mehr.

## Für On-Premise-Installationen

**Kadratis lässt sich auf Kubernetes installieren.** Ein Helm-Chart in `infra/helm/kadratis/` installiert die API und das Web-Frontend hinter einem einzigen Einstiegspunkt. PostgreSQL, der Objektspeicher und der E-Mail-Versand bleiben Ihre eigenen. Das Handbuch erhält eine Seite [Installation auf Kubernetes](https://doc.kadratis.com/de/on-premise/installation-kubernetes/), mit der Reihenfolge des Rollbacks und einer gemessenen Dimensionierung: zwei API-Prozesse für rund fünfzig Personen, die gleichzeitig arbeiten. Vor jeder Version installiert ein Abnahmelauf das Chart, aktualisiert von der vorherigen Version und kehrt wieder zurück, auf einem Testcluster.

- **Adresse der Clients.** Der Web-Container übergibt die Adresse des Clients an die API: Hinter einem einzigen Einstiegspunkt wird jeder Client unter seiner eigenen Adresse gezählt und protokolliert.
- **Start.** Eine leere Datenbank braucht ihre Erweiterungen nicht mehr vorab angelegt, wenn die Anwendungsrolle ihr Eigentümer ist, und eine fehlgeschlagene Migration zeigt die Details von PostgreSQL.
- **Zeitzone.** Auf einem Server außerhalb von UTC rutschen die monatlichen Zeitsummen, die Reservierungen der Roadmap und die Fälligkeiten der Vertragsaufgaben nicht mehr um einen Tag zurück.
- **Aufräumen.** `scripts/onprem/prune-images.sh` löscht die Images früherer Versionen.

## Aktualisieren

Wenn Sie Ihr Budget in einer vor der Aktualisierung exportierten Datei vorbereiten, wird deren Spalte `analytics:default` nicht mehr erkannt: Benennen Sie sie mit dem Code der Dimension um, der in ihrem Feld **Code** angezeigt wird (zum Beispiel `analytics:cost_pool`), oder exportieren Sie eine neue Datei, um ihn zu übernehmen.

Im gehosteten Dienst sind Sie bereits auf 26.12.2. Damit Ihre Teams den Reiter Kosten sehen, geben Sie ihnen das Recht **Portfolio-Kosten**: Standardmäßig hat es nur die Rolle Administrator.

Wenn Sie Kadratis selbst betreiben, erstellen Sie vor der Aktualisierung eine Sicherung: Die Migration löscht die alten CAPEX-Tabellen, die seit dem einheitlichen Budget ungenutzt sind, und ein Rollback geht dann über eine Wiederherstellung. Die Migrationen laufen beim Start automatisch. Lesen Sie den On-Premise-Abschnitt der [Versionshinweise](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2) und folgen Sie dann dem Verfahren im [Betriebsleitfaden](https://doc.kadratis.com/de/on-premise/operations/#upgrade-verfahren).

## Neue Versionen verfolgen

- **Auf GitHub**: Beobachten Sie das Repository und wählen Sie „Releases“, um bei jeder Version benachrichtigt zu werden.
- **Im Blog**: Abonnieren Sie den [RSS-Feed](/de/blog/rss.xml).
- **Auf der Website**: Das [Changelog](/de/changelog) listet alle Versionsartikel.

[Technische Details und vollständige Liste der Änderungen](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2)
