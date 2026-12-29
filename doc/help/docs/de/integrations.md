# Integrationen

Verwenden Sie die Integrationsseite, um Kadratis mit Drittanbieter-Tools zu verbinden, die die in der Plattform bereits verwalteten Daten ergänzen. Die wichtigste Verbindung ist Ihr **GLPI**-Service-Desk. Diese eine Verbindung erfüllt drei Zwecke: Sie ermöglicht **Kad** (dem interaktiven Chat), Tickets zu finden und als Aufgaben in Kadratis zu importieren, sie versorgt die **KI-Agenten**, die Ihren Service-Desk überwachen und Ticketarbeit vorschlagen oder ausführen, und sie bringt das **Software-Inventar** Ihrer Server in Ihre Datensätze. Die Seite beherbergt außerdem die Verbindung **Netbox-Inventar**, die nichts mit KI zu tun hat. Weitere Integrationen werden hier im Laufe der Zeit hinzugefügt.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Integrationen**
- Route: `/admin/integrations`
- Berechtigung: `ai_settings:admin` oder `infrastructure:admin`. Jede Karte hat ihre eigene Anforderung: Die GLPI- und die Monitoring-Verbindung benötigen `ai_settings:admin`, die Netbox-Verbindung benötigt `infrastructure:admin`. Sie sehen nur die Karten, die Sie konfigurieren dürfen.
- Feature-Flag: Die GLPI- und die Monitoring-Karte teilen sich dieselbe `ai_settings`-Oberfläche wie die Kad-Einstellungsseite. Ist diese Oberfläche deaktiviert, werden sie ausgeblendet. Die Netbox-Karte hat kein Feature-Flag und ist sowohl in der Cloud als auch in der On-Premise-Edition verfügbar.

Die Anmeldedaten, die Sie hier eingeben, verwenden Kad, die KI-Agenten und das Inventar, um GLPI zu erreichen. Sie konfigurieren die Verbindung einmal, an einem Ort.

---

## GLPI-Integration

[GLPI](https://glpi-project.org/) ist ein beliebtes Open-Source-IT-Service-Management-Tool. Diese Seite speichert die Anmeldedaten, die Kadratis verwendet, um Ihre GLPI-Instanz zu erreichen. Was Kadratis mit dieser Verbindung tut, hängt davon ab, welche Funktion Sie darauf ausrichten.

### Wie es funktioniert

Die Verbindung dient drei Zwecken, die Sie getrennt einschalten.

**1. Kad-Chat-Import (Vorschau und Genehmigung).** Ein Endbenutzer fragt Kad etwa: „Importiere die offenen GLPI-Tickets, die meinem Team zugewiesen sind“. Kad fragt GLPI über die hier konfigurierten Anmeldedaten ab, gibt die Kandidaten-Tickets als Vorschau im Chat zurück und erstellt erst dann eine Aufgabe pro Ticket, wenn der Benutzer die Vorschau überprüft und auf **Genehmigen** klickt. Ohne diese ausdrückliche Genehmigung wird nichts in Kadratis geschrieben, sodass Administratoren dies an Endbenutzer übergeben können, ohne sich um stille Datenänderungen sorgen zu müssen.

**2. KI-Agenten, die den Service-Desk überwachen.** Sobald GLPI hier verbunden ist, kann ein Administrator einen **Helpdesk**-Agenten darauf ausrichten und ihn auf neue und aktualisierte Tickets überwachen lassen, um dann die Arbeit vorzuschlagen: Antworten an den Anfragenden, interne Notizen sowie Aktualisierungen von Klassifizierung, Status, Zuweisung, Beobachtern und Schließen/Lösen. Das Hinzufügen eines Beobachters lässt den Anfragenden unverändert. Jede Änderung des Agenten wird weiterhin zur Freigabe vorgeschlagen, bevor sie an GLPI gesendet wird, und strikte Sicherheitslimits, Budgets und Aktualitätsprüfungen gelten stets. Diese Seite konfiguriert kein Agentenverhalten; sie stellt lediglich die Verbindung bereit, die die Agenten nutzen.

**3. Software-Inventar.** Kadratis liest die Server von GLPI und ihre Software, und Sie entscheiden, was ein Datensatz wird. In GLPI wird nichts geschrieben. Das funktioniert ohne Kad und ohne die KI-Agenten. Siehe [Inventarimport](inventory-import.md#glpi).

### Von KI-Agenten genutzt

Nachdem Sie hier eine funktionierende Verbindung gespeichert haben, richtet ein Administrator die Agenten im Bereich KI-Agenten ein. Siehe [KI-Agenten: Übersicht](agents-overview.md). Über **Neuer Agent** oder die **Einstellungen** eines bestehenden Agenten wählt er diese GLPI-Verbindung als den Service-Desk aus, den der Agent überwacht. Der Agent liest daraus und erstellt Entwürfe, sendet aber standardmäßig niemals von sich aus etwas: Jede vorgeschlagene Antwort, Notiz oder Statusänderung landet zunächst in der Freigabe-Warteschlange.

### Voraussetzungen

- **Kad-Chat muss aktiviert sein** auf Ihrem Mandanten für den Chat-Import-Workflow. Die Seite zeigt einen Info-Tooltip neben dem Abschnittstitel an, um Sie an diese Abhängigkeit zu erinnern.
- **KI-Agenten müssen aktiviert sein** auf der Instanz für den Agenten-Workflow, und der Agent muss von jemandem mit der Administratorebene für KI-Agenten (`ai_agents:admin`) konfiguriert werden.
- Eine GLPI-Instanz, die von Kadratis über HTTPS erreichbar ist.
- Ein **Benutzer-Token** für ein GLPI-Benutzerkonto, das Lesezugriff auf die Tickets hat, die Sie offenlegen möchten.
- Ein optionales **App-Token**, falls Ihre GLPI-Instanz eine Authentifizierung auf Anwendungsebene erfordert.
- **Profilrechte für die Agentenfunktionen**: das GLPI-Profil dieses Kontos benötigt Lesezugriff auf ITIL-Kategorien und Entitäten, die Agenten für ihre Zielfilter und für die Klassifizierung verwenden, sowie Lesezugriff auf Gruppen und Benutzer, damit ein Agent ein Ticket an eine Technikergruppe oder an einen namentlich genannten Techniker weiterleiten kann. Die Weiterleitung erfordert zusätzlich das Recht, Tickets zuzuweisen. Erteilen Sie schließlich Aktualisierungsrechte auf Tickets für die Aktionen, die Sie den Agenten ausführen lassen: Folgeeinträge, Klassifizierung, Status und Zuweisung.
- **Profilrechte für das Inventar**: Lesezugriff auf Computer und Software, in allen Entitäten.

Die Integration wird mandantenweise konfiguriert; die unten stehenden Anmeldedaten sind auf Ihren Mandanten beschränkt und verlassen ihn niemals.

### Felder

- **GLPI-Ticketimport aktivieren**: der Schalter für die Tickets. Wenn er ausgeschaltet ist, erreichen weder Kad-Importe noch Agentenprüfungen Ihren Service-Desk. Das Inventar hat weiter unten seinen eigenen Schalter und wird auch gelesen, wenn dieser ausgeschaltet ist.
- **Software-Inventar lesen**: listet die Server von GLPI und ihre Software im [Inventarimport](inventory-import.md#glpi) auf. Tragen Sie zuerst die GLPI-URL ein.
- **Automatisch aktualisieren**: liest GLPI alle 6 Stunden und aktualisiert, was Sie bereits entschieden haben. Beginnt nach dem ersten Lesen, das Sie selbst starten.
- **Orte in GLPI**: erscheint, sobald GLPI gelesen wurde und Ihren Servern einen Ort gibt. Die Tabelle sagt, welcher Ihrer Standorte jeder Ort von GLPI ist. Ein Ort, der wie einer Ihrer Standorte heißt, wird von selbst erkannt. Jede Auswahl wird sofort gespeichert. Siehe [Standorte](inventory-import.md#standorte).
- **GLPI-URL**: die Adresse, mit der Sie GLPI öffnen, zum Beispiel `https://glpi.example.com`. Die GLPI-API muss eingeschaltet sein: in GLPI unter **Konfiguration > Allgemein > API** die Option **Rest API aktivieren**.
- **Benutzer-Token**: das persönliche API-Token des GLPI-Kontos, das Kadratis verwenden wird. Öffnen Sie in GLPI Ihre Einstellungen (Ihr Name oben rechts), dann **Schlüssel für Fernzugriff**, und kopieren Sie das **API-Token**. Ist es leer, aktivieren Sie **Neu erzeugen** und speichern.
- **App-Token**: optional. Öffnen Sie in GLPI unter **Konfiguration > Allgemein > API** den **API-Client**, über den sich Kadratis verbindet, und kopieren Sie sein Anwendungstoken. Lassen Sie das Feld leer, wenn der Client keines hat.

Die Karte verlangt `ai_settings:admin`. Die beiden Inventarschalter verlangen zusätzlich `infrastructure:admin`: Ohne dieses Recht werden sie nicht angezeigt.

Das Info-Symbol neben jedem Feld sagt, wo Sie seinen Wert finden. Ein gespeichertes Token wird nie wieder angezeigt: Das Feld zeigt Punkte, daneben **Ersetzen**, um ein neues einzugeben. Eine neue URL leert die gespeicherten Token: Das Feld für das Benutzer-Token fragt es erneut ab, und das Feld für das App-Token sagt, dass das gespeicherte Token nicht an die neue Adresse gesendet wird. Geben Sie das App-Token erneut ein, um es zu behalten.

### Aktionen

- **Testen**: führt einen authentifizierten Round-Trip gegen GLPI mit den Werten auf der Karte aus, gespeichert oder nicht. Verfügbar, sobald URL und Benutzer-Token eingetragen sind. Die Statuszeile oben rechts auf der Karte nennt das Ergebnis: „Letzter Test erfolgreich am …“ mit der Antwortzeit oder den Grund des Fehlschlags.
- **Speichern**: verfügbar, sobald sich etwas geändert hat. Eingegebene Token ersetzen die gespeicherten; ein als Punkte belassenes Token bleibt erhalten.

Die Statuszeile behält den letzten Test der gespeicherten Werte: Er erscheint wieder, wenn Sie zur Seite zurückkehren, mit der Antwortzeit oder dem Grund des Fehlschlags. Ein Test nicht gespeicherter Werte bleibt sichtbar, bis Sie die Seite verlassen. Ohne Test zeigt die Statuszeile **Gespeichert, noch nicht getestet** oder **Nie getestet**, und **Änderungen nicht gespeichert**, solange die Karte Änderungen enthält. Wenn Sie die Seite mit Änderungen auf einer Karte verlassen, fragt Kadratis zuerst nach einer Bestätigung.

### Geheimnisspeicher

Wenn Ihre Kadratis-Instanz keinen konfigurierten Geheimnisspeicher hat, sagt eine Zeile unter den Feldern, dass die Token nicht gespeichert werden können. Konfigurieren Sie den Geheimnisspeicher auf Instanzebene, bevor Sie sich in der Produktion auf diese Integration verlassen.

---

## Monitoring (PRTG)

[PRTG](https://www.paessler.com/prtg) ist ein Werkzeug zur Überwachung von Netzwerk und Infrastruktur. Die Karte **Monitoring (PRTG)** speichert die Adresse und den API-Schlüssel, mit denen die Monitoring-Agenten Alarme und den Zustand der Sensoren lesen. Wie die GLPI-Karte benötigt sie `ai_settings:admin` und die `ai_settings`-Oberfläche.

### Felder

- **PRTG-Monitoring aktivieren**: Hauptschalter für die Verbindung. Wenn deaktiviert, erreichen Agenten PRTG nicht.
- **Serveradresse**: die Adresse, unter der Sie PRTG im Browser öffnen, zum Beispiel `https://prtg.example.com`.
- **API-Schlüssel**: Legen Sie einen in PRTG unter **Setup | Account Settings | API Keys** an. Lesezugriff genügt. Ein gespeicherter Schlüssel erscheint als Punkte, daneben **Ersetzen**. Eine neue Adresse leert den gespeicherten Schlüssel: Das Feld fragt ihn erneut ab.
- **Zeitzone des Servers**: die Zeitzone des PRTG-Core-Servers, wie in seinem Betriebssystem eingestellt. Kadratis liest die Zeiten der Alarme in dieser Zone.
- **Anfrage-Timeout (Sekunden)**: wie lange auf PRTG gewartet wird, zwischen 5 und 120. Für 30 Sekunden leer lassen.

### Aktionen

**Testen** und **Speichern** funktionieren wie auf der GLPI-Karte: **Testen** ist verfügbar, sobald Adresse und Schlüssel eingetragen sind. Ein erfolgreicher Test zeigt die PRTG-Version und die Zahl der Sensoren, die der Schlüssel sieht. Sobald eine funktionierende Verbindung gespeichert und eingeschaltet ist, bietet die Karte einen Link zur Agents-Seite, auf der sich ein Monitoring-Agent anlegen lässt.

---

## Netbox-Inventar

[Netbox](https://netboxlabs.com/docs/netbox/) ist für viele Infrastrukturteams die maßgebliche Quelle: Geräte, virtuelle Maschinen, Racks, Standorte, Adressen. Die Karte **Netbox-Inventar** speichert die Adresse und das API-Token, mit denen Kadratis dieses Inventar liest und seine Assets damit im Einklang hält. Netbox bleibt die Referenz für die dort beschriebenen Geräte, Kadratis führt die fachliche Ebene darum herum.

Diese Verbindung ist von den KI-Funktionen unabhängig. Sie benötigt `infrastructure:admin`, funktioniert in der Cloud und in der On-Premise-Edition und bleibt verfügbar, wenn KI deaktiviert ist.

Konfigurieren Sie die Verbindung hier und öffnen Sie dann den Tab **Netbox** unter **IT-Landschaft > Einstellungen**, um auszuwählen, was importiert wird. Im [Inventarimport](inventory-import.md#netbox) prüfen Sie die Synchronisierung und aktualisieren Kadratis. Das vollständige Vorgehen, die Zuordnungsregeln und die Tabelle zur Fehlerbehebung finden Sie unter [Netbox-Synchronisierung](netbox.md).

---

## Eine Verbindung entfernen

Alle drei Karten entfernen eine Verbindung auf dieselbe Weise: Leeren Sie ihre Adresse, speichern Sie und bestätigen Sie. Kadratis löscht die Adresse und die gespeicherten Geheimnisse, schaltet die Verbindung aus und schreibt einen Eintrag ins Audit-Protokoll. Die Bestätigung nennt, was sich für jedes System ändert:

- **GLPI**: Tickets können nicht mehr importiert werden, und das Inventar wird nicht mehr gelesen. Bereits importierte Tickets und bereits geschriebene Datensätze bleiben erhalten.
- **PRTG**: Monitoring-Agenten können PRTG nicht mehr auslesen und melden es bei ihrem nächsten Lauf als nicht verfügbar.
- **Netbox**: Die automatische Synchronisierung endet. Bereits Synchronisiertes bleibt erhalten.

Das Audit-Protokoll zeigt, ob ein Geheimnis hinterlegt ist, und kennzeichnet ein ersetztes: Der Eintrag einer Speicherung, die einen Schlüssel oder ein Token bei gleicher Adresse ändert, zeigt **Geheimnis ersetzt**, und für GLPI **GLPI-Benutzer-Token ersetzt** oder **GLPI-Anwendungstoken ersetzt**. Das Geheimnis selbst wird nie ins Protokoll geschrieben.

---

## Tipps

- **Verwenden Sie ein dediziertes GLPI-Konto**: Erstellen Sie ein Servicekonto in GLPI mit gerade genug Berechtigungen, um die Ticketkategorien zu lesen, die Sie offenlegen möchten, sowie die Computer und die Software, wenn Sie das Inventar lesen. Das hält das Audit-Protokoll sauber und ermöglicht es Ihnen, den Zugriff zu widerrufen, ohne einen echten Benutzer zu beeinträchtigen. Wenn Agenten Antworten und Statusänderungen senden sollen, geben Sie demselben Konto den Schreibzugriff, den diese Aktionen benötigen.
- **Vor der Ankündigung testen**: Führen Sie nach jeder Änderung der URL oder der Token **Testen** aus. Die Fehlermeldung ist weitaus aussagekräftiger als ein Fehler, der in der Chat-Konversation einer Person oder bei einer ins Stocken geratenen Agentenprüfung auftaucht.
- **Mit den richtigen Berechtigungen koppeln**: Nur Benutzer mit `ai_chat:reader` können Kad bitten, Tickets zu importieren. Um einen Agenten auf diese Verbindung zu richten, ist die KI-Agenten-Rolle erforderlich (`ai_agents:reader`, um einen Agenten zu überwachen, `ai_agents:admin`, um einen zu konfigurieren), sofern KI-Agenten auf der Instanz aktiviert sind. Kombinieren Sie das mit rollenbasiertem Zugriff auf Aufgaben, wenn Sie einschränken möchten, wer tatsächlich Aufgabendatensätze aus den Importen erstellt.
- **Planen Sie die Token-Rotation**: Persönliche GLPI-Token können neu generiert werden. Wenn Sie das tun, speichern Sie hier den neuen Wert und führen Sie den Verbindungstest aus, bevor Benutzer (oder Agenten) die Integration erneut nutzen.
