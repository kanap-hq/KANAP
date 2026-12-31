# Kad-Einstellungen

Diese Seite steuert den [Kad-Chat-Assistenten](ai-assistant.md): mit welchem KI-Modell er spricht, ob Chat und MCP-API eingeschaltet sind, wie lange Gespräche aufbewahrt werden und welche Schlüssel und Verbindungen externen MCP-Clients Zugriff auf Ihre Daten gewähren. Jedes Feld wird gespeichert, sobald Sie es ändern (siehe [Speichern](#saving)). Es ist ein auf den Chat ausgerichteter Bildschirm. Die Modelle selbst (Anbieter, Schlüssel, Preise) werden einmalig auf der Seite [KI-Modelle](ai-models.md) definiert, und jeder [KI-Agent](agents-workspace.md) wählt sein eigenes Modell auf seiner Registerkarte Einstellungen. Was Sie hier ändern, wirkt sich also nicht darauf aus, wie die Agenten arbeiten.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Künstliche Intelligenz → Kad**
- Route: `/admin/ai`
- Berechtigung: `ai_settings:admin`
- Feature-Flag: erfordert, dass die Oberfläche für die KI-Einstellungen aktiviert ist. Wenn sie deaktiviert ist, zeigt die Seite einen Hinweis an („KI-Einstellungen sind für diese Instanz deaktiviert.“) und es sind keine Steuerelemente verfügbar.

---

## Modell

### Von Kad verwendetes Modell

Eine einzige Auswahlliste entscheidet, welches Modell Chat-Fragen beantwortet:

- **Standardmodell (*Name*)**: der Organisationsstandard von der Seite [KI-Modelle](ai-models.md), namentlich genannt, damit Sie sehen, was Sie bekommen. Das ist die erste Option und in aller Regel die richtige: Lassen Sie sie stehen, und Kad folgt dem Standard, wohin Sie ihn auch verschieben.
- **Inklusives Kadratis-Modell**: erscheint anstelle der obigen Option, wenn kein Standard gesetzt ist, im gehosteten Dienst. Kad läuft dann auf dem Modell, das in Ihrem Abonnement enthalten ist, innerhalb seines monatlichen Nachrichtenkontingents. Ein Administrator bestätigt zuvor den Anbieter und den Ort, an dem er Daten verarbeitet: siehe [Das inklusive Kadratis-Modell bestätigen](#das-inklusive-kanap-modell-bestatigen).
- **Kein Modell konfiguriert**: erscheint, wenn es weder einen Standard *noch* ein inklusives Modell gibt, also im On-Premise-Fall. Beachten Sie: Diese Option zeigt weiterhin *Kein Modell konfiguriert* an, bis irgendein Modell als Organisationsstandard mit dem Stern markiert ist, selbst wenn Sie längst mehrere registriert haben: sie beschreibt den Rückfall, nicht Ihre Modellliste.
- **Jedes aktive Modell namentlich**: heftet Kad an ein bestimmtes Modell, unabhängig vom Standard. Archivierte Modelle werden nicht angeboten.

Im gehosteten Dienst steht unter der Auswahlliste *Kad verwendet nicht das inklusive Kadratis-Modell.*, wenn die angezeigte Option Kad auf einem Ihrer eigenen Modelle laufen lässt: dem Standardmodell oder einem namentlich gewählten Modell. Die Zeile folgt der Auswahl. Auf der Seite [KI-Modelle](ai-models.md) zeigt das inklusive Modell dann **Nicht verwendet**, wenn auch kein Agent darauf läuft.

Es gibt also zwei Wege, den Chat zum Laufen zu bringen: Markieren Sie auf der Seite [KI-Modelle](ai-models.md) einen Standard mit dem Stern und lassen Sie diese Auswahlliste auf der ersten Option stehen, oder wählen Sie hier ein Modell namentlich aus. Das Anheften hier funktioniert unabhängig davon, ob ein Standard existiert.

Das Hilfesymbol neben der Bezeichnung nennt die Seite **KI-Modelle**, aus der jede Option dieser Liste stammt. Anbieter, Endpunkt oder API-Schlüssel tragen Sie hier nicht mehr ein, und einen separaten Multimodal-Schalter gibt es ebenfalls nicht mehr: ob ein Modell Bilder lesen kann, ist eine Eigenschaft des Modells und wird einmalig in dessen Editor festgelegt.

### Das inklusive Kadratis-Modell bestätigen { #das-inklusive-kanap-modell-bestatigen }

Im gehosteten Dienst bestätigt ein Administrator, welcher Anbieter Ihre Daten erhält, bevor Kad oder ein Agent das inklusive Modell nutzt. Bis dahin warten beide.

Wenn Kad oder ein Agent ohne eigenes Modell auf dem inklusiven Modell laufen würde, erscheint im Bereich **Modell** eine Statuszeile. Sie nennt den Anbieter und den Ort, an dem er Daten verarbeitet, zum Beispiel *Inklusives Kadratis-Modell: Anthropic (Verarbeitungsort: Vereinigte Staaten)*. Daneben steht **Bestätigung erforderlich** oder **Bestätigt**. Unter der Zeile sehen Sie, wer wann bestätigt hat. Nutzen Kad und alle Ihre Agenten Modelle, die Sie selbst angelegt haben, erscheint die Zeile nicht und es gibt nichts zu bestätigen.

Eine Bestätigung deckt ab, was diese Funktionen an den Anbieter senden: die Fragen, die Benutzer Kad stellen, die Fragen, an denen Agenten arbeiten, und die Kadratis-Daten, die sie zur Antwort lesen.

- **Bestätigen** speichert Ihre Bestätigung. Kad wird dadurch nicht eingeschaltet.
- **Chat aktivieren** verlangt die Bestätigung, solange sie fehlt. Schalten Sie ihn ein: Ein Fenster zeigt den Anbieter und den Verarbeitungsort, bevor etwas gespeichert wird. **Bestätigen und aktivieren** speichert die Bestätigung und schaltet den Chat ein. Schließen Sie das Fenster, wird nichts gespeichert und der Chat bleibt aus. Das Fenster verweist außerdem auf die Seite [KI-Modelle](ai-models.md), falls Sie lieber ein eigenes Modell verwenden.
- Solange die Bestätigung fehlt, zeigt die Seite von Kad ein Kästchen anstelle des Nachrichtenfelds. Setzt ein Administrator der Kad-Einstellungen das Häkchen, wird die Bestätigung gespeichert und Kad eingeschaltet. Siehe [Kad](ai-assistant.md#included-model-acceptance).
- **Zurückziehen** entfernt die Bestätigung nach einer zweiten Rückfrage. KI-Funktionen, die das inklusive Modell verwenden, stoppen, bis ein Administrator erneut bestätigt. Kad bleibt eingeschaltet und zeigt seinen Benutzern einen Hinweis.
- Eine erneute Bestätigung wird verlangt, wenn sich der Anbieter, seine Verbindungsadresse, der angezeigte Name oder der Verarbeitungsort ändert. Ein neues Modell desselben Anbieters verlangt sie nicht. Ändert sich der Anbieter, während Ihr Fenster offen ist, zeigt das Fenster den neuen und bittet Sie, ihn zu prüfen.
- Kad und Agenten, die auf einem von Ihnen angelegten Modell laufen, brauchen keine Bestätigung. Auch über MCP verbundene externe Assistenten hängen nicht davon ab, weil MCP nichts an das inklusive Modell sendet.

In einer On-Premise-Installation gibt es kein inklusives Modell, dieser Abschnitt gilt dort nicht.

### Integrierte Nutzung

Wenn Kad auf dem Inklusiven Kadratis-Modell läuft (keine ausdrückliche Wahl, kein Organisationsstandard), erscheint im Bereich **Modell** ein Block **Integrierte Nutzung** mit:

- Der Anzahl der in diesem Monat verbrauchten Nachrichten im Vergleich zum Limit, mit einem Fortschrittsbalken, der ab drei Vierteln bernsteinfarben und kurz vor dem Limit rot wird
- Dem Datum, an dem das Kontingent zurückgesetzt wird
- Im Hilfesymbol neben **Integrierte Nutzung** einem Hinweis, dass eigene API-Schlüssel die Obergrenze aufheben

Der Chat und die Agenten dieses Arbeitsbereichs teilen sich das Kontingent. Eine Nachricht ist eine Chat-Frage oder ein von einem Agenten geprüftes Ticket. Anfragen externer Assistenten über MCP zählen nicht. Eine ausgelastete Agentenflotte verbraucht es schneller; wenn Sie also diesen Balken beobachten, behalten Sie auch die Seite [Nutzung & Kosten](ai-usage.md) im Auge.

### Anbieterstatus

Unter der Auswahlliste zeigt **Anbieter bereit** oder **Anbieter unvollständig**, ob das Modell, auf das Kad auflöst, tatsächlich nutzbar ist. Solange nur die Bestätigung des inklusiven Modells fehlt, ist diese Zeile ausgeblendet und die Statuszeile oben tritt an ihre Stelle.

Fehlt etwas, nennt eine Liste darunter die Ursachen: ein unvollständiges Modell oder gar kein Modell. Behoben wird das in der Regel auf der Seite [KI-Modelle](ai-models.md) und nicht hier.

---

## Funktionen

Der Bereich **Funktionen** schaltet die optionalen KI-Oberflächen um:

- **Chat aktivieren**: schaltet den In-App-Chat-Arbeitsbereich für Endbenutzer ein oder aus. Er lässt sich nicht einschalten, solange der Bereich **Modell** **Anbieter unvollständig** meldet: Die Änderung wird abgelehnt, die Ablehnung erscheint unter dem Schalter, und Sie beheben die Ursachen zuerst auf der Seite [KI-Modelle](ai-models.md). Eine fehlende Bestätigung des inklusiven Modells ist die Ausnahme: Dann öffnet das Einschalten des Chats das Bestätigungsfenster. Solange der Anbieter unvollständig ist, werden nur zwei Änderungen abgelehnt: das Einschalten des Chats und die Wahl eines nicht nutzbaren Modells. Alle anderen Felder werden weiterhin gespeichert.
- **MCP aktivieren**: schaltet die MCP-API für externe Clients ein oder aus. Sie wartet nicht auf die Bestätigung des inklusiven Modells. MCP-Anfragen zählen nicht zum monatlichen Kontingent.
- **Websuche**: ermöglicht es dem Kad-Chat-Assistenten, das Web zu durchsuchen. Dafür braucht die Installation einen Schlüssel für die Websuche. Ohne ihn ist der Schalter ausgegraut, und sein Info-Symbol sagt, dass die Websuche auf dieser Installation nicht verfügbar ist. Das Einschalten wird sofort gespeichert, ohne Test des Schlüssels. Dieser Schalter gilt für den **Chat-Assistenten** und für **Mit Kad ergänzen** bei einer [Technologie](technologies.md). KI-Agenten haben ihre eigene, unabhängige Websuche-Einstellung auf der [Registerkarte Einstellungen](agents-workspace.md) jedes Agenten, die auf derselben Konfiguration auf Instanzebene beruht.

---

## Aufbewahrung von Gesprächen

- **Dauer (Tage)**: Chat-Gespräche und ihre Nachrichten, die älter als dieser Wert sind, kommen für die automatische Bereinigung infrage. Lassen Sie das Feld leer, um sie unbegrenzt aufzubewahren.

## Speichern { #saving }

Diese Seite hat keine Schaltfläche zum Speichern. Ein Schalter oder eine Auswahl wird gespeichert, sobald Sie sie ändern. Eine Zahl wird kurz nach dem Ende der Eingabe gespeichert, oder wenn Sie das Feld verlassen. Der Kopf der Seite zeigt an, wann eine Änderung gespeichert wird und wann sie gespeichert ist.

Lehnt Kadratis eine Änderung ab, zeigt das Feld wieder den gespeicherten Wert und darunter den Grund. Beheben Sie die Ursache und ändern Sie das Feld erneut.

---

## Schlüssel für die Websuche und Grenzwerte { #web-search-key-and-limits }

In einer On-Premise-Installation sieht ein Administrator, dessen Zugriff nicht auf einen Teil der Daten beschränkt ist, zusätzlich zwei Blöcke mit der Markierung *Installation*. Sie gelten für die ganze Installation, alle Organisationen eingeschlossen. Im gehosteten Dienst legt der Plattformadministrator sie für alle Organisationen auf der KI-Seite der Plattform fest.

### Schlüssel für die Websuche

Die Karte **Schlüssel für die Websuche** im Bereich **Funktionen** enthält den Brave Search API-Schlüssel, den die Websuche verwendet. Sie finden ihn im Dashboard der Brave Search API, auf der Seite **API Keys**.

- **Testen** führt eine Suche mit dem eingegebenen Schlüssel aus, oder mit dem gespeicherten Schlüssel, wenn das Feld leer ist, und zeigt das Ergebnis.
- **Speichern** speichert den Schlüssel. Sobald ein Schlüssel gespeichert ist, lässt sich der Schalter **Websuche** einschalten.
- Um einen gespeicherten Schlüssel zu entfernen, klicken Sie auf **Ersetzen**, lassen das Feld leer und klicken auf **Speichern**.
- Stammt der Schlüssel aus `BRAVE_SEARCH_API_KEY` in der Konfigurationsdatei, ist das Feld gesperrt und nur **Testen** bleibt. Um den Schlüssel hier festzulegen, entfernen Sie diese Zeile aus der Datei und starten Sie Kadratis neu.
- Ohne `SETTINGS_ENCRYPTION_SECRET` (siehe [KI-Funktionen](on-premise/configuration.md#optional-ki-funktionen)) kann Kadratis keinen Schlüssel speichern, und die Karte weist darauf hin.

### Antworten und Ticketbilder

Der Bereich **Antworten und Ticketbilder** legt drei Werte fest:

| Feld | Bereich | Standard |
|---|---|---|
| **Maximale Länge einer Antwort von Kad (Token)** | 1.024 bis 128.000 | 16.384 |
| **Analysierte Bilder pro Ticket** | 1 bis 10 | 5 |
| **Maximale Größe eines Ticketbilds (MB)** | 1 bis 50 | 20 |

Eine Antwort, die die maximale Länge erreicht, endet dort, und Kad weist nach dem Geschriebenen darauf hin. Das Nachdenken des Modells zählt zu dieser Länge. Ein niedriger Wert kann daher keinen Platz für die eigentliche Antwort lassen.

Ein leeres Feld verwendet den Standardwert, der grau angezeigt wird. Ein Wert außerhalb seines Bereichs wird nicht gespeichert: Der Bereich erscheint unter dem Feld. Ein in der Konfigurationsdatei gesetzter Wert (`AI_CHAT_MAX_TOKENS`, `AI_AGENT_VISION_MAX_IMAGES`, `AI_AGENT_VISION_MAX_IMAGE_BYTES`) wird gesperrt angezeigt, mit *In der Konfigurationsdatei festgelegt* darunter.

### Was die Websuche an Brave sendet

Jede Websuche ruft `https://api.search.brave.com/res/v1/web/search` mit dem Schlüssel und den Wörtern der Suche auf, und mit nichts anderem aus Kadratis. Bevor die Wörter gesendet werden:

- werden sie auf 256 Zeichen gekürzt;
- werden interne Kennungen entfernt: Datensatzkennungen, Geschäftsreferenzen wie `PRJ-3`, `REQ-1`, `DOC-12` oder `T-4`, E-Mail-Adressen sowie Host- oder Asset-Namen wie `srv-paris-01`;
- wird eine Suche, in der danach kein Wort mehr übrig ist, nicht gesendet.

Eine Suche bricht nach 5 Sekunden ab. Der Schlüssel wird nie in ein Log geschrieben.

---

## MCP-Schlüssel und -Verbindungen

Externe Assistenten und IDEs greifen über das Model Context Protocol (MCP) auf Kadratis zu, mit denselben Daten, die Kad sieht. Sie verbinden sich auf eine von zwei Arten:

- **Verbindung** (OAuth): Claude, Claude Desktop, Claude Code, ChatGPT und Grok melden sich mit dem eigenen Konto des Benutzers bei Kadratis an. Niemand erstellt oder kopiert einen Schlüssel. Siehe [Einen MCP-Client verbinden](#connecting-an-mcp-client).
- **API-Schlüssel**: ein langlebiger Schlüssel für Cursor, Skripte und jeden anderen MCP-Client, der einen Header senden kann.

### Verbindung oder API-Schlüssel { #connection-or-api-key }

| | Verbindung (OAuth) | API-Schlüssel |
|---|---|---|
| Für | Jede Person, die einen KI-Assistenten mit ihrem eigenen Kadratis-Konto verwendet | Ein Skript, ein gemeinsam genutztes Werkzeug oder einen Client, der sich nicht anmelden kann |
| Clients | Claude (claude.ai), Claude Desktop, Claude Code, ChatGPT, Grok | Claude Code, Cursor, Skripte, jeder MCP-Client, der einen Header `Authorization` oder `X-API-Key` senden kann |
| Einrichtung | Serveradresse im Client einfügen, bei Kadratis anmelden, auf **Zulassen** klicken | Eine Person, die diese Seite öffnen kann, erstellt einen Schlüssel; das Geheimnis wird in den Client eingefügt |
| Liest mit | den Zugriffsrechten der angemeldeten Person | den Zugriffsrechten der Person, die den Schlüssel erstellt hat |
| Lebensdauer | 90 Tage lang still erneuert, oder kürzer, wenn **Max. Lebensdauer des Schlüssels (Tage)** kürzer ist. Danach verbindet sich der Benutzer erneut | Bis zum Widerruf oder bis **Max. Lebensdauer des Schlüssels (Tage)** |
| Netzwerk | HTTPS. Claude, Claude Desktop, ChatGPT und Grok: Kadratis aus dem Internet erreichbar. Jeder Client: Kadratis erreicht den Host des Clients über HTTPS (`claude.ai`, `chatgpt.com` oder `grok.com`) | Der Client erreicht Kadratis. Funktioniert in einem privaten Netz, auch über einfaches HTTP |
| Grenzen | Nur Clients, die ein Client-Metadatendokument veröffentlichen: Claude, ChatGPT und Grok | Von benutzerdefinierten Konnektoren in Claude und Claude Desktop nicht akzeptiert. Ein Geheimnis, das sicher aufbewahrt, rotiert und widerrufen werden muss |

Beim gehosteten Dienst ist Kadratis bereits über HTTPS aus dem Internet erreichbar: Verbindungen funktionieren ohne weitere Einrichtung. Bei einer On-Premise-Installation steht unter [KI-Assistenten über MCP verbinden](on-premise/configuration.md#connecting-ai-assistants-over-mcp), was geöffnet werden muss.

Beide Wege teilen den Rest:

- **MCP aktivieren** muss eingeschaltet sein (siehe **Funktionen** oben).
- Dieselben schreibgeschützten [Werkzeuge](#verfugbare-werkzeuge), im Rahmen der Zugriffsrechte der Person hinter dem Schlüssel oder der Verbindung.
- Eine Grenze von 60 MCP-Anfragen pro Minute für jeden Schlüssel und jede Verbindung. Darüber hinaus werden Anfragen mit einem `Retry-After`-Header abgelehnt, der die Wartezeit in Sekunden angibt.
- Dasselbe [MCP-Protokoll](#mcp-journal).

Der Bereich **MCP-Schlüssel und -Verbindungen** zeigt eine Schaltfläche **Schlüssel erstellen** (solange MCP eingeschaltet ist, für Personen mit MCP-Zugriff, siehe unten), die **Serveradresse**, mit der sich Clients verbinden (mit einer Kopierschaltfläche), die Obergrenze **Max. Lebensdauer des Schlüssels (Tage)** und eine Tabelle mit **Bezeichnung**, **Typ**, **Person**, **Erstellt**, **Läuft ab**, **Zuletzt verwendet** und **Status** (**Aktiv** oder **Widerrufen**).

Die Spalte **Typ** zeigt **API-Schlüssel** oder **Verbindung**. Eine Verbindungszeile zeigt den Namen der Anwendung und den Host, zu dem sie zurückkehrt, zum Beispiel *Claude · claude.ai*. Ein API-Schlüssel zeigt sein Präfix neben seiner Bezeichnung, zum Beispiel *Laptop · abcd1234*. **Person** nennt, wer den Schlüssel erstellt oder die Verbindung genehmigt hat.

### Einen Schlüssel erstellen

Schlüssel werden auf dieser Seite von Personen erstellt, die sie öffnen können und zusätzlich MCP-Zugriff haben (`ai_mcp:reader` oder Administrator): Nur für sie erscheint **Schlüssel erstellen**, und nur solange **MCP aktivieren** eingeschaltet ist. Ist MCP ausgeschaltet, sagt eine Zeile im Bereich, dass kein Schlüssel erstellt werden kann; vorhandene Schlüssel bleiben aufgelistet und lassen sich weiterhin widerrufen. Ein Schlüssel liest mit den Zugriffsrechten der Person, die ihn erstellt hat: Ein von einem Administrator erstellter Schlüssel liest alles, was ein Administrator sieht. Behandeln Sie ihn wie das Passwort dieser Person, und bevorzugen Sie eine Verbindung, wenn sich jeder Benutzer anmelden kann. Eine Person mit MCP-Zugriff erstellt ihre eigenen Schlüssel auch unter **Mein Konto** → [Verbundene Apps](connected-apps.md#api-schlussel).

1. Klicken Sie auf **Schlüssel erstellen**.
2. Geben Sie eine beschreibende **Bezeichnung** ein (zum Beispiel „Cursor auf meinem Laptop“). **Erstellen** bleibt deaktiviert, bis eine Bezeichnung eingegeben ist.
3. Klicken Sie auf **Erstellen**. Kadratis generiert ein einmaliges Geheimnis, das mit `kanap_mcp_` beginnt. Eine Ablehnung wird im Dialog angezeigt.
4. Kopieren Sie das Geheimnis sofort. Es wird nur einmal angezeigt und kann später nicht mehr abgerufen werden.
5. Wenn Sie Claude Code mit einem Schlüssel verwenden, kopieren Sie den **Claude-Code-Befehl** unter dem Schlüssel. Er enthält bereits die Serveradresse und den Schlüssel.
6. Klicken Sie auf **Fertig**. Wenn Sie den Dialog schließen, mit **Fertig** oder Escape, verschwindet das Geheimnis vom Bildschirm: Das nächste **Schlüssel erstellen** beginnt einen neuen Schlüssel.

Das Feld **Max. Lebensdauer des Schlüssels (Tage)** begrenzt, wie lange ein neu ausgestellter Schlüssel gültig sein kann, unabhängig davon, was die Anfrage verlangt. Es begrenzt auch, wie lange eine Verbindung besteht. Lassen Sie es leer, wenn es keine Ablaufbegrenzung geben soll. Es wird von selbst gespeichert, wie die anderen Felder der Seite.

### Einen Schlüssel oder eine Verbindung widerrufen

Klicken Sie auf die Schaltfläche **Widerrufen** (ein durchgestrichener Schlüssel, bei einer Verbindung ein unterbrochener Link) am Ende einer aktiven Zeile und bestätigen Sie. Der Dialog nennt den Schlüssel oder die Anwendung. Ein widerrufener Schlüssel funktioniert sofort nicht mehr. Eine widerrufene Verbindung trennt die Anwendung sofort, und der Benutzer muss sie erneut verbinden. Widerrufene Zeilen bleiben zu Audit-Zwecken in der Tabelle. Eine bereits widerrufene Zeile erneut zu widerrufen ändert nichts: Sie behält ihr erstes Widerrufsdatum.

Benutzer können auch ihre eigenen Schlüssel widerrufen und ihre eigenen Anwendungen auf ihrer Registerkarte [Verbundene Apps](connected-apps.md) trennen.

### Wer sich verbinden kann

- **MCP aktivieren** muss eingeschaltet sein (siehe **Funktionen** oben).
- Der Benutzer braucht die Rolle **AI MCP User** oder eine Rolle, die Lesezugriff auf MCP gewährt.
- Der Zugriff ist schreibgeschützt. Ein Client sieht genau das, was der Benutzer in Kadratis sieht, und nicht mehr. Bei einem Schlüssel ist dieser Benutzer die Person, die ihn erstellt hat.

### Einen MCP-Client verbinden { #connecting-an-mcp-client }

Jeder Client braucht die **Serveradresse**: Ihre Kadratis-Adresse, gefolgt von `/api/ai/mcp`, zum Beispiel `https://acme.kadratis.com/api/ai/mcp`. Der Bereich **MCP-Schlüssel und -Verbindungen** auf dieser Seite zeigt sie an, mit einer Kopierschaltfläche. Benutzer, die diese Seite nicht öffnen können, nehmen die Adresse von Kadratis in ihrem Browser und hängen `/api/ai/mcp` an.

Jeder Schlüssel und jede verbundene Anwendung akzeptiert bis zu 60 Anfragen pro Minute. Darüber hinaus lehnt der Server die Anfrage ab, und der Client kann es eine Minute später erneut versuchen.

#### Claude und Claude Desktop { #connecting-claude }

1. Fügen Sie Kadratis als benutzerdefinierten Konnektor hinzu: Öffnen Sie in Claude **Settings > Connectors** und klicken Sie auf **Add custom connector**.
2. Fügen Sie die Serveradresse ein. Wenn Claude fragt, wie die Anmeldung erfolgen soll, wählen Sie **Sign in now** und **Use Claude's published identity**. **Register automatically** funktioniert mit Kadratis nicht, und es werden weder Client-ID noch Client-Geheimnis benötigt.
3. Bestätigen Sie. Claude öffnet die Kadratis-Anmeldeseite. Melden Sie sich mit Ihrem Passwort oder per Single Sign-On an.
4. Kadratis zeigt *Claude möchte Ihre Kadratis-Daten lesen*. Der Bildschirm nennt, was Claude tun kann (lesen, was Sie sehen, im Rahmen Ihrer eigenen Zugriffsrechte), den Host, zu dem Claude zurückkehrt, sowie das Konto und den Arbeitsbereich, mit denen Sie angemeldet sind. Wenn das Konto nicht Ihres ist, klicken Sie auf **Nicht Sie?**, um sich mit einem anderen anzumelden.
5. Klicken Sie auf **Zulassen**. Claude ist verbunden. **Ablehnen** schließt die Anfrage, und es wird nichts verbunden.

Claude Desktop verwendet dieselben Konnektoren wie claude.ai: Fügen Sie den Konnektor in einem der beiden hinzu. Claude ruft Kadratis von den Servern von Anthropic aus auf, daher muss die Serveradresse über HTTPS aus dem Internet erreichbar sein.

Bei einer selbst gehosteten Installation kann ein Administrator einen Link teilen, der den Dialog **Add custom connector** mit bereits ausgefülltem Namen und ausgefüllter Adresse öffnet. Ersetzen Sie das Ende durch Ihre eigene Serveradresse, URL-kodiert (`:` wird zu `%3A`, `/` wird zu `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.example.com%2Fapi%2Fai%2Fmcp
```

#### Claude Team und Enterprise

Ein Owner der Organisation fügt den benutzerdefinierten Konnektor einmal mit der Serveradresse für die gesamte Claude-Organisation hinzu. Jedes Mitglied klickt dann beim Konnektor auf **Connect** und meldet sich mit seinem eigenen Kadratis-Konto an. Jedes Mitglied sieht nur seine eigenen Kadratis-Daten.

#### Claude Code

Fügen Sie den Server ohne Schlüssel hinzu:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp
```

Führen Sie dann `claude mcp login kanap` aus, oder verwenden Sie den Server einfach: Claude Code öffnet Ihren Browser auf der Kadratis-Anmeldeseite und dann auf demselben Bildschirm wie oben. Der Browser kehrt zu Ihrem eigenen Computer zurück, daher muss Kadratis nicht aus dem Internet erreichbar sein: Ihr Computer erreicht Kadratis über HTTPS, und Kadratis erreicht `claude.ai` über HTTPS.

#### ChatGPT und Grok { #connecting-chatgpt-grok }

ChatGPT und Grok verbinden sich auf dieselbe Weise wie Claude.

1. Fügen Sie Kadratis als benutzerdefinierten MCP-Server mit der Serveradresse hinzu:
    - **ChatGPT**: Fügen Sie einen benutzerdefinierten MCP-Server oder eine benutzerdefinierte App hinzu. Das Menü hängt von Ihrem Tarif und Ihrem Arbeitsbereich ab, und ein Administrator des Arbeitsbereichs muss es unter Umständen zuerst erlauben. Siehe [Developer mode and MCP apps in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).
    - **Grok**: Öffnen Sie `grok.com/connectors`, klicken Sie auf **New Connector** und dann auf **Custom**. Bei Grok Business und Enterprise fügt zuerst ein Teamadministrator den Konnektor in der xAI-Konsole hinzu. Siehe [Grok connectors](https://docs.x.ai/grok/connectors).
2. Melden Sie sich mit Ihrem Passwort oder per Single Sign-On bei Kadratis an.
3. Kadratis zeigt denselben Bildschirm wie für Claude, mit dem Namen der Anwendung und dem Host, zu dem sie zurückkehrt (`chatgpt.com`, `grok.com` oder `console.x.ai`).
4. Klicken Sie auf **Zulassen**.

ChatGPT und Grok rufen Kadratis von ihren eigenen Servern aus auf, daher muss die Serveradresse über HTTPS aus dem Internet erreichbar sein. Kadratis liest außerdem die öffentliche Beschreibung jeder Anwendung über HTTPS von `chatgpt.com` oder `grok.com`.

#### Diese Anwendung merken

Das Kästchen **Diese Anwendung merken** ist standardmäßig angehakt. Bleibt es angehakt, geht die nächste Verbindung derselben Anwendung durch denselben Benutzer schneller:

- Claude Code, das zu Ihrem eigenen Computer zurückkehrt, wird ohne Bildschirm zugelassen.
- Claude, Claude Desktop, ChatGPT und Grok zeigen einen kurzen Bildschirm mit einer einzigen Schaltfläche **Weiter**.

Entfernen Sie das Häkchen, um jedes Mal den vollständigen Bildschirm zu sehen. Wenn Sie die Anwendung trennen, wird die Wahl vergessen.

Eine Verbindung bleibt bis zu 90 Tage von selbst angemeldet, oder kürzer, wenn **Max. Lebensdauer des Schlüssels (Tage)** kürzer ist. Danach verbindet sich der Benutzer erneut.

#### Cursor, Skripte und andere Clients

Diese Clients verwenden einen API-Schlüssel (siehe [Einen Schlüssel erstellen](#einen-schlussel-erstellen)). Der Schlüssel wird im Header `Authorization: Bearer kanap_mcp_...` jeder Anfrage gesendet. Clients, die diesen Header nicht setzen können, verwenden stattdessen `X-API-Key: kanap_mcp_...`. Der Schlüssel muss aktiv und nicht abgelaufen sein.

Fügen Sie in Cursor einen Remote-Server (HTTP) in `mcp.json` hinzu:

```json
{
  "mcpServers": {
    "kanap": {
      "url": "https://acme.kadratis.com/api/ai/mcp",
      "headers": { "Authorization": "Bearer kanap_mcp_..." }
    }
  }
}
```

Claude Code akzeptiert auch einen Schlüssel, zum Beispiel auf einem Rechner ohne Browser oder wenn Kadratis `claude.ai` nicht erreichen kann:

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp --header "Authorization: Bearer kanap_mcp_..."
```

### Verfügbare Werkzeuge

Der MCP-Server ist schreibgeschützt. Ein Client kann Ihre Daten durchsuchen und lesen, aber nichts ändern. Ein Schlüssel oder eine Verbindung erhält die neunzehn Werkzeuge unten, und zwanzig, wenn die Websuche für Ihre Organisation eingeschaltet ist. Eine Person sieht nur die Werkzeuge für die Daten, die ihre Rolle sie lesen lässt.

| Werkzeug | Funktion |
|---|---|
| `search_all` | Durchsucht alle Arten von Datensätzen nach Stichwort |
| `describe_entity_filters` | Listet die Filter auf, die für eine Art von Datensatz verfügbar sind |
| `query_entities` | Listet Datensätze auf, die zu Filtern passen |
| `aggregate_entities` | Zählt oder summiert Datensätze, gruppiert nach einem Feld |
| `get_filter_values` | Listet die möglichen Werte eines Filters auf |
| `get_application_classification_catalog` | Liest die Klassifizierungsstufen der Anwendungen: Kritikalität, maximal tolerierbare Ausfallzeit, Wiederherstellungswellen |
| `get_entity_detail` | Liest einen Datensatz vollständig |
| `get_entity_context` | Liest die mit einem Datensatz verknüpften Datensätze |
| `get_entity_comments` | Liest die Kommentare eines Projekts oder einer Aufgabe |
| `get_record_history` | Liest den Verlauf eines Datensatzes, wie ihn sein Tab Verlauf zeigt |
| `get_roadmap` | Liest die Portfolio-Roadmap: berechnete Endtermine und geplante Auslastung |
| `search_knowledge` | Durchsucht die Wissensdatenbank |
| `get_document` | Liest ein Dokument der Wissensdatenbank, mit seinen nicht veröffentlichten Änderungen für eine Person, die es bearbeiten darf |
| `list_help_topics` | Listet die Seiten und Abschnitte des Benutzerhandbuchs auf |
| `read_help_section` | Liest eine Seite oder einen Abschnitt des Benutzerhandbuchs, mit seinem Link |
| `find_setting` | Findet die Einstellungsseiten, die eine Einstellung am wahrscheinlichsten enthalten, mit ihrem Menüpfad, den Wörtern der Frage, die jede nicht erwähnt, ob die Person sie öffnen und ändern kann, und dem Recht, das sie braucht |
| `search_cve_names` | Findet die auf CVE.org veröffentlichten Produkte nach Name oder Hersteller, mit den passenden Einträgen des Technologiekatalogs und den Technologien, die sie bereits abdecken |
| `get_software_inventory` | Liest das Softwareinventar: was auf den Servern gefunden wurde, was auf eine Entscheidung wartet und was das Anwenden schreiben würde. Für Personen, die die Infrastruktur verwalten |
| `get_vulnerability_updates` | Listet die anstehenden Updates gegen die Schwachstellen, das dringendste zuerst: die Version, auf die Sie wechseln, was sie behebt, was zu bestätigen oder offen bleibt, die Server und die Anwendungen. Verfügbar, wenn Schwachstellen verfolgt werden |
| `web_search` | Sucht im Web, wenn die Websuche für Ihre Organisation eingeschaltet ist |

Wenn sich ein Client verbindet, teilt der Server ihm mit, welchen Arbeitsbereich er liest, dass er nur liest, dass er mit den Rechten der Person hinter dem Schlüssel oder der Verbindung liest, wie er sucht (Kostenstellen, Kalender, Dimensionen und Mitwirkende eingeschlossen), wo er die Wechselkurse liest und welche Daten er nicht liest (das Audit-Protokoll und KI-Agenten). Rollen und Einstellungen des Datenzugriffs liest er nur für eine Person, die Benutzer verwaltet und Zugriff auf alle Daten hat. Außerdem weist er den Client an, mit `find_setting` nachzusehen, wo eine Einstellung festgelegt wird, und Fragen zur Bedienung von Kadratis anhand des Benutzerhandbuchs zu beantworten.

Ein Aufruf, den der Server ablehnt, kommt mit seiner Ursache zurück, damit der Assistent sie erklären kann: ein unbekanntes Werkzeug, ein Werkzeug, das Daten ändern würde, ein Werkzeug, das der Schlüssel nicht erlaubt, oder Daten, die die Person nicht lesen darf.

## MCP-Protokoll { #mcp-journal }

Das **MCP-Protokoll**, eingeklappt am Ende der Seite, listet jeden Werkzeugaufruf der MCP-Clients Ihrer Organisation auf, die neuesten zuerst:

- **Datum**
- **Person**: der Eigentümer des Schlüssels oder der Verbindung
- **Schlüssel oder Verbindung**: der Name des Schlüssels, bei einer Verbindung die Anwendung und ihre Domain (*Claude · claude.ai*). *Gelöschter Schlüssel*, wenn der Schlüssel nicht mehr existiert
- **Tool**
- **Ergebnis**: **Erfolgreich**, **Abgelehnt** oder **Fehlgeschlagen**, mit der Ursache neben einer Ablehnung oder einem Fehler (zum Beispiel *Der Server ist schreibgeschützt*, *Der Schlüssel erlaubt dieses Tool nicht*, *Widerrufener Schlüssel*)
- **Dauer**: ein Strich, wenn sie unbekannt ist

Filtern Sie die Liste nach **Person**, **Schlüssel oder Verbindung** und **Ergebnis**, jeweils mit einem oder mehreren angehakten Werten, und nach **Zeitraum** (letzte 24 Stunden, letzte 7 Tage, letzte 30 Tage oder gesamter Zeitraum). Sie zeigt 25 Aufrufe pro Seite. Mit **Zurück** und **Weiter** wechseln Sie zwischen den Seiten.

Klicken Sie auf eine Zeile, um die Argumente des Aufrufs zu sehen, gekürzt. Bei einer Ablehnung oder einem Fehler zeigt die Zeile den Grund; die vollständige Ursache sehen die Person, die den Aufruf gemacht hat, und ein Administrator. Geheime Werte erscheinen als *Ausgeblendet*.

Das Protokoll erfasst auch Aufrufe mit einem Schlüssel oder einer Verbindung, die widerrufen oder abgelaufen ist oder deren Inhaber sich nicht mehr verbinden kann. Es speichert nie einen Schlüssel oder ein Token.

---

## Tipps

- **Lassen Sie Kad auf dem Standardmodell, solange Sie keinen Grund für etwas anderes haben.** Den Chat an ein bestimmtes Modell zu heften bedeutet, dass er dem Organisationsstandard nicht mehr folgt: nützlich, wenn Chat und Agenten wirklich verschiedene Modelle brauchen, sonst eher lästig.
- **Chat-Volumen wird leicht unterschätzt.** Die Seite [Nutzung & Kosten](ai-usage.md) bewertet jede Chat-Nachricht zu den mit ihr gespeicherten Tarifen; ein ausgelasteter Assistent auf einem teuren Modell fällt dort lange auf, bevor er auf einer Rechnung auffällt.
- **Ein bildfähiges Modell ist eine Anforderung der Agenten, nicht des Chats.** Wenn Ihre Triage-Agenten Ticket-Screenshots lesen sollen, gehört das an *deren* Modell: siehe **Versteht Bilder** auf der Seite [KI-Modelle](ai-models.md).
- **Bevorzugen Sie Verbindungen für Claude.** Jede Person meldet sich mit ihrem eigenen Konto an und liest mit ihren eigenen Zugriffsrechten, sodass niemand einen Schlüssel teilt. Behalten Sie Schlüssel für Clients, die einen brauchen, rotieren Sie sie und verwenden Sie **Max. Lebensdauer des Schlüssels (Tage)**, um eine Obergrenze durchzusetzen, die keine Anfrage überschreiten kann.
- **Legen Sie ein Aufbewahrungsfenster fest.** Gespräche für immer aufzubewahren ist bequem, bis die Datenbank groß wird oder eine Compliance-Prüfung fragt, wie lange Chat-Inhalte aufbewahrt werden: 90 oder 180 Tage sind ein üblicher Ausgangspunkt.
- **GLPI wird an anderer Stelle konfiguriert.** Die Ticketing-Verbindung, mit der Ihre Agenten arbeiten, wird unter **Administration → Integrationen** konfiguriert, nicht hier. Siehe [Integrationen](integrations.md).
