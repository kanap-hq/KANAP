---
title: "Kadratis 26.12.3 : simuler et valider une mise à jour de la roadmap"
description: "Le planificateur du portefeuille de projets montre les projets qui risquent de finir en retard, et pourquoi. Repriorisez, modifiez une échéance, ajoutez une demande, et validez les nouvelles dates en un clic. Le coût des projets compare maintenant les jours financés, prévus et réalisés de chaque prestataire."
date: 2026-12-15
topic: release
features: [portfolio, ai, it-landscape]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: kadratis-26-12-3
---

Une roadmap se construit souvent dans un tableur : les dates posées projet par projet, la charge estimée à part. Quand un projet dérape, il est difficile de dire pourquoi, et quand les priorités changent, il est encore plus dur de tout recalculer. Kadratis vous facilite la vie :

- La feuille de route indique quels projets risquent de finir en retard et quelles sont les ressources clés.
- La simulation essaie d'autres priorités, intègre une nouvelle demande ou une échéance, sans rien modifier avant la validation.

Le coût des projets compare aussi maintenant, pour chaque prestataire, les jours financés, prévus et réalisés.

## Quels projets finiront en retard, et pourquoi

![La feuille de route du portefeuille : les quatre indicateurs en haut, et le panneau « Pourquoi cette date » ouvert sur un projet en retard de sept semaines.](/screenshots/blog/roadmap-why-this-date-2026-12-15.png)

La roadmap se décide souvent sur des données statiques, sur des hypothèses dont il est difficile de tenir l'inventaire permanent et complet. Et même si on la construit une fois très rigoureusement, deux mois après, tout est à refaire : nouvelles priorités, ressources en plus ou en moins, les inévitables surprises... Le planificateur intégré à Kadratis facilite la construction et l'actualisation d'une feuille de route réaliste, fondée sur la disponibilité de vos contributeurs et la charge qui reste à faire sur chaque projet.

**Le planificateur s'ouvre directement sur la feuille de route.** Kadratis calcule les dates de chaque projet à partir de son rang, de sa charge, de ses dépendances et de la disponibilité de chaque personne. Quatre indicateurs résument le résultat : **Projets en retard**, **Ressources critiques**, c'est-à-dire les personnes dont la charge détermine la fin des projets en retard, **Fin de la feuille de route** et **À compléter**.

**Chaque date s'explique.** Cliquez sur un projet : le panneau **Pourquoi cette date** donne sa ressource critique et les jours qui lui restent, les semaines où le projet a été décalé ou mis en pause et par quels projets, les projets dont il dépend et son échéance, tenue ou manquée. Cliquez sur une personne : ses projets, ses jours sur chacun et la semaine où elle redevient disponible s'affichent.

**De nouvelles contraintes sur les projets.** Un projet peut avoir une **Échéance** et une date de démarrage au plus tôt (**Pas avant**). Son champ **Travail en équipe** dit comment il est mené : **Ensemble**, quand les contributeurs doivent avancer en même temps, ou **Chacun pour soi**, quand chacun peut avancer sur sa part dès qu'il est disponible. Un projet qui risque de manquer son échéance reçoit du temps en priorité, sans changer de rang.

**Les données manquantes sont listées.** **À compléter** recense les projets sans charge ou sans personne nommée, et les disponibilités laissées à leur valeur par défaut. Chaque ligne mène à la fiche à corriger.

Voir la page [Planification du portefeuille](https://doc.kadratis.com/fr/portfolio-planning/) du manuel.

## Simuler avant de valider

![Une simulation : sans PRJ-15, la feuille de route finit un mois plus tôt et PRJ-14 n'a plus que quatre semaines de retard.](/screenshots/blog/roadmap-simulation-2026-12-15.png)

**Travaillez sur votre roadmap sans rien modifier.** Choisissez **Simulation** : faites glisser un projet pour changer son rang, retirez-en un, changez le nombre de projets simultanés par personne ou testez une échéance. Les dates sont recalculées à chaque changement. La synthèse indique combien de projets finissent plus tôt, plus tard ou la même semaine, et combien d'échéances le plan respecte. **Comparer** mesure l'effet d'un paramètre sur la fin de la feuille de route, la durée moyenne des projets et les échéances tenues.

**Simulez une demande avant de l'accepter.** Une direction métier demande un nouveau projet : **Simuler une demande** le place dans la feuille de route selon son score, avec sa charge et son équipe, même incomplète. Vous voyez quels projets reculent avant de répondre. La simulation ne crée aucun projet.

**Valider enregistre une version.** **Copier le lien** garde la simulation pour la reprendre plus tard. **Valider** met à jour les dates prévues des projets et enregistre une version de la feuille de route. **Versions** retrouve chaque plan validé, **Fins décalées** montre les projets dont la fin a reculé depuis, et une nouvelle simulation peut repartir d'une version précédente.

**Le suivi dans la durée.** Le rapport **Bilan de la période** regroupe les changements de dates par validation de la feuille de route. Pour les projets terminés, **Flux et ancienneté** compare le jour de clôture à la fin prévue au lancement. La chronologie d'un projet signale les phases et les jalons qui sortent de ses dates prévues.

**Kad et le serveur MCP connaissent la feuille de route.** Demandez à Kad pourquoi un projet finit en mars, ou quels projets finiraient plus tard avec un seul projet à la fois par personne. Il explique les dates, simule une variante et propose la validation sous votre approbation : **Ouvrir la simulation** montre le classement, les paramètres et les dates exacts avant d'approuver.

**Qui voit, qui valide.**

- Ouvrir la feuille de route et simuler demande la lecture sur **Planification du portefeuille** et sur **Projets**.
- La lecture sur **Rapports du portefeuille** affiche la charge de chaque personne. Sans ce droit, la charge s'affiche par équipe.
- Valider demande **Planification du portefeuille** au niveau administrateur et **Projets** au niveau membre. Sur une installation on-premise, revoyez vos rôles personnalisés en conséquence.

## Le coût des projets : jours financés, prévus et réalisés

![Un prestataire payé par la ligne BL-111 sur le projet Workday : jours budgétés, prévus et réalisés par exercice, et détail des montants.](/screenshots/blog/project-funded-days-2026-12-15.png)

La 26.12.2 a livré l'onglet **Coûts** des projets, en première version. La 26.12.3 l'enrichit d'une question que se pose chaque chef de projet qui pilote des prestataires : les jours achetés suffiront-ils ?

**Les jours financés face à la charge.** Dans l'onglet **Coûts**, ouvrez la ligne budgétaire qui paie un prestataire. Pour chaque exercice, deux écarts comparent les jours prévus et les jours réalisés aux jours budgétés pour ce projet. **Détail des montants** montre ce que la ligne ajoute au coût du projet une fois le temps de la personne compté.

**Corrigez d'un côté ou de l'autre.** **Ajuster la charge** aligne la charge de la personne sur les jours financés, et la feuille de route en tient compte au calcul suivant. **Ajuster le budget** modifie la part du projet sur la ligne pour un exercice. Chaque ajustement s'affiche avant la confirmation. Le contrat, les autres projets et les temps saisis restent inchangés.

**Les manques se voient avant le gel du budget.** Un coût journalier ou une affectation manquante est signalé avant que le budget du projet soit figé. Kad indique quel tarif journalier s'est appliqué chaque année et d'où il vient.

Voir [Comparer les jours financés à la charge](https://doc.kadratis.com/fr/portfolio-projects/#comparer-les-jours-finances-a-la-charge) dans la page Projets du manuel.

## Autres améliorations

- **Interfaces.** La liste filtre par middleware, modèle et format sur tous les tronçons d'une interface, et **Sans middleware** retrouve les interfaces directes. La carte se recadre à chaque filtre, filtre par société et nomme les liens par code d'interface, référence ou nom. L'export des applications propose une copie de leurs sociétés et de leurs déploiements, à lire dans un tableur.
- **Données d'exemple.** Elles illustrent maintenant les contraintes de planification, le financement des prestataires et le budget des projets : un [espace d'essai](/fr/trial/start) montre la feuille de route dès le premier jour.

## Suivre les nouvelles versions

- **Sur GitHub** : suivez le dépôt et choisissez « Releases » pour être prévenu à chaque version.
- **Sur le blog** : abonnez-vous au [flux RSS](/fr/blog/rss.xml).
- **Sur le site** : le [changelog](/fr/changelog) liste tous les articles de version.

[Détails techniques et liste complète des changements](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.3)
