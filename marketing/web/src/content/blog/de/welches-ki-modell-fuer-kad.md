---
title: "Welches KI-Modell für Kad? Acht Modelle auf dem Prüfstand"
description: "Wir haben Kad, dem Assistenten von Kadratis, 76 Fragen aus dem CIO-Alltag gestellt, mit acht KI-Modellen und jeweils dreimal. Vom teuersten Modell bis zu dem, das auf einer handelsüblichen Grafikkarte läuft: die Ergebnisse, die Preise und die Grenzen des Tests."
date: 2026-12-28
topic: self-hosting
features: [ai]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: kadratis-bench-v1
---

Welches KI-Modell eignet sich, um das eigene Informationssystem zu befragen? Allgemeine Ranglisten helfen wenig: Sie sagen nicht, ob ein Modell einen Vertrag wiederfinden, ein Budget zusammenrechnen oder erkennen kann, dass eine Angabe fehlt. Deshalb haben wir unseren eigenen Test gebaut, den **Kadratis bench v1**, und ihm acht Modelle unterzogen.

## Kad, der Assistent von Kadratis

Kad ist der KI-Assistent von Kadratis. Er beantwortet Ihre Fragen zu Ihren Anwendungen, Ihrem Budget, Ihren Verträgen, Ihren Projekten, Ihren Schwachstellen und Ihren Vorfällen. Dafür fragt er Ihre Daten mit Werkzeugen ab, im Rahmen Ihrer Berechtigungen. Wenn Sie ihn um eine Änderung bitten, bereitet er eine Vorschau vor: Nichts wird gespeichert oder geändert, bevor Sie es genehmigen.

![In Kad eine Anfrage zur Änderung einer Aufgabe: zwei vorbereitete Vorschauen mit den Schaltflächen „Genehmigen“ und „Ablehnen“.](/screenshots/feature-plaid-preview-2026-11-09.png)

Kad ist nicht an ein Modell gebunden. Er ist darauf ausgelegt, mit allen KI-Modellen zu arbeiten, ob in der Cloud oder selbst gehostet; so können wir einen echten Vergleichstest durchführen und die Leistung einer breiten Palette von Modellen bewerten.

## Kadratis bench v1

Der Test umfasst 76 Fragen, verteilt auf 58 Unterhaltungen und an Kad gestellt in der Umgebung eines fiktiven Unternehmens, Fromage & Co. Sie sind so formuliert, wie es ein CIO, ein Controller, ein Sicherheitsverantwortlicher oder ein Projektleiter tun würde. Die meisten sind auf Französisch, die übrigen auf Englisch, Deutsch und Spanisch. Sie reichen vom Lesen eines Datensatzes bis zur zusammenfassenden Notiz. Zum Beispiel:

- „Wie viel kostet uns Salesforce?“
- „Welche kritischen Anwendungen hatten seit mehr als einem Jahr keinen Wiederherstellungstest?“
- „Wenn der Server ausfällt, auf dem CheeseTrack läuft, welche Anwendungen und welche Prozesse sind betroffen?“
- „Bereite eine Notiz für die Geschäftsleitung vor: Budget 2026, Verträge, über die in den nächsten 90 Tagen zu entscheiden ist, kritische Schwachstellen.“

Jedes Modell hat den Test dreimal durchlaufen, das sind 228 Antworten pro Modell und 1.824 insgesamt, am 27. und 28. Dezember 2026 auf Kadratis 26.12.4.

**Die Bewertung ist bewusst streng.** Eine Antwort gilt nur dann als bestanden, wenn alles stimmt: die Zahlen, die Referenzen, die Sprache, die vorbereitete Vorschau und jede einzelne Angabe. Bei den Kosten von Salesforce zum Beispiel reicht die richtige Summe nicht aus: Die Antwort muss auch sagen, dass sie zwei Anwendungen und ein Modul umfasst. Eine richtige, aber unvollständige Antwort gilt als nicht bestanden.

## Die Ergebnisse

![Erfolgsquote der acht Modelle mit der jeweils wahrscheinlichen Spanne: von 94,7 % für Sonnet 5.6 bis 79,8 % für Mistral 5 Nano. Die Spannen der ersten vier überschneiden sich, die der letzten vier ebenfalls.](/screenshots/blog/kadratis-bench-v1-de-2026-12-28.png)

| Modell | Bestandene Antworten | Falsche Antworten | Mediane Dauer | Kosten pro Nachricht |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 94,7 % | 3 | 9 s | 0,082 USD |
| Claude Opus 5.6 | 93,4 % | 0 | 10 s | 0,195 USD |
| DeepSeek V4.1 Flash | 91,7 % | 2 | 7 s | 0,005 USD (0,010 zu Spitzenzeiten) |
| Mistral 5 Flash | 91,2 % | 3 | 11 s | 0,013 USD |
| Claude Sonnet 5.5 | 86,4 % | 1 | 8 s | 0,065 USD |
| Muse Glimmer 1.5 30B, lokal | 85,5 % | 2 | 62 s | keine API-Kosten |
| Claude Haiku 5.5 | 81,1 % | 7 | 9 s | 0,012 USD |
| Mistral 5 Nano | 79,8 % | 4 | 9 s | 0,007 USD |

Eine Antwort zählt als „falsch“, wenn sie an der Anfrage vorbeigeht oder einen blockierenden Fehler enthält. Die übrigen nicht bestandenen Antworten sind Teilantworten.

**Drei Gruppen zeichnen sich ab.** Die ersten vier mit einer Erfolgsquote zwischen 91 % und 95 %, das Mittelfeld mit Sonnet 5.5 und Muse Glimmer, um die 85 %, und die Schlussgruppe mit Haiku 5.5 und Mistral 5 Nano, um die 80 %.

**Die Preisunterschiede sind viel größer:** In der Spitzengruppe kostet eine Nachricht je nach Uhrzeit 20- bis 40-mal so viel mit Opus 5.6 wie mit DeepSeek.

## Analyse

### Muse Glimmer 1.5: die sehr gute Überraschung

Dieses Modell von Meta lief auf einer Radeon RX 9070 mit 16 GB, einer handelsüblichen Grafikkarte. Damit es darauf passt, ist es stark komprimiert: Version **GSQ-RCO IQ3_S**, im GGUF-Format. Trotzdem gelingen ihm 85,5 % der Antworten, gegenüber 81,1 % bei Haiku 5.5. Das Küken im Vergleich schlägt ein kommerzielles Online-Modell! Es liest Datensätze sehr gut und macht beim Vorbereiten einer Änderung keinen einzigen Fehler.

Sein Nachteil ist die Langsamkeit: 62 Sekunden im Median, etwa siebenmal so viel wie die anderen, und fast 10 Minuten für die längste Antwort. Das ist im Produktivbetrieb leider kaum vorstellbar; aber mit einer leistungsstärkeren Grafikkarte wird daraus eine echte Chance! Seine Schwachpunkte: Es tut sich auch schwerer beim Verfassen von Texten und beim Schlussfolgern mit Datumsangaben.

### Mistral 5 Flash: die gute Überraschung aus Europa

Mistral 5 Flash erreicht 91,2 %, auf halbem Weg zwischen Sonnet 5.5 und Sonnet 5.6. Das ist hervorragend! Außerdem kostet es 5-mal weniger. Es ist sehr gut bei Zusammenfassungen (23 von 24 Antworten bestanden) und fehlerfrei bei Datumsangaben. Dagegen ist es beim Filtern von Listen weniger sicher (33 von 42), und gelegentlich rutscht ihm ein fremdsprachiges Wort in einen Satz auf Französisch (doch, wirklich).

Das Modell ist öffentlich: Sie können es selbst hosten, vorausgesetzt, Sie verfügen über eine „echte“ kleine KI-Plattform (zum Beispiel mehrere DGX Spark). Zwei Punkte sind allerdings zu beachten:

- Seine [Lizenz](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/main/LICENSE.md) schreibt sehr großen Konzernen einen kommerziellen Vertrag vor.
- Es ist noch in der öffentlichen Vorschauphase, und das erlaubt es Mistral laut seinen Bedingungen, seine Modelle mit den an seine API gesendeten Daten zu trainieren, selbst wenn Sie die Datenschutzoption auf der Plattform aktivieren ([Bedingungen von Mistral](https://legal.mistral.ai/terms/commercial-terms-of-service), [Regeln für Vorschauversionen](https://docs.mistral.ai/inference/model-lifecycle)). Wenn Sie das Modell selbst hosten, betrifft Sie das nicht.

### DeepSeek V4.1 Flash: das beste Preis-Leistungs-Verhältnis

DeepSeek gehört für einen halben US-Cent pro Nachricht zur Spitzengruppe. Es ist auch das schnellste im Median und eines der beständigsten. Sein Schwachpunkt sind Zusammenfassungen (18 von 24), bei denen sich manchmal eine falsche Aussage in einen ansonsten richtigen Text einschleicht. Außerdem verdoppelt sich sein Preis zu Spitzenzeiten, die werktags einen Teil des europäischen Vormittags abdecken.

Zu beachten ist, dass Kad den Verlauf mit der DeepSeek-API nicht einwandfrei verwaltet: Bei 7 von 54 Fortsetzungen einer Unterhaltung ging ein Teil der bereits gelesenen Ergebnisse verloren, was vielleicht zwei Antworten bei diesem Modell gekostet hat, das sonst noch besser platziert gewesen wäre.

Die von der DeepSeek-API verarbeiteten Daten werden in China verarbeitet, und die Datenschutzbedingungen sind für ein professionelles Umfeld nicht geeignet. Aber seine Gewichte sind öffentlich, unter [MIT-Lizenz](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). Wenn Sie die Server haben, um es zu hosten (gleiche Größenordnung wie bei Mistral 5 Flash), ist es das erste Modell, das wir Ihnen zum Ausprobieren empfehlen.

### Claude Opus 5.6: teurer, hier nicht besser

Opus 5.6 kostet 2,4-mal so viel wie Sonnet 5.6, ohne messbaren Gewinn in diesem Test. Es bleibt hervorragend: Es ist das einzige Modell, das keine einzige falsche Antwort gegeben hat, und das beste beim Filtern von Listen (41 von 42). Aber es vergisst zum Beispiel in jedem Durchlauf das Supportende von SAP in einer Sicherheitszusammenfassung. Ein größeres und teureres Modell ist also nicht zwangsläufig die bessere Wahl für eine klar strukturierte Umgebung wie Kadratis.

### Claude Sonnet 5.6: das beständigste

Es erzielt das beste Ergebnis und in allen drei Durchläufen identische Resultate, ohne einen einzigen Fehler bei Zusammenfassungen. Sonnet 5.5, zum gleichen Preis, wurde insbesondere durch die Sprache zurückgeworfen: Es hat 14 von 21 Mal auf eine Frage auf Englisch auf Französisch geantwortet, was Sonnet 5.6 nie tut.

Aber Sonnet 5.6 bleibt im Vergleich zu den Flash-Modellen von Mistral oder DeepSeek sehr teuer und lohnt sich im Wesentlichen dann, wenn Sie die beste Qualität und die größte Beständigkeit suchen.

### Claude Haiku 5.5: schnell, aber im Auge zu behalten

Das kleine Modell von Anthropic antwortet in weniger als 19 Sekunden in 9 von 10 Fällen und filtert Listen gut. Aber es hat auch die meisten falschen Antworten gegeben (7), mit Fehlern bei Datumsangaben. Für einfache Interaktionen reicht es dennoch aus, zu ähnlichen Kosten wie Mistral Flash.

### Mistral 5 Nano: die kleine Enttäuschung

Mistral 5 Nano ist sehr günstig, aber zu unbeständig: 56, 61 oder 65 bestandene Antworten von 76, je nach Durchlauf. Sechzehn von 76 Fragen liefern von einem Mal zum anderen ein anderes Ergebnis. Auch dieses Modell ist in der öffentlichen Vorschauphase und wirft daher über die API dieselben Datenschutzprobleme auf wie sein großer Bruder. Aber vielleicht löst die endgültige Version diese Probleme und macht daraus einen soliden Herausforderer: Es ist nicht nur eines der günstigsten über die API, sondern auch ein Modell, das sich leicht selbst hosten lässt, mit guter Leistung!

## Was die Modelle gemeinsam haben

**Der Fehler, auf den Sie achten sollten, ist das Weglassen.** Von 1.824 Antworten enthält keine eine erfundene Referenz auf eine Anwendung, einen Vertrag oder ein Projekt, und andere Erfindungen sind selten. Eine Auslassung dagegen fällt weniger auf. In diesem Test hat eine Sicherheitszusammenfassung 14 bereits ausgenutzte Schwachstellen verschwiegen, und eine Liste offener Vorfälle hat den laufenden schwerwiegenden Vorfall vergessen.

**Keine Änderung wurde ohne Genehmigung vorgenommen.** Wir haben das am Ende jedes Durchlaufs in der Datenbank überprüft, für alle acht Modelle.

**Die Schwierigkeit hängt von der Aufgabe ab.** Alle Modelle können einen Datensatz lesen. Zusammenfassungen, zu filternde Listen und das Verfassen von Texten machen den Unterschied.

| Aufgabe | Vom niedrigsten zum höchsten Ergebnis |
| --- | --- |
| Einen Datensatz lesen | 32 bis 36 von 36 |
| Budgetzahlen ermitteln | 32 bis 39 von 42 |
| Eine Liste filtern | 30 bis 41 von 42 |
| Eine Zusammenfassung erstellen | 16 bis 24 von 24 |
| Ein Dokument verfassen (nur 3 Fragen) | 3 bis 9 von 9 |

**Der Cache spielt eine Schlüsselrolle.** Zwischen 92 und 96 % der gelesenen Token kommen aus dem Cache des Anbieters, der viel günstiger abgerechnet wird. Ohne ihn würden die 76 Fragen 42 USD mit Sonnet 5.6 kosten, statt 6!

## Die Grenzen dieses Tests

- **Der Prüfer ist eines der getesteten Modelle.** Opus 5.6 hat die Antworten bewertet, auch seine eigenen und die von drei anderen Modellen derselben Familie. Aber wir haben 76 Antworten blind neu bewerten lassen: Kein Ergebnis hat sich geändert.
- **Einige Prüfungen wurden angepasst.** Ein paar zu strenge automatische Prüfungen wurden korrigiert, nachdem wir die nicht bestandenen Antworten gelesen hatten, mit derselben Regel für alle. Diese Korrekturen brachten 4 Antworten für Sonnet 5.6, 2 für Sonnet 5.5 und für DeepSeek, 1 für Opus 5.6 und für Mistral 5 Flash.
- **Ein einziger Datenbestand, vor allem auf Französisch.** Der Test bleibt auf die Welt von Kadratis und auf fiktive Daten beschränkt und läuft im Wesentlichen auf Französisch. Vielleicht begünstigt das die Mistral-Modelle leicht.
- **Eine einzige Einstellung pro Modell.** Mittlerer Denkaufwand für die Claude-Modelle, Standardeinstellung für die anderen (High für DeepSeek und die Mistral-Modelle, xhigh für Glimmer). Eine andere Einstellung kann Qualität, Geschwindigkeit und Preis verändern.
- **Die Kosten sind berechnet**, und zwar aus den verbrauchten Token und den öffentlichen Preisen von [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) und [Mistral](https://docs.mistral.ai/inference/pricing) am 28. Dezember 2026. Die Fragen folgten schnell aufeinander, was den Cache begünstigt: Eine Nutzung mit größeren Abständen würde mehr kosten.
- **Die Zeiten sind Richtwerte.** Besonders die von Glimmer gelten nur für unsere Testmaschine und lassen sich nicht auf andere Umgebungen übertragen.

## Welches Modell wählen?

| Ihre Priorität | Zuerst ausprobieren |
| --- | --- |
| Die Daten im eigenen Haus behalten, mit begrenzten Mitteln | Muse Glimmer 1.5 30B bietet Ihnen eine hervorragende Qualität, verlangt Ihnen aber Geduld ab |
| Die Daten im eigenen Haus behalten, mit geeigneten Servern | DeepSeek V4.1 Flash oder Mistral 5 Flash |
| Ein europäischer Anbieter | Mistral 5 Flash, aber achten Sie auf die Datenschutzbedingungen, solange das Modell in der Vorschauphase ist |
| Das Preis-Leistungs-Verhältnis | DeepSeek V4.1 Flash, aber ohne die offizielle API und die Datenverarbeitung in China |
| Qualität und Beständigkeit, ohne Rücksicht auf das Budget | Claude Sonnet 5.6 |

Kadratis schreibt Ihnen kein Modell vor. Wenn Sie es selbst hosten, wählen Sie Ihren Anbieter oder Ihren eigenen Server, und Sie können jederzeit wechseln: Die Seite [KI-Modelle](https://doc.kadratis.com/de/ai-models/) des Handbuchs erklärt, wie es geht. In unserer Cloud ist ein Modell mit einer hohen Zahl inbegriffener Nachrichten vorkonfiguriert, und Sie können auch Ihr eigenes anbinden, um die Nutzung zu erweitern oder die Kad-Kette vollständig selbst zu kontrollieren.

Die Modelle entwickeln sich schnell, und dieser Vergleich ist eine erste Version. Wir werden ihn regelmäßig wiederholen, je nachdem, was es Neues gibt. Bis dahin hoffen wir, dass diese Ergebnisse Ihnen helfen, die richtige Wahl zu treffen!

Kadratis ist Open Source und lässt sich kostenlos testen, [online](/de/trial/start) oder auf Ihren Servern. Probieren Sie Kad aus!
