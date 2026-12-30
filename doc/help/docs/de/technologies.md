# Technologien

Technologien erfassen, was die IT betreibt oder abonniert, damit Anwendungen funktionieren: SQL Server, vSphere, Active Directory, Entra ID, Tomcat. Jede Technologie listet ihre Versionen und deren Supportende-Daten, damit Sie wissen, welche Aufmerksamkeit brauchen, bevor sie zum Risiko werden.

## Was eine Technologie ist

Kadratis beschreibt Ihre Landschaft in vier Bereichen:

| Bereich | Was er enthält | Beispiele |
|---|---|---|
| **Anwendungen** | Womit die Fachbereiche arbeiten | ERP, CRM, Lohnabrechnung, Intranet |
| **Technologien** | Was die IT für diese Anwendungen betreibt oder abonniert | SQL Server, vSphere, Active Directory, Entra ID, Tomcat |
| **[Dienstprogramme](utilities.md)** | Gängige Werkzeuge auf den Servern | Browser, 7-Zip, Backup-Agenten |
| **Assets** | Wo es läuft | Server, virtuelle Maschinen, Cluster, Cloud-Datenbanken |

Ein Server trägt Technologien. Eine Anwendung wird auf Servern gehostet und hängt von Technologien ab.

Erfassen Sie als Anwendung, was Sie als Service verwalten, mit Verantwortlichen, Kritikalität, Verträgen und Kosten. Erfassen Sie als Technologie ein Produkt, das auf Ihren Servern installiert ist und über seine Versionen, Supportende-Daten und Schwachstellen verfolgt wird. In einer Technologie selbst arbeitet selten jemand, doch andere Anwendungen fallen aus oder werden angreifbar, wenn sie ausfällt. Ein Produkt kann beides sein: siehe VMware vSphere unten. Ein Werkzeug, von dem nichts abhängt, ist ein Dienstprogramm: siehe [Die drei Typen](utilities.md#three-types).

Einige Beispiele:

- **Entra ID**: eine **SaaS**-Technologie der Familie **Verzeichnis und Identität**, Hersteller Microsoft. Sie läuft auf keinem Ihrer Server. Die Anwendungen, deren Benutzer sich darüber anmelden, deklarieren sie.
- **Active Directory**: eine **On-Premise**-Technologie derselben Familie, getragen von Ihren Domänencontrollern. Die Anwendungen, die sie nutzen, deklarieren sie.
- **VMware vSphere**: eine **On-Premise**-Technologie, installiert auf dem vCenter-Server, während die Hosts ESXi tragen und der Virtualisierungsdienst als Anwendung geführt wird.
- **SQL Server**: eine Technologie mit einer Zeile pro Version im Einsatz (2016, 2019, 2022). Jeder Server trägt seine eigene Version, sodass der Supportende-Bericht die Server nennen kann, die noch auf einer alten laufen.
- **Windows Server**: eine Technologie der Familie **Betriebssystem**. Jeder Server erfasst seine Version, und diese Technologie ist das Betriebssystem des Servers. Siehe [Betriebssysteme](#betriebssysteme).
- **Eine SaaS-Anwendung**: keine Technologie zu erfassen. Der Anbieter pflegt, worauf sie läuft.

Eine Technologie umfasst ein Produkt als Ganzes. „SQL Server" steht für alle SQL Server, die Sie betreiben; die Versionen tragen die Details.

## Erste Schritte

Navigieren Sie zu **IT-Landschaft > Technologien** und klicken Sie auf **Neue Technologie**.

Das Fenster öffnet sich auf dem **Katalog**: einer Liste gängiger Produkte mit einer kurzen Beschreibung, Hersteller, Familie und Hosting-Typ. Suchen Sie nach Name oder Hersteller und klicken Sie auf einen Eintrag. Kadratis legt die Technologie sofort mit Hersteller, Familie, Hosting-Typ, CPE-Produktkennungen, CVE.org-Namen, ihren Versionen samt Supportende-Daten und der kurzen Beschreibung in Ihrer Sprache an und öffnet sie. Ein Eintrag bleibt angeboten, wenn eine Technologie desselben Namens von Hand erfasst wurde. Das Hinzufügen ergänzt diese Technologie, und der Eintrag weist darauf hin (Ergänzt TEC-10). Für eine unter einem anderen Namen erfasste Technologie siehe [Eine Technologie mit ihrem Produkt verknüpfen](#known-product). Eine Suche, die einen bereits übernommenen Katalogeintrag trifft, listet ihn unter **Bereits in Kadratis** mit der Referenz Ihres Datensatzes auf, und ein Klick öffnet ihn; solange die Suche leer ist, bleibt dieser Abschnitt ausgeblendet.

Der Katalog kennt auch die gängigen Werkzeuge der Server: Chrome, Edge, Firefox, Microsoft Office, Acrobat, WinRAR, 7-Zip und Notepad++. Sie erscheinen, wenn Sie danach suchen, mit dem Vermerk **Dienstprogramm**. Das Hinzufügen legt ein [Dienstprogramm](utilities.md) an, dessen Warnungen standardmäßig aus sind.

Eine aus dem Katalog übernommene Technologie bleibt aktuell: Wenn der Hersteller eine neue Version veröffentlicht oder ein Datum ändert, fügt Kadratis die Version hinzu und verschiebt das Datum (siehe [Versionen aus dem Katalog](#versionen-aus-dem-katalog)).

Wenn Kadratis die CVE.org-Liste erhält, zeigt die Suche auch **Weitere auf CVE.org veröffentlichte Produkte**: die Produkte, die im Katalog fehlen, jeweils mit Hersteller und Anzahl der Schwachstellen. Klicken Sie auf eines, um die Technologie mit ihrem Namen, ihrem Hersteller und ihrem CVE.org-Namen anzulegen. Ihre Schwachstellen werden sofort verfolgt, und sie hat keine Version und kein Supportdatum, bis Sie welche hinzufügen. Ein Produkt, das eine Ihrer Technologien bereits abdeckt, zeigt deren Referenz, und ein Klick öffnet sie. Siehe [Schwachstellenkennungen](#vulnerability-identifiers).

Für jedes andere Produkt klicken Sie auf **Eine Technologie erfassen, die nicht im Katalog steht**. Füllen Sie aus:

- **Name** (Pflichtfeld): eindeutig unter Ihren Technologien und Dienstprogrammen.
- **Familie**: die Art der Technologie (Datenbank, Hypervisor, Verzeichnis und Identität usw.).
- **Hersteller**: Die Vorschläge stammen aus Ihren anderen Technologien und aus dem Katalog, sodass derselbe Hersteller eine einzige Schreibweise behält.
- **Hosting-Typ**: wo die Technologie läuft. Standardmäßig **On-Premise**. Siehe [Hosting-Typ](#hosting-typ).

**Berechtigungen**:

- Anzeigen: `infrastructure:reader`
- Anlegen und bearbeiten: `infrastructure:member`
- Löschen: `infrastructure:admin`

## Betriebssysteme

Das Betriebssystem eines Servers ist eine Technologie der Familie **Betriebssystem**. Fügen Sie sie dem Server wie jede andere Technologie hinzu, mit ihrer Version: Hat der Server noch keines, wird sie zu seinem Betriebssystem. Die Serverseite zeigt sie an erster Stelle ihres Abschnitts **Technologien**, mit dem Vermerk „Betriebssystem“. Siehe [Assets](assets.md#betriebssystem).

Der Katalog bietet Windows Server, Ubuntu, Red Hat Enterprise Linux, Debian, SUSE Linux Enterprise Server, Rocky Linux, AlmaLinux, Oracle Linux, Amazon Linux, Alpine Linux, CentOS, CentOS Stream, openSUSE Leap, SUSE Linux Micro, VMware Photon OS, FreeBSD, OpenBSD, IBM AIX, IBM i und Oracle Solaris. Er führt die Versionen, deren Support 2010 oder später endete, und für Windows Server nur die Versionen mit langem Support.

Was die beiden Supportdaten bedeuten, hängt vom Hersteller ab:

| Betriebssystem | Ende des Standardsupports | Ende des erweiterten Supports |
|---|---|---|
| **Ubuntu**, **Red Hat Enterprise Linux**, **SUSE Linux Enterprise Server** | Ende der Sicherheitsupdates | Ende der kostenpflichtigen Verlängerung |
| **Windows Server** | Ende des grundlegenden Supports | Ende des erweiterten Supports |
| **Debian** | Ende des regulären Supports | Ende von Debian LTS |

Jede Technologie kann ein Betriebssystem sein: Ordnen Sie VMware ESXi oder FortiOS der Familie **Betriebssystem** zu, dann kann sie das Betriebssystem eines Hosts oder einer Firewall sein.

Die Betriebssysteme des Katalogs haben CPE-Produktkennungen, und Kadratis gleicht sie mit veröffentlichten Schwachstellen ab.

Linux-Distributionen veröffentlichen ihre Schwachstellen pro Paket. Kadratis verfolgt den Support jeder Version und gleicht die Schwachstellen ab, die der Hersteller der Version zuordnet. Kadratis weiß nicht, welche Pakete ein Server installiert hat und auf welchem Stand. Für die Linux-Distributionen des Katalogs führt die Versionstabelle zum Sicherheitstracker des Anbieters, in dem Sie jedes Paket prüfen können. Siehe [Versionen aus dem Katalog](#versionen-aus-dem-katalog).

Betriebssysteme sind standardmäßig von den Warnungen zu Schwachstellen ausgeschlossen. Ohne die genaue Version eines Servers würde ein Betriebssystem sehr viele Schwachstellen melden, die meisten davon bereits gepatcht. Das gilt für eine Technologie der Familie **Betriebssystem** und für ein aus dem Katalog übernommenes Betriebssystem, unabhängig von seiner Familie. Eine bestehende Technologie, die Sie als Betriebssystem aus dem Katalog ergänzen, wird ebenfalls ausgeschlossen. Die Server, deren [genaue Version](#exact-version) bekannt ist, können trotzdem zählen: siehe [Server, deren genaue Version bekannt ist](vulnerabilities.md#known-servers). Sie können sie wieder einschließen: siehe [Warnungen zu Schwachstellen](#warnungen-zu-schwachstellen).

Installationen, die von einer früheren Version aktualisiert wurden, behalten ihre Daten: Die von den Servern genutzten Betriebssysteme und die Einträge, die der früheren Betriebssystemliste der Einstellungen hinzugefügt wurden, sind zu Technologien geworden, mit ihren Versionen und Daten.

---

## Mit der Liste arbeiten

Jede Zeile ist eine Technologie. Klicken Sie auf eine Zeile, um sie zu öffnen.

**Standardspalten**:

| Spalte | Was sie zeigt |
|---|---|
| **Referenz** | Die Referenz der Technologie (`TEC-4`) |
| **Name** | Der Name der Technologie |
| **Familie** | Die Art der Technologie |
| **Hersteller** | Wer sie herausgibt |
| **Server** | Assets in Betrieb, auf denen sie installiert ist. Cluster werden nicht gezählt, ebenso wenig die virtuellen Maschinen eines Hosts, der sie trägt. Das Badge **Server** des Datensatzes und der Bericht [Supportende](end-of-support.md) zeigen dieselbe Zahl |
| **Anwendungen** | Anwendungen, die sie deklarieren oder auf einem Server gehostet werden, der sie trägt |
| **Nächstes Supportende** | Das nächste kommende Supportende unter den Versionen im Einsatz: das Standardende oder, wenn die Standardenden verstrichen sind, das erweiterte Ende. Fahren Sie über das Datum, um zu sehen, welches es ist. Orange, wenn es in die nächsten 12 Monate fällt. Hat eine Version im Einsatz keinen Support mehr, steht stattdessen in Rot das Datum, an dem er endete: Fahren Sie darüber, um die Version und das nächste kommende Ende zu sehen |
| **Zu prüfende Schwachstellen** | Die bekannten Schwachstellen, die auf den Versionen im Einsatz in den Warnungen noch zu prüfen sind. Orange mit der Anzahl der kritischen oder hohen (`3 · 1 kritisch oder hoch`). Ein Klick öffnet die Seite [Schwachstellen](vulnerabilities.md) für diese Technologie. **Ohne Kennung** steht stattdessen dort, wenn die Technologie weder eine CPE-Kennung noch einen CVE.org-Namen hat: Kadratis sucht dann nichts für sie. Vorhanden, wenn Schwachstellen verfolgt werden |

**Weitere Spalten** (über die Spaltenauswahl): **Lebenszyklus**, **Versionen im Einsatz**, **IT-Verantwortlicher**.

Wenn Schwachstellen verfolgt werden, öffnet die Spalte **Hersteller** auch die Seite Schwachstellen für die Produkte dieses Herstellers. Wann sie verfolgt werden, steht unter [Schwachstellen](vulnerabilities.md).

**Filter**: **Familie**, **Hersteller** und **Lebenszyklus** bieten Kontrollkästchen-Filter. Wenn Schwachstellen verfolgt werden, behält der Filter ihrer Spalte die Technologien **Ohne Kennung** oder **Mit Kennung**. Das Suchfeld durchsucht Name, Hersteller und Referenz.

**Aktionen**:

- **Neue Technologie** (`infrastructure:member`).
- **Verknüpfungen importieren** (`infrastructure:member`) und **Verknüpfungen exportieren**: Laden Sie die Verknüpfungen zwischen Technologien und Servern oder Anwendungen als CSV-Datei oder Excel-Arbeitsmappe hoch oder herunter. Siehe [Verknüpfungen importieren und exportieren](#verknupfungen-importieren-und-exportieren).
- **Typ ändern** (`infrastructure:member`): macht aus den ausgewählten Technologien Dienstprogramme oder Anwendungen. Siehe [Den Typ ändern](utilities.md#change-type).
- **Löschen** der ausgewählten Zeilen (`infrastructure:admin`). Die Bestätigung zählt, was mitgelöscht wird: Verknüpfungen zu Servern und Anwendungen, Verträge, Budgetzeilen, Projekte, Vorfälle und Dokumente.

---

## Der Technologie-Arbeitsbereich

Der Arbeitsbereich hat eine Kopfzeile, rechts einen Eigenschaftenbereich und acht Reiter: **Übersicht**, **Server**, **Anwendungen**, **Betrieb**, **Schwachstellen** (wenn Schwachstellen verfolgt werden), **Compliance**, **Beziehungen** und **Verlauf** (die Änderungen an der Technologie, siehe [Verlauf der Datensätze](record-history.md)). Die Reiter **Server**, **Anwendungen** und **Beziehungen** zeigen ihre Anzahl als Badge. Das Badge von **Schwachstellen** nennt die Anzahl der zu prüfenden Schwachstellen in den Warnungen.

### Kopfzeile

- **Name**: direkt bearbeitbar.
- **Referenz**: zum Kopieren anklicken.
- **Lebenszyklus**: zum Ändern anklicken. Eine ausgemusterte Technologie wird beim Suchen nach einer zu verknüpfenden Technologie nicht mehr angeboten.
- **Familie**.
- **Typ ändern** (`infrastructure:member`): siehe [Den Typ ändern](#changing-type).
- **Löschen**, ein Papierkorbsymbol (`infrastructure:admin`): Die Bestätigung nennt, was mit der Technologie gelöscht wird.

### Eigenschaftenbereich

- **Hersteller**, **Familie** und **Hosting-Typ**.
- **Administrationszone**: nur für die Technologien der Familie **Verzeichnis und Identität** angezeigt. Sie ordnet einen Verzeichnisdienst einer Zone Ihres Administrationsmodells zu, zum Beispiel Tier 0 für Entra ID, das auf keinem Ihrer Server läuft. Die Zonen stammen aus **IT-Landschaft > Einstellungen**, und die Seite [Administrationszonen](administration-view.md) listet die Verzeichnisdienste mit ihrer Zone. Die übrigen Technologien erhalten keine Zone: Ordnen Sie stattdessen die Server zu, die sie tragen. Eine früher bei einer Technologie einer anderen Familie gesetzte Zone bleibt sichtbar, nur lesend, mit dem Hinweis, dass der Wert nicht mehr verwendet wird.
- **Ersetzt durch**: die Technologie, die diese ablöst, zum Beispiel ein neueres Produkt, zu dem Ihre Teams wechseln.
- **IT-Verantwortliche**: die für die Technologie zuständigen Personen.

Änderungen werden sofort gespeichert.

**Nicht mehr angebotene Werte**: Familie, Hosting-Typ, Lebenszyklus, Administrationszone, Cyberkritikalität und Wiederanlaufwelle bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Technologien, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere Technologien können ihn nicht übernehmen, weder auf dieser Seite noch über Kad. Eine aus dem Katalog hinzugefügte Technologie, deren Familie nicht mehr angeboten wird, erhält die Familie Sonstiges.

#### Hosting-Typ

Der Hosting-Typ sagt, wo die Technologie läuft. Die Liste ist die der **Hosting-Typen** unter **IT-Landschaft > Einstellungen**, gemeinsam mit den Standorten: standardmäßig **On-Premise**, **Colocation**, **Public Cloud**, **Private Cloud** und **SaaS**. Jeder Typ ist entweder vor Ort oder in der Cloud:

- **Vor Ort** (On-Premise, Colocation): Die Technologie wird auf Ihren Servern erwartet. Eine, die auf keinem Server läuft, erscheint in den **Fehlenden Daten** des Berichts [Supportende](end-of-support.md#fehlende-daten).
- **In der Cloud** (Public Cloud, Private Cloud, SaaS): Der Anbieter betreibt sie, zum Beispiel Entra ID oder ein verwalteter Kubernetes-Dienst. Deklarieren Sie sie bei den Anwendungen, die sie nutzen.

Ein Typ, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Technologien, die ihn haben. Ein aus den Einstellungen entfernter Typ, oder eine Liste ohne Typ in Verwendung, lässt die Technologie ebenfalls in den **Fehlenden Daten** erscheinen.

### Übersicht

**Beschreibung**: wofür die Technologie dient.

**Versionen**: eine Zeile pro verfolgter Version, mit **Ende des Standardsupports**, **Ende des erweiterten Supports** und einem **Status**:

| Status | Bedeutung |
|---|---|
| **Unterstützt** | Der Standardsupport endet in mehr als 12 Monaten |
| **Endet bald** | Der Standardsupport endet innerhalb von 12 Monaten |
| **Erweiterter Support** | Der Standardsupport ist beendet; der erweiterte Support läuft noch |
| **Kein Support** | Alle Enddaten sind überschritten |
| **Datum unbekannt** | Kein Enddatum erfasst |

Der Support läuft an seinem Enddatum noch. Bei nur einem Datum ist dieses Datum das Ende. **Version hinzufügen** fügt eine Zeile hinzu; fahren Sie über eine Zeile, um sie zu bearbeiten oder zu löschen. Das Löschen einer Version, die Server oder Anwendungen nutzen, fragt zuerst nach, mit der Zahl der Server, auf denen sie installiert ist, und der Anwendungen: Diese Verknüpfungen zeigen dann eine unbekannte Version.

Bei einer Technologie, deren Versionen nicht aus dem Katalog stammen, erspart Ihnen **Versionen vorschlagen** das Eintippen. Das Fenster listet die Versionen, die veröffentlichte Schwachstellen nennen, die neuesten zuerst: Haken Sie Ihre an und klicken Sie auf **Hinzufügen**. Dafür brauchen Sie die Stufe Mitglied für die Infrastruktur. Eine ausgemusterte Technologie hat diese Schaltfläche nicht.

**Mit Kad ergänzen** fügt derselben Liste die Versionen hinzu, die Kad findet. Sie sind mit Kad gekennzeichnet und verlinken auf die Seite, die die Version nennt, sofern es eine gibt. Wenn die Websuche in den [KI-Einstellungen](ai-settings.md) eingeschaltet ist, sucht Kad im Web. Sonst antwortet Kad aus eigenem Wissen, und das Fenster weist darauf hin: Prüfen Sie diese Versionen, bevor Sie sie hinzufügen. Gesendet werden nur der Name und der Hersteller der Technologie. Kad speichert nichts von selbst. Für die Schaltfläche muss der Assistent eingeschaltet sein, und Sie brauchen das Recht, ihn zu nutzen. Beim enthaltenen Modell zählt jede Anfrage als eine Nachricht.

**Notizen**: unten im Reiter, Freitext, etwa Lizenzbedingungen oder Verlängerungstermine.

#### Warnungen zu Schwachstellen

Wenn Schwachstellen verfolgt werden, legt die Versionstabelle fest, welche Versionen in den Warnungen zu Schwachstellen zählen. Eine Version in den Warnungen erscheint standardmäßig auf der Seite [Schwachstellen](vulnerabilities.md), in den E-Mails und in den Zählern. Eine Version außerhalb der Warnungen wird weiter mit den Schwachstellen abgeglichen: Der Abschnitt [Schwachstellen](#vulnerabilities) der Technologie zeigt sie weiterhin, und die Seite zeigt ihre Zeilen über ihren Filter **Warnungen**.

- **In Schwachstellenwarnungen aufnehmen**: der Schalter in der Titelzeile **Versionen**, neben **Version hinzufügen**. Er ist die Einstellung der Technologie. Fahren Sie mit der Maus darüber für einen Hinweis: Sie gilt für die Versionen ohne eigene Einstellung, für später hinzugefügte Versionen und für die Server und Anwendungen, die keine Version angeben. Eine Änderung ersetzt die eigenen Einstellungen der Versionen; haben einige eine, fragt Kadratis zuerst nach und nennt ihre Anzahl. Der Schalter erscheint auch, wenn die Technologie keine Version hat.
- Spalte **Warnungen**: ein Schalter pro Version, für eine Ausnahme bei einer Version. Das Informationssymbol in ihrer Kopfzeile erklärt beim Überfahren, was sie bewirkt. Ein kleiner Punkt neben dem Schalter markiert eine Version mit eigener Einstellung. Stellen Sie den Schalter auf den Wert der Technologie zurück, dann folgt die Version wieder der Technologie.

Neue Technologien sind in den Warnungen, mit zwei Ausnahmen:

- **Betriebssysteme**: siehe [Betriebssysteme](#betriebssysteme).
- **Von einem Anbieter betriebene Cloud-Dienste**: eine Technologie, deren [Hosting-Typ](#hosting-typ) in der Cloud liegt, etwa **Public Cloud** oder **SaaS**, und ein Katalogeintrag, den der Anbieter betreibt, etwa Entra ID. Der Anbieter patcht einen Online-Dienst, daher verlangen seine Schwachstellen keine Maßnahme von Ihnen. Eine Technologie in einer **Private Cloud** bleibt in den Warnungen.

Bei einem Betriebssystem, dessen Einstellung niemand geändert hat, ist der Schalter der Technologie eingeschaltet und heißt **Server, deren genaue Version bekannt ist, in Schwachstellenwarnungen aufnehmen**. Schalten Sie ihn aus, um alle Server auszuschließen, unabhängig von ihrer genauen Version. Schalten Sie ihn wieder ein, um alle Server aufzunehmen. Kadratis folgt dann Ihrer Wahl. Dieser Standard stammt aus den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities), wo Ihr Arbeitsbereich ihn ändern kann.

Eine spätere Änderung der Familie oder des Hosting-Typs lässt die Einstellung unverändert. Die Schalter erfordern die Stufe Mitglied für die Infrastruktur.

#### Versionen aus dem Katalog

Eine Version aus dem Katalog zeigt **Katalog** neben ihrer Bezeichnung, und eine aus dem Katalog übernommene Technologie zeigt neben **Versionen** ein Informationssymbol, das angibt, dass ihre Versionen und Daten aus dem Katalog aktuell gehalten werden. Für eine Software nennt der Katalog die acht neuesten Versionen und die älteren, die noch gepflegt werden, etwa Java 8, 11 und 17. Wenn der Katalog für das Produkt keine Version angibt, weist die Versionstabelle darauf hin, und Sie fügen die Versionen von Hand hinzu. In der Cloud prüft Kadratis den Katalog täglich. Bei einer On-Premise-Installation bringt jede Kadratis-Version ihren Katalog beim Start mit, sofern Ihr Administrator nicht die tägliche Prüfung unter [Externe Datenquellen](external-feeds.md) einschaltet.

Die Daten stammen aus zwei Quellen. Die meisten Produkte beziehen sie von endoflife.date. Für die Produkte, die endoflife.date nicht abdeckt, etwa Cisco NX-OS, Juniper Junos oder Dell PowerStore, erhebt Kadratis die Daten auf den offiziellen Seiten des Herstellers. Jede Kadratis-Version bringt diese Daten auf den neuesten Stand.

Eine Version, deren Daten Kadratis erhoben hat, zeigt ihre Quelle unter ihrer Bezeichnung: „Quelle:“, den Hersteller und den Tag, an dem die Daten geprüft wurden. Der Name des Herstellers führt zur Seite, aus der die Daten stammen. Die Zeile bleibt, solange beide Enddaten dem Katalog entsprechen. Sie verschwindet, sobald Sie eines davon ändern. Wenn der Hersteller kein Supportende plant, wie bei IBM WebSphere 8.5 und 9.0, zeigen beide Supportende-Spalten „Kein Ende vom Hersteller geplant“.

Für einige Produkte enthält der Katalog keine Supportdaten, weil der Hersteller keine angibt oder weil Kadratis sie nicht geprüft hat. Der Katalog bringt diese Produkte ohne Versionen, damit Sie ihre Schwachstellen verfolgen können. Erfassen Sie Ihre Versionen und deren Daten selbst. **Versionen vorschlagen** hilft Ihnen beim Hinzufügen, ohne die Daten.

Eine Linux-Distribution aus dem Katalog zeigt eine Zeile unter der Tabelle: „Dieser Anbieter veröffentlicht Schwachstellen pro Paket“. Die Zeile führt zum Sicherheitstracker des Anbieters, zum Beispiel zum Debian-Sicherheitstracker oder zu den Red Hat Sicherheitsupdates. Dort sehen Sie, welche Pakete eine Schwachstelle betrifft und welche Updates sie beheben. Siehe [Betriebssysteme](#betriebssysteme).

Die Prüfung fügt die neuen Versionen, CPE-Produktkennungen und CVE.org-Namen des Produkts hinzu und aktualisiert die Supportende-Daten, Kennungen und Namen, die der Katalog geändert hat. Sie überschreibt nie einen Wert, den Sie geändert haben, und stellt nie eine Version, Kennung oder einen Namen wieder her, die Sie gelöscht haben. Eine Version, die Sie erfasst haben, bevor der Katalog sie kannte, wird ihm bei gleicher Bezeichnung zugeordnet, und ihre leeren Daten werden ergänzt.

Was Sie von Hand erfasst haben, kann sich dem Katalog anschließen, mit der Stufe Mitglied für die Infrastruktur:

- **Eine Technologie ohne Produkt**: Kadratis hilft Ihnen, sie zu verknüpfen. Siehe [Eine Technologie mit ihrem Produkt verknüpfen](#known-product).
- **Verknüpfungen auf einer erfassten Version, die der Katalog unter einer ähnlichen Bezeichnung führt**: unter den Versionen, zum Beispiel „Auf 22.04: 3 Server. Der Katalog enthält 22.04 LTS.“ **Auf 22.04 LTS verschieben** verschiebt sie samt Notizen. Die Entscheidungen und Notizen zu ihren Schwachstellen werden mitgenommen. Ein Server oder eine Anwendung, die schon mit der Katalogversion verknüpft sind, behalten diese Verknüpfung, und die auf der erfassten Version wird entfernt. Die behaltene Verknüpfung enthält dann beide Notizen nacheinander (denselben Text nur einmal) und übernimmt die Kennzeichnung als Betriebssystem. Eine Verknüpfung behält ihre genaue Version, wenn sie eine Nummer der Katalogversion ist. Die behaltene Verknüpfung übernimmt die genaue Version der anderen, wenn sie selbst keine hat. Weichen beide voneinander ab, behält sie ihre eigene und schreibt die andere in ihre Notizen. Sind die beiden Notizen zusammen zu lang, wird nichts verschoben: Kürzen Sie zuerst eine. Die erfasste Version bleibt in der Tabelle, und Anwendungen, die Sie nicht lesen dürfen, bleiben auf ihr. Der Verlauf zeigt die Verschiebung.

#### Eine Technologie mit ihrem Produkt verknüpfen { #known-product }

Kadratis sucht nur dann nach den Schwachstellen einer Technologie, wenn es weiß, um welches veröffentlichte Produkt es sich handelt. Bei einer von Hand erfassten Technologie hilft Ihnen eine Zeile oben auf den Reitern **Übersicht** und **Schwachstellen**, sie zu verknüpfen. Dafür brauchen Sie die Stufe Mitglied für die Infrastruktur.

- **Kadratis erkennt das Produkt**: Es fragt zum Beispiel „Ist das VMware vSphere von Broadcom?“ Die Zeile unter der Frage nennt eine Mindestzahl veröffentlichter Schwachstellen und sagt, wenn der Distributor sie pro Paket veröffentlicht. **Ja** verknüpft es. **Ein anderes Produkt** öffnet eine Suche im Katalog und in den Namen von CVE.org.
- **Kadratis findet ähnliche Namen**: Der Reiter **Schwachstellen** fragt „Ist es eines dieser Produkte?“ und zeigt höchstens drei Produkte aus dem Katalog, von CVE.org und aus der NVD. Bei jedem stehen der Hersteller, eine Mindestzahl veröffentlichter Schwachstellen und, falls vorhanden, der Eintrag, der es bereits verfolgt. **Auswählen** verknüpft das Produkt. **Ein anderes Produkt** öffnet die Suche.
- **Sie haben die Kennungen entfernt**: Kadratis fragt erneut, auch bei einer mit dem Katalog verknüpften Technologie. Der Katalogeintrag und seine Versionen bleiben an der Technologie.
- **Kein Name ist ähnlich**: Der Reiter zeigt „Kein bekanntes Produkt ähnelt diesem Namen: Es wird nach keiner Schwachstelle gesucht“. **Produkt auswählen** öffnet dieselbe Suche.

Die ähnlichen Namen stammen aus den Listen, die Kadratis bereits hat. Diese Suche kommt ohne KI aus und sendet nichts nach außen. Sie steht zur Verfügung, wenn Schwachstellen verfolgt werden. Der Reiter **Übersicht** zeigt dann nur „Kein Produkt verknüpft: Es wird nach keiner Schwachstelle gesucht“, mit **Produkt auswählen**.

Die Technologie behält ihren Namen, ihre Familie, ihren Hosting-Typ und ihre Verknüpfungen. Sie übernimmt die Kennungen des Produkts und dessen Hersteller, wenn Ihrer leer ist. Aus dem Katalog übernimmt sie auch die Versionen mit ihren Daten und die Beschreibung, wenn diese leer ist. Die Suche nach Schwachstellen beginnt sofort.

In der Suche öffnet ein Produkt, das einer Ihrer Einträge bereits verfolgt, diesen Eintrag. Stammt das verknüpfte Produkt nicht aus dem Katalog, bietet die Meldung **Rückgängig** an, was seine Kennungen wieder entfernt.

Unter dem Namen mancher Katalogprodukte, etwa Active Directory, ist nichts veröffentlicht. Ihr Reiter **Schwachstellen** zeigt „Unter dem Namen dieses Produkts ist keine Schwachstelle veröffentlicht.“

### Server

Die Server, die die Technologie tragen, eine Zeile pro Server und Version:

| Spalte | Was sie zeigt |
|---|---|
| **Ref.**, **Server** | Der Server. Ein Cluster zeigt ein Symbol vor seinem Namen. Ein Klick auf die Zeile öffnet ihn |
| **Umgebung**, **Betriebssystem** | Vom Server übernommen |
| **Version** | Die installierte [genaue Version](#exact-version), wenn sie erfasst ist, sonst die Version. Ein Strich bedeutet, dass die Version unbekannt ist |
| **Über** | Bei einem Server, der die Technologie über einen anderen trägt: die Assets, auf denen sie installiert ist. Die Spalte erscheint nur, wenn der Reiter eine solche Zeile hat |
| **Notizen** | Freitext zu dieser Installation, zum Beispiel „Clusterknoten“ |

Eine Technologie erreicht einen Server auf zwei Wegen:

- **Installiert**: Jemand hat die Technologie mit diesem Server verknüpft. Sie können Version, genaue Version und Notizen direkt ändern oder die Zeile entfernen.
- **Über einen anderen Server**: Bei einem Cluster ist die Technologie auf seinen Mitgliedern installiert. Zum Beispiel erscheint SQL Server, auf den Knoten eines Clusters installiert, auf dem Cluster in einer Zeile pro Version, mit den Knoten, die ihn tragen, unter **Über**. Sie folgt der Installation: Ändern oder entfernen Sie sie auf jenen Servern.

Die Server, die in einem Host laufen, der die Technologie trägt, etwa die virtuellen Maschinen eines ESXi-Hosts, stehen unter einer geschlossenen Zeile am Ende der Tabelle, **Gehostete Assets (n)**. Klicken Sie darauf, um sie anzuzeigen, mit ihrem Host unter **Über**.

**Hinzufügen** (`infrastructure:member`) öffnet eine Serversuche, dann die Versionsauswahl: Wählen Sie eine Version, **Version unbekannt**, oder geben Sie eine neue Bezeichnung ein und wählen Sie **Version „…“ hinzufügen**, um sie anzulegen. Jede Änderung wird sofort gespeichert.

Ein außer Betrieb genommener Server bleibt gelistet, ausgegraut und als „außer Betrieb“ markiert, damit Sie seine Verknüpfung entfernen können. Er zählt nirgends: weder im Badge noch in der Summe, den Zählern der Liste oder den Berichten. Das Badge und die Zeile **Gesamt** zählen die Server in Betrieb, auf denen die Technologie installiert ist, jeden einmal. Ein Cluster und ein gehostetes Asset werden gelistet, aber nicht gezählt.

### Anwendungen

Die Anwendungen, die die Technologie nutzen, eine Zeile pro Anwendung, Bereitstellung, Server und Version. Um diesen Reiter zu sehen, müssen Sie Anwendungen lesen dürfen; ohne dieses Recht sagt es eine einzelne Zeile. Ein Business Contributor sieht nur seine eigenen Anwendungen.

| Spalte | Was sie zeigt |
|---|---|
| **Ref.**, **Anwendung** | Die Anwendung. Ein Klick auf die Zeile öffnet sie |
| **Umgebung** | Die Bereitstellung, mit ihrer [Bezeichnung](applications.md#deployments): allein ihre Umgebung, wenn sie die einzige Bereitstellung dieser Umgebung ist |
| **Kritikalität** | Die geschäftliche Kritikalität der Anwendung |
| **Extern** | „Ja“, wenn die Anwendung nach außen erreichbar ist |
| **Server** | Der Server, der die Technologie für diese Bereitstellung trägt, mit seinem Host, wenn er in einem anderen Server läuft. **Deklariert** für eine von Hand hinzugefügte Zeile |
| **Version** | Die genutzte Version, gefolgt in Grau von ihrer genauen Version, wenn sie erfasst ist. Ein Strich bedeutet, dass die Version unbekannt ist |
| **IT-Verantwortlicher** | Die IT-Verantwortlichen der Anwendung |

Eine Anwendung erscheint auf zwei Wegen:

- **Gehostet**: Eine ihrer Bereitstellungen läuft auf einem Server, der die Technologie trägt. Kadratis leitet die Zeile aus den Servern ab; ändern Sie den Server oder die Bereitstellung, um sie zu ändern.
- **Deklariert**: Die Anwendung hängt von der Technologie ab, ohne neben ihr zu laufen, zum Beispiel eine Anwendung, deren Benutzer sich über Entra ID anmelden. Ändern Sie die Version direkt oder entfernen Sie die Deklaration. Das Entfernen zieht alle deklarierten Versionen dieser Anwendung zurück.

**Hinzufügen** (`infrastructure:member`) öffnet eine Suche, in der Sie mehrere Anwendungen ankreuzen können, und fragt dann nach ihrer Version: Wählen Sie eine aus, geben Sie eine neue ein oder wählen Sie **Version unbekannt**. Alle werden mit dieser Version deklariert, und mit derselben genauen Version, wenn Sie eine eingeben. Eine Anwendung, die bereits mit dieser Version deklariert ist, übernimmt die eingegebene genaue Version. Klicken Sie auf die Version einer deklarierten Zeile, um sie zu ändern. Deaktivierte Anwendungen und Bereitstellungen zählen nicht.

**Exportieren** lädt die Zeilen als CSV- oder Excel-Datei herunter, in der Sprache Ihres Bildschirms.

### Betrieb

Wen Sie anrufen und wie Sie Hilfe bekommen:

- **Support**: die Support-Kontakte mit **E-Mail**, **Telefon** und **Rolle**. **Kontakt hinzufügen** öffnet ein kurzes Formular: Wählen Sie den **Kontakt** (Pflicht) und geben Sie optional eine **Rolle** an. Ein Kontakt, den es noch nicht gibt, lässt sich aus der Liste heraus erstellen (siehe [Kontakte](contacts.md#einen-kontakt-aus-einem-kontaktfeld-erstellen)). Ein Kontakt wird einmal gelistet; ein erneutes Hinzufügen behält seine Rolle. Entfernen Sie einen Kontakt mit dem Kreuz am Ende seiner Zeile.
- **Support-Notizen**: Freitext, etwa die Nummer des Supportvertrags, die Zeiten der Hotline oder der Eskalationsweg. Sie werden gespeichert, wenn Sie das Feld verlassen.

Die Technologie erscheint dann im Abschnitt **Verwendet in** der Seite jedes Kontakts.

### Schwachstellen { #vulnerabilities }

Dieser Reiter erscheint, wenn Schwachstellen verfolgt werden. Er fasst die Schwachstellen zusammen, eine Zeile pro eingesetzter Version der Technologie, in der Reihenfolge der Versionstabelle. Die Zahl neben dem Titel ist die Anzahl verschiedener Schwachstellen, die diese Zeilen zählen.

| Spalte | Was sie zeigt |
|---|---|
| **Version** | Die Version. Eine Version außerhalb der Warnungen ist ausgegraut und zeigt **Von den Warnungen ausgeschlossen**. **Version nicht erfasst (möglicherweise betroffen)** fasst die Server und Anwendungen zusammen, die keine Version angeben; diese Zeile erscheint nur, wenn es solche gibt |
| **Server** | Wie viele Server in Betrieb diese Version selbst erfasst haben. Cluster und Server, die in einem anderen laufen, werden nicht gezählt. Siehe [Was Kadratis zählt](vulnerabilities.md#what-kanap-counts) |
| **Kritisch**, **Hoch**, **Mittel**, **Niedrig**, **Nicht bewertet** | Eine Spalte pro Schweregrad: die noch zu prüfenden Schwachstellen. Eine Schwachstelle mit dem Schweregrad **Keine** zählt bei **Niedrig**. Ein Punkt bedeutet, dass keine mehr übrig ist. Fahren Sie über eine Überschrift für einen Hinweis |
| **Gesamt** | Die Schwachstellen der Schweregrad-Spalten zusammen |

**Ansehen** öffnet die Seite [Schwachstellen](vulnerabilities.md), gefiltert auf die Version: auf die Schwachstellen, die ihre Zeile zählt, wenn sie welche hat, sonst auf alle Status. **Alles auf der Seite Schwachstellen ansehen** unter der Tabelle öffnet die Seite für die ganze Technologie, alle Status zusammen.

Ein Fragezeichen neben einer Version bedeutet, dass ihre genaue Nummer irgendwo fehlt, zum Beispiel „3 vielleicht schon behoben: genaue Nummer angeben“. Klicken Sie auf die Version, um dorthin zu gelangen, wo Sie sie eintragen. Siehe [Genaue Nummer unbekannt](vulnerabilities.md#exact-number-unknown).

Bei einem Betriebssystem kann eine Version nur für die Server in den Warnungen sein, deren genaue Version bekannt ist. Ihre Zeile zählt dann die Schwachstellen in den Warnungen. Die Schwachstellen, die nur die anderen Server betreffen, sind über der Tabelle gezählt, zum Beispiel „24 Schwachstellen von den Warnungen ausgeschlossen“: Der Link öffnet sie.

Versionen, die kein Server und keine Anwendung nutzt, stehen am Ende unter **Nicht verwendete Versionen**, mit ihren veröffentlichten Schwachstellen nach Schweregrad. Sie dienen der Information: Sie lösen keine Warnung aus, haben keinen zu prüfenden Status und zählen nirgends mit, auch nicht neben dem Titel. Klicken Sie auf den Titel, um sie einzuklappen: Ihr Browser merkt sich die Wahl, für alle Technologien.

Sind die Technologie oder einige ihrer Versionen außerhalb der Warnungen, sagt es eine Zeile oben im Abschnitt: **Von den Warnungen ausgeschlossen**, **Von den Warnungen ausgeschlossen, außer 2 Versionen** oder **3 Versionen von den Warnungen ausgeschlossen**. Bei einem Betriebssystem, dessen Einstellung niemand geändert hat, lautet die Zeile **In den Warnungen für die Server, deren genaue Version bekannt ist**. Mit der Stufe Mitglied für die Infrastruktur öffnet **Ändern** daneben die Versionstabelle im Reiter Übersicht, wo die Schalter sind. Siehe [Warnungen zu Schwachstellen](#warnungen-zu-schwachstellen).

Kadratis gleicht die Technologie erneut ab, sobald sich ihre Kennungen, CVE.org-Namen, Versionen, Server oder Anwendungen ändern. **Aktualisieren** (`infrastructure:member`) startet den Vergleich von Hand.

„Keine bekannte Schwachstelle betrifft diese Software.“ erscheint nur nach einer erfolgreichen Suche. Andernfalls sagt der Abschnitt, was fehlt:

- „Es kann nach keiner Schwachstelle gesucht werden: Diese Software hat keine Kennung.“ Mit der Stufe Mitglied für die Infrastruktur öffnet **Kennung hinzufügen** die [Kennungen](#vulnerability-identifiers).
- „Suche nach Schwachstellen läuft…“: Kadratis liest eine neue CPE-Produktkennung aus der NVD.
- „Die Suche nach Schwachstellen konnte nicht abgeschlossen werden.“
- „Die CVE.org-Liste wurde noch nicht gelesen.“
- „Nach Schwachstellen wird je Version gesucht, und diese Software hat noch keine.“ Wenn veröffentlichte Schwachstellen sie nennen, gibt der Satz stattdessen ihre Anzahl an: „7 veröffentlichte Schwachstellen nennen diese Software. Erfassen Sie eine Version, um zu erfahren, welche Sie betreffen.“ Mit der Stufe Mitglied für die Infrastruktur öffnet **Version hinzufügen** die Versionstabelle. **Versionen vorschlagen** daneben bietet Versionen zum Anhaken an.
- „Diese Software wird noch von keinem Server und keiner Anwendung verwendet.“
- „Software außer Betrieb: Nach Schwachstellen wird nicht gesucht.“

#### Schwachstellenkennungen { #vulnerability-identifiers }

Die Gruppe **Schwachstellenkennungen** unten auf dem Reiter **Schwachstellen** fasst die CPE-Produktkennungen und die CVE.org-Namen zusammen. Über sie findet Kadratis die Schwachstellen einer Technologie. Wenn Schwachstellen nicht verfolgt werden, steht die Gruppe auf dem Reiter **Übersicht** unter den Versionen.

Die Gruppe ist eingeklappt. Ihr Titel sagt, was sie enthält, zum Beispiel `2 CPE-Kennungen · 3 CVE.org-Namen` oder `keine`. Klicken Sie auf den Titel, um sie zu öffnen. Darin öffnet ein Symbol neben jeder Art das CPE-Wörterbuch des NIST oder cve.org.

Der Abgleich erfolgt auf Ebene der Technologie. Jede Version der Technologie wird mit den Schwachstellen ihrer Kennungen verglichen, und eine Version, die Sie hinzufügen, wird sofort abgeglichen. Ohne Kennung sucht Kadratis für keine Version nach Schwachstellen.

**CPE-Produktkennungen**: die Namen, die Sicherheitsdatenbanken diesem Produkt geben, in der Form `part:vendor:product` (zum Beispiel `a:microsoft:sql_server`). Kadratis gleicht sie mit den veröffentlichten Schwachstellen ab. Ein Produkt kann mehrere haben (vSphere umfasst vCenter und ESXi). Wo Sie diesen Wert finden: Suchen Sie das Produkt im [CPE-Wörterbuch des NIST](https://nvd.nist.gov/products/cpe/search) und übernehmen Sie Teil, Hersteller und Produkt. Übernehmen Sie sie so, wie die NVD sie schreibt, mit dem Backslash vor einem Zeichen: `a:veeam:veeam_backup_\&_replication`. Die meisten Katalogeinträge bringen ihre Kennungen mit, die Betriebssysteme eingeschlossen.

**CVE.org-Namen**: die Hersteller- und Produktnamen, so wie der Hersteller sie in seinen eigenen Schwachstelleneinträgen schreibt, zum Beispiel Hersteller `SAP_SE` und Produkt `SAP HANA Database`. Kadratis gleicht sie mit der CVE.org-Liste ab, die auch Schwachstellen enthält, die die NVD nicht analysiert hat (siehe [Schwachstellen](vulnerabilities.md#wie-kanap-sie-findet)). Die Namen stehen unter den CPE-Produktkennungen und erscheinen, wenn Kadratis die CVE.org-Liste liest. Jeder Name wird einzeln aufgeführt.

- **Einen Namen hinzufügen**: Geben Sie einen Teil des Produktnamens in die Suche ein. Die Liste zeigt die genauen Namen, die die Hersteller in ihren Einträgen schreiben, jeweils mit der Anzahl ihrer Schwachstellen und dem Datum der letzten. Wählen Sie einen aus, mit einer optionalen Version. Ein Name, der nicht in der Liste steht, lässt sich nicht eintippen.
- **Vorschläge**: die Namen, die auf den Schwachstellen Ihrer CPE-Kennungen vorkommen. Jeder zeigt seine Anzahl an Schwachstellen und den Anteil dieser Schwachstellen, die ihn tragen.
- **Genaue Namen**: Der Vergleich ignoriert Groß- und Kleinschreibung sowie Satzzeichen und verlangt ansonsten den genauen Namen. Ein ähnlicher Name passt nicht: Erfassen Sie jede Variante eines Produkts einzeln. Zum Beispiel findet `Microsoft SQL Server 2008` nichts: Die Einträge schreiben `Microsoft SQL Server 2008 Service Pack 4 (QFE)`. Wählen Sie diesen Namen, mit der Version `2008`.
- **Version**: Eine Version beschränkt den Namen auf die Versionen der Technologie, deren Bezeichnung mit ihr beginnt, zum Beispiel `2019` für `Windows Server 2019`. Beginnt eine Bezeichnung mit mehreren davon, zählt nur die längste: `2012 R2` erhält den Namen von `2012 R2` und nicht den von `2012`.
- **Aus dem Katalog**: Viele Katalogeinträge bringen ihre Namen mit (Microsoft, Apache, Datenbanken und andere). Die Katalogprüfung hält sie wie die CPE-Kennungen aktuell, und ein Name, den Sie entfernt haben, kommt nicht zurück.

Wo Sie diesen Wert finden: Öffnen Sie auf [cve.org](https://www.cve.org) den Eintrag einer Schwachstelle des Produkts. Der Name muss der aus seinem Abschnitt **Product status** sein. Zum Ändern der Namen brauchen Sie die Stufe Mitglied für die Infrastruktur, wie für die CPE-Kennungen.

### Compliance

Dieselbe Einstufung wie bei Anwendungen, für die Technologien, die in Ihren Kontinuitätsplänen zählen:

- **Kritikalität**: **Cyberkritikalität**.
- **Kontinuität und Wiederanlauf**: **Wiederanlaufwelle**, **Wiederanlaufzeitziel (RTO)** und **Datenverlustziel (RPO)**.

Die Stufen und Wellen stammen aus **Einstufungen und Kontinuität** in den [IT-Landschaft-Einstellungen](it-ops-settings.md#einstufungen-und-kontinuitat). Fahren Sie über das Fragezeichen neben einem Feld, um seine Bedeutung zu sehen.

### Beziehungen

Die mit der Technologie verknüpften Datensätze, ein Abschnitt pro Art:

- **Budgetzeilen**: mit dem Betrag des laufenden Jahres in der Budgetspalte Ihres Arbeitsbereichs und einer Summe. Eine Zeile, deren Währung für das Jahr keinen Wechselkurs hat, zeigt ihren Betrag in ihrer eigenen Währung mit einer kleinen orangefarbenen Markierung, und die Summe lässt sie aus. Ein einzeiliger Hinweis unter der Tabelle nennt sie. Siehe [Manuelle Kurse](currencies.md#manuelle-kurse).
- **Verträge**: Referenz (`CTR-3`), Lieferant, Enddatum und Jahresbetrag, mit einer Summe pro Währung.
- **Projekte**: Status und geplantes Ende.
- **Vorfälle**: Schweregrad, Status und Erkennungsdatum. Das Verknüpfen eines Vorfalls erfordert `incidents:contributor`. Ein geschlossener oder abgebrochener Vorfall kann weder verknüpft noch gelöst werden.
- **Links und Dateien**: die Weblinks der Technologie und ihre Dateien, je eine Zeile mit Name, der Domain des Links oder der Größe der Datei und dem Datum, an dem sie hinzugefügt wurden. Klicken Sie auf einen Link, um ihn in einem neuen Tab zu öffnen, oder auf eine Datei, um sie herunterzuladen. Mit der Stufe Mitglied für die Infrastruktur fügen **Link hinzufügen** und **Datei anhängen** eine Zeile hinzu, und Dateien können auch auf den Abschnitt gezogen werden. Fahren Sie über eine Zeile, um einen Link zu bearbeiten oder eine Zeile zu entfernen. Das Entfernen eines Links zeigt eine Meldung und bietet **Rückgängig** an, womit der Link wieder angelegt wird. Das Löschen einer Datei fragt nach einer Bestätigung. Eine Adresse ohne `http://` oder `https://` erhält `https://`. Jedes andere Schema wird abgelehnt.

Ein Abschnitt erscheint nur, wenn Sie sein Modul lesen dürfen. **Hinzufügen** (`infrastructure:member`) öffnet eine Suche an Ort und Stelle; das Kreuz am Ende einer Zeile entfernt die Verknüpfung.

---

## Eine Technologie mit einem Server verknüpfen

Dass ein Server eine Technologie trägt, erfassen Sie von beiden Seiten:

- Von der Technologie aus: Reiter **Server**, **Hinzufügen**, dann Server und Version wählen.
- Vom Server aus: Reiter **Betrieb** des Assets, Abschnitt **Technologien**, **Hinzufügen**, dann Technologie und Version wählen. Siehe [Assets](assets.md#operations).

Erfassen Sie die Technologie auf dem Server, auf dem sie installiert ist: dem Host für einen Hypervisor, jedem Domänencontroller für Active Directory, dem Datenbankserver für SQL Server. Die Server, die darin laufen, und der Cluster dieser Server zeigen sie dann ohne weitere Eingabe. Eine Cloud-Technologie wie Entra ID läuft auf keinem Ihrer Server: Deklarieren Sie sie stattdessen bei den Anwendungen.

### Versionsbezeichnungen { #version-labels }

Eine Versionsbezeichnung, die in einer Versionsauswahl eingegeben, in eine Importdatei geschrieben oder Kad genannt wird, findet eine Version der Technologie:

- die Version mit derselben Bezeichnung, unabhängig von Groß- und Kleinschreibung;
- sonst die einzige Version, deren Bezeichnung mit der eingegebenen beginnt, gefolgt von einem Leerzeichen: `22.04` findet `22.04 LTS`;
- sonst die einzige Version, mit deren Bezeichnung die eingegebene beginnt, gefolgt von einem Leerzeichen: `2022 Datacenter` findet `2022`. Wenn mehrere Versionen passen, gewinnt die längste Bezeichnung: `2012 R2 Datacenter` findet `2012 R2`.

In den beiden letzten Regeln enthalten die Wörter nach der kürzeren Bezeichnung keine Ziffer, denn sie benennen eine Edition: `11` findet `11 SP1` nicht, und `2012` findet `2012 R2` nicht.

Wenn keine Version passt, oder mehrere, wird die Bezeichnung als neue Version angelegt. `22.04.3 LTS` wird so angelegt, wie sie geschrieben ist. Ein Import listet jede Zuordnung der beiden letzten Regeln mit seinen anderen Zuordnungen auf, und **Rückgängig** legt die Version so an, wie sie geschrieben ist. Siehe [Namen von Datensätzen](csv-files.md#names-of-records).

### Genaue Version { #exact-version }

Eine Version wie 13.2 benennt einen Zweig, und Korrekturen erscheinen unter einer längeren Nummer, etwa 13.2.9. Die Verknüpfung zwischen einer Technologie und einem Server oder einer Anwendung kann diese Nummer tragen: ihre genaue Version. Sie ist optional, und Kadratis beurteilt die Schwachstellen dann anhand dieser Nummer. Siehe [Genaue Version](vulnerabilities.md#exact-version).

Überall, wo eine Verknüpfung aufgeführt ist, tritt die genaue Nummer an die Stelle der Version, die sie nennt: `2.4.52-1ubuntu4.6` statt 2.4. Die Version bleibt beim Darüberfahren lesbar, und nach ihr richten sich die Supportdaten. Eine Nummer, die ihre Version nicht nennt, etwa ein Windows-Build, steht grau daneben: 2022 `10.0.20348.2000`. Eine Inventarisierung ergänzt eine fehlende Nummer. Eine von Ihnen eingegebene Nummer bleibt, und der Import fragt Sie, wenn er eine andere liest.

- **Von Hand**: Öffnen Sie die Versionsauswahl der Verknüpfung, bei der Technologie, dem Server oder der Anwendung. Geben Sie die Nummer über der Versionsliste in **Genaue Version** ein, und drücken Sie die Eingabetaste oder klicken Sie außerhalb der Auswahl. Escape ändert nichts. Leeren Sie das Feld, um die Nummer zu löschen. Eine vollständige Nummer im Suchfeld darüber wird genauso übernommen: `13.2.9` wird mit ihrer Version 13.2 vorgeschlagen. Wenn Sie eine Verknüpfung hinzufügen, geben Sie die Nummer ein, bevor Sie die Version wählen.
- **Per Datei**: Verwenden Sie die Spalte `installed_version` der [Verknüpfungsdateien](#verknupfungen-importieren-und-exportieren). Für das Betriebssystem eines Servers hat die [Asset-Datei](assets.md#csv-importexport) die Spalte `operating_system_installed_version`. Eine leere Zelle behält die gespeicherte Nummer, und `-` löscht sie.
- **Mit Kad**: Bitten Sie zum Beispiel: „Setze die genaue Version von PostgreSQL auf AST-12 auf 16.4“. Die Änderung kommt als Vorschau, die Sie genehmigen.

Wenn Sie die Version einer Verknüpfung ändern, bleibt ihre genaue Version, sofern sie zur neuen Version gehört. Andernfalls löscht Kadratis sie: 13.2.9 verschwindet, wenn die Verknüpfung zur Version 14.1 wechselt. Auch mit **Version unbekannt** verschwindet sie. Eine Nummer, die Sie zusammen mit der neuen Version eingeben, bleibt erhalten. Das gilt auch für eine Nummer, die erfasst wurde, bevor Sie die Version kannten, außer sie gehört zu einer anderen Version.

Wenn eine Nummer nicht zur bereits erfassten oder zur eingegebenen Version zu gehören scheint, etwa 17.2 bei Version 16, sagt es eine Zeile unter dem Feld. Kadratis speichert sie trotzdem. Der Dateiimport und die Vorschau von Kad sagen es ebenfalls.

---

## Verknüpfungen importieren und exportieren

Die Technologieliste lädt Verknüpfungen in großer Zahl hoch und herunter, eine Verknüpfung pro Zeile einer CSV-Datei oder Excel-Arbeitsmappe. Es gibt zwei Dateien:

- **Server und Technologien**: die auf jedem Server installierten Technologien.
- **Anwendungen und Technologien**: die Technologien, die jede Anwendung deklariert. Anwendungen, die auf einem Server laufen, der eine Technologie trägt, werden aus den Servern abgeleitet; die Datei lässt sie weg.

Klicken Sie in der Symbolleiste auf **Verknüpfungen importieren** oder **Verknüpfungen exportieren** und wählen Sie dann die Datei. Der Export bietet die Daten als CSV oder Excel oder eine leere CSV-Vorlage an. Es gelten die allgemeinen Regeln für Importdateien: Kodierung, Trennzeichen, Ja und Nein in vier Sprachen, höchstens 20.000 Zeilen. Siehe [CSV- und Excel-Dateien](csv-files.md).

**Berechtigungen**:

- Serverdatei exportieren: `infrastructure:reader`.
- Serverdatei importieren: `infrastructure:member`.
- Die Anwendungsdatei erfordert zusätzlich das Recht, Anwendungen zu lesen. Ein Business Contributor exportiert und importiert nur die Verknüpfungen seiner eigenen Anwendungen.

### Spalten

| Spalte | Bedeutung |
|---|---|
| `asset_reference`, `asset_name` | Der Server (Serverdatei). Die Referenz (`AST-12`) wird zuerst gelesen. Ohne sie findet der Name den Server, und ein Name, den zwei Server tragen, ist ein Fehler. Eine Referenz und ein Name, die auf zwei verschiedene Server zeigen, sind ebenfalls ein Fehler |
| `application_reference`, `application_name` | Die Anwendung (Anwendungsdatei), zuerst über ihre Referenz (`APP-4`), dann über ihren Namen |
| `technology_reference`, `technology_name` | Die Technologie, zuerst über ihre Referenz (`TEC-3`), dann über ihren Namen |
| `version` | Die Bezeichnung der Version. Eine leere Zelle bedeutet, dass die Version unbekannt ist |
| `installed_version` | Die installierte [genaue Version](#exact-version), etwa `13.2.9`, höchstens 100 Zeichen. Eine leere Zelle behält die gespeicherte, und `-` löscht sie. Der Bericht warnt Sie, wenn die Nummer zu einer anderen Version zu gehören scheint |
| `operating_system` | Nur Serverdatei. Ob die Technologie das Betriebssystem des Servers ist: siehe unten |
| `notes` | Freitext zur Verknüpfung |
| `source` | Woher die Verknüpfung stammt: manuelle Eingabe, Import, Assistent, Agent oder Netbox. Der Export schreibt sie; der Import ignoriert sie |

Eine Datei braucht nur den Server oder die Anwendung und die Technologie, jeweils über die Referenz oder den Namen. Eine Spalte, die die Datei weglässt, wird nie geschrieben.

Die Spalte `operating_system` kennt drei Werte:

- **Ja**: Die Verknüpfung wird zum Betriebssystem des Servers. Der Import lehnt die Zeile ab, wenn die Technologie nicht zur Familie **Betriebssystem** gehört, wenn der Server ein Cluster mit Mitgliedern ist oder wenn der Server bereits ein anderes Betriebssystem hat.
- **Nein**: Die Verknüpfung wird nie markiert.
- **Leer**: Eine neue Verknüpfung folgt der Regel der Serverseite. Eine Technologie der Familie **Betriebssystem** wird zum Betriebssystem des Servers, wenn dieser noch keines hat und kein Cluster ist. Die Vorschau zeigt es in der Zeile an.

Der Import entfernt die Betriebssystem-Markierung nie von einer Verknüpfung.

### Was ein Import tut

**Vorabprüfung** liest die Datei und listet auf, was das Laden tun würde, mit etwaigen Fehlern pro Zeile. Eine Datei mit einem Fehler lädt nichts.

- Eine Verknüpfung besteht aus einem Server oder einer Anwendung, einer Technologie und einer Version: Eine Zeile mit einer anderen Version fügt eine zweite Verknüpfung hinzu. Dieselbe Verknüpfung zweimal in einer Datei ist ein Fehler.
- Jede Zeile fügt eine Verknüpfung hinzu oder aktualisiert eine vorhandene. Verknüpfungen, die in der Datei fehlen, bleiben, wie sie sind: Der Import löscht nie eine Verknüpfung.
- Eine vorhandene Verknüpfung behält ihre Herkunft, außer die Datei ändert die genaue Version einer Verknüpfung, die niemand von Hand erfasst hat. Ihre Notizen und ihre genaue Version ändern sich, wenn ihre Zelle einen anderen Text enthält, eine leere Zelle lässt sie unverändert, und `-` leert sie. `-` in jeder anderen Spalte lehnt die Zeile ab. Siehe [Leere Zellen und `-`](csv-files.md#empty-cells-and-clearing).
- Eine neue Verknüpfung wird als aus einem Import stammend gekennzeichnet, mit dem Dateinamen.
- Die Technologie muss bereits in Ihrer Liste stehen. Übernehmen Sie sie zuerst aus dem Katalog oder legen Sie sie an.
- Server, Anwendung und Technologie werden über ihre Namen gefunden, wie unter [Namen von Datensätzen](csv-files.md#names-of-records) beschrieben. Ein Name, den mehrere Datensätze teilen, ist ein Fehler.
- Eine Versionsbezeichnung folgt der Regel der [Versionsbezeichnungen](#version-labels). Eine Version, die Sie noch nicht führen, wird bei der Technologie angelegt. Die Vorschau nennt sie.

Eine große Datei braucht Zeit zum Laden und hält die Verknüpfungen ihrer Technologien bis zum Ende fest. Mehrere kleinere Dateien behindern die Personen, die zur selben Zeit arbeiten, weniger.

---

## Wo Technologien erscheinen

- **Anwendungen**: Der Abschnitt **Technologien** im Reiter Betrieb listet, wovon eine Anwendung abhängt. Siehe [Anwendungen](applications.md#operations).
- **Assets**: Der Abschnitt **Technologien** im Reiter Betrieb eines Assets listet, was der Server trägt, sein Betriebssystem zuerst. Siehe [Assets](assets.md#operations).
- **Verträge**, **Budgetzeilen** und **Vorfälle**: ein Feld **Technologien** im Reiter **Verknüpfungen** der Verträge und Budgetzeilen und im Reiter **Beziehungen** der Vorfälle, für Benutzer, die die Infrastruktur lesen dürfen.
- Bericht **Supportende**: die Versionen, die ihr Supportende erreichen, Betriebssysteme eingeschlossen, was sie betreffen, und die Projekte, Anfragen und Aufgaben, die sie behandeln. Siehe [Supportende](end-of-support.md).
- **Schwachstellen**: die bekannten Schwachstellen der Versionen im Einsatz und die Server und Anwendungen, die sie erreichen. Siehe [Schwachstellen](vulnerabilities.md).
- **Administrationszonen**: die Verzeichnisdienste mit ihrer Zone und die Server, die eine Verzeichnistechnologie außerhalb der sensibelsten Zone tragen. Siehe [Administrationszonen](administration-view.md).
- **Kontakte**: Der Abschnitt **Verwendet in** eines Kontakts listet die Technologien, die er betreut. Siehe [Kontakte](contacts.md#wo-kontakte-verwendet-werden).
- **Suche**: Die globale Suche und die `@`-Erwähnungen des Assistenten finden Technologien über Name und Referenz (`@TEC-4`).

## Den Typ ändern { #changing-type }

Ein als Anwendung angelegter Eintrag kann in Wirklichkeit eine Technologie sein, etwa eine Datenbank-Engine oder ein Verzeichnisdienst. Eine Technologie kann in Wirklichkeit ein [Dienstprogramm](utilities.md) sein oder eine Anwendung, die Ihre Teams verwalten. Öffnen Sie den Eintrag und verwenden Sie **Typ ändern**, oder haken Sie mehrere Einträge in der Liste an. Die Versionen, die Server und die Schwachstellen mit Ihren Entscheidungen bleiben. Ein Betriebssystem bleibt eine Technologie. Was an den neuen Eintrag geht und was verloren geht, steht unter [Den Typ ändern](utilities.md#change-type).

## Den Assistenten fragen

[Kad](ai-assistant.md) liest die Technologien mit denselben Rechten wie diese Seite, einschließlich der Dateien, die an einer Technologie hängen (Name, Typ, Größe und Datum des Hinzufügens). Fragen Sie zum Beispiel: „Wer ist für TEC-3 verantwortlich?“, „Welche Weblinks hat PostgreSQL?“, „Welche Dateien sind an TEC-3 angehängt?“, „Sind die Schwachstellenwarnungen für TEC-3 eingeschaltet?“ oder „Welche Technologien haben keinen Support mehr?“ Es liest auch die beiden Vorschläge unter [Versionen aus dem Katalog](#versionen-aus-dem-katalog) und, wenn Schwachstellen verfolgt werden, was für eine Technologie gesucht wurde, sowie die veröffentlichten Schwachstellen der nicht verwendeten Versionen. Es liest auch, wo eine genaue Nummer fehlt und welche Schwachstellen sie klären könnte.

Mit der Stufe Mitglied für die Infrastruktur schreibt Kad auch, und jede Änderung kommt als Vorschau, die Sie genehmigen:

- Einen Katalogeintrag übernehmen, eine von Hand erfasste Technologie gleichen Namens vervollständigen, eine von Hand erfasste Technologie mit ihrem Produkt aus dem Katalog oder von CVE.org verknüpfen, oder eine Technologie anlegen, die der Katalog nicht kennt. Wenn nur CVE.org das Produkt kennt, findet Kad seinen veröffentlichten Namen und legt die Technologie damit an, sodass ihre Schwachstellen sofort verfolgt werden. Für einen Katalogeintrag, der schon unter Ihren Technologien steht, auch umbenannt, bereitet Kad keine zweite Technologie vor: Es nennt Ihre Technologie mit ihrer Referenz und ihrem aktuellen Namen und bietet an, sie zu öffnen oder zu ändern.
- Die Felder der Technologie ändern.
- Sie mit Servern und Anwendungen verknüpfen oder diese Verknüpfungen entfernen. Ein Betriebssystem wird auf der Seite des Servers erfasst.
- Die Verknüpfungen einer erfassten Version auf die Katalogversion verschieben, wie die Schaltfläche **Auf … verschieben** dieser Seite, auch für ein Betriebssystem. Die Vorschau nennt beide Versionen und zählt die Server und Anwendungen. Eine Verschiebung lässt sich nicht rückgängig machen.
- Versionen hinzufügen und ihre Bezeichnungen, Daten und Notizen ändern.
- IT-Verantwortliche, Business-Verantwortliche und Support-Kontakte hinzufügen oder entfernen.
- Weblinks hinzufügen, ändern oder entfernen.
- Die genaue Version der Technologie auf einem Server oder einer Anwendung erfassen, ändern oder löschen. Beim Betriebssystem eines Servers ändert Kad sie im Datensatz des Servers.
- Schwachstellenwarnungen ein- oder ausschalten, für die Technologie oder für eine Version.
- Ihren Typ ändern, zum Beispiel in ein Dienstprogramm.

Kad nennt die Familie, den Lebenszyklus und die anderen Listenwerte in Ihrer Sprache und lehnt einen Wert ab, der auf mehrere passt. Es lehnt einen Namen ab, den zwei Benutzer oder zwei Kontakte tragen, und zwei Links mit derselben Adresse. Fragen Sie zum Beispiel: „Übernimm PostgreSQL aus dem Kadratis-Katalog“, „Füge TEC-3 die Version 17 hinzu“, „Füge Camille Roux als Business-Verantwortliche von PostgreSQL hinzu“, „Füge den Kontakt Oracle Support zum Support von TEC-3 hinzu“, „Füge PostgreSQL den Link zu den Versionshinweisen https://www.postgresql.org/docs/release/ hinzu“ oder „Nimm die Version 14 von TEC-3 aus den Warnungen“.

Einen Support-Kontakt hinzuzufügen erfordert zusätzlich das Recht, Kontakte zu lesen. Einen zu entfernen erfordert es nicht. Kad fügt nur aktive Benutzer als Verantwortliche hinzu und entfernt einen Verantwortlichen auch dann, wenn sein Konto deaktiviert ist. Ein Kontakt ohne Namen kann nicht hinzugefügt werden: Geben Sie ihm zuerst unter Kontakte einen Namen. Wenn Kad eine von Hand erfasste Technologie vervollständigt, ändert es nur die abweichenden Felder und hält an, wenn eines davon nach der Vorschau auf dem Bildschirm geändert wurde.

Das Löschen einer Technologie oder einer Version, Anhänge, CPE-Kennungen und CVE.org-Namen sowie der Abgleich der Schwachstellen bleiben auf dieser Seite.

## Tipps

- **Vom Katalog ausgehen**: Sie erhalten die Versionen und ihre Supportende-Daten, ohne sie einzutippen.
- **Hauptversionen verfolgen**: Eine Zeile pro Hauptversion (2019, 2022) genügt, um den Support zu verfolgen.
- **Verantwortliche benennen**: Die IT-Verantwortlichen sind die Ansprechpartner, wenn eine Version ihr Supportende erreicht. Sie erhalten auch die E-Mail über neue kritische Schwachstellen.
- **CPE-Produktkennungen und CVE.org-Namen ausfüllen**: Ohne beides kann Kadratis die Technologie nicht mit den veröffentlichten Schwachstellen abgleichen.
- **Die Version auf jedem Server erfassen**: Eine unbekannte Version ist potenziell von jeder Schwachstelle des Produkts betroffen.
