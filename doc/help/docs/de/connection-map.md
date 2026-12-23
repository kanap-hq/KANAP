# Verbindungskarte

Die Verbindungskarte ist eine interaktive Visualisierung Ihrer Infrastruktur-Netzwerktopologie. Server, Cluster und externe Entitäten erscheinen als Knoten; die Verbindungen zwischen ihnen sind Kanten. Verwenden Sie sie, um Abhängigkeiten zu erkunden, Verbindungspfade nachzuverfolgen und Diagramme für die Architekturdokumentation oder Sicherheitsprüfungen zu exportieren.

## Wo Sie es finden

Navigieren Sie zu **IT-Landschaft > Verbindungskarte**, um die Visualisierung zu öffnen.

**Berechtigungen**: Sie benötigen mindestens `applications:reader`, um die Karte anzuzeigen.

---

## Die Visualisierung verstehen

Die Karte verwendet ein kraftgerichtetes Graph-Layout, in dem:

- **Knoten** Server, Cluster oder externe Entitäten darstellen
- **Kanten** Verbindungen zwischen Infrastrukturkomponenten darstellen
- **Farben** den Hosting-Typ (On-Premises, Cloud) oder die Knotenart anzeigen
- **Platzierung nach Rolle** (standardmäßig aktiviert) das Force-Layout beibehält, aber Knoten in Top-down-Tier-Bänder schiebt

Die Karte zeigt beim Öffnen und nach jeder Filteränderung alle Knoten auf dem Bildschirm.

### Knotentypen

| Typ | Form | Randfarbe | Beschreibung |
|------|-------|---------------|-------------|
| **Server** | Abgerundetes Rechteck | Grün (On-Prem) oder blau (Cloud) | Einzelne Infrastruktur-Instanzen (VMs, Container usw.) |
| **Cluster** | Abgerundetes Rechteck, gestrichelter Rand | Cyan | Gruppen von Servern, die als eine einzige logische Einheit fungieren |
| **Entitäten** | Pillen- / Stadionform | Orange | Logische Endpunkte (externe Systeme, SaaS-Dienste) |

Ein Cluster bringt seine Mitglieder in Betrieb mit: Jedes ist ein Server-Knoten, mit dem Cluster durch eine gestrichelte Linie verbunden. Siehe [Cluster-Visualisierung](#cluster-visualization).

---

## Filter

Alle Einstellungen befinden sich in einer einzigen Leiste über der Karte.

### Umgebung

Wählen Sie die Umgebung, die die Karte zeigt. Standardmäßig auf **Prod** eingestellt. Eine Verbindung erscheint, sobald eines ihrer Enden ein Server oder ein Cluster dieser Umgebung ist. Eine Verbindung zwischen zwei Entitäten richtet sich nach den Geräten, die sie durchläuft, und erscheint in jeder Umgebung, wenn sie keines nennt. Wählen Sie **Alle**, um alle Verbindungen anzuzeigen.

### Lebenszyklus

Kreuzen Sie die Lebenszyklus-Status der anzuzeigenden Verbindungen an (Aktiv, Geplant, Veraltet usw.). Standardmäßig auf **Aktiv** eingestellt.

### Anwendungen

Wählen Sie eine oder mehrere Anwendungen, um die Verbindungen der Server zu sehen, auf denen sie in der gewählten Umgebung laufen. Die Liste enthält die Anwendungen, die dort einen Server haben. Eine einem Cluster zugeordnete Anwendung bringt den Cluster und seine Mitglieder mit. Standardmäßig auf **Alle Anwendungen** eingestellt.

### Server

Wählen Sie Server, Cluster oder Entitäten, auf die Sie sich konzentrieren möchten, gruppiert nach Art. Sind Anwendungen gewählt, geht die Karte von deren Servern und von den hier gewählten aus. Standardmäßig auf **Alle Server** eingestellt.

Das Feld zeigt die ausgewählten Elemente als Text. Passen sie nicht hinein, endet es mit **+N**, und beim Überfahren des Felds werden alle angezeigt. Öffnen Sie das Feld und entfernen Sie das Häkchen eines Elements, um es zu entfernen.

### Tiefe

Begrenzen Sie, wie weit die Karte um die gewählten Anwendungen und Server reicht:

- **Alle**: Alle Verbindungen anzeigen (keine Begrenzung)
- **0**: Die ausgewählten Elemente, ihre Cluster, die mit ihnen verbundenen Entitäten und die Verbindungen dazwischen anzeigen
- **1-5**: Die Verbindungen im Umkreis von N Schritten um die ausgewählten Elemente anzeigen

Eine Verbindung wird immer vollständig angezeigt, mit den Geräten, die sie durchläuft, und zählt als ein Schritt. Der Weg durch eine Firewall bringt deren andere Verbindungen nicht mit: Wählen Sie die Firewall unter **Server**, um sie zu sehen.

Die Tiefe wechselt von **Alle** auf **1**, wenn Sie eine erste Anwendung oder einen ersten Server wählen. Bis dahin bleibt sie auf **Alle**.

---

## Anzeigeoptionen

### Kantenbeschriftung

Wählen Sie, was an den Verbindungen steht: **Ports** (Standard), **Referenz** oder **Name**. Zoom, Auswahl und Position der Knoten bleiben dabei erhalten. Die Exporte tragen dieselben Beschriftungen.

### Multi-Server-Verbindungen anzeigen

Schalten Sie die Sichtbarkeit von Multi-Server-Verbindungen um (Verbindungen, die mehr als zwei Server in einer Mesh-Topologie umfassen). Standardmäßig aktiviert.

### Verbindungsschichten anzeigen

Wenn aktiviert (Standard), wird jeder Leg einer mehrteiligen Verbindung als eigene Kante gerendert, sodass Sie sehen können, wie er durch Zwischenpunkte geleitet wird. Wenn deaktiviert, werden Verbindungen als einfache Quell-zu-Ziel-Kanten gerendert.

### Platzierung nach Rolle

Wenn aktiviert (Standard), behält die Karte ihr Force-Layout, fügt aber vertikale Tier-Führung hinzu:

- Bänder **Oben / Höher / Mitte / Unten / Ganz unten**
- **Server** verwenden die in den IT-Landschaft-Einstellungen konfigurierten Rollenzuweisungen
- **Entitäten** verwenden ihre konfigurierte **Graph-Tier** (Standard Oben)
- **Nicht zugewiesene Server** fallen auf Mitte zurück
- **Cluster** verwenden die ihnen zugeordneten Rollen, sonst das Tier mit der höchsten Priorität ihrer Mitglieder. Ein Mitglied übernimmt auch die Rollen seines Clusters

Verwenden Sie diesen Schalter, wenn Sie eine Topologieansicht wünschen, die wie Architektur-Tiers gelesen wird (Edge-Komponenten oben, Datenspeicher unten). Die Einstellung gilt nur für die Sitzung und wird beim Neuladen der Seite zurückgesetzt.

---

## Graph-Steuerelemente

Das Steuerpanel auf der linken Seite der Karte bietet diese Werkzeuge:

| Steuerelement | Aktion | Beschreibung |
|---------|--------|-------------|
| Pause / Wiedergabe | **Einfrieren / Auftauen** | Force-Simulation pausieren, um Knoten manuell zu positionieren |
| Fadenkreuz | **Auto-Zentrieren** | Automatisches Zentrieren beim Auswählen von Knoten umschalten (hervorgehoben, wenn aktiviert) |
| Zoom + | **Vergrößern** | Zoom-Stufe erhöhen |
| Zoom - | **Verkleinern** | Zoom-Stufe verringern |
| Raster | **Am Raster ausrichten** | Alle Knoten an einem Raster ausrichten für sauberere Layouts |
| SVG | **SVG exportieren** | Aktuelle Ansicht als Vektorbild herunterladen |
| PNG | **PNG exportieren** | Gesamte Karte als Rasterbild herunterladen |

Sie können auch mit dem Mausrad zoomen und durch Klicken und Ziehen des Hintergrunds verschieben.

---

## Mit der Karte interagieren

### Knoten auswählen

Klicken Sie auf einen Server- oder Cluster-Knoten, um seine Verbindungen hervorzuheben und ein Detail-Panel zu öffnen, das Folgendes zeigt:

- **Server-Typ**, **Server-Standort**, **Betriebssystem**, **Netzwerksegment**, **IP-Adresse**, **Cluster**
- **Zugewiesene Anwendungen**: Apps, die auf diesem Server laufen, gruppiert nach Umgebung. Enthält eine Umgebung mehrere Bereitstellungen einer App, folgt ihre [Bezeichnung](applications.md#deployments) auf den Namen der App. Bei einem Mitglied zeigt eine seinem Cluster zugeordnete App „über“ und den Namen des Clusters. Klicken Sie auf einen App-Namen, um sie zu öffnen.
- Schaltfläche **Server öffnen** oder **Cluster anzeigen**, um den Arbeitsbereich zu öffnen. **Cluster anzeigen** öffnet den Cluster auf seinem Reiter **Betrieb**, wo seine Mitglieder verwaltet werden

Das Panel listet jede IP-Adresse des Servers auf. Das Netzwerksegment ist die Netzwerkzone des Subnetzes der ersten Adresse. Bei einem Mitglied nennt **Cluster** jeden Cluster, dem es angehört, und jeder Name öffnet diesen Cluster.

Klicken Sie auf einen Entitätsknoten, um seinen Typ und seine Umgebung zu sehen.

### Kanten auswählen

Klicken Sie auf eine Verbindung, um ihren gesamten Weg hervorzuheben, von einem Ende zum anderen, durch jedes Gerät, das sie durchläuft. Das Panel zeigt:

- Die Punkte der Verbindung in ihrer Reihenfolge (zum Beispiel `PAR-FW-01 → GOU-FW-01 → PAR-SQL-CL01`)
- **Zweck**, **Protokolle**, **Typische Ports**, **Kritikalität**
- **Topologie**: Server zu Server oder Multi-Server
- Schaltfläche **Verbindung öffnen**, um den Verbindungs-Arbeitsbereich zu öffnen
- Unter **Verknüpfte Schnittstellen** sehen Sie, welche Anwendungsschnittstellen diese Verbindung nutzen. Jede Karte nennt die Schnittstelle, den Abschnitt und die Instanz. Unter der Verknüpfung einer gemeinsamen Konfiguration stehen die Instanzen, die sie nutzen. Die Karte bietet zwei Aktionen.
  - **Schnittstelle öffnen** zeigt die Schnittstelle an
  - **In der Schnittstellenkarte anzeigen** öffnet die Karte bei der Schnittstelle in der Umgebung ihrer Instanz

### Knoten ziehen

Ziehen Sie einen beliebigen Knoten, um ihn neu zu positionieren. Während die Simulation läuft, passt sich das Layout um den verschobenen Knoten an. Wenn die Simulation eingefroren ist, bewegt das Ziehen den Knoten frei, ohne andere zu beeinflussen.

---

## Deep Linking

Die Karte unterstützt URL-Parameter für die gemeinsame Nutzung bestimmter Ansichten:

| Parameter | Beschreibung | Beispiel |
|-----------|-------------|---------|
| `environment` | **Umgebung** vorab auswählen (`all` für alle) | `prod`, `qa`, `all` |
| `lifecycles` | Lebenszyklus-Filter vorab auswählen (komma-getrennt) | `active,planned` |
| `focusConnectionId` | Eine Verbindung hervorheben. Die Karte setzt den Parameter bei der Auswahl einer Verbindung. So öffnet sich die Verbindung auch beim Neuladen und über einen geteilten Link | `CONN-1` |
| `applicationIds` | Anwendungen vorab auswählen (komma-getrennt) | UUIDs |
| `rootIds` | Server/Cluster/Entitäten zur Fokussierung vorab auswählen (komma-getrennt) | UUIDs |
| `depth` | Das Tiefenlimit festlegen | `0`, `1`, `all` |

**Beispiel**: `/it/connection-map?environment=prod&rootIds=abc123&depth=1`

Wenn die Filter die Verbindung eines Links ausblenden, weist die Karte darauf hin und bietet an, sie zu öffnen.

---

## Cluster-Visualisierung { #cluster-visualization }

Cluster erscheinen als unterscheidbare Knoten mit einem gestrichelten cyanfarbenen Rand:

- Ein Cluster auf der Karte zeigt seine Mitglieder in Betrieb, mit ihm durch gestrichelte Linien verbunden, auch wenn keine Verbindung sie nennt. Eine Verbindung auf dem Cluster gilt für jedes von ihnen. Siehe [Verbindungen auf einem Cluster](connections.md#connections-on-a-cluster)
- Ab mehr als zehn Mitgliedern werden die Mitglieder, die keine Verbindung nennt, eingeklappt. Der Cluster zeigt **+N** nach seiner Umgebung, und sein Tooltip nennt die Zahl der ausgeblendeten Mitglieder. Ein in **Server** gewähltes Mitglied bleibt immer sichtbar
- Ein in **Server** gewähltes Mitglied bringt die Verbindungen seiner Cluster mit: Seine Cluster gelten ebenfalls als gewählt
- Mitglieder behalten ihre eigenen Verbindungen zusätzlich zu denen des Clusters

---

## Graph-Tiers konfigurieren

Sie können steuern, wo Knoten vertikal erscheinen, indem Sie Tiers in **IT-Landschaft > Einstellungen** bearbeiten:

- Liste **Server-Rollen**: Graph-Tier für jede Rolle festlegen (z. B. Web = Oben, DB = Unten)
- Liste **Entitäten**: Graph-Tier für jeden Entitätstyp festlegen (Entitäten standardmäßig auf Oben)

Tier-Änderungen werden beim nächsten Laden der Kartendaten wirksam.

---

## Tipps

- **Beginnen Sie mit Anwendungen**: Wählen Sie eine Anwendung unter **Anwendungen**, um ihre Verbindungen zu sehen, ohne die Namen ihrer Server zu kennen.
- **Einer Verbindung folgen**: Wählen Sie eine Verbindung aus, um ihren gesamten Weg hervorzuheben, und kopieren Sie dann die Adresse, um sie zu teilen.
- **Für Architekturdokumente exportieren**: SVG erzeugt vektorisierte Netzwerkdiagramme, die für die Dokumentation geeignet sind; PNG erzeugt ein hochauflösendes Rasterbild.
- **Schichten zur Fehlerbehebung aktivieren**: Schalten Sie **Verbindungsschichten anzeigen** ein, um genau zu sehen, wie mehrteilige Verbindungen durch Ihre Infrastruktur geleitet werden.
- **Verwenden Sie Rollen-Tiers für Architekturansichten**: Lassen Sie **Platzierung nach Rolle** eingeschaltet, wenn Sie geschichtete Architekturdiagramme präsentieren.
- **Querverweis mit der Schnittstellenkarte**: Verwenden Sie **In der Schnittstellenkarte anzeigen** im Bereich verknüpfte Schnittstellen, um zu sehen, welche Geschäftsschnittstellen von einer bestimmten Infrastrukturverbindung abhängen.
- **Vor dem Export ausrichten und einfrieren**: Frieren Sie nach dem Positionieren der Knoten das Layout ein und verwenden Sie **Am Raster ausrichten**, um die sauberste Ausgabe zu erzielen.
