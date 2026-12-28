# Sicherheit

Die Seite Sicherheit legt fest, wie lange eine Sitzung ohne Aktivität geöffnet bleibt, wie lange die Links gültig sind, die Kadratis per E-Mail sendet, und wie lange Anmeldeereignisse im Audit-Protokoll aufbewahrt werden.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Installation → Sicherheit**
- Route: `/admin/installation/security`
- Zugriff: auf einer On-Premise-Installation die Rolle **Administrator** mit Zugriff auf alle Daten; im gehosteten Dienst der Plattformadministrator, auf dem Plattform-Host. Alle anderen sehen die Seite Zugriff verweigert.

Im gehosteten Dienst gelten die Dauern für alle Arbeitsbereiche der Plattform.

## Sitzungen und Links

Jede Dauer besteht aus einer ganzen Zahl und einer Einheit: Minuten, Stunden oder Tage. Ein leeres Feld verwendet den Standardwert, der grau angezeigt wird. Eine Dauer wird gespeichert, wenn Sie das Feld verlassen (die Zahl und ihre Einheit zusammen) oder **Eingabe** drücken, ohne Neustart. **Esc** verwirft eine noch nicht gespeicherte Änderung.

| Einstellung | Was sie festlegt | Standard | Zulässig |
|-------------|------------------|----------|----------|
| **Inaktivität bis zur Abmeldung** | Wie lange eine Sitzung ohne Aktivität geöffnet bleibt. Danach meldet sich die Person erneut an. | 4 Stunden | 15 Minuten bis 30 Tage |
| **Link zum Zurücksetzen des Passworts** | Wie lange ein Link zum Wählen eines neuen Passworts gültig bleibt. Dieselbe Dauer gilt für den Link, der die Verknüpfung eines Single-Sign-On-Kontos mit einem bestehenden Konto bestätigt. | 1 Stunde | 5 Minuten bis 7 Tage |
| **Einladungslink** | Wie lange der Link zum Festlegen eines Passworts in einer Einladung gültig bleibt. | 7 Tage | 1 Stunde bis 30 Tage |

Ein Wert außerhalb dieser Grenzen wird unter dem Feld abgelehnt und nicht gespeichert.

Legen Sie die Inaktivität länger fest als die Lebensdauer des Zugriffstokens (`JWT_ACCESS_TOKEN_TTL`, standardmäßig 15 Minuten). Bei einer kürzeren Inaktivität kann eine Sitzung enden, bevor der Browser sie verlängert, auch während die Person arbeitet.

### Was eine Änderung bewirkt

Eine neue Dauer gilt für die danach gesendeten Links und für jede Sitzung bei ihrer nächsten Verlängerung. Was bereits geöffnet oder gesendet ist, ändert sich nicht:

- Ein bereits gesendeter Link behält die Dauer, mit der er gesendet wurde. Die E-Mail, die ihn enthält, nennt diese Dauer.
- Eine laufende Sitzung übernimmt die neue Inaktivität bei ihrer nächsten Verlängerung, innerhalb der Lebensdauer des Zugriffstokens. Eine bereits inaktive Sitzung behält ihre Frist.
- Die Änderung schließt keine Sitzung.

## Aufbewahrung

**Anmeldeereignisse** legt fest, wie lange Anmelde- und Sitzungsereignisse (Anmeldung, fehlgeschlagene Anmeldung, Abmeldung, Zurücksetzen des Passworts) im [Audit-Protokoll](audit-log.md) bleiben. Der Standardwert ist 365 Tage; zulässig sind 30 bis 3.650 Tage. Andere Einträge des Audit-Protokolls, einschließlich der Änderung dieser Einstellung, sind nicht betroffen.

Das Feld wird gespeichert, wenn Sie es verlassen. Eine kürzere Aufbewahrung als die geltende verlangt zuerst eine Bestätigung: Die Ereignisse, die älter als die neue Aufbewahrung sind, werden in der folgenden Nacht von der Aufgabe `auth-event-retention` gelöscht (siehe [Geplante Aufgaben](scheduled-tasks.md)) und können nicht wiederhergestellt werden. **Abbrechen** oder **Esc** behält den gespeicherten Wert. Eine längere Aufbewahrung wird ohne Bestätigung gespeichert und bringt nichts bereits Gelöschtes zurück.

## Einstellungen aus der Konfigurationsdatei

Die Konfigurationsdatei hat Vorrang. Setzt sie `JWT_REFRESH_TOKEN_TTL`, `PASSWORD_RESET_TTL` oder `INVITE_LINK_TTL`, zeigt das passende Feld den Wert der Datei, gesperrt, mit **In der Konfigurationsdatei festgelegt**. Ein Wert, den keine Einheit ganzzahlig darstellt, wird in Sekunden angezeigt. Um ihn auf dieser Seite festzulegen, entfernen Sie die Zeile aus der Datei und starten Kadratis neu. Ein Wert, den die Datei setzt, den Kadratis aber nicht lesen kann (`0`, eine negative Dauer, ein unbekanntes Format), wird ignoriert: Das Feld weist darauf hin, der auf dieser Seite festgelegte Wert oder der Standardwert gilt, und die API schreibt beim Start eine `[CONFIG]`-Warnung. Die Variablen sind unter [On-Premise-Konfiguration](on-premise/configuration.md#optional-erweitert) beschrieben.

Die Aufbewahrung der Anmeldeereignisse hat keine Variable in der Datei.

## Was in der Konfigurationsdatei bleibt

- Die Lebensdauer des Zugriffstokens (`JWT_ACCESS_TOKEN_TTL`).
- Im gehosteten Dienst das CAPTCHA der öffentlichen Formulare (`CAPTCHA_MODE` und die Turnstile-Schlüssel).
- Die Tage, die eine Kad-Unterhaltung nach Ablauf ihrer Aufbewahrung behalten wird, bevor sie gelöscht wird (`AI_RETENTION_PURGE_GRACE_DAYS`).

## Audit

Jede Änderung wird im Audit-Protokoll erfasst, mit den geänderten Einstellungen: die Dauern in Sekunden, die Aufbewahrung in Tagen. Eine abgebrochene Bestätigung erfasst nichts.
