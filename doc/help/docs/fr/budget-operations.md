# Paramètres du budget

Les paramètres du budget mettent à votre disposition un ensemble d'outils pour gérer et transformer les données budgétaires entre les années et les colonnes. Ce sont les opérations que vous utilisez pendant les cycles de planification budgétaire : préparer les chiffres de l'année suivante, verrouiller les budgets approuvés et gérer les transitions d'une année à l'autre.

## Où trouver cette page

- Chemin : **Budget > Paramètres**
- Autorisations : chaque carte s'affiche uniquement pour les utilisateurs qui peuvent l'utiliser (voir le tableau ci-dessous). **Paramètres** apparaît dans le menu dès que vous pouvez utiliser au moins une carte.

La page d'accueil affiche d'abord les paramètres, sous le titre de la page, puis la section **Opérations**. Chaque carte renvoie à un outil dédié. Une section vide est masquée.

**Paramètres**

| Outil | Objectif |
|-------|----------|
| **Devises** | Définir les devises de reporting et par défaut, et consulter les taux de change. Voir [Devises](currencies.md) |
| **Colonnes budgétaires** | Nommer les cinq colonnes budgétaires, choisir celles qui sont affichées, la colonne par défaut et celle que lisent les projets |
| **Méthode de ventilation par défaut** | Définir la méthode que les lignes OPEX et CAPEX suivent par défaut |
| **Geler / dégeler les données** | Verrouiller les colonnes budgétaires d'une année pour empêcher les modifications |

**Opérations**

| Outil | Objectif |
|-------|----------|
| **Copier les colonnes budgétaires** | Copier les montants entre années et colonnes, avec un pourcentage facultatif, et les ventilations vers une autre année |
| **Vider une colonne budgétaire** | Effacer toutes les données d'une colonne spécifique |
| **Geler le référentiel** | Verrouiller les indicateurs des sociétés et des départements pour une année. Voir [Geler le référentiel et copier les indicateurs annuels](master-data-operations.md) |
| **Copier les indicateurs annuels** | Copier les indicateurs des sociétés et des départements d'une année à l'autre. Voir [Geler le référentiel et copier les indicateurs annuels](master-data-operations.md) |

| Cartes | Qui les voit |
|---|---|
| Devises, Colonnes budgétaires, Méthode de ventilation par défaut, Geler / dégeler les données | Paramètres et opérations du budget au niveau Lecteur (`budget_ops:reader`, comme le rôle intégré Membre budget), en lecture seule. Les modifier nécessite le niveau administrateur (`budget_ops:admin`) |
| Copier les colonnes budgétaires, Vider une colonne budgétaire | Budget au niveau administrateur (`budget:admin`). Chaque **Type de ligne** (**Tout**, **OPEX**, **CAPEX**) s'ouvre avec ce niveau |
| Geler le référentiel, Copier les indicateurs annuels | Utilisateurs ayant accès au budget qui sont administrateurs de Paramètres et opérations du budget, des sociétés ou des départements. Les administrateurs des sociétés et des départements agissent sur leur propre périmètre |

Le rôle intégré Administrateur budget voit toutes les cartes. Membre budget voit les cartes **Devises**, **Colonnes budgétaires**, **Méthode de ventilation par défaut** et **Geler / dégeler les données**, qui s'ouvrent en lecture seule, et aucune opération. Lecteur budget lit les lignes budgétaires et non leurs paramètres : l'entrée **Paramètres** du menu Budget ne s'affiche pas pour lui. Une personne dont l'accès aux données est limité ne voit aucune de ces cartes.

Les colonnes budgétaires sont Budget, Révision, Prévision, Réalisé et Atterrissage prévu. Ce sont les noms standard. Votre organisation peut les renommer, en masquer certaines et choisir une colonne par défaut dans [Colonnes budgétaires](#colonnes-budgetaires). Chaque page ci-dessous affiche les noms choisis par votre organisation.

Tant qu'une de ces opérations est en cours, les lignes budgétaires ne peuvent pas être enregistrées : une modification affiche le message « Une autre opération sur le budget est en cours. Réessayez quand elle sera terminée. » jusqu'à la fin de l'opération. De même, une opération est refusée avec ce message tant qu'une modification de plusieurs lignes à la fois est en cours.

---

## Geler / dégeler les données

Verrouillez les colonnes budgétaires pour qu'elles ne puissent être ni modifiées, ni importées, ni altérées de quelque manière que ce soit. Le gel protège les chiffres approuvés contre les modifications accidentelles.

### Quand l'utiliser

- Après l'approbation du budget annuel
- Lors de la clôture d'une période fiscale
- Pour protéger le réalisé contre toute modification

### Comment ça fonctionne

La page affiche une année à la fois. Choisissez-la avec les onglets d'année en haut, de l'année dernière à quatre ans plus tard.

Sous les onglets, un tableau a une ligne par colonne budgétaire et une colonne par type, **OPEX** et **CAPEX**. Les colonnes masquées y figurent aussi, avec la mention **Masquée**. Chaque cellule affiche l'état de cette colonne pour ce type, **Ouvert** ou **Gelé**, avec un cadenas :

- Cliquez sur une cellule pour la basculer. Un clic gèle ou dégèle cette colonne pour ce type
- L'action en bout de ligne agit sur les deux types à la fois. Elle affiche **Geler les deux** tant que l'une des deux cellules est ouverte, et gèle celle qui est ouverte. Une fois les deux gelées, elle affiche **Dégeler les deux**
- Une cellule reste désactivée pendant l'enregistrement de son changement. Les onglets d'année attendent la fin de chaque changement

Sans le niveau Administrateur sur Paramètres et opérations du budget, la page affiche les états en lecture seule : aucune cellule ne peut être basculée et les actions de ligne ne sont pas affichées.

### Ce que fait le gel

- Empêche les modifications des colonnes gelées dans l'espace de travail des lignes de ce type. Les champs affichent un cadenas
- Bloque les imports vers les colonnes gelées
- Bloque les opérations de copie et de vidage ciblant les colonnes gelées
- Refuse de supprimer une ligne, ou de changer son type, tant qu'elle a des montants dans une colonne gelée des années concernées
- N'affecte **pas** l'accès en lecture : les données restent visibles
- S'applique aussi aux colonnes masquées. Une colonne gelée reste gelée quand elle est masquée, et les imports vers elle restent refusés
- Une colonne gelée n'est plus signalée à vérifier quand le compte de la ligne attend une saisie en quantité et prix. Voir [Quand le compte attend une saisie en quantité et prix](budget-lines.md#quantity-and-price-expected)

### Cadenas dans la liste

La ligne **Total** unique de [la liste des lignes budgétaires](budget-lines.md#travailler-avec-la-liste) affiche un cadenas devant le total d'une colonne gelée. Il suit le gel de chaque type que contient la liste. Si la liste est filtrée sur un type, le cadenas s'affiche quand ce type est gelé. Si elle contient les deux types, il s'affiche quand la colonne est gelée pour les deux. Survolez l'icône pour lire **Gelé**.

### Geler la colonne par défaut fige les taux de change

Geler la [colonne par défaut](#colonnes-budgetaires) pour une année fige aussi les taux de change de cette année pour le type que vous gelez. Kadratis actualise les taux de l'année, puis conserve le dernier jeu de taux pour chaque montant OPEX ou CAPEX de cette année. Les rapports convertissent ensuite ces montants avec les mêmes taux, même quand des taux plus récents arrivent. Si la devise de reporting change ensuite, ces montants gardent les taux du gel, puis sont convertis dans la nouvelle devise de reporting au taux de l'ancienne pour la même année. Sans ce taux, ils sont exclus des totaux et signalés comme tout taux manquant. Voir [Années gelées](currencies.md#annees-gelees). Dégeler la colonne par défaut les libère.

Geler une autre colonne ne touche pas aux taux. Changer ensuite de colonne par défaut ne fige ni ne libère rien à lui seul : les taux suivent le prochain gel ou dégel de la nouvelle colonne par défaut. **Geler les deux** ne gèle que la cellule ouverte : un type dont la colonne par défaut est déjà gelée garde les taux qu'il a figés.

### Autorisations

Geler et dégeler nécessitent `budget_ops:admin`. Les lecteurs de Paramètres et opérations du budget (`budget_ops:reader`), comme Membre budget, ouvrent la page en lecture seule. La carte est masquée pour les autres utilisateurs.

Chaque gel et chaque dégel est inscrit au journal d'audit : qui, l'année, le type, la colonne, et l'état avant et après. Geler une colonne déjà gelée ne change rien : elle garde la personne et la date de son premier gel, et rien n'est inscrit. Dégeler une colonne ouverte ne change rien non plus.

---

## Copier les colonnes budgétaires

Copiez les montants d'une colonne vers une autre année ou une autre colonne, avec un pourcentage facultatif, et les ventilations d'une année vers une autre année. C'est l'outil principal pour alimenter le budget de l'année suivante à partir de l'année en cours.

Les onglets **Type de ligne**, **Tout**, **OPEX** ou **CAPEX**, choisissent les lignes budgétaires sur lesquelles la copie s'applique. **Tout**, l'onglet par défaut, copie ensemble les lignes OPEX et CAPEX.

Nécessite le niveau Admin sur Budget (`budget:admin`).

### Quand l'utiliser

- Préparer le budget de l'année suivante, montants et ventilations, à partir de l'année en cours
- Créer une révision à partir du budget approuvé
- Reporter des projections avec un facteur d'inflation

### Champs

| Champ | Description |
|-------|-------------|
| **Année source** | Année à copier (plage : année en cours moins un à année en cours plus cinq). Démarre sur l'année en cours |
| **Année de destination** | Année vers laquelle copier (même plage). Démarre sur l'année suivante |
| **À copier** | **Montants**, **Ventilations**, ou les deux. **Ventilations** est proposé lorsque les deux années diffèrent, et coché au départ. Survolez chaque case pour lire ce qu'elle copie |
| **Colonne source** | Avec **Montants** : toute colonne affichée, Prévision comprise quand elle est affichée. Démarre sur la colonne par défaut |
| **Colonne de destination** | Avec **Montants** : toute colonne affichée. Démarre sur la colonne par défaut |
| **Augmentation en pourcentage** | Avec **Montants** : ajustement appliqué à chaque mois copié (ex. : `3` = +3 %). Pour une colonne calculée à partir de ses lignes, il augmente à la place le prix unitaire de chaque ligne. Voir [Copier une colonne construite à partir de lignes](#copier-une-colonne-construite-a-partir-de-lignes). Par défaut 0. Accepte les décimales et les valeurs négatives. Un pourcentage de -100 % ou moins est refusé |
| **Écraser les données existantes** | Un interrupteur pour les deux parties. Désactivé : une colonne de destination qui porte déjà des montants les garde, et une ventilation saisie à la main dans l'année de destination est gardée. Activé : les deux sont remplacées |

Les colonnes masquées ne sont pas proposées. Lorsque rien n'est coché sous **À copier**, la page indique « Choisissez quoi copier : les montants, les ventilations ou les deux. »

### L'aperçu, puis Copier

La page calcule l'aperçu de la copie d'elle-même, sans modifier aucune donnée, dès que les options sont complètes, et de nouveau à chaque option changée. Pendant le calcul, les lignes sont estompées et la phrase au-dessus de la grille affiche **Calcul…**. Après un pourcentage tapé, elle attend une courte pause. Quand l'aperçu échoue, une phrase le dit, avec **Réessayer**.

Une phrase résume l'aperçu, avec **Copier** à sa droite, par exemple « 118 montants seront écrits dans Budget 2027, dont 102 à la place d'un montant existant. 124 ventilations seront copiées vers 2027. 16 lignes ne sont pas copiées. Cette action est irréversible. » Quand des lignes laissées en ventilation par défaut suivent un autre défaut dans l'année de destination, la phrase le dit aussi (voir plus bas).

Sous la phrase, des boutons filtrent les lignes selon ce que la copie leur fait, chacun avec son nombre : **Toutes**, **À copier**, **À remplacer**, **Non copiées** et **En erreur**. Un groupe sans ligne ne s'affiche pas. Une ligne est **À remplacer** quand la copie écrit sur les montants qu'elle porte, ou sur la méthode de ventilation de l'année de destination.

La grille montre toutes les lignes, avec les mêmes colonnes avant et après l'aperçu. Elle est d'abord triée sur le montant source, le plus gros en premier, et se trie sur n'importe quelle colonne :

- **Ligne** : le nom de la ligne, un lien qui l'ouvre dans un nouvel onglet pour que l'aperçu reste en place. Les lignes marquées **Au prorata** commencent ou finissent pendant l'année de destination et ne reçoivent que les mois de leur validité. Les lignes marquées **Calendrier** changent de calendrier (voir plus bas)
- **Type** : **OPEX** ou **CAPEX**, dans l'onglet **Tout**
- Pour les montants : la colonne source, la colonne de destination actuelle, la colonne de destination après la copie, et le statut des montants. Le montant après la copie est en gras quand la copie le change
- Pour les ventilations : la ventilation source, la ventilation de destination actuelle, la ventilation après la copie, et le statut des ventilations

Une ligne que la copie laisse telle quelle s'affiche en gris. En pied de grille, un total par devise additionne les montants source, actuels et après la copie des lignes que le filtre garde : des montants de deux devises ne s'additionnent jamais.

Lorsque le résultat vous convient, cliquez sur **Copier**. Une confirmation demande, par exemple, « Copier la colonne Budget 2026 vers Budget 2027, avec les ventilations ? » Elle indique combien de lignes reçoivent les montants copiés et les ventilations copiées, avec **Écraser les données existantes** sur combien de lignes les montants déjà présents dans la colonne de destination sont remplacés, et que cette action est irréversible. Cliquez sur **Copier** dans la fenêtre pour continuer, ou sur **Annuler** pour abandonner : rien n'est envoyé.

Le résultat s'affiche sous la phrase, à côté du bouton, par exemple « Copie terminée. Montants : 120 copiés, 10 ignorés. Ventilations : 124 copiées, 6 ignorées. » Quand des lignes copiées figurent dans la colonne **À vérifier** de la liste des lignes budgétaires, il dit aussi combien, par exemple « À vérifier : 3 ». La grille montre alors ce que la copie a fait (**Copié**, **A remplacé**) jusqu'au prochain changement d'option.

**Exporter le tableau** (icône de téléchargement, à côté des options) télécharge l'aperçu des champs à l'écran dans un fichier CSV ou Excel, une ligne par ligne budgétaire, avec les colonnes et les statuts de la grille. L'export est enregistré dans le journal d'audit. Après la copie, l'export est désactivé : la grille montre alors ce que la copie a fait, ce qu'un aperçu ne décrit plus. Les montants du fichier gardent leurs centimes.

Chaque partie a son propre statut sur chaque ligne :

| Statut | Signification |
|---|---|
| **À copier** / **Copié** | La partie est copiée, ou l'a été |
| **Remplace Effectif** / **A remplacé Effectif** | La ventilation de l'année de destination suit une autre méthode, que la ventilation copiée remplace |
| **Non valide en 2027** | La ligne n'est pas valide l'année de destination. Elle est exclue |
| **Ignoré : rien en 2026** | La ligne n'a pas de budget l'année source |
| **Ignoré : la colonne source est vide** | La colonne source n'a aucun montant |
| **Ignoré : la destination a des montants** | La colonne de destination a déjà des montants, et **Écraser les données existantes** est désactivé |
| **Ignoré : aucune ventilation saisie en 2026** | La ligne n'a aucune ventilation à copier l'année source |
| **Ignoré : 2027 a une ventilation saisie à la main** | L'année de destination a une ventilation saisie à la main, et **Écraser les données existantes** est désactivé |
| **Erreur** | Les règles de ventilation de la ligne refusent la copie, avec la raison. **Copier** reste désactivé tant qu'une ligne est en erreur |

La grille écrit chaque statut en quelques mots, par exemple **Non valide** ou **Déjà un montant**. Survolez-le pour lire le statut entier. L'export garde le statut entier.

### Avertissements et refus

Les messages au-dessus de la phrase ne montrent que ce qui bloque la copie ou demande un choix :

- Une colonne de destination gelée (voir [Protection des colonnes gelées](#protection-des-colonnes-gelees))
- Les lignes dont les règles de ventilation refusent la copie. **Copier** reste désactivé
- Les lignes dont le calendrier n'a pas de jours ouvrés pour l'année de destination, avec **Copier quand même avec ces changements de calendrier** (voir plus bas)

Les lignes laissées en ventilation par défaut, lorsque le défaut de l'année de destination diffère de celui de l'année source, continuent de suivre le défaut de leur propre année : la phrase de l'aperçu le dit. Configurez-le dans [Méthode de ventilation par défaut](#methode-de-ventilation-par-defaut) si la base doit rester identique.

La copie peut encore être refusée au moment où elle s'exécute : quand une autre opération sur le budget s'exécute en même temps (une copie, un vidage, un chargement de fichier budgétaire, une modification de plusieurs lignes à la fois, un gel), ou quand la colonne de destination a été gelée entre-temps. Le message à côté du bouton dit pourquoi, par exemple « Une autre opération sur le budget est en cours. Réessayez quand elle sera terminée. » Rien n'est modifié et l'aperçu reste.

Quand le serveur ne confirme pas la copie à temps, le message à côté du bouton indique que son résultat est inconnu : la copie est soit entièrement faite, soit pas faite du tout. La page relit le budget et calcule un nouvel aperçu : vérifiez-le avant de copier à nouveau.

### Comment les montants sont copiés

- Cette partie décrit les colonnes dont les montants sont saisis, répartis ou copiés, ainsi que les mois des lignes de référence. Une colonne calculée à partir de ses lignes suit [ses propres règles](#copier-une-colonne-construite-a-partir-de-lignes)
- La copie conserve la répartition mensuelle. Chacun des douze mois est copié vers le même mois de la destination : une colonne répartie d'avril à décembre reste répartie d'avril à décembre
- Seules les lignes budgétaires valides l'année de destination sont copiées. Une ligne compte pour les mois dont le 15 tombe entre son **Début d'effet** et sa **Fin de validité**. Une ligne sans aucun de ces mois est exclue, car l'onglet Budget ne l'affiche pas non plus
- Une ligne valide une partie de l'année de destination ne reçoit que ces mois. Les autres mois gardent leur montant, et la période est ramenée aux dates de la ligne. Par exemple, une source sur douze mois copiée vers une ligne qui se termine le 30 juin donne janvier à juin
- Sans pourcentage, les montants sont copiés à l'identique, au centime près
- Avec un pourcentage, chaque mois est arrondi à l'unité, et le total annuel reste le total source auquel on applique le pourcentage, arrondi à l'unité. Les unités laissées par l'arrondi vont aux mois qui ont perdu les plus grandes fractions, le mois le plus tardif d'abord en cas d'égalité. Aucun mois ne change de signe. Par exemple, 12 000 répartis d'avril à décembre (1 333,33 par mois et 1 333,36 en décembre) copiés avec +2 % donnent 1 360 par mois et 12 240 pour l'année
- La période de la colonne suit la copie : avril à décembre 2026 devient avril à décembre 2027. Une période qui se termine le 29 février se termine le 28 février dans une année non bissextile
- Une source sans période donne une période couvrant toute l'année
- Dans l'onglet Budget, la colonne de destination affiche « Copié depuis Budget 2026 +2 % »
- La copie d'une colonne sur elle-même (même année et même colonne) est refusée
- La copie se fait en tout ou rien : si une ligne échoue, rien n'est enregistré, ni montants ni ventilations

### Copier une colonne construite à partir de lignes

Une colonne peut être construite à partir de lignes, chacune étant une quantité multipliée par un prix unitaire. Voir [Quantité et prix](budget-lines.md#quantite-et-prix). La copie traite une telle colonne de l'une des deux façons suivantes.

**Les montants sont calculés à partir des lignes.** La colonne reste calculée à partir de ses lignes dans la destination.

- Le pourcentage d'augmentation relève le prix unitaire de chaque ligne, arrondi à 4 décimales. Les quantités ne changent pas
- Les mois sont recalculés à partir des lignes avec les calendriers de jours ouvrés de l'année de destination. Le total copié peut différer légèrement du total source auquel on applique le pourcentage, car le nombre de jours ouvrés change d'une année à l'autre
- Les lignes passent à l'année de destination avec leur description, leur quantité, leur unité, leur fréquence et leur calendrier. Leurs périodes suivent la période de la colonne : mars à décembre 2026 devient mars à décembre 2027, et une ligne qui se termine le 29 février se termine le 28 février dans une année qui n'en a pas. Une pièce achetée une fois le 15 mars 2026 est achetée le 15 mars 2027. L'ETP est recalculé à partir des lignes
- Une ligne conservée seulement pour une partie de l'année de destination, à cause de la validité de la ligne budgétaire, est ramenée à cette période. Une ligne qui n'a plus aucun mois est supprimée
- La colonne affiche ses lignes comme d'habitude dans l'onglet Budget. Elle n'a pas de mention « Copié depuis »

**Les lignes ne sont qu'une référence.** C'est le cas lorsque les montants source ont été saisis à la main, répartis ou copiés.

- Le pourcentage d'augmentation s'applique aux mois, comme pour toute autre colonne. Les prix unitaires des lignes ne changent pas
- Les lignes passent à l'année de destination avec leur description, leur quantité, leur unité, leur fréquence et leur calendrier, et leurs périodes suivent la période de la colonne. Une ligne conservée seulement pour une partie de l'année de destination, à cause de la validité de la ligne budgétaire, est ramenée à cette période, et une ligne qui n'a plus aucun mois est supprimée
- L'ETP est recalculé à partir des lignes copiées avec les calendriers de jours ouvrés de l'année de destination
- Dans l'onglet Budget, la colonne de destination affiche « Copié depuis Budget 2026 », et son éditeur indique, par exemple, « 4 lignes gardées en référence (48 000). Utiliser à nouveau les lignes. »
- Les lignes copiées sont une référence en lecture seule. Cliquez sur **Utiliser à nouveau les lignes** pour calculer la colonne à partir d'elles, à leurs prix actuels. Pour planifier l'année de destination à ses propres prix, modifiez ensuite les prix unitaires : chaque modification recalcule la colonne

Une copie depuis une colonne sans ligne laisse la destination sans ligne, et son ETP devient vide.

#### Calendriers sans jours pour l'année de destination

Une ligne au prix par jour a besoin d'un calendrier qui contient l'année de destination. Lorsque le calendrier d'une ligne n'a aucun jour ouvré pour cette année, la copie utilise à la place le calendrier standard de la société payeuse de la ligne budgétaire, celui du pays de la société. C'est le calendrier créé avec la société. Cela vaut pour une colonne construite à partir de lignes et pour une colonne dont les lignes ne sont qu'une référence. S'il n'en existe pas, la ligne budgétaire est copiée de la façon habituelle : mois multipliés par le pourcentage. Les lignes sont conservées telles quelles comme référence, et l'ETP reste celui de la colonne source.

L'aperçu signale ces lignes budgétaires par une note **Calendrier**, avec une infobulle pour chaque ligne, et affiche un avertissement au-dessus de la phrase. L'aperçu signale aussi une ligne budgétaire pour laquelle il n'existe aucun calendrier de remplacement. Pour copier malgré tout, cochez **Copier quand même avec ces changements de calendrier**. La meilleure solution est d'ajouter les jours de l'année dans la page **Calendriers de jours ouvrés**, puis de rouvrir cette page.

Un calendrier désactivé reste utilisé. L'aperçu le signale et ne demande aucune confirmation.

### Copier les ventilations

**Ventilations** copie la méthode de ventilation de chaque ligne de l'année source vers l'année de destination, avec la répartition saisie à la main (les sociétés ou départements choisis, les pourcentages saisis). Seules les lignes valides l'année de destination sont copiées, avec la même règle que pour les montants.

- Une ligne laissée en ventilation par défaut reste sur le défaut : l'année de destination, elle suit le défaut de cette année
- Sans **Écraser les données existantes**, une ligne garde la ventilation saisie à la main dans l'année de destination. Une ligne dont l'année de destination suit une méthode sans répartition saisie à la main reçoit la ventilation source, et l'aperçu indique quelle méthode elle remplace, par exemple « Remplace Effectif »
- Avec **Écraser les données existantes**, chaque ventilation copiée remplace celle de la destination

### Protection des colonnes gelées

Lorsque la copie comprend les montants et que la colonne de destination est gelée, aucun aperçu ne se calcule, **Copier** est désactivé et un message au-dessus de la grille vous invite à dégeler d'abord. Dans l'onglet **Tout**, lorsque la colonne n'est gelée que pour un type, le message le nomme, par exemple « La colonne Budget de 2027 est gelée en CAPEX. Dégelez-la, ou copiez seulement l'autre type. » Les ventilations seules ne dépendent pas des gels.

---

## Vider une colonne budgétaire { #reinitialiser-une-colonne-budgetaire }

Effacez toutes les données d'une colonne budgétaire pour une année donnée. C'est une opération destructive : utilisez-la lorsque vous devez repartir de zéro.

**Type de ligne** (**Tout** / **OPEX** / **CAPEX**) choisit les lignes budgétaires à vider. **Tout**, le choix par défaut, vide ensemble les lignes OPEX et CAPEX. Vider la colonne met à zéro les douze mois de la colonne et retire sa période, ainsi que ses lignes lorsque la colonne était construite à partir de la quantité et du prix. Dans l'onglet Budget, la colonne reçoit alors une nouvelle suggestion à partir des dates de la ligne budgétaire. L'opération couvre toutes les lignes budgétaires, y compris celles dont la fin de validité est passée. Elle se fait en tout ou rien : si une ligne budgétaire échoue, rien n'est vidé.

Nécessite le niveau Admin sur Budget (`budget:admin`). Les autres utilisateurs ne peuvent pas ouvrir la page.

Une colonne dont les lignes budgétaires ne portent aucun montant peut quand même être vidée : l'opération retire alors seulement les périodes de répartition, et la page comme la confirmation l'indiquent.

### Quand l'utiliser

- Repartir de zéro avec la planification budgétaire
- Corriger des erreurs de saisie en masse
- Nettoyer des données de test

### Champs

| Champ | Description |
|-------|-------------|
| **Type de ligne** | **Tout**, **OPEX** ou **CAPEX** |
| **Année** | L'année fiscale à nettoyer (plage : année en cours moins un à année en cours plus cinq) |
| **Colonne budgétaire** | Toute colonne affichée, Prévision comprise quand elle est affichée. Aucune colonne n'est présélectionnée : le champ indique **Choisir une colonne** et **Vider la colonne** reste désactivé tant que vous n'en avez pas choisi une |

### Aperçu

La grille sous les options montre toutes les lignes du type choisi encore valides au 1er janvier de l'année. Une fois la colonne choisie, elle montre aussi les lignes qui ne sont plus valides à cette date mais ont une version de l'année, car le vidage les atteint aussi. Tant que vous n'avez pas choisi de colonne, la phrase à côté de **Vider la colonne** indique : « Choisissez une colonne pour voir les montants qu'elle contient. » Une fois la colonne choisie, la grille montre sa valeur actuelle sur chaque ligne, et la phrase dit ce que l'opération supprime, pour combien de lignes, et qu'elle est irréversible. Quand la colonne ne porte aucun montant, la phrase le dit.

Des boutons au-dessus de la grille filtrent les lignes, chacun avec son nombre : **Toutes**, **À vider** et **Sans montant**. Une ligne sans montant s'affiche en gris. En pied de grille, un total par devise additionne les montants des lignes que le filtre garde : des montants de deux devises ne s'additionnent jamais. Avec **Type de ligne** sur **Tout**, une colonne **Type de ligne** indique **OPEX** ou **CAPEX**. La grille se trie sur n'importe quelle colonne, et le nom de la ligne l'ouvre dans un nouvel onglet.

**Exporter le tableau** (icône de téléchargement, à côté des options) télécharge toutes les lignes budgétaires et leur valeur actuelle dans la colonne choisie, dans un fichier CSV ou Excel. L'export est inscrit au journal d'audit.

### Confirmation

Cliquer sur **Vider la colonne** ouvre une confirmation qui demande « Vider la colonne Budget de 2026 ? » et affiche :

- Le nombre de lignes budgétaires affectées et la valeur totale en cours de suppression
- Que les lignes et leurs autres colonnes sont conservées
- Que cette action est irréversible

Cliquez sur **Vider la colonne** dans la boîte de dialogue pour continuer, ou sur **Annuler** pour abandonner. Le résultat s'affiche sous la phrase, à côté du bouton, par exemple « Colonne vidée sur 45 lignes. » Il compte les lignes dont les montants ont été retirés. Quand aucune ligne ne portait de montant, il le dit : « Colonne vidée : aucune ligne ne portait de montant. » La grille montre alors les montants retirés (**Vidées**) jusqu'au prochain changement d'option.

### Dispositifs de sécurité

- Le bouton **Vider la colonne** reste disponible lorsqu'aucune ligne ne porte de montant, afin de pouvoir retirer les périodes de répartition
- Aucune colonne n'est présélectionnée : vous choisissez toujours la colonne à vider
- Les colonnes gelées ne peuvent pas être vidées. Dégelez-les d'abord. Avec **Type de ligne** sur **Tout**, lorsque la colonne n'est gelée que pour un type, le message le nomme, par exemple « La colonne Budget de 2026 est gelée en CAPEX. Dégelez-la avant de la vider, ou videz seulement l'autre type. »
- Pendant qu'une autre opération budgétaire s'exécute, vider la colonne est refusé et le message à côté du bouton le dit
- La boîte de dialogue de confirmation nécessite un acquittement explicite

---

## Méthode de ventilation par défaut

Définissez la méthode que les lignes OPEX et CAPEX suivent lorsqu'elles restent sur la ventilation par défaut. Le réglage s'applique par exercice : chaque année résout sa propre valeur par défaut, ce qui vous permet de modifier la base d'une année sans toucher aux autres.

### Quand l'utiliser

- Votre modèle de refacturation n'est pas basé sur l'effectif (par exemple piloté par le chiffre d'affaires)
- Le budget IT est porté par une seule entité et ne doit pas être réparti entre toutes les filiales
- Vous souhaitez que les nouvelles lignes suivent une base partagée sans les modifier une par une
- Vous préparez un exercice dont la base de ventilation diffère de la précédente

### Champs

| Champ | Description |
|-------|-------------|
| **Exercice** | L'année à laquelle le réglage s'applique (plage : année en cours moins un à année en cours plus cinq) |
| **Périmètre des sociétés** | **Toutes les sociétés actives** (par défaut) : le coût est réparti sur toutes les sociétés actives pour l'année. **Sociétés sélectionnées** : la ventilation est restreinte aux sociétés que vous choisissez dans **Sociétés** |
| **Méthode par défaut** | L'inducteur qui pondère les sociétés : Effectif, Utilisateurs IT ou Chiffre d'affaires |

### Comment ça fonctionne

1. **Sélectionnez une année**
2. **Choisissez le périmètre de sociétés** : *Toutes les sociétés actives*, ou *Sociétés sélectionnées* puis les sociétés elles-mêmes
3. **Choisissez l'inducteur** qui pondère les sociétés (Effectif, Utilisateurs IT ou Chiffre d'affaires)
4. Chaque modification s'enregistre seule : un choix dès que vous le faites, les sociétés quand leur liste se ferme. **Enregistrement…** puis **Enregistré** s'affichent à côté du titre. Il n'y a pas de bouton Enregistrer. L'exercice ne peut pas être changé pendant l'enregistrement d'une modification
5. Une modification que le serveur refuse est annulée aussitôt : le champ affiche de nouveau la valeur enregistrée, avec le motif en dessous jusqu'à votre prochaine modification, et **Non enregistré** s'affiche à côté du titre. Quand le serveur est occupé, votre choix reste à l'écran et **Enregistrement…** s'affiche pendant qu'il est renvoyé. S'il ne peut toujours pas être enregistré, **Non enregistré** s'affiche avec un message, et la modification est renvoyée avec votre modification suivante
6. Pour revenir au standard, cliquez sur **Rétablir la ventilation par défaut** à côté du titre (affiché uniquement tant qu'une valeur par défaut personnalisée est configurée)

### Sociétés sélectionnées

- L'inducteur s'applique uniquement aux sociétés sélectionnées : leurs pourcentages sont calculés à partir de leur propre effectif, de leurs utilisateurs IT ou de leur chiffre d'affaires pour l'année
- La page affiche la répartition obtenue, ce qui vous permet de vérifier l'effet avant de vous y appuyer. La colonne **Inducteur** affiche la valeur de chaque société. Un chiffre d'affaires s'affiche avec la devise de base de la société, par exemple **35 M USD**, et la répartition l'utilise converti dans la devise de reporting, comme dans l'[onglet Ventilations](budget-lines.md#ventilations). Quand une devise n'a pas de taux pour l'année, les sociétés dans cette devise sont écartées de la répartition : elles ne reçoivent aucune part, les autres sociétés sélectionnées se partagent 100 %, et un avertissement au-dessus de la répartition nomme chaque société écartée
- Une seule société sélectionnée prend toujours **100 %**, sans valeur d'inducteur requise
- À partir de deux sociétés, chaque société sélectionnée doit disposer d'une valeur pour l'inducteur choisi. Une société sans valeur est rejetée à l'enregistrement. Corrigez d'abord les métriques de la société dans **Référentiel > Sociétés**
- Une société désactivée pour l'année ne peut pas être sélectionnée : les sociétés désactivées sont exclues des ventilations de cette année

### Ce que cela affecte

- Chaque ligne OPEX ou CAPEX dont la méthode de ventilation est **par défaut**, affichée comme *Effectif (par défaut)* (ou *Par défaut (n sociétés)*) dans l'onglet Ventilations jusqu'à ce qu'une valeur par défaut soit définie pour l'organisation
- Les lignes budgétaires qui utilisent une méthode explicite (Effectif, Utilisateurs IT ou Chiffre d'affaires épinglés sur la ligne) ou une ventilation manuelle conservent leur propre réglage
- Les montants ventilés sont recalculés lors du prochain affichage des ventilations. Les montants budgétaires eux-mêmes ne sont jamais modifiés

### Méthode standard

Tant qu'une organisation n'a pas configuré de valeur par défaut, le standard s'applique : **Effectif** sur toutes les sociétés actives pour l'année. La page indique toujours si l'année utilise la méthode standard ou une valeur par défaut configurée, ainsi que la méthode standard en vigueur.

### Modifier la valeur par défaut après coup

La valeur par défaut est résolue à chaque affichage des ventilations : la modifier recalcule toutes les lignes restées sur la valeur par défaut. Si une société incluse dans la sélection perd ensuite sa valeur d'inducteur ou est désactivée, les lignes budgétaires concernées affichent une erreur au lieu d'une répartition rééquilibrée en silence. La page vous signale les problèmes liés à la sélection en cours.

### Autorisations

Modifier la méthode par défaut nécessite `budget_ops:admin`. Membre budget, qui lit Paramètres et opérations du budget (`budget_ops:reader`), ouvre la page en lecture seule : les mêmes champs, qu'il ne peut pas modifier, et pas de bouton **Rétablir la ventilation par défaut**. Il peut toujours choisir l'exercice à consulter. Lecteur budget et une personne dont l'accès aux données est limité ne peuvent pas ouvrir la page.

Sans droit de lecture sur les sociétés, la page indique combien de sociétés contient la sélection, sans leurs noms, et la sélection ne peut pas être modifiée : **Sociétés sélectionnées** peut être conservé, pas choisi à nouveau. La répartition calculée n'est pas affichée, et l'avertissement sur les sociétés exclues faute de taux indique combien il y en a, sans leurs noms.

Chaque modification inscrit sa propre entrée au journal d'audit.

---

## Colonnes budgétaires

Nommez les cinq colonnes budgétaires, choisissez celles que tout le monde voit, celle dont partent les rapports et les listes, et celle que lisent les coûts des projets. Le réglage s'applique à toute l'organisation, pour les OPEX comme pour les CAPEX.

### Quand l'utiliser

- Vos tours budgétaires ont leurs propres noms, par exemple A0, A1, A2 et Réel
- Votre organisation n'utilise pas toutes les colonnes et veut un écran plus léger
- Les rapports et les listes doivent partir d'une autre colonne que Budget

### Le tableau

Une ligne par colonne, toujours dans le même ordre, de la colonne 1 à la colonne 5. Les noms standard sont Budget, Révision, Prévision, Réalisé et Atterrissage prévu.

| Champ | Description |
|-------|-------------|
| **Colonne** | La position, de 1 à 5. Les colonnes ne peuvent pas être réordonnées |
| **Nom** | Le nom que tout le monde voit dans les listes, l'onglet Budget, les rapports, la vue d'ensemble et les paramètres du budget. Laissez-le vide pour utiliser le nom standard, affiché en indication. 40 caractères au plus, sans caractère de contrôle ni caractère invisible. Chaque nom doit différer de ceux des autres colonnes, y compris du nom standard d'une colonne que vous n'avez pas renommée, majuscules comprises |
| **Dans les fichiers** | La ligne sous chaque nom. Elle donne le nom technique de la colonne dans le fichier budgétaire et ses imports, par exemple `budget` pour la colonne 1. Il ne change jamais quand vous renommez une colonne. Voir [Charger un budget depuis un tableur](budget-file.md) |
| **Affichée** | Indique si la colonne apparaît à l'écran. Au moins une colonne doit rester affichée |
| **Suit la répartition et les lignes** | Indique si la colonne est cochée au départ dans **Utiliser aussi pour d'autres colonnes…** de l'onglet Budget, qui donne à d'autres colonnes la période et la répartition d'un montant, ou les lignes de quantité et prix. Vous pouvez toujours cocher ou décocher chaque colonne à cet endroit |
| **Par défaut** | La colonne que les rapports présélectionnent et qui trie les listes et la vue d'ensemble. La geler fige les taux de change de l'année. La colonne par défaut doit être affichée |

Les en-têtes **Suit la répartition et les lignes** et **Par défaut** portent une icône d'information. Survolez-la, ou placez-y le focus du clavier, pour lire la même explication sur la page.

Par défaut, Budget, Révision, Réalisé et Atterrissage prévu sont affichées et Prévision est masquée, toutes les colonnes suivent la répartition et les lignes, et Budget est la colonne par défaut.

### Colonne lue par les projets

Sous le tableau, **Colonne lue par les projets** fixe la colonne dans laquelle l'onglet **Coûts** des projets et des demandes lit les montants de leurs lignes budgétaires (voir [Coûts](portfolio-projects.md#costs)).

- **La colonne par défaut** est le choix standard : les projets lisent la colonne par défaut, et la suivent quand vous la changez
- **Une colonne affichée** garde les projets sur elle, quelle que soit la colonne par défaut

Seules les colonnes affichées sont proposées. Pour masquer la colonne que lisent les projets, choisissez d'abord une autre colonne pour eux : le masquage est refusé avec le message « Les projets lisent cette colonne : choisissez d'abord une autre colonne pour les projets. » Aucune colonne ne compte comme un coût réalisé : le réalisé d'un projet est son temps saisi.

### Ce que changent les paramètres

- **Les colonnes masquées** disparaissent des listes, du sélecteur de colonnes, de l'onglet Budget, des sélecteurs des rapports, des pages de copie et de vidage et de la vue d'ensemble. Elles gardent leurs montants : masquer une colonne n'efface jamais de données, et l'afficher de nouveau fait revenir les montants. Les colonnes masquées acceptent toujours les imports par le fichier budgétaire, et les gels s'appliquent toujours à elles. La page de gel liste aussi les colonnes masquées, avec la mention **Masquée** : vous pouvez les geler comme les autres
- **La colonne par défaut** est présélectionnée dans chaque rapport. Elle trie la liste des lignes budgétaires et sa navigation précédent et suivant. La tuile **Top lignes**, classée par **Montant** ou par **Hausse**, et les tuiles **Mon budget** et **Par centre de coûts** de la vue d'ensemble l'utilisent. La liste l'affiche pour l'année en cours, à côté de la dernière colonne affichée. Une liste dont la personne a choisi les colonnes de montants les garde et reçoit la nouvelle colonne par défaut. C'est aussi le montant de référence de l'onglet Ventilations et la colonne de départ de la ligne **Écart avec** de l'onglet Budget. L'onglet Budget d'une ligne s'ouvre sur elle tant qu'elle n'est pas gelée. La geler pour une année fige les taux de change de cette année (voir [Geler la colonne par défaut fige les taux de change](#geler-la-colonne-par-defaut-fige-les-taux-de-change))
- **Suit la répartition et les lignes** décide quelles colonnes sont cochées au départ lorsque vous utilisez **Utiliser aussi pour d'autres colonnes…** dans l'onglet Budget. Les colonnes gelées ne sont jamais proposées, quel que soit ce réglage

### Enregistrement

Chaque modification s'enregistre seule, sans bouton Enregistrer : un nom quand vous quittez son champ ou après une courte pause dans la saisie, un interrupteur, la colonne par défaut ou la colonne lue par les projets dès que vous le changez. **Enregistrement…** puis **Enregistré** s'affichent à côté du titre. Chaque modification inscrit sa propre entrée au journal d'audit.

Une valeur qui serait refusée n'est pas enregistrée. Elle reste à l'écran avec le motif en dessous, et la valeur enregistrée auparavant reste en vigueur : par exemple « Deux colonnes ne peuvent pas porter le même nom « Budget ». » sous un nom, ou « Au moins une colonne doit rester affichée. » sous un interrupteur. Pour masquer la colonne par défaut actuelle, choisissez d'abord une autre colonne par défaut, puis masquez-la : masquer la colonne par défaut est refusé avec « La colonne par défaut doit être affichée : choisissez d'abord une autre colonne par défaut. », et l'interrupteur revient à sa position enregistrée à votre modification suivante.

Une modification que le serveur refuse est annulée aussitôt : le nom ou l'interrupteur affiche de nouveau sa valeur enregistrée, avec le motif donné par le serveur en dessous jusqu'à votre prochaine modification de ce champ, et **Non enregistré** s'affiche à côté du titre. Vos autres modifications restent enregistrées. Quand le serveur est occupé, la modification reste à l'écran et **Enregistrement…** s'affiche pendant qu'elle est renvoyée. Si elle ne peut toujours pas être enregistrée, **Non enregistré** s'affiche avec un message sous le tableau, et la modification est renvoyée avec votre modification suivante. Quitter la page juste après une modification refusée vous laisse sur la page, pour que vous puissiez lire le motif. Quitter la page pendant qu'une modification attend encore un serveur occupé demande d'abord confirmation.

### Autorisations

Modifier les paramètres nécessite le niveau Administrateur sur Paramètres et opérations du budget (`budget_ops:admin`). Membre budget, qui lit Paramètres et opérations du budget (`budget_ops:reader`), ouvre la page en lecture seule : le même tableau, qu'il ne peut pas modifier. Lecteur budget et une personne dont l'accès aux données est limité ne peuvent pas ouvrir la page.

Si les paramètres ne peuvent pas être chargés, la page affiche une seule ligne, « Les paramètres des colonnes n'ont pas pu être chargés. », et aucun contrôle.

---

## Exemple de flux : Cycle budgétaire annuel

Voici une séquence typique utilisant ces outils, avec les noms de colonnes standard et Budget comme colonne par défaut :

### 1. Fin de l'année N

1. Geler le réalisé de l'année N (protéger les données historiques)
2. Copier le Budget N vers le Budget N+1, avec les ventilations (une seule exécution de **Copier les colonnes budgétaires**, avec un pourcentage d'augmentation pour l'inflation)

### 2. Pendant la planification budgétaire (N+1)

1. Les équipes modifient la colonne Budget N+1
2. Le directeur financier examine et approuve

### 3. Approbation du budget

1. Geler le Budget N+1 (verrouiller le budget approuvé et figer les taux de change de l'année)
2. Copier le Budget N+1 vers la Révision N+1 (point de départ pour le suivi en cours d'année)

### 4. Révision de milieu d'année

1. Les équipes mettent à jour la Révision N+1 avec les changements de prévisions
2. Une fois finalisé, geler la Révision N+1

---

## Conseils

- **Toujours faire un aperçu d'abord** : **Copier les colonnes budgétaires** montre ce qu'il fait sur chaque ligne avant la copie. Vérifiez-le à chaque fois avant de valider.
- **Geler après approbation** : Verrouiller les colonnes après approbation maintient votre piste d'audit et prévient les modifications accidentelles.
- **Utilisez les ajustements en pourcentage** : Lors de la copie entre années, appliquez un facteur d'inflation ou de croissance pour ne pas avoir à ajuster chaque ligne manuellement.
- **Vérifiez le statut de gel avant les opérations en masse** : Les colonnes gelées bloquent les opérations de copie et de vidage. Si un bouton est grisé, vérifiez d'abord la page de gel.
- **Définissez la valeur par défaut de l'année avant de saisir les budgets** : Si votre base de ventilation n'est pas l'effectif, configurez-la d'abord dans Méthode de ventilation par défaut, afin que les lignes budgétaires soient créées sur la bonne base plutôt que d'être recalculées après coup.
- **Videz avec prudence** : Vider une colonne est irréversible. Vérifiez bien l'année et la colonne avant de confirmer.
