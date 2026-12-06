---
title: "Kadratis 26.12.1 : préparer le budget sans surprise"
description: "Les versions 26.11.10 et 26.12.1 poursuivent le perfectionnement de la gestion budgétaire : chaque ligne est prévisualisée avant une opération en masse, la saisie en quantité et prix est contrôlée par compte comptable et les filtres des rapports intégrés sont enrichis. Et plein d'autres choses encore ! Le tour des nouveautés."
date: 2026-12-06
topic: release
features: [budget, ai]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: kadratis-26-12-1
---

Décembre est le mois où l'on se prépare à la bascule budgétaire : reprendre le réel, copier des colonnes, vérifier que chaque ligne est saisie comme il faut. Les deux versions publiées depuis la 26.11.9 rendent ce travail plus sûr et plus facile :

- Les opérations budgétaires montrent chaque ligne avant l'écriture.
- Un compte peut exiger une saisie en quantité et prix et les lignes qui s'en écartent sont signalées.
- Les rapports budgétaires et les listes filtrent sur plusieurs valeurs à la fois.
- Un changement en masse demandé à Kad permet une prévisualisation fiche par fiche avant l'approbation.
- Chaque page de paramètres garde l'historique de ses changements.
- Une nouvelle page regroupe tous les réglages, et Kad sait également vous guider pour les trouver.

## Voir avant d'agir sur le budget

![Copier les colonnes budgétaires : l'aperçu filtré sur « À remplacer », la phrase qui résume l'effet et les totaux par devise.](/screenshots/blog/budget-copy-preview-2026-12-06.png)

Copier le réel de l'année dans le budget de l'année suivante touche des centaines de lignes d'un coup. Jusqu'ici, les options de prévisualisation étaient peu ergonomiques.

**Maintenant,** **Copier les colonnes budgétaires**, **Vider une colonne budgétaire** et **Copier les indicateurs annuels** affichent l'aperçu dès que les options sont choisies. Une phrase fait la synthèse : combien de montants et de ventilations seront écrits dans quelle colonne et quelle année, combien remplaceront un montant existant, combien de lignes ne seront pas copiées.

**Des filtres pour faciliter le contrôle** : **À copier**, **À remplacer**, **Non copiées**, **En erreur** pour la copie ; **À vider** et **Sans montant** pour la remise à zéro. Les totaux par devise, au pied de la grille, suivent le filtre. L'aperçu s'exporte, pour le relire à tête reposée ou le faire valider.

**Une confirmation exploitable.** Avant d'agir, la confirmation précise les colonnes et les années, le nombre de lignes concernées et le nombre de montants remplacés, et rappelle que l'action est irréversible.

Voir la page [Paramètres du budget](https://doc.kadratis.com/fr/budget-operations/) du manuel.

## Des comptes saisis en quantité et prix

![La liste des lignes budgétaires avec la colonne « À vérifier » affichée, des lignes marquées « Quantité et prix ».](/screenshots/blog/budget-lines-to-check-2026-12-06.png)

Certaines dépenses n'ont de sens qu'en quantité et prix : des jours de prestation au taux journalier, des licences au prix unitaire. Une ligne saisie en montant annuel sur un tel compte n'explique pas grand-chose ; on peut maintenant contrôler que cette saisie est correctement réalisée.

**Le réglage est sur le compte.** Dans le plan comptable, **Saisie en quantité et prix** indique que les lignes de ce compte s'attendent en quantité et prix, avec leurs unités : personnes, jours ou pièces. Posé sur un compte de consolidation, il vaut pour les comptes qui s'y rattachent, sauf ceux qui ont leur propre réglage, et chaque compte montre d'où lui vient le sien.

**Les écarts sont signalés, rien n'est refusé.** Une ligne dont une colonne est saisie en simple montant passe « à vérifier » : un point orange sur l'année et la colonne concernées, une colonne **À vérifier** dans la liste des lignes, un compte dans la tuile **Hygiène des données** du tableau de bord. La même colonne signale aussi une ligne dont le compte n'appartient pas au plan comptable de la société qui paie.

**Sur tous les chemins d'écriture.** Le chargement d'un fichier budgétaire, la modification en masse, la copie de colonnes et les aperçus de Kad signalent les lignes qui ne respectent pas la règle, sans bloquer.

Voir les pages [Plans comptables](https://doc.kadratis.com/fr/chart-of-accounts/) et [Lignes budgétaires](https://doc.kadratis.com/fr/budget-lines/) du manuel.

## Filtrer sur plusieurs valeurs

![Un rapport budgétaire filtré sur deux centres de coûts et une valeur de dimension, la liste à cases ouverte.](/screenshots/blog/report-multi-filter-2026-12-06.png)

Un rapport budgétaire ne montrait qu'un centre de coûts, une nature run ou build, une valeur par dimension. Comparer deux directions demandait deux rapports.

**Dans les rapports budgétaires.** Le centre de coûts, run ou build et chaque dimension analytique prennent maintenant plusieurs valeurs. Un centre coché emporte ses sous-centres. Une ligne retenue correspond à l'une des valeurs cochées de chaque filtre. L'export rappelle, en clair, toutes les valeurs cochées dans sa feuille de paramètres.

**Dans les listes et le portefeuille.** Les applications se filtrent sur leurs fournisseurs, leurs responsables et la résidence des données ; les tâches sur leur priorité, leur phase, leur responsable et leur demandeur. La feuille de route, le planning, les contributeurs et le rapport des fins de support suivent. Les valeurs proposées restent celles que la personne a le droit de voir.

**Un seul champ partout.** Fermé, il tient sur une ligne avec « +N » ; ouvert, il liste des cases sous une recherche. Les liens enregistrés avant la version s'ouvrent toujours.

Voir la page [Rapports](https://doc.kadratis.com/fr/reports/) du manuel.

## Kad : un changement en masse relu fiche par fiche

![Dans Kad, la carte d'un changement de responsable sur quatre applications, une case décochée et le compte « 3 gardées sur 4 ».](/screenshots/blog/kad-bulk-card-2026-12-06.png)

Depuis la 26.11.9, Kad change un champ sur toute une sélection d'applications ou de lignes budgétaires. Sa carte donnait un compte et une phrase : on approuvait sans voir les fiches touchées.

**Maintenant, la carte liste chaque fiche.** « Mets Nadia Lemaire responsable IT des applications de la catégorie Analytics » : la carte montre une ligne par fiche, avec sa référence, son nom et la valeur avant et après. Les fiches qui ont déjà cette valeur et celles que vous n'avez pas le droit de modifier sont comptées à part.

**On écarte ce qu'on ne veut pas toucher.** Décocher une fiche la retire de la carte, et le compte suit : « 3 gardées sur 4 ». L'approbation n'écrit que les fiches gardées. Après coup, chaque ligne de la carte dit **Modifiée**, **Non modifiée** ou **Écartée**.

**Rien d'invisible n'est écrit.** Si la sélection a changé entre la carte et l'approbation, par exemple parce qu'une autre personne a modifié une fiche, l'approbation est refusée et rien n'est écrit : on demande une nouvelle carte à Kad.

Kad lit et cite désormais les valeurs des listes par leur nom, comme les écrans, et lit les contributeurs du portefeuille, comme le serveur MCP.

Voir [Modifier des fiches en masse](https://doc.kadratis.com/fr/ai-assistant/#changing-records-in-bulk) dans la page de Kad du manuel.

## L'historique des modifications

![La page Devises avec le panneau Historique ouvert : les devises autorisées modifiées, par qui, quand, avant et après.](/screenshots/blog/settings-history-2026-12-06.png)

Un taux de change modifié, un gel levé, un rôle élargi : pour savoir qui l'avait fait, il fallait chercher dans tout le journal d'audit, accessible aux seuls administrateurs.

**Un bouton Historique sur les pages de paramètres.** La plupart des pages de paramètres, de l'organisation, des modules et de l'installation, ont un bouton **Historique** : qui a changé quoi, quand, avec la valeur avant et après. Sur une page qui tient une liste, chaque entrée nomme la ligne modifiée.

**Un journal lisible.** Les champs dans votre langue, des valeurs lisibles, les fiches liées par leur référence et leur nom. Le détail d'un export dit sa recherche, son tri et ses filtres.

**Les personnes et les rôles ont leur historique.** Identité, rôles et accès aux données d'une personne ; nom et droits d'un rôle. Il se lit à l'écran, et par Kad et le serveur MCP pour qui administre les utilisateurs avec accès à toutes les données.

**Les liens se voient des deux côtés.** Un lien posé ou retiré entre deux fiches apparaît dans l'historique de l'une et de l'autre. L'historique d'une ligne budgétaire dit ce qui a changé dans ses lignes de quantité et prix, et un changement fait par Kad n'y écrit qu'une entrée, comme à l'écran.

Voir les pages [Journal d'audit](https://doc.kadratis.com/fr/audit-log/) et [Historique des fiches](https://doc.kadratis.com/fr/record-history/) du manuel.

## Trouver un réglage, et le changer sans bouton Enregistrer

![La page Tous les paramètres, une recherche sur « API key » et les pages trouvées, sous Mon compte et Administration, chacune avec son chemin de menu.](/screenshots/blog/all-settings-search-2026-12-06.png)

Les réglages se trouvent à plusieurs niveaux : le compte de l'utilisateur, le menu de chaque module, l'administration, l'installation. Rien ne disait où chercher.

**Une page Tous les paramètres.** Ouverte depuis le menu de votre compte, elle liste toutes les pages de paramètres que vous pouvez ouvrir, rangées par Mon compte, par module, Administration et Installation, chacune avec son chemin de menu. Sa recherche trouve une page par son nom ou par celui de ses principaux réglages.

**Kad sait où se règle quoi.** « Où change-t-on la devise par défaut ? » : Kad répond par le chemin de menu et le lien de la page, et dit si vous pouvez la modifier. Sinon, il nomme le droit qui manque et qui peut le donner. Les clients MCP ont la même recherche.

**Trois mots pour trois portées.** Administration pour l'organisation, Paramètres pour un module, Mon compte pour la personne : dans les menus, les pages, Kad et le manuel. Les noms des modules sont plus courts dans le menu du haut.

**Les paramètres s'enregistrent seuls.** La logique d'auto-save est maintenant déployée sur toutes les pages. Plus de bouton Enregistrer. L'en-tête de la page dit **Enregistré** ou **Non enregistré** au fil des actions.

**« Mon compte » a un onglet Sécurité.** On y change son mot de passe sans passer par un e-mail, et les autres appareils sont déconnectés dans les quinze minutes. Les personnes qui ont accès au serveur MCP créent leurs propres clés d'API dans **Applications connectées**.

Voir les pages [Tous les paramètres](https://doc.kadratis.com/fr/all-settings/) et [Où se règle quoi](https://doc.kadratis.com/fr/settings-map/) du manuel.

## Autres améliorations

- **Un droit Organisation.** L'identité visuelle, l'authentification et le journal d'audit relèvent d'un droit à part, donné à tous les rôles Administrateur et à ceux qui administraient les utilisateurs. Le rôle livré Lecteur budget lit toujours toutes les lignes et tous les rapports, mais n'ouvre plus les paramètres du budget.
- **Identité visuelle.** Un espace sans logo propre affiche celui de Kadratis, clair ou sombre selon le mode. **Utiliser le nom de l'espace de travail** affiche le nom à la place de tout logo.
- **Intégrations.** GLPI, PRTG et Netbox ont la même carte de connexion : un état, **Tester** et **Enregistrer**, le dernier test avec sa date et sa réponse.
- **Sélecteurs.** Les sociétés, les départements et les contrats de support montrent leur référence à côté du nom, et taper une référence dans le sélecteur trouve la fiche.
- **Premiers pas.** L'indication de l'étape devient une ligne sous la barre du haut et ne couvre plus la page.
- **Saisie.** Un nom écrit avec deux espaces, une tabulation ou une espace insécable entre ses mots est reconnu par les imports, les changements en masse et Kad. Une tâche que vous vous attribuez ne vous envoie plus d'e-mail.

## Pour les installations on-premise

Certains réglages de l'installation passent à l'écran, dans **Administration > Installation**, et s'appliquent sans redémarrage. Une valeur posée dans le fichier de configuration reste prioritaire et s'affiche verrouillée.

- **Courriel** : un serveur SMTP ou un compte Resend, avec un message d'essai.
- **Sécurité** : la durée de session, la durée de vie des liens de mot de passe et d'invitation, la conservation des événements de connexion.
- **Flux externes** : les flux de vulnérabilités et le catalogue de technologies, activés ou non, et le test de la clé NVD.
- **Fichier de configuration** : en lecture seule, la valeur prise par chaque variable et sa provenance ; les secrets n'apparaissent que comme définis ou non.
- **Microsoft Entra ID** : l'application Microsoft se règle et se teste sur la page Authentification, et la connexion Microsoft s'active sans redémarrage. Un interrupteur coupe la synchronisation quotidienne de l'annuaire pour un espace.
- **Images** : l'image de l'API peut passer les migrations en étape séparée, et `GET /health/ready` dit à un orchestrateur si une instance peut recevoir du trafic. L'image web tourne sans les droits root. Une installation par compose ne change rien.

Recommandé : renommer `AI_SETTINGS_ENCRYPTION_SECRET` en `SETTINGS_ENCRYPTION_SECRET` (l'ancien nom marche toujours) et comparer votre fichier de configuration avec `infra/.env.onprem.example`, qui liste désormais toutes les variables avec leur valeur par défaut. Le manuel gagne une [référence de la configuration](https://doc.kadratis.com/fr/on-premise/configuration-reference/).

## Mettre à jour

Sur le service hébergé, il n'y a rien à faire : vous êtes déjà en 26.12.1.

Si vous hébergez Kadratis et suivez la branche stable, passez directement à la 26.12.1. Aucune action n'est demandée, et les migrations s'exécutent au démarrage. Lisez d'abord la section on-premise des notes des versions [26.11.10](https://github.com/kanap-hq/KANAP/releases/tag/v26.11.10) et [26.12.1](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1). La procédure est dans le [guide d'exploitation](https://doc.kadratis.com/fr/on-premise/operations/#procedure-de-mise-a-jour).

## Suivre les nouvelles versions

- **Sur GitHub** : suivez le dépôt et choisissez « Releases » pour être prévenu à chaque version.
- **Sur le blog** : abonnez-vous au [flux RSS](/fr/blog/rss.xml).
- **Sur le site** : le [changelog](/fr/changelog) liste tous les articles de version.

[Détails techniques et liste complète des changements](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1)
