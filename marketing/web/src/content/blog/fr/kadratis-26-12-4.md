---
title: "Kadratis 26.12.4 : focus sur les interfaces"
description: "La fiche d'une interface est entièrement refondue : plusieurs sources et plusieurs destinations, une instance par environnement ou par site, les jobs et le mappage des champs. Les applications sont utilisées par défaut par tout le groupe, et Kad simule une feuille de route puis prépare sa validation dans la même demande."
date: 2026-12-24
topic: release
features: [it-landscape, ai]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: kadratis-26-12-4
---

La 26.12.4 est consacrée aux interfaces : leur fiche est entièrement refaite, et un [article dédié](/fr/blog/documenter-ses-interfaces-du-flux-metier-au-job) la présente en détail. Trois autres changements à retenir :

- Une application est utilisée par tout le groupe ou par les sociétés que vous choisissez. Elle n'est plus jamais sans société.
- Kad simule une feuille de route et prépare sa validation dans la même demande.
- Les dates et le bilan de la période se lisent plus facilement.

## Les interfaces : une seule fiche pour tout l'échange

![L'onglet Flux d'une interface : une source, trois destinations, deux via un middleware et une en direct.](/screenshots/blog/interface-flow-2026-12-24.png)

Jusqu'ici, une interface reliait une application source à une application cible. Un ERP qui envoie les mêmes données à trois applications demandait trois fiches, à tenir à jour séparément.

**Plusieurs sources, plusieurs destinations.** Une interface décrit maintenant tout l'échange, en direct ou via un middleware. Vous pouvez changer le trajet d'une destination en laissant les autres en place.

**Trois onglets structurent la fiche.** **Flux** dessine qui envoie quoi, et à qui. **Instances** documente le fonctionnement dans chaque environnement ou sur chaque site : déploiements, jobs et connexions réseau. **Mappage des données** précise les messages et leurs champs.

**Un niveau ou deux, selon votre organisation.** Pour une structure simple, les flux suffisent : qui envoie quoi, à qui, par quel middleware. Dans un groupe où chaque société a ses propres déploiements, les instances ajoutent un second niveau, au plus près des serveurs et des jobs.

**La carte des interfaces suit ces deux niveaux.** La vue **Flux** montre tous les échanges décrits, même sans instance. La vue **Instances** montre les déploiements réellement utilisés, environnement par environnement.

**Un job se décrit une seule fois.** Il a son nom, son lieu d'exécution et ses réglages : déclenchement, format, adresses. Plusieurs interfaces peuvent l'utiliser, et une modification faite dans la fenêtre du job vaut pour toutes.

**Un type d'interface.** Ce nouveau champ facultatif classe vos interfaces selon votre propre liste : huit types sont proposés au départ, dont interne, client, fournisseur et banque. La liste et la carte des interfaces filtrent par type. La catégorie de données devient facultative.

**Pour aller plus loin** : faut-il une interface ou plusieurs, comment partager un job, comment mesurer l'impact d'un changement ? Lisez [Documenter ses interfaces, du flux métier au mappage des champs](/fr/blog/documenter-ses-interfaces-du-flux-metier-au-job).

## Applications : tout le groupe par défaut

Une application pouvait n'avoir aucune société. Son nombre d'utilisateurs calculé restait alors à 0, et ses interfaces disparaissaient de la carte dès que vous choisissiez une société.

**Une nouvelle application est utilisée par tout le groupe**, y compris par les sociétés créées plus tard. Pour la limiter, décochez les sociétés qui ne l'utilisent pas : les autres restent cochées. **Tous** et **Aucun**, sous la liste, évitent de cocher les sociétés une par une.

**La dernière société ne peut plus être retirée.** Choisissez-en une autre, ou **Tout le groupe**. La même règle vaut dans la fiche, à l'import et avec Kad.

Voir la page [Applications](https://doc.kadratis.com/fr/applications/) du manuel.

## Kad : simuler et préparer la validation en une demande

**La feuille de route.** Demandez à Kad de limiter chacun à un projet à la fois et de préparer la validation : il simule la variante et vous la soumet dans la même réponse. **Ouvrir la simulation** montre le classement, les paramètres et les dates avant votre approbation. Si vous refusez, les dates des projets ne changent pas.

**Les contrats.** Donnez à Kad la référence d'un contrat et une date : il prépare la tâche de renouvellement, liée au contrat, et vous l'approuvez.

**Les dimensions analytiques.** Quand vous lui demandez quelle valeur choisir sur une ligne budgétaire, Kad propose aussi celles qu'aucune ligne n'utilise encore.

## Autres améliorations

- **Bilan de la période.** Le rapport du portefeuille écrit chaque changement avec les mots de l'écran et le nom des fiches, y compris dans ses exports.
- **Dates.** Elles s'écrivent de la même façon sur tous les écrans, par exemple « 13 oct. 26 ».
- **Échéances des projets.** Survolez une échéance pour savoir à quelle date de fin elle est comparée : la fin prévue sur la chronologie du projet, la fin calculée sur la feuille de route.
- **Imports.** Quand un fichier contient deux fois la même colonne, le message de refus la cite, dans votre langue. Quand Kad prépare un import, il montre chaque valeur modifiée, avant et après.
- **Carte des connexions.** Elle s'ouvre sur la production, avec un filtre par environnement. Cliquez sur une connexion : tout son trajet ressort, à travers les équipements traversés.
- **Fins de support.** Une version en support étendu apparaît à la fin de son support standard, avec la date de fin du support étendu.
- **Accessibilité.** Les lecteurs d'écran annoncent le nom des champs dans les fiches, les filtres et les fenêtres.

## Mettre à jour

**Vos interfaces sont reprises.** Chaque environnement déjà configuré devient une instance, avec ses connexions réseau. Les paramètres techniques de chaque flux passent dans un job. Les règles de mappage sont conservées.

**Vérifiez les applications sans société.** Elles passent à **Tout le groupe**, et leur nombre d'utilisateurs calculé passe de 0 à celui du groupe. Pour les revoir avant la mise à jour, choisissez **Aucune** dans le filtre **Sociétés** de la liste des applications.

**Si vous hébergez Kadratis**, faites une sauvegarde avant la mise à jour : les migrations s'exécutent automatiquement au démarrage, et le retour à la version précédente passe par une restauration. Lisez la section on-premise des [notes de version](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4), puis suivez la procédure du [guide d'exploitation](https://doc.kadratis.com/fr/on-premise/operations/#procedure-de-mise-a-jour).

**Si vos scripts utilisent l'API**, revoyez ceux qui écrivent les paramètres techniques des interfaces : adresses, déclenchement, authentification et nom de job passent maintenant par les jobs.

## Suivre les nouvelles versions

- **Sur GitHub** : suivez le dépôt et choisissez « Releases » pour être prévenu à chaque version.
- **Sur le blog** : abonnez-vous au [flux RSS](/fr/blog/rss.xml).
- **Sur le site** : le [changelog](/fr/changelog) liste tous les articles de version.

[Détails techniques et liste complète des changements](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4)
