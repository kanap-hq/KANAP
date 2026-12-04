# Authentifizierung

Konfigurieren Sie Single Sign-On (SSO) für Ihre Organisation. Diese Seite ist verfügbar, wenn das SSO-Feature aktiviert ist oder der Arbeitsbereich mit Microsoft verbunden ist, und ist vom Plattform-Admin-Host aus nicht zugänglich.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Authentifizierung**
- Route: `/admin/auth`
- Berechtigung: `organization:reader` zum Anzeigen. Jede Aktion erfordert `organization:admin`, `users:admin` und Zugriff auf alle Daten

Organisation auf der Stufe Leser oder Administrator zeigt die Verbindung, die Ergebnisse der Synchronisierung, die Schaltflächen und den Schalter, inaktiv. **Trennen** und **Jetzt synchronisieren** erscheinen nur für Personen mit `users:admin` und Zugriff auf alle Daten. Die Aktionen ändern die Konten des gesamten Arbeitsbereichs oder führen zu einer Synchronisierung, die das tut: Eine Verbindung zu einem anderen Verzeichnis, gefolgt von der Synchronisierung, deaktiviert die verknüpften Konten, die dieses Verzeichnis nicht kennt. **Verbinden**, **Erneut verbinden**, **Anmeldung testen**, **Zugriff in Microsoft Entra gewähren**, **Jetzt synchronisieren**, der Schalter unter **Verzeichnissynchronisierung** und **Trennen** erfordern Organisation auf der Stufe Administrator, `users:admin` und Zugriff auf alle Daten.

## Microsoft Entra ID

Verbinden Sie Kadratis mit Ihrem Microsoft Entra ID-Mandanten für SSO:

1. Klicken Sie auf **Verbinden**
2. Melden Sie sich mit einem Microsoft-Administratorkonto an
3. Erteilen Sie die angeforderten Berechtigungen
4. Benutzer können sich jetzt mit ihren Microsoft-Konten anmelden

## SSO-Status

Die Karte **Microsoft Entra ID** zeigt ihren Zustand rechts:

- **Verbunden mit Contoso (contoso.com) seit 12. Nov. 2026**: der Name des Microsoft-Verzeichnisses, die Domäne des Kontos, das die Verbindung hergestellt hat, und der Tag, an dem sie hergestellt wurde. Ohne den Namen (Microsoft hat ihn nicht geliefert) nennt die Zeile die Domäne; **Erneut verbinden** ergänzt ihn. Bei einer Verbindung, die hergestellt wurde, bevor Kadratis diese Angaben speicherte, nennt die Zeile nur, was bekannt ist, bis hin zu **Verbunden**. Die Karte zeigt außerdem die **Verzeichnis-ID (Mandant)**, schreibgeschützt.
- **Nicht verbunden**: nur lokale Authentifizierung.
- **Die Microsoft-Anwendung dieser Installation ist nicht eingerichtet**: Der Arbeitsbereich ist verbunden, aber die Installation hat ihre Microsoft-Anwendung nicht mehr (siehe [Microsoft Entra SSO](on-premise/sso-entra.md)). Die Anmeldung mit Microsoft und die Verzeichnissynchronisierung halten an, und **Trennen** ist die einzige verbleibende Aktion.

## Aktionen

| Aktion | Beschreibung |
|--------|--------------|
| **Verbinden** | Microsoft Entra-Einrichtungsablauf starten |
| **Erneut verbinden** | Einrichtungsablauf erneut durchführen (wird angezeigt, wenn bereits verbunden) |
| **Anmeldung testen** | Mit Ihrem Microsoft-Konto anmelden, um die Verbindung zu prüfen (wird angezeigt, wenn verbunden) |
| **Trennen** | Entfernt die Verbindung. Jedes Microsoft Entra-Konto wird ein lokales Konto. Siehe [Verbindung trennen](#verbindung-trennen) |

Solange der Arbeitsbereich nicht verbunden ist, ist **Mit Microsoft anmelden** auf der Anmeldeseite ausgegraut, mit **Die Anmeldung mit Microsoft ist für diesen Arbeitsbereich nicht eingerichtet.** beim Darüberfahren. Eine Installation ohne Microsoft-Anmeldung zeigt diese Schaltfläche nicht.

## Verbindung trennen

**Trennen** öffnet eine Bestätigung mit zwei Zahlen: die Konten, die ihr Passwort behalten, und die Konten, die keines haben und eines über **Passwort vergessen** auf der Anmeldeseite festlegen. Ihnen wird keine E-Mail gesendet. Auf einer Installation ohne E-Mail sagt die zweite Zeile, dass ein Administrator ihr Passwort festlegt, wie unter [Passwort zurücksetzen](on-premise/operations.md#passwort-zurucksetzen) beschrieben. Hat Ihr eigenes Konto kein Passwort, fragt die Bestätigung Sie nach einem (mindestens 8 Zeichen).

Nach dem Trennen ist jedes mit Microsoft verknüpfte Konto ein lokales Konto: Es behält sein Passwort, und sein Verlauf hält die Änderung fest. Bereits offene Sitzungen bleiben offen. Die tägliche Verzeichnissynchronisierung endet und lässt diese Konten unverändert. Verbinden Sie den Arbeitsbereich später erneut, werden bestehende Konten wieder verknüpft, wie unter [Just-in-time-Anmeldung mit Microsoft](users.md#just-in-time-anmeldung-mit-microsoft) beschrieben.

## Tägliche Verzeichnissynchronisierung

Dieser Abschnitt erscheint unterhalb der Entra-Karte, sobald Single Sign-On verbunden ist. Jede Nacht um 03:00 Uhr Serverzeit aktualisiert Kadratis Namen, Titel, Telefonnummern, Abteilungen und Unternehmen aus Microsoft Entra, aktualisiert den Vorgesetzten der Personen, die Mitwirkende sind, und deaktiviert Konten, die im Verzeichnis entfernt oder deaktiviert wurden. Der letzte aktive Administrator des Arbeitsbereichs bleibt aktiv, auch wenn das Verzeichnis ihn entfernt oder deaktiviert hat: Sein Konto wird ein lokales Konto, und er erhält den Zugang über **Passwort vergessen** auf der Anmeldeseite zurück.

Abteilungen und Unternehmen werden nach Namen mit bereits in Kadratis vorhandenen Datensätzen abgeglichen. Es wird nichts automatisch angelegt. Leere Werte im Verzeichnis löschen niemals das, was bereits in Kadratis gespeichert ist.

Die Synchronisierung erfordert eine einmalige Genehmigung durch einen Microsoft Entra-Administrator. Bis sie erteilt ist, zeigt der Block **Noch nicht autorisiert. Ein Microsoft Entra-Administrator muss Kadratis die Berechtigung erteilen, Verzeichnisbenutzer zu lesen.**

| Zustand oder Aktion | Was er bedeutet |
|---------------------|-----------------|
| **Noch nicht autorisiert...** | Kein Microsoft Entra-Administrator hat die Synchronisierung genehmigt, oder die erforderliche Berechtigung fehlt in der App-Registrierung. |
| **Zugriff in Microsoft Entra gewähren** | Führt Sie zur Genehmigungsseite von Microsoft. Wird angezeigt, solange die Synchronisierung nicht autorisiert ist. Sie kehren zurück mit **Zugriff gewährt. Die erste Synchronisierung läuft.** |
| **Zuletzt synchronisiert {Datum}: N Konten aktualisiert, N deaktiviert.** | Ergebnis des letzten erfolgreichen Laufs. |
| **Konto aktiv gelassen (letzter Administrator): {Name}** | Das Verzeichnis hat diese Person entfernt oder deaktiviert. Ihr Konto bleibt aktiv, weil sie der letzte aktive Administrator des Arbeitsbereichs ist, und wird ein lokales Konto: **Passwort vergessen** auf der Anmeldeseite sendet ihr einen Link, um ein Passwort festzulegen. Die folgenden Synchronisierungen lassen dieses Konto unverändert. |
| **Die letzte Synchronisierung ist fehlgeschlagen: {Meldung}** | Der letzte Lauf wurde nicht abgeschlossen. Die Meldung stammt von Microsoft. |
| **Jetzt synchronisieren** | Startet die Synchronisierung sofort, statt auf die kommende Nacht zu warten. Meldet **Synchronisierung abgeschlossen: N Konten aktualisiert, N deaktiviert.** |
| **Eine Synchronisierung läuft bereits.** | Eine andere Synchronisierung des Arbeitsbereichs läuft (die nächtliche oder eine, die ein anderer Administrator gestartet hat). **Jetzt synchronisieren** tut nichts; versuchen Sie es erneut, sobald sie beendet ist. |
| Der Schalter unter **Verzeichnissynchronisierung** | Schaltet die tägliche Synchronisierung ein oder aus. Standardmäßig eingeschaltet; er speichert von selbst. Ausgeschaltet läuft keine Synchronisierung für den Arbeitsbereich: weder die nächtliche noch die erste nach der Genehmigung, und **Jetzt synchronisieren** ist inaktiv. Die Anmeldung mit Microsoft funktioniert weiterhin. Die Statuszeile zeigt dann **Die tägliche Synchronisierung ist ausgeschaltet. Die Anmeldung mit Microsoft funktioniert weiterhin.** Jede Änderung erscheint im Verlauf der Seite. |

Die Einrichtungsschritte für die Entra-App-Registrierung finden Sie unter [Microsoft Entra SSO](on-premise/sso-entra.md).

## Anmeldelimits

Kadratis begrenzt wiederholte Anmeldeanfragen:

- **Anmeldung mit Passwort**: 60 Anfragen pro Minute von derselben IP-Adresse. Nach 5 Fehlversuchen für ein Konto von derselben IP-Adresse innerhalb von 15 Minuten kann sich dieses Konto 15 Minuten lang nicht von dieser Adresse anmelden. Dasselbe Konto kann sich weiterhin von einer anderen Adresse anmelden, andere Konten auch von derselben Adresse. Eine erfolgreiche Anmeldung setzt den Zähler zurück.
- **Anmeldung mit Microsoft**: 60 Anfragen pro Minute von derselben IP-Adresse.

Die Limits pro Adresse sind hoch, weil die Beschäftigten einer Organisation Kadratis oft über dieselbe ausgehende Adresse erreichen. Ist ein Limit pro Adresse erreicht, wartet die Person eine Minute und versucht es erneut. Hinter einem Reverse Proxy zählt Kadratis die IP-Adresse jeder Person, sofern der Proxy sie weitergibt.

Anmeldungen und fehlgeschlagene Anmeldungen erscheinen im [Audit-Protokoll](audit-log.md). Wenn 5 Fehlversuche ein Konto von einer Adresse sperren, wird eine fehlgeschlagene Anmeldung mit dem Grund **Zu viele Anmeldeversuche** aufgezeichnet. Wer das Passwort über **Passwort vergessen** zurücksetzt, hebt die Sperre sofort auf. Versuche, die in den folgenden 15 Minuten abgelehnt werden, werden nicht aufgezeichnet, ebenso wenig Anfragen, die ein Limit pro Adresse stoppt.
