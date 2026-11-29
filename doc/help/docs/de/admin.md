# Administration

Der Bereich Administration bietet Zugriff auf Benutzerverwaltung, Rollenkonfiguration, Abrechnung, Authentifizierungseinstellungen, Branding-Steuerung und das Audit-Protokoll, das auch Anmeldungen und Exporte aufzeichnet. Diese Seiten sind in der Regel auf Administratoren beschränkt.

## Wo Sie es finden

Navigieren Sie im Hauptmenü zu **Administration**, um den Administrationsbereich aufzurufen.

**Berechtigungen**: Verschiedene Administrationsseiten erfordern unterschiedliche Berechtigungen:
- Unternehmen, Abteilungen, Lieferanten, Konten: `{resource}:reader` zum Anzeigen
- Benutzer & Zugriff: `users:reader` zum Anzeigen, `users:admin` zum Verwalten
- Rollen: `users:admin` zum Anzeigen und Bearbeiten
- Audit-Protokoll: Erfordert `organization:reader` und Zugriff auf alle Daten
- Datenzugriff: Erfordert `users:admin` und Zugriff auf alle Daten (siehe [Datenzugriff](data-access.md))
- Abrechnung: Erfordert die Rolle Abrechnungsadministrator
- Authentifizierung: `organization:reader` zum Anzeigen; jede Aktion erfordert `organization:admin`, `users:admin` und Zugriff auf alle Daten (Feature-Flag-gesteuert; erfordert aktiviertes SSO). Siehe [Authentifizierung](authentication.md)
- Branding: `organization:reader` zum Anzeigen, `organization:admin` zum Ändern (nur Mandanten-Host; über die Seitenleiste zugänglich)
- Beispieldaten: Erfordert die Rolle Administrator (nur Cloud-Arbeitsbereiche; über die Seitenleiste zugänglich)

Das Recht Benutzer umfasst Personen und Rollen. Authentifizierung, Branding und das Audit-Protokoll folgen dem Recht Organisation: Eine Rolle mit `users:admin` ohne das Recht Organisation sieht sie nicht im Menü Administration und kann sie nicht öffnen. Organisation auf der Stufe Leser genügt allein, um das Menü Administration mit diesen Seiten anzuzeigen.

---

## Administrations-Hub

Die Startseite der Administration bietet schnellen Zugriff auf die wichtigsten Verwaltungsfunktionen:

| Karte | Beschreibung | Erforderliche Berechtigung |
|-------|--------------|----------------------------|
| **Unternehmen** | Unternehmen und Jahreskennzahlen verwalten | `companies:reader` |
| **Abteilungen** | Abteilungen und Mitarbeiterzahl verwalten | `departments:reader` |
| **Lieferanten** | Lieferanten und Kontakte verwalten | `suppliers:reader` |
| **Konten** | Buchungskonten verwalten | `accounts:reader` |
| **Benutzer & Zugriff** | Benutzer und Rollen verwalten | `users:reader` |
| **Rollen** | Rollenberechtigungen definieren | `users:admin` |
| **Audit-Protokoll** | Änderungshistorie, Anmeldungen und Exporte durchsuchen | `organization:reader` |
| **Abrechnung** | Tarif und Rechnungen | Abrechnungsadministrator |

Authentifizierung, Branding und Beispieldaten sind über die Seitenleistennavigation erreichbar, erscheinen jedoch nicht auf der Startseite des Administrations-Hubs.

---

## Branding

Verwenden Sie **Administration > Branding**, um Ihre Unternehmensidentität in Kadratis anzuwenden.

- Route: `/admin/branding`
- Berechtigung: `organization:reader` zum Anzeigen, `organization:admin` zum Ändern. Ein Leser sieht dieselben Felder, ausgegraut, ohne Schaltfläche
- Geltungsbereich: Nur Mandanten-Hosts (nicht auf dem Plattform-Admin-Host verfügbar)

Mit Branding können Sie:
- Ihr Mandanten-Logo hochladen oder entfernen
- Steuern, ob das Logo im Dunkelmodus angezeigt wird
- Separate Primärfarben für Hell- und Dunkelmodus festlegen
- Alle Branding-Einstellungen auf die Standardwerte zurücksetzen

Für eine vollständige Schritt-für-Schritt-Anleitung siehe: [Branding](branding.md)

---

## Beispieldaten

Verwenden Sie **Administration › Beispieldaten**, um einen leeren Arbeitsbereich mit Fromage & Co, einem fiktiven Käsehersteller, zu füllen und den gesamten Arbeitsbereich anschließend wieder zu löschen.

- Route: `/admin/sample-data`
- Wer: Benutzer mit der Rolle Administrator
- Geltungsbereich: nur Cloud-Arbeitsbereiche

Zum Inhalt des Datensatzes, zu dem, was das Löschen entfernt und behält, und zum Banner auf der Startseite siehe: [Beispieldaten](sample-data.md)

---

## Einstellungen

Die Einstellungsseite ermöglicht die Verwaltung Ihres persönlichen Profils und Ihrer Benachrichtigungseinstellungen. Zugriff über das Benutzermenü (Avatar oben rechts) oder durch Navigation zu `/settings`.

Die Seite hat diese Tabs, jeder mit eigener URL:
- `/settings/profile` (Standard): Profil-Tab
- `/settings/notifications`: Benachrichtigungs-Tab
- `/settings/appearance`: Tab „Darstellung“
- `/settings/connected-apps`: Tab „Verbundene Apps“, angezeigt, wenn die MCP-API angeboten wird (siehe [Verbundene Apps](connected-apps.md))
- `/settings/about`: Tab „Über“

### Profil

Bearbeiten Sie Ihre persönlichen Informationen:
- **Vorname** / **Nachname**
- **Berufsbezeichnung**
- **Geschäftstelefon** / **Mobiltelefon**

Wenn Ihre Organisation Microsoft Entra ID (SSO) verwendet, können einige Felder aus Entra synchronisiert sein und in Kadratis nicht bearbeitet werden.

Hat Ihr Konto weder Vor- noch Nachnamen, fragt ein kleines Fenster nach der Anmeldung danach. **Später** blendet es in diesem Browser aus. Sie können beide hier jederzeit ändern.

### Benachrichtigungen

Steuern Sie, welche E-Mail-Benachrichtigungen Sie erhalten.

**Hauptschalter**: Schalten Sie alle E-Mail-Benachrichtigungen mit dem Schalter **E-Mail-Benachrichtigungen** oben ein oder aus.

**Arbeitsbereich-Kategorien** (jeweils mit eigenem Ein-/Ausschalter):

| Arbeitsbereich | Benachrichtigungskategorien |
|----------------|---------------------------|
| **Portfolio** | Statusänderungen, Hinzufügung zu einem Team, Teamänderungen bei Elementen die Sie leiten, Kommentare |
| **Aufgaben** | Zuweisung (als Beauftragter, Antragsteller oder Betrachter), Statusänderungen, Kommentare |
| **Budget** | Ablaufwarnungen, Statusänderungen, Kommentare |
| **Technologien** | Kritische oder hohe Schwachstellen in Technologien, für die Sie IT-verantwortlich sind. Angezeigt, wenn Schwachstellen verfolgt werden |

**Ablaufwarnungen** senden den Verantwortlichen eines Vertrags, einer OPEX-Zeile oder einer CAPEX-Zeile 30, 14, 7 und 1 Tag(e) vor deren Terminen eine E-Mail: der nächste Kündigungstermin eines Vertrags, das Ende eines Vertrags, der sich nicht verlängert (das Ende seiner Periode, oder sein Ende der Gültigkeit, wenn es früher liegt), das Ende der Gültigkeit einer OPEX- oder CAPEX-Zeile. Ein Vertrag mit stillschweigender Verlängerung wird nicht vor dem Ende jeder Periode gewarnt. Nur Verantwortliche, die die Budget-Benachrichtigungen und die **Ablaufwarnungen** eingeschaltet haben, erhalten sie. Die Prüfung läuft jeden Tag um 08:00 UTC. Jede Erinnerung geht pro Tag nur einmal an jeden Empfänger, auch wenn die Prüfung an diesem Tag erneut läuft, etwa nach einem Neustart.

**Technologie-Benachrichtigungen** informieren die IT-Verantwortlichen einer Technologie per E-Mail über ihre neuen kritischen oder hohen Schwachstellen, nach der Prüfung, die sie findet. Was gemeldet wird, steht unter [Schwachstellen](vulnerabilities.md#e-mail-benachrichtigungen).

**Wöchentliche Zusammenfassungs-E-Mail**: Erhalten Sie eine regelmäßige Zusammenfassung Ihrer Aktivitäten und anstehenden Termine. Konfigurieren Sie:
- **Wochentag** (z. B. Montag)
- **Uhrzeit** (Stunde in Ihrer Zeitzone)
- **Zeitzone**

Verwenden Sie die Schaltfläche **E-Mail-Vorschau**, um sich eine Test-E-Mail zu senden und das Format zu überprüfen. Eine Woche ohne Neuigkeiten sendet keine E-Mail, und die Vorschau weist darauf hin.

Alle Änderungen werden automatisch gespeichert, sobald Sie Schalter umschalten oder Auswahlen ändern.

### Über Kadratis

Öffnen Sie **Über Kadratis** im Benutzermenü, unter **Abmelden**. Der Menüeintrag zeigt auch die Version. Der Tab **Über** dieser Seite zeigt denselben Inhalt:

- Die Version und die Bereitstellung (Cloud oder On-Premise)
- In der Cloud, während einer Testphase, die verbleibenden Tage, mit einem Link **Tarif wählen** für Abrechnungsadministratoren
- Während einer Testphase der beim ersten Öffnen gewählte Pfad, mit **Ändern**, und **Erste Schritte anzeigen**, wenn die Kachel der ersten Schritte ausgeblendet ist. Siehe [Mein Dashboard](my-dashboard.md#trial-first-steps)
- Links zu den Versionshinweisen dieser Version, zur Dokumentation, zu kadratis.com und zum Quellcode (Lizenz AGPL-3.0)
- On-Premise ein Link zur Upgrade-Anleitung

**Support** nennt die Wege zu Hilfe:

- In der Cloud ist der E-Mail-Support inbegriffen. Die Support-Adresse öffnet eine E-Mail, die bereits die Version, den Arbeitsbereich, die Bereitstellung und Ihren Browser enthält. **Angaben für den Support kopieren** kopiert dieselben Angaben, zum Einfügen in eine Nachricht.
- On-Premise schreiben Sie mit Supportvertrag an dieselbe Adresse, mit derselben vorausgefüllten E-Mail und derselben Kopierschaltfläche. Andernfalls stellen Sie Ihre Frage in GitHub Discussions oder melden ein Problem in GitHub Issues. Ein letzter Link führt zum Support-Angebot.

---

## Tipps

  - **Integrierte Rollen duplizieren**: Anstatt Rollen von Grund auf zu erstellen, duplizieren Sie eine integrierte Rolle und passen Sie die Berechtigungen an. Das spart Zeit und stellt sicher, dass Sie keine wichtigen Ressourcen übersehen.
  - **Mehrfach-Rollen für Flexibilität**: Weisen Sie Benutzern mehrere Rollen zu, um Berechtigungen zu kombinieren: z. B. eine Rolle „Finanz-Leser" plus eine Rolle „Projektmanager".
  - **SSO verwenden**: Wenn Sie Microsoft 365 haben, verbinden Sie Entra ID für einfachere Benutzerverwaltung und automatische Profilsynchronisation.
  - **Deaktivieren statt löschen**: Wenn jemand das Unternehmen verlässt, deaktivieren Sie das Konto, um die Audit-Historie zu bewahren.
  - **Berechtigungen regelmäßig überprüfen**: Prüfen Sie die Rollenberechtigungen regelmäßig, um das Prinzip der minimalen Rechte einzuhalten.
