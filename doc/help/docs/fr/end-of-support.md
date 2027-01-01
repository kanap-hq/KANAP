# Fins de support

Le rapport Fins de support liste ce qui a atteint, ou atteint bientôt, la fin de son support, et ce que chaque élément touche : les serveurs qui le font tourner et les applications qui en dépendent. Il nomme aussi les projets, les demandes et les tâches qui traitent chaque échéance, et permet d'en rattacher ou d'en créer. Une seconde liste montre les données manquantes qui empêchent le rapport de répondre.

Ouvrez-le depuis **Cartographie > Fins de support**, dans le groupe **Sécurité et risques**. Il faut `infrastructure:reader`. Les colonnes, les lignes et les choix de filtre qui concernent les applications n'apparaissent que si vous pouvez aussi lire les applications. Ce qui traite chaque échéance a ses propres droits (voir [Traité par](#traite-par)).

## Échéances

La liste **Échéances** montre une ligne par élément dont le support est fini, ou finit dans l'horizon.

Ce que le rapport surveille :

| Type | Ce qui finit | D'où vient la date |
|---|---|---|
| **Technologie** | Une version en service sur un serveur en service, ou déclarée par une application en service | La fin du support standard et étendu de la version, sur la [technologie](technologies.md#apercu) |
| **Système d'exploitation** | Une version d'un système d'exploitation en service sur un serveur en service | La fin du support standard et étendu de la version, sur la technologie de la famille **Système d'exploitation** |
| **Application** | Une application en service | Sa date de fin de support. Sans date, la fin de support la plus proche de son [logiciel suivi](applications.md#tracked-software), avec cette version dans la colonne **Version** |
| **Matériel** | Un actif physique en service | Sa fin de vie ou la fin de son contrat de support, indiquée dans la colonne **Version** |

Les actifs retirés, les applications désactivées et les versions que personne n'utilise sont exclus. Les [utilitaires](utilities.md) le sont aussi : leurs fins de support s'affichent sur leurs fiches.

**Horizon**, au-dessus de la liste : 6, 12, 24 ou 36 mois. 12 mois par défaut.

**Colonnes** : **Type**, **Élément** (sa référence et son nom), **Version**, **Date de fin**, **État**, **Traité par**, **Serveurs** et **Applications** (combien chaque élément en touche). **Choisir les colonnes** ajoute **Support étendu jusqu'au**, **Noms des serveurs**, **Noms des applications**, **Dernière fin prévue** (la date la plus tardive parmi ce qui traite l'échéance) et **Serveurs non couverts** (leurs noms).

**Trier, filtrer et rechercher** se font comme dans toutes les listes : cliquez sur un en-tête pour trier, utilisez le champ placé dessous pour filtrer, et la zone de recherche pour trouver un élément par son nom, sa version ou sa référence.

- **Type** et **État** : cochez une ou plusieurs valeurs.
- **Traité par** : cochez une ou plusieurs des valeurs **Rien de prévu**, **Demande en cours**, **Finit trop tard**, **Prévu**, **Non visible pour vous** et **Serveurs non couverts**.
- **Date de fin** trie et filtre sur la date affichée dans la colonne.
- **Noms des serveurs**, **Noms des applications** et **Serveurs non couverts** se filtrent. Ces colonnes n'ont pas de tri.

L'adresse de la page garde l'horizon, la recherche, les filtres et le tri. Copiez-la pour partager la liste.

**État** :

- **Hors support** : toutes les dates de fin sont passées.
- **Support étendu** : le support standard est fini, le support étendu court encore. **Date de fin** donne la fin du support standard. Survolez l'état, ou ouvrez la ligne, pour voir jusqu'à quand court le support étendu.
- **Fin proche** : le support finit dans l'horizon.

**Ce que touche un élément** : cliquez sur une ligne pour ouvrir un panneau à droite, avec les serveurs et les applications derrière ses compteurs, ainsi que les projets, les demandes et les tâches qui la traitent. Chaque nom ouvre sa fiche. Le nom en haut du panneau ouvre celle de l'élément. Fermez le panneau pour retrouver la liste là où vous l'aviez laissée.

- Une version de technologie touche les serveurs sur lesquels elle est installée, et les applications qui la déclarent ou sont hébergées sur un serveur qui la porte (y compris les machines virtuelles d'un tel serveur).
- Un système d'exploitation touche les serveurs qui utilisent cette version, les applications déployées sur eux et sur ce qu'ils contiennent, et les applications qui le déclarent dans leur onglet **Exploitation**. Le lien en haut de son panneau ouvre la technologie.
- Un matériel touche ses serveurs, ce qu'ils contiennent, et les applications déployées sur l'ensemble. Le matériel lui-même n'est pas l'un de ses serveurs.
- Une application touche les serveurs sur lesquels elle est déployée. Sur un cluster, ce sont le cluster et ses membres en service.

Les serveurs d'une technologie ou d'un système d'exploitation se comptent comme dans la colonne **Serveurs** de la [liste des technologies](technologies.md) : les serveurs en service où la version est installée, clusters exclus. Les serveurs d'un matériel sont les actifs qu'il porte, clusters exclus. Les applications d'un cluster comptent toujours.

### Traité par

La colonne **Traité par** montre ce qui traite chaque échéance : des projets, des demandes et des tâches. Vous les rattachez vous-même, car un projet lié à une technologie ne dit ni pourquoi il est lié, ni quelle version il concerne.

Que choisir :

- **Une tâche** : pour un travail simple.
- **Une demande** : quand le travail doit passer par l'approbation et la feuille de route.
- **Un projet** : quand le travail est déjà décidé.

**Rattacher** : cliquez sur **+** dans la colonne ou dans le panneau, puis au choix :

- cherchez parmi les projets, demandes et tâches ouverts, par nom ou par référence, et choisissez-en un ;
- ou choisissez **Nouvelle tâche**, **Nouvelle demande** ou **Nouveau projet** sous la liste. Le nom est par exemple « Fin de support : PostgreSQL 14 », ou le texte que vous avez saisi.

**Créer** : une fenêtre s'ouvre, déjà remplie, et un clic sur **Créer** suffit :

- Le nom et la date. Modifiez-les au besoin.
- **Serveurs** et **Applications** : ce que l'élément touche, tout étant coché. Décochez ce que ce projet, cette demande ou cette tâche ne traite pas. La case au-dessus de chaque liste coche ou décoche toute la liste.

Ce que vous créez est lié aux serveurs et aux applications restés cochés, et rattaché à l'échéance.

La date proposée est celle de l'échéance quand elle est encore à venir : l'échéance d'une tâche, la date de livraison cible d'une demande, l'échéance d'un projet. Pendant le support étendu, c'est la fin du support étendu.

Rattachez-en autant que nécessaire, de tout type : par exemple un projet pour les serveurs de production et une tâche pour le dernier serveur de test. Le rattachement vaut pour cette seule échéance : une autre version de la même technologie, ou l'autre date du même matériel, garde les siens.

**Les conversions sont suivies pour vous** : quand une demande rattachée est approuvée puis [convertie en projet](portfolio-requests.md#convertir-une-demande-en-projet), le projet la remplace dans le rapport, avec la mention « Issu de REQ-12 ». Si la demande est liée à plusieurs projets, ils apparaissent tous. Une tâche [convertie en demande](tasks.md#convertir-une-tache-en-demande) est suivie de la même façon. Vous n'avez rien à rattacher de nouveau.

La colonne nomme la fiche qui traite l'échéance, ou les compte par type quand il y en a plusieurs. Survolez-la pour voir leurs noms et leurs dates.

**Ce que dit la colonne** :

- **Rien de prévu** : rien d'ouvert ne traite l'échéance.
- **Demande en cours** : seules des demandes la traitent, et aucune n'est encore convertie.
- **Finit trop tard** : au moins l'un d'eux finit après la fin du support. La date lue est la fin prévue d'un projet, la date de livraison cible d'une demande ou l'échéance d'une tâche. C'est le dernier à finir qui compte. Tant que le support étendu court, la date comparée est la fin du support étendu. Un élément déjà hors support ne porte jamais cette mention.
- **Prévu** : un projet ou une tâche la traite, et aucune date n'est trop tardive.

Un projet ou une tâche au statut **Terminé** ou **Annulé** ne compte plus, pas plus qu'une demande au statut **Rejeté**. Si cette demande venait d'une tâche encore ouverte, la tâche compte de nouveau. Quand rien d'autre n'est ouvert, la ligne revient à **Rien de prévu** tant que l'élément est encore en service.

**Serveurs non couverts** : pour une technologie ou un système d'exploitation, Kadratis compare les serveurs de la ligne avec ceux qui sont liés aux projets, demandes et tâches qui la traitent. Quand des serveurs ne sont liés à aucun d'eux, la colonne dit combien, par exemple « 2 serveurs non couverts ». Pour les couvrir :

- liez-les à l'un des projets, demandes ou tâches déjà rattachés : ouvrez la ligne et cliquez sur l'icône de lien au bout de sa ligne. Les serveurs et les applications qui manquent encore sont cochés dans la fenêtre, ceux déjà liés restent tels quels ;
- ou rattachez ou créez pour eux un autre projet, une autre demande ou une autre tâche.

Les liens ajoutés ou retirés sur la page du projet, de la demande ou de la tâche comptent aussi. Ce que vous ne pouvez pas lire compte également. Une application et un matériel se traitent d'un seul tenant : aucun serveur n'est compté pour eux.

**Ouvrez la ligne** pour voir :

- **Traité par** : chaque projet, demande ou tâche avec son statut, sa date et, pour une technologie ou un système d'exploitation, à combien des serveurs il est lié, par exemple « 3 sur 8 serveurs ». L'icône de lien lui lie d'autres serveurs et applications. La croix au bout de la ligne le détache. Pour un projet issu d'une demande, la croix détache la demande.
- **Autres projets et demandes liés** : ceux qui sont liés à l'élément, ou aux serveurs comptés sur la ligne, pour une autre raison. Pour les serveurs, la ligne dit à combien. Ils ne comptent pas dans la colonne. Si l'un d'eux traite l'échéance, cliquez sur **Rattacher** sur sa ligne.
- **Serveurs** : ceux que rien ne couvre portent la mention **Non couvert**.

**Liens avec l'élément** : rattacher lie aussi le projet, la demande ou la tâche à l'application ou à l'actif. Pour une technologie ou un système d'exploitation, seul un projet est lié à la technologie. Détacher laisse ce lien en place. Retirer le lien dans l'onglet **Relations** ne détache rien de l'échéance.

**Droits** :

- Pour voir ici les projets, les demandes ou les tâches, il faut le droit de les lire tous, chaque type à part : `portfolio_projects:reader`, `portfolio_requests:reader` ou `tasks:reader`. Un Business Contributor, qui ne lit que ce à quoi il participe, ne l'a pas.
- Ce que vous ne pouvez pas lire est compté sans être nommé, par exemple « 2 éléments auxquels vous n'avez pas accès ». L'état de la ligne repose alors sur ce que vous pouvez lire. Si vous ne pouvez rien lire de ce qui est rattaché, il est **Non visible pour vous**.
- Si vous ne pouvez lire aucun des trois types, la colonne et son filtre n'apparaissent pas.
- Pour rattacher ou détacher, il faut aussi `infrastructure:member`, ou `applications:member` pour une application. Pour créer depuis la ligne, il faut en plus le droit de créer ce type de fiche. Pour lier d'autres serveurs, il faut le droit de modifier ce projet, cette demande ou cette tâche.

Rattacher et détacher apparaissent dans l'historique de l'élément et dans celui du projet, de la demande ou de la tâche.

## Données manquantes

La liste **Données manquantes** montre les fiches à compléter pour que les échéances soient justes. Elle se trie et se filtre par **Donnée manquante**, **Fiche**, **Lié à** et **Version** ; **Choisir les colonnes** ajoute **Type de fiche**. Cliquez sur une ligne pour ouvrir la fiche.

| Donnée manquante | Ce que cela signifie |
|---|---|
| **Application hébergée sans serveur** | Une application hébergée sur site ou en cloud privé n'a aucun serveur sur un déploiement en service |
| **Machine virtuelle sans hôte** | Aucun actif ne contient cette machine virtuelle |
| **Technologie sur site sur aucun serveur** | Une technologie dont le type d'hébergement est sur site (Sur site, Colocation) ne tourne sur aucun serveur |
| **Technologie sans type d'hébergement des paramètres de la cartographie** | Le type d'hébergement de la technologie n'est plus dans la liste **Types d'hébergement** des paramètres. Choisissez-en un autre sur la technologie |
| **Serveur de base de données sans technologie de base de données** | Un serveur tient un rôle de base de données pour une application, mais ne porte aucune technologie de la famille **Base de données** |
| **Application avec SSO sans technologie d'identité** | Une application utilise le SSO et n'a aucune technologie de la famille **Annuaire et identité** |
| **Lien de technologie sans version** | Un serveur ou une application utilise une technologie sans dire quelle version |
| **Version en service sans date de fin de support** | Le rapport ne peut pas dire quand cette version finit |

Les lignes qui concernent des applications demandent le droit de lire les applications.

## Export

**Exporter** télécharge la liste à l'écran dans un fichier CSV ou Excel : les lignes que gardent son horizon, ses filtres et sa recherche, dans l'ordre de la liste, avec les colonnes que vous voyez. Les en-têtes suivent la langue de votre écran, et les dates sont de vraies dates dans le fichier Excel, qui ajoute une feuille **Paramètres** avec les filtres. **Élément** et **Fiche** donnent deux colonnes chacun : la référence et le nom. **Traité par** donne quatre colonnes : **Traité par : références**, **Traité par : noms**, **Non visible pour vous** (combien d'autres vous ne pouvez pas lire) et **Prise en charge** (l'état). Le bouton est grisé tant que la liste à l'écran n'est pas chargée. Voir [Fichiers CSV et Excel](csv-files.md).

## Demander à l'assistant

[Kad](ai-assistant.md) lit les deux listes, **Échéances** et **Données manquantes**, avec les mêmes droits que le rapport. Il nomme chaque élément par sa référence (`APP-4`, `AST-12`, `TEC-3`) et lit un horizon à la fois : 6, 12, 24 ou 36 mois. Kad liste les échéances 30 à la fois et peut lire les pages suivantes ; ses décomptes et ses totaux couvrent toutes les échéances. Quand vous ne pouvez pas lire les applications, Kad dit qu'il a laissé de côté les lignes des applications.

Kad lit aussi ce qui traite chaque échéance : les projets, les demandes et les tâches, leurs références et leurs noms, l'état de l'échéance et les serveurs non couverts. Il nomme à part les autres projets et demandes liés. Il peut filtrer et compter les échéances sur ce critère. Il signale ceux que vos droits ne couvrent pas.

Avec votre approbation, Kad rattache un projet, une demande ou une tâche à une échéance ou l'en détache, avec les mêmes droits que sur la page.

Kad peut aussi ajouter des versions de technologie et corriger leurs dates de support, avec votre approbation. La fin de support d'une application est un champ de l'application : Kad la modifie comme il modifie l'application, avec les droits de la page [Applications](applications.md).

Demandez par exemple : « Quelles applications arrivent en fin de support dans les six mois ? », « Échéances de fin de support des douze prochains mois par type », « Quelles fins de support n'ont rien de prévu ? », « Quels serveurs ne sont couverts par aucun projet ni aucune tâche ? », « Rattache PRJ-12 à la fin de support de PostgreSQL 14 », « Quelles fiches faut-il compléter pour le rapport de fin de support ? », « La version 16 de PostgreSQL finit son support le 31/12/2028 » ou « Efface la date de fin de support étendu de la version 14 de TEC-3 ».

## Conseils

- **Commencez par les données manquantes** : un serveur sans ses technologies, ou une version sans date, n'apparaît jamais dans les échéances.
- **Regardez à 24 mois** : réglez **Horizon** sur 24 mois et **Traité par** sur **Rien de prévu**. La liste montre les éléments qui attendent encore une décision, à temps pour prévoir un budget. Créez la tâche, la demande ou le projet depuis la ligne.
- **Utilisez le catalogue** : les technologies ajoutées depuis le catalogue arrivent avec leurs dates de fin de support. Elles viennent d'endoflife.date, ou des pages officielles de l'éditeur pour les produits que Kadratis tient à jour (voir [Versions issues du catalogue](technologies.md#versions-issues-du-catalogue)).
