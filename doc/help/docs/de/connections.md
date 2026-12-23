# Verbindungen

Verbindungen dokumentieren die Netzwerkpfade auf Infrastrukturebene zwischen Servern und Entitäten. Während Schnittstellen logische Datenflüsse zwischen Anwendungen beschreiben, beschreiben Verbindungen die physischen Netzwerkrouten: welche Server kommunizieren, über welche Protokolle und Ports.

## Erste Schritte

Navigieren Sie zu **IT-Landschaft > Verbindungen**, um Ihr Verbindungsverzeichnis zu sehen. So erstellen Sie eine Verbindung:

1. Klicken Sie auf **Verbindung hinzufügen**. Die Seite der Verbindung öffnet sich mit einem leeren Titel in der Kopfzeile. Titel, Topologie, Endpunkte und Protokolle sind geöffnet. Der Rest der Seite ist abgeblendet.
2. Geben Sie einen beschreibenden Namen ein.
3. Wählen Sie die **Topologie** in der Leiste unter dem Titel: **Server zu Server** oder **Multi-Server**.
4. Wählen Sie die **Endpunkte**: eine Quelle und ein Ziel für **Server zu Server** (jeweils ein Server, ein Cluster oder eine Entität) oder mindestens zwei Server für **Multi-Server**.
5. Fügen Sie unter **Protokolle** mindestens ein Netzwerkprotokoll hinzu.

Sie können sie in beliebiger Reihenfolge ausfüllen. Nichts wird gespeichert, solange Name, Endpunkte und ein Protokoll nicht angegeben sind. Sobald sie es sind, erstellt Kadratis die Verbindung mit allem, was Sie eingegeben haben, und vergibt ihre Referenz (`CONN-12`). Der Rest der Seite öffnet sich, mit den Reitern **Pfad** und **Verlauf**.

**Tipp**: Verbindungen können mit Schnittstellenabschnitten verknüpft werden, um zu zeigen, welche Infrastruktur jede Anwendungsintegration unterstützt.

### Erstellen oder abbrechen { #cancelling-a-creation }

Solange die Verbindung erstellt wird, zeigt ihre Kopfzeile **Erstellen** und **Abbrechen**. Beide bleiben, bis Sie die Verbindung verlassen. **Strg+S** wirkt wie die angezeigte Schaltfläche.

- **Erstellen** speichert die Verbindung, sobald der Entwurf vollständig ist, und lässt sie geöffnet. Fehlt noch etwas, wird nichts gespeichert: Ein leerer Titel zeigt seine Meldung, die Beschriftung jedes fehlenden Felds wird rot mit einem Warnsymbol, und der Titel oder das erste fehlende Feld erhält den Fokus
- Lehnt Kadratis die Verbindung ab, zum Beispiel mit demselben Asset auf beiden Seiten, erscheint die Meldung unter dem betroffenen Feld. Der Entwurf bleibt unverändert
- Sobald die Verbindung erstellt ist, wird **Erstellen** zu **Fertig**. **Fertig** speichert, was Sie gerade eingeben, und bringt Sie dorthin zurück, wo Sie begonnen haben
- **Abbrechen** löscht die Verbindung. Wenn Sie sie nach der Erstellung geändert haben, nennt eine Bestätigung, was gelöscht wird. Sie können Ihre eigene Erstellung auch ohne das Recht zum Löschen von Verbindungen abbrechen
- Sobald eine andere Person die Verbindung geändert hat oder ein Schnittstellenabschnitt oder ein Dokument mit ihr verknüpft ist, wird **Abbrechen** abgelehnt: Löschen Sie die Verbindung stattdessen

Verlassen Sie die Verbindung auf andere Weise (über das Menü oder den Zurück-Pfeil), bleibt sie erhalten: Sie ist vollständig.

Bevor die Verbindung erstellt ist, verlassen **Abbrechen**, der Zurück-Pfeil oder Escape im Titel die Seite, ohne zu speichern. Enthält der Entwurf mehr als seinen Namen, fragt eine Bestätigung, bevor er verworfen wird. Ein Link im Menü fragt ebenso.

---

## Arbeiten mit der Liste

Die Liste gibt Ihnen einen filterbaren Überblick über jede Verbindung in Ihrem Verzeichnis.

**Standardspalten**:
  - **Referenz**: Die Referenz der Verbindung, zum Beispiel `CONN-12` (klicken, um Arbeitsbereich zu öffnen)
  - **Name**: Verbindungsname (klicken, um Arbeitsbereich zu öffnen)
  - **Topologie**: Server zu Server oder Multi-Server
  - **Quelle** / **Ziel**: Die verbundenen Endpunkte
  - **Protokolle**: Netzwerkprotokolle, in einer Liste angekreuzt
  - **Kritikalität**: Geschäftliche Bedeutung; kann von verknüpften Schnittstellen abgeleitet sein
  - **Datenklasse**: Datensensibilitätsstufe
  - **PII**: Ob personenbezogene Daten über diese Verbindung übertragen werden
  - **Risiko**: Manuell oder Abgeleitet (zeigt die Anzahl verknüpfter Schnittstellen)
  - **Verknüpfte Schnittstellen** zeigt die Anzahl der mit der Verbindung verknüpften Schnittstellen. Ohne Leserechte für Anwendungen steht in der Zelle **Nicht lesbar**
  - **Lebenszyklus**: Aktueller Status
  - **Erstellt am**: Wann der Datensatz erstellt wurde

**Zusätzliche Spalten** (über Spaltenauswahl):
  - **Server**: Anzahl der Server in einer Multi-Server-Verbindung

**Filterung**:
  - Schnellsuche: Durchsucht Verbindungsfelder
  - Spaltenfilter: **Topologie**, **Lebenszyklus**, **Kritikalität**, **Datenklasse** und **PII** verwenden Kontrollkästchenlisten, sodass Sie mehrere Werte auf einmal wählen können. **Kritikalität** und **Datenklasse** bieten außerdem **(Leer)** für Verbindungen ohne Wert
  - **Kritikalität**, **Datenklasse** und **PII** filtern und sortieren nach dem angezeigten Wert. Bei einer abgeleiteten Verbindung ist das der Wert, der von ihren Schnittstellen übernommen wird

**Sortierung**:
  - **Kritikalität** und **Datenklasse** sortieren nach Schweregrad, in der Reihenfolge der Stufen unter [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Verbindungen ohne Wert stehen am Ende

**Aktionen**:
  - **Verbindung hinzufügen**: Eine neue Verbindung erstellen (erfordert `infrastructure:member`)
  - **Verbindung löschen**: Ausgewählte Verbindungen entfernen (erfordert `infrastructure:admin`). Die Hops jeder gelöschten Verbindung werden mit ihr gelöscht. Ihre Server, Schnittstellen und Dokumente bleiben erhalten; nur ihre Verknüpfungen mit der Verbindung werden entfernt. Um eine einzelne Verbindung zu löschen, öffnen Sie sie und verwenden Sie **Löschen** in ihrer Kopfzeile; dafür genügt `infrastructure:member` (siehe [Der Verbindungs-Arbeitsbereich](#der-verbindungs-arbeitsbereich)).

---

## Verbindungstypen { #connection-types }

### Server zu Server

Eine direkte Verbindung zwischen zwei Endpunkten. Jede Seite ist ein Server, ein Cluster oder eine Entität:

- **Quelle**: Wo der Datenverkehr beginnt
- **Ziel**: Wo der Datenverkehr endet
- Eine Seite trägt genau einen Server, Cluster oder eine Entität
- Quelle und Ziel können nicht dasselbe Asset sein

### Multi-Server

Eine Verbindung zwischen mehreren Servern, etwa eine Replikation zwischen Knoten oder ein Mesh. Wählen Sie mindestens zwei Server oder Cluster.

### Verbindungen auf einem Cluster { #connections-on-a-cluster }

Eine Quelle, ein Ziel, ein Server einer Multi-Server-Verbindung oder das Gerät eines Hops kann ein Cluster sein. Die Verbindung gilt dann für die Mitglieder des Clusters in Betrieb. Ein später hinzugefügtes Mitglied erhält sie ebenfalls. Ein aus dem Cluster entferntes Mitglied verliert sie. Ein ausgemustertes Mitglied erhält nichts, und ein ausgemusterter Cluster gibt nichts weiter.

Die Auswahlfelder kennzeichnen einen Cluster mit einem Symbol und listen seine Mitglieder unter seinem Namen.

Wenn Sie einen Server wählen, der zu einem Cluster gehört, fragt Kadratis **Mit dem Cluster verbinden?**. **Mit dem Cluster verbinden** setzt den Cluster auf die Verbindung, für alle seine Mitglieder. **Nur diesem Server** behält den Server. Kadratis fragt nicht, wenn die andere Seite bereits dieser Cluster oder eines seiner Mitglieder ist: Die Verbindung bleibt auf dem Server.

Eine Multi-Server-Liste, die einen Cluster und eines seiner Mitglieder enthält, behält nur den Cluster. Eine Meldung nennt die aus der Liste entfernten Mitglieder. Eine Liste muss mindestens zwei Server behalten.

Der Reiter [Netzwerk](assets.md#network) jedes Mitglieds listet die Verbindungen seiner Cluster, und die [Verbindungskarte](connection-map.md) zeichnet die Mitglieder eines Clusters.

---

## Der Verbindungs-Arbeitsbereich

Klicken Sie auf eine Zeile, um den Arbeitsbereich zu öffnen. Er hat drei Reiter: **Übersicht**, **Pfad** und **Verlauf** (die Änderungen an der Verbindung, siehe [Verlauf der Datensätze](record-history.md)). Der Eigenschaftenbereich rechts enthält **Lebenszyklus**, **Topologie**, **Risikomodus**, **Kritikalität**, **Datenklasse**, **Enthält PII** und **Erstellt am**. Änderungen werden automatisch gespeichert.

**Nicht mehr angebotene Werte**: Lebenszyklus, Protokolle, die Entität an jedem Ende sowie Funktion, Protokolle und Entität eines Hops bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Verbindungen und Hops, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere können ihn nicht übernehmen, weder auf dieser Seite noch über Kad. Ein neuer Hop übernimmt die Protokolle der Verbindung, die noch angeboten werden.

Mit **Löschen** (Papierkorbsymbol in der Kopfzeile) löschen Sie die Verbindung nach einer Bestätigung (`infrastructure:member`). Das Fenster zeigt, wie viele Hops mit der Verbindung gelöscht werden und von wie vielen Abschnitten und Schnittstellen sie gelöst wird. Die Schnittstellen selbst bleiben erhalten.

### Übersicht

- **Beschreibung**: Warum diese Verbindung existiert und was sie überträgt
- **Endpunkte**: Quelle und Ziel oder die Server einer Multi-Server-Verbindung. Siehe [Verbindungstypen](#connection-types)
- **Protokolle**: Ein oder mehrere Netzwerkprotokolle aus Ihren Verbindungstyp-Einstellungen, mit ihren typischen Ports
- **Risikoableitung**: Im abgeleiteten Risikomodus die Schnittstellen, aus denen das Risiko stammt, mit ihrer Kritikalität, Datenklasse und PII
- **Verknüpfte Schnittstellen** zeigt für jeden verknüpften Abschnitt die Schnittstelle, die Instanz, die Umgebung und beide Bereitstellungen. Bereitstellungen außerhalb der Instanzumgebung sind gekennzeichnet. Bei einer [gemeinsamen Konfiguration](interfaces.md#shared-configurations) sehen Sie den Namen der Halbschnittstelle und die Zahl der Nutzungen. Bearbeiten Sie die Verknüpfungen der Konfiguration auf dem Reiter **Instanzen** der Schnittstelle. Mit der Stufe Mitglied für Infrastruktur fügen Sie über **Vorhandene verknüpfen** einen Abschnitt nach Instanz und Umgebung hinzu. Zum Lösen eines Abschnitts mit eigener Konfiguration benötigen Sie hier zusätzlich die Stufe Mitglied für Anwendungen. Für diese Details benötigen Sie Leserechte für Anwendungen.

### Pfad

Der Reiter Pfad dokumentiert den Netzwerkpfad der Verbindung, Hop für Hop: Reverse Proxys, Firewalls, Load Balancer.

Jeder Hop hat:

  - Eine Funktion, zum Beispiel Firewall, Reverse Proxy oder Load Balancer
  - **Gerät**: Ein Server, ein Cluster oder eine Entität, oder nichts, wenn das Gerät nicht dokumentiert ist. Ein Server, der zu einem Cluster gehört, löst dieselbe Frage aus wie ein Endpunkt. Siehe [Verbindungen auf einem Cluster](#connections-on-a-cluster)
  - **Protokolle (überschrieben)** und **Port**: Wenn sie von der Verbindung abweichen
  - **Notizen**

**Hop hinzufügen** fügt einen Hop am Ende an. Die Pfeile ordnen die Hops neu, der Papierkorb entfernt einen. Jede Änderung wird sofort gespeichert.

### Risiko

**Risikomodus**, im Eigenschaftenbereich:

  - **Manuell**: Sie legen Kritikalität, Datenklasse und PII direkt fest
  - **Abgeleitet**: Die Werte stammen aus den verknüpften Schnittstellenabschnitten. Die Felder sind schreibgeschützt und zeigen die höchsten Werte der verknüpften Schnittstellen

**Kritikalität** verwendet die Stufen aus [Einstufungen und Kontinuität](it-ops-settings.md#einstufungen-und-kontinuitat). Die Standardstufen sind Kritisch, Hoch, Mittel und Niedrig. **Datenklasse** stammt aus Ihren Einstellungen zur Datenklassifizierung.

---

## Tipps

  - **Beginnen Sie mit kritischen Pfaden**: Dokumentieren Sie zuerst Verbindungen für Ihre wichtigsten Anwendungen, dann arbeiten Sie sich nach außen vor.
  - **Verwenden Sie den abgeleiteten Risikomodus**: Lassen Sie das System die Kritikalität aus den Schnittstellen berechnen, die jede Verbindung nutzen: das spart Aufwand und bleibt aktuell, wenn sich Schnittstellen ändern.
  - **Mit Schnittstellen verknüpfen**: Das Verbinden Ihrer Infrastruktur mit Schnittstellenabschnitten gibt Ihnen durchgängige Nachverfolgbarkeit von Anwendungsdatenflüssen bis zu Netzwerkrouten.
  - **Protokolle genau dokumentieren**: Gute Protokolldaten machen Firewall-Regelprüfungen und Sicherheitsaudits erheblich einfacher.
