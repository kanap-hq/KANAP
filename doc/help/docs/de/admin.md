# Administration

Das Modul **Administration** enthält die Seiten, mit denen Sie Ihre Organisation in Kadratis führen: die Personen und ihre Rollen, den Datenzugriff, das Audit-Protokoll, die Abrechnung, die Anmeldung und das Branding. Je nach Ihren Rechten und Ihrer Installation enthält es auch die KI-Einstellungen, die Integrationen und die Seiten der Installation. Jede Seite hat ein eigenes Kapitel in diesem Handbuch, unten in der Reihenfolge des Menüs aufgeführt.

## Wo Sie es finden

- Modul: **Administration**
- Route: `/admin` öffnet die erste Seite des Menüs, die Sie öffnen dürfen
- Das Menü zeigt nur die Seiten, die Sie öffnen dürfen. Dürfen Sie keine davon öffnen, erscheint das Modul **Administration** nicht
- **Alle Einstellungen** ist der letzte Eintrag des Menüs, abgesetzt unter den anderen Abschnitten

**Berechtigungen**:
- Benutzer: `users:admin`
- Rollen: `users:admin` zum Anzeigen und Ändern; `organization:reader` mit Zugriff auf alle Daten zum Anzeigen
- Datenzugriff: `users:admin` und Zugriff auf alle Daten
- Audit-Protokoll: `organization:reader` und Zugriff auf alle Daten
- Abrechnung: `billing:reader` zum Anzeigen; jede Änderung erfordert `billing:admin` oder die Rolle Administrator
- Authentifizierung: `organization:reader` zum Anzeigen; jede Aktion erfordert `organization:admin`, `users:admin` und Zugriff auf alle Daten
- Branding: `organization:reader` zum Anzeigen, `organization:admin` zum Ändern
- Beispieldaten: die Rolle Administrator
- KI-Modelle, Kad-Einstellungen und Nutzung & Kosten: `ai_settings:admin`
- Integrationen: `ai_settings:admin` oder `infrastructure:admin`
- Installation: auf einer On-Premise-Installation die Rolle Administrator mit Zugriff auf alle Daten; im Cloud-Dienst der Plattform-Administrator, auf dem Plattform-Host
- Alle Einstellungen: jede angemeldete Person

Das Recht Benutzer umfasst Personen und Rollen. Authentifizierung, Branding und das Audit-Protokoll folgen dem Recht Organisation: Eine Rolle mit `users:admin` ohne das Recht Organisation sieht sie nicht im Menü **Administration** und kann sie nicht öffnen. Organisation auf der Stufe Leser genügt allein, um das Menü **Administration** mit diesen Seiten anzuzeigen. Mit Zugriff auf alle Daten öffnet sie auch Rollen, schreibgeschützt.

**Cloud und On-Premise**: Abrechnung und Beispieldaten gibt es nur im Cloud-Dienst. Der Abschnitt Installation erscheint auf einer On-Premise-Installation; im Cloud-Dienst befindet er sich auf dem Plattform-Host.

---

## Benutzer { #benutzer-zugriff }

Legen Sie die Personen an, die Kadratis nutzen, laden Sie sie ein, deaktivieren und löschen Sie sie, weisen Sie ihnen ihre Rollen zu, und importieren oder exportieren Sie die Benutzerliste. Siehe [Benutzer](users.md).

## Rollen

Legen Sie fest, was jede Rolle tun darf, Modul für Modul, und duplizieren Sie eine integrierte Rolle, um Ihre eigene zu erstellen. Siehe [Rollen](roles.md).

## Datenzugriff

Begrenzen Sie eine Person auf das Budget und die Verträge bestimmter Unternehmen oder Kostenstellen. Siehe [Datenzugriff](data-access.md).

## Audit-Protokoll

Durchsuchen Sie die Datenänderungen, die Anmeldungen, die Exporte und die Importe Ihres Arbeitsbereichs, und exportieren Sie das Protokoll. Der Wert **Einstellungen** des Filters **Tabelle** fasst die Änderungen auf den Einstellungsseiten zusammen. Siehe [Audit-Protokoll](audit-log.md).

## Abrechnung

Verfolgen Sie Ihr Abonnement, wählen oder wechseln Sie Ihren Tarif, pflegen Sie Ihre Rechnungsinformationen und laden Sie Ihre Rechnungen herunter. Siehe [Abrechnung](billing.md).

## Authentifizierung

Richten Sie Single Sign-On mit Microsoft Entra ID oder Ihrem eigenen OpenID Connect-Server ein und verfolgen Sie die tägliche Synchronisierung des Microsoft-Verzeichnisses. Siehe [Authentifizierung](authentication.md).

---

## Branding

Verwenden Sie **Administration → Branding**, um Ihre Unternehmensidentität in Kadratis anzuwenden.

- Route: `/admin/branding`
- Berechtigung: `organization:reader` zum Anzeigen, `organization:admin` zum Ändern. Ein Leser sieht dieselben Felder, ausgegraut, ohne Schaltfläche
- Geltungsbereich: Nur Mandanten-Hosts (nicht auf dem Plattform-Admin-Host verfügbar)

Mit Branding können Sie:
- Ihr Mandanten-Logo hochladen oder entfernen
- Steuern, ob das Logo im Dunkelmodus angezeigt wird
- Den Namen des Arbeitsbereichs anstelle jedes Logos zeigen (**Namen des Arbeitsbereichs verwenden**)
- Separate Primärfarben für Hell- und Dunkelmodus festlegen
- Alle Branding-Einstellungen auf die Standardwerte zurücksetzen

Für eine vollständige Schritt-für-Schritt-Anleitung siehe: [Branding](branding.md)

---

## Beispieldaten

Verwenden Sie **Administration → Beispieldaten**, um einen leeren Arbeitsbereich mit Fromage & Co, einem fiktiven Käsehersteller, zu füllen und den gesamten Arbeitsbereich anschließend wieder zu löschen.

- Route: `/admin/sample-data`
- Wer: Benutzer mit der Rolle Administrator
- Geltungsbereich: nur Cloud-Arbeitsbereiche

Zum Inhalt des Datensatzes, zu dem, was das Löschen entfernt und behält, und zum Banner auf der Startseite siehe: [Beispieldaten](sample-data.md)

---

## Künstliche Intelligenz

Der Abschnitt **Künstliche Intelligenz** des Menüs enthält drei Seiten, für Administratoren der KI-Einstellungen, wenn die KI-Funktionen in Ihrem Arbeitsbereich eingeschaltet sind:

- [KI-Modelle](ai-models.md): die KI-Modelle, die Ihre Organisation nutzen darf, ihre Schlüssel und Preise, und das Standardmodell
- [Kad-Einstellungen](ai-settings.md): das Modell, das Kad nutzt, die Chat-Funktionen, die Aufbewahrungsdauer der Unterhaltungen und die MCP-Schlüssel
- [Nutzung & Kosten](ai-usage.md): die Nutzung und die Kosten der KI über Chat und Agenten hinweg

## Integrationen

Verbinden Sie Kadratis mit Ihrem GLPI-Servicedesk, Ihrem Monitoring und Ihrem Netbox-Inventar. Siehe [Integrationen](integrations.md).

## Installation

Der Abschnitt **Installation** enthält die Seiten der Installation selbst, etwa [Geplante Aufgaben](scheduled-tasks.md). Auf einer On-Premise-Installation legt der Administrator sie hier fest. Im Cloud-Dienst legt der Plattform-Administrator sie auf dem Plattform-Host fest.

## Alle Einstellungen

Jede Einstellungsseite, die Sie öffnen können, auf einem Bildschirm: Ihr Konto, die Einstellungen jedes Moduls und die Administration Ihrer Organisation. Siehe [Alle Einstellungen](all-settings.md).

---

## Mein Konto

Ihre eigenen Einstellungen (Profil, Passwort, Benachrichtigungen, Darstellung, verbundene Anwendungen) finden Sie auf der Seite **Mein Konto** im Benutzermenü. Siehe [Mein Konto](my-account.md).

---

## Tipps

  - **Integrierte Rollen duplizieren**: Anstatt Rollen von Grund auf zu erstellen, duplizieren Sie eine integrierte Rolle und passen Sie die Berechtigungen an. Das spart Zeit und stellt sicher, dass Sie keine wichtigen Ressourcen übersehen.
  - **Mehrfach-Rollen für Flexibilität**: Weisen Sie Benutzern mehrere Rollen zu, um Berechtigungen zu kombinieren: z. B. eine Rolle „Finanz-Leser" plus eine Rolle „Projektmanager".
  - **SSO verwenden**: Wenn Sie Microsoft 365 haben, verbinden Sie Entra ID für einfachere Benutzerverwaltung und automatische Profilsynchronisation. Mit Ihrem eigenen OpenID Connect-Server, zum Beispiel Keycloak, melden sich Personen mit ihrem Firmenkonto an.
  - **Deaktivieren statt löschen**: Wenn jemand das Unternehmen verlässt, deaktivieren Sie das Konto, um die Audit-Historie zu bewahren.
  - **Berechtigungen regelmäßig überprüfen**: Prüfen Sie die Rollenberechtigungen regelmäßig, um das Prinzip der minimalen Rechte einzuhalten.
