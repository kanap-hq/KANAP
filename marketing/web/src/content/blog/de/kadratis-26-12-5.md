---
title: "Kadratis 26.12.5: ein starker Jahresabschluss"
description: "Die letzte Version des Jahres 2026 importiert das Inventar Ihrer Server aus einer Datei, aus GLPI oder aus Netbox und leitet daraus die Liste der anstehenden Sicherheitsupdates ab. Das Modul Wissen ist neu gestaltet, Aufgaben, Anfragen und Projekte lassen sich mit den angekündigten Supportenden verknüpfen, und Kadratis unterstützt jetzt SSO über OpenID Connect."
date: 2026-12-31
topic: release
features: [it-landscape, knowledge, ai]
author: Friedrich
authorRole: Gründer, CIO
draft: true
translationKey: kadratis-26-12-5
---

Die 26.12.5 ist die letzte Version des Jahres, und sie bringt viel Neues:

- Das Inventar Ihrer Server und ihrer Software lässt sich aus einer Datei, aus GLPI oder aus Netbox importieren.
- Die Seite Schwachstellen nennt Ihnen konkret die anstehenden Updates.
- Das Modul Wissen ist grafisch neu gestaltet und unterstützt die Zusammenarbeit an einem Dokument besser.
- Der Bericht Supportende zeigt Ihnen die betroffenen Server und Anwendungen, und Sie können dort Aufgaben, Anfragen oder Projekte zuordnen.
- Ihre Teams melden sich mit Keycloak oder jedem anderen OpenID Connect-Server an, in der Cloud oder on-premise.

## Inventarimport

![Der Inventarimport: die verbleibenden Fragen, dann das, was sich ändert.](/screenshots/blog/inventory-import-review-2026-12-31.png)

Eine Kartografie veraltet, sobald man sie nicht mehr von Hand pflegt. Dabei gibt es die Informationen bereits: in GLPI, in Netbox oder im Export eines Inventarwerkzeugs.

**Die Importschleuse.** Kadratis liest die Quelle und erkennt die Server und die Software, die bereits vorhanden sind. Unter **Ihre Antwort** entscheiden Sie über den Rest, indem Sie einfache Fragen beantworten. **Was sich ändert** zeigt alles, was zum Import oder zur Aktualisierung bereit ist. Vor Ihrem Klick auf **Kadratis aktualisieren** wird nichts geschrieben.

**Kad beantwortet die einfachen Fragen.** Wenn der Assistent aktiviert ist, geht der KI-Agent nach jedem Import die Fragen durch, klärt diejenigen, deren Antwort sicher ist, und erklärt, warum. Sie können jede seiner Antworten korrigieren. Im Zweifel macht er einen Vorschlag.

**Ihre Eingaben bleiben erhalten.** Wenn das Inventar einem von Hand eingegebenen Wert widerspricht, zeigt Kadratis beide und fragt Sie, welchen Sie behalten möchten. Wenn GLPI und Netbox denselben Server kennen, ergänzen sich die beiden Quellen: Netbox liefert Name, Standort und Rack, GLPI das Betriebssystem und die Software.

**Der laufende Betrieb, ganz selbstständig.** Sobald die automatische Aktualisierung eingeschaltet ist, wird GLPI alle 6 Stunden neu gelesen, und die bereits importierten Server bleiben aktuell. Neue Server und Abweichungen warten immer auf Ihre Antwort.

**Ein Platz für die Dienstprogramme.** Wohin mit 7-Zip, Agenten, Browsern und anderen Administrationswerkzeugen? Damit sie die Liste der Technologien und die der Anwendungen nicht überladen, haben diese Programme jetzt ihre eigene Liste, **Dienstprogramme**. Sie können wählen, ob Sie ihre Schwachstellen verfolgen oder nicht.

Siehe die Seite [Inventarimport](https://doc.kadratis.com/de/inventory-import/) des Handbuchs.

## Schwachstellen: die anstehenden Updates, der Reihe nach

![Der Reiter „Zu aktualisieren“: die zu installierende Version, die betroffenen Server und Anwendungen.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Mit dem Inventar kennt Kadratis die genauen Versionsnummern jedes Anwendungspakets und jedes Betriebssystems. Die Seite Schwachstellen öffnet sich deshalb jetzt mit den anstehenden Updates und nicht mehr mit einer Liste von Schwachstellen. Die dringendsten stehen zuerst: die Updates zu einer bereits ausgenutzten Schwachstelle, dann die, die Ihre kritischsten Anwendungen betreffen.

Kadratis untersucht auch die Pakete der Linux-Server und der Container. Eine neue, von Kadratis veröffentlichte Quelle ergänzt die Korrekturen, die Hersteller ankündigen und die öffentliche Datenbanken nicht immer angeben.

Wie das Ganze funktioniert, erklärt der Artikel [Schwachstellenmanagement: wie Kadratis Ihnen hilft](/de/blog/schwachstellenmanagement-anstehende-updates).

## Supportende: was geplant ist, was fehlt

![Der Bericht Supportende: Die Spalte „Bearbeitet durch“ sagt, was für jede Frist geplant ist.](/screenshots/blog/end-of-support-handled-by-2026-12-31.png)

Zu wissen, dass PostgreSQL 14 das Ende seines Supports erreicht, ist das eine. Zu wissen, ob sich jemand darum kümmert, ist das andere.

**Jede Frist zeigt, was sie behandelt.** Ordnen Sie in der Spalte **Bearbeitet durch** ein Projekt, eine Anfrage oder eine Aufgabe zu, oder erstellen Sie sie direkt aus der Zeile: Name, Datum, Server und Anwendungen sind bereits ausgefüllt. Wenn eine Anfrage in ein Projekt umgewandelt wird, folgt der Bericht dem Projekt.

**Lücken werden sichtbar.** **Nichts geplant** kennzeichnet eine Frist, um die sich niemand kümmert, **Endet zu spät** ein Projekt, das nach dem Supportende abgeschlossen wird, und **Nicht abgedeckte Server** die vergessenen Server. Sie dienen auch als Filter, um eine Gremiensitzung vorzubereiten.

Siehe die Seite [Supportende](https://doc.kadratis.com/de/end-of-support/) des Handbuchs.

## Wissen: schreiben, dann veröffentlichen

![Ein veröffentlichtes Dokument während der Bearbeitung: Die Leser behalten den veröffentlichten Text.](/screenshots/blog/knowledge-unpublished-changes-2026-12-31.png)

Eine Verfahrensanweisung zu korrigieren dauert manchmal mehrere Tage. Währenddessen muss das Betriebsteam weiter die freigegebene Version lesen können.

**Der Entwurf bleibt neben dem veröffentlichten Text.** Ihre Änderungen an einem veröffentlichten Dokument werden gespeichert, ohne dass die Leser sie sehen. **Veröffentlichen** stellt sie online und fügt eine Version hinzu; **Zum veröffentlichten Text zurückkehren** entfernt sie. Für die KI-Agenten gilt dieselbe Regel: Sie stützen sich auf den veröffentlichten Text.

**Sie schreiben sofort los.** Klicken Sie in den Text und tippen Sie: Es gibt keine Schaltfläche „Bearbeiten“ mehr, und gespeichert wird automatisch.

**Den Review fordern Sie im richtigen Moment an.** Wenn Sie einen Review anfordern, wählen Sie die Prüfer und die Genehmiger. Die Genehmigung veröffentlicht das Dokument.

**Eine einzige Suche.** Das Suchfeld umfasst alle Bibliotheken, die Sie lesen dürfen, und der Baum der Bibliotheken und Ordner bleibt links sichtbar.

Siehe die Seite [Wissen](https://doc.kadratis.com/de/knowledge/) des Handbuchs.

## Anmelden mit Keycloak oder OpenID Connect

Kadratis unterstützte bereits die Anmeldung mit Microsoft Entra ID. Jetzt kommen Keycloak und die anderen OpenID Connect-Server hinzu, in der Cloud wie on-premise.

Einrichtung und Test erfolgen am Bildschirm, unter **Administration > Authentifizierung**. Ein bestehendes Konto wird nach einer Bestätigung über seine E-Mail-Adresse verknüpft, und ein neues Konto hat keine Rechte, bis ein Administrator ihm eine Rolle gibt. Die Rollen werden in Kadratis verwaltet: Die Gruppen Ihres Servers werden nicht gelesen.

Die Anleitung [OpenID Connect-SSO](https://doc.kadratis.com/de/on-premise/sso-openid-connect/) führt vom Anlegen des Clients in Keycloak bis zur ersten Anmeldung.

## Weitere Verbesserungen

- **Datensätze.** Ein Datensatz öffnet sich mit dem Reiter, den Sie bei dieser Art von Datensatz zuletzt verwendet haben.
- **Beträge und Datumsangaben.** Einen Betrag geben Sie so ein, wie man ihn in Ihrer Sprache schreibt, und widersprüchliche Datumsangaben werden abgelehnt.
- **Auswirkungen eines Assets.** Die Analyse zeigt auch die Verbindungen und Schnittstellen, die mit ihm ausfallen.
- **Leistungsverrechnung.** Unternehmen, die zahlen, ohne zu verbrauchen, werden angezeigt, und die Summe der Nettobeträge ist null.
- **Menü IT-Landschaft.** Die Seiten sind logischer geordnet, mit einer neuen Gruppe **Sicherheit und Risiken**.

## Aktualisieren

Im gehosteten Dienst arbeiten Sie bereits mit der 26.12.5. Die Schwachstellen, die der erste Import sichtbar macht, lösen keine E-Mail aus.

Wenn Sie Kadratis selbst betreiben:

- Schließen Sie zuerst die laufenden Dokumenten-Reviews ab. Ein Review, der vor dem Upgrade begonnen wurde und danach abgelehnt, abgebrochen oder ohne Genehmiger abgeschlossen wird, setzt das Dokument auf den Status Entwurf zurück. Erstellen Sie dann eine Sicherung; die Migrationen laufen beim Start automatisch.
- Die Schwachstellen bleiben ausgeschaltet, solange Sie sie nicht unter [Externe Datenquellen](https://doc.kadratis.com/de/external-feeds/) einschalten. Diese Seite listet auch die Adressen auf, die Sie in Ihrer Firewall freigeben müssen, oder die Spiegel, die Sie angeben können.
- Die Anmeldung über OpenID Connect erfordert `SETTINGS_ENCRYPTION_SECRET` in der Konfigurationsdatei.

Lesen Sie den On-Premise-Abschnitt der [Versionshinweise](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5) und folgen Sie dann dem Verfahren in der [Betriebsanleitung](https://doc.kadratis.com/de/on-premise/operations/#upgrade-verfahren).

## Neue Versionen verfolgen

- **Auf GitHub**: Beobachten Sie das Repository und wählen Sie „Releases“, um bei jeder Version benachrichtigt zu werden.
- **Im Blog**: Abonnieren Sie den [RSS-Feed](/de/blog/rss.xml).
- **Auf der Website**: Das [Changelog](/de/changelog) listet alle Versionsartikel.

[Technische Details und vollständige Liste der Änderungen](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5)
