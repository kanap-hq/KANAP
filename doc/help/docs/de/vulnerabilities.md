# Schwachstellen

Die Seite Schwachstellen zeigt die veröffentlichten Schwachstellen (CVE), die die Versionen Ihrer eingesetzten Software betreffen, und was sie erreichen: die Server, die eine betroffene Version tragen, und die Anwendungen, die sie nutzen. Sie sagt, was zuerst zu aktualisieren ist. Sie prüfen jede Schwachstelle und halten fest, was Sie dagegen unternommen haben. Zu dieser Software zählen Ihre [Technologien](technologies.md), Ihre [Dienstprogramme](utilities.md) und die [verfolgte Software](applications.md#tracked-software) Ihrer Anwendungen.

Öffnen Sie sie über **IT-Landschaft > Schwachstellen**, in der Gruppe **Sicherheit und Risiken**. Sie benötigen `infrastructure:reader` zum Ansehen und `infrastructure:member` zum Ändern eines Status. Die Anzahlen und Listen der Anwendungen erscheinen nur, wenn Sie auch Anwendungen lesen dürfen.

## Verfügbarkeit

In der Cloud werden Schwachstellen standardmäßig verfolgt. Bei einer On-Premise-Installation sind sie aus, bis Ihr Administrator sie unter [Externe Datenquellen](external-feeds.md) einschaltet; der Server muss dann die NVD (die US-amerikanische National Vulnerability Database) und die CVE.org-Liste erreichen, oder jeweils einen Spiegel. Derselbe Schalter liest auch drei Quellen zur Ausnutzung, oder jeweils einen Spiegel: den Katalog der CISA, die europäische Schwachstellendatenbank der ENISA und die täglichen EPSS-Werte. Die von Herstellern angekündigten Korrekturen, eine öffentliche, von Kadratis signierte Datei, haben einen eigenen Schalter (siehe [Externe Datenquellen](external-feeds.md#vendor-fixes)). Solange sie aus sind, zeigt Kadratis nichts davon: keine Seite, keine Spalte in den Listen der Technologien, Assets und Anwendungen, keinen Reiter, keinen Abschnitt und kein Badge auf einem Datensatz, keine Dashboard-Kachel, keine Benachrichtigungseinstellung und keine E-Mail. Auch Kad antwortet nicht zu Schwachstellen.

## Wie Kadratis sie findet { #wie-kanap-sie-findet }

Kadratis liest alle 6 Stunden drei Quellen und vergleicht sie mit Ihren Technologien:

- **Die NVD**: die Schwachstellen, die die US-amerikanische National Vulnerability Database analysiert hat. Die NVD analysiert nicht jede Schwachstelle. Viele bleiben lange ohne Produktkennung, und manche erhalten nie eine.
- **Die CVE.org-Liste**: die Einträge, die Hersteller selbst für ihre eigenen Produkte schreiben. Eine Schwachstelle, die ihr Hersteller veröffentlicht hat, erscheint auch dann, wenn die NVD sie nicht analysiert hat.
- **Die von Herstellern angekündigten Korrekturen (Kadratis)**: Die NVD und CVE.org sagen nicht immer, welche Version eine Schwachstelle behebt. Der Hersteller sagt es oft in seinen Versionshinweisen. Eine öffentliche, von Kadratis signierte Datei sammelt diese Korrekturen, mit der Seite und der Textstelle, die sie ankündigen. Sie deckt nur einige Produkte ab und gilt für die Technologien, die aus dem Katalog stammen. Ein fehlender Eintrag sagt nichts aus: Ihre Version kann betroffen sein oder nicht.

Die Einträge von CVE.org werden gemäß den [Nutzungsbedingungen des CVE-Programms](https://www.cve.org/Legal/TermsOfUse) verwendet.

Jede Technologie wird so verglichen:

- **Produkte**: Eine Technologie wird über ihre CPE-Produktkennungen und ihre CVE.org-Namen verglichen (siehe [Technologien](technologies.md#vulnerability-identifiers)). Die CPE-Kennungen gelten auch für die CVE.org-Einträge, die solche tragen, wie die von Red Hat. Für eine Technologie ohne beides wird nichts gesucht: Die Liste der Technologien zeigt **Ohne Kennung**. Die Betriebssysteme des Katalogs haben ebenfalls CPE-Kennungen. Red Hat Enterprise Linux erhält auch die Schwachstellen, die Red Hat unter seinen Application Streams (AppStream) führt. Außer Betrieb genommene Technologien bleiben außen vor.
- **CVE.org-Namen**: die Hersteller- und Produktnamen, so wie der Hersteller sie in seinen Einträgen schreibt, zum Beispiel Hersteller `SAP_SE` und Produkt `SAP HANA Database`. Der Vergleich ignoriert Groß- und Kleinschreibung sowie Satzzeichen und verlangt ansonsten den genauen Namen. Ein ähnlicher Name passt nicht, daher wird jede Variante eines Produkts einzeln erfasst. Bei SQL Server ist es einfacher: Der Name eines kumulativen Updates gilt für die Namen aller Updates derselben Version. Ein Name kann eine Version tragen: Er gilt dann nur für die Versionen der Technologie, deren Bezeichnung mit dieser Version beginnt, zum Beispiel `2019` für `Windows Server 2019`. Beginnt eine Bezeichnung mit mehreren davon, zählt nur die längste: `2012 R2` trägt `2012` und `2012 R2` und erhält nur den Namen von `2012 R2`.
- **Versionen**: Nur die Versionen im Einsatz zählen: installiert auf einem Server in Betrieb oder genutzt von einer Anwendung in Betrieb. Die veröffentlichten Schwachstellen der anderen Versionen erscheinen nur bei der Technologie, zur Information (siehe [Technologien](technologies.md#vulnerabilities)).
- **Versionsnummern**: Versionen werden über ihre Zahlen verglichen, Teil für Teil. `2016 SP3` zählt als 2016 und `19c` als 19. Wenn der Hersteller auch einen Build, einen Patch oder einen Hotfix nummeriert, wird diese Nummer ebenfalls verglichen: `14.1-73.56` kommt vor `14.1-73.57`. Eine Version mit weniger als drei Zahlen steht für ihren ganzen Zweig: `9.0` umfasst alle `9.0.x`. Eine Version, die Kadratis nicht vergleichen kann, etwa eine Bezeichnung ohne Zahl, gilt als betroffen.
- **Versionen in Herstellereinträgen**: Dieselben Regeln gelten für die Versionen, die ein CVE.org-Eintrag nennt. Eine Version, die Kadratis nicht mit denen des Herstellers vergleichen kann, gilt als betroffen, und ihre Spalte **Abgleich** zeigt **Zu bestätigen**. Das geschieht, wenn Ihre Version nach einem Jahr benannt ist und der Hersteller seine Komponenten nummeriert, zum Beispiel `2021` gegenüber `106`. Prüfen Sie dann im Eintrag des Herstellers, ob Ihre Version betroffen ist.
- **Nur Linux-Distributionen**: Die NVD nennt eine Schwachstelle einer Software manchmal nur für bestimmte Linux-Distributionen, ohne die betroffenen Versionen anzugeben. Der Fehler steckt dann möglicherweise nur in den Paketen dieser Distributionen. Sagt die Beschreibung der Schwachstelle das, ist ein Server, der bekanntermaßen unter einer anderen Distribution oder unter einer neueren Version als den genannten läuft, nicht betroffen. Debian und Ubuntu zählen als eine Familie, ebenso Red Hat Enterprise Linux und seine Verwandten. Andernfalls ist die Zeile **Zu bestätigen**, und der Seitenbereich nennt sie, zum Beispiel „Debian 9, 10, 11 · Ubuntu 20.04, 21.10“. Gibt eine andere Quelle die Versionen an, entscheidet diese Quelle.
- **Nur Windows**: Manche Schwachstellen einer Software gibt es nur unter Windows, zum Beispiel CVE-2022-3734 bei Redis. Sagen es sowohl die NVD als auch die Beschreibung der Schwachstelle, ist ein Server, der bekanntermaßen unter einem anderen System läuft, nicht betroffen.
- **Java und die anderen Oracle-Produkte**: Für jeden Zweig nennen die Sicherheitshinweise von Oracle nur die letzte unterstützte Version, zum Beispiel `21.0.12.1` für Java 21. Ein älteres Java desselben Zweigs gilt als betroffen, unabhängig vom Hersteller: Oracle, Eclipse Temurin, Amazon Corretto und andere. `8u402` und `1.8.0_402` werden als dieselbe Nummer gelesen. Bei den anderen Oracle-Produkten, etwa WebLogic Server oder VirtualBox, ist eine ältere Version desselben Zweigs **Zu bestätigen**: Prüfen Sie den Sicherheitshinweis von Oracle. Eine neuere Version ist nicht betroffen.
- **Betriebssysteme**: Red Hat Enterprise Linux, Debian, Oracle Linux, AlmaLinux, Rocky Linux, SUSE Linux Enterprise Server und CentOS werden über ihre Hauptversion verglichen, Ubuntu über Jahr und Monat, so wie die NVD sie veröffentlicht: `9.4` erhält die Schwachstellen von `9`, und `22.04.3 LTS` die von `22.04`. IBM AIX, IBM i und Oracle Solaris werden über ihre ersten beiden Zahlen verglichen: `7.3.2` erhält die Schwachstellen von `7.3`. Ohne [genaue Version](#exact-version) wird Windows Server nur über sein Jahr verglichen: Eine Version `2019` ist von jeder Schwachstelle von Windows Server 2019 betroffen, auch von denen, die ein Update bereits behoben hat. Mit ihr, etwa `10.0.17763.5329`, berücksichtigt Kadratis die installierten Updates. 2012 und 2012 R2 werden über ihre Bezeichnung unterschieden, ebenso 2008 und 2008 R2.
- **Unbekannte Version**: Ein Server oder eine Anwendung ohne Version ist potenziell von den Schwachstellen betroffen, die mindestens eine der auf der Technologie erfassten Versionen treffen. Hat die Technologie keine Version, zählt jede Schwachstelle des Produkts. Die Zeile zeigt in der Spalte **Version** **Nicht erfasst**.
- **Linux-Distributionen**: Eine Distribution veröffentlicht ihre Schwachstellen pro Paket. Führt das Inventar eines Servers seine Pakete auf, vergleicht Kadratis jedes mit dem, was die Distribution veröffentlicht (siehe [Linux-Pakete](#linux-packages)). Ohne diese Liste sieht Kadratis nur die Schwachstellen, die der Hersteller einer Version der Distribution zuordnet. Ob ein solcher Server betroffen ist, prüfen Sie am Paket im Sicherheitstracker des Anbieters: Die Technologie führt dorthin, unter ihrer Versionstabelle (siehe [Technologien](technologies.md#versionen-aus-dem-katalog)).

Manche Schwachstellen gelten nur, wenn zwei Produkte zusammen laufen, zum Beispiel Tomcat unter Windows. Kadratis zeigt sie für das verwundbare Produkt allein, sodass eine Schwachstelle bei einer Installation erscheinen kann, die sie nicht betrifft. Markieren Sie sie als **Nicht betroffen**.

Die NVD und CVE.org widersprechen sich manchmal bei einer Version. Kadratis vergleicht dann, was beide zum Zweig dieser Version sagen, zum Beispiel 13.2 für die Version 13.2.9:

- **Eine Quelle zeigt, dass Ihre Version die Korrektur enthält**: Diese Quelle entscheidet, und die Zeile ist widerlegt. Ein Beispiel: Die NVD führt alle Versionen eines Produkts auf, und laut CVE.org ist der Zweig 13.2 ab 13.2.9 korrigiert. Die Zeile Ihrer 13.2.9 ist widerlegt. Eine Liste einzelner Versionen oder eine Korrektur für einen anderen Zweig reicht dafür nicht aus.
- **Die andere Quelle nennt ebenfalls Grenzen für diesen Zweig und schließt Ihre Version weiterhin ein**: Die Zeile bleibt, und ihre Spalte **Abgleich** zeigt **Quellen uneinig**. Sie zählt wie jede andere Zeile. Vergleichen Sie die beiden Angaben im [Seitenbereich](#eine-schwachstelle-prufen) und setzen Sie dann den Status.
- **Keine Quelle zeigt eine Korrektur für Ihre Version**: Eine Quelle, die sie abgleicht, genügt, damit die Zeile bleibt.
- **Ältere Schwachstellen von Windows Server und SQL Server**: Bis Anfang 2021 hat Microsoft nicht veröffentlicht, welcher Build eine Schwachstelle behebt. Die Updates sind kumulativ: Kadratis widerlegt die Schwachstelle, wenn der installierte Build den eines mindestens 12 Monate später veröffentlichten Updates erreicht, außer bei den wenigen, die eine Einstellung oder ein separates Update verlangen. Dieselbe Regel gilt, wenn nur die NVD eine Version von Windows Server nennt, ohne Build. Sie gilt auch für SQL Server 2016 bis 2022. Was zweifelhaft ist, bleibt **Zu bestätigen**: diese Ausnahmen und die Schwachstellen von 2012 und 2012 R2, die vor Oktober 2016 veröffentlicht wurden, als ihre Updates kumulativ wurden.

Die von Herstellern angekündigten Korrekturen fügen Zeilen hinzu oder präzisieren sie. Allein entfernen sie keine Zeile, die die NVD oder CVE.org behält: Sagt der Hersteller, dass Ihre Version die Korrektur enthält, und schließt eine andere Quelle sie weiterhin ein, bleibt die Zeile, und ihre Spalte **Abgleich** zeigt „Zu bestätigen: Quellen widersprechen sich“.

Ein Hersteller kündigt manchmal keine Korrektur für den Zweig Ihrer Version an, nur für neuere Zweige. Ihre Version ist dann älter als die erste Korrektur oder liegt zwischen zwei Korrekturen. Klärt es keine andere Quelle, zeigt die Zeile „Zu bestätigen: Version nicht vergleichbar“, und der Seitenbereich nennt die erste korrigierte Version oberhalb Ihrer.

Die Spalte **Quelle** der Liste zeigt, welche Quellen sie abgeglichen haben. Hat die NVD eine Schwachstelle noch nicht bewertet, zeigt Kadratis den Score und den Schweregrad aus dem Eintrag des Herstellers. Eine Schwachstelle, die CVE.org oder die NVD zurückweist, wird nicht mehr abgeglichen.

Änderungen zählen sofort. Wenn Sie eine Technologie oder eine CPE-Produktkennung hinzufügen, sucht Kadratis dieses Produkt sofort in der NVD; der Abschnitt **Schwachstellen** der Technologie zeigt „Suche nach Schwachstellen läuft…“, bis die Suche endet. Wenn die Suche nicht abgeschlossen werden konnte oder nichts gesucht wurde, nennt der Abschnitt den Grund. Wenn sich ein CVE.org-Name, eine Version, ein Server oder eine Anwendung einer Technologie ändert, gleicht Kadratis die Technologie erneut ab, sobald die Änderung gespeichert ist. **Aktualisieren** im Abschnitt **Schwachstellen** der Technologie tut dasselbe von Hand.

### Linux-Pakete { #linux-packages }

Eine Distribution korrigiert ihre Pakete, ohne die Nummer des Herstellers zu ändern: `openssl 3.0.13-0ubuntu3.18` enthält Korrekturen, die OpenSSL 3.0.13 nicht hat. Wenn ein [Inventar](inventory-import.md) die Pakete eines Servers aufführt, vergleicht Kadratis jede Version mit den Hinweisen der Distribution selbst. Eine Schwachstelle, die das installierte Paket bereits behebt, zählt nicht. Ein Administrator kann diese Quelle auf der Seite [Externe Datenquellen](external-feeds.md#linux-packages) ausschalten: Die Pakete werden dann nicht mehr untersucht, und der Datensatz des Servers oder der Anwendung sagt es.

- **Gelesene Distributionen**: Ubuntu 18.04 bis 26.04 (Versionen mit Langzeitsupport), Debian 11 bis 13, Red Hat Enterprise Linux und AlmaLinux 8 bis 10, SUSE Linux Enterprise Server (und SLES for SAP) 15 SP6 und SP7, Alpine Linux 3.18 bis 3.25. Bei einer anderen Distribution werden die Pakete nicht untersucht, und der Datensatz des Servers oder der Anwendung sagt es. Für eine Version nach ihrem Supportende veröffentlicht eine Distribution wenig oder nichts: Eine niedrige Zahl bedeutet dort nicht, dass der Server sicher ist.
- **SUSE Linux Enterprise Server 16**: nicht untersucht. Die öffentlichen Hinweise, die Kadratis liest (OSV.dev), enthalten nicht jedes Update, das SUSE dafür veröffentlicht, und ein Server würde fälschlich als aktuell gelten. Sein Datensatz nennt diesen Grund.
- **Was dadurch ersetzt wird**: Auf einem Server, dessen Pakete untersucht werden, treten sie an die Stelle der Schwachstellen seines Betriebssystems und der Technologien, die die Distribution installiert hat. Eine auf beiden Wegen gefundene Schwachstelle zählt einmal. Für einen Server ohne vollständige Paketliste gilt weiterhin der oben beschriebene Vergleich.
- **Kernel**: Nur der laufende Kernel wird untersucht, ohne die älteren, die noch installiert sind. Sagt das Inventar nicht, welcher läuft, wird der neueste installierte untersucht, und seine Schwachstellen sind **zu bestätigen**. Wird der Kernel nicht untersucht, nennt der Datensatz den Grund. Zum Beispiel führt das Inventar sein Paket nicht auf, oder seine Hinweise sind noch zu lesen. Der Schweregrad seiner Schwachstellen kommt meist von der NVD. Kadratis liest die NVD für den Kernel, sobald ein Server einen untersuchten Kernel hat. Nach einem ersten Inventar kommt der Schweregrad mit dem nächsten Lesen, innerhalb von 6 Stunden.
- **Neuere Kernel von Ubuntu**: Ubuntu ersetzt seine neueren Kernel (HWE, AWS, Azure und so weiter) Serie um Serie und korrigiert die vorherige nicht mehr. Die Schwachstellen einer ersetzten Serie verlangen dann die neueste Serie derselben Art: `7.0.0-56.56~24.04.1` für einen Kernel `6.14` auf Ubuntu 24.04. Der Kernel, mit dem Ubuntu die Version ausgeliefert hat (`6.8` bei 24.04), behält seine eigenen Korrekturen.
- **Neustart**: Wenn der korrigierte Kernel oder ein neuerer bereits installiert ist und noch nicht läuft, zeigt die Zeile **Neu starten**.
- **Ubuntu Pro**: Einige Korrekturen werden nur für Ubuntu-Pro-Abonnenten veröffentlicht. Sie werden getrennt gezählt, mit der Version, die sie bringt.
- **SUSE LTSS**: Sobald der allgemeine Support eines Service Packs endet (Dezember 2025 für 15 SP6), korrigiert SUSE es nur noch für Abonnenten des Long Term Service Pack Support (LTSS). Diese Korrekturen werden auf dieselbe Weise getrennt gezählt. SLES for SAP erhält sie weiterhin, daher zählen sie dort wie jedes andere Update.
- **SUSE service packs**: Die Module eines Service Packs werden zusammen gelesen. Ein Paket, das von einem älteren Service Pack übrig ist, wird mit den Korrekturen dieses Service Packs verglichen. Die Client-Tools von SUSE Manager und SUSE Multi-Linux Manager, etwa `venv-salt-minion`, werden für jedes Service Pack gelesen. Was ein Live Patch am laufenden Kernel behebt, zählt nicht mehr.
- **Was bei SUSE fehlt**: Einige Korrekturen kommen in Updates, die OSV.dev nicht hat. Ein Paket, dem nur eine davon fehlt, meist ein von einem älteren Service Pack übriges Paket, erhält keine Zeile. Führen Sie `zypper list-updates` auf dem Server aus, um sicher zu sein, dass nichts fehlt. Umgekehrt nennt SUSE eine Schwachstelle manchmal in einem späteren Update desselben Pakets erneut. Kadratis verlangt dann die spätere Version, wie es die Listen von SUSE meist auch tun, selbst wenn ein früheres Update sie bereits behoben hatte.
- **Ohne veröffentlichte Korrektur oder noch nicht bewertet**: Die bekannten Schwachstellen, für die die Distribution keine Korrektur veröffentlicht hat, stehen als Zahl auf dem Datensatz des Servers. Darin enthalten sind die, die die Distribution noch nicht bewertet hat. Für sie gibt es nichts zu installieren. Red Hat, AlmaLinux, SUSE, Alpine und Debian 11 veröffentlichen nur die Schwachstellen, die sie behoben haben, daher ist diese Zahl dort nicht bekannt. Bei AlmaLinux kann die Zahl unter **Behebt** etwas niedrig sein, da seine Hinweise weniger Schwachstellen nennen als die von Red Hat. Die Zielversionen stimmen. Bei Alpine fehlen in den Hinweisen, die Kadratis liest, 0,2 % bis 0,6 % der Korrekturen, die die Distribution selbst aufführt.
- **Nicht erkannt**: Ein Paket aus einem anderen Repository, etwa SUSE Package Hub oder openSUSE, oder ein selbst gebautes, wird nicht untersucht. Der Datensatz des Servers nennt die Anzahl und die Namen. Bei SUSE gilt dasselbe für ein Paket, das älter ist als eine Korrektur, die SUSE nur für ein Produkt veröffentlicht hat, das Kadratis nicht liest, etwa ein von SUSE Linux Enterprise Server 12 übriges Paket.
- **Zu bestätigen**: Kadratis entscheidet nicht, wenn das Inventar einen Zweifel lässt, zum Beispiel wenn Red Hat die Software in mehreren Modulen veröffentlicht oder sie nur für seinen erweiterten Support korrigiert hat. Bewegen Sie den Mauszeiger über die Zahl, um den Grund zu lesen. Wenn auch keine Zielversion bekannt ist, zeigt die Zeile **Zu bestätigen** anstelle der Version.

### Container { #containers }

Die Container einer Anwendung werden auf dieselbe Weise untersucht, anhand der Liste ihrer Komponenten. Auf dem Reiter **Schwachstellen** der Anwendung, unter **Container**, nimmt **CycloneDX-Datei hinzufügen** die Datei eines oder mehrerer Images im Format CycloneDX (JSON) an. Die meisten Image-Scanner erzeugen sie, zum Beispiel:

```bash
syft nginx:1.27-alpine -o cyclonedx-json=nginx.cdx.json
trivy image --format cyclonedx --output nginx.cdx.json nginx:1.27-alpine
```

- **Was untersucht wird**: die Pakete der Linux-Distribution des Images. Die anderen Komponenten (npm, PyPI, Maven und so weiter) werden nicht untersucht: Ihre Anzahl steht in der Zeile des Containers. Ein Image ohne die Basisbibliothek seiner Distribution, etwa eines mit einem einzigen Programm, wird nicht untersucht, und seine Zeile sagt es. Das gilt auch für ein Image, dessen Datei mehr als 20 Versionen eines Pakets nennt: So viele enthält ein Image nie, und seine Zeile zählt die ausgelassenen Versionen. Auch der Entwicklungszweig von Alpine (`edge`) wird nicht untersucht.
- **Zwei Dateien desselben Images**: Wenn die Anwendung bereits einen Container desselben Images hat, unabhängig vom Tag, nennt Kadratis den, den die Datei ersetzen würde, mit seinem Datum. Es ist der mit demselben Tag oder der, dessen Tag gleich beginnt, etwa `15` bei `15.10`. Sie wählen **Ersetzen** oder **Beide behalten**. Wenn die Tags nichts gemeinsam haben, etwa `15` und `16`, ist **Beide behalten** die vorgeschlagene Antwort. Schwachstellen, die das neue Image behoben hat, verschwinden von der Anwendung, sobald es untersucht ist.
- **Jeden Tag**: Kadratis behält die Liste der Pakete und vergleicht sie mit den neuen Hinweisen, ohne eine weitere Datei. Die Datei selbst wird nicht aufbewahrt.
- **Wo sie zählen**: auf der Anwendung, einmal, auch wenn einer ihrer Server dieselbe Schwachstelle hat. Unter **Zu aktualisieren** nennt ein Paket die Anwendungen, deren Container es enthalten.
- **Grenzen**: 20 MB und 50.000 Komponenten pro Datei, 200 Container pro Anwendung. SPDX-Dateien und das XML-Format werden abgelehnt.

### Quellen der Pakete

Der Vergleich läuft auf Ihrem Kadratis-Server: Er lädt herunter, was die Distributionen veröffentlichen, und die Liste Ihrer Pakete wird nirgendwohin gesendet. Zu den Schwachstellen der Pakete versendet Kadratis keine E-Mail.

Quellen: Sicherheitshinweise von Ubuntu, Canonical, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Sicherheitstracker von Debian und Sicherheitshinweise von Red Hat, über [OSV.dev](https://osv.dev), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Errata von AlmaLinux, MIT-Lizenz. Sicherheitsupdates von SUSE, über OSV.dev, CC BY 4.0. Sicherheitstracker von Alpine, über OSV.dev, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Kadratis behält für jedes Paket die Versionen, die die einzelnen Schwachstellen beheben.

### Genaue Version { #exact-version }

Ein Server oder eine Anwendung kann die genaue installierte Version tragen, zum Beispiel 13.2.9 bei Version 13.2 (siehe [Technologien](technologies.md#exact-version)). Kadratis vergleicht dann diese Nummer:

- **Behobene Schwachstellen**: Eine in 13.2.9 behobene Schwachstelle zählt nicht mehr für den Server mit 13.2.9. Sie zählt weiter für einen Server mit 13.2.1 und für einen Server mit 13.2 ohne genaue Version.
- **Die Zeile**: Sie bleibt, solange ein Server oder eine Anwendung betroffen ist. Ihre Zähler, ihre Filter und ihr Seitenbereich lassen die anderen weg. Ist kein Server und keine Anwendung mehr betroffen, zeigt die Zeile **Widerlegt** oder **Trifft nicht mehr zu**.
- **Unklare Fälle**: Die NVD benennt die Updates einer Version manchmal anders, etwa Update 3c von ESXi 8.0. Zeigt keine Quelle eine Korrektur für Ihre Nummer, bleibt die Zeile und zeigt „Zu bestätigen: Version nicht vergleichbar“.
- **Andere Schreibweisen einer Nummer**: Ein Inventar liest Python unter Windows als `3.12.3150.0`, was Kadratis als 3.12.3 vergleicht. Ein Windows-Build kann als `20348.6019` eingegeben werden: Kadratis vergleicht ihn als `10.0.20348.6019`.
- **Linux-Distributionen, IBM AIX, IBM i und Oracle Solaris**: Eine genaue Version ändert hier nichts, denn ihre Hersteller liefern Korrekturen, ohne diese Nummer zu ändern.

### Genaue Nummer unbekannt { #exact-number-unknown }

Hinter einer Version wie 23.4 können mehrere genaue Nummern stehen. Wenn eine Schwachstelle in 23.4.88 behoben ist und ein Server nur 23.4 angibt, ist die Korrektur vielleicht schon vorhanden. Die Zeile zeigt dann **Genaue Nummer unbekannt** in der Spalte **Abgleich**. Ein Fragezeichen neben der Version nennt die Server und Anwendungen, die zu prüfen sind.

- **Was zu tun ist**: Tragen Sie die genaue Nummer beim Server oder bei der Anwendung ein. Kadratis weiß dann, ob die Schwachstelle noch zutrifft.
- **Bis dahin**: Die Zeile bleibt offen und wird gezählt.
- **Auf den Datensätzen**: Ein Fragezeichen neben der Version sagt, wie viele Schwachstellen vielleicht schon behoben sind. Klicken Sie auf die Version, um dorthin zu gelangen, wo Sie ihre Nummer eintragen.
- **Unter Zu aktualisieren**: Ein Fragezeichen folgt auf **Installiert**. Klicken Sie auf die Zeile, dann im Seitenbereich auf **Nummer eintragen**.
- **Zwei Datensätze derselben Version mit verschiedenen Zahlen**: Oft hat der eine seine genaue Nummer und der andere nicht.

Das Zeichen erscheint nicht, wenn keine Version erfasst ist, wenn die Korrektur in einem anderen Zweig liegt, und auch nicht für Linux-Distributionen, IBM AIX, IBM i und Oracle Solaris.

## Warnungen

Jede Technologie und jede Version ist in den Warnungen zu Schwachstellen oder außerhalb davon. Sie wählen das bei der Technologie, in ihrer Versionstabelle: Der Schalter **In Schwachstellenwarnungen aufnehmen** stellt die Technologie ein, und die Spalte **Warnungen** enthält einen Schalter pro Version. Siehe [Warnungen zu Schwachstellen](technologies.md#warnungen-zu-schwachstellen). Eine Version folgt der Einstellung ihrer Technologie, außer sie hat eine eigene. Ein Server oder eine Anwendung ohne Version folgt der Technologie. Ein [Dienstprogramm](utilities.md#alerts) hat dieselben Schalter in seinem Datensatz. Eine Anwendung hat einen einzigen Schalter, für ihre [verfolgte Software](applications.md#tracked-software).

Drei Arten von Software sind standardmäßig außerhalb der Warnungen:

- **Betriebssysteme**: Ohne die genaue Version eines Servers würde ein Betriebssystem sehr viele Schwachstellen melden. Die [Server, deren genaue Version bekannt ist](#known-servers), können trotzdem zählen. Die CVE.org-Liste fügt viele weitere hinzu: Die Hersteller von Betriebssystemen führen die ganze Version als betroffen.
- **Von einem Anbieter betriebene Cloud-Dienste**: eine Technologie in der Public Cloud oder als SaaS, oder ein Katalogeintrag, den der Anbieter betreibt. Der Anbieter patcht einen Online-Dienst, daher verlangen seine Schwachstellen keine Maßnahme von Ihnen. Eine Technologie in einer Private Cloud bleibt in den Warnungen.
- **Dienstprogramme**: Gängige Werkzeuge haben viele Schwachstellen, die selten dringend sind. Ein Administrator kann alle Dienstprogramme in den [Einstellungen der IT-Landschaft](it-ops-settings.md#vulnerabilities) aufnehmen.

Sie können sie in ihrem Datensatz wieder aufnehmen. Um eine einzelne Version eines Betriebssystems zu verfolgen, etwa die Ihrer am stärksten exponierten Server, schalten Sie zuerst den Schalter der Technologie aus und dann den dieser Version in der Spalte **Warnungen** ein. Die anderen Versionen bleiben außerhalb der Warnungen.

Bei SUSE Linux Enterprise Server schaltet der Schalter einer Basisversion auch die Schalter ihrer Service Packs auf dieselbe Weise, und ein Service Pack kann danach einzeln geändert werden.

Eine Version außerhalb der Warnungen wird weiter mit den Schwachstellen abgeglichen. Sie bleibt im Abschnitt **Schwachstellen** der Technologie, und ihre Zeilen bleiben auf dieser Seite über den Filter **Warnungen**. Überall sonst fehlen sie:

- Diese Seite zeigt standardmäßig nur die Zeilen in den Warnungen.
- Die E-Mails melden nur die Zeilen in den Warnungen.
- Die Spalten **Zu prüfende Schwachstellen** der Listen der Technologien, Assets und Anwendungen zählen nur die Zeilen in den Warnungen, ebenso die Datensätze, die Badges und die Dashboard-Kachel.

### Server, deren genaue Version bekannt ist { #known-servers }

Standardmäßig zählen die Schwachstellen eines Betriebssystems für die Server, deren genaue Version bekannt ist, und nur für diese. Für sie gehen auch E-Mails hinaus:

- **Welche Nummern**: Die genaue Version muss vollständig genug sein, um die installierten Korrekturen zu erkennen, und sich mit den Angaben der Quellen vergleichen lassen. Das ist bei Windows Server mit vier Zahlen der Fall: `10.0.17763.5329` nennt das installierte Update, während `10.0.17763` auf jedem Windows Server 2019 gleich ist. Andere Systeme brauchen drei Zahlen. Linux-Distributionen, IBM AIX, IBM i und Oracle Solaris bleiben außerhalb der Warnungen.
- **Keine E-Mail für die Vergangenheit**: Kommt ein Server in die Warnungen, erscheinen die bereits auf ihm gefundenen Schwachstellen auf dieser Seite und werden nicht gemeldet.
- **Ihre Wahl geht vor**: Ein Betriebssystem oder eine Version, die jemand ausgeschlossen hat, bleibt außerhalb der Warnungen, mit oder ohne genaue Version. Was jemand aufgenommen hat, zählt für alle seine Server.

Die Einstellung **Betriebssysteme** weitet dies auf alle Server aus, oder auf keinen. Siehe [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities).

## Was Kadratis zählt { #what-kanap-counts }

Eine Schwachstelle erreicht einen Server oder eine Anwendung nur über direkte Verknüpfungen, überall: auf dieser Seite, in den Listen, auf den Datensätzen, im Dashboard und in Kad.

- **Server**: Technologie und Version sind auf dem Server selbst erfasst. Ein außer Betrieb genommener Server wird nicht gezählt.
- **Cluster**: was auf dem Cluster selbst erfasst ist, plus was auf seinen Mitgliedern in Betrieb erfasst ist. Ein Cluster zählt die Schwachstellen seiner Mitglieder, in seiner Listenspalte, seinem Badge und seinem Datensatz. Wenn Sie diese Seite auf einen Cluster filtern, erscheinen auch die Zeilen seiner Mitglieder.
- **Anwendung**: Die Anwendung deklariert Technologie und Version, oder einer ihrer Bereitstellungsserver hat sie selbst erfasst. Eine einem Cluster zugeordnete Anwendung zählt den Cluster und seine Mitglieder in Betrieb. Eine Technologie, die zugleich deklariert und gehostet ist, zählt einmal. Eine deaktivierte Anwendung, oder eine, deren Deaktivierungsdatum vergangen ist, wird nicht gezählt. Die [verfolgte Software](applications.md#tracked-software) der Anwendung zählt ebenfalls. Die auf ihren Servern installierten Dienstprogramme und die Software, die andere Anwendungen dort verfolgen, zählen nur beim Server.

Die Zählungen pro Server und pro Anwendung, in den Listen, auf den Datensätzen, im Dashboard und in Kad, folgen denselben Regeln:

- **Welche Schwachstellen**: die noch im Status **Zu prüfen**, deren Technologie oder Version in den Warnungen ist. Jede Schwachstelle zählt einmal, auch wenn sie mehrere Versionen betrifft. Eine Schwachstelle, die die genaue Version eines Servers oder einer Anwendung nicht betrifft, zählt dort nicht.
- **Schweregrad**: der der NVD, oder der des Herstellers (CVE.org), wenn die NVD die Schwachstelle noch nicht bewertet hat. **Schwerwiegend** heißt kritisch oder hoch. **Nicht bewertet** heißt, dass keiner von beiden einen Schweregrad angegeben hat. Das ist beim Linux-Kernel häufig, vor allem bei neuen Schwachstellen. Ein Filter auf **Kritisch** oder **Hoch** lässt sie weg, und mit **Nicht bewertet** erscheinen sie wieder.
- **Außer Betrieb**: Ein außer Betrieb genommener Server oder eine deaktivierte Anwendung zählt nichts. Die Zelle bleibt leer.

Auf einem Linux-Server, dessen Pakete untersucht werden, zählen die Schwachstellen seiner Pakete mit den anderen, auf dem Server, seinen Clustern und seinen Anwendungen (siehe [Linux-Pakete](#linux-packages)). Die Pakete eines [Containers](#containers) zählen auf seiner Anwendung.

Eine virtuelle Maschine oder ein Gast zählt die Schwachstellen seines Hosts nicht. Eine Schwachstelle von VMware ESXi zählt nur auf den ESXi-Hosts. Über die Hosts zu zählen, würde eine einzige Schwachstelle eines Hypervisors auf fast alle Server und Anwendungen eines virtualisierten Bestands legen.

Die Reichweite über ein anderes Asset bleibt sichtbar, ohne gezählt zu werden: im Seitenbereich einer Schwachstelle, unter **Über ein anderes Asset**, und auf dem Datensatz eines Assets, unter einer geschlossenen Zeile **Zugrunde liegende Plattform (n)** seines Abschnitts **Schwachstellen**. Diese Zeile enthält, was nur von einem Host kommt, etwa das ESXi des Hosts, auf dem eine virtuelle Maschine läuft. Siehe [Assets](assets.md#asset-vulnerabilities).

## Die beiden Registerkarten { #tabs }

**Zu aktualisieren** sagt, womit Sie beginnen (siehe [Was zuerst aktualisieren](#to-update)). **Schwachstellen** listet die Schwachstellen einzeln auf (siehe [Die Liste](#the-list)). Die Seite öffnet sich mit **Zu aktualisieren**. Ein Link mit Filtern, etwa aus den E-Mails und den Datensätzen, öffnet **Schwachstellen**. Ihre Filter begleiten Sie von einer Registerkarte zur anderen.

### Nicht geprüft { #not-verified }

Eine Zeile über dem Raster zählt, was Kadratis nicht prüfen konnte, zum Beispiel „Nicht geprüft: 14 Software · 12 Server · 5 Geräte (7 ausgenutzte Schwachstellen möglich) · 1 Container“. Fahren Sie mit der Maus über eine Zahl, um die Gründe zu lesen. Klicken Sie darauf, um die Namen zu sehen. Jeder Name öffnet den Reiter **Schwachstellen** seines Datensatzes (bei einem Dienstprogramm die Seite selbst), wo Sie ihn ergänzen. Der Name eines Geräts öffnet dessen Reiter **Betrieb**, wo Sie die Version erfassen. Neben einem Linux-Server oder einem Container sagen einige Worte, warum er nicht untersucht wurde, zum Beispiel „kein Inventar importiert“: Fahren Sie mit der Maus darüber, um die Einzelheiten zu lesen. Die Zeile folgt den Filtern auf Server, Anwendungen und Software. Auch die Datensätze der Assets und Anwendungen zeigen sie, und die Kachel des Dashboards nennt die Zahlen. Konnte Kadratis nicht lesen, was nicht geprüft ist, zeigt die Zeile „Nicht geprüft: konnte nicht gelesen werden“, und **Erneut versuchen** startet das Lesen neu.

| Grund | Was zu tun ist |
|---|---|
| **Software ohne Kennung** | Öffnen Sie den Datensatz: Sein Reiter **Schwachstellen** schlägt [Produkte mit ähnlichem Namen](technologies.md#known-product) vor. Sie können auch die passenden [Kennungen](technologies.md#vulnerability-identifiers) ergänzen |
| **Software, deren Suche fehlgeschlagen ist** | Zunächst nichts: Kadratis versucht es beim nächsten Abruf erneut. Hält es an, siehe [Externe Datenquellen](external-feeds.md#stand-der-abrufe) |
| **Anwendungen, deren verfolgte Software noch zu wählen ist** | Name und Hersteller der Anwendung sagen, um welches Produkt es sich handelt, und niemand hat es bestätigt. Öffnen Sie die Anwendung: Ihr Reiter **Schwachstellen** schlägt das Produkt vor, und ein Klick bestätigt es (siehe [Verfolgte Software](applications.md#tracked-software)) |
| **Server ohne Betriebssystem** | Erfassen Sie das [Betriebssystem](assets.md#betriebssystem) des Servers, von Hand oder über ein [Inventar](inventory-import.md). Es zählen nur physische Server und virtuelle Maschinen in Betrieb, Cluster ausgenommen |
| **Windows-Server ohne Patchstand** | Erfassen Sie die [genaue Version](#exact-version) mit ihren vier Zahlen, etwa `10.0.20348.2000`, von Hand oder über ein [Inventar](inventory-import.md) |
| **Linux-Server, deren Pakete nicht untersucht werden** | Importieren Sie ein [Inventar](inventory-import.md), das alle Pakete des Servers auflistet und seine Distribution nennt. Der Grund neben dem Namen sagt, was fehlt: „kein Inventar importiert“, „keine Paketliste im Inventar“ oder „unvollständige Paketliste“. Bei einer Distribution, die „nicht unterstützt“ ist, gibt es nichts zu ergänzen (siehe [Linux-Pakete](#linux-packages)) |
| **Geräte ohne genaue Version** | Erfassen Sie die [genaue Version](#exact-version) ihres Systems mit mindestens drei Zahlen. Zum Beispiel die vollständige Nummer einer Firewall, deren Datensatz nur FortiOS 7.4 angibt |
| **Container, deren Pakete nicht untersucht werden** | Der Grund steht neben dem Namen. Fügen Sie eine neue [CycloneDX-Datei](#containers) hinzu, wenn die Paketliste unvollständig ist |

Die Geräte in dieser Liste haben ein anderes System als Windows Server und die Linux-Distributionen, für die es eigene Gründe gibt. IBM AIX, IBM i, Oracle Solaris, FreeBSD und OpenBSD sind nicht aufgeführt, weil ihre Versionsnummer nicht sagt, welche Korrekturen installiert sind. Die Schwachstellen dieser Geräte bleiben außerhalb der Warnungen, bis die genaue Version erfasst ist: Die Zeile sagt, wie viele ausgenutzte möglich sind. Haben mehrere Geräte dasselbe System, öffnet ein Link wie **Versionen von FortiOS erfassen** die Seite, auf der Sie alle erfassen. Diese Geräte erscheinen nur mit der ursprünglichen Einstellung für Betriebssysteme (siehe [Server, deren genaue Version bekannt ist](#known-servers)). Ein System, das jemand aus den Warnungen genommen hat, ist nicht aufgeführt.

Intern entwickelte Anwendungen und von einem Anbieter betriebene Dienste zählen dort nicht mit. Das gilt auch für Katalogprodukte, unter deren Namen nichts veröffentlicht ist, und für Anwendungen ohne verfolgte Software, deren Name das Produkt nicht eindeutig erkennen lässt. Die Schwachstellen von Active Directory zum Beispiel sind unter Windows Server veröffentlicht.

## Die Liste { #the-list }

Die Schwachstellen der Linux-Pakete stehen nicht in dieser Liste. Eine Zeile über dem Raster nennt die Gesamtzahl der CVE unter Ihren Filtern, Pakete eingeschlossen, und dann, wie viele nur in Linux-Paketen vorkommen. In dieser Zeile öffnet **Updates ansehen** sie unter **Zu aktualisieren**, eine Zeile pro Paket.

Suchen Sie eine CVE, die nur Linux-Pakete haben, sagt es die leere Liste, zum Beispiel „CVE-2025-39682 betrifft 5 Linux-Pakete.“, und **5 Updates anzeigen** öffnet sie. Suchen Sie eine Software ohne Kennung, zeigt die Liste „Kadratis kann für diese Software nichts suchen.“ und bietet einen Link, um sie zu identifizieren.

Die Liste nutzt das Standardraster: eine Zeile pro Technologie, Version und Schwachstelle. Aktiv ausgenutzte Schwachstellen kommen zuerst, danach die schwersten. Eine Schwachstelle, die drei Versionen von SQL Server betrifft, ergibt drei Zeilen, jede mit ihrem eigenen Status. Sie öffnet sich mit den Zeilen **Zu prüfen**, die in den Warnungen sind: Leeren Sie den Filter der Spalte **Status**, um die anderen Status zu sehen.

Das Informationssymbol neben dem Seitentitel zeigt, wann Kadratis jede Quelle zuletzt gelesen hat, eine pro Zeile: die NVD, die Hersteller (CVE.org), die von Herstellern angekündigten Korrekturen (Kadratis), die Ausnutzungskataloge (CISA KEV, EU KEV, EPSS und EUVD) und die Linux-Distributionen Ihrer Server. Die meisten Quellen zeigen Tag und Uhrzeit des letzten Lesens. Kadratis zeigt, wann seine Datei erstellt wurde, und EPSS den Tag seiner Scores. Eine abgeschaltete Quelle fehlt dort. Ein Warnhinweis erscheint neben dem Symbol, wenn das letzte Lesen einer Quelle fehlgeschlagen ist, wenn eine Quelle noch nie gelesen wurde oder wenn ihre Daten veraltet sind: mehr als 3 Tage ohne Lesen, EPSS-Werte, die seit mehr als 3 Tagen nicht aktualisiert wurden, mehr als 14 Tage bei einer Linux-Distribution oder eine Kadratis-Datei, die vor mehr als einem Tag erstellt wurde. Bei mehreren Warnhinweisen erscheint ihre Anzahl, und das Symbol nennt jede Quelle. Das Dashboard, [Externe Datenquellen](external-feeds.md#stand-der-abrufe) und Kad folgen derselben Regel. Ein Warnhinweis erscheint auch, wenn Kadratis die Quellen nicht mit der Software oder den Linux-Paketen Ihres Arbeitsbereichs abgleichen konnte, zum Beispiel „Der letzte Abgleich mit Ihrer Software ist fehlgeschlagen“. Die Seite zeigt dann die Ergebnisse des letzten erfolgreichen Abgleichs, und die wartenden E-Mails gehen mit dem nächsten hinaus. Das Dashboard und Kad melden es ebenfalls. Lässt sich der Zustand der Quellen nicht lesen, zeigt die Seite **Zustand der Quellen nicht verfügbar**.

**Warnungen**, **Veröffentlicht**, **Anwendungen** und **Nur ausgenutzte** stehen über dem Raster. **Warnungen** wählt die Zeilen nach ihrer Warnungseinstellung: **Eingeschlossen** (Standard), **Ausgeschlossen** oder **Alle**. Unter **Alle** sind die Zeilen außerhalb der Warnungen ausgegraut. Bei jeder Auswahl umfasst die Seite die Software, die mit Ihren Servern und Ihren Anwendungen verknüpft ist. Ist keine Zeile in den Warnungen und sind einige ausgeschlossen, bietet die leere Liste **Ausgeschlossene anzeigen** an. **Veröffentlicht** behält die Schwachstellen nach ihrem Veröffentlichungsdatum: **Alle** (Standard), **Weniger als 7 Tage**, **Weniger als 30 Tage**, **Weniger als 90 Tage**, **Weniger als ein Jahr** oder **Mehr als ein Jahr**. Der Zeitraum zählt ab heute, daher zeigt ein gespeicherter oder geteilter Link weiterhin die neuesten. **Anwendungen** behält, worauf Ihre wichtigsten Anwendungen laufen: die der höchsten Stufe der Geschäftskritikalität, die mit **Aus dem Internet erreichbar**, oder beide. Sind beide angekreuzt, bleibt eine Anwendung, auf die eines von beiden zutrifft. Die Adresse trägt `application_marks=critical,external_facing`. Der Filter wirkt auch unter **Zu aktualisieren**, umfasst die Anwendungen, die Sie lesen dürfen, und erscheint nur für Personen, die Anwendungen lesen dürfen. **Nur ausgenutzte** behält die als aktiv ausgenutzt geführten Schwachstellen. Die Adresse trägt `exploited=1`. **Filter zurücksetzen** bringt die Seite in den Zustand beim Öffnen zurück: die Zeilen **Zu prüfen**, aktiv ausgenutzte Schwachstellen zuerst, **Warnungen** auf **Eingeschlossen**, **Veröffentlicht** auf alle Daten, **Anwendungen** auf **Alle** und **Nur ausgenutzte** ausgeschaltet. Der Export und eine Statusänderung für mehrere Zeilen folgen diesen vier Einstellungen.

**Spalten**:

| Spalte | Was sie zeigt |
|---|---|
| **CVE** | Die Kennung der Schwachstelle, zum Beispiel `CVE-2024-1234` |
| **Schweregrad** | **Kritisch**, **Hoch**, **Mittel**, **Niedrig**, **Keine** oder **Nicht bewertet**. Ein Warnsymbol folgt dem Namen, wenn die CISA oder die Europäische Union die Schwachstelle führt. Sein Tooltip nennt die Kataloge und den Einsatz durch Ransomware, wenn die CISA ihn verzeichnet. Ein Informationssymbol kennzeichnet einen vom Hersteller veröffentlichten Score: Die NVD hat die Schwachstelle noch nicht bewertet |
| **Ausgenutzt** | **Ja** oder **Nein**. Standardmäßig ausgeblendet: das Symbol in **Schweregrad** zeigt denselben Sachverhalt |
| **Score** | Der CVSS-Wert. Standardmäßig ausgeblendet |
| **EPSS (%)** | Die Wahrscheinlichkeit einer Ausnutzung innerhalb der nächsten 30 Tage, als Prozentsatz in der Sprache Ihres Bildschirms. Zum Beispiel 15,3 %. Der Seitenbereich ergänzt das Perzentil |
| **Zusammenfassung** | Die Beschreibung der Schwachstelle. Standardmäßig ausgeblendet |
| **Software** | Die betroffene Software, mit ihrer Referenz. Die verfolgte Software einer Anwendung erscheint unter dem Namen der Anwendung, mit „+1“, wenn eine weitere Anwendung sie auch verfolgt |
| **Typ** | **Technologie**, **Dienstprogramm** oder **Anwendung**. Siehe [Die drei Typen](utilities.md#three-types). Standardmäßig ausgeblendet |
| **Version** | Die genaue Nummer, die das Inventar gelesen hat oder die von Hand eingegeben wurde, zum Beispiel `2.4.52-1ubuntu4.6`. Bei mehreren Nummern zeigt die Zelle die erste und die Anzahl der weiteren, `2.4.52-1ubuntu4.6 + 1`: Fahren Sie mit der Maus darüber, um sie zu lesen. Die Version des Datensatzes, etwa `2.4`, erscheint nur dort, wo keine genaue Nummer bekannt ist. Der Filter der Spalte listet die Versionen der Datensätze auf. **Nicht erfasst**, wenn ein Server oder eine Anwendung die Technologie ohne Angabe der Version nutzt: Die Zeile ist dann möglicherweise betroffen |
| **Behoben in** | Die Version, die die Schwachstelle behebt. **Zu bestätigen**, wenn die Quellen Zweifel an der Zeile lassen. **Nicht angegeben**, wenn keine Quelle eine Korrektur nennt |
| **Hersteller** | Der Hersteller der Software. Standardmäßig ausgeblendet |
| **Server** | Der erste Server in Betrieb, der diese Version selbst erfasst hat, dann die Anzahl der weiteren. Fahren Sie mit der Maus darüber, um die Namen zu lesen. Cluster und Server, die in einem anderen laufen, werden nicht gezählt. Siehe [Was Kadratis zählt](#what-kanap-counts) |
| **Anwendungen** | Die Anwendungen, die diese Version deklarieren oder auf einem Server laufen, der sie erfasst hat, die kritischsten zuerst. Die höchste Kritikalität erscheint in Orange, und eine Weltkugel kennzeichnet eine aus dem Internet erreichbare Anwendung. Anwendungen, die Sie nicht einsehen können, werden ohne Namen gezählt |
| **Quelle** | Die Quellen, die die Zeile abgeglichen haben: **NVD**, **Hersteller** (der Eintrag, den der Hersteller auf CVE.org veröffentlicht hat), **Kadratis** (die von Herstellern angekündigten Korrekturen) oder mehrere davon. Standardmäßig ausgeblendet |
| **Status** | **Zu prüfen**, **Behandelt** oder **Nicht betroffen** |
| **Notiz** | Die Notiz der Zeile. Standardmäßig ausgeblendet |
| **Veröffentlicht** | Das Veröffentlichungsdatum |
| **Abgleich** | Was an der Zeile nicht sicher ist: **Quellen uneinig**, **Zu bestätigen** (Version nicht vergleichbar), **Möglich** (keine Version erfasst) oder **Genaue Nummer unbekannt** (siehe [Genaue Nummer unbekannt](#exact-number-unknown)). Sonst ist das Feld leer, wenn die Version im veröffentlichten Bereich liegt. Eine Zeile, die nicht mehr zutrifft, ist ausgegraut und zeigt **Widerlegt**, wenn eine Quelle das entschieden hat, sonst **Trifft nicht mehr zu**, zum Beispiel wenn die Version nicht mehr im Einsatz ist. Solange eine Quelle Zweifel lässt, nennt ein Fragezeichen neben der **Version** beim Überfahren den Grund. Fahren Sie mit der Maus über den Wert, um den vollständigen Grund zu lesen, wer entschieden hat und wann. Der Filter der Spalte nennt jeden Fall vollständig, auch **Betroffen** |

**Filter**: Jede Spalte hat ihren eigenen Filter unter ihrer Überschrift. **Server** und **Anwendungen** listen die Server und Anwendungen, die eine Schwachstelle über direkte Verknüpfungen erreicht: Suchen Sie einen Eintrag nach Name oder Referenz und haken Sie einen oder mehrere an. Mehrere Werte behalten die Zeilen jedes von ihnen, und ein Filter in beiden Spalten behält die Zeilen, die beide erfüllen. Der Filter **Anwendungen** erfordert das Recht, Anwendungen zu lesen. **Schweregrad**, **Software**, **Typ**, **Version**, **Hersteller**, **Quelle**, **Abgleich**, **Status** und **Ausgenutzt** bieten Kontrollkästchen (**Version** bietet auch **Nicht erfasst**, **Ausgenutzt** bietet **Ja** und **Nein**), **Score** eine Zahl, **EPSS (%)** einen Mindestprozentsatz von 0 bis 100, **Veröffentlicht** ein Datum, **CVE** und **Zusammenfassung** einen Text. **Quelle** bietet **NVD**, **Hersteller**, **Kadratis** und **NVD und Hersteller**: Eine Zeile, die mehrere Quellen abgeglichen haben, bleibt unter jeder von ihnen, und **NVD und Hersteller** behält nur die Zeilen, die diese beiden abgeglichen haben. Zeilen, die noch **Zu prüfen** sind und nicht mehr zutreffen, erscheinen nur, wenn Sie unter **Abgleich** **Widerlegt** oder **Trifft nicht mehr zu** anhaken. Der Export und die Statusänderung in Masse folgen ihm wie den anderen Spaltenfiltern. Das Suchfeld über dem Raster durchsucht die CVE-Kennung, die Zusammenfassung und den Namen oder die vollständige Referenz der Software. Es findet auch einen Server oder ein Gerät über den Namen, den Hostnamen oder die vollständige Referenz (`AST-10`) und eine Anwendung über den Namen oder die vollständige Referenz. Die Seite zeigt dann, was sie betrifft, in beiden Registerkarten und unter [Nicht geprüft](#not-verified). Anwendungen, die Sie nicht einsehen können, werden nicht durchsucht.

**Sortieren** nach **Ausgenutzt**, **Schweregrad**, **Score**, **EPSS (%)**, **Veröffentlicht**, **CVE** oder **Software**. **Spalten auswählen** blendet Spalten ein oder aus, und das Raster merkt sich Ihre Wahl. Hatten Sie Ihre Spalten schon geändert, bleiben sie unverändert: Fügen Sie dort **Behoben in** hinzu.

**Links**: Die Seite liest ihre Filter aus ihrer Adresse, sodass Sie eine gefilterte Ansicht teilen können. Beim Neuladen der Seite und beim Zurückgehen bleiben die Filter erhalten. `?view=updates` öffnet **Zu aktualisieren** und `?view=list` öffnet **Schwachstellen**. `?unverified=software`, `servers`, `devices` oder `containers` öffnet die Namen unter [Nicht geprüft](#not-verified). `?technology=TEC-4` behält eine Technologie (`UTI-3` ein Dienstprogramm), `?kind=utility,application` einen oder mehrere Typen, `?version=none` die Zeilen ohne erfasste Version, `?state=all` alle Status, `?published=30d` die in den letzten 30 Tagen veröffentlichten Schwachstellen (`7d`, `30d`, `90d`, `1y` oder `older1y`, wie der Filter **Veröffentlicht**), `?period=30` dasselbe über den Filter der Spalte **Veröffentlicht**, `?alerts=excluded` oder `?alerts=all` die Zeilen außerhalb der Warnungen, `?exploited=1` die aktiv ausgenutzten Schwachstellen, `?match=ruled_out` die widerlegten Zeilen. Die Schaltfläche der E-Mails nutzt `digest` (siehe [E-Mail-Benachrichtigungen](#e-mail-benachrichtigungen)).

**Asset und Anwendung**: `?asset=AST-12` öffnet die Seite mit dem Filter der Spalte **Server** auf ein Asset gesetzt, `?application=APP-4` mit dem Filter der Spalte **Anwendungen** auf eine Anwendung gesetzt, über direkte Verknüpfungen (siehe [Was Kadratis zählt](#what-kanap-counts)). Die Listen der Assets und Anwendungen und ihre Datensätze öffnen die Seite so. Leeren Sie den Spaltenfilter, um die übrigen Zeilen zu sehen. Um nach einer Anwendung zu filtern, müssen Sie sie lesen dürfen.

**Im Bestand im Einsatz**: `?estate=1` behält die Schwachstellen der Software, die auf einem Asset in Betrieb installiert ist oder von einer Anwendung in Betrieb verwendet wird. Die Links der Dashboard-Kachel **Schwachstellen im Bestand** zu den kritischen CVEs öffnen die Seite damit. Eine Zeile über dem Raster zeigt **Im Bestand im Einsatz · entfernen**. **entfernen** hebt den Filter auf.

**Filter zurücksetzen** hebt auch diese Filter und den einer E-Mail auf. Der Export und die Massenänderung des Status folgen ihnen.

## Was zuerst aktualisieren { #to-update }

Ein einziges Update behebt oft Hunderte von Schwachstellen. **Zu aktualisieren** ist ein Arbeitsplan: Jede Zeile nennt eine vorhandene Version, was zu tun ist und wer betroffen ist. Beginnen Sie mit der ersten Zeile. Die Zeilen stehen in dieser Reihenfolge:

1. Zeilen mit einer aktiv ausgenutzten Schwachstelle.
2. Zeilen, die eine Anwendung der höchsten Kritikalität Ihres Arbeitsbereichs betreffen.
3. Zeilen, die eine aus dem Internet erreichbare Anwendung betreffen (**Extern zugänglich** auf ihrem Datensatz).
4. Zeilen mit den meisten ausgenutzten, dann den meisten kritischen oder hohen Schwachstellen.
5. Zeilen, deren Update am meisten behebt, dann solche auf den meisten Servern.

Jede Regel ordnet die Zeilen, die nach den vorherigen gleichauf liegen. Es gibt keinen Score. Eine Zeile ohne Korrektur folgt derselben Reihenfolge. Nur die Anwendungen, die Sie einsehen können, zählen. Zwei Personen können deshalb eine unterschiedliche Reihenfolge sehen.

Es gibt eine Zeile pro Technologie, Version und genauer installierter Nummer. Zwei Server auf 13.2.1 und 13.2.4 ergeben zwei Zeilen. Die Ansicht zählt die Schwachstellen **Zu prüfen**, die in den Warnungen sind, wie die Liste beim Öffnen. Die Summe unter dem Raster zählt die Zeilen, zum Beispiel „Gesamt: 232 Zeilen“.

| Spalte | Was sie zeigt |
|---|---|
| **Software oder Paket** | Die zu aktualisierende Software oder das zu aktualisierende [Paket](#packages-of-linux-servers). Der Filter der Spalte bietet beide an |
| **Installiert** | Die vorhandene Version, mit ihrer [genauen Nummer](#exact-version), wenn sie erfasst ist, zum Beispiel `13.2.1` oder `10.0.20348.2000 (2022)`. **Nicht erfasst**, wenn keine Version angegeben ist |
| **Zu tun** | `13.2.9`: die zu installierende Nummer, in derselben Version. **Wechsel auf 8.2.37**: eine Nummer einer anderen Version. **Nach 2.4.71**: Die Quellen nennen 2.4.71 als letzte betroffene Version, installieren Sie also eine neuere. **Paket aktualisieren**: Die Software wurde aus einem Paket installiert, mit einer Nummer wie `1.24.0-2ubuntu7` (siehe [Linux-Pakete](#was-sie-beachten-sollten)). **Neu starten**: Der korrigierte Kernel ist installiert und läuft noch nicht. Sonst der Grund, warum nichts zu installieren ist, etwa **Keine Korrektur genannt**. Der Filter bietet **Update**, **Versionswechsel**, **Neustart** und **Keine Korrektur** |
| **Ausgenutzt**, **Kritisch oder hoch** | „5 von 7“: Das Update behebt 5 der 7 zu prüfenden. Eine Zahl allein: Es behebt alle |
| **Server**, **Anwendungen** | Wie in [der Liste](#the-list) |
| **Supportende** | Das Supportende der vorhandenen Version |
| **Behebt**, **Zu bestätigen**, **Bleibt offen** | Siehe [Behoben, zu bestätigen, bleiben offen](#closed-to-confirm-left-open). Standardmäßig ausgeblendet |

Eine Zeile über dem Raster schätzt vor jeder Installation, was die Updates ändern würden, zum Beispiel „225 ausgenutzt. Mit den vorgeschlagenen Updates: 184 würden nicht mehr gemeldet · 8 blieben in einem Teil der Umgebung · 33 blieben zu bearbeiten oder zu prüfen“. Sie folgt Ihren Filtern, und jede Schwachstelle zählt dort einmal:

- **Würden nicht mehr gemeldet**: In jeder Zeile, in der sie vorkommt, behebt das unter **Zu tun** gezeigte Update sie, oder die zu installierende Version ist nicht betroffen.
- **Blieben in einem Teil der Umgebung**: Das Update behebt sie in einigen Zeilen, in anderen bleibt sie offen oder zu bestätigen.
- **Blieben zu bearbeiten oder zu prüfen**: Kein gezeigtes Update behebt sie mit Sicherheit. Hier stehen auch die Schwachstellen, die in allen ihren Zeilen zu bestätigen sind, und jene, die erst eine spätere Version beheben würde.

Klicken Sie auf eine der beiden letzten Zahlen, um **Schwachstellen** mit dem zu öffnen, was sie zählt: nur die Zeilen, die noch offen oder zu bestätigen sind. Eine Zeile über der Liste nennt diesen Filter, zum Beispiel **Blieben in einem Teil der Umgebung · entfernen**, und **entfernen** hebt ihn auf. Die Zurück-Schaltfläche Ihres Browsers führt zu den Updates zurück.

Diese Zahlen lassen aus, was nicht in den Warnungen ist, etwa standardmäßig die Dienstprogramme und die meisten Betriebssysteme. Sind darunter ausgenutzte Schwachstellen, die auch sonst nirgends in den Warnungen sind, nennt eine weitere Zeile ihre Anzahl unter Ihren Filtern, zum Beispiel „Nicht in den Warnungen: 47 ausgenutzte Schwachstellen“. Klicken Sie darauf, um sie unter **Schwachstellen** zu öffnen, mit **Warnungen** auf **Ausgeschlossen** und eingeschaltetem **Nur ausgenutzte**. Konnte diese Zahl nicht gelesen werden, zeigt die Zeile „Nicht in den Warnungen: konnte nicht gelesen werden“, und **Erneut versuchen** startet das Lesen neu.

Schwachstellen, die nur in Linux-Paketen vorkommen, stehen nicht in der Liste. Eine Zeile nennt ihre Anzahl, zum Beispiel „33 CVE insgesamt, davon 12 nur in Linux-Paketen“, und **Anzeigen** öffnet sie in einem Seitenbereich. Jede nennt, wo sie verbleibt, zum Beispiel „Verbleibt: openssl auf SRV-1 + 3“, oder was zu bestätigen ist.

### Pakete der Linux-Server { #packages-of-linux-servers }

Eine Zeile kann auch ein Paket sein, mit seiner Distribution: `openssl (Ubuntu 24.04)`, installiert in `3.0.13-0ubuntu3.4`, zu aktualisieren auf `3.0.13-0ubuntu3.18`. Sie fasst alle Server und Container zusammen, die diese Version haben. Die Zielversion ist die, die die Distribution veröffentlicht, und sie behebt alle unter **Behebt** gezählten Schwachstellen. **Bleibt offen** enthält die Schwachstellen, die nur für Abonnenten von Ubuntu Pro oder SUSE LTSS behoben sind. Hat ein Paket keine andere Korrektur, zeigt die Zeile **Nur mit Ubuntu Pro behoben** oder **Nur mit SUSE LTSS behoben**. Der Seitenbereich nennt die aus dieser Quelle installierten Pakete. Siehe [Linux-Pakete](#linux-packages).

### Wie die Version gewählt wird

Kadratis schlägt die Versionen vor, die die NVD, die Einträge oder die Ankündigungen der Hersteller als behoben nennen. Manche Quellen nennen nur die letzte betroffene Version. Bei einer Technologie aus dem Katalog schlägt Kadratis dann die neueste im selben Zweig veröffentlichte Version vor, wie endoflife.date sie angibt. Ist keine neuere bekannt, zeigt die Zeile **Nach** der betroffenen Version, zum Beispiel **Nach 2.4.71**: Klären Sie mit dem Hersteller, welche neuere Version zu installieren ist. Kadratis wählt anhand aller offenen Schwachstellen der Zeile, auch wenn ein Filter nur einen Teil davon zeigt:

- **Zuerst in der installierten Version**: die kleinste Nummer, die alle Schwachstellen behebt, für die es in dieser Version eine Korrektur gibt. Zum Beispiel von 13.2.1 auf 13.2.9.
- **Sonst in einer späteren Version**: Wenn die Quellen in der installierten Version keine Korrektur nennen, betrachtet Kadratis die späteren Versionen, die auf der Technologie erfasst sind und deren Support nicht beendet ist. Es nimmt diejenige, die am meisten behebt, und bei Gleichstand die nächstliegende. Hat keine davon eine Korrektur, kann es eine spätere Version vorschlagen, die die Quellen nennen und die auf der Technologie nicht erfasst ist. Prüfen Sie, ob diese Version noch unterstützt wird.
- **Keine Korrektur genannt**: Keine der beiden Suchen hat eine Version gefunden. Eine Korrektur kann trotzdem existieren: Fragen Sie beim Hersteller nach.
- **Version nicht erfasst**: Erfassen Sie die Version auf den Servern und Anwendungen, um einen Vorschlag zu erhalten.
- **Version zu präzisieren**: Die erfasste Version enthält keine Nummer, zum Beispiel „Cloud Premium“. Erfassen Sie die installierte Nummer. Wird die Software vom Hersteller betrieben, nehmen Sie sie aus den Warnungen.
- **Produkt zu präzisieren**: Die Technologie umfasst vCenter Server und ESXi, deren Versionsnummern nicht aufeinander folgen. Verknüpfen Sie jeden Server mit der Technologie seines Produkts.

Wenn ein Update innerhalb der installierten Version nicht alles behebt, sagt der Seitenbereich, was eine spätere Version zusätzlich bringt, zum Beispiel „11.0 (11.0.23) würde 2 weitere beheben“. Die Zeile über dem Raster zählt diese 2 nicht zu denen, die nicht mehr gemeldet würden.

### Behoben, zu bestätigen, bleiben offen { #closed-to-confirm-left-open }

- **Behoben**: Die neue Version enthält die Korrektur oder gehört nicht zu den betroffenen Versionen.
- **Zu bestätigen**: Die Quellen sagen es nicht klar. Sie widersprechen sich, oder sie geben keine Grenze an: Ein Eintrag, der alle Versionen eines Produkts als betroffen nennt, ohne die Version mit der Korrektur, bleibt hier. Diese Schwachstellen zählen nicht als behoben. Prüfen Sie den Hinweis des Herstellers. Nennt nur die Ankündigung des Herstellers die Korrektur und führt eine andere Quelle die neue Version noch auf, schlägt Kadratis diese Version vor und lässt die Schwachstelle hier. Auch die Schwachstellen, die das Update einer aus einem Linux-Paket installierten Software beheben würde, stehen hier (siehe [Linux-Pakete](#was-sie-beachten-sollten)).
- **Bleiben offen**: Eine Quelle gibt Grenzen an, und die neue Version liegt noch darin.

Ohne Zielversion beschreiben **Zu bestätigen** und **Bleibt offen** die vorhandene Version, und die Spalte **Behebt** bleibt leer.

### Der Seitenbereich und die Filter

Klicken Sie auf eine Zeile, um ihren Seitenbereich zu öffnen. Er sagt, wie viel das Update behebt, zum Beispiel „Behebt 5 von 7 Schwachstellen“, und listet dann die Server, die Anwendungen und die Schwachstellen unter **Behoben**, **Zu bestätigen** und **Bleiben offen**: jeweils die ersten 200, zuerst die ausgenutzten, dann die schwersten. Klicken Sie auf eine CVE, um ihren eigenen Seitenbereich zu öffnen.

Filtern Sie **Server** auf einen Server, um die Updates zu sehen, die er braucht, oder **Schweregrad** auf **Kritisch**, um die Zeilen mit kritischen Schwachstellen zu sehen und nur diese zu zählen. Ein Filter auf die Schwachstellen (Schweregrad, Ausnutzung, Daten, Text, Quelle) ändert die gezeigten Zeilen und ihre Zahlen. Die Zielversion bleibt gleich. Das Update einer Zeile behebt deshalb möglicherweise keine der gezeigten Schwachstellen, wenn es nur solche behebt, die der Filter ausblendet. Eine Zeile über dem Raster, **Auch gefiltert nach**, nennt die Filter, die auf dieser Registerkarte keine Spalte haben, und **entfernen** hebt sie auf. Die Filter **Status** und **Warnungen** gelten hier nicht. Einen Status ändern Sie in der Liste oder im Seitenbereich einer CVE.

**Exportieren** lädt die Zeilen, die den Filtern entsprechen, als CSV- oder Excel-Datei herunter, in derselben Reihenfolge. Die Datei ergänzt die offenen Schwachstellen jeder Zeile, die spätere Version, die mehr beheben würde, die Namen der Server und Anwendungen und bei einem Paket den Grund, warum einige Schwachstellen zu bestätigen sind.

Sobald ein Server aktualisiert ist, erfassen Sie seine neue genaue Version. Die behobenen Schwachstellen zählen dann für diesen Server nicht mehr.

### Was Sie beachten sollten

- **Schwachstellen der neuen Version**: Diejenigen, die nur in der neuen Version bekannt sind, werden nicht gezählt. Sobald das Update erfasst ist, listet die Seite sie wie bei jeder Version.
- **Linux-Pakete**: Auf einem Server, dessen Pakete untersucht werden, berücksichtigen die Zeilen die Korrekturen der Distribution bereits (siehe [Linux-Pakete](#linux-packages)). Auf einem anderen Server enthält ein Debian- oder RPM-Paket die Korrektur möglicherweise bereits unter der eigenen Nummer der Distribution, etwa `2.4.57-2+deb12u1`. Ist die installierte Nummer die eines Pakets, zeigt die Zeile **Paket aktualisieren**: Aktualisieren Sie es zuerst aus seinem Repository. Der Tooltip und der Seitenbereich nennen die Version, in der der Hersteller die Schwachstellen behoben hat, sofern sie bekannt ist. Die Schwachstellen, die sie behebt, zählen unter **Zu bestätigen**: Das Repository der Distribution hat die Korrektur vielleicht schon geliefert oder enthält sie noch nicht. Der Filter von **Zu tun** führt diese Zeilen unter **Update**. Der Sicherheits-Tracker der Distribution sagt, ob die Korrektur bereits installiert ist.
- **Software, deren Suche noch läuft**: Wenn nichts angezeigt wird und Software noch nicht vollständig durchsucht wurde, sagt die leere Ansicht, wie viele Produkte es sind. Solange eine Suche läuft, nennt die unterste Zeile beider Registerkarten die Zahl der betroffenen Softwareprodukte und sagt, ob sie die Linux-Pakete betrifft: Bis zum Ende sind die Liste und ihr Export unvollständig.

## Den Status mehrerer Zeilen ändern

Mit `infrastructure:member` kreuzen Sie die zu ändernden Zeilen an. Das Kästchen in der Überschrift wählt alle Zeilen des Filters aus, auch die noch nicht geladenen; danach können Sie einzelne abwählen. Ein Hinweis über dem Raster zeigt, wie viele Zeilen ausgewählt sind, und **Auswahl aufheben** leert sie.

**Status ändern (n)** fragt dann nach:

- Dem zu setzenden **Status**.
- Einer **Gemeinsamen Notiz**, optional. Ohne Notiz behält jede Zeile ihre eigene.

Bevor Sie bestätigen, sagt das Fenster, wie viele Zeilen die Änderung betrifft, bei wie vielen Schwachstellen. Eine Zeile, die nach dieser Zählung gefunden wird, bleibt unverändert. Über 5.000 Zeilen grenzen Sie die Filter ein oder wählen weniger Zeilen aus.

Zum Beispiel, um alle nicht erfassten Versionen von PostgreSQL als nicht betroffen zu markieren: Filtern Sie **Software** auf PostgreSQL und **Version** auf **Nicht erfasst**, kreuzen Sie das Kästchen in der Überschrift an, klicken Sie auf **Status ändern**, wählen Sie **Nicht betroffen** und schreiben Sie den Grund in die Notiz.

## Eine Schwachstelle prüfen

Ein Klick auf eine Zeile öffnet ihre Schwachstelle in einem Seitenbereich. Sein Kopf bleibt sichtbar, mit der CVE-Kennung, dem Schweregrad, dem Informationssymbol, wenn der Score vom Hersteller stammt, und dem Warnsymbol, wenn die Schwachstelle aktiv ausgenutzt wird. **Schließen** (das Kreuz) oder Esc schließt den Bereich. Der Bereich umfasst alle Technologien und Versionen, die die Schwachstelle betrifft. Sie sehen, in dieser Reihenfolge:

- **Software und Versionen**: jede betroffene Version mit ihrem **Status** und einer Notiz. Die genaue Nummer steht anstelle der Version. Gibt es mehrere, listet eine Zeile sie auf, zum Beispiel „Installiert: 2.4.58 · 2.4.52 · 2.4 (genaue Nummer unbekannt)“. Unter jeder Version die Abzeichen der Quellen, die sie abgeglichen haben, und eine Zeile, die sagt, welche Quelle entschieden hat, seit wann, und welche Version die Schwachstelle behebt, wenn die Quelle sie nennt. Zum Beispiel: „Von CVE.org widerlegt am 27. Dez. 26: behoben in 13.2.9“. **Warum diese Zeile** öffnet die Kriterien jeder Quelle im Klartext, jede Zeile beginnt mit ihrer Quelle, zum Beispiel „NVD: CPE-Kennung a:apache:tomcat: Versionen vor 9.0.99“ oder „CVE.org: Apache Software Foundation · Apache Tomcat: Versionen 9.0.0 bis 9.0.98 betroffen“. Widersprechen sich zwei Quellen, nennt die Zeile unter der Version beide. Für eine vom Hersteller angekündigte Korrektur nennt die Ansicht die korrigierte Version, zum Beispiel „Kadratis: behoben in 13.2.9“, den Link **Ankündigung des Herstellers** und die von dieser Seite zitierte Textstelle. Ist Ihre Version älter als die erste Korrektur, sagt sie es: „Kadratis: behoben ab 13.2.9. Ihre Version, 12.4.1, ist älter.“ Widersprechen sich die Quellen, ist diese Ansicht bereits geöffnet und zeigt die Angaben jeder Quelle. Fehlt eine genaue Nummer, zeigt die Version **Genaue Nummer unbekannt**: Fahren Sie mit der Maus darüber, um zu sehen, auf welchen Servern oder bei welchen Anwendungen.
- Die Beschreibung, auf drei Zeilen gekürzt (**Mehr anzeigen** zeigt den Rest), den CVSS-Vektor und die Referenzlinks (Herstellerhinweise, Patches).
- **Quellen**: der Stand der Schwachstelle bei der NVD (**analysiert**, **Analyse ausstehend**, **nicht analysiert**, **abgelehnt** oder **noch nicht diesem Produkt zugeordnet**), mit einem Link zu ihrer NVD-Seite. Hat Kadratis den Eintrag des Herstellers gelesen, nennt eine zweite Zeile, wer ihn wann veröffentlicht hat, seine letzte Aktualisierung und **Auf CVE.org ansehen**.
- **Ausnutzung**, wenn ein Katalog, ein EPSS-Wert oder eine europäische Kennung bekannt ist. Siehe [Ausnutzung](#exploitation).
- **Server**: jeder Server, der eine betroffene Version selbst erfasst hat, mit der Technologie und ihrer genauen Nummer. Wo keine Nummer bekannt ist, erscheint die Version, gefolgt von „(genaue Nummer unbekannt)“, wenn die Nummer bei der Entscheidung helfen würde. Die über ein anderes Asset erreichten Server, etwa eine virtuelle Maschine auf einem Host oder ein Cluster über seine Mitglieder, verbirgt eine Schaltfläche, zum Beispiel **Auch die 4 über ein anderes Asset erreichten Server anzeigen**. Sie erscheinen unter einer eigenen Überschrift, **Über ein anderes Asset**, mit dem Asset, über das sie erreicht werden. Sie werden nicht gezählt.
- **Anwendungen**: jede Anwendung, die eine betroffene Version nutzt, einmal pro Version oder genauer Nummer aufgeführt, mit ihren Servern (höchstens drei, dann „und 2 weitere“). Eine Anwendung, die die Technologie deklariert oder auf einem Server läuft, der sie erfasst hat, steht zuerst. Die anderen liegen hinter der gleichen Art von Schaltfläche und werden nicht gezählt.

Ist kein Server oder keine Anwendung direkt betroffen, sagt der Bereich das, und die Schaltfläche zeigt weiterhin die anderen.

Eine Version außerhalb der Warnungen ist ausgegraut, mit ihren Servern und Anwendungen. Ist nur ein Teil davon in den Warnungen, nennt eine Zeile über der Liste die Anzahl, zum Beispiel „3 Server, davon 1 in den Warnungen“.

Legen Sie den Status jeder Version fest:

| Status | Bedeutung |
|---|---|
| **Zu prüfen** | Niemand hat sie bisher angesehen |
| **Behandelt** | Die Version ist gepatcht, oder ein Workaround ist eingerichtet |
| **Nicht betroffen** | Die Schwachstelle gilt nicht für Ihre Installation |

Ist die Version auf Servern installiert, sagt eine Zeile unter dem Status, wofür er gilt, zum Beispiel „Gilt für die 2 Server mit 13.2“. Die Notiz hält fest, wie, zum Beispiel „am 12. März gepatcht, Change CHG-123“. Sie wird gespeichert, wenn Sie das Feld verlassen. Das Audit-Log hält fest, wer einen Status geändert hat und wann. Sie können auch [Kad](#den-assistenten-fragen) bitten, einen Status zu ändern.

Kadratis ändert einen Status, den Sie gewählt haben, nur in einem Fall. Eine Zeile **Behandelt** geht auf **Zu prüfen** zurück, wenn nach Ihrer Entscheidung eine neue genaue Version betroffen ist: Sie haben zum Beispiel alle Server auf 13.2.9 gebracht, dann kommt ein Server mit 13.2.1 hinzu. Der Seitenbereich sagt, wann und für welche Version, der Verlauf hält die Änderung fest, die IT-Verantwortlichen erhalten eine E-Mail zu dieser Version, und Ihre Notiz bleibt. Bringt ein [Inventarimport](inventory-import.md) diese Version mit, geht die Zeile ohne E-Mail auf **Zu prüfen** zurück. Eine Quelle, die ihre Daten ändert, ohne dass eine neue Version betroffen ist, oder ein vorhandener Server, der die Version wechselt, lässt die Zeile, wie sie ist. Eine Zeile **Nicht betroffen** ändert sich nie.

Wenn eine Version nicht mehr zutrifft (Sie haben sie aktualisiert, die Technologie wurde außer Betrieb genommen, eine Quelle hat ihre Daten geändert oder widerlegt, dass die Version betroffen ist), zählt ihre Zeile nirgends mehr:

- **Noch Zu prüfen, nie per E-Mail gemeldet und ohne Notiz**: Die Zeile verschwindet.
- **Noch Zu prüfen, bereits per E-Mail gemeldet oder mit Notiz**: Die Zeile bleibt, ausgegraut, damit Sie nachlesen können, was aus ihr geworden ist. Die Liste zeigt sie, wenn Sie im Filter der Spalte **Abgleich** **Widerlegt** oder **Trifft nicht mehr zu** anhaken. Der Seitenbereich nennt den Grund.
- **Bereits geprüft**: Die Zeile bleibt, ausgegraut, mit ihrem Status.

Eine Zeile, die geblieben ist, kehrt unverändert zurück, wenn die Version wieder zutrifft.

## Ausnutzung { #exploitation }

Eine Schwachstelle ist **aktiv ausgenutzt**, wenn der Katalog der CISA (Vereinigte Staaten) oder der Katalog der Europäischen Union sie führt, oder beide. Ein Warnsymbol steht neben dem Schweregrad, in der Liste und im Seitenbereich. Sein Tooltip nennt die Kataloge, die die Schwachstelle führen. Wenn die CISA einen Einsatz in Ransomware-Kampagnen verzeichnet, sagt der Tooltip das.

**EPSS** ist die Wahrscheinlichkeit, dass die Schwachstelle innerhalb der nächsten 30 Tage ausgenutzt wird. [FIRST](https://www.first.org/epss) berechnet sie jeden Tag. Die Spalte **EPSS (%)** zeigt sie als Prozentsatz. Der Seitenbereich ergänzt das Perzentil dieses Tages, wenn FIRST eines veröffentlicht, und den Tag des Werts. Der Bereich nennt das Verfahren: EPSS: FIRST.

Der Seitenbereich zeigt auch die Kennung **EUVD**, wenn die europäische Zuordnung eine nennt, mit dem Link **In der europäischen Schwachstellendatenbank (ENISA) ansehen**. Die europäische Schwachstellendatenbank der ENISA ist der europäische Katalog für die Prüfung von Schwachstellen im Rahmen von NIS2. Der Bereich nennt die Quelle: ENISA, europäische Schwachstellendatenbank.

Die Liste öffnet sich mit den aktiv ausgenutzten Schwachstellen, danach den schwersten. **Nur ausgenutzte** über dem Raster behält diese Zeilen (`?exploited=1`). **Filter zurücksetzen** schaltet es aus. Der Export und eine Statusänderung für mehrere Zeilen folgen ihm.

Die E-Mail an die IT-Verantwortlichen meldet eine ausgenutzte Schwachstelle jeden Schweregrads, auf den Versionen in den Warnungen, nach denselben Regeln wie die anderen: in den letzten 30 Tagen veröffentlicht, zu einem Produkt, mit dem die Technologie bereits verglichen wurde, noch zu prüfen. Eine bereits erkannte Schwachstelle, die später in einen Katalog aufgenommen wird, wird einmal als jetzt bekannt ausgenutzt gemeldet, wenn sie in den Warnungen ist.

## Export

**Exportieren** lädt die Schwachstellen, die den Filtern entsprechen, als CSV- oder Excel-Datei herunter, eine Zeile pro Zeile des Rasters, in seiner Reihenfolge. Das Trennzeichen der CSV-Datei und der Name des Tabellenblatts folgen der Sprache Ihres Bildschirms. Die Spaltentitel und die festen Werte sind in jeder Sprache auf Englisch. In der Excel-Datei sind Scores, EPSS und Datumsangaben Werte, die Excel sortieren und filtern kann. Ihre Spalte **Match** enthält `Version in range` (auf dem Bildschirm leer), `Exact number unknown` (**Genaue Nummer unbekannt**), `To confirm: the sources disagree` (**Quellen uneinig**), `Version not comparable` (**Zu bestätigen**), `Version unknown` (**Möglich**), `Ruled out` (**Widerlegt**) oder `No longer matches` (**Trifft nicht mehr zu**). Ihre Spalte **State** enthält `To review` (**Zu prüfen**), `Handled` (**Behandelt**) oder `Not affected` (**Nicht betroffen**). Die Spalte **Source** enthält `NVD`, `CVE.org` oder `Kadratis`, durch Kommas getrennt, wenn mehrere Quellen die Zeile abgeglichen haben. Die drei letzten Spalten sind `Type`, `Software of`, das die Anwendungen nennt, die die Software verfolgen, und `Exact versions`, das die vorhandenen genauen Nummern auflistet. `not recorded elsewhere` beendet diese Liste, wenn einige Server oder Anwendungen keine haben. Ab 10.000 Schwachstellen grenzen Sie die Filter zuerst ein.

## E-Mail-Benachrichtigungen

Nach jeder Prüfung erhalten die IT-Verantwortlichen einer Technologie eine E-Mail über ihre neuen Schwachstellen, die noch zu prüfen sind, auf den Versionen in den Warnungen. Die E-Mail umfasst eine Schwachstelle ab dem Schweregrad, der in den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities) gewählt ist (standardmäßig **Hoch**), oder eine bekanntermaßen ausgenutzte Schwachstelle jeden Schweregrads:

- **Was gemeldet wird**: eine Schwachstelle, die in den letzten 30 Tagen veröffentlicht wurde, zu einem Produkt, mit dem die Technologie bereits verglichen wurde, auch die erste zu diesem Produkt gefundene, wenn sie diesen Schweregrad erreicht oder als ausgenutzt geführt ist, oder eine bekannte Schwachstelle, die gerade auf diesen Schweregrad gestiegen ist. Dasselbe gilt für eine Schwachstelle, die neu auf eine Ihrer Versionen zutrifft, weil eine Quelle ihre Daten korrigiert hat oder Kadratis sie besser vergleicht. Bei einer Zeile, die nur die von Herstellern angekündigten Korrekturen bringen, zählen die 30 Tage ab dem Tag, an dem die Korrektur in die Datei kam, und die Schwachstelle muss in den letzten 180 Tagen veröffentlicht worden sein. Eine bekanntermaßen ausgenutzte wird unabhängig von ihrem Alter gemeldet. Eine **behandelte** Schwachstelle, die wieder zu prüfen ist, folgt derselben Regel zum Schweregrad, unabhängig von ihrem Alter und nur für die neue Version. Eine zu bestätigende Schwachstelle, die in den E-Mails weggelassen wurde, wird gemeldet, wenn eine Quelle sie bestätigt.
- **Was nicht**: Was Sie gerade hinzugefügt haben, bleibt still: eine Technologie, eine CPE-Kennung, ein CVE.org-Name oder ein Server oder eine Anwendung, die Sie mit einer Technologie verknüpfen. Die Ausnahme ist eine **behandelte** Schwachstelle, die wieder zu prüfen ist, wie oben. Still bleiben auch eine außer Betrieb genommene Technologie, die wieder in Betrieb geht, der erste Vergleich einer Technologie mit der CVE.org-Liste und das erste Lesen der von Herstellern angekündigten Korrekturen. Ihre Ergebnisse warten auf dieser Seite. Ihr Arbeitsbereich kann auch die zu bestätigenden Schwachstellen weglassen, außer den bekanntermaßen ausgenutzten.
- **Wie viel**: höchstens 25 Zeilen, eine pro Technologie und Schwachstelle. Jede genannte CVE öffnet ihre Details. **Schwachstellen öffnen** öffnet diese Seite mit allen Schwachstellen der E-Mail, in jedem Status, auch denen über die 25 Zeilen hinaus. Über der Liste steht dann **In einer E-Mail gemeldet · entfernen**: **entfernen** hebt diesen Filter auf.
- **Wie oft**: Jede Person erfährt von einer Schwachstelle einer Technologie einmal pro Version. Ein Server, der auf eine andere, weiterhin betroffene Version wechselt, löst nichts aus, ebenso wenig eine genaue Version, die Sie für einen bereits gemeldeten Server eingeben. Eine Version, die bei einer Prüfung neu betroffen ist, zum Beispiel weil eine erste Korrektur unvollständig war, wird gemeldet. Eine Schwachstelle, die bei ihrer Prüfung weggelassen wurde, wird später nur gemeldet, wenn ihr Schweregrad auf den gewählten steigt, eine Quelle sie bestätigt oder bekannt wird, dass sie ausgenutzt wird. Eine widerlegte Zeile, die wieder zutrifft, wird nur dann ein zweites Mal gemeldet, wenn eine E-Mail Ihnen gesagt hatte, dass sie widerlegt ist. Ist inzwischen bekannt, dass die Schwachstelle ausgenutzt wird, sagt es eine E-Mail. Wird eine Schwachstelle widerlegt, die Ihnen gemeldet wurde, sagt es die nächste E-Mail in einer Zeile.
- **Wenn eine E-Mail nicht gesendet werden konnte**: Kadratis sendet sie bei den nächsten Prüfungen erneut, 7 Tage lang. Vorher prüft es noch einmal die Rechte und die Benachrichtigungseinstellungen der Person sowie den Status der Schwachstellen: Inzwischen geprüfte oder aus den Warnungen genommene werden weggelassen. [Externe Datenquellen](external-feeds.md#stand-der-abrufe) zeigt die wartenden E-Mails und die Ursache des letzten Fehlers.

Empfänger sind die IT-Verantwortlichen der Technologie, deren Konto aktiv ist und die die Infrastruktur lesen dürfen. Bei der verfolgten Software einer Anwendung sind es die IT-Verantwortlichen der Anwendungen in Betrieb, die sie verfolgen. Hat eine Technologie oder eine Anwendung keinen IT-Verantwortlichen mit aktivem Konto, geht die E-Mail an die Personen, die unter **Benachrichtigen, wenn niemand verantwortlich ist** in den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities) gewählt sind, wenn sie die Infrastruktur lesen dürfen. Die Zeile sagt dann „Ohne IT-Verantwortlichen“. Anfangs ist niemand gewählt, also wird niemand benachrichtigt. Für Dienstprogramme und Linux-Pakete geht keine E-Mail hinaus. Jeder erhält sie, sobald **E-Mail-Benachrichtigungen** in seinen Benachrichtigungseinstellungen eingeschaltet ist (anfangs ausgeschaltet), und kann nur diese unter **Technologie-Benachrichtigungen** abschalten. Siehe [Mein Konto](my-account.md#benachrichtigungen). Solange der E-Mail-Versand auf Ihrer Installation nicht eingerichtet ist, geht keine E-Mail hinaus.

## Wo Schwachstellen außerdem erscheinen

- **Technologieliste**: die Spalte **Zu prüfende Schwachstellen**, orange, wenn kritische oder hohe darunter sind. Siehe [Technologien](technologies.md#mit-der-liste-arbeiten).
- **Technologie-Arbeitsbereich**: der Reiter **Schwachstellen**. Siehe [Technologien](technologies.md#vulnerabilities).
- **Datensatz eines Dienstprogramms**: der Abschnitt **Schwachstellen**. Siehe [Dienstprogramme](utilities.md#record).
- **Listen der Assets und Anwendungen**: die Spalte **Zu prüfende Schwachstellen**. Siehe [Assets](assets.md#working-with-the-list) und [Anwendungen](applications.md#working-with-the-list).
- **Datensätze von Assets und Anwendungen**: der Reiter **Schwachstellen** und das Badge der schwerwiegenden Schwachstellen in der Kopfzeile. Siehe [Assets](assets.md#asset-vulnerabilities) und [Anwendungen](applications.md#application-vulnerabilities).
- **Dashboard**: die Kachel **Schwachstellen im Bestand**. Siehe [Mein Dashboard](my-dashboard.md#vulnerabilities).
- **Kad**: Der Assistent beantwortet Fragen zu Schwachstellen und ändert ihren Status. Siehe [Den Assistenten fragen](#den-assistenten-fragen).

## Den Assistenten fragen

[Kad](ai-assistant.md) liest die Schwachstellen mit denselben Rechten wie diese Seite. Es zählt die Zeilen und die eindeutigen CVE, wie die Seite, behält auf Wunsch die im Bestand eingesetzten Technologien und sagt, wann Kadratis jede Quelle zuletzt gelesen hat und welche veraltet sind. Bei einer Technologie meldet es nur nach einer erfolgreichen Suche, dass keine Schwachstelle bekannt ist, und nennt sonst den Grund. Es sagt auch, wo eine genaue Nummer fehlt und welche Schwachstellen sie klären könnte, und vergleicht zwei Datensätze derselben Version, CVE für CVE. Fragen Sie zum Beispiel: „Wie viele kritische Schwachstellen sind bei PostgreSQL zu prüfen, nach Version?“ oder „Welche ausgenutzten CVE betreffen APP-4?“

Kad antwortet auch aus der Registerkarte **Zu aktualisieren**, mit denselben Zeilen in derselben Reihenfolge. Fragen Sie zum Beispiel: „Was sollten wir zuerst aktualisieren?“ oder „Welche Updates braucht AST-12?“ Es nennt die Version, auf die Sie wechseln, was sie behebt, was zu bestätigen oder offen bleibt, und die betroffenen Server und Anwendungen.

Mit `infrastructure:member` ändert Kad auch den Status von Zeilen, und jede Änderung kommt als Vorschau, die Sie genehmigen:

- Nennen Sie eine CVE, um alle ihre Zeilen zu ändern, oder fügen Sie eine Technologie oder eine Technologie und eine Version hinzu.
- Oder beschreiben Sie die Zeilen mit den Filtern der Seite, zum Beispiel die kritischen Zeilen einer Technologie.
- Geben Sie eine Notiz an, um sie in jede Zeile zu schreiben. Ohne Notiz behält jede Zeile ihre eigene.

Eine Änderung umfasst höchstens 5.000 Zeilen, wie **Status ändern**. Die Vorschau sagt, wie viele Zeilen und CVE sich ändern und wie viele außerhalb der Warnungen liegen. Wenn Zeilen, die nicht mehr passen, auf **Zu prüfen** zurückgehen, zählt sie diese: Sie kehren nicht in die Liste zurück. Wenn Sie keine Version nennen, lässt Kad die Zeilen unverändert, die noch **Zu prüfen** sind und nicht mehr zutreffen. **Akzeptiert** ist kein Status: Kad bietet **Behandelt** mit einer Notiz wie „Risiko akzeptiert“ an, oder **Nicht betroffen**, und wartet auf Ihre Wahl. Bitten Sie Kad, eine Änderung aus der Konversation rückgängig zu machen. Es lehnt ab, wenn sich eine Zeile seitdem geändert hat.

Fragen Sie zum Beispiel: „Setze CVE-2024-3094 auf TEC-3 Version 5.6 auf nicht betroffen, das Paket ist nicht installiert“ oder „Setze die kritischen Zeilen von PostgreSQL 14 auf behandelt mit der Notiz ‚im März gepatcht‘“.

Der erneute Abgleich (**Aktualisieren**) bleibt im Abschnitt **Schwachstellen** der Technologie. Siehe [Technologien](technologies.md#vulnerabilities).

## Tipps

- **CPE-Kennungen ausfüllen**: Die meisten Technologien aus dem Katalog bringen sie mit, die Betriebssysteme eingeschlossen. Für die anderen suchen Sie das Produkt im CPE-Wörterbuch des NIST.
- **CVE.org-Namen hinzufügen**: Sie bringen Schwachstellen, die die NVD nicht analysiert hat. Viele Technologien aus dem Katalog bringen sie mit.
- **Versionen erfassen**: Ein Server oder eine Anwendung ohne Version ist potenziell von weit mehr Schwachstellen betroffen, was die tatsächliche Gefährdung verdeckt.
- **Die Notiz schreiben**: Wer die Schwachstelle als Nächstes liest, sieht, was getan wurde.
