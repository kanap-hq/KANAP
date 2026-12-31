import type { FaqContent } from './types';

const content: FaqContent = {
  meta: {
    title: 'FAQ',
    description: 'Freie Software, Standardsupport und Enterprise-Support, Preise, Testphase, Hosting, Datensicherung und Abrechnung bei Kadratis.',
  },
  header: {
    eyebrow: 'FAQ',
    title: 'Häufige Fragen.',
    lead:
      'Alles, was Sie über Kadratis wissen müssen, Lizenz, Preise, Hosting, Kad und Agenten. Wenn Sie Ihre Antwort nicht finden, schreiben Sie uns.',
  },
  groups: [
    {
      label: 'Lizenz & Open Source',
      items: [
        {
          q: 'Unter welcher Lizenz steht Kadratis?',
          a: 'Kadratis steht unter der <a href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener" target="_blank">AGPL v3</a>, einer weithin anerkannten Open-Source-Lizenz, die von der OSI genehmigt ist. Sie können die Software frei nutzen, ändern und weitergeben. Die Copyleft-Klausel der AGPL stellt sicher, dass jeder, der eine modifizierte Version als Service betreibt, seine Änderungen teilen muss. Das schützt die Community und hält Kadratis wirklich offen.',
        },
        {
          q: 'Darf ich Kadratis kommerziell nutzen?',
          a: 'Ja. Interne Nutzung, kommerzielle Nutzung, externes SaaS, alles erlaubt. Die Copyleft-Regelung verpflichtet Sie nur dann zum Teilen Ihrer Änderungen, wenn Sie eine modifizierte Version als Netzwerk-Service betreiben. Rein interne Nutzung löst keine Verpflichtung aus.',
        },
        {
          q: 'Kann ich zu Kadratis beitragen?',
          a: 'Ja, gerne. Der vollständige Quellcode liegt auf <a href="https://github.com/kanap-hq/kanap" rel="noopener" target="_blank">GitHub</a>. Issues, Pull Requests und Diskussionen sind willkommen. Siehe CONTRIBUTING.md für die Richtlinien.',
        },
      ],
    },
    {
      label: 'Cloud & Testversion',
      items: [
        {
          q: 'Wie funktioniert die kostenlose Testversion?',
          a: "Die gemeinsame Kadratis Cloud beginnt mit einem kostenlosen 14-tägigen Test, ohne Kreditkarte und mit allen Funktionen. Sie starten mit Beispieldaten oder mit einem leeren Arbeitsbereich; drei geführte Pfade zeigen Ihnen Budget, IT-Landkarte und Projekte, und Kad kann Ihnen beim Import Ihrer Daten helfen. Aus Ihrem Arbeitsbereich können Sie außerdem ein Kennenlerngespräch von dreißig Minuten vereinbaren.",
        },
        {
          q: 'Was passiert nach meiner Testphase?',
          a: 'Nach Testende können Sie Ihre Daten 30 Tage lang einsehen und exportieren. Ein Abonnement auf der Seite Abrechnung aktiviert Ihren Arbeitsbereich wieder. Ohne Abonnement wird er nach diesen 30 Tagen von der Plattform gelöscht. Für Sicherungen gelten eigene Aufbewahrungsfristen.',
        },
        {
          q: "Was ist das Kennenlerngespräch?",
          a: "Ein Videogespräch von dreißig Minuten, kostenlos und unverbindlich, das Sie jederzeit aus Ihrem Test-Arbeitsbereich vereinbaren. Wir sehen uns Ihre Situation und Ihre Ziele an und was Kadratis dazu beitragen kann.",
        },
        {
          q: 'Was ist der Unterschied zwischen Cloud und Self-Hosting?',
          a: 'Beim Self-Hosting verwalten Sie Infrastruktur, Updates und Sicherungen selbst. In der Kadratis Cloud übernehmen wir das. Die gemeinsame Cloud enthält den Standardsupport. Der Enterprise-Support deckt Ihre eigene Installation ab oder umfasst eine dedizierte Produktionsinstanz.',
        },
        {
          q: 'Wo liegen meine Daten und Sicherungen?',
          a: 'Die gemeinsame Cloud läuft in Deutschland. Jede Nacht geht eine verschlüsselte Sicherung nach Frankreich. Die dedizierte Cloud läuft standardmäßig in Frankreich. Für die verschlüsselten Sicherungen der dedizierten Cloud wählen Sie Ihren eigenen S3-kompatiblen Speicher oder Hetzner in Deutschland. <a href="/de/security#cloud">Hosting und Sicherheit</a>',
        },
        {
          q: 'Wo sehe ich, ob die Kadratis Cloud verfügbar ist?',
          a: 'Die <a href="https://status.kadratis.com/">Statusseite</a> zeigt die Verfügbarkeit der gemeinsamen Cloud und der öffentlichen Website.',
        },
      ],
    },
    {
      label: 'Standardsupport und Enterprise-Support',
      items: [
        {
          q: 'Was umfasst der Standardsupport?',
          a: 'Der Standardsupport kostet auf Ihren Servern und in der gemeinsamen Kadratis Cloud jeweils 2.490 € netto pro Jahr. Nur die gemeinsame Cloud können Sie auch monatlich für 249 € netto buchen. Er umfasst den Produktivbetrieb mit bevorzugtem E-Mail-Support und 90 Tagen Support pro Version. Bei einem blockierenden Vorfall antworten wir innerhalb eines Arbeitstags. Schreiben Sie an <a href="mailto:support@kadratis.com">support@kadratis.com</a>.',
        },
        {
          q: 'Was bietet der Enterprise-Support zusätzlich?',
          a: 'Für 12.490 € netto pro Jahr deckt Ihr Vertrag Produktion und Abnahmeumgebung vor Ort oder in der dedizierten Cloud ab. Die Standardinstallation ist enthalten. In der dedizierten Cloud stellen wir Ihre Instanz bereit. Auf Ihren eigenen Servern begleiten wir Ihr Team nach dem <a href="https://doc.kadratis.com/de/on-premise/installation-example/">empfohlenen Verfahren</a> bis zur Inbetriebnahme auf einer dedizierten virtuellen Maschine. Andere Architekturen, Datenübernahme und Schulungen bieten wir separat an. Wir unterstützen jede Version ein Jahr und schreiben individuelle Update-Hinweise für Ihre Installation. Vierteljährlich besprechen wir unsere Supportzusagen, kommende Versionen und Ihre Prioritäten. Ihre Entwicklungswünsche prüfen und bearbeiten wir vorrangig. Hosting auf SecNumCloud-qualifizierter Infrastruktur bieten wir gegen Aufpreis mit einem separaten Angebot an.',
        },
        {
          q: 'Wie bearbeiten Sie blockierende Vorfälle im Enterprise-Support?',
          a: 'Wir verpflichten uns, innerhalb von 4 Geschäftsstunden mit der Bearbeitung zu beginnen. Wir streben eine Übergangslösung innerhalb eines Arbeitstags und eine Korrektur innerhalb von 5 Arbeitstagen an. Sie können den Vorfall auch telefonisch eskalieren und per Video untersuchen lassen.',
        },
      ],
    },
    {
      label: 'Abrechnung',
      items: [
        {
          q: 'Kann ich per Rechnung zahlen?',
          a: 'Den Standardsupport schließen Sie online ab. Jahresabonnements über 1.000 € in Euro können Sie per Überweisung innerhalb von 30 Tagen nach Rechnungsstellung bezahlen. Für einen Enterprise-Vertrag <a href="/de/contact">kontaktieren Sie uns</a>.',
        },
        {
          q: 'Kann ich zwischen Self-Hosting und Kadratis Cloud wechseln?',
          a: 'Ja. Kadratis ist in beiden Modi dasselbe Produkt. Kontaktieren Sie uns, wenn Sie von Self-Hosting zu Kadratis Cloud wechseln möchten oder einen Export benötigen, um die Plattform selbst zu betreiben.',
        },
        {
          q: 'Kann ich mein Abonnement kündigen?',
          a: 'Die gemeinsame Cloud kündigen Sie auf der Seite Abrechnung. Ihr Abonnement bleibt bis zum Ende des laufenden Abrechnungszeitraums aktiv. Beim Enterprise-Support gelten die Kündigungsbedingungen Ihres Vertrags.',
        },
      ],
    },
    {
      label: 'Kad (KI-Assistent)',
      items: [
        {
          q: 'Was ist der Unterschied zwischen den inkludierten Kad-Nachrichten und Bring Your Own Key?',
          a: 'Die gemeinsame Kadratis Cloud enthält 1.500 Kad-Nachrichten pro Monat, mit einem Modell, das wir ausgewählt und mit Kadratis getestet haben. In der dedizierten Kadratis Cloud mit Enterprise-Support sind es 10.000 pro Monat. Für noch leistungsfähigere Antworten können Sie über Bring Your Own Key State-of-the-Art-Modelle von OpenAI, Anthropic oder jedem kompatiblen Anbieter anbinden. BYOK lässt Sie zudem den Anbieter wählen, der Ihre Anfragen verarbeitet, und entfernt jede Nachrichten-Grenze.',
        },
        {
          q: 'Wie kann ich Kad steuern?',
          a: 'Auf Ebene des Arbeitsbereichs schaltet ein Administrator Kad ein oder aus, und Websuche und MCP lassen sich separat aktivieren oder deaktivieren. Auf Benutzerebene bestimmen rollenbasierte Berechtigungen, wer Kad nutzen darf und welche Module er lesen kann. Für eine Änderung ist die Stufe Mitglied bei Kad und beim Modul nötig, und jede Änderung wird als Vorschau gezeigt, die der Nutzer bestätigt. Der MCP-Zugriff ist schreibgeschützt. RBAC wird immer durchgesetzt, Kad sieht nie mehr, als der Nutzer sehen darf.',
        },
        {
          q: 'Wie verbinde ich Claude oder einen anderen KI-Assistenten mit Kadratis?',
          a: 'Über den MCP-Server von Kadratis, nur lesend, auf zwei Wegen. Claude, Claude Desktop und Claude Code verbinden sich ohne Schlüssel: Sie fügen Ihre Kadratis-Adresse als benutzerdefinierten Connector ein, melden sich mit Ihrem Kadratis-Konto an und klicken auf Zulassen. Jede Person liest dann mit ihren eigenen Zugriffsrechten. Andere Assistenten wie Cursor oder Ihre eigenen Skripte nutzen einen API-Schlüssel, den ein Administrator erstellt. Bei einer selbst gehosteten Installation muss Kadratis für die schlüssellose Verbindung aus Claude und Claude Desktop über HTTPS aus dem Internet erreichbar sein. Claude Code und API-Schlüssel funktionieren auch in einem internen Netzwerk.',
        },
      ],
    },
    {
      label: 'Agenten (KI-Automatisierung)',
      items: [
        {
          q: 'Sind die Agenten autonom?',
          a: 'Ja, von Grund auf. Ein Agent startet beaufsichtigt: Er schlägt Aktionen vor, und Sie prüfen sie. Während Kadratis misst, wie oft er richtig liegt, gewähren Sie ihm mehr Autonomie, bis er Routinearbeit selbstständig erledigt und nur das eskaliert, was einen Menschen braucht. Sie entscheiden, wie weit das geht.',
        },
        {
          q: 'Wie steuere ich, was ein Agent tun darf?',
          a: 'Sie legen die Autonomiestufe jedes Agenten fest und beschränken ihn auf die Operationen, die Sie erlauben. Agenten handeln nur über definierte Operationen, ohne direkten Datenbank- oder Shell-Zugriff. Jede Aktion wird protokolliert, Sie können jeden Agenten sofort pausieren, und Sie können begrenzen, was ein Agent für das LLM ausgibt.',
        },
        {
          q: 'Kann ich einem Agenten echte Arbeit anvertrauen?',
          a: 'Genau dafür sind die Kontrollen da. Ein Agent schließt anhand Ihrer eigenen IT-Daten, statt zu raten, nennt die genutzten Quellen und protokolliert jede Aktion in seinem Aktivitätsverlauf. Er gewinnt Autonomie, indem er sich an realen Aufgaben beweist, und Sie können ihn jederzeit stoppen.',
        },
        {
          q: 'Mit welchen Tools arbeiten Agenten heute?',
          a: 'Heute ein Service Desk. Ein autonomer Agent bearbeitet einen echten Service Desk in Produktion, und genau das beweist das Modell. Die Runtime ist darauf ausgelegt, andere Systeme zu steuern, Monitoring, Virtualisierung, Verzeichnisdienste und mehr, jeweils hinter einem Konnektor.',
        },
        {
          q: 'Kann ich meinen eigenen Agenten oder Konnektor schreiben?',
          a: 'Ja. Der Code ist offen, und die Schlussfolgerung eines Agenten ist getrennt von der Art, wie er mit einem bestimmten Tool spricht. Sie können einen Konnektor für das System schreiben, das Sie brauchen, oder die Arbeitsweise eines Agenten verändern, weil Sie den vollständigen Quellcode haben. Wenn Sie lieber möchten, dass wir einen Konnektor bauen, kontaktieren Sie uns.',
        },
        {
          q: 'Sind Agenten in der kostenlosen Open-Source-Version enthalten?',
          a: 'Ja. Agenten sind Teil des Open-Source-Produkts unter AGPL v3, ohne KI-Feature-Gate. Sie bringen Ihren eigenen LLM-Schlüssel mit, dasselbe Modell wie bei Kad. Hosten Sie die komplette Plattform kostenlos selbst, Agenten inklusive.',
        },
        {
          q: 'Was kostet der Betrieb von Agenten?',
          a: 'Agenten nutzen ein LLM, also bringen Sie Ihren eigenen Schlüssel mit und zahlen Ihren Anbieter für das, was sie verbrauchen. Kadratis selbst ist kostenlos selbst hostbar. Mit einem Ausgabenlimit pro Agent halten Sie die Kosten planbar.',
        },
        {
          q: 'Bleiben Agentenaktionen auf meinen eigenen Servern?',
          a: 'Bei einer selbstgehosteten Installation ja. Die Agenten-Laufzeit und ihre Aktionen laufen in Ihrer eigenen Installation. Als Ticket- und Dokumentinhalt verlässt sie nur, was der Agent an den von Ihnen gewählten LLM-Anbieter sendet, und nichts, wenn Sie das Modell auf Ihren eigenen Servern betreiben. Wenn Sie die Websuche einschalten, gehen kurze Anfragen an den Suchanbieter, ohne Objektreferenzen, Kennungen und E-Mail-Adressen.',
        },
      ],
    },
  ],
  cta: {
    title: 'Noch Fragen?',
    body: 'Schreiben Sie uns, wir lesen jede Nachricht.',
    primary: 'Kontakt aufnehmen',
    secondary: 'Testversion starten',
  },
};

export default content;
