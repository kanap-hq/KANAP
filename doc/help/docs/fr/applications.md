# Applications

Applications est votre registre central pour documenter le paysage applicatif IT. Il couvre les applications métier, les outils de productivité, les services d'infrastructure et tout ce qui se trouve entre les deux. Utilisez-le pour suivre la responsabilité, les déploiements, les intégrations, les relations financières et les informations de conformité sur l'ensemble de votre portefeuille.

## Catégories d'applications

Chaque application ou service appartient à une **catégorie** qui décrit son objectif principal. Cette classification aide les différentes parties prenantes à filtrer et se concentrer sur ce qui les concerne.

| Catégorie | Description | Exemples |
|-----------|-------------|----------|
| **Métier** | Applications métier de base qui supportent des processus métier spécifiques | SAP, Salesforce, Workday, ERP sur mesure |
| **Productivité** | Outils du quotidien pour les utilisateurs, incluant utilitaires et collaboration | Office 365, Acrobat Reader, Teams, Slack, Chrome |
| **Sécurité** | Outils de protection des systèmes, données et accès | CrowdStrike, Okta, plateformes SIEM, pare-feux |
| **Analytique** | Reporting, intelligence métier et outils d'entrepôt de données | Power BI, Tableau, Snowflake |
| **Développement** | Outils utilisés par les développeurs et équipes DevOps | Python, Git, Jenkins, VS Code, Docker |
| **Intégration** | Plateformes qui connectent les systèmes et déplacent les données | MuleSoft, Kafka, passerelles API, outils ETL |
| **Infrastructure** | Services fondamentaux dont dépendent les autres systèmes | PostgreSQL, Redis, Kubernetes, systèmes de stockage |

**Conseils de classification** :
- Choisissez en fonction de l'**objectif principal** de l'application, pas de qui la gère
- En cas de doute, demandez-vous : « À quoi cet outil sert-il principalement ? »
- Les catégories peuvent être personnalisées dans **Cartographie > Paramètres** pour correspondre à la terminologie de votre organisation

### Filtrage par partie prenante

Les différentes équipes peuvent utiliser les catégories pour se concentrer sur leur domaine de responsabilité :

| Partie prenante | Filtre suggéré |
|-----------------|---------------|
| Cybersécurité | Catégorie Sécurité, ou criticité élevée dans toutes les catégories |
| Service Desk | Productivité + Métier (applications utilisateur) |
| Infrastructure | Infrastructure + Intégration |
| Architecture d'entreprise | Toutes les catégories |

---

## Premiers pas { #getting-started }

Rendez-vous dans **Cartographie > Applications** pour voir votre liste. Pour créer une application :

1. Cliquez sur **Nouvelle application**. La page de l'application s'ouvre avec un titre vide dans l'en-tête. Le reste de la page est grisé.
2. Saisissez le nom de l'application ou du service, de 200 caractères au plus. Voir [Noms uniques](#unique-names).
3. Appuyez sur Entrée ou Tab, ou cliquez sur **Créer**. Kadratis crée l'application aussitôt. Sa référence (`APP-12`) s'affiche et tous les onglets s'ouvrent.

La nouvelle application est **Active**, dans la catégorie par défaut. Modifiez-les dans l'en-tête et le panneau Propriétés, puis complétez le reste :

- **Catégorie** : l'objectif principal de cette application (voir les catégories ci-dessus)
- **Cycle de vie** : Actif, Proposé, Obsolète, Retiré, ou tout code personnalisé défini dans les Paramètres
- **Fournisseur** : le fournisseur du logiciel (lié aux Fournisseurs de votre référentiel)
- **Éditeur** : l'éditeur du logiciel (ex. : Microsoft, SAP, Oracle)
- **Description** : ce que fait cette application
- **Classification** : la **Criticité business**, la criticité cyber, la confidentialité des données et la vague de reprise se choisissent parmi les niveaux définis par votre organisation dans **Cartographie > Paramètres**. Chaque option affiche la définition du niveau. Elles restent non définies tant que vous ne les choisissez pas
- **Version**, **Mise en production**, **Fin de support**, **Date de retrait** : la version actuelle et ses dates. La **Fin de support** et la **Date de retrait** ne peuvent pas précéder la **Mise en production**
- **Licences** et **Notes** : conditions de licence et notes internes libres
- **Peut avoir des apps enfants** : utiliser cette application comme une « suite » regroupant d'autres applications

Appuyer sur Échap dans le titre, cliquer sur **Annuler** ou quitter la page ne crée rien, même avec un nom saisi. Un nom déjà utilisé par une autre application est refusé, avec un message sous le titre.

### Créer ou annuler { #cancelling-a-creation }

Tant que l'application est en cours de création, son en-tête affiche **Créer** et **Annuler**. Ils restent jusqu'à ce que vous quittiez l'application. **Ctrl+S** agit comme le bouton affiché.

- **Créer** fait comme Entrée : il crée l'application et la laisse ouverte, avec sa référence. Avec un titre vide, le titre en demande un
- Une fois l'application créée, **Créer** devient **Terminé**. **Terminé** enregistre ce que vous êtes en train de saisir et vous ramène à votre point de départ : la liste ou l'écran précédent
- **Annuler** ferme sans rien conserver. Sur une application déjà créée, il la supprime. Si vous avez saisi plus que le nom, une confirmation liste ce qui sera supprimé. Vous pouvez annuler votre propre création sans le droit de supprimer des applications
- Dès qu'une autre personne y a apporté une modification, ou qu'une autre fiche y est liée, **Annuler** est refusé

Si vous quittez l'application autrement, elle est conservée. Supprimez-la comme toute autre application. La référence d'une application annulée n'est pas réutilisée.

### Noms uniques { #unique-names }

Deux applications ne peuvent pas porter le même nom. La comparaison ignore les majuscules et les minuscules, ainsi que les espaces en trop, aux extrémités ou entre deux mots : `CRM Ventes` et ` crm  ventes ` sont le même nom. Quand le nom est déjà pris, le message nomme l'application qui le porte, avec sa référence (`APP-12`). La règle s'applique quand vous créez, renommez, copiez ou importez une application, et quand vous créez une nouvelle version.

Les applications qui portaient déjà le même nom avant cette règle restent modifiables. Leur nom n'est vérifié que lorsqu'il change.

**Conseil** : Commencez par documenter vos applications les plus critiques. Utilisez l'onglet **Déploiements** pour capturer les environnements existants (Prod, QA, Dev) et les serveurs qui les exécutent, puis liez les interfaces, contrats et lignes budgétaires au fur et à mesure.

**Autorisations** :
- Consultation : `applications:reader`
- Création / modification, modification en masse : `applications:member`
- Import / Export / Suppression : `applications:admin`

---

## Travailler avec la liste { #working-with-the-list }

La grille Applications offre une vue complète de votre portefeuille applicatif.

**Filtre de périmètre en haut (Afficher)** :
- **Mes applications** : affiche les apps où vous êtes listé dans le panneau Propriétés comme **Responsable métier** ou **Responsable IT**. Les entrées multi-responsables sont prises en charge.
- **Applications de mon équipe** : affiche les apps où tout membre de votre équipe Portefeuille est listé comme Responsable métier ou Responsable IT. Votre propre responsabilité est aussi incluse dans ce périmètre. Désactivé si vous n'êtes pas assigné à une équipe Portefeuille.
- **Toutes les applications** (par défaut) : affiche la grille complète des Applications avec le comportement de filtre par défaut du cycle de vie.
- Votre sélection est mémorisée entre les sessions : revenir sur la page restaure votre dernier choix.

**Colonnes par défaut** :
- **Nom** : Nom de l'application, avec en dessous une ligne « Incluse dans : {suite} » pour une application incluse dans une suite
- **Vulnérabilités à traiter** : les vulnérabilités encore à traiter sur le [logiciel suivi](#tracked-software) de l'application, sur les technologies qu'elle déclare ou que ses serveurs de déploiement ont renseignées, puis, en orange, le nombre de critiques ou élevées (`5 · 2`). Vide pour une application désactivée ou quand il n'en reste aucune. Cliquez pour ouvrir la page [Vulnérabilités](vulnerabilities.md) filtrée sur l'application. Présente quand les vulnérabilités sont suivies. Voir [Ce que Kadratis compte](vulnerabilities.md#what-kanap-counts)
- **Catégorie** : L'objectif principal de l'application
- **Environnements** : Pastilles colorées montrant les environnements actifs (Prod, Pré-prod, QA, Test, Dev, Sandbox). Survolez pour voir l'URL de base et le cycle de vie.
- **Cycle de vie** : Statut actuel
- **Criticité business** : Niveau d'importance pour le métier
- **Éditeur** : Éditeur du logiciel
- **Sociétés** : les sociétés qui utilisent l'application, ou **Tout le groupe**
- **Créé** : Quand l'enregistrement a été créé

Une cellule sans valeur affiche un tiret.

**Tri par défaut** : **Nom** croissant (A à Z).

**Colonnes supplémentaires** (via le sélecteur de colonnes) :
- **Suites** : Suites parentes auxquelles cette application appartient
- **Fournisseur** : Nom du fournisseur lié
- **Responsables métier** / **Responsables IT** : Responsables assignés (tronqués, survolez ou cliquez pour tout voir)
- **Départements** : les départements choisis sur l'application
- **Utilisateurs dérivés {année}** : les utilisateurs comptés pour les sociétés et départements de l'application sur l'année en cours, ou sur l'année la plus proche qui a des données. Un nombre d'utilisateurs saisi à la main le remplace. L'infobulle de l'en-tête l'explique
- **Hébergement** : Dérivé des sites des serveurs affectés aux déploiements de l'app. Une application sur un cluster prend aussi les sites de ses membres
- **Exposition externe** : Si l'app est accessible depuis Internet
- **SSO activé** / **MFA activé** : Fonctionnalités d'authentification
- **Intégration de données / ETL** : Si l'app participe à des intégrations de données
- **Lignes OPEX** / **Lignes CAPEX** / **Contrats** : Dépenses et contrats liés
- **Composants** : Applications enfants (si c'est une suite)
- **Classification données** / **Contient des PII** / **Résidence des données** : Informations de conformité
- **Criticité cyber**, **Vague de reprise**, **RTO**, **RPO**, **État/date de revue** : Champs de classification et de continuité

**Avancement de la classification** : la tuile Conformité de votre tableau de bord indique combien d'applications visibles sont revues, à revoir ou ont encore des champs de classification à compléter, ainsi que les points qui appellent une action. Chaque chiffre ouvre la liste des applications filtrée en conséquence. Voir [Mon tableau de bord](my-dashboard.md).

**Filtrage** :
- Recherche rapide : correspond au nom et à l'éditeur
- Les filtres de criticité, de criticité cyber, de classe de données et de vague de reprise listent leurs valeurs dans l'ordre du catalogue (la plus critique en premier, les vagues dans l'ordre de restauration).
- La plupart des colonnes utilisent des filtres par jeu de cases à cocher affichant uniquement les valeurs présentes dans le jeu de résultats actuel. **Tous** coche toutes les valeurs et **Aucun** les décoche toutes. Le filtre flottant affiche `Tous`, `Aucun` ou `N sélectionnés` avec un **x** pour effacer.
- **Sociétés** et **Départements** filtrent par leurs valeurs. **Tout le groupe**, dans le filtre **Sociétés**, retrouve les applications utilisées par tout le groupe. Un filtre sur une société les retrouve aussi.
- **Fournisseur**, **Responsables métier**, **Responsables IT** et **Résidence des données** filtrent aussi par leurs valeurs. Une application reste affichée quand l'un de ses responsables ou de ses pays est coché. **Résidence des données** propose une case par pays, et **(Vide)** pour les applications qui n'en indiquent aucun.
- Un lien ou une liste mémorisée qui porte un filtre de texte sur l'une de ces quatre colonnes s'ouvre sans ce filtre. Un filtre **Égal à** sur **Fournisseur** qui correspond exactement à une valeur de la liste s'ouvre sur cette valeur, cochée.
- Les applications retirées sont masquées par défaut ; utilisez le filtre **Cycle de vie** pour inclure les applications retirées.
- **Vulnérabilités à traiter** filtre sur **Avec des vulnérabilités graves**, **Avec des vulnérabilités** ou **Sans**, et trie par les vulnérabilités critiques ou élevées, puis par le total. Les applications désactivées viennent en dernier et n'entrent dans aucune valeur du filtre.

**Actions** :
- **Nouvelle application** : Créer une nouvelle entrée (`applications:member`). Voir [Premiers pas](#getting-started)
- **Importer** : Import en masse depuis un fichier CSV ou un classeur Excel (`applications:admin`)
- **Exporter** : Exporter les applications que la liste affiche dans un fichier CSV ou un classeur Excel (`applications:admin`). Voir [Options d'export](#export-options).
- **Copier l'élément** : Dupliquer l'application cochée dans la liste, avec toutes ses relations principales (`applications:member`). Voir [Copier des applications](#copier-des-applications) pour ce qui est et n'est pas copié.
- **Modifier la sélection** : Modifier un champ sur toutes les applications sélectionnées à la fois (`applications:member`). Voir [Modifier des applications en masse](#changing-applications-in-bulk)
- **Changer de type** : Changer les applications sélectionnées en technologies ou en utilitaires (`applications:admin` et `infrastructure:member`). Voir [Changer une application de type](#changing-type)
- **Supprimer la sélection** : Supprimer les applications sélectionnées (`applications:admin`). Cochez les applications une à une. Cette action est indisponible lorsque vous sélectionnez toutes les lignes filtrées depuis l’en-tête. Vous ne pouvez pas supprimer une application qu’une interface utilise comme source, cible ou middleware. Cette règle vaut aussi lorsqu’une instance d’interface utilise l’un de ses déploiements, même seulement pour y exécuter un job. Désactivez l’application ou modifiez les interfaces pour qu’elles ne l’utilisent plus. La fenêtre de confirmation liste les applications conservées et indique combien d’interfaces utilisent chacune d’elles. Elle compte aussi les déploiements supprimés avec les autres applications et leurs liens vers d’autres éléments.

### Modifier des applications en masse { #changing-applications-in-bulk }

**Sélectionner des applications** : Avec le droit de modifier les applications, la liste affiche une case devant chaque application. Cochez les applications une à une, ou cochez la case de l'en-tête de colonne pour prendre toutes les applications du filtre et de la recherche en cours, y compris celles qui ne sont pas encore chargées. Décochez une application pour l'en retirer. Changer les filtres, la recherche ou le périmètre **Afficher** vide la sélection. Le tri la conserve.

**Modifier un champ** :

1. Sélectionnez les applications, puis cliquez sur **Modifier la sélection** (icône de modification). L'icône affiche le nombre d'applications sélectionnées
2. Choisissez le **Champ** : **Responsables métier**, **Responsables IT**, **Sociétés**, **Catégorie**, **Cycle de vie**, **Criticité business** ou **Criticité cyber**
3. Choisissez la **Nouvelle valeur**. Pour les responsables, choisissez une ou plusieurs personnes. La boîte de dialogue compte les applications : combien changeront, combien ont déjà cette valeur, et combien sont refusées. Le comptage reprend à chaque nouvelle valeur
4. Cliquez sur **Modifier 12 applications** (avec votre comptage) pour confirmer. La fenêtre affiche ensuite le résultat. Cliquez sur **Fermer** pour la fermer. La liste derrière elle est déjà à jour

**Responsables** : Les personnes choisies remplacent les responsables de ce rôle sur chaque application. L'autre rôle garde ses personnes : modifier les **Responsables métier** laisse les **Responsables IT** tels quels.

**Sociétés** : Les sociétés choisies, au moins une, remplacent celles de chaque application. Les départements d'une société retirée partent avec elle ; ceux des sociétés gardées restent. Un retrait qui modifierait des interfaces ou des déploiements d'une application est refusé pour cette application : retirez la société depuis sa fiche, qui montre ce qui part avec elle (voir [Retirer une société](#removing-a-company)).

**Vider un champ** : Pour **Responsables métier**, **Responsables IT**, **Criticité business** et **Criticité cyber**, cliquez sur **Vider le champ** (icône de gomme) à côté de la valeur. La valeur affiche **Vide**. Pour les responsables, le rôle reste sans personne. Les **Sociétés**, la **Catégorie** et le **Cycle de vie** ne peuvent pas être vidés.

**Bon à savoir** :

- Une modification porte sur 5 000 applications au plus. Au-delà, resserrez les filtres ou sélectionnez moins d'applications
- Si la liste change entre le comptage et votre confirmation, la boîte de dialogue affiche le nouveau comptage. Vérifiez-le, puis confirmez à nouveau
- Si le comptage échoue, cliquez sur **Réessayer** à côté du message pour compter à nouveau
- **Catégorie**, **Cycle de vie**, **Criticité business** et **Criticité cyber** ne listent que les valeurs encore proposées dans **Cartographie > Paramètres**
- Une nouvelle criticité business ou cyber fait passer une application revue à **À revoir**, comme sur la page de l'application
- Chaque application modifiée a sa propre entrée dans son onglet **Historique**
- [Kad](ai-assistant.md#changing-records-in-bulk) fait la même modification quand vous la lui demandez dans une conversation, avec les mêmes droits. Son aperçu liste les applications qu'il modifie, et vous pouvez en écarter avant de l'approuver

---

## L'espace de travail des applications

Cliquez sur n'importe quelle ligne pour ouvrir l'espace de travail. L'espace de travail comporte un **en-tête** avec des métadonnées rapides, un **panneau Propriétés** sur la droite (la carte d'identité de l'application, toujours visible) et une **zone de contenu** au centre qui change selon l'onglet.

Les onglets sont **Vue d'ensemble**, **Déploiements**, **Interfaces**, **Exploitation**, **Vulnérabilités** (quand les vulnérabilités sont suivies), **Conformité**, **Relations** et **Historique** (les modifications de l'application, voir [Historique des fiches](record-history.md)).

**Valeurs qui ne sont plus proposées** : la catégorie, le cycle de vie, les méthodes d'accès et le cycle de vie d'un déploiement listent les valeurs encore proposées dans les [Paramètres de la cartographie](it-ops-settings.md). Une valeur dont la case **Ne plus proposer** est cochée reste sur les applications qui l'ont déjà, et elles la gardent quand elles sont enregistrées. Les autres applications ne peuvent pas la prendre, sur cette page, en masse, dans un import CSV ou par Kad.

### En-tête

L'en-tête affiche :
- **Nom de l'application** (modifiable sur place)
- **Référence** : court identifiant copiable
- Pastille **Cycle de vie** : cliquez pour modifier
- Pastille **Criticité business** : affiche le niveau et ouvre un menu des niveaux définis par l'organisation
- **Vulnérabilités graves**, par exemple « 3 graves » : les vulnérabilités critiques ou élevées encore à traiter sur l'application, avec la couleur de la plus haute. Une icône d'alerte suit quand certaines sont connues comme exploitées. Cliquez pour ouvrir la page [Vulnérabilités](vulnerabilities.md) filtrée sur l'application. Affiché seulement quand l'application en a
- Pastille **Version** (si une version est définie) : cliquez pour copier
- Date de **Mise en production**
- **Partager** : copier un lien partageable vers cet espace de travail
- **Nouvelle version** : lancer l'assistant de migration de version (voir [Gestion des versions](#gestion-des-versions))
- **Changer de type** (`applications:admin` et `infrastructure:member`) : voir [Changer une application de type](#changing-type)
- **Créer** (puis **Terminé**) et **Annuler** : affichés tant que l'application est en cours de création, à la place du bouton de fermeture. Voir [Créer ou annuler](#cancelling-a-creation)
- **Supprimer**, une icône corbeille avec son nom en infobulle (`applications:admin`) : une application qui a des interfaces reçoit le refus et sa raison, avec seulement Fermer. Sinon, la confirmation nomme l’application et compte les déploiements supprimés avec elle, ainsi que ses liens vers d’autres éléments
- **Précédent / Suivant** : parcourir la liste filtrée sans revenir à la grille

### Panneau Propriétés

Le panneau est la carte d'identité de l'application. Il est affiché sur chaque onglet et modifié en ligne. Les changements sont enregistrés automatiquement.

**Identité** :
- **Catégorie**, **Fournisseur**, **Éditeur**
- **Incluse dans** : les suites auxquelles appartient cette application. Choisissez-en une dans **Ajouter une suite** : la liste propose les applications où **Peut contenir des applications enfants** est coché. Chaque nom ouvre la suite. Pour en retirer une, survolez son nom et cliquez sur la croix en fin de ligne. Une suite peut appartenir à une autre suite, mais un lien qui créerait une boucle est refusé (une suite placée dans l'un de ses propres composants, par exemple)

**Version et dates du cycle de vie** :
- **Version**. Quand le [logiciel suivi](#tracked-software) a des versions, elles s'affichent ici et se modifient dans cette section. En dessous, **Version précédente** ouvre l'application à partir de laquelle celle-ci a été créée avec **Nouvelle version**, et **Version suivante** ouvre les applications créées à partir d'elle. Ces liens n'apparaissent que si de telles applications existent
- **Mise en production**, **Fin de support**, **Date de retrait**. La **Fin de support** et la **Date de retrait** ne peuvent pas précéder la **Mise en production**. Tant que la **Fin de support** est vide, elle affiche la plus proche du logiciel suivi. Une date que vous saisissez la remplace

**Processus métier et responsables** :
- **Processus métier** : les processus que l'application soutient. Chaque nom ouvre le processus. Tapez dans le champ pour rechercher et ajouter un processus ; survolez un nom et cliquez sur la croix pour le retirer. Chaque changement est enregistré aussitôt. Le processus affiche le même lien dans sa propre section **Applications**. Un processus désactivé reste affiché, grisé. Modifier la liste demande aussi `business_processes:member` ; sans droit de lecture des processus métier, le champ est masqué.
- **Responsables métier** : parties prenantes métier redevables de cette application (multi-sélection)
- **Responsables IT** : membres de l'équipe IT responsables du support technique (multi-sélection)

Pour retirer un responsable, survolez son nom et cliquez sur la croix en fin de ligne.

Le retrait d'un responsable, d'un processus métier, d'une suite ou d'un contact de support affiche un message avec **Annuler**, qui le rétablit.

**Sociétés et départements** : qui utilise l'application.

- **Sociétés** : choisissez une ou plusieurs sociétés. Chaque société et chaque département montre sa référence, par exemple `COMP-3` ou `DEPT-4`, à côté de son nom, et saisir la référence le trouve.
- **Tout le groupe**, en tête de liste : l'application est utilisée par toutes les sociétés, y compris celles créées plus tard. Une nouvelle application commence ainsi. La liste montre alors toutes les sociétés cochées. Décochez-en une pour choisir toutes les autres, sociétés désactivées comprises.
- **Tous** et **Aucun**, sous la liste : **Tous** choisit tout le groupe. **Aucun** décoche tout, pour cocher seulement les sociétés voulues. Les sociétés cochées après **Aucun** sont enregistrées ensemble quand vous fermez la liste. Les deux boutons sont masqués pendant une recherche.
- **Départements** : la liste propose les départements des sociétés choisies, regroupés par société quand il y en a plusieurs. Une société sans département choisi compte entière (le champ affiche alors **Tous les départements**). Une société avec des départements choisis compte par ces seuls départements.
- Une application est utilisée par tout le groupe ou par au moins une société. Si vous décochez tout et fermez la liste, rien ne change et le champ le dit. Pour remplacer l'unique société, décochez-la, cochez-en une autre dans la même liste, puis fermez la liste.
- Le nombre d'utilisateurs s'affiche sur une ligne sous les départements, par exemple « 250 utilisateurs ». Cliquez dessus pour ouvrir la **Méthode de calcul** : **Dérivé** compte les utilisateurs IT de chaque société comptée entière et l'effectif de chaque département choisi, sur l'année en cours ou l'année la plus proche qui a des données. **Manuel** prend le nombre saisi dans **Utilisateurs manuels**.

Chaque modification s'enregistre aussitôt. Un département choisi par une application ne peut ni changer de société ni être supprimé : le refus nomme les applications.

#### Retirer une société { #removing-a-company }

Les interfaces et les déploiements de l'application peuvent dépendre de la société que vous retirez (voir [Sociétés d'une interface](interfaces.md#companies-of-an-interface) et [Sociétés d'un déploiement](#deployments)). La modification ne s'enregistre alors pas tout de suite : une fenêtre liste d'abord ce qui part avec elle.

- Une interface restreinte aussi à d'autres sociétés perd la société. Une interface dont c'était la seule société est supprimée, avec ce qu'elle contient. La fenêtre le compte, par exemple ses flux, instances, correspondances, liens et pièces jointes.
- Un déploiement réservé aussi à d'autres sociétés perd la société. Un déploiement dont c'était la seule société est supprimé, avec ses affectations de serveurs et les flux qui l’utilisent dans les instances d’interface. La fenêtre les compte. Un déploiement partagé ne change pas.
- Si une instance d'interface est restreinte à cette société et à d'autres, elle perd cette société. La fenêtre indique les sociétés qu'elle conserve.
- Un flux est retiré d’une instance d’interface quand son déploiement ne servirait plus aucune des sociétés de cette instance.
- La fenêtre nomme aussi les flux laissés sans instance et les connexions qui perdent leur interface.

La même fenêtre s'ouvre quand vous décochez une société dans les **Sociétés** d'un déploiement, ou dans les **Sociétés** d'une interface, et que ce changement retire des flux d’instances d’interface.

Cliquez sur **Retirer** pour confirmer, ou sur **Annuler** pour garder la société. Quand la liste a changé entre-temps, la fenêtre le dit et la montre de nouveau.

**Quand le retrait est bloqué**, la fenêtre liste ce qui partirait, dit pourquoi et ne propose que **Fermer** :

- Supprimer une interface demande le niveau Administrateur sur les applications. Demandez à un administrateur des applications de la supprimer, ou changez d'abord ses sociétés.
- Supprimer un déploiement avec ses serveurs demande le niveau Membre sur l'infrastructure. Retirez d'abord ses serveurs, ou demandez-le à une personne qui a ce niveau.
- Un déploiement se retrouverait avec les mêmes sociétés et le même nom qu'un autre déploiement de son environnement. Renommez ou supprimez d'abord l'un des deux.
- La restriction d'une instance d'interface ne contiendrait plus aucune société. Retirez d'abord la restriction ou l'instance.
- Le retrait modifierait les sociétés d'instances d'interface et vos droits ne le permettent pas.

La modification en masse et l'import refusent un tel retrait : faites-le depuis la fiche de l'application.

---

### Vue d'ensemble

L'onglet Vue d'ensemble est le récit de l'application. Il contient :

**Description** : Une description en texte enrichi de l'application. L'éditeur sauvegarde automatiquement au fur et à mesure que vous tapez. Toute personne qui peut modifier l'application peut modifier sa description, sans droit sur Connaissances. La description est conservée comme document managé dans Connaissances. Son titre reprend la référence et le nom de l'application, dans la langue de la personne qui l'a créée. Renommer l'application, dans l'espace de travail ou par un import, met ce titre à jour. Un import, l'API et Kad écrivent cette même description, et l'export la lit. Chaque modification qu'ils font est conservée comme une version du document.

**Notes** : Texte libre, affiché sous la description seulement quand l'application en a (un import ou Kad peut les écrire). Il s'enregistre au fur et à mesure que vous tapez.

**Connexions** : Un résumé en lecture seule construit à partir des interfaces de l'application. Pour les apps non-middleware, il affiche deux lignes : **Reçoit de** et **Envoie vers**. Pour les apps ETL/middleware, il affiche une seule ligne **Connecté à**. Chaque entrée est une pastille cliquable qui ouvre l'application liée ; « + N de plus dans Interfaces » saute à l'onglet Interfaces.

**Connaissances** : Articles de connaissances liés. Si vous avez `knowledge:member`, vous pouvez créer de nouveaux articles directement depuis cette section.

**Support** :
- Un tableau de contacts de support tirés des Contacts de votre référentiel. Chaque ligne affiche le nom du contact, l'e-mail, le téléphone et un rôle en texte libre (ex. : Responsable commercial, Support N1).
- **Ajouter un contact** ouvre une boîte de dialogue pour choisir un contact et définir un rôle. Un contact qui n'existe pas encore peut être créé depuis la liste. Voir [Contacts](contacts.md#creer-un-contact-depuis-un-champ-contact).
- **Notes de support** : texte libre pour les arrangements de support (SLA, voies d'escalade, infos d'astreinte).

---

### Déploiements { #deployments }

L'onglet Déploiements documente où l'application s'exécute réellement : un bloc par déploiement, avec les serveurs attachés à chacun.

**Environnements** : Production, Pré-prod, QA, Test, Dev, Sandbox. Un environnement peut contenir plusieurs déploiements, par exemple une production par société ou par région.

**Pour chaque déploiement, vous pouvez capturer** :
- **Nom** : facultatif. Il distingue les déploiements d'un même environnement, par exemple « Europe » ou « Usine de Lyon »
- **Sociétés** : les sociétés que sert le déploiement (voir plus bas)
- **Cycle de vie** : le statut de ce déploiement (Actif, Proposé, Obsolète, Retiré, etc.)
- **URL de base** : l'URL d'accès de ce déploiement
- **SSO activé** / **MFA supporté**
- **Notes**

**Ajouter un déploiement** ouvre une boîte de dialogue avec ces champs. Un nouveau déploiement part sur le premier environnement qui n'en a pas encore. Deux déploiements du même environnement, avec les mêmes sociétés et le même nom, sont refusés : donnez un nom à l'un d'eux, ou d'autres sociétés. La pastille de cycle de vie sur l'en-tête d'un déploiement peut aussi être modifiée en ligne depuis un menu contextuel. Un déploiement qui a encore des serveurs ou qu’une instance d’interface utilise ne peut pas être supprimé. Cliquez sur son icône de suppression pour voir ce qui l'utilise encore : une fenêtre nomme jusqu'à trois de ses serveurs, compte les autres et compte les flux d'interface. Retirez-les d'abord.

Choisissez l'environnement à la création du déploiement. Ce choix est définitif, aussi bien dans cet onglet qu'avec Kad. Pour passer à un autre environnement, créez-y un déploiement et choisissez-le dans les instances concernées, dans l'[onglet Instances](interfaces.md#instances) de chaque interface. Si vous rattachez une instance d'interface à un autre environnement, elle conserve ses déploiements.

**Sociétés d'un déploiement** : le champ s'affiche quand l'application a des sociétés, et ne propose que celles-ci.

- **Toutes les sociétés de l'application** est coché par défaut. Le déploiement est alors partagé : il sert toutes les sociétés de l'application, y compris une société ajoutée plus tard à l'application.
- Cocher des sociétés réserve le déploiement à celles-ci. Cochez de nouveau **Toutes les sociétés de l'application**, ou décochez la dernière société, pour le partager de nouveau.
- Décocher une société dont dépendent des instances d'interface ouvre la fenêtre de [Retirer une société](#removing-a-company) avant tout enregistrement. De même pour un déploiement partagé réservé à certaines sociétés quand des instances dépendent des autres.

**En-tête d'un déploiement** : chaque bloc commence par l'environnement et le nom du déploiement, son cycle de vie, puis ses **Sociétés** : leurs noms, ou **Toutes les sociétés de l'application** pour un déploiement partagé. Au-delà de deux sociétés, l'en-tête montre les deux premières et un nombre, et son infobulle les nomme toutes. Quand l'application n'a aucune société, l'en-tête n'en montre pas. L'URL de base, le SSO et la MFA sont dans la fenêtre de modification du déploiement.

**Libellé d'un déploiement** : le seul déploiement d'un environnement est nommé par son environnement et son nom s'il en a un, par exemple « Production » ou « Production · Europe ». Quand un environnement en contient plusieurs, chacun est nommé par son environnement, son nom et ses sociétés, par exemple « Production · Europe · Société A », ou « toutes les sociétés » pour un déploiement partagé. Au-delà de deux sociétés, le libellé montre les deux premières et un nombre, et son infobulle les nomme toutes. Les serveurs, les interfaces, les cartes, l'historique et Kad utilisent le même libellé. Dans l'onglet Déploiements, les sociétés s'affichent à côté du libellé, dans l'en-tête.

**Serveurs par déploiement** : Chaque bloc de déploiement affiche un tableau des serveurs affectés :

| Colonne | Ce qu'elle affiche |
|---------|--------------------|
| **Serveur** | Nom de l'actif (cliquable) |
| **Rôle** | ex. : Web, Base de données, Application (depuis la liste des rôles serveur dans les Paramètres) |
| **Hébergement** | Dérivé du site de l'actif |
| **Depuis** | Date à laquelle le serveur a été affecté à ce déploiement |

Cliquez sur **Ajouter un serveur** dans l'en-tête du déploiement pour rattacher un actif. Le sélecteur liste les clusters avec leurs membres sous leur nom. L'affectation d'un cluster s'étend à ses membres en service : ils s'affichent sous la ligne du cluster, sans actions. Modifiez l'affectation sur le cluster. Quand vous choisissez un membre d'un cluster, Kadratis demande s'il faut affecter le cluster ou ce serveur seulement. Voir [Applications sur un cluster](assets.md#applications-on-a-cluster). Ajouter, modifier ou retirer un serveur demande `applications:member` et `infrastructure:member`.

Quand l'application est affectée directement à chaque membre en service d'un cluster, une ligne sous le tableau les nomme, avec un bouton pour affecter l'application au cluster (**Affecter à** et son nom). Après une confirmation, le cluster prend l'affectation et les affectations propres des membres sont retirées. L'application reste alors disponible tant qu'un membre tient.

**Conseil** : Documentez les serveurs dans **Cartographie > Actifs** d'abord, puis liez-les ici. L'onglet Exploitation de l'actif affiche les mêmes affectations dans le sens inverse, sous **Applications hébergées**.

---

### Interfaces

L'onglet Interfaces affiche toutes les intégrations auxquelles cette application participe en tant que source, cible ou middleware. Le badge de l'onglet indique le nombre d'interfaces.

Les lignes sont regroupées par déploiement de l'application. Chaque groupe porte le [libellé](#deployments) du déploiement. Chaque ligne décrit une instance d'interface qui utilise ce déploiement.

- Cliquez sur le **Nom de l'interface** ou sur la ligne pour ouvrir l'interface.
- **Instance** indique le nom ou l’environnement et le statut de chaque usage. Deux instances de même nom ont chacune leur ligne. Cliquez sur une ligne pour ouvrir l’instance correspondante.
- Le **Rôle** peut être Source, Middleware ou Cible.
- **Autre application** indique quelles applications envoient ou reçoivent des données sur ce trajet. Cliquez sur un nom pour ouvrir l’application.
- **Via middleware** liste les applications middleware de l'interface autres que celle-ci.

Les interfaces qui n'ont aucune instance sur cette application figurent à la fin, sous **Sans instance sur cette application**.

Gérez les interfaces depuis la page Interfaces. Cet onglet en lecture seule offre le chemin le plus rapide entre les applications connectées.

---

### Exploitation { #operations }

L'onglet Exploitation montre la façon dont les utilisateurs accèdent à l'application (**Technique**), puis les technologies dont elle dépend (**Technologies**). Quand les vulnérabilités ne sont pas suivies, le [logiciel suivi](#tracked-software) se trouve entre les deux.

**Technique** :
- **Méthodes d'accès** (multi-sélection) : comment les utilisateurs accèdent à cette application. Les options sont configurables dans les [Paramètres de la cartographie](it-ops-settings.md). Les options par défaut incluent Web, Application installée localement, Application mobile, IHM propriétaire (interface industrielle), Terminal / CLI, VDI / Bureau distant, Borne.
- **Exposition externe** : si l'application est accessible depuis Internet
- **Intégration de données / ETL** : si l'application participe à des pipelines d'intégration de données (bascule également cette app en mode « middleware » pour les vues Interfaces et Connexions). Cochez cette option avant d'utiliser l'application comme middleware. Pour la décocher, retirez d'abord l'application des routes qui l'utilisent comme middleware
- **Peut avoir des apps enfants** : transformer cette application en Suite qui regroupe d'autres applications. Vous ne pouvez pas décocher la case tant que des applications sont incluses dans la suite : retirez-les d'abord de la suite

#### Technologies { #application-technologies }

**Technologies** liste ce dont l'application dépend, selon deux sources indiquées dans la colonne **Lien**. Colonnes : référence (`TEC-4`), nom, famille, versions, lien, serveurs par lesquels elle arrive (**Via**), fin de support.

- **Déclarée** : quelqu'un a lié la technologie à l'application, par exemple Entra ID pour une application qui connecte ses utilisateurs par ce service.
- **Hébergée** : un serveur de l'un de ses déploiements porte la technologie, y compris un membre d'un cluster auquel elle est affectée. **Via** nomme le serveur, et l'hôte quand la technologie tourne sur l'hôte d'une machine virtuelle. Les déploiements désactivés ne comptent pas.

Une technologie peut être les deux. Un tiret dans la colonne des versions signifie que la version n'est pas connue. La [version exacte](technologies.md#exact-version) s'affiche à la place de la version quand elle est renseignée. Ce que l'application déclare s'efface devant ses serveurs : une déclaration sans version, ou sans le numéro qu'un serveur donne, n'est pas écrite à côté d'eux et n'ajoute aucune vulnérabilité. **Fin de support** donne la date que donne le rapport [Fins de support](end-of-support.md) pour la plus urgente de ses versions : la fin dépassée, ou la prochaine à venir. Elle passe en orange à moins de 12 mois de cette fin ou quand il ne reste que le support étendu, et en rouge une fois toutes les fins dépassées. Survolez-la pour voir l'état et les fins du support standard et du support étendu. La section demande `infrastructure:reader`.

**Ajouter une technologie** : cliquez sur **Ajouter**, choisissez la technologie, puis sa version : une version existante, une nouvelle version que vous saisissez, ou **Version inconnue**. Quand l'application a des serveurs de déploiement en service, une dernière étape propose de renseigner la technologie à la même version, et à la même version exacte, sur ces serveurs, par exemple « Renseigner aussi PHP 8.2 sur ». Chaque serveur indique ses environnements et ses rôles. Rien n'est coché : cochez les serveurs qui l'exécutent, puis cliquez sur **Ajouter**. Un serveur qui porte déjà la technologie affiche **Déjà renseignée** et garde sa propre version. Un système d'exploitation n'est pas proposé ici : renseignez-le sur la fiche du serveur. Fermer la liste n'ajoute rien.

**Modifier une technologie déclarée** : cliquez sur sa version pour en choisir une autre, ou pour taper sa **Version exacte** au-dessus de la liste. Quand aucun serveur de l'application ne porte une technologie déclarée, l'icône de serveur en fin de ligne (**Renseigner sur un serveur**) propose la même liste de serveurs. Une technologie hébergée se modifie sur le serveur : cliquez sur le serveur dans **Via** pour ouvrir sa fiche.

Pour ajouter, modifier ou retirer une technologie déclarée, et pour la renseigner sur des serveurs, il faut `applications:member` et `infrastructure:member`. Une technologie hébergée n'a pas de croix : retirez-la du serveur.

### Vulnérabilités { #application-vulnerabilities }

Cet onglet s'affiche quand les vulnérabilités sont suivies. Sa pastille donne le nombre de vulnérabilités distinctes à traiter, dans les alertes. L'onglet réunit le logiciel qu'est l'application (**Logiciel suivi**), ses vulnérabilités, puis les identifiants de vulnérabilité du logiciel.

#### Logiciel suivi { #tracked-software }

Une application peut être un logiciel publié, comme WordPress ou Grafana. Quand vous suivez ce logiciel, ses versions, ses fins de support et ses vulnérabilités s'affichent sur l'application. Il faut `applications:member` pour modifier cette section.

**Choisir le logiciel** : quand le nom de l'application ressemble à un logiciel connu, Kadratis pose la question, par exemple « Est-ce WordPress, de WordPress Foundation ? »

- **Oui, le suivre** confirme.
- **Autre logiciel**, ou **Choisir un logiciel** quand il n'y a pas de proposition, ouvre une recherche dans les logiciels que suivent vos autres applications, le catalogue Kadratis et les noms de CVE.org. Vous pouvez aussi suivre le nom que vous tapez.
- **Développée en interne** dit que l'application est la vôtre : aucune vulnérabilité n'est publiée à son nom. **Ne l'est plus** revient en arrière.

Quand vous confirmez, la version saisie sur l'application est renseignée sur chacun de ses serveurs en service qui n'a pas encore le logiciel, ou sur l'application elle-même quand elle n'a pas de serveur.

**Identifier le logiciel** : aucune vulnérabilité n'est recherchée pour un logiciel suivi sans identifiant. Quand les vulnérabilités sont suivies, la section montre alors trois produits au plus dont le nom est proche, issus du catalogue, de CVE.org et de la NVD. Cette recherche se fait sans IA et n'envoie rien au dehors.

- **Choisir** donne au logiciel les identifiants de ce produit, et la recherche de ses vulnérabilités commence. **Annuler**, dans la notification, les retire.
- **Développée en interne** dit que l'application est la vôtre. Kadratis vous demande de confirmer quand des versions sont renseignées, car elles sont supprimées.
- Quand aucun ne convient, ajoutez les [identifiants](#application-identifiers) à la main, ou remplacez le logiciel avec **Modifier**.

**Ce que montre la section** : le nom et l'éditeur du logiciel, les autres applications qui le suivent (**Suivi aussi par**), et une ligne par version, avec son serveur, le jour où elle a été relevée (**À la main** pour une version que vous avez saisie), sa fin de support et ses vulnérabilités. Un [import de l'inventaire](inventory-import.md) tient les versions à jour.

- **Ajouter une version** renseigne une version sur un serveur, ou sans serveur. La liste propose les versions connues, la plus récente d'abord. Vous pouvez aussi taper un autre numéro. La croix au bout d'une ligne la retire. Quand l'application quitte un serveur, son logiciel le quitte aussi, sauf si une autre application qui suit le même logiciel y est déployée. Un serveur hors service garde le sien.
- **Modifier** remplace le logiciel, et **Retirer** le retire. Les deux vous demandent de confirmer, car les versions renseignées pour cette application partent aussi. Un serveur partagé avec une autre application qui suit le même logiciel garde sa version. Après **Retirer**, l'[import de l'inventaire](inventory-import.md) continue de tenir les déploiements à jour et ne suit de nouveau un logiciel qu'une fois que quelqu'un en a choisi un. Après **Modifier**, l'import suivant écrit les versions sur le nouveau logiciel.
- **Inclure dans les alertes de vulnérabilité** est activé par défaut. Désactivez-le pour laisser ce logiciel hors des compteurs et des e-mails. Voir [Alertes](vulnerabilities.md#alertes). Ce choix vaut pour toutes les applications qui suivent le logiciel. Quand vous ne voyez pas certaines d'entre elles, leur nombre s'affiche sous l'interrupteur.

Les versions s'affichent alors dans la liste, dans l'en-tête, dans le panneau des propriétés et dans l'export. Quand vous importez un fichier que vous avez exporté, ces versions restent telles quelles.

#### Réunir le même produit { #merge }

Quand une technologie ou un utilitaire est le même produit que le logiciel suivi, une ligne le dit, par exemple « UTI-12 Grafana est le même produit, sur 3 serveurs. » **Réunir** le fait entrer dans l'application. Il faut `infrastructure:member` et `applications:member`.

Avant que vous confirmiez, la fenêtre montre ce que l'application reçoit, ce qu'elle garde et ce qui est perdu. L'application garde ses propres champs, et les versions, les serveurs et les vulnérabilités sont mis en commun. **Une réunion ne s'annule pas.** Voir [Réunir le même produit](utilities.md#merge) pour le détail.

#### Vulnérabilités à traiter { #vulnerabilities-to-review }

La section **Vulnérabilités** liste les vulnérabilités encore à traiter sur l'application, dans les alertes. Le nombre à côté du titre est celui des vulnérabilités distinctes à traiter : cliquez dessus pour ouvrir la page [Vulnérabilités](vulnerabilities.md) filtrée sur l'application. Une ligne par logiciel et version :

| Colonne | Ce qu'elle affiche |
|---|---|
| **Logiciel**, **Version** | Le logiciel et sa version exacte, ou sa version quand aucun numéro n'est renseigné. Avec plusieurs numéros, la cellule montre le premier et le nombre des autres : survolez-la pour les lire. **Version non renseignée (potentiellement concernée)** quand aucune version n'est nommée |
| **Serveurs** | Les serveurs de déploiement qui ont cette technologie et cette version renseignées sur eux-mêmes. **Déclarée** quand l'application la déclare et qu'aucun serveur ne l'a : cliquez dessus pour ouvrir **Technologies**, où vous pouvez la retirer. **Renseigner sur un serveur** propose alors ses serveurs de déploiement, comme dans **Technologies** |
| **Crit.**, **Élev.**, **Moy.**, **Faible**, **N. éval.** | Une colonne par sévérité (Critique, Élevée, Moyenne, Faible, Non évaluée, le nom complet en infobulle sur l'en-tête) : les vulnérabilités encore à traiter. Une vulnérabilité notée **Aucune** compte avec **Faible** |
| **Total** | Les vulnérabilités distinctes encore à traiter sur cette ligne |

Quand l'application a un logiciel suivi, ou qu'elle est développée en interne, les lignes se rangent en deux groupes : **De l'application** et **De ses technologies**. Choisissez **Toutes** ou **L'application seule** à côté du titre.

**Voir** ouvre la page [Vulnérabilités](vulnerabilities.md) filtrée sur l'application et la technologie. Quand il ne reste rien à traiter, la section le dit en une ligne. Les vulnérabilités exclues des alertes, comme celles d'un système d'exploitation dont la version exacte n'est pas renseignée, ne sont pas comptées : une ligne sous le tableau en donne le nombre, par exemple « 12 vulnérabilités exclues des alertes », et ouvre la page Vulnérabilités sur elles. Tant que la première lecture d'un produit dans la NVD, ou le rapprochement d'une technologie qui vient d'être renseignée sur cette application ou sur un de ses serveurs de déploiement, est en cours, la section affiche « Recherche des vulnérabilités en cours… » et se complète d'elle-même. Quand la recherche ne peut pas aboutir, la section le dit. Pour une application hors service, l'onglet dit que ses vulnérabilités ne sont pas comptées.

Un point d'interrogation à côté d'une version signale que le numéro exact manque et que des vulnérabilités sont peut-être déjà corrigées. Cliquez sur la version pour aller là où il se saisit. Voir [Numéro exact inconnu](vulnerabilities.md#exact-number-unknown).

**Paquets Linux à mettre à jour** suit quand l'application tourne sur des serveurs Linux dont les paquets sont examinés, ou qu'elle a des conteneurs : une ligne par paquet, avec les serveurs et les conteneurs qui le portent, la version installée et la version vers laquelle aller. Voir [Paquets Linux](vulnerabilities.md#linux-packages).

**Conteneurs** liste les images de conteneur de l'application. **Ajouter un fichier CycloneDX** (`applications:member`) ajoute une image à partir de la liste de ses composants. Pour une image déjà présente, vous choisissez de la remplacer ou de garder les deux. Chaque ligne donne l'image et son étiquette, sa distribution Linux, le nombre de paquets examinés, ce qui ne l'a pas été et le jour du fichier. La corbeille en fin de ligne supprime le conteneur et ce qui y a été trouvé. Voir [Conteneurs](vulnerabilities.md#containers).

La section ne compte que les liens directs. Une technologie que la section **Technologies** montre par l'hôte d'une machine virtuelle ne compte pas ici : elle compte sur l'hôte. Voir [Ce que Kadratis compte](vulnerabilities.md#what-kanap-counts). Les utilitaires installés sur ses serveurs comptent sur le serveur.

Un utilisateur qui lit les applications sans lire l'infrastructure voit quand même cet onglet, le badge de l'en-tête et la colonne de la liste, pour les applications qu'il peut lire.

#### Identifiants de vulnérabilité { #application-identifiers }

Quand l'application suit un logiciel, le groupe **Identifiants de vulnérabilité** réunit les identifiants CPE et les noms CVE.org de ce logiciel. Il est replié, et son titre dit ce qu'il contient. Sans identifiant, aucune vulnérabilité ne peut être recherchée : **En ajouter un** ouvre le groupe. Il faut `applications:member` pour le modifier. Le logiciel est partagé : un changement vaut pour toutes les applications qui le suivent. Voir [Identifiants de vulnérabilité](technologies.md#vulnerability-identifiers).

---

### Conformité

L'onglet Conformité capture les informations de protection des données et de réglementation.

**Ce que vous pouvez modifier** :
- **Classification données** : niveau de confidentialité (Public, Interne, Confidentiel, Restreint, ou tout code personnalisé défini dans les Paramètres)
- **Dernier test PRA** : date du test de reprise d'activité le plus récent
- **Contient des PII** : si l'application stocke des données personnelles identifiables
- **Résidence des données** : pays où les données sont stockées (multi-sélection, codes ISO + noms)

**Conseil** : Les classifications de données sont configurables dans **Cartographie > Paramètres**. Personnalisez-les pour correspondre à la politique de classification des données de votre organisation.

---

### Classification et continuité

La zone Conformité enregistre également les décisions de continuité et de classification de l'application. Les valeurs absentes apparaissent comme **Non défini** ; Kadratis ne remplace pas une valeur manquante par un niveau par défaut.

L'onglet est organisé en quatre blocs, dans l'ordre d'une analyse d'impact métier.

**Criticité** :
- La **Criticité business** se choisit parmi les niveaux définis par votre organisation. Chaque option affiche la définition du niveau, en général l'interruption que l'activité peut tolérer. Le niveau est une référence stable : renommer un niveau, modifier sa définition ou réordonner le catalogue dans les Paramètres ne déplace jamais une application vers un autre niveau.
- La **Criticité cyber** est choisie indépendamment. Le menu affiche la description de chaque niveau ; retenez le niveau correspondant aux conséquences plausibles les plus élevées. Attention à ne pas confondre la criticité cyber avec le niveau de risque !

**Données** :
- La **Confidentialité des données** utilise le catalogue des classes de données de l'organisation.
- **Contient des données personnelles** et **Résidence des données** complètent le volet données.
- Les données personnelles, la criticité métier et cyber, et l'hébergement des instances décident aussi des clauses attendues dans les contrats liés à l'application. Voir l'onglet **Conformité** dans [Contrats](contracts.md#conformite).

**Continuité et reprise** :
- La **Vague de reprise** indique l'ordre de restauration et ne représente ni une durée ni une gravité.
- Le **RTO** est l'objectif de délai de reprise. Le **RPO** est la perte de données acceptable et peut être égal à zéro. Si le RTO atteint la durée maximale tolérable d'interruption définie sur le niveau de criticité business choisi, Kadratis affiche un avertissement mais conserve les deux valeurs.
- Sous la vague, Kadratis liste les interfaces qui relient cette application à une application prévue dans une vague **ultérieure** (« Échange avec CRM, prévue en V3 »), avec un lien vers chaque interface. Les deux applications doivent être opérationnelles pour que le flux fonctionne ; le responsable du plan de reprise décide. Les interfaces retirées sont ignorées, et les utilisateurs disposant d'un périmètre restreint de Contributeur métier ne voient pas cette liste.
- Le **Dernier test de reprise** contient la date du test le plus récent. Un lien ouvert depuis cette zone utilise l'unique section **Connaissances** de la Vue d'ensemble et ne crée pas de doublon. Les anciennes URL restent accessibles dans Relations.

Deux indications discrètes peuvent apparaître : des données au niveau de confidentialité le plus élevé combinées à la criticité cyber la plus faible, et une application au niveau business le plus critique sans test de reprise depuis douze mois. Elles ne bloquent jamais rien.

**Revue** :
- La **Justification** décrit le raisonnement derrière les niveaux choisis et ce sur quoi repose le plan de reprise.
- La revue est un horodatage : **Marquer comme revu** enregistre qui a revu la classification et quand. L'action est disponible dès que la criticité business, la criticité cyber, la confidentialité des données, la vague de reprise et la justification sont renseignées.
- La date de revue et le relecteur restent visibles ensuite. Lorsqu'une valeur de classification, une référence de reprise ou la résidence des données change après la revue, l'onglet affiche **Modifiée depuis la revue** et la liste affiche **À revoir**. Un changement de nom ou d'éditeur n'a aucun effet. Modifier le catalogue dans les Paramètres n'invalide jamais une revue.

### Relations

L'onglet Relations montre ce à quoi cette application est liée : ses lignes budgétaires, contrats, projets, demandes, tâches et incidents, chacun dans son propre tableau, puis ses liens et fichiers. Les technologies sont dans l'onglet [Exploitation](#operations), les processus métier dans le [panneau Propriétés](#panneau-proprietes). Cliquez sur une ligne pour ouvrir l'enregistrement. Le badge de l'onglet compte les lignes budgétaires, contrats, projets, demandes et incidents liés, ainsi que les liens et fichiers. Les tâches ne sont pas comptées.

**Composants** (uniquement lorsque « Peut avoir des apps enfants » est activé) : un tableau listant les applications enfants de cette Suite, avec leur cycle de vie et criticité. Cliquez sur une ligne pour ouvrir l'espace de travail enfant.

**Enregistrements liés**, un tableau chacun :

| Section | Colonnes |
|---|---|
| **Lignes budgétaires** | Référence (`BL-12`), nom, type (OPEX ou CAPEX), fournisseur, et le montant de l'année en cours dans votre colonne budgétaire par défaut, dans la devise de reporting. Un tiret signifie que la ligne n'a pas de budget pour l'année |
| **Contrats** | Référence (`CTR-3`), nom, fournisseur, fin de la période en cours, montant annuel dans la devise du contrat, renouvellement (tacite ou manuel) |
| **Projets** | Référence (`PRJ-7`), nom, statut, fin prévue |
| **Demandes** | Référence (`REQ-23`), nom, statut, livraison souhaitée |
| **Tâches** | Référence (`T-118`), titre, statut, assigné, échéance. Seules les tâches liées à cette application elle-même apparaissent, pas les tâches de ses projets |
| **Incidents** | Référence (`INC-14`), titre, sévérité, statut, date de détection |

Un incident confidentiel n'apparaît qu'aux personnes qui peuvent le voir dans le registre des incidents, sans son titre.

Les dates en orange demandent votre attention : un contrat dont la décision de renouvellement tombe dans votre fenêtre de décision des contrats, ou une tâche ouverte dont l'échéance est passée. Une ligne budgétaire ou un contrat désactivé reste affiché, son nom grisé. Vous ne voyez que les sections des modules que vous pouvez lire.

À partir de deux lignes, les lignes budgétaires et les contrats se terminent par une ligne de total. Le total des lignes budgétaires est dans la devise de reporting. Une ligne dont la devise n'a pas de taux de change pour l'année affiche son montant dans sa propre devise avec une petite marque orange, et le total l'exclut. Un avertissement d'une ligne sous le tableau l'indique, par exemple « 1 ligne sans taux de change exclue : USD 2026. » Voir [Taux manuels](currencies.md#taux-manuels). Les contrats ont un total par devise, sans les contrats désactivés.

**Ajouter et retirer des liens** (`applications:member`) : **Ajouter**, à droite d'une section, ouvre une recherche. Tapez un nom ou une référence et choisissez un résultat : le lien est enregistré aussitôt. Pour retirer un lien, survolez la ligne et cliquez sur la croix en fin de ligne. Retirer un lien ne supprime rien d'autre. Lier ou délier un incident demande aussi `incidents:contributor` et s'inscrit dans le journal de l'incident. Un incident clos ou annulé ne peut être ni lié ni délié : rouvrez-le d'abord.

**Apparentés** : des suggestions d'enregistrements que vous pourriez lier, chacune avec la raison de la suggestion :

- contrats et lignes budgétaires du fournisseur de l'application ;
- lignes budgétaires d'un contrat lié ou d'un projet lié ;
- projets qui portent une tâche liée à l'application.

Cliquez sur **Lier** pour ajouter la suggestion à sa section. La section est absente quand il n'y a rien à suggérer.

**Aussi relié** : une ligne sous les suggestions compte les actifs des déploiements de l'application, ses interfaces et ses documents de connaissance. Chaque nombre ouvre l'onglet ou la section correspondante.

**Liens et fichiers** : les liens web de l'application (portails fournisseurs, tableaux de bord de monitoring, documentation) et ses fichiers, une ligne chacun avec son nom, le domaine du lien ou la taille du fichier, et sa date d'ajout. Cliquez sur un lien pour l'ouvrir dans un nouvel onglet, ou sur un fichier pour le télécharger. Avec `applications:member` :

- **Ajouter un lien** ouvre une boîte de dialogue pour une URL et un nom optionnel ; le lien est enregistré aussitôt. Pour modifier un lien, survolez sa ligne et cliquez sur le crayon.
- **Joindre un fichier** ouvre le sélecteur de fichiers. Vous pouvez aussi déposer des fichiers sur la section : elle est surlignée pendant le glisser.
- Pour retirer un lien ou un fichier, survolez la ligne et cliquez sur la croix. Retirer un lien affiche un message et propose **Annuler**, qui recrée le lien. La suppression d'un fichier demande d'abord une confirmation.

---

## Changer une application de type { #changing-type }

Certaines fiches ont été créées comme applications alors que ce sont des [technologies](technologies.md), comme un moteur de base de données ou un annuaire, ou des [utilitaires](utilities.md), comme un navigateur. **Changer de type**, dans l'en-tête ou au-dessus de la liste, leur donne le bon type. Il faut `applications:admin` et `infrastructure:member`.

Les versions, les serveurs et les vulnérabilités avec vos décisions restent. Les responsables, contrats, lignes budgétaires, projets et documents passent à la nouvelle fiche. Les déploiements et les champs propres aux applications sont perdus, et l'application est supprimée : **ce changement ne s'annule pas**. La fenêtre énumère tout cela avant que vous confirmiez.

Le changement est refusé quand une interface utilise l'application, quand elle est une suite qui contient des applications, ou quand un contrat ou une ligne budgétaire que vous ne voyez pas y est lié. Voir [Changer de type](utilities.md#change-type) pour les règles complètes.

---

## Gestion des versions

Kadratis propose **deux approches pour gérer les versions d'applications**, selon la manière dont votre organisation gère les mises à niveau :

| Approche | Idéale pour | Ce qui se passe |
|----------|-------------|-----------------|
| **Simple** | La plupart des applications | Mettez à jour les champs de version dans le panneau Propriétés : même enregistrement, nouveau numéro de version |
| **Avancée** | Migrations majeures | Utilisez **Nouvelle version** pour créer un nouvel enregistrement d'application avec suivi de lignée : exécutez ancienne et nouvelle versions côte à côte |

### Suivi de version simple (mise à jour en place)

Pour la plupart des applications (où vous mettez à niveau et l'ancienne version disparaît simplement), mettez à jour **Version**, **Mise en production**, **Fin de support** et **Date de retrait** dans le panneau Propriétés. La pastille de version dans l'en-tête et les métadonnées **Mise en production** reflètent ce que vous avez défini. Quand l'application a un [logiciel suivi](#tracked-software) avec des versions, changez plutôt la version à cet endroit.

Cette approche garde tout dans un seul enregistrement. Lors d'une mise à niveau, mettez à jour les champs de version et c'est fait. L'onglet **Historique** garde les valeurs précédentes.

**À utiliser quand** : les mises à niveau se font en place sans chevauchement : une version remplace l'autre.

### Créer une nouvelle version (migrations parallèles)

Pour les mises à niveau majeures d'applications où vous devez exécuter les anciennes et nouvelles versions en parallèle dans différents environnements (ex. : SAP S/4HANA 1909 en Prod alors que 2023 est en QA), utilisez **Nouvelle version** dans l'en-tête de l'espace de travail.

L'assistant comporte trois étapes :

1. **Détails de la version** : nouveau nom d'application, libellé de version, dates de **Mise en production** et **Fin de support**. Le nom doit être libre (voir [Noms uniques](#unique-names)), et la **Fin de support** ne peut pas précéder la **Mise en production**.
2. **Options de copie** : choisissez ce qui doit être copié depuis la source. Valeurs par défaut indiquées ci-dessous.
3. **Interfaces** : sélectionnez les interfaces à migrer vers la nouvelle version.

Avant de confirmer, vérifiez la référence de chaque interface et les applications de chaque côté. Si une interface sélectionnée change, l’assistant revient aux options de copie. Vérifiez à nouveau votre sélection. La tentative interrompue ne crée aucune application ni interface.

La nouvelle version est créée comme une application séparée avec :
- Un cycle de vie **Proposé** (prête à être configurée avant la mise en production)
- Un lien vers son prédécesseur (utilisé par la chronologie des versions)
- Des données copiées selon vos sélections
- Des interfaces dupliquées pointant vers la nouvelle version

Une fois la version créée, un message donne sa référence. Les deux applications sont alors reliées par **Version précédente** et **Version suivante** dans le panneau Propriétés.

Les valeurs de classification et de continuité sont copiées, mais la nouvelle version démarre avec une revue réinitialisée et sans copie du dernier test de reprise.

### Ce qui est copié

| Option | Par défaut |
|--------|------------|
| Responsables (métier et IT) | Activé |
| Sociétés | Activé |
| Départements | Activé |
| Résidence des données | Activé |
| Liens | Activé |
| Contacts de support | Activé |
| Lignes budgétaires (OPEX + CAPEX, appariées) | Activé |
| Contrats | Activé |
| Déploiements | Désactivé |
| Instances des interfaces | Désactivé (disponible uniquement lorsque Déploiements est sélectionné) |

**Toujours copiés** : la description, les processus métier, les méthodes d'accès, les cases **Exposition externe**, **Intégration de données / ETL** et **Peut contenir des applications enfants**, et le nombre d'utilisateurs saisi à la main. La nouvelle version garde aussi le même [logiciel suivi](#tracked-software), sans ses versions, ou la mention **Développée en interne**.

**Non copié** (à configurer de zéro) : appartenance à une suite, pièces jointes, dates de la source, dernier test de reprise, revue de classification et affectations d'actifs. L'assistant les liste.

### Migration d'interfaces

L'assistant de création de version liste les interfaces qui utilisent cette application comme source, cible ou middleware, ou pour exécuter un job. Sélectionnez les interfaces à copier. Chaque copie pointe vers la nouvelle version et reprend les flux, les règles de mappage, les responsables, les sociétés, les identifiants clés, les liens, la résidence des données et la spécification (texte et images). Un identifiant d'interface vide le reste. Les copies démarrent avec le cycle de vie **Proposé**. Les interfaces d'origine restent liées à l'ancienne version.

**Copie des déploiements** : les déploiements copiés gardent leur nom. Avec **Sociétés** copiées aussi, ils gardent leurs sociétés. Sans elles, chaque copie est partagée. Quand deux déploiements d'un environnement et d'un nom ne diffèrent que par leurs sociétés, la copie est refusée : copiez les sociétés de l'application avec eux.

Pour **copier les instances des interfaces**, sélectionnez à la fois **Déploiements** et **Instances des interfaces** pour copier entières les instances de chaque interface sélectionnée, avec tous leurs flux sur le chemin complet. C'est vrai pour une application source, cible ou middleware. Chaque instance conserve son nom, son environnement, ses sociétés, ses exclusions et ses liens réseau. Elle utilise les mêmes [jobs](interfaces.md#jobs) que l'original. Un job exécuté sur l'application dont vous créez une version est remplacé par le job du même nom sur le nouveau déploiement, créé avec les mêmes paramètres s'il n'existe pas. Ces paramètres décrivent encore l'ancienne version : vérifiez-les pour la nouvelle. Les instances copiées et tous leurs flux démarrent au statut **Proposé**. Les flux sur l'application dont vous créez une version passent sur ses nouveaux déploiements. Les autres déploiements restent tels quels. Une interface qui utilise l'application seulement pour exécuter un job figure dans l'assistant uniquement si vous copiez les instances. Quand une interface sélectionnée ou l'une de ses instances est restreinte à une société, copiez aussi **Sociétés**. Sans elles, la copie est refusée.

Chaque copie a ses propres statuts et ses propres liens réseau. La modification d'un job utilisé par les deux interfaces vaut pour les deux.

**Conseil** : Utilisez cela lors de la mise à niveau de votre ERP ou ETL : migrez les interfaces critiques et copiez optionnellement les instances pour prendre de l'avance sur la configuration des environnements.

---

## Copier des applications

Il existe deux façons de copier une application dans Kadratis :

### Copier l'élément (depuis la grille Applications)

Utilisez cela lorsque vous souhaitez créer un duplicata indépendant d'une application, typiquement pour créer une entrée d'application similaire sans lignée de version.

1. Sélectionnez une application dans la grille
2. Cliquez sur **Copier l'élément**
3. Le système crée une copie nommée d'après la source, avec un suffixe dans la langue de votre écran : « CRM (copie) », ou « CRM (copy) » en anglais. Si ce nom est déjà pris, la copie est numérotée : « CRM (copie 2) », puis « CRM (copie 3) »
4. Vous êtes redirigé vers la nouvelle application pour effectuer des modifications

**Ce qui est copié** : Tous les champs principaux (sauf la date du dernier test PRA), y compris les valeurs de classification et de continuité, responsables, sociétés, départements, suites, lignes OPEX/CAPEX, contrats, liens, résidence des données et contacts de support. La revue de la copie est réinitialisée. La copie garde le même [logiciel suivi](#tracked-software), ou la mention **Développée en interne**.

**Ce qui N'est PAS copié** : Déploiements, interfaces, affectations d'actifs, pièces jointes, champs de version (version, date de mise en production, fin de support).

### Comparaison : Copier l'élément vs Nouvelle version

| Aspect | Copier l'élément | Nouvelle version |
|--------|------------------|---------------------------|
| **Objectif** | Duplicata indépendant | Successeur versionné avec lignée |
| **Options utilisateur** | Aucune (automatique) | Assistant en 3 étapes |
| **Lignée** | Pas de lien prédécesseur | Définit le prédécesseur |
| **Cycle de vie** | Préservé | Réinitialisé à Proposé |
| **Nom** | Suffixe « (copie) », numéroté si le nom est pris | Spécifié par l'utilisateur, doit être libre |

**Relations** :

| Relation | Copier l'élément | Nouvelle version |
|----------|------------------|---------------------------|
| Responsables (métier et IT) | Oui | Optionnel (par défaut : oui) |
| Sociétés | Oui | Optionnel (par défaut : oui) |
| Départements | Oui | Optionnel (par défaut : oui) |
| Résidence des données | Oui | Optionnel (par défaut : oui) |
| Liens | Oui | Optionnel (par défaut : oui) |
| Contacts de support | Oui | Optionnel (par défaut : oui) |
| Processus métier | Non | Oui |
| Suites (appartenance) | Oui | Non |
| Lignes OPEX | Oui | Optionnel (par défaut : oui) |
| Lignes CAPEX | Oui | Optionnel (par défaut : oui) |
| Contrats | Oui | Optionnel (par défaut : oui) |
| Déploiements | Non | Optionnel (par défaut : non) |
| Instances des interfaces | Non | Optionnel (par défaut : non) |
| Interfaces | Non | Sélectionné par l'utilisateur |
| Affectations d'actifs | Non | Non |
| Pièces jointes | Non | Non |

**Champs principaux** :

| Champ | Copier l'élément | Nouvelle version |
|-------|------------------|---------------------------|
| Description | Oui | Oui |
| Méthodes d'accès | Oui | Oui |
| ETL activé | Oui | Oui |
| Notes de support | Oui | Oui |
| Dernier test PRA | Non | Non |
| Champs de version | Non | Spécifié par l'utilisateur |
| Saisie manuelle utilisateurs | Oui | Oui |
| Année utilisateurs | Oui | Réinitialisé à l'année en cours |

---

## Import/export CSV

Maintenez votre inventaire applicatif à grande échelle grâce à l'import et l'export. Cette fonctionnalité prend en charge les opérations en masse pour le chargement initial de données, les mises à jour périodiques depuis des systèmes externes et l'extraction de données pour le reporting.

### Accéder aux fonctionnalités CSV

Depuis la liste des Applications :
- **Exporter** : Télécharger les applications dans un fichier CSV ou un classeur Excel
- **Importer** : Téléverser un fichier CSV ou un classeur Excel pour créer ou mettre à jour des applications
- **Télécharger le modèle** (depuis la boîte de dialogue d'import) : Obtenir un CSV vierge avec les en-têtes corrects
- **Télécharger un exemple** (depuis la boîte de dialogue d'import) : un classeur Excel d'applications d'exemple, avec ce que chaque colonne accepte. Voir [Fichiers d'exemple](csv-files.md#example-files)

**Autorisations requises** : `applications:admin` pour les opérations d'import/export.

### Options d'export { #export-options }

**Contenu du fichier** : les applications que la liste affiche. L'export suit les filtres de colonnes, la recherche rapide et le choix **Afficher** (**Mes applications**, **Applications de mon équipe** ou **Toutes les applications**). Le dialogue indique combien d'applications le fichier contiendra. Sans filtre **Cycle de vie**, les applications retirées sont exclues, comme dans la liste. Les lignes gardent l'ordre de la liste.

**Format** : **CSV** ou **Excel (.xlsx)**, choisi dans la fenêtre et mémorisé par votre navigateur. Le classeur contient les mêmes colonnes que le CSV sur une feuille, avec les nombres et les dates en valeurs qu'Excel sait trier et filtrer. L'import lit l'un ou l'autre ; dans un classeur, il lit la première feuille. Voir [Fichiers CSV et Excel](csv-files.md).

**Colonnes** : l’export complet commence par `id` et la référence (`APP-12`), puis les colonnes suivent l'espace de travail, onglet par onglet. Leurs titres sont dans la langue de votre écran, et l'import les lit dans toutes les langues. L'import ignore la référence.

**Langue des valeurs** : les valeurs de catalogue (catégorie, cycle de vie, criticité, criticité cyber, vague de reprise, classification des données, méthodes d'accès) et le statut sont écrits comme l'écran les affiche, dans la langue de votre écran : `Active` en anglais, `Actif` en français. Un nom que votre organisation a donné à une valeur dans **Cartographie > Paramètres** reste tel quel.

**Préréglages** :

| Préréglage | Description |
|------------|-------------|
| **Export complet (réimportable)** | Tous les champs, y compris les valeurs calculées. Ce choix est proposé par défaut. |
| **Enrichissement des données** | Uniquement les champs que vous pouvez modifier et réimporter. |
| **Sociétés et déploiements (lecture seule)** | Référence, application, sociétés, départements et déploiements. Le fichier affiche **Tout le groupe** et des libellés comme **Prod (Europe) · Nord, Sud**. L’import refuse cette copie. |

Dans les fichiers à réimporter, `__ALL__` désigne tout le groupe. L’icône d’aide à côté de **Télécharger le modèle** indique comment saisir les [déploiements](#csv-deployments). Si une société ou un département est inconnu, le rapport donne son nom et la ligne à corriger.

**Export modèle** : Télécharge uniquement les en-têtes, utile pour préparer des fichiers d'import avec la bonne structure. Le modèle inclut tous les champs importables, avec les titres des colonnes de l'export dans la langue de votre écran. Voir [Fichiers CSV et Excel](csv-files.md).

**Sélection personnalisée** : Choisissez les champs spécifiques à inclure dans votre export.

### Processus d'import

1. **Préparez votre fichier** : un fichier CSV ou un classeur Excel (`.xlsx`). Enregistrez un fichier CSV en UTF-8. Les virgules et les points-virgules conviennent tous les deux, de même qu'un fichier enregistré par Excel en CSV simple (Windows-1252). Téléchargez un modèle pour vous assurer des bons en-têtes. Le séparateur, les montants, les dates et les oui ou non de chaque langue sont dans [Fichiers CSV et Excel](csv-files.md).

2. **Choisissez les paramètres d'import** :
   - **Opération** :
     - `Upsert` (par défaut) : Créer de nouvelles applications ou mettre à jour les existantes
     - `Mise à jour uniquement` : Ne modifier que les applications existantes, ignorer les nouvelles
     - `Insertion uniquement` : Ne créer que de nouvelles applications, ignorer les existantes

     L'opération s'applique aussi aux responsables et à la résidence des données : une ligne que l'opération ignore les laisse tels quels.

   Une cellule vide garde la valeur enregistrée, et `-` l'efface. Voir [Cellules vides et `-`](csv-files.md#empty-cells-and-clearing) et [Correspondance et mises à jour](#correspondance-et-mises-a-jour).

3. **Validez d'abord** : Cliquez sur **Vérification préalable** pour valider votre fichier sans apporter de modifications. Examinez les erreurs et avertissements.

4. **Appliquez les modifications** : Si la validation réussit, cliquez sur **Importer** pour valider les changements.

### Contrôles des lignes

La vérification préalable applique les mêmes règles que l'espace de travail. Une ligne est refusée quand :

- son nom dépasse 200 caractères, ou une autre application le porte déjà (voir [Noms uniques](#unique-names)) ;
- son nom correspond à deux applications existantes : ajoutez la colonne `id` pour choisir laquelle ;
- sa catégorie ou son cycle de vie ne correspond à aucun code ni à aucun nom du catalogue ;
- un e-mail de responsable ne correspond à aucun utilisateur ;
- une société ou un département est inconnu ou désactivé, un département appartient à une société que la ligne ne choisit pas, ou un nom de département est ambigu (voir [Sociétés et départements](#csv-companies-and-departments)) ;
- retirer une société modifierait des interfaces ou des déploiements de l'application (voir [Retirer une société](#removing-a-company)) ;
- sa cellule **Déploiements** ne peut pas être lue, ou nomme une société que la ligne ne choisit pas (voir [Déploiements](#csv-deployments)) ;
- sa **Fin de support** ou sa **Date de retrait** précède sa **Mise en production** ;
- `is_suite` vaut `no` pour une suite qui contient encore des applications.

Un fichier avec une seule ligne refusée ne charge rien. Voir [Fichiers CSV et Excel](csv-files.md).

### Référence des champs

L'import lit les noms techniques ci-dessous, ainsi que les titres des colonnes du modèle.

**Champs Vue d'ensemble** :

| Colonne CSV | Description | Obligatoire | Notes |
|-------------|-------------|-------------|-------|
| `id` | UUID de l'application | Non | Pour les mises à jour ; laisser vide pour les nouvelles applications |
| `name` | Nom de l'application | Oui | 200 caractères au plus. Sert à retrouver les applications existantes |
| `description` | Ce que fait l'application | Non | La description de l'onglet **Vue d'ensemble**. Un texte que la description contient déjà ne change rien |
| `category` | Objectif principal | Non | Accepte un code ou un libellé depuis les Paramètres. Une valeur inconnue fait refuser la ligne |
| `supplier_name` | Nom du fournisseur | Non | Doit correspondre à un fournisseur existant |
| `editor` | Éditeur du logiciel | Non | Texte libre (ex. : Microsoft, SAP) |
| `criticality` | Criticité business | Non | Accepte un code ou un libellé depuis les Paramètres ; `-` l'efface |
| `lifecycle` | Statut actuel | Non | Accepte un code ou un libellé depuis les Paramètres. Une valeur inconnue fait refuser la ligne |
| `is_suite` | Peut avoir des apps enfants | Non | `oui` ou `non` |

**Champs de version** :

| Colonne CSV | Description | Notes |
|-------------|-------------|-------|
| `version` | Version actuelle | Texte libre. L'export donne les versions du [logiciel suivi](#tracked-software) quand il en a |
| `go_live_date` | Quand la version a été mise en production | Format de date : YYYY-MM-DD |
| `end_of_support_date` | Date de fin du support éditeur | Format de date : YYYY-MM-DD |
| `retired_date` | Date de mise hors service | Format de date : YYYY-MM-DD |

**Champs techniques** :

| Colonne CSV | Description | Notes |
|-------------|-------------|-------|
| `access_methods` | Comment les utilisateurs accèdent | Codes ou libellés séparés par virgules depuis les Paramètres (ex. : `web,mobile,vdi`) |
| `external_facing` | Accessible depuis Internet | `oui` ou `non` |
| `etl_enabled` | Intégration de données | `oui` ou `non` |
| `support_notes` | Informations de support | Texte libre |
| `licensing` | Conditions de licence | Texte libre |
| `notes` | Notes internes | Texte libre |

**Champs de conformité** :

| Colonne CSV | Description | Notes |
|-------------|-------------|-------|
| `data_class` | Classification des données | Accepte un code ou un libellé depuis les Paramètres |
| `last_dr_test` | Date du dernier test PRA | Format de date : YYYY-MM-DD |
| `contains_pii` | Stocke des données personnelles | `oui` ou `non` |
| `data_residency` | Pays de stockage des données | Codes pays ISO séparés par des virgules (ex. `FR,DE`). Une cellule remplie remplace les pays enregistrés, et `-` les efface |

**Champs de classification** :

| Colonne CSV | Description | Notes |
|------------|-------------|-------|
| `criticality` | Niveau de criticité business | Code ou libellé non ambigu du catalogue |
| `cyber_criticality` | Niveau de conséquence cyber | Code ou libellé non ambigu du catalogue |
| `recovery_wave` | Ordre de reprise | Code ou libellé non ambigu du catalogue |
| `rto_minutes` / `rpo_minutes` | Objectifs de reprise | Minutes entières ; le RPO peut être zéro |
| `classification_justification` | Justification | Texte libre |

`-` efface la criticité, la criticité cyber, la classification des données, l'ordre de reprise, le RTO, le RPO, la justification et le dernier test PRA. `contains_pii` ne peut pas être effacé : `-` y fait refuser la ligne. Un fichier qui utilise encore `__CLEAR__` fonctionne : il se lit comme `-`.

**Champs Responsables** :

| Colonne CSV | Description | Notes |
|-------------|-------------|-------|
| `business_owner_email_1`, `business_owner_email_2`, ... | E-mails des responsables métier | Doivent correspondre à l'e-mail d'un utilisateur existant. Un e-mail inconnu fait refuser la ligne |
| `it_owner_email_1`, `it_owner_email_2`, ... | E-mails des responsables IT | Doivent correspondre à l'e-mail d'un utilisateur existant. Un e-mail inconnu fait refuser la ligne |

Les responsables de chaque type suivent leurs propres cellules. Quand toutes les cellules d'un type sont vides, l'application garde ses responsables de ce type. Les e-mails des cellules forment la liste entière de ce type et remplacent les responsables enregistrés. `-` seul vide le type. Un `-` à côté d'e-mails n'ajoute rien.

#### Sociétés et départements { #csv-companies-and-departments }

| Colonne CSV | Description | Notes |
|------------|-------------|-------|
| `companies` | Sociétés qui utilisent l'application | Noms ou références (`COMP-4`), séparés par `;`. `__ALL__` désigne tout le groupe, dans toutes les langues |
| `departments` | Départements choisis | Noms ou références (`DEPT-2`), séparés par `;`. Un nom que plusieurs sociétés utilisent s'écrit `Département · Société` |

Une cellule vide garde la valeur enregistrée. Une nouvelle application dont la cellule **Sociétés** est vide est utilisée par tout le groupe. `-` vide **Départements**. Dans **Sociétés**, `-` est refusé pour une application existante : nommez une société, ou écrivez `__ALL__`. Quand la cellule **Sociétés** change et que la cellule **Départements** est vide, les départements des sociétés gardées restent, et ceux des sociétés retirées partent. L'export écrit chaque département avec sa société quand l'application a plusieurs sociétés. Dans un nom, `\` garde le caractère suivant comme texte : écrivez `\;` pour un `;` et `\\` pour un `\`, comme le fait l'export.

#### Déploiements { #csv-deployments }

| Colonne CSV | Description | Notes |
|------------|-------------|-------|
| `deployments` | Les déploiements de l'application | Une entrée par déploiement, séparées par `; `. Voir ci-dessous |

Chaque entrée s'écrit `environnement/nom:Société 1|Société 2` :

- l'environnement est son code : `prod`, `pre_prod`, `qa`, `test`, `dev` ou `sandbox` ;
- `/` et un nom sont facultatifs. Un nom compte au plus 200 caractères ;
- `:` et les sociétés sont facultatifs. Les sociétés sont séparées par `|`, par leur nom (majuscules et minuscules indifférentes) ou leur référence (`COMP-4`). Sans sociétés, le déploiement est partagé ;
- dans le nom d'un déploiement ou d'une société, `\` garde le caractère suivant comme texte : écrivez `\;`, `\:`, `\/`, `\|` et `\\` pour ces caractères, par exemple `prod/EU\:Ouest:Société A`.

Par exemple, `prod:Société A; prod:Société B; prod/Groupe; qa` donne deux productions réservées chacune à une société, une production partagée nommée « Groupe » et un déploiement QA partagé. L'export écrit la production en premier, avec ces caractères protégés, pour que tout nom se réimporte tel quel.

À l'import :

- Une entrée qui correspond à un déploiement par son environnement, son nom et ses sociétés ne change rien.
- Sinon, une entrée avec des sociétés les donne au seul déploiement de cet environnement et de ce nom qu'aucune autre entrée de la cellule ne nomme. Sans un tel déploiement, l'entrée en crée un.
- Une entrée sans sociétés est un déploiement partagé, créé s'il n'existe pas. Elle ne rend jamais partagé un déploiement qui nomme des sociétés. Pour ajouter un déploiement partagé à côté d'un tel déploiement, écrivez aussi celui-ci dans la cellule, avec ses sociétés.
- L'import ne supprime jamais de déploiement. Une cellule vide garde les déploiements, et `-` est refusé.

Les sociétés d'une entrée doivent être des sociétés de l'application une fois la ligne écrite : nommez-les d'abord dans `companies`. La ligne est refusée quand une entrée ne peut pas être lue ou est écrite deux fois, quand un environnement ou une société est inconnu, quand une entrée pourrait modifier plusieurs déploiements (écrivez chaque déploiement avec ses sociétés, ou donnez-leur des noms), quand une entrée sans sociétés rendrait partagé un déploiement qui nomme des sociétés, quand un nom est trop long, et quand un déploiement cesserait de servir une société dont dépendent des instances d'interface (un déploiement partagé qui reçoit des sociétés compris). Un export réimporté tel quel ne change rien.

**Champs en export uniquement** (inclus dans Export complet mais non importables) :

| Colonne CSV | Description |
|-------------|-------------|
| `status` | Activé ou désactivé, dans la langue de votre écran. Se modifie sur l'application elle-même |
| `users_mode` | Méthode de comptage des utilisateurs (`manual`, `it_users`, `headcount`) |
| `users_year` | Année de référence pour les calculs d'utilisateurs |
| `users_override` | Saisie manuelle du nombre d'utilisateurs |
| `created_at` | Horodatage de création de l'enregistrement |
| `updated_at` | Horodatage de la dernière modification |
| `vulnerabilities_to_review` | Vulnérabilités encore à traiter, comptées comme dans la colonne de la liste. Vide pour une application désactivée |
| `severe_vulnerabilities` | Parmi elles, les critiques ou élevées. Vide pour une application désactivée |

Les deux colonnes de vulnérabilités sont absentes quand les vulnérabilités ne sont pas suivies. L'import les ignore.

### Acceptation des libellés et codes

Pour les champs configurés dans **Cartographie > Paramètres**, vous pouvez utiliser soit le code interne, soit le libellé d'affichage :

| Champ | Exemples de codes | Exemples de libellés |
|-------|-------------------|----------------------|
| Catégorie | `lob`, `productivity`, `security` | `Métier`, `Productivité`, `Sécurité` |
| Cycle de vie | `active`, `proposed`, `deprecated` | `Actif`, `Proposé`, `Obsolète` |
| Classification données | `public`, `internal`, `confidential` | `Public`, `Interne`, `Confidentiel` |

Le système normalise automatiquement les valeurs lors de l'import, donc `Métier`, `metier` et `lob` se résolvent tous vers la même catégorie. Les libellés affichés à l'écran sont acceptés en anglais, en français, en allemand et en espagnol : `Active`, `Actif`, `Aktiv` et `Activo` désignent le même cycle de vie. Un fichier exporté dans une langue s'importe donc dans une autre.

Une catégorie, un cycle de vie ou une méthode d'accès dont la case **Ne plus proposer** est cochée est refusé sur une ligne dont l'application ne l'a pas déjà. L'erreur de la ligne liste les valeurs autorisées.

### Correspondance et mises à jour

Les applications sont identifiées par **nom**, sans tenir compte des majuscules et des minuscules ni des espaces en trop. Voir [Noms des fiches](csv-files.md#names-of-records). Lorsqu'une correspondance est trouvée, une cellule vide garde la valeur enregistrée, et `-` l'efface. Les colonnes absentes du fichier gardent leurs valeurs. Le nom, l'`id`, le cycle de vie, la catégorie, `is_suite`, `external_facing`, `etl_enabled`, `contains_pii` et les autres champs obligatoires ne peuvent pas être effacés : `-` y fait refuser la ligne, et le message nomme la colonne. Une nouvelle application reçoit les valeurs par défaut.

Si vous incluez la colonne `id` avec un UUID valide, la correspondance utilise d'abord l'ID, puis se rabat sur le nom. Quand deux applications existantes portent le nom d'une ligne, la ligne est refusée : ajoutez la colonne `id` pour choisir laquelle.

Une ligne retrouvée par son `id` avec un autre nom renomme l'application. Le nouveau nom doit être libre. Le titre du document de description de l'application suit le nouveau nom.

**Éditeur et fournisseur** : une ligne qui donne un éditeur (`editor`) et aucun fournisseur est liée au fournisseur de ce nom, s'il existe. La vérification liste ce rapprochement avec les autres valeurs rapprochées, et **Défaire** le retire. Une application qui a déjà un fournisseur le garde. `-` dans `supplier_name` retire le fournisseur, et l'éditeur n'en lie alors aucun. L'éditeur reste tel qu'il est écrit. Sans le droit de lire les fournisseurs, l'éditeur ne lie aucun fournisseur.

### Lignes qui ressemblent à une application existante { #lookalike-applications }

Une ligne qui créerait une application est écartée par défaut quand elle ressemble à une application existante. Une application n'est ainsi pas créée deux fois sous un nom à peine différent. Une ligne ressemble à une application dans deux cas :

- le même nom, aux accents près : `Gestion des depenses` et `Gestion des dépenses`
- un nom proche, avec le même fournisseur ou le même éditeur

Une ligne qui retrouve une application par son nom la met toujours à jour, comme avant. Les lignes d'un même fichier ne sont pas comparées entre elles. Deux lignes du même nom sont refusées comme doublons, une ligne écartée comprise.

La vérification liste ces lignes sous **Ressemble à une application existante**, avec l'application à laquelle chacune ressemble. Pointez une ligne pour voir pourquoi elle a été trouvée. Pour chaque ligne, choisissez :

- **Écarter** : la ligne n'est pas importée. C'est le choix par défaut.
- **Créer quand même** : la ligne devient une nouvelle application.
- **Mettre à jour APP-12** : la ligne met à jour l'application à laquelle elle ressemble, responsables et résidence des données compris. L'application garde son nom. Pointez la ligne pour voir les colonnes qui changent. « Rien ne change sur APP-12 » signifie que le fichier ne change aucune de ses valeurs.

**Tout créer quand même**, **Tout mettre à jour** et **Tout écarter**, au-dessus de la liste, valent pour toutes les lignes. Un choix fait ensuite sur une ligne ne change que cette ligne. Chaque choix vérifie à nouveau le fichier. Avec **Ajouter les nouveaux uniquement** (l'opération `Insertion uniquement`), la mise à jour n'est pas proposée.

L'import suit le choix fait à la vérification. Quand la situation d'une ligne a changé depuis, la ligne est refusée et rien n'est importé :

- APP-12 a changé (ses valeurs, ses responsables ou la résidence de ses données), pour une ligne qui la met à jour : « APP-12 a changé depuis la vérification. »
- APP-12 a été supprimée, pour une ligne qui la met à jour : « L'application choisie à la vérification n'existe plus. »
- une autre application a pris le nom d'une ligne à créer ou qui met à jour une application : « APP-15 a pris ce nom après la vérification. » Une ligne écartée reste écartée, et le reste du fichier est importé.
- une ligne que la vérification aurait créée ressemble maintenant à une application créée depuis : « La ligne ressemble à APP-16 depuis la vérification. »

La fenêtre revient à la vérification, la ligne refusée en erreur. Choisissez de nouveau pour cette ligne : la nouvelle vérification lit les applications telles qu'elles sont.

### Limitations

- **Déploiements : environnement, nom et sociétés seulement** : les autres champs d'un déploiement (cycle de vie, URL de base, SSO, MFA, notes) se renseignent dans l'onglet **Déploiements**
- **Affectations de serveurs exclues** : Les liaisons serveur doivent être configurées dans l'onglet Déploiements
- **Interfaces exclues** : Les définitions d'intégration ne font pas partie de l'import et de l'export
- **Maximum 4 responsables par type** : Jusqu'à 4 responsables métier et 4 responsables IT peuvent être importés/exportés
- **Champs du nombre d'utilisateurs en export uniquement** : `users_mode`, `users_year` et `users_override` sont gérés dans l'espace de travail
- **Statut en export uniquement** : Activez ou désactivez une application dans son espace de travail

### Résolution de problèmes

**Erreur « Le fichier n'est pas correctement formaté »** : Cela indique généralement un problème d'encodage. Assurez-vous que votre CSV est enregistré en **UTF-8** :

- **Dans LibreOffice** : Lors de l'ouverture d'un CSV, sélectionnez `UTF-8` dans le menu déroulant Jeu de caractères (pas « Japanese (Macintosh) » ni d'autres encodages). Lors de l'enregistrement, cochez « Modifier les paramètres de filtre » et choisissez UTF-8.
- **Dans Excel** : Enregistrer sous > CSV UTF-8 (délimité par des virgules).
- **Conseil général** : Si vous voyez des caractères illisibles (`?¿`, `ï»¿`) au début de votre fichier, l'encodage est incorrect.

### Exemple CSV

```csv
name;category;supplier_name;criticality;lifecycle;go_live_date;external_facing
Salesforce CRM;Line-of-business;Salesforce Inc;Critical;Active;2020-01-15;true
Microsoft 365;Productivity;Microsoft;high;active;2019-06-01;false
Custom ERP;lob;;Moderate;Active;2018-03-20;false
```

---

## Demander à l'assistant

[Kad](ai-assistant.md) lit la version, la date de mise en service, la date de fin de support et la date de retrait de chaque application. Il filtre, trie et regroupe les applications selon ces dates. Sa liste garde les applications retirées, alors que le rapport [Fins de support](end-of-support.md) ne garde que celles en service.

Kad lit le [logiciel suivi](#tracked-software) d'une application, avec ses versions et ses vulnérabilités. Dans un aperçu que vous approuvez, il choisit ce logiciel, cesse de le suivre, indique que l'application est développée en interne, ou change ses versions et ses alertes. Remplacer le logiciel ou cesser de le suivre ne s'annule pas, car ses versions sont retirées. Avec votre approbation, il réunit aussi à l'application une technologie ou un utilitaire qui est le même produit. Cela ne s'annule pas non plus.

Kad déclare aussi une technologie sur une application, ou la retire, avec sa version, sa version exacte et, si vous le demandez, sur les serveurs de déploiement de l'application. Il faut pour cela le droit de lire les applications et le niveau Membre sur l'infrastructure. Un Business Contributor ne le fait que sur les applications auxquelles il participe. Kad ne lie pas un système d'exploitation : renseignez-le sur la page du serveur. Chaque modification arrive sous forme d'aperçu que vous approuvez. Quand vous demandez à Kad de l'annuler, il remet exactement ce qu'il a changé. Une version créée au passage reste sur la technologie.

Kad lit les sociétés et départements d'une application et les modifie, chaque modification sous forme d'aperçu que vous approuvez. Il peut aussi choisir **Tout le groupe**. Retirer une société d'une application utilisée par tout le groupe garde les autres. Kad ne retire jamais la dernière société : dites-lui quelle société la remplace. Quand retirer une société modifie des interfaces ou des déploiements, son aperçu liste les interfaces et les déploiements qui perdent la société, ceux qui sont supprimés et les flux retirés d’instances d’interface. L'approuver les retire comme la fenêtre de [Retirer une société](#removing-a-company). Une telle modification ne peut pas être annulée : rajoutez la société par un nouvel aperçu.

Kad définit la catégorie, le cycle de vie et les méthodes d'accès d'une application par leur nom ou leur code. Il refuse une valeur qui n'est plus proposée, sauf si l'application l'a déjà, et liste les valeurs autorisées.

Avec le niveau Membre sur les applications, Kad crée, modifie et supprime un déploiement, avec les champs de l'onglet **Déploiements**, son nom et ses sociétés compris, un déploiement par aperçu. L'aperçu nomme le déploiement par son libellé et montre chaque champ qu'il modifie. Vous pouvez nommer un déploiement comme vous le diriez, par exemple « la production de la société A » : Kad prend, parmi les déploiements de cet environnement qui servent la société, celui qui a le moins de sociétés. Quand plusieurs sont à égalité, Kad les liste et vous demande lequel. Il refuse un déploiement qui a le même environnement, les mêmes sociétés et le même nom qu'un autre. Supprimer un déploiement qui sert des sociétés, ou lui retirer sa dernière société, le supprime avec ses rattachements de serveurs et ses flux d’interface : l'aperçu les compte, et la modification ne peut pas être annulée. Un déploiement partagé que des serveurs ou des instances d’interface utilisent encore n'est pas supprimé : Kad dit quoi retirer d'abord. Nommer des sociétés demande le droit de lire les sociétés. Quand un déploiement cesse de servir une société dont dépendent des instances d’interface (un déploiement partagé qui reçoit des sociétés compris), l'aperçu liste les flux retirés, et la modification ne peut pas être annulée. Pour ajouter un serveur, Kad nomme son déploiement de la même façon.

Demandez par exemple : « Ajoute PostgreSQL 16 à CheeseTrack et à ses serveurs », « Retire PostgreSQL 14 de CheeseTrack », « Quelles applications arrivent en fin de support dans les six mois ? » ou « Quelles applications déclarent PostgreSQL 14 ? »

---

## Conseils

- **Commencez par les apps critiques** : Documentez d'abord vos applications critiques pour le métier, puis descendez dans les niveaux de criticité.
- **Utilisez les suites pour regrouper** : Activez « Peut avoir des apps enfants » dans l'onglet Exploitation pour marquer une application comme une Suite qui regroupe les composants liés (ex. : modules SAP sous une Suite SAP).
- **Liez aux dépenses tôt** : Connectez les lignes OPEX, CAPEX et contrats dans l'onglet Relations pour voir l'image complète des coûts pour chaque application.
- **Maintenez les déploiements à jour** : L'onglet Déploiements alimente les pastilles d'environnement dans la liste : maintenez-le à jour pour une visibilité précise.
- **Dites qui utilise chaque application** : Choisissez ses sociétés et départements dans le panneau Propriétés. Le nombre d'utilisateurs est alors dérivé automatiquement et utilisé dans les rapports.
- **Exploitez le filtrage par catégorie** : Utilisez le filtre de la colonne Catégorie pour vous concentrer sur des types d'applications spécifiques (ex. : afficher uniquement les apps Métier, ou exclure les outils de Productivité).
- **Attachez les connaissances tôt** : Liez les runbooks et les documents d'architecture depuis l'onglet Vue d'ensemble pour que l'équipe sache où chercher lors des incidents.
- **Liez les tâches depuis l'un ou l'autre côté** : Ajoutez une tâche depuis Relations > Tâches, ou définissez le champ App / Service sur la tâche elle-même ; les deux affichent le même lien.
