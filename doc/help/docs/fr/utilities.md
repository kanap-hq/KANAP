# Utilitaires

Un utilitaire est un outil courant installé sur vos serveurs, comme un navigateur, 7-Zip, Notepad++ ou un agent de sauvegarde. Personne ne le gère comme une application, et rien n'en dépend. Il peut tout de même avoir des vulnérabilités : autant savoir quels serveurs l'ont, et dans quelle version.

La liste Utilitaires range ces outils à part de vos applications et de vos technologies.

## Où le trouver

- Chemin : **Cartographie > Utilitaires**, dans le groupe **Applications**, sous **Applications**
- Route : `/it/utilities`
- Permissions :

| Action | Permission |
|---|---|
| Voir la liste et les fiches, exporter | `infrastructure:reader` |
| Créer, modifier, changer de type | `infrastructure:member` |
| Supprimer | `infrastructure:admin` |

[Changer de type](#change-type) depuis ou vers une application demande davantage de droits.

## Les trois types { #three-types }

Dans Kadratis, chaque logiciel a l'un de ces trois types :

| Type | Comment choisir |
|---|---|
| **Application** | Vos équipes s'en servent et vous la gérez : responsables, budget, déploiements. |
| **Technologie** | D'autres applications en dépendent : base de données, serveur web, langage. |
| **Utilitaire** | Un outil courant, installé sur vos serveurs : à recenser et à surveiller, sans plus. |

Les trois types partagent le même socle : versions, serveurs, fins de support et vulnérabilités. Ils diffèrent par ce que vous gérez autour :

| | Application | Technologie | Utilitaire |
|---|---|---|---|
| **Versions, serveurs, fins de support, vulnérabilités** | Oui, par son [logiciel suivi](applications.md#tracked-software) | Oui | Oui |
| **Responsables, contrats, lignes budgétaires** | Oui | Oui | Non |
| **Environnements et déploiements** | Oui | Non | Non |
| **Alertes de vulnérabilité par défaut** | Actives | Actives, sauf systèmes d'exploitation et services cloud | Désactivées |

Vous choisissez le type en créant la fiche. L'[import de l'inventaire](inventory-import.md) en propose un pour chaque logiciel qu'il trouve. Si le choix se révèle mauvais, [changez de type](#change-type) : les versions, les serveurs et les vulnérabilités restent.

## La liste { #list }

Chaque ligne est un utilitaire, avec sa référence (`UTI-12`).

| Colonne | Ce qu'elle montre |
|---|---|
| **Référence** | La référence de l'utilitaire |
| **Nom** | Le nom. Cliquez dessus pour ouvrir la fiche |
| **Éditeur** | L'éditeur, avec un filtre. Quand les vulnérabilités sont suivies, cliquez dessus pour ouvrir la page [Vulnérabilités](vulnerabilities.md) sur les produits de cet éditeur |
| **Versions** | La version, ou le nombre de versions quand il y en a plusieurs, par exemple « 3 versions ». Survolez-le pour voir chaque version avec ses serveurs |
| **Serveurs** | Le nombre de serveurs qui l'ont |
| **Vulnérabilités** | Les vulnérabilités à traiter qui sont dans vos alertes. **Sans identifiant** signifie qu'aucune vulnérabilité ne peut être recherchée. Affichée quand les vulnérabilités sont suivies |

La colonne **Vulnérabilités** reste vide tant que l'utilitaire est hors des alertes, ce qui est le cas par défaut. Voir [Vulnérabilités et alertes](#alerts).

La recherche porte sur le nom, l'éditeur et la référence.

**Actions** :

- **Nouvel utilitaire** (`infrastructure:member`) : crée un utilitaire. Voir [Créer un utilitaire](#create).
- **Exporter** (`infrastructure:reader`) : télécharge la liste dans un fichier CSV ou Excel, avec vos filtres, jusqu'à 10 000 lignes. Le fichier dit aussi si chaque utilitaire est dans les alertes.
- **Changer de type** (`infrastructure:member`) : change le type des utilitaires cochés. Voir [Changer de type](#change-type).
- **Supprimer** les lignes sélectionnées (`infrastructure:admin`) : la confirmation compte ce qui part avec elles, comme les liens aux serveurs. Une suppression est définitive.

## Créer un utilitaire { #create }

La plupart des utilitaires viennent de l'[import de l'inventaire](inventory-import.md), avec leurs versions et leurs serveurs. Pour en ajouter un à la main, cliquez sur **Nouvel utilitaire** et tapez son nom.

- **C'est un produit publié** : **Produits connus** en liste jusqu'à cinq sous le nom. Cliquez sur l'un d'eux pour créer l'utilitaire avec son éditeur, ses identifiants et, pour un produit du catalogue, ses versions. Un produit que vous avez déjà affiche sa référence, et un clic l'ouvre.
- **Il n'est pas dans la liste** : donnez son nom, puis son éditeur si vous le connaissez.

Un nom est unique parmi vos technologies et vos utilitaires réunis. Quand le nom est pris, Kadratis le dit : ouvrez la fiche existante et changez son type si besoin.

## La fiche d'un utilitaire { #record }

La fiche tient en une page. Son en-tête porte le nom, la référence (cliquez dessus pour la copier), le bouton **Historique**, **Changer de type**, et la corbeille pour les administrateurs de l'infrastructure. Les flèches ouvrent l'utilitaire précédent et le suivant de la liste. L'**Éditeur** se trouve dans le panneau des propriétés.

La page montre ensuite, de haut en bas :

- **Versions** : chaque version en service, avec ses fins de support et son interrupteur d'alerte. **Proposer des versions** offre des versions publiées à cocher.
- **Serveurs** : les serveurs qui ont l'utilitaire, avec la version de chacun.
- **Vulnérabilités** : les vulnérabilités trouvées pour ces versions. Affichée quand les vulnérabilités sont suivies.
- **Identifiants de vulnérabilité** : les identifiants de produit CPE et les noms CVE.org dont Kadratis se sert pour rechercher les vulnérabilités. Le groupe est replié, et son titre dit ce qu'il contient.
- **Notes** : un texte libre.

Ces sections fonctionnent comme sur une technologie : voir [Technologies](technologies.md). Quand aucun produit n'est relié à l'utilitaire, le haut de la page propose des produits au nom proche, ou une recherche. Voir [Relier une technologie à son produit](technologies.md#known-product).

Un utilitaire n'a ni responsable, ni contact de support, ni contrat, ni ligne budgétaire, ni projet, ni lien, ni document. Si l'un de vos utilitaires en a besoin, changez-le en technologie ou en application.

La fin de support d'un utilitaire s'affiche sur sa fiche. Le rapport [Fins de support](end-of-support.md) laisse les utilitaires de côté.

## Vulnérabilités et alertes { #alerts }

Kadratis recherche les vulnérabilités de vos utilitaires comme celles de vos technologies. Par défaut, les utilitaires sont hors des alertes de vulnérabilité : leurs vulnérabilités n'ajoutent rien aux compteurs, aux badges ni au tableau de bord. Vous pouvez les lire à tout moment :

- sur la fiche de l'utilitaire
- sur la page [Vulnérabilités](vulnerabilities.md) : cochez **Utilitaire** dans la colonne **Type**. Quand aucun utilitaire n'est dans vos alertes, la page le dit et propose **Tout afficher**.

Pour les suivre de plus près, vous avez deux choix :

- **Tous les utilitaires** : activez **Inclure les utilitaires dans les alertes de vulnérabilité** dans les [paramètres de la cartographie](it-ops-settings.md#vulnerabilities).
- **Un utilitaire, ou une version** : utilisez les interrupteurs de la section **Versions** sur sa fiche. Votre choix reste quand le paramètre général change.

Aucun e-mail ne part pour un utilitaire, même dans les alertes : les e-mails vont aux responsables IT, et un utilitaire n'en a pas. Pour recevoir des e-mails sur un outil, changez-le en technologie et nommez son responsable IT.

## Changer de type { #change-type }

**Changer de type** se trouve dans l'en-tête d'une application, d'une technologie et d'un utilitaire, et au-dessus des trois listes pour les fiches cochées, jusqu'à 200 à la fois.

| Changement | Permission |
|---|---|
| Entre technologie et utilitaire | `infrastructure:member` |
| Vers une application | `infrastructure:member` et `applications:member` |
| Depuis une application | `infrastructure:member` et `applications:admin` |

Choisissez le nouveau type. Avant que vous confirmiez, la fenêtre dit ce qui reste, ce qui passe à la nouvelle fiche, ce qui n'apparaît plus et ce qui est perdu. Quand vous changez plusieurs fiches, celles qui ne peuvent pas changer gardent leur type, avec la raison, et les autres passent.

Les versions, les serveurs, les vulnérabilités avec vos décisions et l'historique restent. La fiche prend une nouvelle référence, et les liens vers l'ancienne ouvrent la nouvelle fiche. Une [réunion](#merge) garde moins de choses : voir plus bas. Le changement est inscrit dans l'historique. L'[import de l'inventaire](inventory-import.md) suit la fiche : le prochain la met à jour sous son nouveau type.

### Entre technologie et utilitaire

Le numéro reste : `TEC-29` devient `UTI-29`. Rien n'est effacé.

- **De technologie à utilitaire** : la famille, le type d'hébergement, la description, la criticité, les champs de reprise, les notes de support, les responsables, les contacts de support, les contrats, les lignes budgétaires, les projets, les liens et les documents n'apparaissent plus. Ils reviennent si la fiche redevient une technologie.
- **D'utilitaire à technologie** : choisissez une famille si la fiche n'en a jamais eu. Le reste se complète sur la technologie.

Une application qui déclare le logiciel garde son lien avec lui.

### Vers une application { #to-application }

Kadratis crée une application, et la fiche devient son [logiciel suivi](applications.md#tracked-software).

- La description, les notes, le cycle de vie, les responsables, les contacts de support, les contrats, les lignes budgétaires, les projets, les liens, les documents et les incidents passent à l'application.
- Kadratis crée un déploiement par environnement de ses serveurs.
- Il vous reste à compléter la criticité et les sociétés, ainsi que les responsables quand il n'y en avait pas.
- La famille, le type d'hébergement et la remplaçante d'une technologie n'apparaissent plus.
- Les technologies qui désignaient celle-ci comme leur remplaçante n'en ont plus. **Annuler** ne rétablit pas ce lien.

Quand **une application porte déjà ce nom** et ne suit aucun logiciel, Kadratis n'en crée pas : la fiche devient le logiciel suivi de cette application. La fenêtre la nomme.

- L'application garde ses propres champs. La description, les notes et les valeurs de reprise de la fiche n'apparaissent plus.
- Les responsables, les contrats, les incidents et les autres liens de la fiche s'ajoutent à ceux de l'application.
- Les serveurs où elle n'est pas encore rejoignent le déploiement de leur environnement. Kadratis crée les déploiements qui manquent.
- **Ce changement ne s'annule pas.**

#### Réunir le même produit { #merge }

Quand une application suit déjà le même produit, la fiche est réunie à son logiciel suivi. Cliquez sur **Réunir** dans le [logiciel suivi](applications.md#tracked-software) de l'application, ou utilisez **Changer de type** sur la fiche. Kadratis reconnaît le même produit à son entrée du catalogue, à un identifiant commun ou à son nom.

- **Les versions, les serveurs et les vulnérabilités** sont mis en commun. Un serveur qui avait deux fois la même version garde une seule ligne, avec son numéro exact.
- **Les décisions** : là où l'application en a déjà une sur une vulnérabilité, elle reste. Ailleurs, celle de la fiche est gardée.
- **L'application** garde ses propres champs. Les responsables, les contacts de support, les contrats, les lignes budgétaires, les projets, les liens, les documents et les incidents de la fiche passent à l'application.
- **Les serveurs où elle n'est pas encore** rejoignent le déploiement de leur environnement. Kadratis crée les déploiements qui manquent.
- **Ce qui est perdu** : l'historique de la fiche, et ses décisions là où l'application avait les siennes. Quand l'application avait déjà repris une autre fiche, les anciens liens vers celle-ci ne fonctionnent plus : la ligne **Référence** de la fenêtre le dit.
- **Une réunion ne s'annule pas.**

### Depuis une application

L'application est supprimée, et son logiciel devient une technologie ou un utilitaire. **Ce changement ne s'annule pas.** La fenêtre le dit d'abord.

- **Ce qui passe à la nouvelle fiche** : les responsables, les contacts de support, les contrats, les lignes budgétaires, les projets, les liens, les documents et les incidents. Sur un utilitaire, tout cela est gardé sans être affiché, et les incidents gardent leur lien avec lui.
- **Le nom** : la nouvelle fiche prend le nom du logiciel suivi, ou celui de l'application quand il n'y en a pas.
- **Les versions** : le logiciel suivi garde ses versions. Quand aucune n'est connue, ou quand l'application n'avait pas de logiciel suivi, la version saisie sur l'application est renseignée sur les serveurs de ses déploiements actifs.
- **Ce qui est perdu** : les déploiements et environnements, l'appartenance à une suite, le prédécesseur et les successeurs, la résidence des données, les sociétés et départements utilisateurs, les liens sans adresse, les liens de connaissance, les tâches et demandes liées, les processus métier, les conteneurs, les technologies dont elle dépend, et les champs propres aux applications (criticité, catégorie, utilisateurs, modes d'accès, données personnelles).
- **Les documents managés** restent dans leur bibliothèque, parmi les documents non classés.
- **Vers une technologie** : choisissez une famille. Le type d'hébergement vient des sites des serveurs, sinon **Sur site**. Sans serveur, c'est celui de l'application, sinon **SaaS**. Vous pourrez le changer ensuite.

Plusieurs applications peuvent suivre le même logiciel :

- **Vous les changez ensemble** : elles deviennent une seule fiche, au nom du logiciel suivi. La fenêtre le dit à la ligne **Une seule fiche**.
- **Vous n'en changez qu'une partie** : les autres restent des applications. Elles gardent leur lien avec le logiciel et le déclarent désormais.

### Quand le changement est refusé { #refusals }

La fenêtre donne la raison. Une fiche garde son type dans ces cas :

- **Système d'exploitation** : il reste une technologie.
- **Nom ou produit du catalogue déjà pris** par une fiche du nouveau type.
- **Application de ce nom qui suit un autre logiciel**, vers une application : cliquez d'abord sur **Retirer** à côté de son logiciel suivi, ou supprimez la fiche.
- **Technologie ou utilitaire que des applications déclarent**, vers une application : retirez d'abord ces liens.
- **Notes trop longues pour être réunies**, dans une réunion : la fenêtre les nomme. Raccourcissez-en une, puis réessayez.
- **Application utilisée par des interfaces** : elle est source, cible ou middleware d'une interface, ou des flux d'interface passent par ses déploiements.
- **Suite** qui contient des applications.
- **Contrat ou ligne budgétaire que vous ne voyez pas**, lié à la fiche, quand le changement part d'une application ou y mène. Demandez à une personne qui le voit de faire le changement.
- **Valeur que la nouvelle fiche ne peut pas prendre**, ou **fichiers absents** du stockage.

### Annuler

Après le changement, le message propose **Annuler** pendant quelques secondes. Il ne le propose pas quand une application a été supprimée, quand la fiche a rejoint une application, ni après un changement en application si vous n'avez pas le droit de supprimer des applications. Entre technologie et utilitaire, vous pouvez aussi revenir au type précédent à tout moment.

## Ne plus recenser les utilitaires { #stop }

Si vous ne voulez pas suivre ces outils, désactivez leur recensement. Il faut le droit d'administrer les paramètres de la cartographie (`settings:admin`). Il y a deux façons de faire :

- Dans l'[import de l'inventaire](inventory-import.md#utilities), **Ne plus recenser les utilitaires**, dans le groupe **Utilitaires**. Le bouton s'affiche quand les vulnérabilités sont suivies.
- Dans les [paramètres de la cartographie](it-ops-settings.md#vulnerabilities), l'interrupteur **Recenser les utilitaires lus dans l'inventaire**.

Les imports suivants laissent alors de côté les nouveaux utilitaires. Ceux que vous avez déjà restent, et les imports tiennent leurs versions à jour. Pour les retirer, sélectionnez-les dans la liste et supprimez-les.

Pour garder un seul outil laissé de côté, utilisez **Reprendre** dans l'import. Pour les recenser tous de nouveau, utilisez **Recenser de nouveau les utilitaires** dans l'import, ou réactivez l'interrupteur.

## Demander à l'assistant

[Kad](ai-assistant.md) lit les utilitaires et, avec votre approbation, les crée, les modifie, les supprime, les relie à leur produit, change le type d'une fiche et la réunit à l'application qui suit le même produit. Demandez par exemple : « Quels serveurs ont 7-Zip, et dans quelle version ? » ou « Passe TEC-29 en utilitaire. » Quand une application et une technologie portent le même nom, Kad demande laquelle. Comme à l'écran, une réunion ne s'annule pas, ni le changement d'une application en technologie ou en utilitaire.

## Conseils

- **Demandez-vous ce qui tomberait** : si une application s'arrête sans lui, c'est une technologie. Si personne ne s'en aperçoit, c'est un utilitaire.
- **Commencez sans les alertes** : les vulnérabilités des outils courants sont nombreuses. Activez les alertes des quelques utilitaires que portent vos serveurs exposés.
