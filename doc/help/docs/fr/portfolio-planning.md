# Planification du portefeuille

La planification du portefeuille montre quand vos projets peuvent réellement aboutir avec les personnes dont vous disposez. Elle s'ouvre sur la **Feuille de route**, calculée à partir de la charge restante de chaque projet, des personnes qui y sont nommées et de leur disponibilité. La **Chronologie** vous permet de déplacer les dates des projets à la main, et le **Générateur précédent** conserve l'ancien outil de planification jusqu'à ce que la feuille de route le remplace.

## Premiers pas

Naviguez vers **Portefeuille > Planification**.

**Autorisations** :
- Vous avez besoin de `portfolio_planning:reader` et de `portfolio_projects:reader` pour ouvrir la page, la feuille de route et la chronologie. Avec la planification seule, la page indique le droit manquant et n'affiche rien d'autre.
- Avec `portfolio_reports:reader`, la feuille de route nomme les personnes : la charge de chaque personne, la ressource critique de chaque projet, le panneau d'une personne. Sans ce droit, la charge est affichée par équipe, même pour une équipe d'une seule personne.
- Si vous ne consultez que les projets auxquels vous participez, la feuille de route affiche les autres projets comme **Projet que vous ne pouvez pas consulter** : leurs dates et leur charge comptent toujours, mais leur nom, leur référence et leur priorité restent masqués. `portfolio_reports:reader` lève ce masque, puisque les rapports nomment déjà chaque projet.
- Vous avez besoin de `portfolio_reports:reader` pour le générateur précédent.
- Vous avez besoin de `portfolio_projects:contributor` pour glisser les dates des projets dans la chronologie et appliquer les dates générées.
- Vous avez besoin de `portfolio_projects:member` pour changer le travail en équipe d'un projet.
- Toute personne qui peut ouvrir la feuille de route peut lancer une simulation. Pour la valider, vous devez disposer à la fois de `portfolio_planning:admin` et de `portfolio_projects:member`.

Si vous ne voyez pas Planification dans le menu, demandez à votre administrateur de vous accorder l'accès requis.

---

## Vues de planification

Utilisez le bouton bascule en haut de la page :
- **Feuille de route** (par défaut) : la feuille de route calculée, ses indicateurs et ses panneaux
- **Chronologie** : édition manuelle des dates dans le diagramme de Gantt
- **Générateur précédent** : l'ancienne simulation de calendrier, avec application sélective

La vue fait partie de l'adresse de la page : le bouton retour du navigateur ramène à la vue précédente.

---

## Feuille de route

### Les quatre indicateurs

Une ligne de quatre blocs résume la feuille de route :
- **Projets en retard** : combien de projets ont une fin calculée après leur fin prévue, sur les projets qui ont une fin, et le plus tardif d'entre eux.
- **Ressources critiques** : les personnes dont la charge fixe la fin des projets en retard, en commençant par celles qui en concernent le plus. Cliquez sur un nom pour ouvrir le panneau de cette personne. Sans les rapports du portefeuille, les équipes.
- **Fin de la feuille de route** : la fin calculée la plus tardive, et les projets dont l'échéance est manquée.
- **À compléter** : ce qui manque au calcul, par exemple des projets sans charge, des projets dont seul le responsable est nommé, des projets sans personne nommée, des personnes sans fiche contributeur et des disponibilités laissées à la valeur par défaut. Cliquez dessus pour ouvrir la liste dans un panneau latéral.

### Paramètres et version

À l’ouverture, vous pouvez consulter les paramètres **Projets simultanés par personne** (1, 2 ou 3), **Autoriser la mise en pause** d'un projet (pour laisser passer des projets mieux classés) et **Compter la charge métier**. Si vous excluez la charge métier, le paramètre indique combien de jours cela représente. La page indique la version en vigueur ou précise qu’aucun plan n’a encore été validé. Choisissez **Simulation** pour modifier les paramètres.

### Simuler un plan

Par défaut, la feuille de route respecte la date de début prévue des projets qui n’ont pas encore démarré. **Simulation** permet de les avancer. Les dépendances, les échéances et les dates « Pas avant » restent en vigueur. Vous pouvez essayer plusieurs plans sans modifier les projets. La synthèse indique combien de projets finissent plus tôt, plus tard ou la même semaine, et combien d’échéances le plan respecte.

- Faites glisser un projet pour changer son rang ou placez le focus sur sa ligne et appuyez sur **Alt + ↑** ou **Alt + ↓**. Les dates sont recalculées. Le trait sous chaque barre rappelle les dates prévues.
- Pour essayer le plan sans un projet, commencez à faire glisser sa ligne. Déposez-la dans la zone **Retirer de la simulation** qui apparaît au-dessus du tableau. Vous pouvez aussi utiliser le bouton du même nom dans le panneau du projet. Pour réintégrer le projet, cliquez sur **Remettre** au-dessus du tableau.
- Modifiez les paramètres ou choisissez **Comparer** pour mesurer leur effet sur la fin de la feuille de route, la durée moyenne des projets, les échéances tenues, les projets mis en pause et la capacité inutilisée alors que du travail attend. Chaque comparaison fait varier un seul paramètre.

Pour essayer une autre date, sélectionnez un projet et renseignez **Échéance d’essai** dans son panneau. Vérifiez quels projets finissent en retard. Vous pouvez tester une échéance à la fois. **Retirer l’échéance d’essai** rétablit celle du projet et permet de valider à nouveau le plan.

Choisissez **Copier mon lien de simulation** pour retrouver vos hypothèses avec le même compte. Remettez d’abord les projets retirés. Le lien fonctionne tant que vos droits le permettent et que la semaine, la version et le résultat du calcul restent identiques.

**Revenir aux dates prévues** abandonne la simulation. Pour conserver le plan, remettez tous les projets retirés, puis choisissez **Valider** et confirmez. La validation actualise les dates prévues dans les fiches des projets du portefeuille. La simulation devient la version en vigueur de la feuille de route. À la prochaine ouverture, le calcul reprend le classement des projets et les trois paramètres de la simulation. Un projet déjà commencé garde son début prévu, sauf si celui-ci tombe après la fin proposée. Un projet sans début calculé garde ses dates. Si le calcul donne un début mais aucune fin, la validation efface la fin prévue.

Si la semaine, la version ou les dates calculées ont changé, relancez la simulation et vérifiez le résultat avant de valider.

### Simuler une demande

Choisissez **Simuler une demande** et cherchez la demande par nom ou référence. Vous pouvez aussi utiliser l’icône de feuille de route sur sa fiche. Vous devez pouvoir lire la demande. Les demandes converties ou rejetées sont exclues.

La demande prend place selon son score, avec ses responsables, son équipe et ses dépendances envers les projets. La charge retenue correspond au milieu de chaque tranche ou à 1,5 fois le seuil pour une tranche ouverte. Par exemple, une estimation de 10 à 20 jours donne 15 jours. La date de livraison cible permet de vérifier la semaine de livraison sans modifier la priorité.

Dans **Charge de la demande**, vérifiez les jours IT et métier. Si vous pouvez lire les rapports du portefeuille, ajoutez ou retirez des contributeurs et modifiez leurs pourcentages. Le solde se répartit entre les autres contributeurs. **Répartir à parts égales** efface la répartition manuelle. **Réinitialiser** reprend les valeurs de la demande.

Choisissez **Ajouter à la simulation**, même si une équipe manque. Quand une équipe a des jours sans contributeur, le travail de l’autre peut être planifié. La date de fin reste inconnue. Sans aucun contributeur, la demande apparaît dans **À compléter**. Les jours métier influencent les dates uniquement si la feuille de route les prend en compte.

Utilisez **Ajuster la charge** pour revoir la simulation. La demande reste inchangée. Choisissez **Retirer la demande** avant de valider le plan. La simulation ne crée aucun projet.

### Le tableau

Les projets sont classés par rang avec leur priorité et l'écart entre la fin calculée et la fin prévue. Chaque barre montre les semaines de travail, les semaines où un projet est décalé ou en pause (trait fin), les dates prévues (une ligne sous la barre) et l'échéance (un losange, plein quand elle est manquée). Les barres hachurées signalent un projet en retard. Sous les projets, la bande de charge montre la charge de chaque équipe sur sa capacité par semaine, et celle de chaque personne quand vous consultez les rapports du portefeuille. Passez de **Semaines** à **Mois** avec le bouton d'échelle.

### Consulter les versions

Après la première validation, ouvrez **Versions** sur la feuille de route. Choisissez une version pour retrouver le classement, les paramètres et les dates enregistrés pour les projets que vous pouvez encore consulter. **Avant la première validation** montre les dates prévues à l’origine. Un tiret indique que la version ne contient pas de date pour ce projet.

**Fins décalées** affiche les projets dont la fin prévue sur la fiche est aujourd’hui plus tardive que celle de la version choisie. Les deux dates doivent être renseignées. Ce filtre agit uniquement sur le tableau.

**Simuler à partir de cette version** reprend le classement complet et les paramètres avec les projets et les disponibilités actuels. Vérifiez les nouvelles dates avant de valider. Kad peut aussi lister les versions et indiquer les projets dont la fin prévue a reculé depuis la validation.

### Panneaux latéraux

Cliquez sur un projet, une personne ou l'indicateur **À compléter** pour ouvrir le panneau des propriétés à droite de la page, comme sur une fiche. Le tableau occupe la largeur restante et reste utilisable : cliquez sur une autre ligne pour l'expliquer. Faites glisser le bord du panneau pour l'élargir ; la largeur est conservée. Fermez le panneau avec son onglet, sa croix ou **Échap**.

- **Pourquoi cette date** (un projet) : rang, priorité (**—** quand le projet n'en a pas), statut, mode de travail en équipe, début, première semaine de travail et fin ; sa ressource critique, avec les jours qui restent à faire et ses jours par semaine ; les semaines où il a été décalé ou mis en pause, et par quels projets ; l'attente entre le début et la première semaine de travail ; s'il a été servi en premier ; son échéance, tenue ou manquée (un projet sans fin calculée la manque), et ce qui lui manque ; sa fin prévue, tenue ou en retard d'un certain nombre de semaines ; les projets qu'il attend ; et la charge de chaque personne sur le projet. Le nom du projet mène au projet. Sans les rapports du portefeuille, la ressource critique est une équipe.
- **Personne** (avec les rapports du portefeuille) : disponibilité en jours par semaine, les projets sur lesquels la personne travaille avec ses jours et la date à laquelle son travail sur chacun se termine, la semaine à partir de laquelle plus de la moitié de sa disponibilité redevient libre, et chaque projet dont elle est la ressource critique, ceux en retard marqués **(en retard)**. Les projets sur lesquels la personne ne travaille pas sont estompés sur le tableau tant qu'elle est sélectionnée. Sans les rapports du portefeuille, une ligne d'équipe se replie et se déplie seulement.
- **À compléter** : une ligne par type de manque, avec les projets ou les personnes concernés. Un projet sans charge mène à son onglet **Charge**, un projet sans personne nommée à son équipe, et une disponibilité laissée à la valeur par défaut au contributeur (quand vous pouvez ouvrir les contributeurs). À côté d'une personne sans fiche contributeur, **Créer** ouvre la page des contributeurs avec sa fenêtre d'ajout sur cette personne, pour qui peut ajouter des contributeurs. Les projets que vous ne pouvez pas consulter apparaissent sous forme de nombre.

### Ouvrir la feuille de route depuis un projet ou un contributeur

L'icône de la feuille de route dans l'en-tête d'un projet ou d'un contributeur ouvre cette page avec cette fiche sélectionnée et son panneau ouvert. Quand le projet n'est pas dans la feuille de route, la page le dit, et pourquoi quand il est suspendu ou non calculé (sans charge, par exemple).

---

## Mode Chronologie

Utilisez le mode Chronologie pour les modifications directes de planification.

### Ce que vous pouvez faire
- Visualiser les projets, dépendances et jalons optionnels
- Filtrer sur une ou plusieurs catégories et un ou plusieurs statuts
- Choisir la fenêtre temporelle : 1 mois, 3 mois, 6 mois ou 1 an
- Avancer/reculer dans le temps ou revenir à **Aujourd'hui**
- Glisser les barres de projet pour mettre à jour les dates de début et de fin planifiées. Cela nécessite `portfolio_projects:contributor`. Avec `portfolio_projects:reader`, les barres restent en place et un double-clic ouvre le projet.

### Comportement d'affichage
- Le graphique est centré autour d'aujourd'hui avec environ **25% passé / 75% futur** lorsqu'il est réinitialisé à la période actuelle.
- Les jalons sont affichés mais ne peuvent pas être déplacés.

---

## Générateur précédent

Le générateur précédent calcule les dates proposées des projets à partir du périmètre sélectionné et des paramètres de planification.

### Contrôles du scénario
- **Date de début**
- **Statuts** (par défaut : En attente, Planifié, En cours, En test)
- **Mode de capacité** : Théorique ou Historique
- **Limite de parallélisme** : nombre maximum de projets simultanés par contributeur
- **Mode d'optimisation** : Orienté priorité ou Orienté achèvement
- **Recalculer les projets déjà planifiés** (activé par défaut)
- **Pénalité de changement de contexte** et **seuil de changement de contexte**

**Important** : lorsque **Recalculer les projets déjà planifiés** est activé, les projets qui ont déjà des dates planifiées peuvent être déplacés dans le scénario généré.

### Onglet Calendrier

Après la génération, l'onglet Calendrier affiche les dates proposées des projets.

- Les titres de projet sont cliquables et ouvrent l'onglet **Charge** du projet.
- Les cases à cocher définissent le périmètre du scénario.
- Les filtres **Catégorie**, **Filière** et **Source** restreignent l'affichage du Gantt du générateur sans modifier le calendrier généré lui-même. Chacun accepte une ou plusieurs valeurs.
- Désélectionner un projet régénère immédiatement le scénario :
  - le projet désélectionné est exclu entièrement,
  - il ne consomme plus aucune capacité dans les goulots d'étranglement/occupation/calendrier.
- **Sélectionner les visibles** / **Effacer la sélection visible** agissent uniquement sur les projets actuellement visibles dans l'aperçu Gantt filtré.
- Les projets non planifiables sont listés avec une raison.

### Onglet Goulots d'étranglement

Affiche les contributeurs classés par impact sur la date de fin du calendrier généré (`impactDays`) en utilisant des simulations de sensibilité.
- Chaque ligne de contributeur a une flèche d'expansion pour ouvrir un tableau de détail par projet.
- Le détail inclut uniquement les projets du scénario actuel où le contributeur a une allocation.
- Le détail est trié par date de début du projet et affiche :
  - Nom du projet
  - Date de début du projet
  - Date de fin du projet
  - Contribution totale (jours)
  - Temps déjà passé (jours)
- `Contribution totale` et `Temps déjà passé` sont dérivés de la charge du contributeur plus l'avancement de l'exécution du projet.

### Onglet Occupation

Affiche des cartes thermiques d'occupation hebdomadaire :
- Vue contributeur : une ligne par contributeur, groupé par équipe, avec des colonnes par semaine ISO
- Vue équipe : une ligne par équipe, avec des colonnes par semaine ISO
- Les libellés d'équipe sont affichés comme des cellules fusionnées multi-lignes en vue contributeur pour éviter la répétition
- Chaque cellule affiche l'occupation hebdomadaire arrondie (%) avec une intensité de couleur d'accent basée sur la charge
- **Exporter le tableau** propose **CSV** et **Excel (.xlsx)** pour le scénario à l'écran. Le CSV contient la vue à l'écran, contributeurs ou équipes. Le fichier Excel contient les deux, une feuille chacune, avec l'occupation en pourcentages, plus une feuille **Paramètres**. **Exporter l'occupation en PNG** enregistre la carte de chaleur en image

### Comportement de l'aperçu Gantt

Le Gantt du générateur est en lecture seule et :
- conserve la même logique d'affichage 25/75 centrée sur aujourd'hui que le mode Chronologie,
- s'étend automatiquement suffisamment loin dans le futur pour atteindre la dernière date d'achèvement planifiée,
- affiche chaque barre de projet avec son avancement d'exécution actuel,
- s'ajuste automatiquement verticalement en fonction des lignes visibles pour que les scénarios plus importants puissent afficher de nombreux projets sans défilement vertical interne.

---

## Appliquer les dates générées

Cliquez sur **Appliquer les dates** pour écrire les dates planifiées générées sur les projets sélectionnés.

### Règles d'application
- Seuls les projets sélectionnés qui sont actuellement visibles dans l'aperçu Gantt du générateur sont appliqués.
- L'application est **transactionnelle** (tout ou rien) :
  - si un projet échoue à la validation, aucune date de projet n'est mise à jour.

---

## Comportement des projets démarrés

Pour les projets déjà démarrés dans le passé :
- la date de début historique est préservée (`Début réel`, ou `Début planifié` éligible comme solution de repli),
- la planification utilise le travail restant à partir d'aujourd'hui pour calculer la date de fin projetée.

Cela préserve le contexte chronologique historique tout en recalculant un achèvement réaliste.

---

## Raisons courantes de non-planification

- **Pas de charge restante**
- **Pas de contributeurs**
- **Capacité de contributeur manquante**
- **Date de blocage manquante**
- **Dépendance cyclique**
- **Capacité insuffisante**

Si des projets ne sont pas planifiables, vérifiez les affectations de contributeurs, la disponibilité des contributeurs, les données de dépendance et le périmètre de statuts.

---

## Comment fonctionne le générateur précédent

Le générateur précédent simule l'exécution des projets semaine par semaine. Chaque semaine, il décide quels projets reçoivent du travail et combien de charge chaque contributeur utilise. La simulation s'exécute depuis la **date de début** jusqu'à ce que tous les projets soient terminés ou que la limite d'horizon soit atteinte.

### Capacité

Chaque contributeur a une capacité mensuelle (configurée dans **Contributeurs**). Le planificateur la convertit en valeur hebdomadaire : `mensuelle * 12 / 52`.

- Le **mode théorique** utilise la capacité configurée directement.
- Le **mode historique** utilise les données réelles de suivi de temps des mois récents comme base de capacité.

### Réservations

Les projets qui ne sont **pas recalculés** (lorsque **Recalculer les projets déjà planifiés** est désactivé, ou projets avec des blocages externes) conservent leurs dates planifiées existantes. Leurs charges de contributeurs sont pré-engagées dans le registre de capacité avant que la planification des candidats ne commence. Cela signifie que les projets réservés consomment du temps contributeur dans les semaines qu'ils couvrent, réduisant la disponibilité pour les autres projets.

### Dépendances

Un projet ne peut pas démarrer tant que tous ses prédécesseurs de dépendance ne sont pas terminés. Si un prédécesseur est un candidat dans l'exécution actuelle, le projet dépendant attend que la date de fin calculée du prédécesseur soit passée. Si un prédécesseur est en dehors de l'ensemble des candidats (par ex. exclu ou dans un statut différent), sa date de fin planifiée/réelle connue est utilisée.

### Classement des projets

Chaque semaine, les projets prêts (non bloqués, non terminés) sont triés pour déterminer la priorité de planification. Le classement dépend du **mode d'optimisation**.

Le mode **Orienté priorité** classe par **priorité effective** (la plus haute en premier) :

- **Projets démarrés** (ayant déjà reçu du travail une semaine précédente) : priorité effective = `min(100, scorePriorité + 5 * semainesDepuisDémarrage)`. Un projet démarré gagne 5 points de priorité par semaine de travail actif, jusqu'à un maximum de 100. Cela garantit que les projets en cours montent régulièrement en priorité pour être terminés.
- **Projets en attente** (prêts mais pas encore démarrés) : priorité effective = `min(90, scorePriorité + semainesAttente)`. Chaque semaine qu'un projet prêt attend sans recevoir de travail, il gagne 1 point de priorité, jusqu'à 90. Cela empêche la famine indéfinie mais un projet en attente ne peut jamais dépasser un projet démarré modérément prioritaire.
- **Autres projets** (pas encore prêts) : utilisent leur `scorePriorité` brut tel quel.

Le mode **Orienté achèvement** classe par **semaines goulot** (le plus bas en premier), puis `scorePriorité` brut (le plus haut en premier). Les semaines goulot estiment combien de semaines un projet prendrait s'il était le seul projet planifié, en se basant sur son contributeur le plus contraint. Ce mode donne la priorité aux projets rapides à terminer.

**Départage** (les deux modes) : profondeur de dépendance décroissante (les projets qui bloquent le plus de travail en aval passent en premier), puis ID de projet lexicographique pour le déterminisme.

### Règle de continuité

Avant de considérer de nouveaux démarrages de projets chaque semaine, le planificateur pré-affecte les contributeurs à leurs **projets en cours**. Un contributeur « continue » un projet si :

- Le projet a déjà démarré (a reçu du travail une semaine précédente).
- Le projet est prêt (non bloqué par une dépendance).
- Le contributeur a de la charge restante dessus.
- Le contributeur y a déjà travaillé précédemment.

Les projets en cours sont traités dans l'ordre de classement (priorité la plus haute en premier). Chaque pré-affectation de continuation consomme un slot de parallélisation pour ce contributeur.

**Effet** : avec **Limite de parallélisme = 1**, un contributeur travaillant sur un projet doit le terminer (ou attendre qu'il soit débloqué) avant d'en commencer un nouveau. Avec des limites plus élevées, le travail en cours remplit d'abord les slots et les slots restants deviennent disponibles pour de nouveaux projets.

La règle de continuité s'applique aux deux valeurs du travail en équipe, mais la vérification de faisabilité diffère :

- **Ensemble** : tous les contributeurs qui continuent sur un projet doivent avoir des slots libres pour que le projet soit pré-sélectionné dans son ensemble.
- **Chacun pour soi** : chaque contributeur qui continue est individuellement pré-sélectionné s'il a un slot libre.

### Travail en équipe { #teamwork }

Le réglage **Travail en équipe** de chaque projet, dans son onglet **Charge**, contrôle comment le planificateur sélectionne le projet et distribue son travail chaque semaine.

#### Ensemble (par défaut)

Tous les contributeurs assignés à un projet doivent avoir un slot de parallélisation libre **et** de la capacité disponible pour que le projet soit sélectionné. Si même un seul contributeur est pleinement occupé, le projet entier attend.

Le travail est réparti **proportionnellement** : tous les contributeurs progressent au rythme du contributeur le plus contraint. Si le contributeur A a 4 jours disponibles et le contributeur B a 1 jour, le projet progresse au rythme contraint par la disponibilité du contributeur B. Cela garde tous les contributeurs synchronisés mais signifie que la capacité disponible des contributeurs plus rapides est inutilisée sur ce projet.

Utilisez **Ensemble** lorsque les projets nécessitent véritablement que tous les membres de l'équipe travaillent en synchrone (par ex. phases de développement fortement couplées, ateliers ou livrables conjoints).

#### Chacun pour soi

Un projet est sélectionné si **n'importe quel** contributeur a un slot de parallélisation libre et de la capacité disponible. Les contributeurs travaillent **indépendamment** : chacun consomme de la charge à son propre rythme, jusqu'à sa capacité hebdomadaire disponible. Un projet peut progresser même si certains de ses contributeurs sont occupés avec d'autres travaux.

Ce mode inclut une **garde de démarrage minimum** pour les nouveaux projets : un projet ne commence que si la consommation totale attendue de tous les contributeurs faisables est d'au moins 0,5 jour cette semaine. Cela empêche des dates de début trop optimistes dues à de petites consommations minimales. La garde ne s'applique pas aux continuations (les projets déjà démarrés continuent via la règle de continuité quelle que soit la capacité hebdomadaire).

Utilisez **Chacun pour soi** lorsque les contributeurs peuvent travailler sur leurs portions indépendamment, ce qui est typique pour la plupart des projets IT où les différents membres de l'équipe gèrent des tâches séparées.

### Limite de parallélisation

La **limite de parallélisme** contrôle combien de projets candidats un seul contributeur peut travailler simultanément au cours d'une semaine donnée. Les réservations (projets pré-engagés) consomment aussi des slots.

Avec une limite de 1, chaque contributeur travaille sur au plus un projet candidat par semaine. Avec une limite de 2 ou 3, les contributeurs peuvent répartir leur temps sur plusieurs projets.

### Pénalité de changement de contexte

Lorsqu'un contributeur travaille sur plus d'un projet candidat dans la même semaine (concurrence > seuil de grâce), sa capacité effective est réduite du pourcentage de **pénalité de changement de contexte** pour chaque projet supplémentaire au-delà du nombre de grâce.

- **Pénalité de changement de contexte** : le pourcentage de capacité perdue par projet concurrent supplémentaire (par défaut 10%).
- **Seuil de changement de contexte** : le nombre de projets concurrents avant que la pénalité ne s'applique (par défaut 1).

Par exemple, avec 10% de pénalité et un seuil de 1 : travailler sur 2 projets coûte 10% de capacité, 3 projets coûte 20%.

### Analyse de sensibilité (goulots d'étranglement)

Après l'exécution principale de planification, le planificateur relance la simulation plusieurs fois, en donnant à chaque fois à un contributeur +20% de capacité mensuelle supplémentaire. La différence entre la date de fin du calendrier généré d'origine et la date de fin de chaque variante mesure l'**impact de ce contributeur sur le calendrier**. Les contributeurs sont classés par cet impact dans l'onglet **Goulots d'étranglement**.

Cela aide à identifier quels contributeurs sont les plus grandes contraintes de planification. Ajouter de la capacité aux contributeurs à fort impact (par le recrutement, la réallocation ou la réduction de charge) améliorerait le plus le calendrier global du portefeuille.
