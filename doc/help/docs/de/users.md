# Benutzer

Verwalten Sie, wer auf Kadratis zugreifen kann und was die jeweiligen Personen tun können.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Benutzer**
- Route: `/admin/users`
- Berechtigung: `users:admin`, um die Seite zu öffnen und um Personen zu ändern

## Das Benutzer-Grid

**Standardspalten**:
- **Nachname** / **Vorname**: Name des Benutzers
- **E-Mail-Adresse**: Anmelde-E-Mail-Adresse
- **Position**: Rolle in der Organisation
- **Status**: Ein farbiger Punkt mit dem Kontozustand. Siehe unten.
- **Letzte Anmeldung**: Wann die Person sich zuletzt angemeldet hat, oder **Nie**
- **Rollen**: Alle dem Benutzer zugewiesenen Rollen
- **Kontotyp**: **Lokal** für Konten, die sich mit E-Mail und Passwort anmelden, **Microsoft Entra** für Konten, die sich mit Microsoft anmelden, **OpenID Connect** für Konten, die sich mit Ihrem eigenen Server anmelden
- **Unternehmen** / **Abteilung**: Organisatorische Zuordnung des Benutzers

**Zusätzliche Spalten** (über Spaltenauswahl):
- **Geschäftstelefon** / **Mobiltelefon**: Telefonnummern
- **MFA aktiviert**: Ob Multi-Faktor-Authentifizierung aktiv ist
- **Erstellt**: Wann der Benutzer erstellt wurde

Sobald der Datenzugriff einer Person begrenzt ist, zeigt eine Spalte **Zugriff** den Zugriff jeder Person: **Alle Daten**, die Namen ihrer Knoten oder **Keine**. Siehe [Datenzugriff](data-access.md).

**Statuswerte**:

| Status | Bedeutung |
|--------|-----------|
| **Aktiv** | Das Konto kann sich anmelden und Kadratis nutzen. |
| **Deaktiviert** | Das Konto bleibt mit seiner gesamten Historie erhalten, kann sich aber nicht anmelden. |
| **Eingeladen** | Eine Einladung wurde gesendet, und die Person hat sich noch nicht angemeldet. |
| **Zugriff ausstehend** | Die Person kann sich anmelden, hat aber keine Rolle und kann daher nichts öffnen. Weisen Sie eine Rolle zu, um Zugriff zu geben. |
| **Kontakt** | Nur ein Verzeichniseintrag. Die Person meldet sich nicht an. |

Das Grid zeigt standardmäßig **aktive** Benutzer. Verwenden Sie den Umschalter **Anzeigen**, um zwischen **Alle**, **Aktiv**, **Eingeladen** und **Deaktiviert** zu wechseln.

## Benutzerverwaltungsaktionen

Aktionen in der Symbolleiste:

| Aktion | Beschreibung | Berechtigung |
|--------|--------------|--------------|
| **Neu** | Neuen Benutzer erstellen | `users:admin` |
| **Importieren** | Massenimport von Benutzern aus einer CSV-Datei oder Excel-Arbeitsmappe | `users:admin` |
| **Exportieren** | Benutzerliste als CSV oder Excel exportieren | `users:admin` |
| **Einladen** | Einladungen an die ausgewählten Benutzer senden. Siehe [Einladungen](#einladungen). | `users:admin` |
| **Deaktivieren** | Die ausgewählten Benutzer deaktivieren. Sie werden sofort abgemeldet. | `users:admin` |
| **Löschen** | Ausgewählte Benutzer dauerhaft entfernen. Ihr eigenes Konto bleibt erhalten: Die Bestätigung nennt es vor dem Löschen. Um den Verlauf eines Benutzers zu behalten und seinen Zugang zu sperren, deaktivieren Sie ihn stattdessen | `users:admin` |

Die Seite öffnet sich mit `users:admin`, das auch alle Aktionen oben und die folgenden Zeilenaktionen erlaubt.

Zeilenaktionen über das Menü am Ende jeder Zeile:

| Aktion | Beschreibung |
|--------|--------------|
| **Bearbeiten** | Öffnet den Benutzer zur Bearbeitung. Ein Klick auf die Zeile bewirkt dasselbe. |
| **Aktivieren** / **Deaktivieren** | Schaltet das Konto ein oder aus. Beim Deaktivieren wird die Person sofort abgemeldet. |
| **Einladung senden** | Sendet eine Einladung per E-Mail. Siehe [Einladungen](#einladungen). Für Konten, die mit Microsoft oder OpenID Connect verknüpft sind, ausgeblendet. |
| **Passwort-Zurücksetzung senden** | Sendet einen Link zum Zurücksetzen des Passworts per E-Mail. Nur für aktive lokale Konten sichtbar. |
| **Von Microsoft trennen** | Macht ein Microsoft Entra-Konto nach einer Bestätigung lokal: Es meldet sich mit seinem Passwort an oder legt eines über **Passwort vergessen** fest. Für ein Konto, das mit dem falschen Microsoft-Konto verknüpft ist. Sichtbar für Microsoft Entra-Konten. |
| **Vom Single Sign-On trennen** | Dasselbe für ein Konto, das mit OpenID Connect verknüpft ist. |
| **Datenzugriff** | Öffnet den Benutzer auf dem Reiter **Datenzugriff**. Sichtbar für Personen mit Zugriff auf alle Daten, in den Zeilen anderer Personen. |
| **Löschen** | Entfernt den Benutzer dauerhaft. Die Datensätze, an denen er gearbeitet hat, bleiben ohne ihn erhalten. Ihr eigenes Konto können Sie nicht löschen. Um den Zugang einer Person zu sperren und das Konto zu behalten, deaktivieren Sie es stattdessen. |

Ohne die Rolle Administrator ändern Sie keine Person, die mehr Rechte hat als Sie (einen Administrator oder eine Person mit einer höheren Stufe als Ihrer in einem Modul): Ihr Menü bietet **Anzeigen** und **Passwort-Zurücksetzung senden**, ihr Benutzerfenster öffnet sich schreibgeschützt und ihre Zeile lässt sich nicht auswählen. In den Rollen eines Benutzers ist eine Rolle über Ihren Rechten ausgegraut, außer die Person hat sie bereits.

Mit Zugriff auf alle Daten hat das Benutzerfenster auch einen Reiter **Verlauf**: die Änderungen an der Person, ihren Rollen und ihrem Datenzugriff. Siehe [Verlauf der Datensätze](record-history.md).

## CSV-Datei der Benutzer

**Exportieren** lädt die Benutzerliste als CSV-Datei oder Excel-Arbeitsmappe herunter. **Importieren** liest eine Datei wieder ein. Der Importdialog bietet außerdem **Vorlage herunterladen**: eine Datei nur mit den Kopfzeilen.

Die Spalten:

| Spalte | Inhalt |
|---|---|
| `email` | Pflicht. Groß- und Kleinschreibung spielen keine Rolle. Gehört die Adresse zu mehreren Personen, wird die Zeile abgelehnt. |
| `first_name`, `last_name` | Der Name der Person |
| `role` | Die zuzuweisende Rolle. Eine neue Person ohne Rolle erhält die Rolle **Contact**. Bei einer Person, die bereits eine Rolle hat, ersetzt sie die Hauptrolle: Die bisherige Rolle und ihre Rechte entfallen, die zusätzlichen Rollen bleiben. **Contact** entfernt alle Rollen |
| `company_name` | Das Unternehmen, über seinen Namen. Optional |
| `department_name` | Die Abteilung, über ihren Namen, im Unternehmen der Zeile. Eine Zeile, die das Unternehmen ändert, leert die Abteilung, außer sie nennt eine |
| `status` | `contact`, `invited`, `enabled` oder `disabled`. Eine neue Person ohne Status erhält `contact` |

Nur `email` ist Pflicht, und eine Spalte, die die Datei weglässt, wird nie geschrieben. Bei einer Person, die der Arbeitsbereich bereits führt, behält eine leere Zelle den gespeicherten Wert, auch die Rolle und den Status: Eine Zeile ohne sie ändert niemandes Zugriff. `-` leert den Vornamen, den Nachnamen, das Unternehmen und die Abteilung. `-` kann die E-Mail-Adresse, die Rolle und den Status nicht leeren: Die Zeile wird abgelehnt. Siehe [Leere Zellen und `-`](csv-files.md#empty-cells-and-clearing).

Wenn sich Ihr Arbeitsbereich mit Microsoft Entra ID anmeldet, schreibt das Verzeichnis die Namen seiner Konten. Eine Zeile, die einem dieser Konten einen anderen Vor- oder Nachnamen gibt, wird abgelehnt, und die Datei lädt nichts, bis Sie sie korrigieren. Eine Zeile, die die Namen beibehält, übernimmt den Rest.

Eine Rolle, die die Datei nennt und die Ihr Arbeitsbereich nicht hat, wird beim Laden angelegt, mit einer Standardbeschreibung. Die Prüfung listet sie auf und legt nichts an: Eine Datei, die Sie nur prüfen, ändert keine Rolle. Ein Name, der zweimal in der Datei steht, wird einmal behalten, die erste Zeile gewinnt. Schreiben Sie eine System- oder integrierte Rolle mit dem Namen, den die Seite anzeigt, in einer ihrer Sprachen: `IT-Landschaft-Leser` und `IT Landscape Reader` bezeichnen dieselbe Rolle. Hat Ihr Arbeitsbereich diese integrierte Rolle nicht mehr, wird die Zeile abgelehnt.

Die Datei enthält kein Datum und keinen Betrag. Ein Import setzt kein Passwort: Ein neuer Benutzer meldet sich nach einer Einladung oder einer Passwort-Zurücksetzung an.

Siehe [CSV- und Excel-Dateien](csv-files.md) für die Formate, die Kodierung, das Trennzeichen und die beiden Importschritte.

## Benutzer erstellen

1. Klicken Sie auf **Neu**
2. Füllen Sie die Pflichtfelder aus:
   - **E-Mail**: Anmelde-E-Mail-Adresse (muss eindeutig sein)
3. Optionale Felder:
   - **Vorname** / **Nachname**: Name des Benutzers
   - **Berufsbezeichnung**: Rolle in der Organisation
   - **Geschäftstelefon** / **Mobiltelefon**: Telefonnummern
   - **Rollen**: Eine oder mehrere Rollen zuweisen (bestimmt die Berechtigungen)
   - **Unternehmen** / **Abteilung**: Organisatorische Zuordnung
   - **Aktiviert**: Ob der Benutzer sich anmelden kann
4. Klicken Sie auf **Speichern** oder auf **Speichern und einladen**, um zusätzlich die Einladung zu senden. Siehe [Einladungen](#einladungen).

Wenn Sie einen Benutzer bearbeiten, hat das Fenster zwei Reiter: **Identität**, mit den Feldern oben und den Rollen, und **Datenzugriff**, der die Person auf einen Teil des Budgets und der Verträge begrenzt. Ein einziges **Speichern** schreibt beide. Der Reiter **Datenzugriff** ist für Personen mit Zugriff auf alle Daten sichtbar, bei den Konten anderer. Siehe [Datenzugriff](data-access.md).

## Einladungen

**Einladung senden**, **Einladen** und **Speichern und einladen** senden der Person nach einer Bestätigung eine Einladung per E-Mail.

Eine Person kann bis zu 500 Einladungen pro Stunde senden. In der Cloud kann ein Arbeitsbereich bis zu 1.000 senden. Ist die Grenze erreicht, gibt **Einladen** an, wie viele Personen eingeladen wurden, und nennt die übrigen. Sie bleiben ausgewählt: Klicken Sie eine Stunde später erneut auf **Einladen**.

In einem Arbeitsbereich ohne Single Sign-On enthält die Einladung einen Link zum Festlegen eines Passworts. Der Link ist standardmäßig 7 Tage gültig; eine neue Einladung sendet einen neuen Link.

In einem Arbeitsbereich, in dem [Microsoft Entra ID](authentication.md#microsoft-entra-id) verbunden oder [OpenID Connect](authentication.md#openid-connect) eingeschaltet ist, fragt die Bestätigung außerdem, wie sich die Person anmelden wird:

| Auswahl | Die Einladung |
|--------|----------------|
| **Mit Microsoft** (Standard) | Bittet die Person, den Arbeitsbereich zu öffnen und **Mit Microsoft anmelden** zu wählen. Sie enthält keinen Passwort-Link. Die erste Anmeldung mit Microsoft verknüpft das Konto mit ihrer Microsoft-Identität und aktiviert es. |
| **Mit Keycloak** (Standard, mit dem Namen Ihres OpenID Connect-Servers) | Dasselbe mit Ihrem eigenen Server: Die Person wählt dessen Schaltfläche auf der Anmeldeseite. |
| **Mit einem Passwort** | Enthält den Link zum Festlegen eines Passworts, standardmäßig 7 Tage gültig, wie in einem Arbeitsbereich ohne Single Sign-On. Für Personen außerhalb Ihres Verzeichnisses, etwa Berater. |

Das Konto zeigt **Eingeladen** bis zur ersten Anmeldung der Person. Das gilt auch für ein als **Aktiviert** erstelltes Konto, wenn die Person zur Anmeldung mit Single Sign-On eingeladen wird, kein Passwort hat und sich noch nie angemeldet hat. Ein Link zum Zurücksetzen des Passworts, gesendet über **Passwort-Zurücksetzung senden** oder von der Anmeldeseite, bleibt standardmäßig 1 Stunde gültig. Die Installation legt beide Dauern auf ihrer Seite [Sicherheit](security.md) fest. Eine Änderung der E-Mail-Adresse der Person macht die an die frühere Adresse gesendeten Links ungültig: Senden Sie einen neuen Link an die neue Adresse.

Es gilt immer nur ein Zugang: Eine Einladung **Mit Microsoft** oder mit Ihrem eigenen Server macht die Passwort-Links ungültig, die der Person zuvor gesendet wurden, sowohl den Link einer Einladung mit Passwort als auch einen Link zum Zurücksetzen des Passworts. Ein ungültig gewordener Link wird abgelehnt, wie ein abgelaufener.

## Mehrfach-Rollenzuweisung

Benutzern können mehrere Rollen zugewiesen werden. Ihre effektiven Berechtigungen sind die Kombination aller zugewiesenen Rollen: wenn eine Rolle Zugriff auf eine Ressource gewährt, hat der Benutzer diesen Zugriff.

Das Entfernen aller Rollen löscht das Konto nicht. Der Benutzer fällt auf die Systemrolle **Kontakt** zurück, behält keinen Zugriff und erscheint im Grid mit dem Status **Zugriff ausstehend**. Sie können Ihre eigene letzte Rolle nicht entfernen und sperren sich damit nicht selbst aus.

## Aktivierte und deaktivierte Benutzer

Ihr Abonnement umfasst **unbegrenzte Nutzer**. Der Schalter **Aktiviert** legt fest, wer sich anmelden kann:
- **Aktivierte Benutzer**: Können sich anmelden und Kadratis nutzen
- **Deaktivierte Benutzer**: Behalten ihre Daten, können sich aber nicht mehr anmelden
- Schalten Sie den **Aktiviert**-Schalter beim Bearbeiten eines Benutzers um, um den Zugriff zu steuern

## Von Microsoft Entra verwaltete Benutzer

Konten mit dem Kontotyp **Microsoft Entra** gehören Ihrem Verzeichnis. Ihr Profil wird zu zwei Zeitpunkten aus Entra aktualisiert:

- **Bei jeder Anmeldung**, aus dem eigenen Microsoft-Profil der Person
- **Jede Nacht**, durch die tägliche Verzeichnissynchronisierung, sofern ein Microsoft Entra-Administrator sie genehmigt hat. Siehe [Authentifizierung](authentication.md).

Beide aktualisieren dieselben Felder: Vorname, Nachname, Position, Geschäftstelefon, Mobiltelefon sowie Abteilung und Unternehmen, die nach Namen mit bereits in Kadratis vorhandenen Datensätzen abgeglichen werden. Leere Werte im Verzeichnis löschen niemals das, was in Kadratis gespeichert ist.

Personen, die zugleich Mitwirkende sind, erhalten mit der nächtlichen Synchronisierung auch ihren **Vorgesetzten** aus dem Verzeichnis. Kadratis gleicht den in Entra hinterlegten Vorgesetzten mit dessen Kadratis-Konto ab und trägt ihn im Profil des Mitwirkenden ein, wo das Feld schreibgeschützt wird. Ein Vorgesetzter ohne Kadratis-Konto wird von einer späteren Synchronisierung nachgetragen. Siehe [Mitwirkende](portfolio-team-members.md).

Beim Bearbeiten eines solchen Benutzers sind die Felder E-Mail, Name, Position und Telefon gesperrt, mit dem Hinweis:

> Dieser Benutzer wird von Microsoft Entra ID verwaltet und kann hier nicht bearbeitet werden. Zuletzt aus Microsoft Entra synchronisiert: {Datum}

Rollen, Unternehmen, Abteilung und den Aktiviert-Schalter können Sie weiterhin verwalten.

An ein Microsoft Entra-Konto kann weder eine Einladung noch eine Passwort-Zurücksetzung gesendet werden. Ein Passwort, das es vor der Verknüpfung hatte, bleibt gültig. **Von Microsoft trennen** im Zeilenmenü macht es wieder zu einem lokalen Konto.

Wenn jemand aus Ihrem Verzeichnis entfernt wird oder sein Verzeichniskonto deaktiviert wird, deaktiviert die nächtliche Synchronisierung sein Kadratis-Konto. Die Person wird sofort abgemeldet und ihre Daten bleiben erhalten.

## Just-in-time-Anmeldung mit Microsoft

Wenn Single Sign-On verbunden ist, erhält eine Person, die sich zum ersten Mal mit Microsoft anmeldet, automatisch ein Kadratis-Konto. Existiert bereits ein Konto mit derselben E-Mail-Adresse, sendet Kadratis stattdessen einen Bestätigungslink an diese Adresse. Die E-Mail nennt das Microsoft-Konto, das ihn angefordert hat, und eine weitere Anmeldung innerhalb von 5 Minuten sendet keinen neuen Link. Das Konto wird mit der Microsoft-Identität verknüpft, sobald die Person über diesen Link bestätigt, innerhalb der Gültigkeitsdauer eines Links zum Zurücksetzen des Passworts (standardmäßig 1 Stunde), und behält sein Passwort. Ein Konto mit dem Status **Eingeladen**, das noch kein Passwort hat, wird bei der ersten Anmeldung mit Microsoft ohne Bestätigungslink verknüpft und aktiviert. Ein anderes Konto mit dem Status **Eingeladen** wird bei der nächsten Anmeldung mit Microsoft aktiviert. Ein Konto, das bereits mit einer anderen Microsoft-Identität verknüpft ist, behält diese Verknüpfung. Ohne E-Mail-Dienst kann ein bestehendes Konto auf diese Weise nicht verknüpft werden.

Ein neues Konto startet mit der Systemrolle **Kontakt** und ohne Berechtigungen. Die Person sieht eine Seite mit dem Hinweis:

> Ihr Konto hat noch keinen Zugriff. Bitten Sie Ihren Administrator, Ihnen Zugriff zu gewähren.

Administratoren erhalten in diesem Fall eine E-Mail. Um der Person Zugriff zu geben, öffnen Sie **Administration → Benutzer**, suchen Sie sie über den Status **Zugriff ausstehend** und weisen Sie eine Rolle zu.
## Anmeldung mit OpenID Connect

Ist [OpenID Connect](authentication.md#openid-connect) eingeschaltet, folgen erste Anmeldungen denselben Regeln: Eine neue Person erhält ein Konto mit der Rolle **Kontakt**, ein bestehendes Konto wird nach einer Bestätigung per E-Mail verknüpft, und ein **eingeladenes** Konto ohne Passwort wird sofort verknüpft.

Drei Punkte unterscheiden sich von Microsoft Entra:

- Kadratis übernimmt vom Server nur Vor- und Nachnamen, wenn das Konto keine hat. Alle Felder bleiben hier änderbar.
- Nachts läuft keine Synchronisierung. Verlässt jemand das Unternehmen, deaktivieren Sie sein Konto in Kadratis.
- Ein Konto, das mit der falschen Person oder mit einem auf dem Server neu angelegten Konto verknüpft ist, lösen Sie mit **Vom Single Sign-On trennen**.

Ein verknüpftes Konto kann weder eine Einladung noch einen Link zum Zurücksetzen des Passworts erhalten. Ein Passwort, das es vor der Verknüpfung hatte, bleibt gültig. Siehe [Was mit den Konten geschieht](on-premise/sso-openid-connect.md#accounts).
