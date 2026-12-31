---
title: "Schwachstellenmanagement: wie Kadratis Ihnen hilft"
description: "Jede Woche bringt neue kritische Schwachstellen. Kadratis vergleicht sie mit dem, was auf Ihren Servern installiert ist, und gibt Ihnen die Liste der anstehenden Updates, beginnend mit den dringendsten."
date: 2026-12-31
topic: compliance
features: [it-landscape]
author: Friedrich
authorRole: Gründer, CIO
draft: true
translationKey: vulnerability-management
---

Donnerstagmorgen, der Feed meldet dreißig neue kritische Schwachstellen. Der CISO fragt, welche davon uns betreffen. Das Infrastrukturteam öffnet eine Tabelle, sucht Produkte, Versionen und Server zusammen und meldet sich mal hier, mal dort an, um nachzusehen. Am nächsten Tag hat es eine Liste von Schwachstellen. Das Wesentliche fehlt: welche Updates zu machen sind und mit welchem man anfängt.

Genau diese Antwort gibt die Seite Schwachstellen von Kadratis.

## Das Prinzip: zwei Listen vergleichen

Auf der einen Seite steht, was bei Ihnen installiert ist. Auf der anderen stehen die weltweit veröffentlichten Schwachstellen mit den Versionen, die sie beheben. Kadratis gleicht beides ab und behält, was Sie betrifft.

![Kadratis vergleicht, was bei Ihnen installiert ist, mit dem, was veröffentlicht ist, und nennt dann die anstehenden Updates, der Reihe nach.](/blog/vulnerabilities-principle-de-2026-12-31.png)

1. **Ihr Inventar sagt, was installiert ist.** Kadratis liest die Software Ihrer Server und ihre Versionsnummern aus einer Datei oder aus GLPI. Netbox kann die Beschreibung der Server ergänzen. Kadratis installiert keinen Agenten.
2. **Die öffentlichen Quellen sagen, was verwundbar ist.** Sie erfassen die Schwachstellen, kennzeichnen die bereits ausgenutzten und kündigen die Korrekturen an. Kadratis liest sie je nach Quelle alle 6 Stunden oder täglich neu.
3. **Kadratis vergleicht.** Eine Schwachstelle, die Ihre Versionen nicht betrifft, erscheint nicht in Ihrer Liste.
4. **Sie erhalten die anstehenden Updates**, mit den betroffenen Servern und Fachanwendungen.

Die Arbeit am Anfang ist also das Inventar. Danach läuft der Vergleich immer wieder von allein: Eine Schwachstelle, die heute Nacht veröffentlicht wurde, erscheint auf der Seite, ohne dass jemand nach ihr sucht.

## Updates priorisieren

![Der Reiter „Zu aktualisieren“: eine Zeile pro installierter Version, mit der zu installierenden Version und dem, was sie behebt.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Ein einziges Update behebt oft Dutzende von Schwachstellen. Die Seite öffnet sich deshalb mit den Updates, nicht mit den Schwachstellen. Jede Zeile nennt die installierte Version, was zu tun ist, und die betroffenen Server und Anwendungen. Zum Beispiel: Grafana 13.2.1, die 13.2.9 installieren.

Die Zeilen stehen bereits in der richtigen Reihenfolge:

1. Zuerst die Versionen mit einer **ausgenutzten** Schwachstelle, also einer, die laut der CISA, der US-amerikanischen Behörde für Cybersicherheit, oder laut der Europäischen Union bereits für Angriffe verwendet wird.
2. Dann die, die Ihre **kritischsten Anwendungen** betreffen.
3. Dann die, die eine **aus dem Internet erreichbare** Anwendung betreffen.

Bei Gleichstand entscheidet die Zahl der schwerwiegenden Schwachstellen und der betroffenen Server. Es gibt keinen Score zu interpretieren: Sie können Ihrem Team die Reihenfolge in drei Sätzen erklären.

Wenn keine Korrektur bekannt ist, sagt es die Zeile. Und wenn Kadratis eine Software oder einen Server nicht prüfen konnte, wird das getrennt gezählt, unter **Nicht geprüft**, mit dem Grund. Eine kurze Liste wirkt also nicht wie eine gute Nachricht, wenn Informationen fehlen.

## Die genaue Nummer macht den Unterschied

Zu wissen, dass auf einem Server Grafana 13.2 läuft, reicht nicht. Mit 13.2.1 fehlen ihm Korrekturen, mit 13.2.9 hat er sie. Noch deutlicher ist es bei Windows Server: Ohne den Patchstand scheint ein Windows Server 2019 von allen Schwachstellen betroffen zu sein, die für diese Version veröffentlicht wurden, auch von denen, die Ihre Updates bereits behoben haben.

Das Inventar liefert diese Nummern. Kadratis entfernt dann, was bereits behoben ist, Server für Server. Fehlt eine Nummer, zeigt die Zeile **Genaue Nummer unbekannt** und nennt die Server, die zu prüfen sind.

## Die Quellen, die Kadratis liest

Keine Datenbank sagt alles. Kadratis liest mehrere, und jede trägt ihren Teil bei:

- **Die Schwachstellen und die betroffenen Versionen**: die NVD, die Datenbank der Vereinigten Staaten, und CVE.org, wo die Hersteller ihre Schwachstellen melden.
- **Die bereits ausgenutzten Schwachstellen**: der Katalog der CISA und der der Europäischen Union.
- **Das Ausnutzungsrisiko**: EPSS, die Wahrscheinlichkeit, dass eine Schwachstelle innerhalb von 30 Tagen ausgenutzt wird, täglich neu berechnet.
- **Die europäische Referenz**: die EUVD, die Datenbank der ENISA, der europäischen Agentur für Cybersicherheit. Kadratis zeigt die europäische Nummer der Schwachstelle und den Link zu ihrem Eintrag.
- **Die Linux-Pakete**: die Sicherheitshinweise der Distributionen selbst.
- **Die verfügbaren Versionen**: endoflife.date, um die neueste Version desselben Zweigs vorzuschlagen, wenn die anderen Quellen nicht nennen, welche Version die Schwachstelle behebt.

## Was die Kadratis-Quelle hinzufügt

Die NVD und CVE.org sagen zwar, dass eine Schwachstelle existiert. Sie sagen nicht immer, welche Version sie behebt, oder sagen es mit Verspätung.

Ein aktuelles Beispiel. Am 22. Dezember wird eine kritische Schwachstelle in Grafana veröffentlicht, CVE-2026-142621: Sie kann die Ausführung von Code auf dem Server ermöglichen. Am 31. Dezember hat die NVD sie noch nicht analysiert. Der Eintrag bei CVE.org nennt fünf betroffene Versionen, aber nicht die, die sie behebt. Die Information gibt es trotzdem: Grafana hat sie noch am selben Tag in die [Versionshinweise der 13.2.9](https://github.com/grafana/grafana/releases/tag/v13.2.9) geschrieben.

Niemand hat die Zeit, die Versionshinweise all seiner Software zu lesen. Deshalb haben wir unsere eigene Quelle aufgebaut, die das übernimmt:

- **Ein Bot liest die Ankündigungen der Hersteller**: Versionshinweise und Sicherheitshinweise von 35 Produkten, darunter Grafana, Keycloak, NGINX, Node.js, Redis und ein Teil der Cisco-Produktpalette.
- **Er hält fest, welche Version jede Schwachstelle behebt**, mit der Textstelle des Herstellers und dem Link zu dessen Seite. Sie können es nachprüfen.
- **Im Zweifel veröffentlicht er nichts.** Wenn der Text für den Bot zu frei formuliert ist, liest ihn eine KI, und ein Programm kontrolliert ihre Antwort: Das Zitat muss Wort für Wort auf der Seite des Herstellers stehen.

Zurück zum Beispiel Grafana, mit einem Server auf 13.2.1. Mit der NVD und CVE.org allein würde die Schwachstelle nicht in Ihrer Liste erscheinen: Die erste hat sie noch nicht analysiert, die zweite nennt diese Version nicht. Mit der Kadratis-Quelle steht sie dort, und die Zeile sagt Ihnen, dass Sie die 13.2.9 installieren sollen.

Diese Quelle ergänzt die anderen, sie ersetzt sie nicht. Wenn sie eine Korrektur ankündigt, der eine andere Quelle widerspricht, behält Kadratis die Schwachstelle in der Liste und kennzeichnet sie mit „Zu bestätigen“.

Die Datei ist [öffentlich und signiert](https://github.com/kanap-hq/kadratis-advisories). Jeder kann sie weiterverwenden, auch ohne Kadratis. Kadratis lädt sie vollständig herunter und vergleicht vor Ort: Diese Quelle erfährt nichts über Ihre Software.

## Linux und die Container

![Der Datensatz eines Linux-Servers: die zu aktualisierenden Pakete, mit der von der Distribution veröffentlichten Version.](/screenshots/blog/vulnerabilities-linux-server-2026-12-31.png)

Unter Linux reicht die Versionsnummer des Herstellers nicht aus. Eine Distribution korrigiert ihre Pakete, ohne diese Nummer zu ändern: `openssl 3.0.13-0ubuntu3.18` enthält Korrekturen, die die Version 3.0.13 von OpenSSL nicht hat. Kadratis vergleicht deshalb jedes Paket mit den Hinweisen der Distribution selbst: Ubuntu, Debian, Red Hat Enterprise Linux, AlmaLinux, SUSE Linux Enterprise Server 15 und Alpine Linux. Die Zeile nennt die zu installierende Paketversion oder zeigt **Neu starten**, wenn der korrigierte Kernel installiert ist, aber noch nicht läuft.

Für einen Container fügen Sie der Anwendung die Liste der Komponenten seines Images hinzu, eine CycloneDX-Datei, die Werkzeuge wie Syft oder Trivy mit einem Befehl erzeugen. Kadratis behält die Liste der Pakete und vergleicht sie jeden Tag mit den neuen Hinweisen.

## Von der Schwachstelle zur Fachanwendung

![Der Datensatz einer kritischen Anwendung: ihre Schwachstellen, Software für Software.](/screenshots/blog/vulnerabilities-critical-application-2026-12-31.png)

Dieselbe Schwachstelle wiegt auf dem Kundenportal anders als auf einem Testserver. Kadratis kennt bereits Ihre Anwendungen, ihre Kritikalität, ihre Verantwortlichen und die Server, auf denen sie laufen. Jedes Update zeigt deshalb die Anwendungen, die es betrifft, und der Datensatz jeder Anwendung fasst ihre Schwachstellen zusammen. Der Verantwortliche der Anwendung sieht, wie es um sie steht, ohne die Seite Schwachstellen zu öffnen.

Die Kritikalität stammt aus der Klassifizierung Ihrer Anwendungen, die der Artikel [Ihre Anwendungen klassifizieren](/de/blog/anwendungen-klassifizieren-nis2) vorstellt.

## Entscheiden und nachvollziehen

Jede Schwachstelle hat einen Status: zu prüfen, behandelt oder nicht betroffen. Eine Notiz sagt, warum, zum Beispiel „behoben am 12. März, Change CHG-123“, und das Audit-Protokoll hält fest, wer was wann geändert hat. Der Status lässt sich auch für mehrere Zeilen auf einmal ändern, und die Liste lässt sich für das Sicherheitsgremium oder den Auditor exportieren.

Die IT-Verantwortlichen einer Technologie können eine E-Mail zu ihren neuen Schwachstellen erhalten, wenn diese kritisch, hoch oder ausgenutzt sind. Jeder schaltet diese E-Mails in seinen Benachrichtigungseinstellungen ein. Und Kad, der KI-Agent von Kadratis, beantwortet Fragen zu den Schwachstellen, im Rahmen der Rechte jedes Einzelnen.

## Was Kadratis nicht tut

Kadratis liest ein Inventar, es scannt Ihr Netzwerk nicht. Ein Scanner findet, was niemand gemeldet hat; Kadratis verknüpft das Bekannte mit Ihren Anwendungen und Ihren Verantwortlichen. Beides ergänzt sich.

Einige Grenzen, die Sie kennen sollten:

- Arbeitsplatzrechner bleiben außen vor: Die Seite behandelt Server und Anwendungen.
- Die Pakete von Rocky Linux, Oracle Linux, Amazon Linux und SUSE Linux Enterprise Server 16 werden nicht untersucht. Der Datensatz des Servers weist darauf hin.
- In einem Container werden die Pakete der Distribution untersucht, nicht die Bibliotheken aus npm, Maven oder Python.

## Womit Sie anfangen

1. **Importieren Sie Ihr Inventar**, aus einer Datei oder aus GLPI. Den Importbildschirm stellt der Artikel [Kadratis 26.12.5](/de/blog/kadratis-26-12-5) vor.
2. **Öffnen Sie „Zu aktualisieren“** und beginnen Sie mit der ersten Zeile.
3. **Sehen Sie sich „Nicht geprüft“ an** und ergänzen Sie, was fehlt.
4. **Benennen Sie die IT-Verantwortlichen** Ihrer Technologien: Sie sind es, die die Warnungen erhalten können.

Wenn Sie Kadratis selbst betreiben, schalten Sie zuerst die Schwachstellen unter **Administration > Installation > Externe Datenquellen** ein, wie es die [Konfigurationsanleitung](https://doc.kadratis.com/de/on-premise/configuration/#optional-vulnerabilities) erklärt. Die Einzelheiten zu jedem Bildschirm stehen auf der Seite [Schwachstellen](https://doc.kadratis.com/de/vulnerabilities/) des Handbuchs.

Zum Ausprobieren bietet eine kostenlose 14-tägige Testphase unserer gehosteten Version Zugang zu den Beispieldaten der fiktiven Gruppe Fromage & Co. Kadratis ist vollständig Open Source: Sie können es auch kostenlos auf Ihren eigenen Servern installieren.
