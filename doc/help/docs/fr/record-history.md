# Historique des fiches

L'historique d'une fiche liste les modifications qui lui ont été apportées : qui a modifié quoi, et quand. Il répond aux questions courantes, comme « qui a augmenté ce montant ? » ou « quand ce contrat a-t-il été délié ? », sans passer par le journal d'audit.

## Où le trouver

- **Onglet Historique**, le dernier onglet de la fiche : lignes budgétaires (voir [Lignes budgétaires](budget-lines.md#historique)), contrats, sociétés, départements, fournisseurs, sites, connexions, interfaces, applications, actifs, technologies, incidents, projets, demandes, tâches et contributeurs.
- **Bouton Historique** dans l'en-tête, qui ouvre l'historique dans un panneau latéral : [utilitaires](utilities.md), comptes, centres de coûts, calendriers de jours ouvrés, processus métier, dimensions et valeurs analytiques, et contacts.
- **Onglet Historique** d'un document de la base de connaissances, sous la liste de ses versions.
- **Onglet Historique** dans la fenêtre d'une personne, après **Identité** et **Accès aux données** (**Administration > Utilisateurs**), et **bouton Historique** dans la carte d'un rôle (**Administration > Rôles**).

Un incident garde aussi son onglet **Journal**. Le journal raconte ce qui s'est passé pendant l'incident. L'historique liste les modifications de la fiche.

Le fil d'activité d'un projet, d'une demande ou d'une tâche ne montre que les commentaires et les décisions. Les modifications de la fiche sont dans son historique. Sur une tâche, un commentaire écrit en changeant le statut affiche ce changement.

## Qui peut le voir

- Toute personne qui peut ouvrir la fiche peut lire son historique. Aucune autorisation supplémentaire n'est nécessaire.
- Avec un accès aux données limité à certaines sociétés ou à certains centres de coûts, une personne ne voit que l'historique des fiches comprises dans son accès. Voir [Accès aux données](data-access.md).
- Un incident restreint reste caché à qui ne peut pas le voir, de même que l'historique de ses tâches.
- L'historique d'une personne et d'un rôle fait exception : seule une personne qui administre les utilisateurs et a accès à toutes les données peut le lire. Il s'affiche pour chaque personne que vous ouvrez, y compris votre propre compte et une personne qui a plus de droits que vous.
- Une fois une personne ou un rôle supprimé, son historique ne s'ouvre plus depuis ces écrans. L'entrée de suppression reste dans le [Journal d'audit](audit-log.md).

## Ce que montre une entrée

L'historique liste une entrée par modification, la plus récente en haut. Chaque entrée indique :

- la date et l'heure de la modification ;
- son auteur : une personne, **Système** pour les modifications que Kadratis fait lui-même, **Import** pour les modifications chargées depuis un fichier, ou **Kad pour** une personne quand l'assistant a fait la modification en son nom ;
- pour la fiche elle-même, l'évènement : **Création**, **Modification** ou **Suppression** ; pour ses parties, le titre ou l'évènement de la partie ;
- chaque champ modifié, avec sa valeur avant et après (`avant → après`).

Une modification de montant indique l'année, la colonne, le total de l'année avant et après, et les mois modifiés. Les champs d'une entrée suivent l'ordre alphabétique de leur nom, comme dans le [Journal d'audit](audit-log.md).

Une modification faite par Kad laisse les mêmes entrées que la même modification faite à l'écran, marquées **Kad pour** la personne qui l'a approuvée. Quand vous demandez à Kad d'annuler une modification, l'annulation laisse ses entrées de la même façon.

Les historiques longs se chargent par pages : cliquez sur **Charger plus** en bas de la liste pour voir les modifications plus anciennes.

## Modifications des éléments d'une fiche

L'historique liste aussi les modifications des éléments d'une fiche. Sur une ligne budgétaire, par exemple :

- les montants, par année et par colonne budgétaire ;
- les dimensions analytiques ;
- les ventilations ;
- les liens et les pièces jointes ;
- les contacts ;
- les applications, technologies et actifs liés ;
- les tâches.

Après la suppression d’une dimension analytique ou d’une valeur, l’historique de la ligne budgétaire affiche encore son dernier nom si le journal d’audit l’a enregistré.

Sur une colonne budgétaire construite en **Quantité et prix**, l'entrée d'une saisie dit aussi ce qui a changé dans le calcul, juste au-dessus de la modification des montants :

- chaque propriété modifiée d'une ligne chiffrée : calendrier, quantité, unité, prix unitaire, prix par, fréquence, jours par mois ou période. La ligne est nommée par sa description, ou par son numéro quand elle n'en a pas. Par exemple : « Ligne chiffrée Consultant, calendrier : France → Allemagne » ;
- les jours ouvrés d'un calendrier, par calendrier et par année, quand vous utilisez à nouveau les lignes après une modification du calendrier. Par exemple : « Jours ouvrés de France 2027 : 218 → 217 » ;
- les calendriers qu'une copie de colonne n'a pas pu garder, dans les mots de l'aperçu de la copie.

Une colonne restaurée les liste de la même façon. Les entrées plus anciennes les montrent aussi.

Sur les autres fiches, l'historique liste de la même façon les liens et les éléments qu'elles portent : lignes budgétaires, applications, actifs, contrats, membres de l'équipe, contacts, dépendances, liens web, documents intégrés, pièces jointes, tâches, déploiements et notes par critère.

Un lien entre un projet ou une demande et une application, un actif ou une ligne budgétaire, ou entre une application et une ligne budgétaire, figure dans l'historique des deux fiches, quelle que soit celle à laquelle il a été ajouté ou retiré. Une modification de plusieurs liens à la fois donne à chaque fiche liée sa propre entrée.

Une tâche déplacée d'un projet, d'un contrat, d'une ligne budgétaire ou d'un incident vers un autre figure dans l'historique des deux : retirée du premier, avec la fiche où elle est allée, et ajoutée au second, avec la fiche d'où elle vient. Quand l'un des deux est un incident restreint que vous ne pouvez pas voir, l'historique de l'autre ne montre rien du déplacement.

Une modification d'un [job d'interface](interfaces.md#jobs) figure dans l'historique de chaque interface qui l'utilise. Un message lié à un job, ou délié, figure dans l'historique de son interface.

## Fiches que vous ne pouvez pas lire

Une entrée peut nommer une autre fiche, par exemple un contrat lié à la ligne. Si vous ne pouvez pas ouvrir cette fiche, l'entrée la désigne seulement par son type, par exemple « un contrat ». Une fiche supprimée depuis apparaît comme « un contrat supprimé ».

Sur un contrat, un projet ou une demande, une personne à l'accès aux données limité voit les lignes budgétaires hors de son accès comptées, sans leur nom : « et 2 lignes hors de votre accès ».

## Valeurs que l'historique ne montre pas

- Un changement de l'adresse e-mail, du téléphone, du mobile ou des notes d'un contact se lit **E-mail modifié**, **Téléphone modifié**, **Mobile modifié** ou **Notes modifiées**. La valeur reste hors de l'historique.
- L'historique d'une personne montre son nom, son adresse e-mail, son poste, ses téléphones, sa société, son département, son statut, son type de compte, ses rôles (rôle principal compris) et son accès aux données. Son mot de passe, son authentification à deux facteurs, son identifiant d'authentification unique et ses connexions en restent hors ; les connexions sont dans le [Journal d'audit](audit-log.md).
- L'historique d'un rôle montre son nom, sa description, chaque droit avec son niveau avant et après, et le rôle dont il est une copie.
- Pour un contenu long, l'entrée indique seulement qu'il a changé : **Contenu modifié** pour le corps d'un document de la base de connaissances, **Jours ouvrés modifiés** pour les jours d'un calendrier de jours ouvrés, **Description modifiée**, **Objectif modifié** ou **Situation actuelle modifiée** pour les textes longs des autres fiches.

## Pages de paramètres { #settings-pages }

La plupart des pages de paramètres ont un bouton **Historique**, le dernier de leur en-tête. Il ouvre le même panneau latéral, avec les modifications des paramètres de cette page seulement : qui a modifié quelle valeur, et quand.

- Toute personne qui peut ouvrir la page peut lire son historique, y compris une personne en lecture seule.
- Chaque entrée montre les valeurs modifiées avant et après, dans les mots du [Journal d'audit](audit-log.md). Un secret remplacé, comme une clé d'API, se lit comme remplacé. Sa valeur n'apparaît jamais.
- Les utilisateurs, les rôles et l'accès aux données gardent l'historique de chaque personne et de chaque rôle (voir plus haut). Une page qui lance une opération, comme la copie d'un budget, n'a pas de bouton Historique : les fiches qu'elle modifie gardent leurs propres entrées.

## Demander à l'assistant

[Kad](ai-assistant.md#tool-calls) lit l'historique d'une fiche avec les mêmes droits que sa page. Demandez par exemple : « Qui a modifié les montants de BL-12 ? » ou « Qu'est-ce qui a changé sur TEC-3 cette année ? » Kad répond à partir de l'onglet Historique seulement : pour une fiche qui n'en a pas, il dit que Kadratis n'en garde pas l'historique.

## Le journal d'audit complet

L'historique s'en tient à ce dont un lecteur a besoin. Le relevé technique complet de chaque modification, pour tout l'espace de travail, reste dans **Administration > Journal d'audit**. Voir [Journal d'audit](audit-log.md).
