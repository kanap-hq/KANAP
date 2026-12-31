---
title: "Kadratis 26.12.5 : pour finir l'année en beauté"
description: "La dernière version de 2026 importe l'inventaire de vos serveurs depuis un fichier, GLPI ou Netbox, et en tire la liste des mises à jour de sécurité à faire. Le module de connaissance a été refondu, les tâches, demandes et projets se relient aux fins de support annoncées, et Kadratis supporte maintenant le SSO via OpenID Connect."
date: 2026-12-31
topic: release
features: [it-landscape, knowledge, ai]
author: Friedrich
authorRole: Fondateur, DSI
draft: true
translationKey: kadratis-26-12-5
---

La 26.12.5 est la dernière version de l'année, et elle apporte beaucoup de nouveautés :

- L'inventaire de vos serveurs et de leurs logiciels s'importe d'un fichier, de GLPI ou de Netbox.
- La page Vulnérabilités vous donne, concrètement, les mises à jour à faire.
- Le module Connaissances a été graphiquement refondu et il gère mieux la collaboration sur un même document.
- Le rapport des fins de support vous montre les serveurs et applications impactés, et permet d'y lier des tâches, demandes ou projets.
- Vos équipes se connectent avec Keycloak ou tout autre serveur OpenID Connect, cloud ou on-premise.

## Import de l'inventaire

![L'import de l'inventaire : les questions qui restent, puis ce qui va changer.](/screenshots/blog/inventory-import-review-2026-12-31.png)

Une cartographie se périme dès qu'on cesse de la tenir à la main. L'information existe pourtant déjà, dans GLPI, dans Netbox ou dans l'export d'un outil d'inventaire.

**Le sas d'import.** Kadratis lit la source et reconnaît les serveurs et les logiciels déjà présents. **Votre avis** vous permet de décider pour le reste, en répondant à des questions simples. **Ce qui va changer** montre tout ce qui est prêt à être importé ou mis à jour. Rien n'est écrit avant votre clic sur **Mettre à jour Kadratis**.

**Kad répond aux questions simples.** Quand l'assistant est activé, l'agent IA parcourt les questions après chaque import, traite celles dont la réponse est sûre et explique pourquoi. Vous pouvez corriger chacune de ses réponses. Dans le doute, il suggère.

**Vos saisies restent.** Quand l'inventaire contredit une valeur saisie par quelqu'un, Kadratis montre les deux et vous demande laquelle garder. Quand GLPI et Netbox connaissent le même serveur, les deux sources se complètent : Netbox donne son nom, son site et sa baie ; GLPI donne son système d'exploitation et ses logiciels.

**Le run en autonomie.** Une fois la mise à jour automatique activée, GLPI est relu toutes les 6 heures et les serveurs déjà importés restent à jour. Les nouveaux serveurs et les différences attendent toujours votre avis.

**Une place pour les utilitaires.** Que faire de 7-Zip, des agents, des navigateurs et autres outils d'administration ? Pour ne pas polluer la liste des technologies et des applications, ces logiciels ont maintenant leur propre liste, **Utilitaires**. Vous pouvez choisir de suivre ou non leurs vulnérabilités.

Voir la page [Import de l'inventaire](https://doc.kadratis.com/fr/inventory-import/) du manuel.

## Vulnérabilités : les mises à jour à faire, dans l'ordre

![L'onglet « À mettre à jour » : la version à installer, les serveurs et les applications concernés.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Avec l'inventaire, Kadratis connaît les numéros de version précis de chaque package applicatif et de chaque système d'exploitation. La page Vulnérabilités s'ouvre donc maintenant sur les mises à jour à faire et non plus sur une liste de failles. Les plus urgentes viennent en premier : celles qui concernent une faille déjà exploitée, puis celles qui touchent vos applications les plus critiques.

Kadratis examine aussi les paquets des serveurs Linux et des conteneurs. Une nouvelle source, publiée par Kadratis, ajoute les correctifs que les éditeurs annoncent et que les bases publiques ne donnent pas toujours.

Le fonctionnement complet est expliqué dans l'article [Gestion des vulnérabilités : comment Kadratis vous aide](/fr/blog/gestion-des-vulnerabilites-mises-a-jour-a-faire).

## Fins de support : ce qui est prévu, ce qui manque

![Le rapport Fins de support : la colonne « Traité par » dit ce qui est prévu pour chaque échéance.](/screenshots/blog/end-of-support-handled-by-2026-12-31.png)

Savoir que PostgreSQL 14 arrive en fin de support est une chose. Savoir si quelqu'un s'en occupe en est une autre.

**Chaque échéance montre ce qui la traite.** Dans la colonne **Traité par**, rattachez un projet, une demande ou une tâche, ou créez-les depuis la ligne : le nom, la date, les serveurs et les applications sont déjà remplis. Quand une demande est convertie en projet, le rapport suit le projet.

**Les manques se voient.** **Rien de prévu** signale une échéance dont personne ne s'occupe, **Finit trop tard** un projet qui se termine après la fin du support, et **Serveurs non couverts** les serveurs oubliés. Ce sont aussi des filtres, pour préparer un comité.

Voir la page [Fins de support](https://doc.kadratis.com/fr/end-of-support/) du manuel.

## Connaissances : écrire, puis publier

![Un document publié en cours de modification : les lecteurs gardent le texte publié.](/screenshots/blog/knowledge-unpublished-changes-2026-12-31.png)

Corriger une procédure prend parfois plusieurs jours. Pendant ce temps, l'équipe d'exploitation doit continuer à lire la version validée.

**Le brouillon reste à côté du texte publié.** Vos modifications d'un document publié s'enregistrent sans que les lecteurs les voient. **Publier** les met en ligne et ajoute une version ; **Revenir au texte publié** les retire. Les agents IA suivent la même règle : ils s'appuient sur le texte publié.

**On écrit tout de suite.** Cliquez dans le texte et tapez : il n'y a plus de bouton Modifier, et l'enregistrement est automatique.

**La revue se demande au bon moment.** Quand vous demandez une revue, vous choisissez les relecteurs et les approbateurs. L'approbation publie le document.

**Une seule recherche.** Le champ de recherche couvre toutes les bibliothèques que vous pouvez lire, et l'arbre des bibliothèques et des dossiers reste affiché à gauche.

Voir la page [Connaissances](https://doc.kadratis.com/fr/knowledge/) du manuel.

## Se connecter avec Keycloak ou OpenID Connect

Kadratis acceptait déjà la connexion avec Microsoft Entra ID. Il accepte maintenant Keycloak et les autres serveurs OpenID Connect, dans le cloud comme sur site.

Le réglage et le test se font à l'écran, dans **Administration > Authentification**. Un compte existant est relié par son adresse e-mail, après confirmation, et un nouveau compte n'a aucun droit tant qu'un administrateur ne lui donne pas de rôle. Les rôles se gèrent dans Kadratis : les groupes de votre serveur ne sont pas lus.

Le guide [SSO OpenID Connect](https://doc.kadratis.com/fr/on-premise/sso-openid-connect/) mène de la création du client dans Keycloak à la première connexion.

## Autres améliorations

- **Fiches.** Une fiche s'ouvre sur le dernier onglet que vous avez utilisé pour ce type de fiche.
- **Montants et dates.** Un montant se saisit comme on l'écrit dans sa langue, et des dates incohérentes sont refusées.
- **Impact d'un actif.** L'analyse montre aussi les connexions et les interfaces qui s'arrêtent avec lui.
- **Refacturation.** Les sociétés qui paient sans consommer apparaissent, et la somme des montants nets est à zéro.
- **Menu Cartographie.** Les pages ont été réorganisées de façon plus logique, avec un nouveau groupe **Sécurité et risques**.

## Mettre à jour

Sur le service hébergé, vous êtes déjà en 26.12.5. Les vulnérabilités que le premier import fait apparaître n'envoient aucun e-mail.

Si vous hébergez Kadratis :

- Terminez d'abord les revues de documents en cours. Une revue ouverte avant la mise à jour, puis refusée, annulée ou finie sans approbateur, ramène le document au statut Brouillon. Faites ensuite une sauvegarde ; les migrations s'exécutent automatiquement au démarrage.
- Les vulnérabilités restent désactivées tant que vous ne les activez pas dans [Flux externes](https://doc.kadratis.com/fr/external-feeds/). Cette page liste aussi les adresses à ouvrir sur votre pare-feu, ou les miroirs à indiquer.
- La connexion OpenID Connect demande `SETTINGS_ENCRYPTION_SECRET` dans le fichier de configuration.

Lisez la section on-premise des [notes de version](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5), puis suivez la procédure du [guide d'exploitation](https://doc.kadratis.com/fr/on-premise/operations/#procedure-de-mise-a-jour).

## Suivre les nouvelles versions

- **Sur GitHub** : suivez le dépôt et choisissez « Releases » pour être prévenu à chaque version.
- **Sur le blog** : abonnez-vous au [flux RSS](/fr/blog/rss.xml).
- **Sur le site** : le [changelog](/fr/changelog) liste tous les articles de version.

[Détails techniques et liste complète des changements](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5)
