# Départements

Les départements représentent les unités organisationnelles au sein de vos sociétés. Utilisez-les pour suivre l'effectif par année, ventiler les coûts et indiquer quels départements utilisent une application. Chaque département appartient à une société et porte des données d'effectif annuelles qui alimentent les calculs de refacturation et de ventilation.

Pour indiquer qui porte chaque ligne budgétaire, utilisez les [Centres de coûts](cost-centers.md) : contrairement aux départements, ils peuvent être regroupés entre plusieurs sociétés.

## Premiers pas

Naviguez vers **Référentiel > Départements** pour voir votre liste de départements. Cliquez sur **Nouveau** pour créer votre première entrée.

**Champs obligatoires** :
- **Nom** : Le nom du département
- **Société** : À quelle société ce département appartient

**Optionnel mais utile** :
- **Description** : Description libre de l'objet ou du périmètre du département
- **Effectif** : Nombre d'employés, suivi par année (défini dans l'onglet Détails après création)

**Conseil** : Importez les départements depuis votre système RH pour maintenir votre structure organisationnelle alignée. Dans un champ département, saisir une référence telle que `DEPT-4` trouve ce département dans sa société, et chaque choix montre la référence à côté du nom.

---

## Travailler avec la liste

La grille des départements vous offre une vue d'ensemble de tous les départements avec leur effectif pour une année donnée.

**Colonnes par défaut** :
- **Référence** : La référence attribuée par Kadratis (`DEPT-4`). Cliquez dessus pour ouvrir l'onglet Vue d'ensemble de l'espace de travail
- **Nom** : Nom du département ; cliquez pour ouvrir l'onglet Vue d'ensemble de l'espace de travail
- **Société** : Société parente ; cliquez pour ouvrir l'onglet Vue d'ensemble de l'espace de travail
- **Effectif (Année)** : Nombre d'employés pour l'année sélectionnée ; cliquez pour accéder directement à l'onglet Détails pour modification

**Colonnes supplémentaires** (via le sélecteur de colonnes) :
- **Statut** : Activé ou Désactivé
- **Créé** : Date de création du département

**Sélecteur d'année** : Utilisez le champ **Année** dans la barre d'outils pour changer l'année d'effectif affichée. La grille se rafraîchit automatiquement lorsque vous changez d'année.

**Filtre de statut** : Utilisez le bouton bascule **Afficher : Tous / Activés / Désactivés** pour filtrer par statut de département. La liste affiche par défaut uniquement les départements activés.

**Recherche rapide** : La barre de recherche filtre les noms de départements. Tapez une référence, comme `DEPT-4`, pour trouver ce département. Des chiffres seuls cherchent dans le texte.

**Filtres de colonnes** : Le filtre **Référence** accepte `DEPT-4` ou `4`.

**Liens profonds** : Chaque cellule de la grille est un lien cliquable. Référence, Nom et Société ouvrent l'onglet Vue d'ensemble ; Effectif ouvre l'onglet Détails. Lorsque vous naviguez vers un espace de travail puis revenez, votre ordre de tri, requête de recherche et filtres sont préservés.

**Actions** :
- **Nouveau** : Créer un nouveau département (nécessite `departments:member`)
- **Importer** : Import en masse de départements (nécessite `departments:admin`)
- **Exporter** : Exporter dans un fichier CSV ou un classeur Excel (nécessite `departments:admin`)
- **Supprimer la sélection** : Supprimer les départements sélectionnés (nécessite `departments:admin`). Un département utilisé dans les ventilations de lignes budgétaires, ou choisi par des applications, ne peut pas être supprimé : désactivez-le plutôt. Le refus nomme les applications. Avant toute suppression, la confirmation liste les départements conservés, avec la raison

---

## L'espace de travail Départements

Cliquez sur n'importe quelle ligne pour ouvrir l'espace de travail. Il comporte trois onglets : **Vue d'ensemble**, **Détails** et **Historique** (les modifications apportées au département, voir [Historique des fiches](record-history.md)).

- **En-tête** : la référence du département (`DEPT-5`, cliquez dessus pour la copier) et son nom. Cliquez sur le nom pour renommer le département. **Préc** / **Suiv** parcourent les départements dans l'ordre et les filtres de la liste sans revenir à la liste, et le bouton de fermeture ramène à la liste
- **Panneau Propriétés** à droite : **Société** et **Cycle de vie**

**Adresse de la page** : l'adresse de la page utilise la référence, par exemple `/master-data/departments/DEPT-5/overview`. L'ancienne adresse de la page d'un département l'ouvre toujours, et laisse place à la nouvelle.

**Enregistrement automatique** : chaque modification s'enregistre d'elle-même. Il n'y a pas de bouton Enregistrer. Le nom et la description s'enregistrent quand vous quittez le champ ; la société et le cycle de vie s'enregistrent dès que vous les changez. Vous pouvez continuer à travailler pendant l'enregistrement. Lorsqu'une modification est refusée, la raison s'affiche sous le champ concerné.

### Vue d'ensemble

L'onglet Vue d'ensemble contient la description. Les autres champs se trouvent dans l'en-tête et le panneau **Propriétés**.

**Ce que vous pouvez modifier** :
- **Nom** : Nom du département (obligatoire), dans l'en-tête
- **Société** : Société parente, liée aux Sociétés du référentiel (obligatoire). Une société qui a déjà un département du même nom est refusée : « A department with this name already exists in the selected company. » Un département qu'utilisent des personnes, des demandes, des projets, des ventilations de lignes budgétaires ou des applications reste dans sa société : le changement est refusé, et le message compte ce qui l'utilise et nomme les applications
- **Description** : Description libre
- **Cycle de vie** : l'interrupteur de statut, dont le libellé indique l'état actuel (**Activé** ou **Désactivé**), et la date de **Fin de validité**. Laissez la date vide pour que le département reste actif indéfiniment, ou fixez une date future pour programmer sa fin. Passer à **Désactivé** fixe la fin de validité à maintenant : la désactivation est immédiate. Tant qu'une date future est fixée, l'interrupteur affiche **Actif jusqu'au** et cette date

**Créer un département** : **Nouveau** ouvre la page du nouveau département, son panneau Propriétés ouvert. Saisissez le nom dans le titre en haut de la page et choisissez la **Société**. Quand une seule société est proposée, elle est déjà choisie, et vous pouvez la changer. Le département est créé dès que les deux sont renseignés, et tous ses onglets deviennent disponibles. Une **Description** s'enregistre ensuite automatiquement. Appuyez sur Échap dans le titre pour partir sans rien créer, même avec un nom saisi.

Tant que le département est en cours de création, l'en-tête affiche **Créer** et **Annuler** jusqu'à ce que vous quittiez la page. **Ctrl+S** agit comme le bouton affiché. **Créer** enregistre le département quand ses champs obligatoires sont renseignés et le laisse ouvert. S'il en manque un, son libellé passe en rouge avec une icône d'alerte et le curseur y va. Une fois le département créé, **Créer** devient **Terminé** : il enregistre ce que vous êtes en train de saisir et vous ramène à votre point de départ, la liste ou l'écran précédent. **Annuler** part sans rien conserver. Sur un département déjà créé, il le supprime. Si vous avez saisi plus que le nécessaire à la création, une confirmation liste ce qui sera supprimé. Vous pouvez annuler votre propre création sans le droit de supprimer des départements. Dès qu'une autre personne y a apporté une modification, ou qu'une application y est liée, **Annuler** est refusé. Si vous quittez la page autrement, le département est conservé.

---

### Détails

L'onglet Détails gère les métriques d'effectif année par année.

**Sélecteur d'année** : Choisissez l'année à consulter ou modifier en utilisant les onglets d'année en haut du panneau. Cinq années sont disponibles : de deux ans avant l'année en cours à deux ans après.

**Métriques par année** :
- **Effectif** : Nombre total d'employés dans ce département pour l'année sélectionnée

**Comment ça fonctionne** :
- L'effectif est enregistré pour l'année sélectionnée quand vous quittez le champ (ou appuyez sur Entrée). Toute valeur autre qu'un nombre entier de zéro ou plus affiche « Saisissez un nombre entier, 0 ou plus. » sous le champ
- L'effectif alimente le nombre d'utilisateurs des applications qui choisissent le département
- Chaque année est enregistrée séparément : changer d'année charge la valeur de cette année
- Si les métriques pour l'année sélectionnée ont été **gelées** (par un administrateur), le champ est verrouillé et un avis indique qu'un administrateur budgétaire peut les dégeler (**Budget > Paramètres > Geler le référentiel**)

**Conseil** : Mettez à jour l'effectif annuellement lors de votre cycle de planification budgétaire. Utilisez les onglets d'année pour consulter ou pré-remplir les années futures.

---

## Import/export CSV

L'export écrit un fichier CSV ou un classeur Excel (`.xlsx`) : choisissez sous **Format** dans la fenêtre. L'import lit l'un ou l'autre. Voir [Fichiers CSV et Excel](csv-files.md).

**Exporter** télécharge les départements que la liste affiche (ou, sur demande dans la fenêtre, tous les départements) avec leur référence, leur société, leur nom, leur description, leur statut et leur fin de validité. **Importer** relit un fichier. La fenêtre d'import propose aussi **Télécharger le modèle** : un fichier avec les seuls en-têtes.

Les colonnes, dans cet ordre :

| Colonne | Contenu |
|---|---|
| `reference` | Facultative. La référence du département (`DEPT-12`). L'export l'écrit |
| `company_name` | Obligatoire. La société à laquelle appartient le département, par son nom |
| `name` | Obligatoire. Le nom du département |
| `description` | Texte libre |
| `status` | `enabled` ou `disabled` |
| `disabled_at` | La fin de validité : une date (`2026-12-31`) ou une date et une heure complètes. L'export écrit la date seule. Réimportée, cette date conserve la fin de validité enregistrée |

**Import** :

- Utilisez la **Vérification préalable** pour valider le fichier avant de l'appliquer, puis **Charger**
- **Correspondance par référence** : une `reference` remplie (`DEPT-12` ou `12`) désigne le département que la ligne met à jour, même si son nom a changé. Le département prend le nom et la société que donne la ligne : une autre société l'y déplace, sauf si le département est utilisé, comme sur sa page (la ligne est alors refusée). La vérification préalable signale chaque département qui sera renommé ou changera de société
- **Correspondance par nom** : quand `reference` est vide, ou que le fichier n'a pas cette colonne, une ligne est rapprochée par nom de département et nom de société. Elle met à jour le département qu'elle nomme, et toute autre ligne en crée un
- **Référence inconnue** : une référence que votre espace de travail ne connaît pas refuse la ligne : « « DEPT-999 » n'est pas une référence de cet espace de travail. Laissez la cellule vide pour importer la ligne sans elle. » C'est le cas d'un fichier exporté d'un autre espace de travail
- **Renommage ou déplacement** : un nom qu'un autre département de la société de la ligne porte déjà est refusé, et le message donne la référence de ce département : « « Finance » appartient déjà à DEPT-7. »
- **Une ligne par département** : deux lignes qui mettent à jour le même département sont refusées : « Cette ligne met à jour DEPT-7, comme la ligne 3. Gardez une seule ligne par fiche. » Deux lignes qui créent le même département (même société et même nom, quelle que soit la casse) sont refusées aussi : « Mêmes valeurs dans company_name, name qu'à la ligne 3. »

**Cellules obligatoires** : `name` et `company_name`, une société existante. Une ligne avec une `reference` peut les laisser vides : le département garde son nom et sa société

**Même nom dans deux sociétés** : deux sociétés peuvent avoir chacune un département du même nom. Un import qui en nomme un sur une personne, une demande ou un projet, ou Kad sur une demande ou un projet, le lit dans la société de la fiche. Quand la fiche n'a pas de société, un nom qu'une seule société possède donne sa société, et un nom que plusieurs sociétés partagent est refusé par un message qui les nomme. Voir [Noms des fiches](csv-files.md#names-of-records)

**Cellules vides et `-`** : sur un département que le fichier met à jour, une cellule vide garde la valeur enregistrée, et `-` efface `description` ou `disabled_at`. `-` ne peut pas effacer `reference`, `company_name`, `name` ni `status` : la ligne est refusée. Voir [Cellules vides et `-`](csv-files.md#empty-cells-and-clearing)

**Cellules facultatives** : `reference`, `description`, `status`, `disabled_at`

**Colonnes de cycle de vie** :
- `status` vaut `enabled` ou `disabled`, et `disabled_at` est la fin de validité, une date (`2026-12-31`) ou une date et une heure complètes. L'export écrit le statut déduit de la fin de validité. Un nouveau département est activé sauf si la ligne indique `disabled`. Lors d'une mise à jour, un `status` vide et un `disabled_at` vide conservent les valeurs enregistrées. `enabled` avec une date vide efface la fin de validité. `disabled` avec une date vide conserve une date déjà passée, et sinon termine le département aujourd'hui
- Une ligne dont le statut contredit sa date est refusée avec une erreur de ligne : « Le statut est « Activé », mais la fin de validité est passée. Écrivez « - » dans la fin de validité, ou « disabled » dans le statut. Si le fichier vient d'un ancien export, exportez à nouveau les données. » ou « Le statut est « Désactivé », mais la fin de validité est encore à venir. Écrivez « enabled » dans le statut, ou une date passée dans la fin de validité. »

**Notes** :
- Voir [Fichiers CSV et Excel](csv-files.md) pour l'encodage, le séparateur, les formes de dates et les deux étapes d'import
- L'effectif n'est pas dans le fichier. Saisissez-le par année dans l'onglet **Détails** du département

## Conseils

- **Reproduisez votre structure organisationnelle** : Reflétez la hiérarchie des départements de votre système RH pour plus de cohérence.
- **Mettez à jour l'effectif annuellement** : Programmez un rappel pour rafraîchir les métriques des départements lors de la planification budgétaire.
- **Utilisez pour les ventilations** : L'effectif des départements alimente les calculs de ventilation des coûts : gardez-le précis.
- **Désactivez plutôt que supprimer** : Lorsque les départements sont réorganisés, désactivez les anciens plutôt que de les supprimer pour préserver les données historiques.
- **Exploitez les liens profonds** : Cliquez directement sur le chiffre d'effectif depuis la liste pour accéder à l'onglet Détails et modifier les métriques sans clic supplémentaire.
