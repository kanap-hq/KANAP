# Schnittstellenkarte

Die interaktive Schnittstellenkarte zeigt, wie Daten zwischen Ihren Anwendungen fließen. Sie bietet zwei Ansichten:

- **Fluss** zeigt die Flüsse, die Sie zwischen Ihren Anwendungen beschreiben, ob bereitgestellt oder nicht.
- **Instanzen** zeigt die [Instanzen](interfaces.md#instances) dieser Flüsse zwischen den tatsächlich genutzten Bereitstellungen.

Sie können allein mit den Flüssen beginnen und die Instanzen später für die Schnittstellen dokumentieren, die sie brauchen.

Wenn Sie die Karte über eine Schnittstelle öffnen, zeigt sie die Flüsse. Kann sie die Schnittstelle nicht zeichnen, nennt sie den Grund: Es gibt noch keinen vollständigen Fluss, oder die aktuellen Filter blenden sie aus. Über **Fluss** öffnen Sie dann den gleichnamigen Reiter der Schnittstelle. Aus einer Netzwerkverbindung heraus öffnet sich die Karte auf der betreffenden Instanz.

## Wo Sie es finden

Navigieren Sie zu **IT-Landschaft > Schnittstellenkarte**, um die Visualisierung zu öffnen.

**Berechtigungen**: Sie benötigen mindestens `applications:reader`, um die Karte anzuzeigen.

---

## Die Visualisierung verstehen

Beim Öffnen und bei geänderten Filterergebnissen passt die Karte den Ausschnitt so an, dass alle Anwendungen sichtbar sind. In der Ansicht Fluss zeigt jedes Rechteck eine Anwendung und die Anzahl ihrer Schnittstellen. Die Pfeile zeigen die Richtung des Datenflusses.

Wählen Sie unter **Kantenbeschriftung** zwischen **Schnittstellencode** (Standard), **Referenz** und **Name**. Fehlt der Code, erscheint die Referenz, zum Beispiel `INT-8`. Zoom und Auswahl bleiben beim Wechsel der Beschriftung erhalten.

### Fluss und Instanzen

Wählen Sie die Ansicht am Anfang der Leiste über der Karte.

**Fluss** (Standard):

- Zeigt ein Rechteck pro Anwendung und eine Kante pro Fluss, von der Quelle zum Ziel
- Zeichnet jeden vollständigen Fluss der angezeigten Schnittstellen, auch ohne dokumentierte Instanz
- Führt mit **Middleware anzeigen** jeden Fluss durch seine Middleware-Anwendungen, dargestellt als Rauten. Ein Fluss, der über eine nicht genannte Middleware läuft, trägt den Hinweis **Über Middleware** auf seiner Kante
- Am besten geeignet, um geschäftliche Datenflüsse zu verstehen und vorzustellen

**Instanzen**:

- Zeigt für jede Bereitstellung einen Knoten mit dem Namen der Anwendung und der [Bezeichnung](applications.md#deployments) der Bereitstellung. Eine Bereitstellung, die nur Daten weiterleitet, erscheint als Middleware-Knoten (Raute)
- Zeichnet für jeden in einer Instanz konfigurierten Abschnitt eine Kante zwischen seinen beiden Bereitstellungen
- Eine Kante trägt die Beschriftung der Schnittstelle und ihres Abschnitts. Nutzen mehrere Instanzen denselben Abschnitt zwischen denselben Bereitstellungen, nennt jede Kante auch ihre Instanz
- Die Kante zeigt auch an, wenn die beiden Bereitstellungen in verschiedenen Umgebungen liegen (`QA → Production`) oder wenn sie außerhalb der Umgebung ihrer Instanz verläuft
- Am besten geeignet, um zu prüfen, was in jeder Umgebung läuft, und um Störungen einzugrenzen

Die gewählten Anwendungen und die übrigen Filter bleiben beim Wechsel der Ansicht erhalten.

Die gewählte Beschriftung bleibt beim Wechsel der Ansicht sowie beim SVG- und PNG-Export erhalten.

---

## Filter

Alle Einstellungen befinden sich in einer einzigen Leiste über der Karte. **Umgebung** und **Bereitstellungen** erscheinen nur in der Ansicht Instanzen: Ein Fluss wird einmal für alle Umgebungen beschrieben.

### Umgebung

Wählen Sie die Umgebung der Schnittstelleninstanzen, die die Karte zeigt. Voreingestellt ist **Prod**. Wählen Sie **Alle**, um alle Umgebungen einzubeziehen.

### Bereitstellungen

Grenzen Sie die Instanzen danach ein, wo ihre Bereitstellungen liegen, wie in der [Schnittstellenliste](interfaces.md#working-with-the-list):

- **Mindestens eine in einer anderen Umgebung**: Instanzen mit einer Bereitstellung außerhalb ihrer Umgebung
- **Abschnitt zwischen zwei Umgebungen**: Instanzen mit einem Abschnitt, der von einer Umgebung in eine andere führt
- **Mindestens eine in Prod**, ebenso für jede andere Umgebung: Instanzen, die dort eine Bereitstellung nutzen

Dieselbe Auswahl gilt für das Seitenpanel und die verknüpften Infrastrukturverbindungen.

### Schnittstellentyp

Kreuzen Sie einen oder mehrere [Schnittstellentypen](it-ops-settings.md#interface-types) an, um nur deren Schnittstellen mit ihren Anwendungen anzuzeigen. **Nicht festgelegt** zeigt die Schnittstellen ohne Typ. Standard: **Alle Typen**.

### Lebenszyklus

Kreuzen Sie die Lebenszyklus-Status der anzuzeigenden Schnittstellen an (Aktiv, Geplant, Veraltet usw.). Standardmäßig auf **Aktiv** eingestellt.

### Unternehmen

Wählen Sie ein oder mehrere Unternehmen, um nur die Schnittstellen anzuzeigen, die einem davon dienen, mit ihren Anwendungen. In der Ansicht Fluss erscheint eine Schnittstelle, wenn sie dem Unternehmen dient, wie in der [Schnittstellenliste](interfaces.md#working-with-the-list). In der Ansicht Instanzen prüft die Karte jede Instanz: Eine Schnittstelle mit einer Instanz für Unternehmen A und einer anderen für Unternehmen B erscheint für beide, jeweils mit ihrem eigenen Weg. Ist ein Unternehmen ausgewählt, nennen die Panels der Karte die Unternehmen, denen gedient wird. Standard: **Alle Unternehmen**.

### Anwendungen

Konzentrieren Sie die Karte auf bestimmte Anwendungen oder Dienste:

1. Klicken Sie auf das Dropdown **Anwendungen**
2. Wählen Sie eine oder mehrere Optionen aus (gruppiert unter **Anwendungen** und **Infrastrukturdienste**)
3. Die Karte filtert, um nur Schnittstellen anzuzeigen, die mit Ihrer Auswahl verbunden sind

In der Ansicht Instanzen enthält die Liste die Bereitstellungen jeder Anwendung.

Wenn Sie hier mindestens eine Anwendung auswählen, wechselt der Filter **Tiefe** automatisch von **Alle** zu **1**, sodass Sie nur die unmittelbare Nachbarschaft sehen.

### Tiefe

Begrenzen Sie, wie viele Hops von den ausgewählten Anwendungen angezeigt werden sollen:

- **Alle**: Jeden verbundenen Knoten anzeigen (kein Limit)
- **1-5**: Nur Knoten innerhalb von N Hops der ausgewählten Anwendungen anzeigen

Middleware-Knoten zählen nicht als Hop. Der Tiefenzähler wird nur erhöht, wenn ein primärer Anwendungsknoten durchlaufen wird.

Dieser Filter benötigt mindestens eine Anwendung. Solange keine ausgewählt ist, bleibt der Wert auf **Alle**.

---

## Graph-Steuerelemente

Das Steuerpanel auf der linken Seite der Karte bietet diese Werkzeuge:

| Symbol | Aktion | Beschreibung |
|------|--------|-------------|
| Pause / Wiedergabe | **Einfrieren / Auftauen** | Force-Simulation pausieren, damit Sie Knoten manuell positionieren können |
| Fadenkreuz | **Auto-Zentrieren** | Automatisches Zentrieren beim Auswählen von Knoten umschalten (hervorgehoben, wenn aktiviert) |
| Zoom + | **Vergrößern** | Zoom-Stufe erhöhen |
| Zoom - | **Verkleinern** | Zoom-Stufe verringern |
| Raster | **Am Raster ausrichten** | Alle Knoten an einem Raster ausrichten für sauberere Layouts |
| SVG | **SVG exportieren** | Aktuelle Ansicht als Vektorbild herunterladen |
| PNG | **PNG exportieren** | Gesamte Karte als Rasterbild herunterladen |

Die Schaltflächen Einfrieren und Auto-Zentrieren ändern ihre Farbe, wenn sie aktiv sind, sodass Sie auf einen Blick erkennen können, ob sie ein- oder ausgeschaltet sind. Sie können auch mit dem Mausrad zoomen und durch Klicken und Ziehen des Hintergrunds verschieben.

---

## Mit der Karte interagieren

### Knoten auswählen

Klicken Sie auf einen Anwendungsknoten, um seine Verbindungen hervorzuheben und ein Detail-Panel auf der rechten Seite zu öffnen.

### Kanten auswählen

Klicken Sie auf eine Schnittstellenkante, um alle Kanten der Schnittstelle hervorzuheben und ihre Details im Seitenpanel zu sehen. Die angeklickte Kante ist dicker gezeichnet. Kanten haben einen breiteren unsichtbaren Trefferbereich, sodass Sie die Linie nicht präzise anklicken müssen.

### Knoten ziehen

Ziehen Sie einen beliebigen Knoten, um ihn manuell neu zu positionieren. Während die Simulation läuft, passt sich das Layout weiterhin um den verschobenen Knoten an. Wenn die Simulation eingefroren ist, bleibt der Knoten genau dort, wo Sie ihn platzieren.

### Auswahl löschen

Klicken Sie auf den leeren Hintergrund der Karte (oder auf **Schließen** im Seitenpanel), um das Detail-Panel zu schließen.

### Deep Linking

Die Karte unterstützt URL-Parameter für die gemeinsame Nutzung bestimmter Ansichten:

| Parameter | Beschreibung | Beispiel |
|-----------|-------------|---------|
| `view` | Ansicht wählen: `flows` (Fluss) oder `instances` (Instanzen) | `instances` |
| `middleware` | **Middleware anzeigen** in der Ansicht Fluss einschalten | `1` |
| `environment` | **Umgebung** vorab auswählen (`all` für alle) | `prod`, `dev`, `all` |
| `used_environment` | Unter **Bereitstellungen** den Wert **Mindestens eine in** für eine Umgebung vorab auswählen | `prod` |
| `outside_interface_instance_environment` | **Mindestens eine in einer anderen Umgebung** vorab auswählen | `true` |
| `cross_environment` | **Abschnitt zwischen zwei Umgebungen** vorab auswählen | `true` |
| `lifecycles` | Lebenszyklus-Filter vorab auswählen (komma-getrennt) | `active,planned` |
| `focusInterfaceId` | Eine Schnittstelle hervorheben. Die Karte setzt den Parameter bei der Auswahl einer Schnittstelle. So öffnet sich die Schnittstelle auch beim Neuladen und über einen geteilten Link | `INT-1` |
| `companies` | Unternehmen vorab auswählen (komma-getrennt) | UUIDs |
| `rootIds` | Anwendungen zur Fokussierung vorab auswählen (komma-getrennt) | UUIDs |
| `depth` | Das Tiefenlimit festlegen | `1`, `2`, `all` |

**Beispiel**: `/it/interface-map?rootIds=abc123&depth=2`

Ohne `view` öffnet eine Adresse, die auf eine Instanz, eine Bereitstellung oder eine andere Umgebung als Prod zielt, die Ansicht Instanzen. Bereits geteilte Links funktionieren weiterhin.

---

## Das Detail-Panel

Wenn Sie einen Knoten oder eine Kante auswählen, öffnet sich ein Seitenpanel auf der rechten Seite mit Details.

### Anwendungs-Panel

- **Beschreibung**: Was die Anwendung tut
- **Herausgeber**: Software-Herausgeber
- **Kritikalität**: eine Stufe der Geschäftskritikalität aus dem Katalog Ihrer Organisation, unter [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Die Standardstufen sind Kritisch, Hoch, Mittel und Niedrig
- **Server**: Server, die diese App hosten, gruppiert nach Bereitstellung, jede Gruppe mit der [Bezeichnung](applications.md#deployments) der Bereitstellung als Titel. Ein Cluster steht zuerst, mit einem Cluster-Symbol und seinen Mitgliedern darunter. Klicken Sie auf einen Servernamen, um seinen Arbeitsbereich zu öffnen.
- **Business-Verantwortliche** und **IT-Verantwortliche**: Verantwortliche Kontakte
- **Support-Informationen**: Support-Kontakte mit ihren Rollen. Klicken Sie auf einen Kontaktnamen, um zum Reiter Technisch der Anwendung zu navigieren.
- **Nachrichten**: Was die Anwendung empfängt, sendet und, bei einer Middleware, weiterleitet. Klicken Sie auf eine Nachricht, um ihre Zuordnung in einem neuen Tab zu öffnen. Ist im Filter ein Unternehmen ausgewählt, nennt das Panel auch die Unternehmen, denen gedient wird
- **Anwendung öffnen**: Öffnet den Anwendungs-Arbeitsbereich

In der Ansicht Instanzen steht jeder Knoten für eine Bereitstellung. Sein Panel zeigt nur die Server dieser Bereitstellung, ihre **Rollen** in den dargestellten Schnittstellen (Quelle, Middleware, Ziel) und den Bereich **Interne Transformationen**. Das sind Abschnitte, die bei derselben Bereitstellung beginnen und enden. Die Karte zeichnet sie nicht ein.

### Schnittstellen-Panel

In der Ansicht Fluss beschreibt das Panel die gesamte Schnittstelle. Es zeigt folgende Angaben.

- Die Quell- und die Zielanwendung, **Kritikalität**, **Route** und **Middleware**, wenn die Flüsse sie nennen
- **Nachrichten**: Die Nachrichten der Schnittstelle. Klicken Sie auf eine davon, um ihre Zuordnung in einem neuen Tab zu öffnen
- **Jobs**: Die Jobs der Schnittstelle, jeweils mit ihrem Ausführungsort. Klicken Sie auf einen davon, um sein Fenster über der Karte zu öffnen
- **Unternehmen**: Die Unternehmen, denen gedient wird, wenn im Filter ein Unternehmen ausgewählt ist
- **Schnittstelle öffnen**: Öffnet den Schnittstellen-Arbeitsbereich
- **Instanzen anzeigen**: Öffnet die Ansicht Instanzen für diese Schnittstelle, sofern sie welche hat. Läuft keine in der gewählten Umgebung, zeigt die Karte alle Umgebungen

Wählen Sie in der Ansicht Instanzen eine Kante aus, um ihre Bereitstellungen und ihre Jobs zu sehen, jeweils mit den Adressen, soweit diese vorliegen. Klicken Sie auf einen Job, um sein Fenster über der Karte zu öffnen. Das Panel nennt Schnittstelle, Instanz, Umgebung, Abschnitt und Status der Kante sowie eventuelle Abweichungen zwischen den Umgebungen. Klicken Sie auf die Schnittstelle, um die zugehörige Instanz zu öffnen. Die Nachrichten und die Netzwerkverbindungen stehen im selben Panel. Jede Verbindungskarte nennt Quelle, Ziel und Protokolle sowie die zugehörige Instanz und den Abschnitt. **Verbindung öffnen** öffnet den Arbeitsbereich der Verbindung. **In der Verbindungskarte anzeigen** öffnet die Infrastrukturtopologie mit Fokus auf der Verbindung.

Ohne Leserechte für die Infrastruktur weisen die Panels darauf hin, dass die Netzwerkverbindungen und Server nicht lesbar sind.

---

## Tipps

- **Beginnen Sie mit den Flüssen**: Die Ansicht Fluss genügt, um den Datenfluss zwischen Anwendungen zu zeigen. Dokumentieren Sie Instanzen dort, wo die technischen Einzelheiten zählen.
- **Auf bestimmte Apps konzentrieren**: Wählen Sie einige Apps im Filter Anwendungen aus und verwenden Sie Tiefe 1 oder 2, um die Nachbarschaft einer Anwendung zu erkunden, ohne die gesamte Landschaft.
- **Wechseln Sie zu den Instanzen**: Bei der Fehlerbehebung zeigt diese Ansicht die Bereitstellungen, Jobs und Netzwerkverbindungen hinter einem Fluss.
- **Für die Dokumentation exportieren**: Verwenden Sie SVG, um Vektor-Architekturdiagramme zu erstellen, oder PNG, wenn Sie ein Rasterbild benötigen.
- **Ausrichten für Klarheit**: Verwenden Sie **Am Raster ausrichten** nach dem Ziehen von Knoten in Position, um sauberere, besser ausgerichtete Layouts zu erstellen.
- **Deep Link zum Teilen**: Kopieren Sie die URL nach dem Setzen von Filtern, um bestimmte Ansichten mit Kollegen zu teilen.
- Um **zur Verbindungskarte zu wechseln**, wählen Sie unter **Infrastrukturverbindungen** die Aktion **In der Verbindungskarte anzeigen**. Sie sehen die Netzwerktopologie der ausgewählten Verbindung.
