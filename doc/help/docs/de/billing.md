# Abrechnung

Verwalten Sie Ihr Abonnement, Ihre Rechnungsinformationen und Ihre Rechnungen.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Abrechnung**
- Route: `/admin/billing`
- Berechtigung: `billing:reader`, um die Seite zu öffnen. Ein Leser sieht dieselben Felder und Schaltflächen, ausgegraut. Jede Änderung und jede Aktion erfordert einen Abrechnungsadministrator: `billing:admin` oder die Rolle Administrator
- Nur im Cloud-Dienst verfügbar

## Abonnement-Übersicht

Oben auf der Seite wird Ihr Abonnement in zwei Zeilen zusammengefasst:
- Der Tarif, die Abrechnungsfrequenz und der Betrag, zum Beispiel „Kadratis Cloud · Jährlich · 2.490,00 € / Jahr“. Das Abonnement umfasst unbegrenzte Nutzer, mit monatlicher oder jährlicher Abrechnung.
- Der Status (Aktiv, Testphase, Überfällig, Gekündigt usw.), das Verlängerungsdatum und die Zahlungsmethode, zum Beispiel „Aktiv · Verlängerung am 7. Okt. 2027 · Visa •••• 4242“.

Ohne laufendes Abonnement (eine Testphase, eine abgelaufene Testphase oder ein beendetes Abonnement) wird nur der Status angezeigt. Während einer Testphase stehen daneben das Ende der Testphase und die verbleibenden Tage.

Während einer Testphase zeigt zusätzlich ein Etikett in der oberen Leiste die verbleibenden Tage an, zum Beispiel „Test: 9 Tage“. Für Abrechnungsadministratoren öffnet es diese Seite. Fahren Sie mit der Maus darüber, um das Ende der Testphase zu sehen. Nach Ablauf der Testphase tritt ein Banner an seine Stelle.

Endet eine Testphase ohne Abonnement, bleibt der Arbeitsbereich 30 Tage lang lesbar. Danach wird er mit allen Daten gelöscht. Schließen Sie vor diesem Datum ein Abonnement ab, bleibt der Arbeitsbereich unverändert erhalten. Nach Ablauf der Testphase nennt das Banner oben auf jeder Seite allen Benutzern dieses Datum.

Im Cloud-Dienst erhält die Person, die die Testphase gestartet hat, während der Testphase einige E-Mails von Kadratis und ein Dankeschön, sobald der Arbeitsbereich ein Abonnement abschließt. Jede E-Mail der Testphase endet mit einem Link, der die folgenden mit einem Klick abbestellt. Das Dankeschön wird in jedem Fall gesendet.

Ist ein Wechsel zur monatlichen Abrechnung geplant, zeigt ihn eine dritte Zeile an, zum Beispiel „Wechselt am 7. Okt. 2027 zu monatlich.“ Klicken Sie in dieser Zeile auf **Jährlich beibehalten**, um den Wechsel abzubrechen.

Sobald das Abonnement im Stripe-Kundenportal gekündigt ist, zeigt die zweite Zeile statt des Verlängerungsdatums sein Enddatum an, zum Beispiel „Aktiv · endet am 7. Okt. 2027“. Klicken Sie in dieser Zeile auf **Nicht kündigen**, um das Portal zu öffnen und die Kündigung zurückzunehmen. Erfordert Abrechnungsadministrator. Solange die Kündigung besteht, ist **Plan ändern** ausgegraut: Nehmen Sie zuerst die Kündigung zurück.

## Aktionen

- **Plan wählen** / **Plan ändern**: Öffnet den Tarifdialog zum Abonnieren oder zum Wechsel zwischen monatlicher und jährlicher Abrechnung. Erfordert Abrechnungsadministrator.
- **Zahlung verwalten**: Öffnet das Stripe-Kundenportal zum Aktualisieren der Zahlungsmethode, Kündigen oder für andere Änderungen. Nur verfügbar, nachdem Sie ein Abonnement abgeschlossen haben.

Ohne laufendes Abonnement (abgelaufene Testphase, beendetes Abonnement) öffnet sich der Tarifauswahldialog automatisch, wenn Sie die Abrechnungsseite besuchen.

## Unbezahlte Rechnung

Ist die letzte Rechnung nicht bezahlt, zeigt eine Zeile unter dem Status dies an:
- Karte: „Zahlung am 10. Nov. 2026 abgelehnt: unzureichende Deckung.“
- Banküberweisung: „Rechnung KAN-0041 über 2.490,00 € war am 3. Nov. 2026 fällig.“

Eine zweite Zeile nennt das Datum, ab dem der Zugang eingeschränkt wird, spätestens 14 Tage nach der Rechnung (14 Tage nach ihrem Fälligkeitsdatum bei Banküberweisung), oder seit wann er eingeschränkt ist. Bis zu diesem Datum bleibt der Arbeitsbereich nutzbar, und ein Banner oben auf jeder Seite zeigt das Datum; Abrechnungsadministratoren sehen dort auch den fälligen Betrag. Sobald der Zugang eingeschränkt ist, werden Abrechnungsadministratoren auf diese Seite geleitet.

Klicken Sie zum Bezahlen auf **Karte aktualisieren und bezahlen**: Das Stripe-Kundenportal öffnet sich, um die Karte zu aktualisieren, und bei Ihrer Rückkehr wird die Rechnung sofort von der neuen Karte abgebucht. Wurde die Karte nicht geändert, bezahlen Sie die Rechnung über **Rechnung öffnen** mit derselben Karte auf der Rechnungsseite. Bei Banküberweisung öffnet **Rechnung bezahlen** die Rechnung mit den Bankdaten; bei einer Rechnung, die Stripe nicht mehr erneut einzieht, öffnet es die Rechnungsseite zur Zahlung per Karte. Erfordert Abrechnungsadministrator.

**Plan ändern** bleibt ausgegraut, bis die Rechnung bezahlt ist.

## Abonnement abschließen

Um ein Abonnement abzuschließen, müssen die Rechnungsinformationen vollständig sein: Unternehmen, E-Mail, Adresse, Land und, in der Europäischen Union, die USt-IdNr. (siehe [Rechnungsinformationen](#rechnungsinformationen)). Fehlt etwas, listet der Dialog **Plan wählen** die fehlenden Felder auf und die Zahlungsschaltflächen bleiben deaktiviert. Klicken Sie auf **Rechnungsinformationen vervollständigen**, um den Dialog zu schließen und zum ersten fehlenden Feld zu wechseln. Sobald die Angaben gespeichert sind, werden die Zahlungsschaltflächen verfügbar.

Aktivieren Sie vor der Zahlung **Ich akzeptiere die Allgemeinen Geschäftsbedingungen**. Bei jedem Planwechsel aktivieren Sie das Kästchen erneut.

Sie können auf zwei Arten zahlen:
- **Per Karte zahlen**: für monatliche oder jährliche Abrechnung. Die Stripe-Zahlungsseite öffnet sich. Die Karte wird bei jeder ausgestellten Rechnung belastet.
- **Per Überweisung zahlen**: nur für jährliche Abrechnung. Kadratis stellt die Rechnung aus und öffnet sie. Die Rechnung ist innerhalb von 30 Tagen zahlbar.

Es wird keine Mehrwertsteuer berechnet. Jede Rechnung trägt den Vermerk „TVA non applicable, art. 293 B du CGI“.

## Plan ändern

Öffnen Sie **Plan ändern**, wählen Sie das Abrechnungsintervall und bestätigen Sie mit **Plan ändern (Karte)** oder **Plan ändern (Überweisung)**.

- **Von monatlich zu jährlich**: Die Änderung gilt sofort. Ein neuer Jahreszeitraum beginnt heute, der nicht genutzte Teil des laufenden Monats wird gutgeschrieben und die Differenz in Rechnung gestellt. Bei Karte wird sie sofort belastet. Verlangt Ihre Bank eine Bestätigung der Zahlung, öffnet sich die Zahlungsseite und der Plan ändert sich, sobald die Rechnung bezahlt ist. Bei Überweisung ist die Rechnung innerhalb von 30 Tagen zahlbar.
- **Von jährlich zu monatlich**: Die Änderung gilt am Ende des Jahreszeitraums. Bis dahin zeigt die Seite „Wechselt am … zu monatlich.“ mit dem Datum an. Klicken Sie auf **Jährlich beibehalten**, um bei jährlicher Abrechnung zu bleiben.

Für den Wechsel von Überweisung zu Karte ist eine gespeicherte Karte erforderlich. Haben Sie keine, fordert Sie eine Stripe-Seite auf, eine hinzuzufügen. Danach öffnet sich der Tarifdialog wieder, damit Sie den Wechsel bestätigen.

Der Planwechsel eines laufenden Kartenabonnements erfordert keine vollständigen Rechnungsinformationen. Ein per Überweisung bezahlter Wechsel erfordert sie.

## Rechnungsinformationen

Diese Angaben erscheinen auf Ihren Rechnungen. Kadratis kopiert sie in Ihren Stripe-Kundendatensatz, wenn Sie ein Abonnement abschließen und jedes Mal, wenn ein Feld gespeichert wird.

Der Bereich enthält Unternehmen, E-Mail, Empfängername, Telefon, Adresse (Zeile 1, Zeile 2, Postleitzahl, Stadt, Bundesland/Kanton), Land und USt-IdNr.

Jedes Feld wird einzeln gespeichert, ohne Speichern-Schaltfläche. Ein Textfeld wird gespeichert, wenn Sie es verlassen oder die Eingabetaste drücken, das Land sobald Sie es auswählen. Oben rechts auf der Seite erscheint „Wird gespeichert...“ und dann „Gespeichert“. Lehnt der Server einen Wert ab, steht der Grund unter dem Feld, und das Feld zeigt wieder den gespeicherten Wert. Ein Text, den Sie beim Verlassen der Seite noch eingeben, wird zuerst gespeichert. Um einen Wert zu entfernen, leeren Sie das Feld und verlassen Sie es.

Das Feld **Land** ist eine durchsuchbare Liste. Ein Land, das in einer früheren Version als Freitext eingegeben wurde, erscheint leer, bis Sie ein Land aus der Liste auswählen.

Pflichtfelder sind mit einem Sternchen markiert:
- **Unternehmen**
- **E-Mail**
- **Adresszeile 1**, **Postleitzahl** und **Stadt**
- **Land**
- **USt-IdNr.**, wenn das Land zur Europäischen Union gehört

Sie können unvollständige Angaben stehen lassen und später ergänzen. Solange etwas fehlt, listet eine Zeile unter den Feldern es auf, zum Beispiel „Vor dem Abschluss eines Abonnements erforderlich: E-Mail, Stadt.“ Vor dem Abschluss eines Abonnements müssen die Angaben vollständig sein.

Frühere Versionen von Kadratis hatten eine separate Karte mit Kundeninformationen. Wenn Sie diese ausgefüllt haben, erscheinen ihre Werte in den entsprechenden leeren Rechnungsfeldern und werden als Rechnungsinformationen gespeichert, sobald Sie das nächste Mal ein Feld ändern.

Bei einem Land der Europäischen Union wird die USt-IdNr. an Stripe übermittelt und auf Ihren Rechnungen ausgewiesen. Wenn Stripe sie nicht akzeptiert, zeigt Kadratis „Die USt-IdNr. wurde nicht akzeptiert. Prüfen Sie sie in den Rechnungsinformationen.“ Korrigieren Sie die Nummer und versuchen Sie es erneut.

## Rechnungshistorie

Ihre Rechnungen werden in einer Tabelle unter den Rechnungsinformationen aufgeführt:
- Rechnungsnummer und Datum
- Betrag
- Status (Entwurf, Offen, Bezahlt, Storniert, Uneinbringlich)
- **Ansehen**: Rechnung im gehosteten Stripe-Viewer öffnen
- **Herunterladen**: Rechnungs-PDF herunterladen

Die fünf neuesten Rechnungen werden zuerst angezeigt. Klicken Sie auf **Alle anzeigen**, um die übrigen zu sehen.

Jede Rechnung wird außerdem per E-Mail an die Rechnungs-E-Mail-Adresse gesendet. Das PDF hat das Format A4. Seine Sprache richtet sich nach dem Land der Rechnungsadresse: Französisch für Frankreich und Monaco, Deutsch für Deutschland und Österreich, Spanisch für Spanien, Englisch für alle anderen Länder. Bei einem französischen Unternehmen zeigt die Rechnung außerdem seine SIREN, die aus der USt-IdNr. abgeleitet wird.
