# Branding

Verwenden Sie die Branding-Seite, um Ihre Unternehmensidentität in Kadratis anzuwenden. Sie legen hier den Namen des Arbeitsbereichs, das Logo und die Primärfarben fest, und die Änderung ist für jeden Benutzer auf Ihrem Mandanten beim nächsten Neuladen der Seite sichtbar.

## Wo Sie es finden

- Modul: **Administration**-Menü → **Branding**
- Route: `/admin/branding`
- Berechtigung: `organization:reader` zum Anzeigen, `organization:admin` zum Ändern. Ein Leser sieht dieselben Felder, ausgegraut, ohne Schaltfläche
- Nur auf Mandanten-Hosts verfügbar (nicht auf dem Plattform-Admin-Host)

Änderungen gelten nur für Ihren aktuellen Mandanten.

## Was Sie anpassen können

Die Seite hat das Feld **Name des Arbeitsbereichs** und zwei Abschnitte, **Logo** und **Primärfarben**. Logo und Farben sind optional. Ohne eigenes Logo zeigt die Kopfzeile das Kadratis-Logo. Ohne eigene Farben verwendet Kadratis die Standard-Themenfarben.

- **Name des Arbeitsbereichs**
  - Kennzeichnet Ihren Arbeitsbereich in der Kopfzeile, im Browser-Tab, in E-Mails und in KI-Werkzeugen (siehe [Wo der Name des Arbeitsbereichs erscheint](#wo-der-name-des-arbeitsbereichs-erscheint))
  - 1 bis 120 Zeichen
  - Die Adresse des Arbeitsbereichs bleibt unverändert
- **Logo**
  - Erscheint in der oberen App-Leiste (wenn angemeldet)
  - Erscheint in der Kopfzeile der Anmeldeseite
  - Ein optionales zweites Logo für den Dunkelmodus
  - Ohne eigenes Logo das Kadratis-Logo, in seiner hellen oder dunklen Fassung
  - **Namen des Arbeitsbereichs verwenden** zeigt den Namen anstelle jedes Logos
- **Primärfarben**
  - Eine Primärfarbe für den **Light-Modus**
  - Eine Primärfarbe für den **Dark-Modus**
  - Wird von der App-Leiste, primären Schaltflächen und Links verwendet

## Name des Arbeitsbereichs

Geben Sie den Namen ein. Er wird nach einer kurzen Tipppause gespeichert oder wenn Sie das Feld verlassen. Ein leerer Name oder einer mit mehr als 120 Zeichen wird nicht gespeichert: Der Fehler bleibt unter dem Feld, bis Sie ihn korrigieren.

**Standard-Erscheinungsbild wiederherstellen** lässt den Namen unverändert. Die Aktion entfernt die Logos und die benutzerdefinierten Farben und deaktiviert **Namen des Arbeitsbereichs verwenden**.

## Wo der Name des Arbeitsbereichs erscheint

- **Kopfzeile der App und Anmeldeseite**: Wenn **Namen des Arbeitsbereichs verwenden** aktiviert ist, zeigt die Kopfzeile den Namen anstelle des Logos, und die Anmeldeseite zeigt das Kadratis-Symbol und den Namen.
- **Browser-Tab**: Der Titel des Tabs ist der Name. Eine Projekt-, Anfrage-, Aufgaben- oder Budgetzeilenseite zeigt zuerst den Datensatz, zum Beispiel `PRJ-3 Neues ERP | Acme`.
- **Installierte App**: Wenn jemand Kadratis auf einem Telefon oder einem Computer installiert, trägt die App den Namen.
- **E-Mails**: Die Kopfzeile zeigt den Namen, wenn **Namen des Arbeitsbereichs verwenden** aktiviert ist, sonst Ihr Logo oder das Kadratis-Logo. Die Betreffzeilen der E-Mails zum Zurücksetzen des Passworts, zur Einladung, zum wöchentlichen Rückblick und zum Zurücksetzen des Arbeitsbereichs tragen den Namen, zum Beispiel „Passwort für Acme zurücksetzen“. Die Schaltfläche des wöchentlichen Rückblicks lautet „Acme öffnen“. In der Cloud lautet der Absendername „Acme via Kadratis“. On-Premise ist der Absender der in der Installation festgelegte (`SMTP_FROM`).
- **KI-Werkzeuge**: Wenn sich ein KI-Werkzeug (Claude, ChatGPT und andere) über den MCP-Server verbindet, zeigt die Autorisierungsseite den Namen, und das Werkzeug zeigt ihn als Servernamen.

Ohne Namen oder mit dem On-Premise-Standardnamen „My Organization“ zeigen diese Stellen „Kadratis“.

## Logo-Einrichtung

### Unterstützte Dateien

- Formate: `PNG`, `JPG/JPEG`, `GIF`, `WEBP`
- Maximale Größe: `20 MB`
- Eine Datei, deren Inhalt kein Bild in einem dieser Formate ist, wird abgelehnt, unabhängig von ihrem Namen.

### Empfohlenes Logo-Format

- Verwenden Sie ein breites, horizontales Logo (transparenter Hintergrund bevorzugt).
- Halten Sie wichtige Inhalte zentriert: der Kopfzeilenbereich ist kompakt.
- Für eine scharfe Darstellung verwenden Sie mindestens etwa die 2-fache Anzeigegröße (z. B. `280x72` oder höher).

### So legen Sie es fest

Der Abschnitt zeigt eine helle und eine dunkle Kopfzeilenvorschau, jede mit eigenen Schaltflächen **Logo hochladen** und **Logo entfernen**. Ohne eigenes Logo zeigen die Vorschauen das Kadratis-Logo.

1. Klicken Sie unter der hellen Vorschau auf **Logo hochladen** und wählen Sie Ihre Datei aus. Das Logo wird veröffentlicht, sobald Sie es auswählen.
2. Wenn Ihr Logo auf dunklem Hintergrund schlecht lesbar ist (zum Beispiel dunkler Text), laden Sie unter der dunklen Vorschau eine zweite Version hoch.
3. Mit einem Logo für den Hellmodus und ohne Logo für den Dunkelmodus bestimmt **Logo des Hellmodus verwenden**, was der Dunkelmodus zeigt: das Logo des Hellmodus, wenn es aktiviert ist, das dunkle Kadratis-Logo, wenn es deaktiviert ist. Der Schalter erscheint nur in diesem Fall.
4. Prüfen Sie beide Vorschauen.

Um den Namen des Arbeitsbereichs anstelle jedes Logos zu zeigen, aktivieren Sie **Namen des Arbeitsbereichs verwenden**. Die Wahl gilt sofort für die Kopfzeile und die E-Mails; die Anmeldeseite zeigt das Kadratis-Symbol und den Namen. Solange sie aktiviert ist, sind die Logofelder und der Schalter für den Dunkelmodus ausgegraut, der Hinweis neben dem Kästchen sagt warum, und Ihre Logos bleiben gespeichert, bis Sie sie wieder deaktivieren.

Eine Datei über 20 MB wird vor dem Senden abgelehnt. Eine abgelehnte Datei lässt das aktuelle Logo an seinem Platz, mit dem Grund unter seiner Vorschau.

Um ein Logo zu entfernen, klicken Sie unter seiner Vorschau auf **Logo entfernen**. Es wird sofort entfernt, und das andere Logo bleibt.

Der Dunkelmodus zeigt das Logo für den Dunkelmodus, wenn es eines gibt. Der Hellmodus zeigt das Logo des Hellmodus. Jeder Modus ohne eigenes Logo zeigt das Kadratis-Logo dieses Modus: Mit nur einem Logo für den Dunkelmodus zeigt der Hellmodus das Kadratis-Logo. E-Mails verwenden immer das Logo des Hellmodus oder das Kadratis-Logo, da ihr Hintergrund hell ist.

## Einrichtung der Primärfarbe

Sie können Farben für **Primärfarbe Hellmodus** und **Primärfarbe Dunkelmodus** unabhängig festlegen. Jede Farbe bietet vier Möglichkeiten, einen Wert einzugeben:

- Hex-Eingabe (`#RRGGBB`), gespeichert, wenn Sie das Feld verlassen. Ein Wert in einem anderen Format wird nicht gespeichert, und der Fehler bleibt unter dem Feld.
- Ein Farbauswahldialog (Palettensymbol), gespeichert, wenn sich die Auswahl schließt
- Voreingestellte Paletten-Chips (eine kuratierte Reihe pro Modus), beim Klick gespeichert
- Eine Aktion **Leeren**, um den benutzerdefinierten Wert zu entfernen, beim Klick gespeichert

### Light/Dark-Verhalten

- **Primärfarbe Hellmodus** wird im Light-Modus verwendet.
- **Primärfarbe Dunkelmodus** wird im Dark-Modus verwendet.
- Wenn nur ein Modus eine Farbe hat, verwendet Kadratis diese Farbe im anderen Modus als Fallback.
- Wenn beide Felder leer sind, verwendet Kadratis seine Standard-Themenfarben.

### Kontrastwarnung

Nachdem Sie Farben ausgewählt haben, bewertet die Seite, wie lesbar Text vor dem gewählten Hintergrund ist. Wenn der Kontrast für einen der Modi unter den lesbaren Schwellenwert fällt, erscheint eine beratende Warnung mit dem Kontrastverhältnis.

Die Warnung blockiert nichts: Die Farben werden gespeichert. Niedriger Kontrast bedeutet normalerweise weißen Text auf einer hellen Farbe oder dunklen Text auf einer gesättigten Farbe, was beides in echten Oberflächen ermüdend zu lesen wird.

## Speichern und Wiederherstellen

Jedes Feld speichert sich selbst, ohne Schaltfläche zum Speichern: der Name nach einer Tipppause oder wenn Sie das Feld verlassen, eine eingegebene Farbe, wenn Sie das Feld verlassen, ein Logo, sobald Sie es auswählen, und ein Paletten-Chip, **Leeren**, die Farbauswahl, der Schalter für den Dunkelmodus und **Namen des Arbeitsbereichs verwenden** sofort. Neben dem Seitentitel zeigt die Seite **Wird gespeichert…**, dann **Gespeichert**. Ein abgelehnter Wert kehrt zum gespeicherten zurück, mit dem Grund unter seinem Feld.

**Standard-Erscheinungsbild wiederherstellen** oben auf der Seite entfernt beide Logos und löscht die eigenen Farben, der Dunkelmodus verwendet wieder das Logo des Hellmodus, und **Namen des Arbeitsbereichs verwenden** wird deaktiviert: Die Kopfzeile zeigt das Kadratis-Logo. Der Name des Arbeitsbereichs bleibt. Die Aktion fragt zuerst um Bestätigung und erscheint nur, wenn etwas vom Standard abweicht.

Jede Änderung wird im **Audit-Protokoll** des Arbeitsbereichs festgehalten: wer was geändert hat, mit dem Wert davor und danach. Ein durch eine andere Datei ersetztes Logo wird als ersetzt festgehalten. Dateinamen und Speicherorte werden nicht festgehalten.

## Tipps

- **In beiden Themes testen**: Wechseln Sie nach einer Änderung zwischen Light- und Dark-Theme. Die gleiche Markenfarbe funktioniert selten in beiden Modi.
- **Transparenten Hintergrund bevorzugen**: Einfache Logos mit transparentem Hintergrund ergeben die sauberste Kopfzeilen-Darstellung, besonders im Dark-Modus.
- **Verwenden Sie Wiederherstellen bewusst**: Es entfernt sowohl die Logos als auch alle benutzerdefinierten Farben in einem Schritt. Um eine einzelne Änderung zurückzunehmen, geben Sie den vorherigen Wert erneut ein.
- **Markenfarben sind für Akzente**: Kadratis verwendet die Primärfarbe in App-Leisten, primären Schaltflächen und Links. Wählen Sie etwas, das in Schaltflächengröße sauber lesbar ist, nicht nur auf einer Marketing-Website.
