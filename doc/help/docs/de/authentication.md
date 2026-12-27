# Authentifizierung

Legen Sie fest, wie sich Personen mit ihrem Firmenkonto bei Ihrem Arbeitsbereich anmelden. Diese Seite gibt es in jedem Arbeitsbereich, in der Cloud und On-Premise. Vom Plattform-Admin-Host aus ist sie nicht zugänglich.

Zwei Arten von Anbietern stehen zur Verfügung:

- **[Microsoft Entra ID](#microsoft-entra-id)**: Anmeldung mit Microsoft-Konten und eine tägliche Synchronisierung des Verzeichnisses.
- **[OpenID Connect](#openid-connect)**: Anmeldung mit Ihrem eigenen Server, zum Beispiel Keycloak.

Ein Arbeitsbereich nutzt jeweils einen davon. Um zu wechseln, trennen Sie den ersten und schalten dann den anderen ein. Passwörter gelten bei beiden weiter.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Authentifizierung**
- Route: `/admin/auth`
- Berechtigung: `organization:reader` zum Anzeigen. Jede Aktion erfordert `organization:admin`, `users:admin` und Zugriff auf alle Daten

Organisation auf der Stufe Leser oder Administrator zeigt die Verbindung, die Ergebnisse der Synchronisierung, die Schaltflächen und den Schalter, inaktiv. **Trennen** und **Jetzt synchronisieren** erscheinen nur für Personen mit `users:admin` und Zugriff auf alle Daten. Die Aktionen ändern die Konten des gesamten Arbeitsbereichs oder führen zu einer Synchronisierung, die das tut: Eine Verbindung zu einem anderen Verzeichnis, gefolgt von der Synchronisierung, deaktiviert die verknüpften Konten, die dieses Verzeichnis nicht kennt. **Verbinden**, **Erneut verbinden**, **Anmeldung testen**, **Zugriff in Microsoft Entra gewähren**, **Jetzt synchronisieren**, der Schalter unter **Verzeichnissynchronisierung**, **Trennen** und alle Aktionen der Karte **OpenID Connect** erfordern Organisation auf der Stufe Administrator, `users:admin` und Zugriff auf alle Daten.

Auf einer On-Premise-Installation erscheint darunter die Karte **Microsoft Entra-Anwendung** für den Administrator mit Zugriff auf alle Daten, der die Installation betreibt. Niemand sonst sieht sie. Solange dort nichts eingetragen ist, zeigt die Karte **Nicht eingerichtet** und die Schaltfläche **Einrichten**.

## Microsoft Entra ID

Verbinden Sie Kadratis mit Ihrem Microsoft Entra ID-Mandanten für SSO:

1. Klicken Sie auf **Verbinden**
2. Melden Sie sich mit einem Microsoft-Administratorkonto an
3. Erteilen Sie die angeforderten Berechtigungen
4. Benutzer können sich jetzt mit ihren Microsoft-Konten anmelden

## SSO-Status

Die Karte **Microsoft Entra ID** zeigt ihren Zustand rechts:

- **Verbunden mit Contoso (contoso.com) seit 12. Nov. 26**: der Name des Microsoft-Verzeichnisses, die Domäne des Kontos, das die Verbindung hergestellt hat, und der Tag, an dem sie hergestellt wurde. Ohne den Namen (Microsoft hat ihn nicht geliefert) nennt die Zeile die Domäne; **Erneut verbinden** ergänzt ihn. Bei einer Verbindung, die hergestellt wurde, bevor Kadratis diese Angaben speicherte, nennt die Zeile nur, was bekannt ist, bis hin zu **Verbunden**. Die Karte zeigt außerdem die **Verzeichnis-ID (Mandant)**, schreibgeschützt.
- **Nicht verbunden**: Niemand meldet sich mit Microsoft an.
- **Nicht verbunden: Dieser Arbeitsbereich meldet sich mit Keycloak an**: OpenID Connect ist eingeschaltet, unter dem Namen, den Sie vergeben haben. **Verbinden** bleibt inaktiv, bis Sie es trennen.
- **Die Microsoft-Anwendung dieser Installation ist nicht eingerichtet**: Die Installation hat keine Microsoft-Anwendung oder nicht alle ihre vier Werte (siehe [Die Microsoft-Anwendung der Installation](#die-microsoft-anwendung-der-installation)). Die Anmeldung mit Microsoft und die Verzeichnissynchronisierung halten an. Ein verbundener Arbeitsbereich behält **Trennen** als einzige Aktion.

## Die Microsoft-Anwendung der Installation

Auf einer On-Premise-Installation enthält die Karte **Microsoft Entra-Anwendung** die Anwendung, die Ihre Organisation in Microsoft Entra für Kadratis registriert hat. Alle Arbeitsbereiche der Installation melden sich über sie an. Die Schritte zur Registrierung stehen unter [Microsoft Entra SSO](on-premise/sso-entra.md).

| Feld | Wo Sie den Wert finden |
|------|------------------------|
| **Anwendungs-ID (Client-ID)** | Microsoft Entra Admin Center, **App-Registrierungen**, Ihre Anwendung, Seite **Übersicht**. |
| **Geheimer Clientschlüssel** | **Zertifikate & Geheimnisse** der Anwendung. Kopieren Sie die Spalte **Wert**, die nur beim Erstellen des Geheimnisses angezeigt wird. |
| **Autorität** | `https://login.microsoftonline.com/`, gefolgt von der **Verzeichnis-ID (Mandanten-ID)** der Seite **Übersicht** der Anwendung. |
| **Umleitungs-URI** | Die Adresse, die in der Anwendung unter **Authentifizierung**, Plattform **Web**, zu registrieren ist. Bleibt das Feld leer, verwendet Kadratis die Adresse der Installation gefolgt von `/api/auth/entra/callback`, grau im Feld angezeigt. |

**Speichern** schreibt die vier Werte und wendet sie sofort an: Die Schaltfläche **Mit Microsoft anmelden**, das Menü und die Karte **Microsoft Entra ID** folgen ohne Neustart. Die Anmeldung mit Microsoft funktioniert, sobald alle vier bekannt sind. Der geheime Clientschlüssel wird nie wieder angezeigt: Ein gespeichertes Geheimnis erscheint als Punkte mit **Ersetzen**. Es gilt für die Autorität, für die es eingegeben wurde, daher fragt eine neue Autorität erneut danach. Um die Anwendung zu entfernen, leeren Sie alle Felder, wählen Sie **Speichern** und bestätigen Sie.

**Testen** prüft die Werte der Karte, gespeichert oder nicht, und speichert nichts:

- Nennt die Autorität Ihr Verzeichnis, fordert Kadratis bei Microsoft ein Token der Anwendung an. Das prüft ID und Geheimnis zusammen. Eine grüne Zeile meldet **Microsoft hat der Anwendung ein Token ausgestellt**.
- Mit `organizations` oder `common` an Stelle des Verzeichnisses liest Kadratis nur die Autorität. Das Geheimnis wird bei der ersten Anmeldung geprüft.
- Bei einem Fehler nennt die Karte den Grund (zum Beispiel **Der geheime Clientschlüssel ist abgelaufen**), gefolgt von der Meldung von Microsoft selbst.

Kadratis speichert das Geheimnis verschlüsselt mit `SETTINGS_ENCRYPTION_SECRET`. Ohne diese Variable in der Konfigurationsdatei kann die Karte kein Geheimnis speichern und sagt das unter dem Feld. Ändert sich der Verschlüsselungsschlüssel, wird das gespeicherte Geheimnis unlesbar, und die Karte fragt erneut danach.

Die Konfigurationsdatei hat Vorrang. Sobald sie eine der Variablen `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` oder `ENTRA_REDIRECT_URI` festlegt, zeigt die Karte die Werte der Datei gesperrt an und nennt die Variablen, die der Datei fehlen. **Testen** funktioniert dort weiterhin. Um die Werte auf dieser Seite festzulegen, entfernen Sie diese Zeilen aus der Datei und starten Sie Kadratis neu.

Jedes Speichern erscheint im Verlauf der Seite und im Audit-Protokoll, ohne das Geheimnis.

## Aktionen

Diese Aktionen befinden sich auf der Karte **Microsoft Entra ID**. Die der anderen Karte stehen unter [OpenID Connect](#openid-connect).

| Aktion | Beschreibung |
|--------|--------------|
| **Verbinden** | Microsoft Entra-Einrichtungsablauf starten |
| **Erneut verbinden** | Einrichtungsablauf erneut durchführen (wird angezeigt, wenn bereits verbunden) |
| **Anmeldung testen** | Mit Ihrem Microsoft-Konto anmelden, um die Verbindung zu prüfen (wird angezeigt, wenn verbunden) |
| **Trennen** | Entfernt die Verbindung. Jedes verknüpfte Konto wird ein lokales Konto. Siehe [Verbindung trennen](#verbindung-trennen) |

Solange der Arbeitsbereich nicht verbunden ist, ist **Mit Microsoft anmelden** auf der Anmeldeseite ausgegraut, mit **Die Anmeldung mit Microsoft ist für diesen Arbeitsbereich nicht eingerichtet.** beim Darüberfahren. Eine Installation ohne Microsoft-Anmeldung zeigt diese Schaltfläche nicht. Ist OpenID Connect eingeschaltet, steht dessen Schaltfläche an dieser Stelle.

## Verbindung trennen

**Trennen** öffnet eine Bestätigung mit zwei Zahlen: die Konten, die ihr Passwort behalten, und die Konten, die keines haben und eines über **Passwort vergessen** auf der Anmeldeseite festlegen. Ihnen wird keine E-Mail gesendet. Auf einer Installation ohne E-Mail sagt die zweite Zeile, dass ein Administrator ihr Passwort festlegt, wie unter [Passwort zurücksetzen](on-premise/operations.md#passwort-zurucksetzen) beschrieben. Hat Ihr eigenes Konto kein Passwort, fragt die Bestätigung Sie nach einem (mindestens 8 Zeichen).

Die Bestätigung ist bei Microsoft Entra ID und OpenID Connect dieselbe. Nach dem Trennen ist jedes verknüpfte Konto ein lokales Konto: Es behält das Passwort, das es hat, und sein Verlauf hält die Änderung fest. Bereits offene Sitzungen bleiben offen. Bei Microsoft Entra ID endet die tägliche Verzeichnissynchronisierung und lässt diese Konten unverändert. Bei OpenID Connect werden die Einstellungen und das Client-Geheimnis gelöscht.

Verbinden Sie den Arbeitsbereich später erneut, werden bestehende Konten wieder verknüpft, wie unter [Just-in-time-Anmeldung mit Microsoft](users.md#just-in-time-anmeldung-mit-microsoft) und [Anmeldung mit OpenID Connect](users.md#anmeldung-mit-openid-connect) beschrieben.

## Tägliche Verzeichnissynchronisierung

Dieser Teil der Karte **Microsoft Entra ID** erscheint, sobald Single Sign-On verbunden ist. Jede Nacht um 03:00 Uhr Serverzeit aktualisiert Kadratis Namen, Titel, Telefonnummern, Abteilungen und Unternehmen aus Microsoft Entra, aktualisiert den Vorgesetzten der Personen, die Mitwirkende sind, und deaktiviert Konten, die im Verzeichnis entfernt oder deaktiviert wurden. Der letzte aktive Administrator des Arbeitsbereichs bleibt aktiv, auch wenn das Verzeichnis ihn entfernt oder deaktiviert hat: Sein Konto wird ein lokales Konto, und er erhält den Zugang über **Passwort vergessen** auf der Anmeldeseite zurück.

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

## OpenID Connect

Die Karte **OpenID Connect** verbindet Ihren eigenen Server. Die Schritte, von Keycloak bis zur ersten Anmeldung, stehen unter [OpenID Connect-SSO](on-premise/sso-openid-connect.md). **Einrichtungsanleitung** auf der Karte öffnet dieselbe Seite.

1. Klicken Sie auf **Einrichten**, kopieren Sie die **Rückkehradresse** und tragen Sie sie auf Ihrem Server ein.
2. Füllen Sie **Name auf der Schaltfläche**, **Serveradresse**, **Client-ID** und **Client-Geheimnis** aus.
3. Klicken Sie auf **Speichern und testen** und melden Sie sich mit Ihrem eigenen Konto auf Ihrem Server an. Der Test legt kein Konto an und lässt Ihre Sitzung unverändert.
4. Klicken Sie auf **Einschalten**. Auf der Anmeldeseite erscheint die Schaltfläche mit dem Namen, zum Beispiel **Mit Keycloak anmelden**.

Die Karte zeigt rechts ihren Zustand:

| Zustand | Bedeutung |
|---------|-----------|
| **Nicht eingerichtet** | Es sind keine Einstellungen gespeichert. |
| **Nicht eingerichtet: Dieser Arbeitsbereich meldet sich mit Microsoft an** | Der Arbeitsbereich meldet sich mit Microsoft an. Sie können die Einstellungen vorbereiten und testen: **Einschalten** wartet, bis Microsoft Entra ID getrennt ist. |
| **Gespeichert, noch nicht getestet** | Die Einstellungen sind gespeichert und warten auf einen Test. |
| **Getestet, nicht eingeschaltet** | **Einschalten** ist verfügbar. |
| **Getestet. Trennen Sie Microsoft Entra ID, um es einzuschalten** | Die Einstellungen sind bereit, und der Arbeitsbereich meldet sich noch mit Microsoft an. |
| **Eingeschaltet: Personen können sich mit Keycloak anmelden** | Die Schaltfläche steht auf der Anmeldeseite, unter dem Namen, den Sie vergeben haben. |
| **Anmeldung geschlossen, bis die geänderten Einstellungen einen Test bestehen** | Die Einstellungen wurden nach dem Einschalten geändert. Die Anmeldung öffnet sich von selbst wieder, sobald ein Test erfolgreich ist. |
| **Der letzte Test ist fehlgeschlagen** | Die Karte nennt die Ursache und was zu tun ist. |

**Entfernen** löscht Einstellungen, die nicht eingeschaltet sind. **Trennen** schaltet die Anmeldung aus und macht die verknüpften Konten lokal. Siehe [Verbindung trennen](#verbindung-trennen).

Mit OpenID Connect gibt es keine Verzeichnissynchronisierung: Namen bleiben in Kadratis änderbar, und wer das Unternehmen verlässt, wird unter **[Benutzer](users.md)** deaktiviert.

## Anmeldelimits

Kadratis begrenzt wiederholte Anmeldeanfragen:

- **Anmeldung mit Passwort**: 60 Anfragen pro Minute von derselben IP-Adresse. Nach 5 Fehlversuchen für ein Konto von derselben IP-Adresse innerhalb von 15 Minuten kann sich dieses Konto 15 Minuten lang nicht von dieser Adresse anmelden. Dasselbe Konto kann sich weiterhin von einer anderen Adresse anmelden, andere Konten auch von derselben Adresse. Eine erfolgreiche Anmeldung setzt den Zähler zurück.
- **Anmeldung mit Microsoft oder OpenID Connect**: 60 Anfragen pro Minute von derselben IP-Adresse.

Die Limits pro Adresse sind hoch, weil die Beschäftigten einer Organisation Kadratis oft über dieselbe ausgehende Adresse erreichen. Ist ein Limit pro Adresse erreicht, wartet die Person eine Minute und versucht es erneut. Hinter einem Reverse Proxy zählt Kadratis die IP-Adresse jeder Person, sofern der Proxy sie weitergibt.

Anmeldungen und fehlgeschlagene Anmeldungen erscheinen im [Audit-Protokoll](audit-log.md). Wenn 5 Fehlversuche ein Konto von einer Adresse sperren, wird eine fehlgeschlagene Anmeldung mit dem Grund **Zu viele Anmeldeversuche** aufgezeichnet. Wer das Passwort über **Passwort vergessen** zurücksetzt, hebt die Sperre sofort auf. Versuche, die in den folgenden 15 Minuten abgelehnt werden, werden nicht aufgezeichnet, ebenso wenig Anfragen, die ein Limit pro Adresse stoppt.
