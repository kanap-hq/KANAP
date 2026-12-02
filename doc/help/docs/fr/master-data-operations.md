# Geler les données de référence et copier les indicateurs annuels

Deux outils des [paramètres du budget](budget-operations.md) gèrent les indicateurs des sociétés et des départements sur les exercices fiscaux : **Geler les données de référence** et **Copier les indicateurs annuels**. Utilisez-les pour verrouiller des chiffres finalisés, pour reporter une base vers la planification de l'année suivante, ou pour vérifier ce qui est gelé et ce qui ne l'est pas.

Les indicateurs annuels sont l'effectif, les utilisateurs IT et le chiffre d'affaires des sociétés, et l'effectif des départements. Ce sont des données de référence, et le cycle budgétaire les gèle et les reporte d'une année à l'autre. Les deux outils se trouvent donc avec les autres opérations budgétaires.

## Où la trouver

- Module : **Gestion budgétaire**
- Chemin : **Gestion budgétaire > Paramètres**, section **Opérations**, cartes **Geler les données de référence** et **Copier les indicateurs annuels**
- Autorisations :
  - Accès au budget (niveau Lecteur sur Budget ou sur Paramètres et opérations du budget), plus l'un des droits `companies:admin`, `departments:admin` ou `budget_ops:admin`
  - Les cartes sont masquées pour les autres utilisateurs

Les données de référence n'ont pas d'entrée Administration propre.

---

## Geler les données de référence

Utilisez cet outil pour verrouiller ou déverrouiller les métriques des sociétés et départements pour une année spécifique. Le gel empêche les modifications accidentelles après que les données ont été finalisées. C'est utile lors de la clôture de fin d'année, pendant les audits, ou avant de lancer le cycle budgétaire de l'année suivante.

### Comment ça fonctionne

1. Sélectionnez l'**Année** que vous souhaitez gérer (la plage couvre l'année précédente jusqu'à cinq ans à venir)
2. Sous **Sources de données**, cochez les périmètres sur lesquels vous souhaitez agir : **Sociétés**, **Départements**, ou les deux
3. Cliquez sur **Geler les données** pour verrouiller. Une confirmation nomme l'année et les périmètres, et indique que leurs indicateurs ne pourront plus être saisis ni modifiés jusqu'au dégel. Confirmez avec **Geler les données**
4. Cliquez sur **Dégeler les données** pour déverrouiller. Le dégel s'applique tout de suite, sans confirmation

**Geler les données** agit sur les périmètres cochés encore modifiables, et **Dégeler les données** sur les périmètres cochés gelés : chaque bouton est désactivé quand aucun des périmètres cochés ne changerait. Un périmètre déjà gelé garde la personne et la date de son premier gel.

Le résultat s'affiche à côté des boutons. Sous les options, la page affiche l'état de chaque périmètre pour l'année :

- **Gelé par**, puis le nom de la personne qui a gelé et la date : les données sont en lecture seule pour cette année. **Gelé** seul quand la personne n'a pas de nom
- **Modifiable** : les données peuvent encore être modifiées

Chaque gel et chaque dégel est inscrit au journal d'audit. Geler un périmètre déjà gelé n'inscrit rien.

### Ce que le gel affecte

Le gel verrouille les métriques annuelles de l'onglet **Détails** des Sociétés (effectif, utilisateurs IT, chiffre d'affaires) ou des Départements (effectif). Il n'affecte pas :

- L'onglet Vue d'ensemble (nom, description et autres champs généraux)
- Les lignes OPEX ou CAPEX

### Autorisations

Vous avez besoin d'un accès admin sur le périmètre concerné pour geler ou dégeler :

| Périmètre | Autorisation requise |
|---|---|
| Sociétés | `companies:admin` ou `budget_ops:admin` |
| Départements | `departments:admin` ou `budget_ops:admin` |

Si vous êtes administrateur d'un seul périmètre, l'autre périmètre est grisé. Le statut de gel des deux périmètres reste visible.

---

## Copier les indicateurs annuels

Copiez les métriques des sociétés et départements d'un exercice fiscal à un autre. La page montre un aperçu de chaque ligne avant la copie, pour que vous sachiez toujours ce qui sera écrasé.

### Comment ça fonctionne

1. Sélectionnez une **Année source** (d'où lire les valeurs)
2. Sélectionnez les **Sources de données** : Sociétés, Départements, ou les deux
3. Sélectionnez une **Année de destination** (où écrire les valeurs)
4. Si Sociétés est sélectionné, choisissez les **Indicateurs de la société** à copier : toute combinaison d'Effectif, Utilisateurs IT et Chiffre d'affaires
5. Examinez l'aperçu, que la page calcule d'elle-même
6. Cliquez sur **Copier les données**, puis confirmez. La confirmation reprend la phrase de l'aperçu

Les options restent verrouillées pendant la copie.

Le résultat s'affiche à côté du bouton et reste jusqu'au prochain changement d'option : le nombre de valeurs écrites dans l'année de destination (**5 valeurs écrites dans 2027.**), puis les lignes ignorées avec leur raison, ou la raison pour laquelle la copie a été refusée. La grille montre alors ce que la copie a fait, et **Copier les données** reste désactivé jusqu'au prochain changement d'option.

### L'aperçu

La page calcule l'aperçu dès que les options sont complètes, et de nouveau à chaque option changée. Pendant le calcul, les lignes sont estompées et la phrase au-dessus de la grille affiche **Calcul…**. Quand il échoue, une phrase le dit, avec **Réessayer**.

Une phrase résume l'aperçu, avec **Copier les données** à sa droite, par exemple « 118 valeurs seront écrites dans 2027, dont 102 à la place d'une valeur existante. 16 lignes ne sont pas copiées. Cette action est irréversible. » Une valeur déjà égale à la nouvelle n'est pas comptée comme remplacée. Sans source de données, ou sans indicateur de société, la phrase en demande un.

Sous la phrase, des boutons filtrent les lignes, chacun avec son nombre : **Toutes**, **À copier**, **À remplacer** et **Non copiées**. Un groupe sans ligne ne s'affiche pas. La grille montre toutes les lignes, dans l'ordre de la page (par société ou département, puis par indicateur). Une ligne que la copie laisse telle quelle s'affiche en gris, et une nouvelle valeur qui en remplace une existante est en gras.

| Colonne | Ce qu'elle affiche |
|---|---|
| **Nom** | Nom de l'entité |
| **Type** | Société ou Département |
| **Indicateur** | Effectif, Utilisateurs IT ou Chiffre d'affaires |
| **Valeur source** | La valeur de l'année source |
| **Destination actuelle** | La valeur existante dans l'année de destination (le cas échéant) |
| **Nouvelle valeur** | La valeur qui sera écrite |
| **Statut** | « Prêt à copier », « Copié » une fois la copie faite, ou la raison pour laquelle la ligne est ignorée |

Une ligne est ignorée quand l'année source ne contient aucun indicateur pour la société ou le département (**Aucune donnée pour l'année source**), ou quand son écriture a échoué pendant la copie (**Échec de la copie des indicateurs**).

### Protection des données gelées

Vous ne pouvez pas copier de données dans une année gelée. Si l'année de destination est gelée pour les Sociétés ou Départements, une bannière d'erreur apparaît, aucun aperçu ne se calcule et **Copier les données** est désactivé. Dégelez d'abord l'année de destination avec **Geler les données de référence**.

### Export

Le bouton d'export, au bout des options, télécharge l'aperçu dans un fichier CSV ou Excel : ce que la copie ferait avec les années, les sources et les métriques à l'écran. C'est pratique pour une revue hors ligne ou un partage avec des collègues avant de valider. Une fois la copie faite, le bouton est désactivé : le tableau montre alors ce que la copie a fait, ce que l'aperçu ne décrit plus. Les fichiers que les pages de données de référence importent sont décrits dans [Fichiers CSV et Excel](csv-files.md).

### Autorisations

Les mêmes règles s'appliquent que pour le gel :

| Périmètre | Autorisation requise |
|---|---|
| Sociétés | `companies:admin` ou `budget_ops:admin` |
| Départements | `departments:admin` ou `budget_ops:admin` |

Si vous n'avez accès qu'à un seul périmètre, l'autre est grisé dans le sélecteur Sources de données.

---

## Scénarios courants

### Protéger les données de fin d'année finalisées

Votre budget 2025 est approuvé. Verrouillez-le pour que personne ne modifie accidentellement les chiffres.

1. Ouvrez **Gestion budgétaire > Paramètres > Geler les données de référence**
2. Sélectionnez l'année **2025**
3. Cochez **Sociétés** et **Départements**
4. Cliquez sur **Geler les données**, puis confirmez

Toutes les métriques des sociétés et départements pour 2025 sont maintenant en lecture seule jusqu'à ce que vous les dégeliez.

### Démarrer le budget de l'année suivante

Vous souhaitez commencer la planification 2026 en utilisant l'effectif et le chiffre d'affaires 2025 comme base.

1. Ouvrez **Gestion budgétaire > Paramètres > Copier les indicateurs annuels**
2. Définissez **Année source** sur **2025** et **Année de destination** sur **2026**
3. Sous **Sources de données**, sélectionnez **Sociétés**
4. Sous **Indicateurs de la société**, sélectionnez **Effectif** et **Chiffre d'affaires** (désélectionnez Utilisateurs IT si vous n'en avez pas besoin)
5. Examinez l'aperçu
6. Cliquez sur **Copier les données**, puis confirmez

Toutes les sociétés portent maintenant l'effectif et le chiffre d'affaires 2025 en 2026. Ajustez les valeurs individuelles selon les besoins.

### Corriger des données gelées

Vous avez gelé 2025 mais repéré une erreur dans l'effectif d'une société.

1. Ouvrez **Gestion budgétaire > Paramètres > Geler les données de référence**
2. Sélectionnez l'année **2025**, cochez **Sociétés**, et cliquez sur **Dégeler les données**
3. Modifiez l'effectif de la société dans **Données de référence > Sociétés > Détails**
4. Revenez à **Geler les données de référence** et regelez les Sociétés 2025

---

## Questions fréquentes

**Que se passe-t-il si j'essaie de modifier une année gelée ?**
L'onglet Détails pour les Sociétés ou Départements passe en lecture seule pour cette année. Vous verrez un message indiquant que les données sont gelées. Dégelez pour effectuer des modifications.

**Le gel affecte-t-il les lignes OPEX ou CAPEX ?**
Non. Le gel ne verrouille que les métriques annuelles (effectif, utilisateurs IT, chiffre d'affaires) des Sociétés et Départements. Les lignes OPEX et CAPEX ne sont pas affectées.

**Puis-je copier des données vers une année gelée ?**
Non. L'outil de copie affichera une erreur et désactivera les boutons d'action. Dégelez d'abord l'année de destination.

**Que se passe-t-il si la destination a déjà des valeurs ?**
L'opération de copie les écrase. L'aperçu et la confirmation indiquent combien de valeurs seront remplacées, et la colonne **Destination actuelle** montre chacune d'elles.

**Puis-je annuler une copie ?**
Non. Les opérations de copie ne sont pas réversibles. Si vous avez besoin d'un filet de sécurité, exportez les données de l'année de destination en CSV ou Excel avant de copier.

**Pourquoi certaines lignes sont-elles ignorées ?**
Une ligne est ignorée quand l'année source ne contient aucun indicateur pour la société ou le département, ou quand son écriture a échoué pendant la copie. Le nombre **Ignoré** liste les raisons, et la colonne **Statut** indique celle qui s'applique à chaque ligne.

**Puis-je copier uniquement certaines sociétés ou départements ?**
Non. L'outil copie toutes les entités pour les périmètres et métriques sélectionnés. Pour des mises à jour sélectives, utilisez plutôt l'export et l'import des pages Sociétés ou Départements.

**La copie crée-t-elle de nouvelles sociétés ou départements ?**
Non. Elle copie les indicateurs des sociétés et des départements qui existent déjà. Une société ou un département qui a des indicateurs dans l'année source et aucun dans l'année de destination les reçoit dans l'année de destination. Les indicateurs d'une société pour une année contiennent toujours un effectif : quand **Effectif** n'est pas sélectionné, la copie écrit quand même l'effectif de l'année source pour une telle société, et l'aperçu montre cette ligne parmi les lignes à copier. Une société ou un département sans indicateurs dans l'année source est ignoré.

**Qui peut voir le statut de gel ?**
Toute personne qui peut ouvrir cette page, c'est-à-dire les personnes ayant accès au budget qui sont administrateurs des sociétés, des départements ou de Paramètres et opérations du budget. Chaque administrateur gèle ou dégèle son propre périmètre. Le gel des colonnes budgétaires a sa propre page, que les lecteurs de Paramètres et opérations du budget ouvrent en lecture seule. Voir [Geler / dégeler les données](budget-operations.md#geler-degeler-les-donnees).

**Puis-je geler des années futures ?**
Oui. Le sélecteur d'année couvre une plage de l'année dernière à cinq ans à venir. Geler une année future est utile pour verrouiller des budgets approuvés avant le début de l'exercice.

---

## Conseils

- **Toujours lire l'aperçu** : vérifiez les lignes **À remplacer** avant de valider pour éviter les écrasements accidentels
- **Gelez après approbation** : verrouillez les données dès que les budgets sont signés pour éviter la dérive
- **Dégelez temporairement** : faites votre correction, puis regelez immédiatement
- **Copiez tôt** : commencez le prochain cycle de planification en copiant les métriques de l'année en cours vers l'avant, puis ajustez pour les changements attendus
- **Vérifiez vos autorisations** : si un périmètre est grisé, demandez à un administrateur de vous accorder le bon niveau d'accès
