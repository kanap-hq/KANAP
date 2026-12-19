# Planification du portefeuille

La feuille de route indique quand les projets peuvent se terminer compte tenu de la charge restante et des disponibilités. Utilisez **Simulation** pour tester un autre ordre ou modifier les paramètres. **Chronologie** permet de déplacer les dates à la main.

## Premiers pas

Naviguez vers **Portefeuille > Planification**.

**Autorisations** :
- Vous avez besoin de `portfolio_planning:reader` et de `portfolio_projects:reader` pour ouvrir la page, la feuille de route et la chronologie. Avec la planification seule, la page indique le droit manquant et n'affiche rien d'autre.
- Avec `portfolio_reports:reader`, la feuille de route nomme les personnes : la charge de chaque personne, la ressource critique de chaque projet, le panneau d'une personne. Sans ce droit, la charge est affichée par équipe, même pour une équipe d'une seule personne.
- Si vous ne consultez que les projets auxquels vous participez, la feuille de route affiche les autres projets comme **Projet que vous ne pouvez pas consulter** : leurs dates et leur charge comptent toujours, mais leur nom, leur référence et leur priorité restent masqués. `portfolio_reports:reader` lève ce masque, puisque les rapports nomment déjà chaque projet.
- Pour déplacer les dates dans la chronologie, il faut `portfolio_projects:contributor`.
- Vous avez besoin de `portfolio_projects:member` pour changer le travail en équipe d'un projet.
- Toute personne qui peut ouvrir la feuille de route peut lancer une simulation. Pour la valider, vous devez disposer à la fois de `portfolio_planning:admin` et de `portfolio_projects:member`.

Si vous ne voyez pas Planification dans le menu, demandez à votre administrateur de vous accorder l'accès requis.

---

## Vues de planification

Utilisez le bouton bascule en haut de la page :
- **Feuille de route** (par défaut) : la feuille de route calculée, ses indicateurs et ses panneaux
- **Chronologie** : édition manuelle des dates dans le diagramme de Gantt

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

Sélectionnez un projet et saisissez une date dans **Tester une échéance**. Vérifiez quels projets finissent en retard. Vous pouvez tester une échéance à la fois. **Effacer la date** rétablit l’échéance du projet et conserve les autres paramètres de la simulation.

Choisissez **Copier le lien** pour retrouver vos hypothèses avec le même compte. Remettez d’abord les projets retirés. Le lien fonctionne tant que vos droits le permettent et que la semaine, la version et le résultat du calcul restent identiques.

**Revenir aux dates prévues** abandonne la simulation. Pour conserver le plan, remettez tous les projets retirés, puis choisissez **Valider** et confirmez. La validation actualise les dates prévues dans les fiches des projets du portefeuille. La simulation devient la version en vigueur de la feuille de route. À la prochaine ouverture, le calcul reprend le classement des projets et les trois paramètres de la simulation. Un projet déjà commencé garde son début prévu, sauf si celui-ci tombe après la fin proposée. Un projet sans début calculé garde ses dates. Si le calcul donne un début mais aucune fin, la validation efface la fin prévue.

Si la semaine, la version ou les dates calculées ont changé, relancez la simulation et vérifiez le résultat avant de valider.

Vous pouvez demander à Kad de simuler une variante et de la soumettre à votre approbation dans le même message. Vous pouvez aussi coller un lien personnel ou répondre directement à une simulation de Kad. Dans la conversation ou le panneau d’approbation, choisissez **Ouvrir la simulation** pour vérifier le classement, les paramètres et les dates proposées dans un nouvel onglet. Si vous rejetez la proposition, Kad n’enregistre aucune version et les dates des projets restent inchangées. Une demande simulée, une échéance temporaire ou un projet retiré empêche la validation. Modifier l’échéance d’un projet demande une approbation distincte.

### Simuler une demande

Choisissez **Simuler une demande** et cherchez la demande par nom ou référence. Vous pouvez aussi utiliser l’icône de feuille de route sur sa fiche. Vous devez pouvoir lire la demande. Les demandes converties ou rejetées sont exclues.

La demande prend place selon son score, avec ses responsables, son équipe et ses dépendances envers les projets. La charge retenue correspond au milieu de chaque tranche ou à 1,5 fois le seuil pour une tranche ouverte. Par exemple, une estimation de 10 à 20 jours donne 15 jours. La date de livraison cible permet de vérifier la semaine de livraison sans modifier la priorité.

Dans **Charge de la demande**, vérifiez les jours IT et métier. Si vous pouvez lire les rapports du portefeuille, ajoutez ou retirez des contributeurs et modifiez leurs pourcentages. Le solde se répartit entre les autres contributeurs. **Répartir à parts égales** efface la répartition manuelle. **Réinitialiser** reprend les valeurs de la demande.

Choisissez **Ajouter à la simulation**, même si une équipe manque. Quand une équipe a des jours sans contributeur, le travail de l’autre peut être planifié. La date de fin reste inconnue. Sans aucun contributeur, la demande apparaît dans **À compléter**. Les jours métier influencent les dates uniquement si la feuille de route les prend en compte.

Utilisez **Ajuster la charge** pour revoir la simulation. La demande reste inchangée. Choisissez **Retirer la demande** avant de valider le plan. La simulation ne crée aucun projet.

### Le tableau

Les projets sont classés par rang avec leur priorité et l'écart entre la fin calculée et la fin prévue. Chaque barre montre les semaines de travail, les semaines où un projet est décalé ou en pause (trait fin), les dates prévues (une ligne sous la barre) et l'échéance (un losange, plein quand elle est manquée). Les barres hachurées signalent un projet en retard. Sous les projets, la bande de charge montre la charge de chaque équipe sur sa capacité par semaine, et celle de chaque personne quand vous consultez les rapports du portefeuille. Passez de **Semaines** à **Mois** avec le bouton d'échelle.

**Priorité liée à l’échéance**. Lorsqu’un projet risque de dépasser son échéance à son rang habituel, le planificateur lui réserve du temps en priorité. Son rang reste inchangé. Si le temps disponible ne suffit pas, le retard restant est indiqué.

### Consulter les versions

Après la première validation, ouvrez **Versions** sur la feuille de route. Choisissez une version pour retrouver le classement, les paramètres et les dates enregistrés pour les projets que vous pouvez encore consulter. **Avant la première validation** montre les dates prévues à l’origine. Un tiret indique que la version ne contient pas de date pour ce projet.

**Fins décalées** affiche les projets dont la fin prévue sur la fiche est aujourd’hui plus tardive que celle de la version choisie. Les deux dates doivent être renseignées. Ce filtre agit uniquement sur le tableau.

**Simuler à partir de cette version** reprend le classement complet et les paramètres avec les projets et les disponibilités actuels. Vérifiez les nouvelles dates avant de valider. Kad peut aussi lister les versions et indiquer les projets dont la fin prévue a reculé depuis la validation.

Demandez à Kad de tester une échéance, de remonter un projet dans le classement, d’ajouter une demande ou de changer un paramètre. Par exemple, quels projets finiraient plus tard avec un seul projet à la fois par personne ? Kad compare deux simulations de la même semaine. Ouvrez le lien personnel pour vérifier le résultat. La simulation n’enregistre aucune date.

### Panneaux latéraux

Cliquez sur un projet, une personne ou l'indicateur **À compléter** pour ouvrir le panneau des propriétés à droite de la page, comme sur une fiche. Le tableau occupe la largeur restante et reste utilisable : cliquez sur une autre ligne pour l'expliquer. Faites glisser le bord du panneau pour l'élargir ; la largeur est conservée. Fermez le panneau avec son onglet, sa croix ou **Échap**.

- **Pourquoi cette date** (un projet) : rang, priorité (**—** quand le projet n'en a pas), statut, mode de travail en équipe, début, première semaine de travail et fin ; sa ressource critique, avec les jours qui restent à faire et ses jours par semaine ; les semaines où il a été décalé ou mis en pause, et par quels projets ; l'attente entre le début et la première semaine de travail ; si son échéance lui donne la priorité ; son échéance, tenue ou manquée (un projet sans fin calculée la manque), et ce qui lui manque ; sa fin prévue, tenue ou en retard d'un certain nombre de semaines ; les projets qu'il attend ; et la charge de chaque personne sur le projet. Le nom du projet mène au projet. Sans les rapports du portefeuille, la ressource critique est une équipe.
- **Personne** (avec les rapports du portefeuille) : disponibilité en jours par semaine, les projets sur lesquels la personne travaille avec ses jours et la date à laquelle son travail sur chacun se termine, la semaine à partir de laquelle plus de la moitié de sa disponibilité redevient libre, et chaque projet dont elle est la ressource critique, ceux en retard marqués **(en retard)**. Les projets sur lesquels la personne ne travaille pas sont estompés sur le tableau tant qu'elle est sélectionnée. Sans les rapports du portefeuille, une ligne d'équipe se replie et se déplie seulement.
- **À compléter** : une ligne par type de manque, avec les projets ou les personnes concernés. Un projet sans charge mène à son onglet **Charge**, un projet sans personne nommée à son équipe, et une disponibilité laissée à la valeur par défaut au contributeur (quand vous pouvez ouvrir les contributeurs). À côté d'une personne sans fiche contributeur, **Créer** ouvre la page des contributeurs avec sa fenêtre d'ajout sur cette personne, pour qui peut ajouter des contributeurs. Les projets que vous ne pouvez pas consulter apparaissent sous forme de nombre.

### Ouvrir la feuille de route depuis un projet ou un contributeur

L'icône de la feuille de route dans l'en-tête d'un projet ou d'un contributeur ouvre cette page avec cette fiche sélectionnée et son panneau ouvert. Quand le projet n'est pas dans la feuille de route, la page le dit, et pourquoi quand il est suspendu ou non calculé (sans charge, par exemple).

### Travail en équipe { #teamwork }

En mode **Ensemble**, les contributeurs travaillent en même temps sur le projet. En mode **Chacun pour soi**, chacun commence sa part dès qu’il est disponible.

### Exporter la charge

Si vous pouvez lire les rapports du portefeuille, choisissez **Exporter la charge** à côté de l’échelle de temps. En CSV, choisissez les contributeurs ou les équipes. Le fichier Excel contient les deux feuilles et les paramètres. Chaque lundi marque le début d’une semaine. Le pourcentage indique la part des jours disponibles consacrée aux projets. Une case vide indique une capacité nulle. En simulation, le fichier reprend vos choix sans les enregistrer.

---

## Mode Chronologie

Utilisez le mode Chronologie pour les modifications directes de planification.

### Ce que vous pouvez faire
- Visualiser les projets, dépendances et jalons optionnels
- Filtrer sur une ou plusieurs catégories et un ou plusieurs statuts
- Choisir la fenêtre temporelle : 1 mois, 3 mois, 6 mois ou 1 an
- Avancer/reculer dans le temps ou revenir à **Aujourd'hui**
- Choisissez **Exporter en image** pour obtenir un PNG daté qui couvre toute la période choisie. Il reprend tous les projets filtrés, leurs dépendances et les jalons si vous les avez affichés.
- Glisser les barres de projet pour mettre à jour les dates de début et de fin planifiées. Cela nécessite `portfolio_projects:contributor`. Avec `portfolio_projects:reader`, les barres restent en place et un double-clic ouvre le projet.

### Comportement d'affichage
- Le graphique est centré autour d'aujourd'hui avec environ **25% passé / 75% futur** lorsqu'il est réinitialisé à la période actuelle.
- Les jalons sont affichés mais ne peuvent pas être déplacés.
