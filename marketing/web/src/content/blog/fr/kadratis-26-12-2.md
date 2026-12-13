---
title: "Kadratis 26.12.2 : le plein de fonctionnalités"
description: "La version 26.12.2 livre la première version des coûts projet, en intégrant profondément votre portefeuille avec le budget de la DSI. Elle apporte aussi les valeurs liées des dimensions analytiques pour accélérer la saisie, des applications et interfaces déployées par société, et un chart Helm pour faciliter les installations Kubernetes."
date: 2026-12-14
topic: release
features: [portfolio, budget, it-landscape, ai]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: kadratis-26-12-2
---

Kadratis suivait la charge des projets en jours et le budget en montants, sans relier les deux. La 26.12.2 les réunit dans le coût de chaque projet, et apporte d'autres nouveautés :

- Un onglet Coûts sur les projets et les demandes : le temps valorisé, la part des lignes budgétaires liées, les coûts saisis, avec un budget figé au lancement et un écart suivi.
- Les dimensions analytiques proposent des valeurs liées : choisir une valeur remplit les champs qui en dépendent.
- Les applications, les interfaces et les déploiements disent quelles sociétés du groupe ils servent.
- Les installations sur site gagnent un chart Helm pour Kubernetes.

## Le coût des projets directement lié au budget de la DSI

![L'onglet Coûts d'un projet : le budget figé, le réalisé, l'atterrissage prévu et l'écart, puis la synthèse par type de contrat et par nature de coût.](/screenshots/blog/project-costs-2026-12-13.png)

Le coût d'un projet se construit généralement dans Excel : le temps passé repris de l'outil de gestion de projet, multiplié par des taux tenus ailleurs, les factures des prestataires et des achats retrouvées dans l'ERP.

**Maintenant, chaque projet et chaque demande a un onglet Coûts.** Il donne l'estimation, le réalisé et l'atterrissage prévu, exercice par exercice, à partir de trois sources : le temps de l'équipe valorisé au coût journalier de chaque personne ou de son type de contrat, la part des lignes budgétaires liées au projet, et les coûts directement saisis à la main. Le budget du projet se fige à son passage **En cours**, et l'écart avec l'atterrissage prévu est détaillé : une ligne révisée, un coût ajouté, le temps d'une équipe ou d'une ressource qui dérive.

**Le budget de la DSI et les projets, dans un même référentiel.** Ce calcul est possible grâce à l'intégration des modules de Kadratis : le budget et le portefeuille de projets partagent les mêmes lignes, les mêmes personnes et les mêmes types de contrat. Une ligne budgétaire liée à un projet y apporte sa part, et la réviser dans le budget révise le coût du projet. Un prestataire payé par une ligne n'est compté qu'une fois, et son temps peut être valorisé au TJM saisi sur sa ligne budgétaire. C'est ce qui distingue Kadratis des outils où le portefeuille de projets et le budget vivent séparément.

**Qui voit quoi.** Un droit dédié, **Coûts du portefeuille**, décide qui voit les montants et qui voit le coût journalier de chacun. Kad, l'agent IA, et le serveur MCP lisent ces coûts avec les droits de l'utilisateur connecté.

**Une première version, qui va s'enrichir.** Cette première implémentation fournit l'essentiel : l'estimation, le réalisé, l'atterrissage prévu, le budget figé et l'écart. Elle s'enrichira dans les prochaines versions.

Voir la page [Projets](https://doc.kadratis.com/fr/portfolio-projects/#costs) du manuel.

## Dimensions analytiques : les valeurs liées

![La page d'une valeur de la dimension Service IT, avec ses champs liés : le domaine IT et run ou build.](/screenshots/blog/linked-values-2026-12-13.png)

Sur une ligne budgétaire, plusieurs champs se déduisent souvent l'un de l'autre : le service IT « Messagerie » relève toujours du domaine Poste de travail et du run. Il fallait pourtant renseigner chaque champ sur chaque ligne, et rien ne vérifiait leur cohérence.

**Une dimension peut configurer des champs liés.** Dans le panneau Propriétés d'une dimension, **Champs liés** dit ce que ses valeurs renseignent : **Run ou build**, ou une autre dimension. Chaque saisie met alors à jour les autres : le service Messagerie pose le domaine IT « Poste de travail » et le type « Run ».

**Une saisie plus rapide, moins d'erreurs.** Choisissez le service sur une ligne budgétaire : le domaine IT et run ou build se remplissent seuls. Deux champs de moins à renseigner par ligne, et une seule correspondance tenue au même endroit pour tout le budget, au lieu d'une saisie répétée qui finit par diverger. Rien n'est imposé : les champs restent modifiables, et sur une ligne existante, un changement de valeur propose **Mettre à jour** ou **Laisser en l'état** quand un champ déjà rempli n'est pas conforme. La modification en masse, le fichier budgétaire et Kad suivent la même règle.

**Les écarts se voient et se corrigent en une fois.** Une ligne qui s'écarte de ses valeurs liées apparaît dans la colonne **À vérifier**, compte dans la tuile **Hygiène des données** et porte une marque à côté du champ. **Aligner les valeurs liées** remet d'accord les lignes sélectionnées, avec un aperçu ligne par ligne. Kad prépare le même alignement sous votre approbation.

**Toutes les dimensions se valent.** L'ancienne dimension par défaut devient une dimension comme les autres : elle peut être renommée, supprimée ou désactivée. Conséquence : un fichier budgétaire exporté avant la version est refusé, exportez-en un nouveau.

Voir [Champs liés](https://doc.kadratis.com/fr/analytics/#linked-fields) dans la page Dimensions analytiques et [Valeurs liées](https://doc.kadratis.com/fr/budget-lines/#linked-values) dans la page Lignes budgétaires du manuel.

## Groupes multi-sociétés : qui utilise quoi ?

![L'onglet Déploiements d'une application avec deux productions, chacune avec ses sociétés et ses serveurs.](/screenshots/blog/deployments-per-company-2026-12-13.png)

Dans un groupe, une application ne sert pas toujours toutes les filiales, et elle tourne parfois en plusieurs exemplaires : une installation du MES par société ou par région, par exemple.

**Les sociétés d'une application.** Dans les propriétés d'une application, choisissez les sociétés qui l'utilisent, éventuellement leurs départements, ou **Tout le groupe**. Le nombre d'utilisateurs peut se déduire des effectifs de ces sociétés et départements. Les sociétés s'affichent et se filtrent dans la liste des applications, et passent par la modification en masse, l'import et l'export.

**Les sociétés d'une interface** suivent celles de ses deux applications source et cible (mode « **Automatique** »), ou se restreignent à certaines. La liste des interfaces a une colonne et un filtre **Sociétés**, et la carte des interfaces un filtre **Société**.

**Plusieurs déploiements dans un environnement.** Chaque déploiement d'application a un nom facultatif, par exemple « Europe » ou « Usine de Lyon », et permet de préciser les sociétés qu'il concerne. Un déploiement sans société sert toutes celles de l'application. Une liaison d'interface relie des déploiements qui servent une société de l'interface, et une interface se duplique pour une société. Les serveurs affichent leurs **Sociétés servies**.

**Retirer une société sans surprise.** Avant de retirer une société d'une application, Kadratis liste les interfaces, les déploiements et les liaisons qui lui sont liés. C'est la première étape vers un rapport qui permettra d'afficher la cartographie complète d'une société d'un groupe ; l'inventaire indispensable quand une filiale quitte le groupe, en un clic.

Kad lit, filtre et modifie ces sociétés et ces déploiements, sous votre approbation.

Voir les pages [Applications](https://doc.kadratis.com/fr/applications/#deployments) et [Interfaces](https://doc.kadratis.com/fr/interfaces/#companies-of-an-interface) du manuel.

## Autres améliorations

- **Processus métier.** Un projet liste les processus qu'il sert dans son onglet **Relations**, et une demande convertie lui transmet les siens. L'onglet Relations d'un processus montre les applications de ses sous-processus, et les demandes et projets qui le concernent.
- **Nombres dans votre langue.** Montants, quantités et pourcentages suivent la langue de votre profil sur tous les écrans et rapports : « 650 000 » en français, « 650,000 » en anglais. Les axes des graphiques budgétaires regroupent les milliers, et leurs infobulles donnent le montant et la part.
- **Recherche par référence.** Taper le début d'une référence (`CTR-1`, `COMP-`) trouve les fiches dans les listes et les sélecteurs des sociétés, départements, fournisseurs, contacts, contrats, projets, demandes, tâches et documents. Le filtre rapide d'un plan comptable trouve un compte par le début de son numéro.
- **Contributeurs.** La page d'un contributeur a un onglet **Historique**.
- **Journal d'audit.** Chaque lien envoyé depuis une fiche avec **Envoyer le lien** laisse une entrée : qui, quelle fiche, combien de destinataires. Les adresses et le message ne sont pas conservés.
- **Fenêtres.** Dans une fenêtre plus haute que l'écran, le titre et les boutons restent visibles, et seul le contenu défile.
- **Refus dans votre langue.** Un nom ou une adresse déjà pris, une colonne de montant fautive dans le fichier budgétaire : les refus sont traduits.
- **Essai.** L'espace d'essai se crée au clic sur **Activer mon espace** : les filtres de sécurité des messageries, qui ouvrent les liens à l'avance, ne consomment plus le jeton.

## Pour les installations on-premise

**Kadratis s'installe sur Kubernetes.** Un chart Helm, dans `infra/helm/kadratis/`, installe l'API et le web derrière un point d'entrée unique. PostgreSQL, le stockage objet et la messagerie restent les vôtres. Le manuel gagne une page [Installer sur Kubernetes](https://doc.kadratis.com/fr/on-premise/installation-kubernetes/), avec l'ordre du retour arrière et un dimensionnement mesuré : deux processus API pour une cinquantaine de personnes qui travaillent en même temps. Avant chaque version, une recette installe le chart, fait la mise à jour depuis la version précédente et revient en arrière, sur un cluster de test.

- **Adresse des clients.** Le conteneur web transmet l'adresse du client à l'API : derrière un point d'entrée unique, chaque client est compté et journalisé sous sa propre adresse.
- **Démarrage.** Une base vide n'a plus besoin de ses extensions créées à l'avance quand le rôle applicatif en est propriétaire, et une migration en échec affiche le détail de PostgreSQL.
- **Fuseau horaire.** Sur un serveur hors UTC, les cumuls mensuels de temps, les réservations de la feuille de route et les échéances des tâches de contrat ne reculent plus d'un jour.
- **Ménage.** `scripts/onprem/prune-images.sh` supprime les images des versions précédentes.

## Mettre à jour

Si vous préparez votre budget dans un fichier exporté avant la mise à jour, sa colonne `analytics:default` n'est plus reconnue : renommez-la avec le code de la dimension, affiché dans son champ **Code** (par exemple `analytics:cost_pool`), ou exportez un nouveau fichier pour le récupérer.

Sur le service hébergé, vous êtes déjà en 26.12.2. Pour que vos équipes voient l'onglet Coûts, donnez-leur le droit **Coûts du portefeuille** : seul le rôle Administrateur l'a par défaut.

Si vous hébergez Kadratis, faites une sauvegarde avant la mise à jour : la migration supprime les anciennes tables CAPEX, inutilisées depuis le budget unifié, et le retour arrière passera par une restauration. Les migrations s'exécutent automatiquement au démarrage. Lisez la section on-premise des [notes de version](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2), puis suivez la procédure du [guide d'exploitation](https://doc.kadratis.com/fr/on-premise/operations/#procedure-de-mise-a-jour).

## Suivre les nouvelles versions

- **Sur GitHub** : suivez le dépôt et choisissez « Releases » pour être prévenu à chaque version.
- **Sur le blog** : abonnez-vous au [flux RSS](/fr/blog/rss.xml).
- **Sur le site** : le [changelog](/fr/changelog) liste tous les articles de version.

[Détails techniques et liste complète des changements](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2)
