# Connaissances

Le module Connaissances est l'espace de travail documentaire de Kadratis pour les politiques, procédures, notes techniques, documents de référence et toute documentation qui doit rester connectée au travail réel. Elle combine la rédaction libre avec des fonctionnalités de gouvernance telles que les modèles, la responsabilité, la revue, l'historique des versions et les relations avec les applications, actifs, projets, demandes et tâches.

Contrairement à un partage de fichiers, le module Connaissances n'est pas seulement un endroit où stocker des documents. Le choix de conception important est que chaque article peut être classé, relu, versionné, exporté et lié à des objets opérationnels à travers la plateforme. Cela rend l'article plus facile à trouver et lui donne du contexte lorsque les gens l'ouvrent depuis un autre espace de travail.

## Où la trouver

- Module : **Connaissances**
- Autorisations :
  - `knowledge:reader` vous permet d'ouvrir et de lire des documents
  - `knowledge:member` vous permet de créer, modifier, commenter, organiser des dossiers et gérer les métadonnées des documents
  - `knowledge:admin` ajoute l'administration des bibliothèques et les déplacements entre bibliothèques

Si vous pouvez lire un document mais ne pouvez pas le modifier, l'espace de travail reste disponible en mode lecture seule.

## Comment le module Connaissances est organisé

Le module Connaissances est construit autour de quatre couches d'organisation : bibliothèques, dossiers, types de documents et relations.

### Bibliothèques

Les bibliothèques sont les conteneurs de plus haut niveau. Elles séparent les populations de documents qui doivent être gérées différemment.

Schémas typiques :
- Utilisez une bibliothèque standard pour la base de connaissances opérationnelle de votre équipe.
- Utilisez la bibliothèque **Modèles** pour les amorces de documents réutilisables.
- Utilisez la bibliothèque **Documents managés** pour les documents qui proviennent d'un autre espace de travail et restent en partie contrôlés depuis là.

Conséquences du choix de bibliothèque :
- Connaissances s'ouvre sur **Toutes les bibliothèques**.
- La bibliothèque ou le dossier choisi dans l'arbre de gauche détermine quels documents vous voyez et où les nouveaux documents sont créés.
- Dans une bibliothèque normale, les documents se comportent comme des articles de connaissances standard.
- Dans **Modèles**, les documents publiés deviennent des points de départ réutilisables pour de nouveaux articles et sont regroupés par type de document dans le sélecteur de modèles.
- Dans **Documents managés**, les articles peuvent rester lisibles et modifiables, mais certaines métadonnées sont contrôlées par l'espace de travail source plutôt que depuis le module Connaissances lui-même.

Toute personne disposant de `knowledge:member` peut créer une bibliothèque avec **Nouvelle bibliothèque**, l'icône + au-dessus de l'arbre, et en devient responsable. **Gérer la bibliothèque**, l'icône sur la ligne de la bibliothèque, ouvre ses paramètres : nom, responsable, accès et suppression. Elle est proposée au responsable de la bibliothèque et aux administrateurs. Les bibliothèques intégrées ne l'ont pas.

La bibliothèque par défaut (la première de l'arbre) ne peut pas être supprimée. Une bibliothèque intégrée ne peut pas non plus être supprimée, ni la dernière bibliothèque que vous pouvez utiliser : créez-en d'abord une autre.

### Bibliothèques restreintes

Par défaut, chaque bibliothèque est ouverte à toute personne disposant de l'autorisation `knowledge`. Un administrateur de bibliothèque peut basculer une bibliothèque en accès **Restreint** depuis la boîte de dialogue des paramètres de la bibliothèque. Les bibliothèques restreintes sont marquées d'une petite icône cadenas à côté de leur nom dans l'arbre.

Dans une bibliothèque restreinte :

- Seuls le responsable de la bibliothèque, les personnes listées comme **Lecteurs** et les personnes listées comme **Rédacteurs** peuvent voir la bibliothèque et ses documents.
- Les Lecteurs peuvent ouvrir et lire les articles dans la bibliothèque mais ne peuvent pas les modifier.
- Les Rédacteurs peuvent lire et modifier les articles. Les Rédacteurs ont également besoin de l'autorisation standard `knowledge:member` pour réellement créer ou modifier des documents.
- Le responsable peut toujours lire et gérer la bibliothèque.
- Repasser de **Restreint** à **Standard** efface les listes de lecteurs et rédacteurs. La boîte de dialogue demande confirmation avant de supprimer l'appartenance.

Utilisez les bibliothèques restreintes pour le contenu sensible (procédures de sécurité, documents RH, matériel exécutif) où vous voulez un contrôle d'accès fin au sein du module Connaissances plutôt que de vous appuyer uniquement sur les rôles globaux.

Les bibliothèques restreintes limitent également ce qu'un agent IA peut consulter. Lorsqu'un administrateur restreint un agent à un ensemble de bibliothèques choisi dans ses paramètres **Sources de connaissances et web**, ce choix est combiné avec les bibliothèques que l'administrateur configurant peut déjà consulter : un agent ne voit jamais plus que la personne qui l'a configuré. Une bibliothèque restreinte à laquelle l'administrateur n'a pas accès reste également invisible pour l'agent.

### Dossiers

Les dossiers organisent les documents au sein d'une bibliothèque. Ils ne sont pas cosmétiques : ils façonnent la manière dont les utilisateurs parcourent la bibliothèque et comment les équipes maintiennent une structure partagée dans le temps.

Comportement important :
- Les dossiers existent à l'intérieur d'une bibliothèque. Ils ne sont pas partagés entre bibliothèques.
- Choisir un dossier affiche ses documents et ceux de ses sous-dossiers.
- Sur la ligne d'un dossier de l'arbre, des icônes permettent de créer un sous-dossier, de renommer le dossier ou de le supprimer. Sur celle d'une bibliothèque, une icône crée un dossier au premier niveau. Elles apparaissent sur la ligne choisie et sur celle que vous survolez, dans les bibliothèques où vous pouvez écrire.
- Les dossiers peuvent être imbriqués pour créer une structure de navigation.
- Supprimer un dossier ne supprime pas ses documents. Les documents reviennent à **Non classé** à la place.
- Un dossier avec des sous-dossiers ne peut pas être supprimé : Kadratis l'indique avant de vous demander de confirmer. Déplacez ou supprimez d'abord ses sous-dossiers.

Utilisez les dossiers pour des thématiques stables, pas pour des états de workflow temporaires. Le statut et le workflow existent déjà pour cela.

### Filtres de périmètre

Le filtre de périmètre de premier niveau change quels documents sont listés :

- **Mes documents** se concentre sur les documents dont vous êtes responsable.
- **Documents de mon équipe** se concentre sur les documents dont votre équipe est responsable.
- **Tous les documents** supprime le périmètre de responsabilité et affiche la population complète que vous êtes autorisé à voir.

Si vous n'êtes pas assigné à une équipe, le périmètre équipe est indisponible. La page s'ouvre sur **Tous les documents**, et votre dernier choix de périmètre est mémorisé, ce qui est pratique lorsqu'il correspond à votre mode de travail normal et légèrement déroutant lorsque vous oubliez l'avoir changé hier.

### Modèles et types de documents

Les modèles sont des documents de connaissances ordinaires stockés dans la bibliothèque **Modèles** et publiés pour réutilisation. Créer un document à partir d'un modèle copie le contenu publié du modèle dans un nouvel article et préserve la référence au modèle.

Les types de documents sont importants car ils :
- classent l'article pour le filtrage et le reporting
- regroupent les modèles dans le sélecteur de création
- aident les lecteurs à comprendre quel type de document ils ouvrent

Un comportement subtil mais important : si un document a été créé à partir d'un modèle et que vous changez ensuite son type de document pour un type différent, le lien vers le modèle est effacé. Cela empêche l'article de prétendre suivre encore un modèle qu'il ne respecte plus.

Les administrateurs ouvrent **Gérer les types**, l'icône sur la ligne de la bibliothèque **Modèles** dans l'arbre, pour modifier les types de documents. Chaque modification s'enregistre seule, et le bas de la fenêtre indique quand elle est enregistrée.

- **Ajouter un type** ajoute une ligne en bas, avec le curseur dans son nom. Le type est créé une fois son nom enregistré ; une ligne laissée vide n'est jamais créée. Un nom déjà porté par un autre type est refusé.
- Le nom, la description et l'ordre s'enregistrent quand vous quittez le champ, ou un instant après que vous avez cessé de taper. **Ne plus proposer** s'enregistre aussitôt : le type reste sur les documents qui l'ont et n'est plus proposé pour les nouveaux.
- Un type intégré garde son nom, affiché avec **Intégré** ; sa description et son ordre se modifient toujours. Les types intégrés sont toujours proposés, car Kadratis s'en sert lui-même. Le type par défaut porte la mention **Par défaut**.
- L'icône de suppression retire sans question un type qu'aucun document n'utilise. Un type utilisé par des documents ne peut pas être supprimé : Kadratis indique combien de documents l'utilisent et offre à la place de ne plus le proposer. Les types intégrés n'ont pas d'icône de suppression.
- **Fermer** ou Échap envoie d'abord ce qui attend encore. Quand une modification est refusée à ce moment, la fenêtre reste ouverte, le champ affiche de nouveau sa valeur enregistrée et la raison apparaît dessous. Un refus déjà affiché ne retient rien : **Fermer** ou Échap ferme la fenêtre et abandonne la valeur refusée.

Chaque modification d'un type de document est enregistrée dans le journal d'audit.

### Documents managés

Certains articles de la base de connaissances sont créés depuis des Demandes, Projets, Applications, Actifs, Tâches ou Incidents. Ils apparaissent comme des documents **Intégrés**, regroupés dans la bibliothèque **Documents managés** par espace de travail d'origine.

Les documents managés conservent l'expérience d'écriture au sein du module Connaissances, mais l'espace de travail source continue de contrôler une partie de leurs métadonnées. En pratique, cela signifie que :
- le statut peut être contrôlé par l'objet source
- l'emplacement du dossier peut être fixé par l'espace de travail source
- le type de document ou modèle peut être fixé
- les relations directes peuvent être en lecture seule dans le module Connaissances
- le workflow de revue du module Connaissances n'est pas disponible pour ces documents
- les documents managés ne peuvent pas être déplacés hors du module Connaissances ni supprimés depuis sa liste

Cela protège le lien entre le document et l'enregistrement opérationnel qui le possède.

L'accès suit lui aussi l'objet source. Toute personne qui peut modifier une application, une interface, un projet ou une demande peut modifier ses documents managés depuis cette fiche, sans droit sur Connaissances. Le cas le plus net est le dossier **Incidents** : une revue d'incident ne peut être ouverte que par une personne autorisée à voir cet incident, quelles que soient ses autorisations sur Connaissances ; elle passe en lecture seule dès que l'incident est clôturé ou annulé ; et elle disparaît des listes, de la recherche, des exports et de l'assistant pour toute personne écartée d'un incident restreint. Voir [Incidents](incidents.md).

## Travailler avec la liste Connaissances

La page principale du module Connaissances est un registre de documents avec des outils de navigation et d'organisation autour.

### Ce que la liste affiche

La grille par défaut se concentre sur l'identité et la gouvernance des documents :

- **Réf** : la référence permanente `DOC-{numéro}`
- **Titre**
- **Statut**
- **Type**
- **Version**
- **Responsable**
- **Dossier**
- **Mis à jour**

**Colonnes supplémentaires** (masquées par défaut, disponibles via le sélecteur de colonnes) :
- **Modèle** : affiche le modèle à partir duquel le document a été créé, le cas échéant
- **Bibliothèque** : apparaît automatiquement lorsque **Toutes les bibliothèques** est choisi dans l'arbre, et peut être affichée manuellement sinon

### Recherche, filtres et navigation

L'arbre de gauche indique où vous êtes. Il reste affiché pendant une recherche, et une de ses lignes est choisie :

- **Toutes les bibliothèques** affiche tous les documents que vous pouvez lire.
- Une bibliothèque affiche tous ses documents, y compris ceux de ses dossiers. Choisir une bibliothèque l'ouvre, et une seule est ouverte à la fois. Sa flèche l'ouvre ou la ferme sans la choisir.
- **Non classé**, sous la bibliothèque ouverte, affiche ses documents sans dossier.
- Un dossier affiche ses documents et ceux de ses sous-dossiers.

Quand vous ouvrez Connaissances depuis le menu, la première bibliothèque est choisie. Le titre au-dessus de la liste donne l'endroit choisi et le nombre de documents affichés. Sur un téléphone, l'arbre est au-dessus de la liste : la flèche à côté de **Bibliothèques** l'ouvre et le ferme.

Le champ de recherche en haut de la liste couvre toutes les bibliothèques que vous pouvez lire. Dès que vous cherchez, l'arbre passe sur **Toutes les bibliothèques** :
- Saisissez des mots du titre, du résumé ou du texte, ou une référence comme `DOC-12`. Le numéro seul fonctionne aussi. La recherche porte sur le texte publié : les mots écrits dans des modifications non publiées se trouvent une fois publiés.
- Choisissez une bibliothèque, **Non classé** ou un dossier dans l'arbre pour ne garder que les résultats qui s'y trouvent. Votre texte reste dans le champ, et le modifier conserve votre choix.
- Les colonnes **Bibliothèque** et **Dossier** indiquent où chaque résultat est rangé.
- **Mes documents**, **Documents de mon équipe** et les filtres de colonne continuent de s'appliquer.
- Videz le champ pour revenir à l'endroit où vous étiez avant la recherche. Si vous avez choisi un endroit pendant la recherche, vous y restez.

Les colonnes **Statut**, **Type**, **Responsable**, **Dossier**, **Modèle** et **Bibliothèque** ont un filtre à cases à cocher. Choisir un endroit dans l'arbre retire les filtres des colonnes **Bibliothèque** et **Dossier** et garde les autres.

### Déplacer des documents et des dossiers

Pour déplacer un document, faites-le glisser par la poignée au début de sa ligne et déposez-le dans l'arbre, sur un dossier ou sur **Non classé**. Si plusieurs documents sont sélectionnés, ils se déplacent ensemble. Cela fonctionne aussi pendant une recherche et dans **Toutes les bibliothèques**. La poignée est grisée sur un document que vous ne pouvez pas déplacer.

Pour déplacer un dossier, faites-le glisser dans l'arbre sur un autre dossier. Déposez-le sur **Non classé** ou sur le nom de sa bibliothèque pour le placer au premier niveau.

Pour changer de bibliothèque, déposez le document ou le dossier sur le nom de l'autre bibliothèque, ou sur l'un de ses dossiers si elle est ouverte. Une fenêtre s'ouvre pour choisir le dossier de destination et confirmer. Ces déplacements ont des conditions :
- ils nécessitent l'autorisation `knowledge:admin`
- vous devez pouvoir écrire dans les deux bibliothèques
- les documents managés ne se déplacent pas
- rien ne peut être glissé vers la bibliothèque **Modèles** ni hors de celle-ci
- rien ne peut être déplacé vers la bibliothèque **Documents managés**

Déplacer un dossier change l'arbre pour toutes les personnes qui utilisent la bibliothèque.

### Actions de la liste

- **Nouveau document** : crée un document vierge dans la bibliothèque ou le dossier choisi dans l'arbre. Dans **Toutes les bibliothèques**, il va dans la première bibliothèque où vous pouvez écrire, sans dossier. La flèche à côté propose aussi de partir d'un modèle publié
- **Déplacer** : déplace les documents sélectionnés vers un autre dossier ou bibliothèque
- **Supprimer** : supprime définitivement les documents sélectionnés (admin uniquement ; indisponible pour les documents managés). Avant toute suppression, la confirmation liste les documents conservés, avec la raison
- **Gérer les types** : l'icône sur la ligne de la bibliothèque **Modèles** dans l'arbre, pour les administrateurs ; ouvre la liste des types de documents

## Créer et façonner un document

Les nouveaux articles peuvent démarrer de deux manières :

- **Document vierge** : idéal lorsque vous connaissez déjà la structure dont vous avez besoin
- **À partir d'un modèle** : idéal lorsque l'équipe veut des sections, un langage ou des attentes de revue cohérents

Lorsque vous créez à partir d'un modèle, le contenu du modèle est copié dans le nouveau document. À partir de ce moment, le nouvel article est indépendant. Mettre à jour le modèle plus tard ne réécrit pas les documents existants.

Un nouveau document s'ouvre avec son titre à saisir en haut de la page. Appuyez sur Entrée ou sur Tab pour créer le document et commencer à saisir son texte. Le document s'ouvre prêt à écrire, avec la barre de mise en forme, les boutons de l'en-tête et le panneau Propriétés. **Créer** fait comme Entrée. Une fois le document créé, **Créer** devient **Terminé** : cliquez dessus pour enregistrer et revenir là où vous avez commencé, ou à la bibliothèque. Cliquez sur **Annuler** pour supprimer le document à la place. Kadratis demande d'abord confirmation lorsque vous avez saisi plus que le titre. **Annuler** est refusé dès qu'une autre personne y a apporté une modification ou un commentaire, en a demandé la revue ou a commencé à y écrire, dès qu'un autre document y fait référence, ou dès qu'une relation y est ajoutée après sa création, même par vous. Sur tout document que vous pouvez modifier, cliquez sur le titre pour le modifier. Le titre d'un document managé ne se modifie pas ici.

La page garde le texte au centre et les propriétés dans un panneau à droite : voir [La page d'un document](#la-page-dun-document).

Les propriétés principales incluent :
- **Titre** : le libellé principal que les lecteurs rechercheront et citeront
- **Statut** : le cycle de vie de l'article
- **Dossier** : où l'article vit dans sa bibliothèque
- **Type** : quel type de document c'est
- **Basé sur le modèle** : la lignée de modèle, lorsque pertinente
- **Résumé** : une courte description pour le contexte

Une fois le document créé, le modèle complet de gouvernance du document devient disponible. C'est à ce moment que vous pouvez gérer les contributeurs, classifications, relations, commentaires et historique des versions par rapport à une référence de document stable.

### Statut et ce qu'il signifie

Le statut n'est pas décoratif. Il indique aux lecteurs avec quel sérieux ils doivent traiter l'article.

| Statut | Signification | Conséquence pratique |
|--------|---------------|----------------------|
| **Brouillon** | Travail en cours | Convient à la rédaction et à l'itération interne |
| **En revue** | Sous revue formelle | La modification est bloquée pendant que le workflow est actif. Un document publié reste **Publié** pendant sa revue, avec **En revue** à côté |
| **Publié** | Approuvé pour usage normal | Meilleur choix pour le contenu sur lequel les gens doivent s'appuyer |
| **Archivé** | Conservé pour archive | Souvent encore utile pour l'historique, pas pour les recommandations actives |
| **Obsolète** | Remplacé ou plus valide | Les lecteurs ne devraient pas le suivre comme pratique actuelle |

Les agents IA ne lisent et ne citent que les documents publiés. Kad lit tous les documents que vous pouvez ouvrir et indique le statut d'un document non publié qu'il cite. Les modifications que vous n'avez pas encore publiées suivent leur propre règle : voir [Texte publié et modifications non publiées](#texte-publie-et-modifications-non-publiees).

Le module Connaissances permet la publication directe même sans workflow de revue formel. C'est utile pour le matériel à faible risque, mais cela signifie aussi que les équipes ont besoin de discipline sur le moment où la revue est optionnelle et celui où elle devrait être attendue.

## Écrire et enregistrer

Cliquez dans le texte et écrivez. Le titre et les propriétés fonctionnent de la même façon : cliquez sur le titre, ou dans un champ du panneau Propriétés, et modifiez-le. Ouvrir un document, y cliquer, sélectionner ou copier son texte ne change rien.

- **L'enregistrement est automatique**, quelques secondes après la fin de la saisie. L'état s'affiche à droite de l'en-tête : **Enregistrement…**, **Enregistré** ou **Non enregistré**. Lorsqu'un enregistrement est refusé, la raison s'affiche sous le titre.
- **Ctrl+S** (**Cmd+S** sur un Mac) enregistre tout de suite.
- **Quand vous quittez la page**, ce qui est en attente est d'abord enregistré. Si cet enregistrement est refusé, la page reste ouverte et affiche la raison. Après le bouton Retour du navigateur, vous êtes déjà sur l'autre page : un message y nomme le document et donne la raison.
- **Quand vous fermez la fenêtre** avec des modifications en attente, le navigateur vous demande de confirmer.

Vous pouvez coller des images dans le texte ou les insérer depuis la barre de mise en forme. Elles sont conservées avec le document. Une image qui vient d'une adresse web est copiée dans le document : elle reste disponible si l'original disparaît.

### Quand plusieurs personnes ouvrent le même document

Une seule personne écrit à la fois, et toutes les autres peuvent lire.

- Le document vous est réservé à votre première modification. Il est rendu deux minutes après votre dernière modification, ou quand vous le quittez. Votre modification suivante le réserve de nouveau, sans rien à cliquer.
- Pendant qu'une autre personne écrit, un message sous le titre indique qui. Le texte, le titre, les propriétés et les liens sont en lecture seule. La page consulte le document toutes les 10 secondes, affiche ce que cette personne a enregistré, et vous laisse écrire de nouveau une fois le document rendu.
- Une page restée ouverte suit le document : un texte enregistré ou publié ailleurs s'affiche en moins de 10 secondes, ou dès que vous revenez à la fenêtre ou cliquez dans le texte. Un message près du texte le dit lorsque le texte où vous étiez a été remplacé. Si vous veniez de commencer à écrire, votre saisie est reprise dans le dernier texte, au même endroit. Quand ce passage a changé lui aussi, elle va à la fin du même paragraphe, ou du plus proche.

### Documents archivés et obsolètes

Le titre, le résumé et le texte d'un document archivé ou obsolète sont en lecture seule. Ses autres propriétés restent modifiables. Pour y écrire de nouveau, choisissez un autre statut.

## Texte publié et modifications non publiées

Un document jamais publié s'enregistre au fil de l'écriture. Toute personne qui peut l'ouvrir lit votre dernier texte.

Sur un document publié, le titre, le résumé et le texte changent en deux temps :

1. Ce que vous écrivez est enregistré dans un brouillon, gardé à côté du texte publié. **Modifications non publiées** s'affiche alors sous le titre.
2. **Publier**, dans l'en-tête, fait du brouillon le texte publié et ajoute une version.

Tant que vous n'avez pas publié :

- Les personnes qui peuvent modifier le document l'ouvrent sur le brouillon. Elles lisent, modifient et exportent ce texte. Pendant une revue, les personnes dont la décision est attendue lisent aussi le brouillon.
- Les autres lisent le texte publié et ne voient pas **Modifications non publiées**. Les agents IA et les nouveaux documents créés à partir d'un modèle gardent aussi le texte publié.
- Le reste change tout de suite pour tout le monde : dossier, type, classification, contributeurs et relations.

**Publier** est présent dès qu'il y a quelque chose à publier : un document au statut **Brouillon**, ou des modifications non publiées. Kadratis enregistre d'abord ce qui est en attente, et vous pouvez continuer à écrire ensuite. Sur un document au statut **Brouillon**, choisir le statut **Publié** fait de même. **Publier** est absent tant que vous êtes en train de créer le document, pendant une revue, quand une autre personne écrit, et sur un document managé, archivé ou obsolète.

**Revenir au texte publié**, sous le titre, retire les modifications non publiées après confirmation. Elles restent dans les sauvegardes automatiques de l'[onglet Historique](#onglet-historique).

Si vous changez le statut alors qu'il y a des modifications non publiées :

- **Brouillon** : les modifications non publiées deviennent le texte du document, et toute personne qui peut l'ouvrir les lit. Ce que vous écrivez ensuite se lit tout de suite, jusqu'à la publication suivante.
- **Archivé** ou **Obsolète** : les lecteurs gardent le texte publié, et vos modifications restent non publiées. Pour les publier, choisissez le statut **Publié**.

Kadratis vous demande de confirmer avant un statut qui montre ces modifications à tous les lecteurs.

Un document managé n'a pas de modifications non publiées : ce que vous écrivez se lit tout de suite.

## Importer un document Word

Vous pouvez importer un document Word (`.docx`) dans un article de connaissances existant. **Importer** se trouve dans l'en-tête lorsque vous pouvez écrire dans le document. Sur un nouveau document, l'action apparaît une fois le document créé.

Comment ça fonctionne :

- Choisissez **Importer** et sélectionnez un fichier `.docx` depuis votre ordinateur.
- Si l'article a déjà du contenu, une boîte de dialogue de confirmation demande si vous souhaitez le remplacer. Choisir **Continuer** écrase le markdown actuel avec le contenu importé.
- Le contenu Word est converti en markdown et chargé dans l'éditeur. Les images intégrées dans le fichier Word sont extraites et stockées comme pièces jointes en ligne, vous n'avez donc pas à les téléverser à nouveau manuellement.
- Ce que vous venez de saisir est enregistré d'abord, et le texte que l'import remplace est gardé en sauvegarde automatique.
- Le contenu importé est enregistré automatiquement, comme toute autre modification.

Si une autre personne écrit dans le document, l'import est refusé et un message sous le titre indique qui. Importez de nouveau le fichier une fois le document libre.

Les avertissements d'import (par exemple, un formatage non pris en charge qui a été simplifié pendant la conversion) apparaissent brièvement comme une notification en bas de l'écran.

Utilisez la fonctionnalité d'import lors de la migration de documents Word existants vers la base de connaissances. C'est plus rapide et plus sûr que copier-coller, et cela préserve automatiquement les images intégrées.

## Formats d'export

Les articles de la base de connaissances peuvent être exportés au format :

- **PDF**
- **DOCX**
- **ODT**

**Exporter** se trouve dans l'en-tête. L'export est disponible lorsque l'article a du contenu. C'est utile lorsque :
- un document doit circuler en dehors de Kadratis
- un relecteur préfère le balisage au format Word
- un instantané PDF stable est nécessaire pour le partage ou l'archivage

L'export ne remplace pas l'article en direct. La version dans la base de connaissances reste la source gouvernée, tandis que les fichiers exportés sont des formats de distribution.

## Générer des documents depuis le chat

Si l'Assistant IA est activé dans votre Kadratis, vous pouvez lui demander de rédiger un article de connaissances pour vous depuis le chat. L'assistant prépare un aperçu que vous examinez avant que quoi que ce soit ne soit enregistré. Confirmer l'aperçu crée un véritable document de connaissances avec le contenu, le type, la lignée de modèle et toutes les relations que vous avez spécifiées, exactement comme si vous l'aviez écrit vous-même.

Les documents générés suivent les mêmes règles de gouvernance que ceux écrits à la main : responsabilité, statut, historique des versions et workflow de revue s'appliquent tous.

Kad modifie aussi un document existant, une fois que vous avez approuvé son aperçu. Sur un document publié, un changement du titre, du résumé ou du texte va dans les modifications non publiées, et l'aperçu le dit. Demandez à Kad de publier le document quand il est prêt : un second aperçu montre ce que la publication change, et vous l'approuvez aussi. Il faut à Kad les droits qu'il vous faut sur la page. Il ne publie ni un document managé, ni un document en revue.

Kad lit le texte publié. Quand vous pouvez modifier le document, Kad lit aussi ses modifications non publiées et les présente comme un brouillon. Les assistants connectés par MCP lisent la même chose et ne modifient rien.

## Contributeurs et workflow de revue

Chaque document peut avoir un modèle de contributeur structuré :

- **Responsable** : la personne redevable pour l'article
- **Auteurs** : les personnes qui aident à maintenir le contenu
- **Relecteurs** : étape 1, ils donnent un avis
- **Approbateurs** : étape 2, leur approbation publie le document

Le responsable est important opérationnellement. Le filtrage par périmètre est basé sur la responsabilité, et un document sans responsable clair a beaucoup plus de chances de devenir « du matériel de fond important » que personne ne met à jour.

### Workflow de revue

Le workflow de revue est optionnel mais délibéré :

- les relecteurs travaillent en premier
- les approbateurs agissent après que l'étape de revue est terminée, et sont prévenus à ce moment-là
- les approbateurs et relecteurs peuvent enregistrer des notes de décision ; une note est obligatoire pour demander des modifications
- demander des modifications termine la revue et renvoie le document pour révision
- la note de la dernière demande de modifications reste dans le panneau Propriétés, avec son auteur et sa date, jusqu'à la demande de revue suivante
- la date de la dernière version approuvée reste dans le panneau Propriétés

Pour lancer une revue, cliquez sur **Demander une revue** dans l'en-tête. Une fenêtre s'ouvre avec les relecteurs et les approbateurs du document :

- Gardez les personnes que vous voulez solliciter, retirez les autres, ou ajoutez quelqu'un.
- Une personne ajoutée rejoint le document dans ce rôle. Une personne retirée reste sur le document et n'est pas sollicitée.
- Choisissez au moins une personne. Dans une bibliothèque restreinte, choisissez des personnes qui peuvent ouvrir le document.

Les personnes choisies déterminent ce que fait la revue :

- **Avec des approbateurs** : quand tous ont approuvé, le document est publié, avec **Validé** sous son titre.
- **Avec des relecteurs seulement** : quand tous ont approuvé, la revue est terminée et rien n'est publié. La personne qui l'a demandée reçoit un e-mail. Le panneau Propriétés affiche **Revue terminée** avec les avis, jusqu'à la demande de revue suivante.

Pendant la revue, un message sous le titre indique que la modification est désactivée, et le panneau Propriétés montre l'avancement. Les personnes dont la décision est attendue y écrivent leur note et cliquent sur **Approuver** ou **Demander des modifications**. Si le texte a changé depuis qu'elles l'ont ouvert, Kadratis leur demande d'abord de le relire. Pour arrêter la revue et revenir au texte, cliquez sur **Annuler la revue et modifier** dans l'en-tête.

Un document publié reste disponible pour ses lecteurs pendant sa revue. Son statut reste **Publié**, et les lecteurs comme les agents IA gardent le texte publié jusqu'à la publication du nouveau. **En revue** et l'avancement s'affichent pour les personnes qui peuvent modifier le document et pour celles dont la décision est attendue. Si des modifications sont demandées ou si la revue est annulée, le document reste publié et garde ses modifications non publiées. Un document qui n'est pas publié revient à **Brouillon** quand sa revue se termine sans approbation.

Conséquences importantes :
- ce qui reste à enregistrer part avant la demande : si un enregistrement est refusé, la revue n'est pas demandée et la page affiche la raison
- une revue ne peut pas être demandée pendant qu'une autre personne écrit dans le document
- les documents archivés et obsolètes ne sont pas candidats à une nouvelle demande de revue
- les documents managés (intégrés) n'utilisent pas le workflow de revue du module Connaissances
- une fois que la revue commence, la modification est désactivée jusqu'à la fin de la revue : toutes les personnes sollicitées ont approuvé, des modifications sont demandées, ou la revue est annulée

Cela rend la revue significative. Si les auteurs pouvaient continuer à modifier le contenu pendant l'approbation, le document approuvé serait une cible mouvante, ce qui est une excellente façon de créer des disputes et une mauvaise façon de créer de la documentation.

## La page d'un document

L'en-tête reste en place pendant le défilement. Sur un téléphone, il défile avec la page. À gauche, le fil d'Ariane donne la bibliothèque, les dossiers et la référence du document. Cliquez sur la bibliothèque ou sur un dossier pour y ouvrir la liste. À droite se trouvent les actions :

- **Quand vous pouvez écrire** : **Partager**, **Importer**, **Exporter**, **Demander une revue** lorsqu'une revue est possible, et **Publier** lorsqu'il y a quelque chose à publier.
- **Pendant la création du document** : **Partager**, **Importer**, **Exporter**, **Annuler** et **Terminé**.
- **Quand une autre personne écrit** : **Partager** et **Exporter**. Un message sous le titre indique qui écrit.
- **Pendant une revue** : **Partager** et **Exporter**, ainsi que **Annuler la revue et modifier** pour les personnes qui peuvent modifier le document.
- **Quand le document est archivé ou obsolète** : **Partager** et **Exporter**.
- **Quand vous pouvez seulement lire** : **Partager** et **Exporter**. **Lecture seule** s'affiche à côté du titre. Sur un document managé, un message sous le titre donne la raison à la place.

Sous le titre, une ligne donne la référence (cliquez dessus pour la copier), le statut, le numéro de la dernière version, le responsable et la date de la dernière mise à jour. **Intégré** signale un document managé, et **Validé** un document dont le texte actuel a été approuvé lors d'une revue. Lorsqu'il y a des modifications non publiées et que vous pouvez modifier le document, la ligne affiche aussi **Modifications non publiées** et **Revenir au texte publié**.

La page comporte quatre onglets : **Document** (le texte), **Relations**, **Commentaires** et **Historique**. Vous pouvez changer d'onglet pendant que vous écrivez sans rien perdre. Après avoir ouvert une fiche depuis **Relations**, le bouton Retour du navigateur ramène à cet onglet. Sur un nouveau document, **Relations** et **Commentaires** s'ouvrent une fois le document créé.

### Texte, mise en forme et sommaire

La barre de mise en forme se trouve au-dessus du texte dès que vous pouvez écrire, et reste visible pendant le défilement. Elle contient les styles, les listes, les liens, les emojis, les images, les tableaux, les blocs de code, les encadrés et les séparateurs. Le dernier bouton affiche le texte en source Markdown. Dans un bloc de code, la barre affiche le langage du code.

Tapez `/` dans un paragraphe vide pour insérer un titre, une liste, un tableau, un encadré ou un bloc de code. Continuez à taper pour réduire la liste, choisissez avec les flèches et Entrée, ou appuyez sur Échap pour la fermer.

Sur une page large, **Sommaire** liste les trois premiers niveaux de titre à gauche du texte, à partir de deux titres. Cliquez sur un titre pour y aller. Le titre que vous lisez est marqué.

Au clavier :

- **Tab** décale un élément de liste, et **Maj+Tab** le ramène. Dans un tableau, ces touches passent à la cellule suivante ou précédente. Dans un paragraphe ordinaire, elles ne font rien.
- **Échap** sort du texte et va au premier bouton de l'en-tête. **Tab** passe ensuite aux boutons suivants. Appuyez de nouveau sur **Échap** pour revenir à la liste.

### Panneau Propriétés

Le panneau de droite s'ouvre et se ferme avec son onglet vertical **Propriétés**, ou avec la touche P quand le curseur est hors d'un champ. Kadratis retient votre choix. Faites glisser le bord gauche du panneau pour changer sa largeur.

Pour changer une propriété, cliquez dans son champ. Chaque changement s'enregistre tout seul. Si vous pouvez seulement lire, les propriétés s'affichent comme de simples valeurs.

- **Statut, Type et Dossier**
- **Classification** : les catégories et les flux du schéma de classification de votre organisation. Un document peut en avoir plusieurs.
- **Basé sur le modèle** : le modèle s'affiche seulement si le document en est issu, avec un lien vers lui.
- **Responsable et Résumé**
- **Auteurs, Relecteurs et Approbateurs** : si vous pouvez seulement les lire, un rôle que personne ne tient est masqué.
- **Workflow** : pendant une revue, qui l'a demandée et quand, l'avancement de chaque étape, les décisions et leurs notes. Après une demande de modifications, la note reste ici avec son auteur et sa date, jusqu'à la demande de revue suivante. Après une revue sans approbateur, **Revue terminée** et les avis restent de la même façon. Viennent ensuite la date de la dernière version approuvée et l'activité récente. Cette partie s'affiche seulement pendant une revue, après une demande de modifications ou une revue terminée, ou une fois qu'une version a été approuvée.
- **Version** : les trois dernières versions, avec leur numéro, leur date et leur note. **Historique** ouvre la liste complète dans l'onglet Historique. Cette partie est absente quand le document n'a aucune version.

Sur un document managé, la fiche source contrôle le statut, le type, le dossier et le modèle : ils sont ici en lecture seule.

### Onglet Relations

L'onglet Relations montre les fiches liées au document, par type : applications, actifs, projets, demandes, tâches et incidents. Cliquez sur une fiche pour l'ouvrir.

Pour lier une fiche, cliquez sur **Ajouter** à côté de son type, puis cherchez la fiche et choisissez-la. Pour retirer un lien, pointez la ligne et cliquez sur l'icône à son extrémité : la fiche elle-même reste. Les deux s'enregistrent tout de suite. Sur un document managé, la fiche source contrôle les liens et ils sont en lecture seule.

Vous voyez seulement les types de fiche que vous pouvez lire. L'onglet est absent si vous ne pouvez en lire aucun.

### Onglet Commentaires

L'onglet Commentaires affiche ce que chacun a écrit sur le document : les commentaires, et les notes laissées avec une décision de revue. Les versions et les modifications sont dans l'onglet Historique. Utilisez les commentaires pour le contexte de revue, la clarification éditoriale ou la justification de changement qui devrait rester attachée à l'article. Sur un document publié, ces notes ne s'affichent que pour les personnes qui peuvent le modifier et pour celles dont la décision est attendue.

Vous pouvez commenter tant que vous avez le droit de modifier le document et que personne d'autre n'y écrit.

### Onglet Historique

L'onglet Historique comporte trois parties :

- **Versions** : chaque version avec son numéro, sa date et sa note. Toute personne qui peut ouvrir le document les voit.
- **Sauvegardes automatiques** : des états antérieurs du texte, avec leur date, leur auteur s'il est connu, et ce qui a causé la sauvegarde. Seules les personnes qui peuvent modifier le document les voient. Cette partie est absente quand il n'y en a aucune, et sur un document managé.
- **Modifications** : qui a changé quoi dans le document, et quand. Voir [Historique des fiches](record-history.md). Les modifications non publiées entrent dans cette liste quand vous les publiez.

La première version est le document tel qu'il a été créé. Chaque publication en ajoute ensuite une. Un changement de statut en ajoute une aussi lorsque le titre, le résumé ou le texte a changé depuis la dernière version.

Kadratis fait une sauvegarde automatique :

- avant le premier changement du texte, chaque fois qu'une personne commence à écrire dans le document. Quand vous revenez à votre propre texte moins de dix minutes après une sauvegarde automatique, celle-ci suffit
- avant la restauration d'une version ou d'une sauvegarde automatique
- avant l'import d'un document Word
- quand une revue est demandée
- quand vous revenez au texte publié
- quand une publication remplace un texte qu'aucune version ne contient

Un texte déjà contenu dans la dernière version ou la dernière sauvegarde automatique n'est pas sauvegardé de nouveau. Kadratis garde les 20 sauvegardes automatiques les plus récentes d'un document.

**Restaurer** remet le titre, le résumé et le texte d'une version ou d'une sauvegarde automatique. Le texte remplacé est gardé en sauvegarde automatique. Sur un document publié, ce que vous restaurez va dans les modifications non publiées : cliquez sur **Publier** pour en faire le texte publié. Sur un document qui n'est pas publié et n'a pas de modifications non publiées, il devient la dernière version. Sur un document managé, il devient aussi la dernière version, sans sauvegarde automatique. **Restaurer** est absent quand vous pouvez seulement lire le texte : pendant une revue, quand une autre personne écrit, et sur un document archivé ou obsolète.

## Relations et contexte multi-espaces de travail

Dans son onglet **Relations**, un document peut être directement lié à :

- Applications
- Actifs
- Projets
- Demandes
- Tâches
- Incidents

Les relations ne sont pas seulement des étiquettes. Elles contrôlent où le document apparaît ailleurs dans Kadratis et comment les utilisateurs le découvrent depuis les espaces de travail opérationnels.

Chaque type de relation n'apparaît qu'aux personnes qui peuvent lire son module : les applications demandent les applications, les actifs l'infrastructure, les projets les projets, les demandes les demandes, les tâches les tâches, les incidents les incidents. Un type que vous ne pouvez pas lire est absent du document, dans Kad aussi, et enregistrer le document laisse ses liens intacts. Un Business Contributor n'ajoute que les projets, demandes, applications et tâches auxquels il participe.

Conséquences de l'ajout de relations :
- le document devient plus facile à trouver depuis l'objet lié
- les lecteurs ouvrant l'objet obtiennent une documentation contextuelle sans avoir à chercher manuellement
- le reporting et la gouvernance autour de l'objet deviennent plus complets

Conséquences de mauvaises relations :
- les documents utiles restent invisibles en dehors du module Connaissances
- les utilisateurs créent des doublons parce qu'ils ne trouvent pas l'article existant
- le même sujet commence à dériver à travers plusieurs documents

Dans les espaces de travail liés, les panneaux Connaissances distinguent entre :
- **Documents liés** : directement attachés à l'objet
- **Documents associés** : remontés via le contexte et la provenance du travail connecté

Cette distinction est importante. Les liens directs expriment une relation intentionnelle. Les documents associés expriment un contexte utile, mais pas le même niveau de responsabilité.

## Bonnes habitudes opérationnelles

- Utilisez les bibliothèques pour les frontières de gouvernance, les dossiers pour la navigation, et les relations pour le contexte métier.
- Gardez la responsabilité à jour. Un bon article avec le mauvais responsable vit généralement sur du temps emprunté.
- Utilisez les modèles lorsque la cohérence est importante entre équipes.
- Utilisez la revue pour les documents qui guident des décisions, des contrôles ou des processus reproductibles.
- Marquez le contenu obsolète comme archivé ou obsolète au lieu de laisser les lecteurs deviner.
- Importez les documents Word lors de la migration de contenu existant vers la base de connaissances plutôt que de copier-coller, afin que les images intégrées soient préservées automatiquement.
- Utilisez les bibliothèques restreintes lorsque l'accès importe au niveau de la bibliothèque : ne vous appuyez pas sur la disposition des dossiers pour cacher du contenu sensible.
