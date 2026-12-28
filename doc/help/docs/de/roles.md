# Rollen

Definieren Sie, was jede Rolle in Kadratis tun kann.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Rollen**
- Route: `/admin/roles`
- Berechtigung: `users:admin`, um die Seite zu öffnen und um Rollen zu ändern; `organization:reader` mit Zugriff auf alle Daten, um sie schreibgeschützt zu öffnen

## Wie Rollen funktionieren

Jede Rolle hat Berechtigungsstufen für verschiedene Ressourcen:
- **Keine**: Kein Zugriff auf diese Ressource
- **Leser**: Nur Ansicht
- **Mitwirkender**: Ansicht und Bearbeitung bestehender Elemente, Kommentare und Anhänge hinzufügen, aber keine neuen übergeordneten Elemente erstellen. Der Rolleneditor bietet diese Stufe bei den meisten Ressourcen an (nicht bei Wissen, KI-Einstellungen, Kad-Chat, MCP-Zugriff, Organisation und Einstellungen der IT-Landschaft). Portfolio-Projekte, Vorfälle und KI-Agenten nutzen sie heute. Bei Portfolio-Kosten heißt diese Stufe **Detaillierter Leser**. Bei allen anderen Ressourcen erfordern Änderungen die Stufe Mitglied, ein Mitwirkender hat dort also Leserechte.
- **Mitglied**: Ansicht, Erstellen und Bearbeiten
- **Administrator**: Vollzugriff einschließlich Löschen

## Berechtigungsgruppen

Ressourcen sind zur einfacheren Verwaltung in Gruppen organisiert:

**Budget & Finanzen**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `budget` | Budgetzeilen, OPEX und CAPEX |
| `budget_ops` | **Budgeteinstellungen und -operationen**, einschließlich der Währungseinstellungen |
| `contracts` | Lieferantenverträge |
| `analytics` | Analysedimensionen |
| `reporting` | Berichtszugriff |

Die Ressource Budget gilt für OPEX- und CAPEX-Zeilen gleichermaßen. Eine Rolle, die früher getrennte Stufen für OPEX und CAPEX hatte, behält die höhere der beiden auf Budget.

Die Namen des Lieferanten, der Unternehmen und der Abteilungen, die eine Budgetzeile trägt, die Sie lesen dürfen, bleiben lesbar, auch wenn Ihre Rolle diese Listen nicht öffnen darf.

**Portfolio**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `portfolio_requests` | Portfolio-Anfragen |
| `portfolio_projects` | Portfolio-Projekte |
| `portfolio_planning` | Portfolio-Planung |
| `portfolio_reports` | Portfolio-Berichte |
| `portfolio_settings` | Portfolio-Einstellungen |
| `portfolio_costs` | **Portfolio-Kosten**: die Kosten von Projekten und Anfragen (Zeit, Budgetzeilen, erfasste Kosten) sowie die Tageskosten |

**Portfolio-Kosten** zeigt die Kosten von Projekten und Anfragen: ihre Zeit, ihre Budgetzeilen und die von Hand erfassten Kosten. Die Stufen:

- **Leser**: der Reiter **Kosten** von Projekten und Anfragen: die Zeit nach Vertragsart, die Budgetzeilen mit ihrem Anteil, die erfassten Kosten und die Summen, bei einem Projekt auch sein Budget und die Abweichung. Keine Person und keine Tageskosten.
- **Detaillierter Leser**: derselbe Reiter, Person für Person mit den jeweiligen Tageskosten, und die Mitglieder, die jede Budgetzeile abdeckt. Die Tageskosten sind in den Portfolio-Einstellungen, in den Mitwirkendenprofilen, im Verlauf der Datensätze und im Audit-Protokoll lesbar.
- **Mitglied**: legt zusätzlich den Anteil der Budgetzeilen, die von ihnen abgedeckten Mitglieder und die erfassten Kosten fest und friert das Budget eines laufenden Projekts ein. Eine Budgetzeile im Reiter **Kosten** zu verknüpfen oder die Verknüpfung zu lösen, erfordert zusätzlich ein Leserecht auf das Budget, für eine Zeile innerhalb Ihres Datenzugriffs.
- **Administrator**: friert zusätzlich das Budget eines Projekts neu ein und legt die Tageskosten der Vertragsarten und der Mitwirkenden fest.

Das Recht gilt für die Projekte und Anfragen, die Sie bereits öffnen können. Es nennt die Budgetzeilen mit ihrem Anteil ohne jedes Recht auf das Budget; ihr Lieferant erscheint nur für Personen, die das Budget lesen. Ohne dieses Recht ist der Reiter **Kosten** ausgeblendet und der Aufwand erscheint in Tagen. **Leser** ist eine vereinfachte Ansicht: Mit den Tagen jeder Person, die im Reiter **Aufwand** lesbar sind, lassen sich aus seinen Beträgen Tageskosten ermitteln. Damit eine Person keine Kosten liest, geben Sie ihr keine Stufe dieses Rechts.

**IT-Landschaft**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `applications` | Anwendungen |
| `infrastructure` | Server und Infrastruktur |
| `locations` | Standort-Stammdaten |
| `settings` | Nur die **Einstellungen der IT-Landschaft**. Leser oder Administrator |

**Stammdaten**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `companies` | Unternehmens-Stammdaten |
| `departments` | Abteilungs-Stammdaten |
| `cost_centers` | Kostenstellen und ihre Gruppen |
| `working_day_profiles` | Arbeitstagekalender, für Zeilen mit Preis pro Tag |
| `suppliers` | Lieferanten-Stammdaten |
| `contacts` | Kontaktverzeichnis |
| `accounts` | Kontenplan |
| `business_processes` | Geschäftsprozess-Katalog |

**Aufgaben**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `tasks` | Aufgabenverwaltung |

**Wissen**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `knowledge` | Wissensdatenbank-Artikel |

Die Ressource Wissen unterstützt die Stufen Leser, Mitglied und Administrator (Mitwirkender ist für diese Ressource nicht verfügbar).

**Administration**
| Ressource | Was sie steuert |
|-----------|-----------------|
| `users` | Benutzer- und Rollenverwaltung |
| `organization` | **Organisation**: Authentifizierung, Branding und das Audit-Protokoll. Leser oder Administrator |
| `billing` | Abrechnung und Abonnement |

Organisation und Einstellungen der IT-Landschaft haben zwei Stufen, Leser und Administrator. Eine Rolle, die bei den Einstellungen der IT-Landschaft die Stufe Mitglied hatte, zeigt Leser an, mit demselben Zugriff wie zuvor.

## Rollentypen

Rollen werden nach ihrer Änderbarkeit kategorisiert:

| Kennzeichnung | Beschreibung |
|---------------|--------------|
| **System** | Kann nicht geändert werden. Administrator hat Vollzugriff; Kontakt ist nur für Verzeichniseinträge. |
| **Integriert** | Vorkonfigurierte Rollen mit Standard-Zugriffsmustern. Können nicht direkt geändert werden. Verwenden Sie **Duplizieren**, um eine anpassbare Kopie zu erstellen. |
| _(keine Kennzeichnung)_ | Benutzerdefinierte Rollen, die Sie erstellen. Vollständig bearbeitbar. |

## Integrierte Rollen

Kadratis wird mit vorkonfigurierten Rollen ausgeliefert, die nach Funktionsbereichen organisiert sind:

**Budget**: Budget-Administrator, Budget-Mitglied, Budget-Leser
**Portfolio**: Portfolio-Administrator, Portfolio-Mitglied, Portfolio-Leser, **Fachbereichs-Mitwirkender**
**IT-Landschaft**: IT-Landschaft-Administrator, IT-Landschaft-Mitglied, IT-Landschaft-Leser
**Stammdaten**: Stammdaten-Administrator, Stammdaten-Mitglied, Stammdaten-Leser
**Aufgaben**: Aufgaben-Administrator, Aufgaben-Mitglied, Aufgaben-Leser
**Portfolio-Kosten**: Portfoliokosten-Administrator, Portfoliokosten-Mitglied, Detaillierter Portfoliokosten-Leser, Portfoliokosten-Leser

Niemand erhält standardmäßig eine Rolle für Portfolio-Kosten. Die Rolle Administrator hat die Stufe Administrator auf Portfolio-Kosten.

### Die Rolle Fachbereichs-Mitwirkender

Die Rolle **Fachbereichs-Mitwirkender** ist für Fachbereichs-Stakeholder konzipiert, die am Portfolio-Prozess teilnehmen, ohne vollständige Projektmanagement-Rechte zu haben. Ein Fachbereichs-Mitwirkender kann:

- **Portfolio-Anfragen einreichen und verwalten** (voller Mitgliederzugriff auf Anfragen)
- **Bestehende Projekte bearbeiten**: Felder aktualisieren, Kommentare hinzufügen, Anhänge hochladen, Phasen, Meilensteine, Abhängigkeiten und Zeiteinträge verwalten
- **Projektaufgaben erstellen und bearbeiten**: Aufgaben zu Projekten hinzufügen, Zeit erfassen und Kommentare posten
- **Benutzer, Unternehmen, Abteilungen und Kontakte anzeigen** für Dropdown-Auswahlen

Ein Fachbereichs-Mitwirkender **kann nicht**:
- Neue Projekte erstellen (erfordert Mitglied-Stufe für Portfolio-Projekte)
- Anfragen in Projekte umwandeln (erfordert Mitglied-Stufe)
- Importieren und exportieren (erfordert Administrator-Stufe)

Diese Rolle schließt die Lücke zwischen schreibgeschütztem Zugriff (Leser) und vollem Projektmanagement (Mitglied) und ermöglicht es Fachbereichsbenutzern, aktiv beizutragen, ohne neue Projekte erstellen zu können.

Auf der Roadmap der Seite [Planung](portfolio-planning.md), die zusätzlich Portfolio-Planung erfordert, sieht ein Fachbereichs-Mitwirkender die Projekte, an denen er nicht beteiligt ist, ohne ihren Namen. Mit der Stufe Leser auf Portfolio-Berichte werden dort alle Projekte benannt, wie in den Berichten. Die Auslastung jeder Person erfordert ebenfalls Portfolio-Berichte; ohne dieses Recht zeigt die Roadmap die Auslastung jedes Teams, unabhängig von seiner Größe.

## Die Rolle Kontakt

Die Rolle **Kontakt** ist eine spezielle Systemrolle für Benutzer, die in Dropdown-Listen erscheinen, sich aber nicht anmelden müssen. Typische Verwendungen:

- Antragsteller oder Sponsoren, die nur referenziert, nicht als aktive Benutzer benötigt werden
- Externe Stakeholder, die zu Nachverfolgungszwecken aufgeführt sind
- Platzhaltereinträge für die Organisationsstruktur

**Kontakt-Benutzer:**
- Können sich nicht bei Kadratis anmelden
- Zählen nicht zur Gesamtzahl der aktivierten Benutzer
- Erhalten keine E-Mail-Benachrichtigungen (auch wenn sie Projekten/Aufgaben zugewiesen sind)
- Können in Benutzer-Dropdowns ausgewählt werden (z. B. als Projektsponsor)

Wenn jemand mit der Kontakt-Rolle Kadratis aktiv nutzen muss, ändern Sie die Rolle zu einer regulären Rolle (z. B. Leser, Mitglied) und laden Sie die Person ein.

Eine Ausnahme: Auch eine Person, die bei ihrer ersten Anmeldung mit Microsoft oder OpenID Connect automatisch angelegt wird, hat die Kontakt-Rolle. Sie kann sich anmelden, erreicht aber nur die Seite mit dem ausstehenden Zugriff, bis Sie ihr eine Rolle zuweisen. Im Grid erscheint sie als **Zugriff ausstehend**.

## Rollen verwalten

Die Rollenseite hat ein zweispaltiges Layout:
- **Linke Spalte**: Liste aller Rollen mit Kennzeichnungen für den Typ und einer Benutzeranzahl für jede Rolle
- **Rechte Spalte**: Details und Berechtigungen für die ausgewählte Rolle

**Aktionen**:
- **Neue Rolle**: Benutzerdefinierte Rolle von Grund auf erstellen. Das Fenster fragt nach ihrem Namen und einer optionalen Beschreibung. Eine neue oder umbenannte Rolle kann weder den Namen einer anderen Rolle tragen noch einen Namen, den die Seite für eine System- oder integrierte Rolle anzeigt, in einer ihrer Sprachen.
- **Duplizieren**: Bestehende Rolle (einschließlich integrierter Rollen) als Ausgangspunkt kopieren. Das Fenster fragt nach dem Namen der Kopie. Nicht verfügbar für Systemrollen und, ohne die Rolle Administrator, für eine Rolle über Ihren Rechten.
- **Löschen**: Benutzerdefinierte Rolle entfernen. Eine Rolle, die Benutzern zugewiesen ist, kann nicht gelöscht werden: Weisen Sie ihnen zuerst eine andere Rolle zu. Das Fenster weist vor jeder Bestätigung darauf hin.
- **Verlauf**: Die Änderungen an der Rolle, Recht für Recht. Sichtbar für Personen mit Zugriff auf alle Daten. Siehe [Verlauf der Datensätze](record-history.md).

Änderungen werden gespeichert, sobald Sie sie vornehmen: ein Recht, wenn Sie seine Stufe wählen, der Name und die Beschreibung, wenn Sie das Feld verlassen. Der Status neben den Aktionen zeigt an, wann die Änderung gespeichert ist. Eine abgelehnte Änderung zeigt ihren Grund unter ihrem Feld.

Ohne die Rolle Administrator ist eine Stufe über Ihren Rechten ausgegraut, außer die Rolle gibt sie bereits. Sie können das Recht Benutzer einer Rolle, die Sie selbst haben, nicht senken, wenn Ihnen keine andere Ihrer Rollen die Benutzerverwaltung gibt: Wenden Sie sich an einen anderen Administrator.

Kontakte bietet die Stufe Keine nicht an, solange Lieferanten auf Mitwirkender oder höher steht, da die Kontakte der Lieferanten mit ihnen kommen.

Eine Person, die die Organisation liest, mit Zugriff auf alle Daten, öffnet die Seite schreibgeschützt: die Rollen, die Zahl der Personen in jeder Rolle und ihre Rechte, ohne Aktionen.

Ein Benutzeradministrator oder ein Leser der Organisation mit Zugriff auf alle Daten kann [Kad](ai-assistant.md#tool-calls) auch nach den Rollen, ihrer Benutzerzahl und ihren Rechten fragen. Änderungen bleiben auf dieser Seite.

## Benutzerdefinierte Rolle erstellen

1. Klicken Sie auf **Neue Rolle**
2. Geben Sie einen Namen und, wenn Sie möchten, eine Beschreibung ein
3. Klicken Sie auf **Erstellen**
4. Legen Sie die Berechtigungsstufen für jede Ressourcengruppe fest. Jede Stufe wird gespeichert, sobald Sie sie wählen.

**Tipp**: Beginnen Sie damit, eine integrierte Rolle zu duplizieren, die Ihren Anforderungen nahekommt, und passen Sie dann die Berechtigungen an.

Jede Änderung an einer Rolle (Erstellen, Umbenennen, Berechtigungen, Löschen) wird im [Audit-Protokoll](audit-log.md) aufgezeichnet, mit der Person, die sie vorgenommen hat, und den Werten vorher und nachher.
