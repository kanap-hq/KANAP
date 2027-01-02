# Projets du portefeuille

Les Projets du portefeuille sont les espaces de travail d'exécution pour les initiatives approuvées. C'est là que la livraison est planifiée, l'avancement est suivi, la charge est mesurée, les tâches sont coordonnées et les connaissances spécifiques au projet sont reliées au reste de Kadratis.

Les projets proviennent généralement de demandes approuvées, mais ils peuvent également être créés directement comme projets **Fast-track** ou **Legacy** lorsque l'étape de demande ne fait pas partie du processus.

Pour le séquencement à l'échelle du portefeuille et le travail de feuille de route, utilisez la [Planification du portefeuille](portfolio-planning.md). La zone Projets sert à exécuter le travail une fois qu'un projet existe.

## Où la trouver

- Module : **Portefeuille**
- Chemin : **Portefeuille > Projets**

## Autorisations

- `portfolio_projects:reader` : ouvrir la liste et consulter les espaces de travail des projets
- `portfolio_projects:contributor` : mettre à jour le document **Objectif** managé, changer les dates prévues, saisir du temps sur le projet (saisies de gestion de projet et saisies sur les tâches du projet), et maintenir les enregistrements liés, les liens et les fichiers de l'onglet **Relations** (les dépendances demandent `portfolio_projects:member`)
- `portfolio_projects:member` : créer des projets et gérer les données du projet, statut, équipe, relations, planning, charge, tâches, évaluation, commentaires et décisions
- `portfolio_projects:admin` : inclut les capacités du niveau membre et peut également importer et exporter, enregistrer les remplacements de priorité et maintenir les saisies de temps de gestion de projet d'autres utilisateurs
- `portfolio_costs:reader` : voir l'onglet [Coûts](#costs) des projets que vous pouvez ouvrir
- `portfolio_costs:member` : fixer la part des lignes budgétaires, les membres qu'elles couvrent et les coûts saisis dans l'onglet **Coûts**, et figer le budget d'un projet déjà lancé. Y lier et délier une ligne budgétaire demande aussi `budget:reader`
- `portfolio_costs:admin` : figer aussi de nouveau le budget d'un projet
- La consultation des connaissances nécessite également un accès Connaissances
- Créer ou lier des connaissances autonomes nécessite également un rôle de création de connaissances

Si Projets n'apparaît pas dans la navigation, demandez l'accès à un administrateur.

## Travailler avec la liste

La liste des projets est conçue pour répondre rapidement à deux questions : « de quoi devrais-je me soucier ? » et « qu'est-ce qui bouge ? »

**Sélecteur de périmètre**

- **Mes projets** affiche les projets où vous êtes explicitement impliqué comme sponsor, responsable ou contributeur
- **Projets de mon équipe** étend cette vue aux projets impliquant des membres de votre équipe portefeuille
- **Tous les projets** supprime le filtre d'implication
- Si vous n'êtes pas assigné à une équipe portefeuille, le périmètre équipe est indisponible
- La liste s'ouvre sur **Tous les projets**. Votre préférence de périmètre est mémorisée, donc la liste revient comme vous l'avez laissée

**Colonnes par défaut**

| Colonne | Ce qu'elle affiche |
|---------|--------------------|
| **#** | Numéro de référence (ex. : PRJ-42). Cliquez pour ouvrir l'espace de travail |
| **Nom du projet** | Le nom du projet |
| **Priorité** | Score de priorité calculé |
| **Statut** | État d'exécution actuel avec un point coloré |
| **Origine** | Demande, Fast-track ou Legacy |
| **Avancement** | Progression d'exécution sous forme de barre |
| **Source** | Classification source du portefeuille |
| **Catégorie** | Catégorie du portefeuille |
| **Filière** | Filière du portefeuille |
| **Société** | Classification société |
| **Début** | Date de début planifiée |
| **Fin** | Date de fin planifiée. Elle ne peut pas précéder le début, pour le projet comme pour chacune de ses phases |
| **Créé** | Date de création |

**Colonnes supplémentaires** (masquées par défaut) :

- **Dernière modification** : Quand le projet a été mis à jour pour la dernière fois

**Comportement par défaut**

- Les projets sont triés par score de priorité sauf si vous changez le tri
- Les projets au statut **Terminé** sont masqués par défaut
- La recherche fonctionne sur le contenu textuel
- Les filtres sur statut, origine, source, catégorie, filière et société sont disponibles directement dans la grille

**Administration en masse**

- **Nouveau projet** est disponible avec `portfolio_projects:member`
- **Importer** et **Exporter** sont disponibles pour les administrateurs

Ouvrir un projet depuis la liste préserve le contexte de liste actuel. L'espace de travail du projet utilise le même contexte pour la navigation **Précédent** et **Suivant**, vous pouvez donc parcourir un ensemble filtré sans perdre votre place.

## Créer un projet { #creating-a-project }

La création directe de projet est destinée au travail qui doit entrer en exécution sans enregistrement de demande séparé.

1. Cliquez sur **Nouveau projet**. La page du projet s'ouvre sur **Synthèse** avec un titre vide dans l'en-tête. Le reste de la page est grisé.
2. Saisissez le nom du projet.
3. Appuyez sur Entrée ou Tab, ou cliquez sur **Créer**. Kadratis crée le projet aussitôt, avec l'origine **Fast-track**. Sa référence (`PRJ-12`) apparaît et tous les onglets s'ouvrent.

Complétez ensuite le panneau Propriétés et l'**Objectif**. Le nom se modifie uniquement dans l'en-tête. Appuyer sur Échap dans le titre, cliquer sur **Annuler** ou quitter la page ne crée rien, même avec un nom saisi.

Un projet créé ainsi peut passer de **Fast-track** à **Historique** et inversement dans le panneau Propriétés. Un projet converti depuis une demande garde l'origine **Demande** et son lien source.

Utilisez **Fast-track** pour le travail qui est réellement introduit directement en livraison. Utilisez **Historique** pour le travail qui existe déjà en dehors de l'historique d'intake normal. Cette distinction affecte le reporting et rend l'analyse de portefeuille ultérieure beaucoup moins déroutante.

### Créer ou annuler { #cancelling-a-creation }

Tant que le projet est en cours de création, son en-tête affiche **Créer** et **Annuler**. Ils restent jusqu'à ce que vous quittiez le projet. **Ctrl+S** agit comme le bouton affiché.

- **Créer** fait comme Entrée : il crée le projet et le laisse ouvert, avec sa référence. Avec un titre vide, le titre en demande un
- Une fois le projet créé, **Créer** devient **Terminé**. **Terminé** enregistre ce que vous êtes en train de saisir et vous ramène à votre point de départ : la liste ou l'écran précédent
- **Annuler** ferme sans rien conserver. Sur un projet déjà créé, il le supprime. Si vous avez saisi plus que le nom, une confirmation liste ce qui sera supprimé. Vous pouvez annuler votre propre création sans aucun droit de suppression
- Dès qu'une autre personne y a apporté une modification ou un commentaire, ou qu'une autre fiche y est liée, **Annuler** est refusé : passez plutôt son statut à **Annulé**

**Annuler** est le seul moyen de supprimer un projet. Une fois que vous quittez le projet, il reste : passez son statut à **Annulé** s'il ne se fait pas. Un projet lié à une demande ne peut pas être supprimé. La référence d'un projet annulé n'est pas réutilisée.

## Modèle mental de l'espace de travail

L'espace de travail du projet a deux couches :

- La **zone de contenu principale** pour les onglets opérationnels : **Synthèse**, **Tâches**, **Chronologie**, **Charge**, **Coûts** (avec le droit Coûts du portefeuille), **Évaluation**, **Relations**, **Connaissances** et **Historique** (les modifications du projet, voir [Historique des fiches](record-history.md))
- Un panneau Propriétés persistant sur le bord droit pour les propriétés principales, l'assignation d'équipe et les demandes sources

Ouvrez ou fermez le panneau Propriétés à l'aide de l'onglet vertical sur le bord droit.

Pour les projets existants, le panneau Propriétés enregistre les modifications immédiatement. Le contenu de l'onglet principal suit le flux habituel **Enregistrer** / **Réinitialiser** lorsque cet onglet contient des modifications en brouillon. Si vous changez d'onglet ou passez au projet précédent ou suivant avec des modifications non enregistrées dans l'espace de travail, Kadratis demande s'il faut enregistrer d'abord.

## En-tête et métadonnées

L'en-tête de l'espace de travail est une bande de contrôle, pas de la décoration.

- Une pastille de référence **PRJ-...** copiable
- Le titre du projet (cliquez pour modifier lorsque vous avez les droits manage)
- Une rangée de métadonnées compacte : **Statut**, **Score**, **Avancement**, **Responsable IT**, **Fin planifiée** et **Origine** (ou la référence de la demande source pour les projets d'origine demande)
- **Précédent** et **Suivant** parcourent l'ensemble de résultats de la liste actuelle, pas tous les projets du système
- L'icône de la feuille de route ouvre **Planification** avec ce projet sélectionné sur la feuille de route et son panneau « Pourquoi cette date » ouvert. Elle apparaît quand vous pouvez consulter la planification et les projets, pour un projet qui n'est ni terminé ni annulé
- **Partager** envoie l'URL du projet courant par e-mail avec un message optionnel
- **Créer** (puis **Terminé**) et **Annuler**, tant que le projet est en cours de création. Voir [Créer ou annuler](#cancelling-a-creation)

Envoyer un lien n'accorde pas l'accès. Cela ne fait que partager l'emplacement. Les autorisations restent exactement comme elles étaient avant l'envoi de l'e-mail.

Changer le statut depuis la bande de métadonnées ouvre une boîte de dialogue de changement de statut afin que la transition puisse être enregistrée correctement. C'est là que vous pouvez consigner le changement comme une décision formelle, capturer le contexte et stocker la justification avec la transition au lieu de la laisser disparaître dans la mémoire de couloir.

Le workflow est intentionnellement contrôlé :

- **Liste d'attente** peut passer à **Planifié**, **Suspendu** ou **Annulé**
- **Planifié** peut passer à **En cours**, **Suspendu** ou **Annulé**
- **En cours** peut passer à **En test**, **Terminé**, **Suspendu** ou **Annulé**
- **En test** peut revenir à **En cours**, ou avancer à **Terminé**, **Suspendu** ou **Annulé**
- **Suspendu** peut revenir à **Liste d'attente**, **Planifié** ou **En cours**, ou être **Annulé**
- **Terminé** et **Annulé** sont des états terminaux

## Panneau Propriétés

Traitez le panneau Propriétés comme la carte d'identité persistante du projet. Il est regroupé en trois sections.

### Propriétés principales

- Statut
- Origine : **Fast-track** ou **Historique** pour un projet créé directement. Un projet converti depuis une demande garde l'origine **Demande**
- Source, Catégorie, Filière
- Société, Département

Ces champs pilotent le reporting, le filtrage et le contexte par défaut du portefeuille. Les choix de classification sont particulièrement importants car ils affectent où le projet apparaît dans l'analyse multi-portefeuille.

Les dates du projet se trouvent dans l'onglet [Chronologie](#timeline), et son **Travail en équipe** dans l'onglet [Charge](#effort).

Une filière appartient à sa catégorie et un département à sa société, sur cette page, dans les imports et avec Kad : une filière indiquée seule apporte sa catégorie, et une filière d'une autre catégorie est refusée, comme un département d'une autre société. Changer seulement la catégorie vide une filière d'une autre catégorie, et changer seulement la société vide un département d'une autre société.

### Équipe

L'assignation d'équipe vit dans le panneau afin de rester disponible pendant que vous travaillez sur le planning, la charge ou les tâches.

- **Sponsor métier** / **Sponsor IT** capturent la responsabilité exécutive
- **Responsable métier** / **Responsable IT** identifient le leadership au quotidien
- **Contributeurs métier** / **Contributeurs IT** définissent l'équipe de travail élargie

Ces assignations font plus que remplir des cases :

- elles déterminent ce qui apparaît dans **Mes projets** et **Projets de mon équipe**
- elles alimentent le contexte du projet dans la synthèse et le reporting
- elles définissent qui est disponible pour la ventilation des charges dans l'onglet **Charge**

Si les responsables et contributeurs sont incorrects, votre planification de charge le sera aussi.

### Demandes sources

Une liste en lecture seule des enregistrements de demande qui ont produit le projet. Cliquez sur une entrée pour naviguer vers l'espace de travail de la demande source.

Les mêmes demandes figurent aussi dans l'onglet **Relations**, avec les dépendances, les lignes budgétaires, applications, actifs, technologies et processus métier liés, et les liens et fichiers du projet.

## Synthèse

L'onglet **Synthèse** est le cockpit du projet. Il est destiné à répondre à l'état actuel du projet en un seul coup d'œil, pas à dupliquer chaque champ du panneau Propriétés.

### Objectif

La section **Objectif** est un document projet managé, pas un champ de note jetable.

- utilisez-le pour le brief narratif du projet : intention, résultat attendu, frontières du périmètre, et tout cadrage qui doit voyager avec le projet
- les modifications de l'Objectif suivent le flux **Enregistrer** / **Réinitialiser** de l'espace de travail
- les contributeurs peuvent mettre à jour l'Objectif même lorsqu'ils ne peuvent pas gérer le reste du projet

Cette séparation est délibérée. Elle permet à la responsabilité narrative d'être plus large que l'administration structurelle du projet.

L'éditeur d'Objectif inclut l'import et l'export de documents :

- **Importer** accepte un fichier `.docx` et le convertit au format markdown interne. Si l'Objectif a déjà du contenu, Kadratis demande confirmation avant de le remplacer.
- **Exporter** vous permet de télécharger l'Objectif courant en PDF, DOCX ou ODT.

Ces outils sont utiles lorsqu'un brief de projet provient de Word ou que les parties prenantes ont besoin d'une copie formatée en dehors de Kadratis.

Le document Objectif managé est différent de l'onglet **Connaissances** :

- **Objectif** est le brief intégré, possédé par le projet
- **Connaissances** sert pour les documents autonomes qui peuvent avoir besoin de leur propre cycle de vie, réutilisation ou relations

### Activité

Sous Objectif, l'onglet Synthèse inclut le flux d'activité du projet : les commentaires pour la discussion, les notes contextuelles et les décisions formelles.

Les modifications du projet sont dans l'onglet **Historique** : changements de statut, modifications de champs, changements d'équipe et de relations, modifications du document Objectif, et l'entrée de création (qui a créé le projet et quand).

Les utilisateurs disposant de `portfolio_projects:member` peuvent ajouter et modifier les commentaires de projet. Les commentaires peuvent également être enregistrés comme décisions formelles, avec un résultat et un changement de statut optionnel. Utilisez cela lorsque la discussion elle-même change le cours du projet.

Des images peuvent être incluses dans les commentaires d'activité lorsque l'évidence visuelle est utile : esquisses d'architecture, captures d'écran ou preuves de revue.

Utilisez l'onglet **Historique** quand vous avez besoin de savoir ce qui a changé. Utilisez les commentaires quand vous avez besoin de savoir pourquoi.

## Tâches

L'onglet **Tâches** est la file d'exécution du projet. Le badge de l'onglet affiche le nombre de tâches du projet.

- les tâches créées ici sont liées automatiquement au projet
- **Ajouter une tâche** est proposé aux personnes qui créent des tâches (`tasks:member`) et contribuent au projet (`portfolio_projects:contributor`). Un Contributeur métier ne contribue qu'aux projets auxquels il participe.
- les tâches peuvent également être créées depuis une phase du planning, ce qui les lie à la fois au projet et à la phase sélectionnée
- les filtres **Statut** et **Phase** acceptent chacun une ou plusieurs valeurs ; **Actifs (non terminés)**, en tête de la liste des statuts, coche d'un coup les quatre statuts non terminés
- l'onglet s'ouvre sur tous les statuts et toutes les phases

Cet onglet sert à gérer les tâches liées au projet en contexte, pas à remplacer l'espace de travail complet des tâches. Ouvrir une tâche vous emmène vers son propre espace de travail, où le détail spécifique à la tâche et l'enregistrement du temps continuent.

D'un point de vue projet, la conséquence importante est celle-ci : le statut des tâches et le temps des tâches ne sont pas isolés. Ils alimentent en retour Synthèse et Charge, donc des tâches négligées rendent l'image globale du projet moins fiable.

## Chronologie { #timeline }

L'onglet **Chronologie** est l'endroit où la structure de livraison devient explicite.

### Planning

Le haut de l'onglet trace les dates du projet sur une ligne, à l'échelle des mois qu'elles couvrent. Une légende en dessous nomme chaque marque.

- La barre montre le projet tel qu'il se présente. Avant son lancement, elle va du début prévu à la fin prévue. Une fois le projet lancé, sa partie vécue est foncée : du début réel à aujourd'hui, ou à la fin réelle quand le projet est terminé. La partie à venir garde la couleur du prévu, jusqu'à la fin prévue.
- Après l'**Échéance**, la barre est hachurée et le losange de l'échéance est plein. Survolez le losange pour voir quelle date la frise compare à l’échéance. La feuille de route utilise la fin qu’elle calcule, qui peut différer de la fin prévue.
- Un trait fin sous la barre montre les dates prévues au lancement (voir plus bas).
- Un crochet marque la date **Pas avant**, et un trait vertical marque aujourd'hui.

Une date non renseignée ne trace rien. Pointez une marque pour lire ses dates.

Sous la ligne, modifiez **Début prévu**, **Fin prévue**, **Pas avant** et **Échéance**. **Pas avant** est le premier jour où le projet peut commencer. **Échéance** est la date à laquelle il doit être terminé. Une date « Pas avant » postérieure à l'échéance est refusée. Ces champs demandent `portfolio_projects:member` ; les autres personnes les lisent.

### Dates réelles et de lancement

Le bas de l'onglet affiche ces lignes :

- **Réel** : dates capturées par les événements d'exécution (quand le projet est passé à En cours et quand il a atteint Terminé). Lecture seule dans l'espace de travail.
- **Prévu au lancement** : les dates prévues telles qu'elles étaient au passage du projet à **En cours**, avec le jour de ce passage. La colonne **Écart sur la fin** compare la fin prévue avec celle-ci, sous la forme `Nj de retard` ou `Nj d'avance`.
- **Feuille de route** : le début et la fin que la feuille de route calcule aujourd'hui pour le projet, et dans **Écart sur la fin** sa fin par rapport à la fin prévue. Elle apparaît quand vous pouvez consulter la planification et les projets et que la feuille de route calcule le projet. Le libellé ouvre la feuille de route avec le projet sélectionné.

La validation de la feuille de route laisse les phases et les jalons en place. Un avertissement à côté du nom signale une date antérieure au début prévu du projet ou postérieure à sa fin prévue. Un jalon sans date cible reprend la fin de la phase liée.

### Phases

Les projets peuvent démarrer avec un modèle de phases ou un plan de phases entièrement personnalisé.

- si aucune phase n'existe encore, choisissez un modèle et cliquez sur **Appliquer le modèle** pour créer la structure initiale
- une fois les phases créées, elles peuvent être réordonnées (faites glisser la poignée), renommées, datées et leur statut géré
- chaque ligne de phase inclut une case à cocher de jalon ; la cocher crée un jalon de complétion de phase pour cette phase
- chaque phase a un raccourci pour créer une tâche déjà liée à cette phase et au projet
- **Ajouter une phase** ajoute une nouvelle phase vide
- **Remplacer par un modèle** reconstruit la structure de phases à partir d'un modèle. Utilisez-le seulement quand vous voulez vraiment dire « repartir de zéro sur le modèle de phases »

Le modèle de phases affecte plus que le planning :

- la phase active réapparaît dans Synthèse et la barre de métadonnées
- les tâches liées à une phase héritent immédiatement du contexte de livraison
- les jalons de phase fournissent des marqueurs de complétion sans créer un schéma de suivi séparé

### Jalons

Les jalons autonomes vivent dans leur propre section sous les phases. Utilisez **+ Ajouter un jalon** pour les créer. Chaque jalon a un nom, une date cible, un statut et (lorsque déclenché depuis une phase) un lien vers la phase qu'il représente.

Les jalons de complétion de phase suivent la phase à laquelle ils sont attachés. Les jalons autonomes servent pour les points de contrôle qui doivent exister en dehors de la structure des phases.

### Vues Tableau et Gantt

Au-dessus de la liste des phases, basculez entre les vues **Tableau** et **Gantt** :

- utilisez la vue **Tableau** quand vous façonnez la structure
- utilisez la vue **Gantt** quand vous avez besoin de voir le chevauchement, le séquencement et l'étalement des dates

Seules les phases avec des dates de début et fin utilisables apparaissent de manière significative sur le Gantt. Si les dates sont vagues, le diagramme sera tout aussi vague. En vue Gantt, vous pouvez faire glisser les barres de phase pour ajuster les dates de début/fin (avec l'autorisation manage).

## Charge { #effort }

L'onglet **Charge** combine la progression, la planification de la charge et la consommation réelle de temps. Cette combinaison est importante car un projet qui rapporte 80 % d'avancement avec 20 % de la charge consommée n'est pas nécessairement efficace ; il peut simplement être mal estimé.

### Avancement et charge

- **Avancement** est le signal global de complétion du projet
- **Consommation de charge** compare la charge réelle avec la charge planifiée

Gardez ces deux nombres alignés avec la réalité. Si l'avancement progresse sans charge correspondante, ou si la charge s'accumule sans mouvement de livraison, le décalage vous dit généralement quelque chose d'important sur le périmètre, l'estimation ou la discipline de reporting.

### Charge estimée et ventilations

L'onglet **Charge** sépare la charge estimée en :

- **Charge IT**
- **Charge métier**

Chaque côté peut être ventilé entre le responsable concerné et les contributeurs. Les ventilations dépendent de l'équipe configurée dans le panneau Propriétés, donc les changements d'équipe ont également des conséquences sur la planification ici.

**Travail en équipe**, au-dessus de la ventilation, dit comment les contributeurs se partagent le travail : avec **Ensemble**, le choix par défaut d'un nouveau projet, ils y travaillent en même temps ; avec **Chacun pour soi**, chacun travaille sa part quand il est disponible. La feuille de route suit ce choix (voir [Planification du portefeuille](portfolio-planning.md#teamwork)). Il demande `portfolio_projects:member`.

### Charge réelle et journal de temps

La charge réelle est calculée à partir de deux sources :

- **Gestion de projet** : temps enregistré directement sur le projet
- **Temps des tâches** : temps enregistré depuis les tâches du projet

Le journal de temps fusionne les deux en une seule vue et identifie la source de chaque entrée. C'est intentionnel : la charge du projet doit être comprise comme l'empreinte complète de livraison, pas comme un combat entre « travail projet » et « travail tâche ».

Conséquences importantes :

- le temps des tâches contribue automatiquement à la charge réelle du projet
- le temps des tâches est visible ici mais doit être corrigé dans l'espace de travail des tâches
- les entrées de gestion de projet sont maintenues depuis l'onglet Charge
- les contributeurs peuvent maintenir leurs propres entrées de gestion de projet
- les administrateurs peuvent maintenir les entrées de gestion de projet pour tous les utilisateurs

### Charge de référence

Lorsque le projet passe à **En cours**, Kadratis capture les valeurs de charge de référence. Les changements ultérieurs sont affichés comme variance par rapport à cette référence, ce qui est utile pour distinguer les mises à jour normales de livraison du glissement silencieux du périmètre.

## Coûts { #costs }

L'onglet **Coûts** montre ce que coûte le projet, dans la devise de reporting. Il s'affiche pour les personnes qui ont le droit **Coûts du portefeuille** (voir [Rôles](roles.md)). Le coût a trois sources : le temps de l'équipe, les lignes budgétaires liées au projet et les coûts saisis à la main. Trois montants, par exercice :

- **Estimation** : la charge estimée au coût journalier de chaque personne, plus la part des lignes budgétaires et les coûts saisis
- **Réalisé** : le temps saisi sur le projet et ses tâches, multiplié par le coût journalier de la personne qui l'a saisi. Huit heures comptent pour un jour. Les achats ne sont pas suivis : les lignes budgétaires et les coûts saisis n'ajoutent rien ici
- **Coût final prévu** : le coût du temps une fois le travail fait, plus la part des lignes budgétaires et les coûts saisis. Le temps saisi consomme d'abord l'estimation : le coût final prévu du temps d'une personne ne dépasse son estimation que quand son temps saisi la dépasse

Le [budget et l’écart](#cost-budget) en haut de page portent sur tout le projet. Choisissez un exercice pour filtrer le tableau. **Tout le projet** réunit les exercices.

Les montants sont calculés à chaque ouverture de l'onglet. Changez un coût journalier ou révisez une ligne budgétaire, et les montants suivent, années passées comprises.

### Le budget et l'écart { #cost-budget }

Le budget est figé au premier passage du projet à **En cours**, en même temps que la charge de référence. Il garde l'estimation de ce jour-là : le temps, les lignes budgétaires avec leur part et les coûts saisis. Un nouveau coût journalier ou une ligne révisée font ensuite bouger le coût final prévu, et le budget reste. L'icône d'information à côté du budget donne la date, qui l'a figé et comment :


- **Figé au premier passage En cours** : par le changement de statut
- **Figé à la main** : un projet déjà lancé n'avait pas de budget
- **Figé de nouveau** : un administrateur des coûts l'a remplacé

Un projet sans budget le fige à son prochain passage à **En cours**, quel que soit son statut d'avant. Un projet qui a un budget le garde à chaque changement de statut suivant. Si vous avez accès aux coûts, la confirmation indique quand l’estimation actuelle deviendra le budget et signale les jours estimés qui compteront pour zéro.

Dans la vue détaillée, dépliez **Jours non valorisés** pour en connaître les raisons et accéder, selon vos droits, à la fiche concernée ou à la répartition de la charge. Si votre périmètre ne contient aucune ligne budgétaire active, vous pouvez en créer une dans un nouvel onglet si vos droits le permettent. Elle est liée au projet.

Tant que le budget n'est pas figé, le bandeau montre l'estimation du jour suivie de **(non figé)**, et aucun écart. L'icône d'information à côté dit pourquoi : le projet n'est pas encore passé **En cours**, il était déjà lancé avant que le budget puisse être figé (par exemple un projet importé en cours), ou il s'est terminé sans budget. Avec le niveau **Membre** sur Coûts du portefeuille, **Figer le budget** fige l'estimation du jour. Rien n'est perdu, donc aucune confirmation n'est demandée. Le bouton s'affiche sur un projet en cours, en test ou suspendu.

Avec le niveau **Administrateur**, la flèche à côté du budget le fige de nouveau, après une courte confirmation, sur les mêmes statuts. Le nouveau budget remplace l'ancien, qui reste dans l'**Historique**. Les dates et la charge de référence ne changent pas.

Une icône d'avertissement à côté du budget signale qu'il n'a pas pu tout compter le jour où il a été figé : une ligne budgétaire sans taux de change, ou des jours estimés sans coût journalier, ont compté pour 0. Son infobulle dit lequel. Figez de nouveau le budget une fois le taux ou le coût journalier renseigné.

**Écart au budget** compare le coût final prévu au budget figé. Sélectionnez le montant pour voir les causes. Chaque ligne compare un coût à son budget initial.

- une ligne budgétaire, par sa référence et son nom
- un coût saisi, par son libellé
- le temps d'un type de contrat, ou de chaque personne à partir du niveau **Lecteur détaillé**. Le niveau **Lecteur** ne voit jamais une personne
- les lignes hors de votre accès, réunies dans une seule cause avec leur nombre
- une personne supprimée depuis s'affiche **Personne supprimée**

Une cause marquée **nouveau** n'était pas dans le budget ; une cause marquée **retiré** n'est plus dans le coût. Les causes s'additionnent pour donner l'écart. La liste donne chacune avec son budget, son coût final prévu et son montant signé, la plus grande d'abord.

**Autres écarts** regroupe les hausses et les baisses inférieures à 0,1 % du budget figé de chaque poste. Les nouveaux postes et ceux dont le budget est nul restent distincts. Dépliez le groupe pour remplacer la somme par le détail des montants.

Le budget garde la devise de reporting du jour où il a été figé. Si votre organisation change ensuite de devise de reporting, le budget s'affiche dans sa propre devise et un avertissement remplace l'écart : deux devises ne sont jamais comparées. Figez de nouveau le budget pour comparer dans la nouvelle devise.

Une demande n'a pas de budget : son onglet **Coûts** montre seulement l'estimation.

### La synthèse

**Équipe** regroupe les coûts par type de contrat pour les lecteurs. À partir du niveau Lecteur détaillé, chaque personne a sa ligne. Dépliez son nom pour voir les jours prévus et saisis, le tarif journalier et le solde de chaque contrat individuel après déduction du temps.

**Autres dépenses** réunit les coûts saisis et les lignes budgétaires sans rattachement individuel visible. Le solde d’un contrat partagé entre plusieurs personnes compte une seule fois. Les lignes hors de votre accès apparaissent sous un montant global.

Le coût journalier d'une personne est celui de son profil de contributeur, sinon celui de son type de contrat (voir [Paramètres du portefeuille](portfolio-settings.md#daily-cost)). Pour le temps saisi d'un membre couvert, le prix de la ligne choisie dans sa liste **Tarif** passe en premier (voir [Membres couverts par une ligne](#membres-couverts-par-une-ligne)). L'estimation est répartie à parts égales sur les dates prévues, du début prévu à la fin prévue. Ce qui reste de l'estimation une fois le temps saisi compté est réparti d'aujourd'hui (ou du début prévu, s'il est plus tard) à la fin prévue.

### Lignes budgétaires

Dans **Source**, sélectionnez une référence pour voir par exercice la part du projet, le temps déduit et le montant retenu. La déduction peut couvrir du temps sur un autre exercice. Si vous avez accès au budget, vous voyez aussi le fournisseur et pouvez ouvrir la ligne budgétaire.

La colonne lue se choisit dans [Colonnes budgétaires](budget-operations.md#colonnes-budgetaires). Par défaut, c'est la colonne par défaut du budget, et elle suit cette colonne quand elle change. Les montants sont dans la devise de reporting. Une icône d'avertissement signale une année sans taux de change pour la devise de la ligne : ce montant n'est pas compté.

Une ligne compte en entier tant qu'aucune part n'est saisie, et les années d'avant la première part restent entières. La part se saisit par année, en pourcentage ou en montant, et les deux s'affichent ensemble : saisir l'un calcule l'autre. La dernière valeur saisie est celle qui est retenue :

- **Un pourcentage** suit la ligne : révisez la ligne, et le coût du projet change avec elle. Il vaut aussi pour les années suivantes qui n'ont pas leur propre part
- **Un montant** reste fixe, quoi qu'il arrive à la ligne. Il ne change que son année : les années suivantes gardent le pourcentage qu'elles avaient

Une année sans part reprend le dernier pourcentage saisi pour une année antérieure. Par exemple, avec 5 % pour 2026 et rien pour 2027, le projet compte aussi 5 % de la ligne en 2027. La fenêtre de la part affiche ce pourcentage en gris, et l'icône d'information à côté de l'année dit de quelle année il vient. Si vous saisissez ensuite un montant pour 2026 ou pour 2027, les autres années gardent leurs 5 %.

Videz le champ pour reprendre ce pourcentage antérieur. Pour compter la ligne entière à partir d'une année, saisissez 100 %. Une année où la ligne n'a pas de montant compte zéro, même avec une part en montant.

Une ligne qui nomme le projet dans le fichier budgétaire compte en entier. Une icône d'information le dit, et sa part ne peut pas être changée ici : modifiez plutôt le fichier budgétaire.

Avec le niveau **Membre** sur Coûts du portefeuille et une lecture du budget, **Lier une ligne budgétaire** ajoute une ligne que vous pouvez lire dans le budget, et la croix d'une ligne du tableau la retire. C'est le même lien que dans l'onglet **Relations**, qui affiche le changement aussitôt.

### Membres couverts par une ligne

Un prestataire externe est souvent payé par une ligne budgétaire, tout en saisissant du temps sur le projet. Pour ne pas compter cette personne deux fois, cochez les personnes qu'une ligne couvre dans la fenêtre de la part. La fenêtre liste chaque personne de l'équipe du projet (les responsables et les membres de l'équipe), avec son type de contrat.

Pour une personne couverte :

- quand elle a un coût journalier pour l'exercice, son temps est valorisé sur sa propre ligne de temps comme pour tout le monde (estimation, réalisé et coût final prévu), et la ligne budgétaire ne compte que le reste de sa part : sa part moins l'estimation de la personne, jamais en dessous de zéro. Ce qu'un exercice de la ligne ne peut pas déduire est déduit de ses autres exercices, le plus proche d'abord. Le tableau **Lignes budgétaires** montre toujours la part entière
- sans coût journalier pour l'exercice, son estimation et son reste à faire n'ajoutent rien : la ligne compte à leur place, et son temps saisi reste dans le réalisé
- quand plusieurs lignes couvrent la même personne, son temps n'est déduit que d'une seule : la ligne de son tarif choisi, sinon la première ligne liée

Dans la fenêtre de la part, chaque membre couvert reçoit aussi une liste **Tarif**. Gardez le coût de son profil de contributeur, ou choisissez une ligne en quantité et prix de la ligne budgétaire au prix par jour (voir [Quantité et prix](budget-lines.md#quantite-et-prix)). Son temps saisi est alors valorisé au prix de cette ligne, pour chaque exercice. Si cette ligne est introuvable sur un exercice, son temps prend son propre coût journalier, puis celui de son type de contrat, et l’avertissement près de son nom indique le tarif appliqué même si l’exercice ne contient que des jours prévus. Un membre n'a qu'un tarif choisi par projet : une autre ligne liée ne peut pas lui en donner un second. Si la ligne est trouvée mais que sa devise n'a pas de taux de change pour l'exercice, son temps n'est pas valorisé.

Si une personne quitte l’équipe, son propre tarif journalier s’applique à nouveau.

### Comparer les jours financés à la charge

Dans **Source**, ouvrez la ligne budgétaire d’une personne. Pour chaque exercice, les deux écarts comparent les jours prévus et réalisés aux jours budgétés pour ce projet. Une valeur positive indique un dépassement. Dépliez **Détail des montants** pour voir ce que la ligne ajoute au coût du projet une fois le temps de la personne compté.

- **Ajuster la charge** reprend les jours financés sur tout le projet. Si la couverture est partielle, indiquez le total de la personne, interventions hors période comprises. Vérifiez sa charge et le total de l’équipe avant de confirmer. L’équipe passe en répartition manuelle. Les autres personnes conservent leurs jours. La feuille de route reprend la nouvelle charge au prochain calcul.
- **Ajuster le budget** modifie la part du projet pour un seul exercice. Choisissez l’année et les jours prévus ou réalisés. Vérifiez le montant avant de confirmer. Le tarif journalier doit être connu et le solde disponible suffisant. Le contrat, les autres projets et les temps saisis restent inchangés.

La comparaison nécessite un accès au projet, au détail des coûts et au budget. Chaque action nécessite le droit de modifier la charge ou les coûts correspondants.

### Coûts saisis

Utilisez **Ajouter** pour lier une ligne budgétaire ou saisir un coût. Un coût saisi sert à ce qui n'est ni du temps ni une ligne budgétaire, par exemple une formation payée par un autre service. Il a un libellé, une valeur de la dimension **Nature de coût** (quand votre organisation l'a) et un montant par exercice. La fenêtre propose les années du projet ; un bouton au nom de l'année suivante, par exemple **Ajouter 2028**, ajoute une année de plus. Un montant vide laisse son année de côté.

### Qui voit et modifie quoi

- **Lecteur** : la synthèse, les lignes budgétaires avec leur part, les coûts saisis et les totaux. Aucune personne, aucun coût journalier
- **Lecteur détaillé** : en plus, les personnes, leurs coûts journaliers et les membres que couvre chaque ligne
- **Membre** : modifie en plus les parts, les membres couverts et les coûts saisis, et fige le budget d'un projet déjà lancé. Lier et délier une ligne demande aussi une lecture du budget, et seules les lignes que vous pouvez lire sont proposées
- **Administrateur** : fige en plus de nouveau le budget et fixe les coûts journaliers (voir [Paramètres du portefeuille](portfolio-settings.md#daily-cost))

Vous n'avez besoin d'aucun droit sur le budget pour lire les lignes avec leur part : l'onglet **Coûts** les nomme pour chaque lecteur des coûts. Avec un accès aux données limité, les lignes hors de votre accès restent sur leur propre ligne du tableau, et le total reste complet. Le budget contient toutes les lignes, même quand une personne à l'accès aux données limité fait passer le projet à **En cours**, et chaque lecteur le voit masqué de la même façon.

Les changements de parts, de membres couverts et de coûts saisis s'affichent dans l'onglet **Historique**, pour les personnes qui ont le niveau correspondant. Chaque budget figé s'y affiche aussi, avec la façon dont il a été figé et son total. Quand une demande devient un projet, ses liens avec leurs parts et ses coûts saisis passent dans le projet. Seuls les liens que la personne qui convertit peut lire sont repris.

Kad, l'assistant, lit ces coûts tels que l'onglet vous les montre, et avec le niveau **Membre** il fixe une part ou ajoute un coût saisi après votre approbation (voir [Kad](ai-assistant.md#tool-calls)).

## Évaluation

L'onglet **Évaluation** garde la livraison liée à la priorisation.

- pour les projets d'origine demande, la demande source reste visible comme référence d'évaluation
- pour les projets fast-track et legacy, l'évaluation est maintenue directement sur le projet
- les utilisateurs disposant de `portfolio_projects:member` peuvent revoir ou mettre à jour l'évaluation ; l'enregistrement d'un remplacement de priorité nécessite `portfolio_projects:admin`

Le score de priorité résultant compte au-delà de cet onglet :

- il apparaît dans l'en-tête du projet
- il est visible dans la liste
- il affecte le rang des projets lorsque la liste est triée par priorité

Si l'évaluation s'éloigne de la réalité de livraison, les discussions de portefeuille deviennent plus difficiles qu'elles ne devraient l'être.

## Relations

L'onglet **Relations** rassemble les liens qui expliquent comment le projet s'intègre au reste du portefeuille : d'abord les dépendances, puis un tableau par type d'enregistrement lié, puis les liens et fichiers. Le badge de l'onglet compte les dépendances, les enregistrements liés que vous voyez, les liens web et les fichiers.

### Dépendances

Suivez les dépendances de livraison sur d'autres demandes ou projets. Utilisez le champ de recherche pour trouver et ajouter un élément lié ; supprimez les liens dont vous ne voulez plus avec l'icône de suppression de la pastille.

Les dépendances sont opérationnelles, pas cosmétiques. Elles façonnent la manière dont les retards et le séquencement doivent être interprétés.

### Enregistrements liés

Sous les dépendances, chaque type d'enregistrement a son propre tableau. Cliquez sur une ligne pour ouvrir l'enregistrement.

| Section | Colonnes |
|---|---|
| **Lignes budgétaires** | Référence (`BL-4`), nom, type (OPEX ou CAPEX), fournisseur, montant de l'année dans la colonne budgétaire par défaut. Une ligne de total apparaît dès deux lignes |
| **Applications** | Référence (`APP-3`), nom, cycle de vie, criticité business |
| **Actifs** | Référence (`AST-12`), nom, type, environnement, statut |
| **Technologies** | Référence (`TEC-5`), nom, famille, éditeur |
| **Processus métier** | Nom, responsable du processus. Survolez le nom d'un sous-processus pour voir son chemin depuis le haut de l'arbre |
| **Demandes sources** | Référence (`REQ-2`), nom, statut. Lecture seule : la conversion d'une demande en ce projet écrit ce lien |

Une section est absente si vous ne pouvez pas lire son module : les lignes budgétaires demandent le budget, les applications les applications, les actifs et les technologies l'infrastructure, les processus métier les processus métier, les demandes sources les demandes. Un Contributeur métier ne voit que les applications et les demandes auxquelles il participe. Une ligne budgétaire ou un processus désactivé, ou une application ou un actif désactivé ou retiré, reste affiché avec son nom grisé.

**Ajouter et retirer des liens** (`portfolio_projects:contributor`) : **Ajouter**, à droite d'une section, ouvre une recherche sous le bouton. Tapez un nom ou une référence et choisissez un résultat : le lien est enregistré aussitôt. Pour retirer un lien, survolez la ligne et cliquez sur la croix en fin de ligne. Il n'y a pas de confirmation, et retirer un lien ne supprime rien d'autre. Lier une technologie demande aussi de pouvoir lire l'infrastructure. Lier un processus métier demande aussi `business_processes:member`. Les lecteurs voient les tableaux en lecture seule.

Convertir une demande en projet copie les processus métier de la demande sur le projet. Les deux listes sont ensuite indépendantes : retirer un processus du projet le laisse sur la demande.

Les liens vers les lignes budgétaires, les applications, les actifs et les processus métier sont notés dans l'onglet **Historique** du projet.

### Liens et fichiers

**Liens et fichiers** termine l'onglet : les liens web du projet et ses fichiers, une ligne chacun avec son nom, le domaine du lien ou la taille du fichier, et sa date d'ajout. Cliquez sur un lien pour l'ouvrir dans un nouvel onglet, ou sur un fichier pour le télécharger. Avec `portfolio_projects:contributor` :

- **Ajouter un lien** ouvre une boîte de dialogue pour une URL et un nom optionnel ; le lien est enregistré aussitôt. Pour modifier un lien, survolez sa ligne et cliquez sur le crayon.
- **Joindre un fichier** ouvre le sélecteur de fichiers. Vous pouvez aussi déposer des fichiers sur la section.
- Pour retirer un lien ou un fichier, survolez la ligne et cliquez sur la croix. Retirer un lien affiche un message et propose **Annuler**, qui recrée le lien. La suppression d'un fichier demande d'abord une confirmation.

## Connaissances

L'onglet **Connaissances** connecte le projet à des documents de connaissances autonomes. Le badge de l'onglet affiche le nombre de documents de connaissances liés.

Il distingue entre :

- **documents liés** : documents directement attachés au projet
- **documents associés** : documents découverts via d'autres entités liées telles que les demandes sources, dépendances ou éléments connectés

Cette distinction est importante :

- les liens directs représentent la documentation que le projet possède ou utilise explicitement
- les liens associés fournissent du contexte sans prétendre que tout appartient directement au projet

Selon vos autorisations Connaissances, vous pouvez :

- créer un nouveau document vierge déjà lié au projet
- créer un document lié à partir d'un modèle
- lier un document existant
- délier les documents liés directement
- ouvrir n'importe quel document lié ou associé dans Connaissances

Si vous pouvez ouvrir le projet mais n'avez pas les droits de consultation des connaissances, Kadratis vous indiquera que des connaissances existent sans exposer le contenu du document. C'est un comportement attendu, pas un onglet cassé.

## Import et export CSV

**Exporter** et **Importer** sont disponibles depuis la page liste pour les administrateurs.

### Export

Le fichier contient les projets que la liste affiche, avec ses filtres, sa recherche et son tri. **Format** : **CSV** ou **Excel (.xlsx)**, choisi dans la fenêtre et mémorisé par votre navigateur. Le classeur contient les mêmes colonnes que le CSV sur une feuille, avec les nombres et les dates en valeurs qu'Excel sait trier et filtrer. L'import lit l'un ou l'autre ; dans un classeur, il lit la première feuille. Voir [Fichiers CSV et Excel](csv-files.md).

**Colonnes** : le fichier commence par `id` et `reference` (`PRJ-12`), puis les colonnes suivent l'espace de travail, onglet par onglet. L'import ignore `reference`. Quand plusieurs projets portent le nom d'une ligne, la colonne `id` en choisit un.

Les exports prennent en charge :

- **Export complet**
- **Enrichissement de données**
- **Sélection personnalisée**

Utilisez **Enrichissement de données** lorsque vous voulez exporter, ajuster des champs sélectionnés en externe et réimporter le résultat dans Kadratis avec un minimum de complications.

### Import

Les imports sont conçus pour des changements en masse contrôlés :

- téléchargez d'abord un modèle quand vous avez besoin de la structure correcte, ou un exemple pour voir des projets d'exemple et les valeurs que chaque colonne accepte ([Fichiers d'exemple](csv-files.md#example-files))
- validez avant d'importer
- choisissez si le fichier crée des projets, les met à jour, ou les deux
- sur un projet que le fichier met à jour, une cellule vide garde la valeur enregistrée, et `-` l'efface, `purpose` compris. `-` ne peut pas effacer l'origine : la ligne est refusée. Voir [Cellules vides et `-`](csv-files.md#empty-cells-and-clearing)
- les colonnes `deadline`, `not_before` et `scheduling_mode` portent l'échéance, la date « Pas avant » et le travail en équipe (`collaborative` pour Ensemble, `independent` pour Chacun pour soi, ou le nom dans l'une des quatre langues). Une nouvelle ligne sans travail en équipe travaille Ensemble. Une ligne dont la date « Pas avant » vient après son échéance est refusée
- une nouvelle ligne sans origine est enregistrée comme Historique. Une nouvelle ligne dont l'origine est `standard` est refusée : l'origine Demande vient de la conversion d'une demande. Un projet qui a déjà cette origine la conserve lorsque le fichier met la ligne à jour

L'import en masse est utile pour la maintenance à grande échelle du portefeuille, mais ce n'est pas un raccourci pour contourner la gouvernance projet. La planification des phases, les tâches, les connaissances et le contrôle continu de la livraison restent dans l'espace de travail.

## Envoyer un lien

Utilisez **Partager** depuis l'en-tête de l'espace de travail pour envoyer par e-mail un lien direct vers le projet à des destinataires internes ou externes.

- vous pouvez l'envoyer aux utilisateurs de la plateforme ou à toute adresse e-mail
- vous pouvez inclure un message optionnel
- le lien copié ou envoyé pointe directement vers l'espace de travail du projet

Encore une fois, envoyer un lien n'accorde pas l'accès. Cela évite simplement aux gens de chasser le projet eux-mêmes.

## Conseils pratiques

- Utilisez le panneau Propriétés pour les données structurelles qui doivent rester visibles pendant que vous travaillez.
- Utilisez **Synthèse** pour le récit du projet, l'activité récente et l'image opérationnelle de haut niveau.
- Utilisez **Chronologie** pour définir la structure de livraison avant que le volume de tâches ne grandisse.
- Utilisez **Charge** régulièrement, sinon la variance de charge arrive comme une surprise même si les données vous avertissaient déjà.
- Utilisez **Connaissances** pour la documentation réutilisable ou gouvernée, pas comme une seconde copie du brief Objectif.
- Utilisez **Importer** sur l'éditeur d'Objectif lorsqu'un brief de projet existe déjà sous forme de document Word, plutôt que de le reformater à la main.
