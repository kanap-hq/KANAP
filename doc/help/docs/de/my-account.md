# Mein Konto

Mein Konto enthält Ihre eigenen Einstellungen: Ihr Profil, Ihr Passwort, die E-Mail-Benachrichtigungen, die Sie erhalten, die Darstellung der Anwendung und die mit Ihrem Konto verbundenen Anwendungen. Was Sie hier ändern, gilt nur für Sie.

## Wo Sie es finden

- Pfad: Klicken Sie auf Ihren Avatar (oben rechts), dann auf **Mein Konto**
- Route: `/settings`, mit einer Adresse pro Registerkarte:
    - `/settings/profile` (Standard): **Profil**
    - `/settings/security`: **Sicherheit**, angezeigt, wenn Ihr Konto ein eigenes Passwort hat
    - `/settings/notifications`: **Benachrichtigungen**
    - `/settings/appearance`: **Darstellung**
    - `/settings/connected-apps`: **Verbundene Apps**, angezeigt, wenn MCP angeboten wird und Sie MCP-Zugriff haben (siehe [Verbundene Apps](connected-apps.md))

Die Adresse einer Registerkarte, die Ihnen nicht zur Verfügung steht, öffnet **Profil**.

## Profil

Ihre persönlichen Angaben:

- **E-Mail**, nur lesbar
- **Vorname** / **Nachname**
- **Position**
- **Geschäftstelefon** / **Mobiltelefon**
- **Sprache**: die Sprache der Oberfläche, oder **Automatisch erkennen (Browser)**

Jedes Feld speichert sich selbst: ein Text nach einer kurzen Pause oder wenn Sie das Feld verlassen, die Sprache, sobald Sie sie wählen. Der Status oben rechts im Bereich zeigt **Wird gespeichert…**, dann **Gespeichert**. Einen Wert, den der Server ablehnt, begründet ein Hinweis unter dem Feld, und das Feld zeigt wieder den gespeicherten Wert.

Wenn sich Ihre Organisation mit Microsoft Entra ID anmeldet und Ihr Konto aus deren Verzeichnis stammt, schreibt das Verzeichnis Ihre Namen, Ihre Position und Ihre Telefonnummern. Diese Felder sind nur lesbar, mit einem Symbol, das **Von Ihrem Microsoft-Verzeichnis verwaltet** anzeigt, auch wenn das Verzeichnis eines davon leer lässt. Ändern Sie sie in Ihrem Microsoft-Verzeichnis: Kadratis übernimmt die neuen Werte bei Ihrer nächsten Anmeldung. Die Sprache wählen Sie weiterhin selbst.

Hat Ihr Konto weder Vor- noch Nachnamen, fragt ein kleines Fenster nach der Anmeldung danach. **Später** blendet es in diesem Browser aus. Sie können beide hier jederzeit ändern.

## Sicherheit

Ändern Sie das Passwort, mit dem Sie sich anmelden. Die Registerkarte erscheint, wenn Ihr Konto ein eigenes Passwort hat, auch bei einem mit Microsoft oder OpenID Connect verknüpften Konto. Sie funktioniert unabhängig davon, ob der E-Mail-Versand auf Ihrer Installation eingerichtet ist.

1. Geben Sie Ihr **Aktuelles Passwort** ein
2. Geben Sie das **Neue Passwort** ein, mindestens 8 Zeichen, und wiederholen Sie es unter **Neues Passwort bestätigen**
3. Klicken Sie auf **Passwort ändern**

Ist die Änderung erfolgreich, leeren sich die Felder und **Passwort geändert.** erscheint neben der Schaltfläche. Ihre anderen Geräte werden innerhalb von 15 Minuten abgemeldet; dieses Gerät bleibt angemeldet. Ein Link zum Zurücksetzen des Passworts oder ein Einladungslink, der Ihnen vor der Änderung geschickt wurde, funktioniert nicht mehr. Verbundene Anwendungen und API-Schlüssel bleiben aktiv: Um sie zu trennen, verwenden Sie [Verbundene Apps](connected-apps.md).

Eine Ablehnung erscheint unter ihrem Feld, und Ihre Eingaben bleiben erhalten:

- das aktuelle Passwort ist nicht korrekt
- das neue Passwort ist kürzer als 8 Zeichen
- das neue Passwort ist das aktuelle
- die beiden neuen Passwörter stimmen nicht überein

Nach fünf falschen aktuellen Passwörtern innerhalb von 15 Minuten wird die Änderung 15 Minuten lang abgelehnt. Die Anmeldung ist davon nicht betroffen.

Jede Änderung und jedes abgelehnte aktuelle Passwort wird im [Audit-Protokoll](audit-log.md) festgehalten, ohne das Passwort.

## Benachrichtigungen

Steuern Sie, welche E-Mail-Benachrichtigungen Sie erhalten.

**Hauptschalter**: Schalten Sie alle E-Mail-Benachrichtigungen mit dem Schalter **E-Mail-Benachrichtigungen** oben ein oder aus. Er ist ausgeschaltet, bis Sie ihn einschalten: Niemand erhält eine E-Mail, um die er nicht gebeten hat.

**Modul-Kategorien** (jeweils mit eigenem Ein-/Ausschalter):

| Modul | Benachrichtigungskategorien |
|-------|---------------------------|
| **Portfolio** | Statusänderungen, Hinzufügung zu einem Team, Teamänderungen bei Elementen die Sie leiten, Kommentare |
| **Aufgaben** | Zuweisung (als Beauftragter, Antragsteller oder Betrachter), Statusänderungen, Kommentare |
| **Budget** | Ablaufwarnungen, Statusänderungen, Kommentare |
| **Technologien** | Schwachstellen in Technologien und in der verfolgten Software von Anwendungen, für die Sie IT-verantwortlich sind: ab dem für den Arbeitsbereich festgelegten Schweregrad, oder bekanntermaßen ausgenutzt. Angezeigt, wenn Schwachstellen verfolgt werden |

**Ablaufwarnungen** senden den Verantwortlichen eines Vertrags, einer OPEX-Zeile oder einer CAPEX-Zeile 30, 14, 7 und 1 Tag(e) vor deren Terminen eine E-Mail: der nächste Kündigungstermin eines Vertrags, das Ende eines Vertrags, der sich nicht verlängert (das Ende seiner Periode, oder sein Ende der Gültigkeit, wenn es früher liegt), das Ende der Gültigkeit einer OPEX- oder CAPEX-Zeile. Ein Vertrag mit stillschweigender Verlängerung wird nicht vor dem Ende jeder Periode gewarnt. Nur Verantwortliche, die die Budget-Benachrichtigungen und die **Ablaufwarnungen** eingeschaltet haben, erhalten sie. Die Prüfung läuft jeden Tag um 08:00 UTC. Jede Erinnerung geht pro Tag nur einmal an jeden Empfänger, auch wenn die Prüfung an diesem Tag erneut läuft, etwa nach einem Neustart.

**Technologie-Benachrichtigungen** informieren die IT-Verantwortlichen einer Technologie per E-Mail über ihre neuen Schwachstellen, und die einer Anwendung über die ihrer [verfolgten Software](applications.md#tracked-software), nach der Prüfung, die sie findet. Ein Administrator wählt den niedrigsten gesendeten Schweregrad in den [IT-Landschaft Einstellungen](it-ops-settings.md#vulnerabilities): standardmäßig **Hoch**. Dieselben Einstellungen legen fest, wer benachrichtigt wird, wenn niemand verantwortlich ist. Was gemeldet wird, steht unter [Schwachstellen](vulnerabilities.md#e-mail-benachrichtigungen).

**Wöchentliche Übersichts-E-Mail**: Erhalten Sie eine regelmäßige Zusammenfassung Ihrer Aktivitäten und anstehenden Termine. Konfigurieren Sie:
- **Wochentag** (z. B. Montag)
- **Uhrzeit** (Stunde in Ihrer Zeitzone)
- **Zeitzone**

Verwenden Sie die Schaltfläche **E-Mail-Vorschau**, um sich eine Test-E-Mail zu senden und das Format zu überprüfen. Eine Woche ohne Neuigkeiten sendet keine E-Mail, und die Vorschau weist darauf hin.

Jede Änderung wird gespeichert, sobald Sie einen Schalter umschalten oder eine Auswahl ändern. Der Status oben rechts auf der Seite zeigt **Wird gespeichert…**, dann **Gespeichert**. Lehnt der Server eine Änderung ab, steht der Grund oben im Tab, und der Schalter oder die Liste zeigt wieder den gespeicherten Wert.

## Darstellung

Wählen Sie **Hell**, **Dunkel** oder **System** (folgt Ihrem Gerät). Die Wahl gilt sofort, in diesem Browser.

## Verbundene Apps

Die mit Ihrem Konto verbundenen Anwendungen und Ihre API-Schlüssel, jeweils mit der Schaltfläche, die sie trennt. **Schlüssel erstellen** erstellt einen API-Schlüssel für einen MCP-Client. Siehe [Verbundene Apps](connected-apps.md).

## Über Kadratis

Öffnen Sie **Über Kadratis** im Benutzermenü, unter **Abmelden**. Der Menüeintrag zeigt auch die Version. Das Fenster zeigt:

- Die Version und die Bereitstellung (Cloud oder On-Premise)
- In der Cloud, während einer Testphase, die verbleibenden Tage, mit einem Link **Plan wählen** für Abrechnungsadministratoren
- Während einer Testphase der beim ersten Öffnen gewählte Pfad, mit **Ändern**, und **Erste Schritte anzeigen**, wenn die Kachel der ersten Schritte ausgeblendet ist. Siehe [Mein Dashboard](my-dashboard.md#trial-first-steps)
- Links zu den Versionshinweisen dieser Version, zur Dokumentation, zu kadratis.com und zum Quellcode (Lizenz AGPL-3.0)
- On-Premise ein Link zur Upgrade-Anleitung

**Support** nennt die Wege zu Hilfe:

- In der Cloud ist der E-Mail-Support inbegriffen. Die Support-Adresse öffnet eine E-Mail, die bereits die Version, den Arbeitsbereich, die Bereitstellung und Ihren Browser enthält. **Angaben für den Support kopieren** kopiert dieselben Angaben, zum Einfügen in eine Nachricht.
- On-Premise schreiben Sie mit Supportvertrag an dieselbe Adresse, mit derselben vorausgefüllten E-Mail und derselben Kopierschaltfläche. Andernfalls stellen Sie Ihre Frage in GitHub Discussions oder melden ein Problem in GitHub Issues. Ein letzter Link führt zum Support-Angebot.
