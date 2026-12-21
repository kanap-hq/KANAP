# Carte des interfaces

La Carte des interfaces montre comment les données circulent entre vos systèmes. Sur cette carte interactive, les nœuds représentent les applications et les liens représentent les interfaces. Vous choisissez les [instances](interfaces.md#instances) d'interface à afficher. Par défaut, la carte montre celles de production.

Quand vous ouvrez la carte depuis une interface, elle indique si celle-ci n'a aucune liaison ou si les filtres actuels la masquent. Le bouton **Environnements** ouvre alors l'onglet Environnements de l'interface.

## Où la trouver

Rendez-vous dans **Cartographie > Carte des interfaces** pour ouvrir la visualisation.

**Autorisations** : Vous avez besoin d'au moins `applications:reader` pour consulter la carte.

---

## Comprendre la visualisation

La carte cadre toutes les applications à l'ouverture et lorsqu'un filtre modifie les résultats. En vue métier, chaque rectangle indique le nom de l'application et son nombre d'interfaces. Les flèches indiquent le sens des échanges.

Dans **Libellé des liens**, choisissez **Code d'interface** (par défaut), **Référence** ou **Nom**. Si une interface n’a pas de code, sa référence s’affiche à la place, par exemple `INT-8`. Vous conservez le zoom et la sélection en changeant de libellé.

### Vue Métier vs Technique

Basculez entre les deux modes de vue avec le commutateur **Afficher les middlewares** dans la barre d'outils.

**Vue métier** (par défaut, commutateur désactivé) :

- Masque les applications middleware
- Indique quelles sources alimentent chaque destination. Si un lien enregistré couvre plusieurs trajets, choisissez-en un pour voir ses instances et ses connexions réseau. Le seul partage d’un middleware ne crée aucun lien entre deux applications.
- Idéale pour comprendre les flux de données métier

**Vue technique** (commutateur activé) :

- Affiche un nœud par déploiement, avec le nom de l'application et le [libellé](applications.md#deployments) du déploiement. Un déploiement qui sert uniquement de relais apparaît sous la forme d'un losange, symbole du middleware
- Trace un lien entre les deux déploiements de chaque configuration partagée et un lien par liaison privée
- Sur un lien utilisé par une seule liaison, indique le libellé de l'interface et son tronçon. Pour une configuration partagée par plusieurs liaisons, indique le nom de la demi-interface et le nombre d'usages
- Signale sur le lien si les déploiements se trouvent dans deux environnements différents (`QA → Production`) ou si le lien passe hors de l'environnement de rattachement de son instance
- Idéale pour comprendre l'architecture technique

Votre choix de libellé s'applique aux deux vues et aux exports SVG et PNG.

---

## Filtres

Tous les filtres se trouvent dans la barre d'outils au-dessus de la carte.

### Instances

Le bouton **Instances** permet de choisir les instances d'interface à afficher sur la carte. Il fonctionne comme dans la [liste des interfaces](interfaces.md#travailler-avec-la-liste).

- **Rattachement** désigne l'environnement des instances. La valeur par défaut est **Production**. Choisissez **Tous** pour afficher tous les environnements.
- **Utilise un déploiement de** sélectionne les instances dont au moins une liaison utilise un déploiement de l'environnement choisi.
- **Utilise un autre environnement que son rattachement** sélectionne les instances qui utilisent un déploiement hors de leur environnement.
- **Passage entre environnements** sélectionne les instances dont une liaison relie deux déploiements d'environnements différents.

Le bouton indique le nombre de filtres actifs. La sélection s'applique aussi au panneau latéral et aux connexions d'infrastructure associées.

### Cycle de vie

Cochez les statuts de cycle de vie des interfaces à afficher (Actif, Planifié, Obsolète, etc.). Par défaut sur **Actif**.

### Société

Choisissez une ou plusieurs sociétés pour n'afficher que les interfaces qui servent l'une d'elles, avec leurs applications. Les sociétés d'une interface sont celles auxquelles elle est restreinte, sinon celles calculées à partir de ses deux applications (voir [Sociétés d'une interface](interfaces.md#companies-of-an-interface)). Par défaut : **Toutes les sociétés**.

### Applications

Concentrer la carte sur des applications ou services spécifiques :

1. Cliquez sur le menu déroulant **Applications**
2. Choisissez une ou plusieurs options (regroupées sous **Applications** et **Services d'infrastructure**)
3. La carte filtre pour afficher uniquement les interfaces connectées à votre sélection

Lorsque vous choisissez au moins une application ici, le filtre **Profondeur** bascule automatiquement de **Tout** à **1** afin que vous ne voyiez que le voisinage immédiat.

### Profondeur

Limite le nombre de sauts à partir des applications sélectionnées à afficher :

- **Tout** : Afficher tous les nœuds connectés (pas de limite)
- **1-5** : Afficher uniquement les nœuds dans un rayon de N sauts des applications sélectionnées

Les nœuds middleware ne comptent pas comme un saut : le compteur de profondeur ne s'incrémente que lors de la traversée d'un nœud d'application principale.

Ce filtre ne prend effet que lorsque vous avez au moins une application sélectionnée ; sans sélection, la valeur est verrouillée sur **Tout**.

---

## Contrôles du graphe

Le panneau de contrôle sur le côté gauche de la carte fournit ces outils :

| Icône | Action | Description |
|-------|--------|-------------|
| Pause / Lecture | **Geler / dégeler** | Mettre en pause la simulation à forces pour positionner manuellement les nœuds |
| Réticule | **Centrage automatique** | Basculer le centrage automatique lors de la sélection de nœuds (mis en évidence lorsque activé) |
| Zoom + | **Zoom avant** | Augmenter le niveau de zoom |
| Zoom - | **Zoom arrière** | Diminuer le niveau de zoom |
| Grille | **Aligner sur la grille** | Aligner tous les nœuds sur une grille pour des dispositions plus propres |
| SVG | **Exporter en SVG** | Télécharger la vue actuelle comme image vectorielle |
| PNG | **Exporter en PNG** | Télécharger la carte entière au format PNG |

Les boutons gel et centrage automatique changent de couleur lorsqu'ils sont actifs, vous permettant de voir d'un coup d'œil s'ils sont activés ou non. Vous pouvez également zoomer avec la molette de la souris et faire un panoramique en cliquant et faisant glisser l'arrière-plan.

---

## Interagir avec la carte

### Sélectionner des nœuds

Cliquez sur un nœud d'application pour mettre en évidence ses connexions et ouvrir un panneau de détails sur la droite.

### Sélectionner des arêtes

Cliquez sur une arête d'interface pour voir les détails de l'interface dans le panneau latéral. Les arêtes ont une zone de clic invisible plus large, vous n'avez donc pas besoin de cliquer précisément sur la ligne.

### Faire glisser des nœuds

Faites glisser n'importe quel nœud pour le repositionner manuellement. Pendant que la simulation tourne, la disposition continue de s'ajuster autour du nœud déplacé. Lorsque la simulation est gelée, le nœud reste exactement où vous le placez.

### Effacer la sélection

Cliquez sur l'arrière-plan vide de la carte (ou **Fermer** dans le panneau latéral) pour fermer le panneau de détails.

### Liens directs

La carte prend en charge les paramètres URL pour partager des vues spécifiques :

| Paramètre | Description | Exemple |
|-----------|-------------|---------|
| `environment` | Présélectionner l'environnement de rattachement des instances (`all` pour tous les environnements) | `prod`, `dev`, `all` |
| `used_environment` | Présélectionner **Utilise un déploiement de** | `prod` |
| `outside_interface_instance_environment` | Cocher **Utilise un autre environnement que son rattachement** | `true` |
| `cross_environment` | Cocher **Passage entre environnements** | `true` |
| `lifecycles` | Pré-sélectionner les filtres de cycle de vie (séparés par virgules) | `active,planned` |
| `focusInterfaceId` | Mettre en évidence une interface. La carte renseigne ce paramètre à la sélection d'une interface pour la rouvrir au rechargement de la page ou à l'ouverture d'un lien partagé | `INT-1` |
| `companies` | Pré-sélectionner des sociétés (séparées par virgules) | UUIDs |
| `rootIds` | Pré-sélectionner les applications à mettre en avant (séparés par virgules) | UUIDs |
| `depth` | Définir la limite de profondeur | `1`, `2`, `all` |

**Exemple** : `/it/interface-map?environment=prod&rootIds=abc123&depth=2`

---

## Le panneau de détails

Lorsque vous sélectionnez un nœud ou une arête, un panneau latéral s'ouvre sur la droite avec les détails.

### Panneau Application

- **Description** : Ce que fait l'application
- **Éditeur** : Éditeur du logiciel
- **Criticité** : un niveau de criticité métier issu du catalogue de votre organisation, dans [Classifications et continuité](it-ops-settings.md#classifications-et-continuite). Les niveaux par défaut sont Critique, Élevée, Modérée et Faible
- **Serveurs** : Serveurs hébergeant cette app, regroupés par déploiement, chaque groupe titré par le [libellé](applications.md#deployments) du déploiement. Un cluster vient en premier, avec une icône de cluster et ses membres sous lui. Cliquez sur un nom de serveur pour ouvrir son espace de travail.
- **Responsables métier** et **Responsables IT** : Contacts responsables
- **Informations de support** : Contacts de support avec leurs rôles. Cliquez sur un nom de contact pour naviguer vers l'onglet Technique de l'application.
- **Ouvrir l'application** : Ouvre l'espace de travail de l'application

En vue technique, chaque nœud représente un déploiement. Son panneau affiche uniquement les serveurs de ce déploiement, ses **Rôles** dans les interfaces affichées (source, middleware, cible) et ses **Transformations internes**. Il s'agit des tronçons qui partent et aboutissent au même déploiement et que la carte ne trace pas.

### Panneau Interface

En vue métier, chaque lien représente une interface. Son panneau présente les informations suivantes.

- **Criticité**, **Route**, **Liaisons**, **Via middleware** (oui/non)
- Les instances retenues par le menu **Instances**. Chacune apparaît sous son nom ou celui de son environnement. Le panneau précise son rattachement, son cycle de vie, les environnements qu'elle utilise (**Utilise**) et les écarts éventuels, par exemple **Production utilisée hors production**. Cliquez sur une instance pour l'ouvrir dans l'onglet Environnements de son interface.
- **Connexions d'infrastructure** regroupe les connexions réseau associées aux liaisons de ces instances. Chaque carte indique la source, la destination, les protocoles ainsi que l'instance et le tronçon de chaque liaison desservie. La carte propose deux actions.
  - Cliquer sur **Ouvrir la connexion** pour ouvrir l'espace de travail de la connexion
  - Cliquer sur **Voir dans la carte des connexions** pour sauter à la topologie d'infrastructure, pré-focalisée sur la connexion
- **Ouvrir l'interface** : Ouvre l'espace de travail de l'interface

En vue technique, sélectionnez un lien pour voir ses déploiements, ses points de terminaison et le nom du job, s'il est renseigné. Le panneau affiche les valeurs partagées une seule fois. Il présente jusqu'à dix usages, chacun avec son interface, son instance, son environnement, son tronçon et ses éventuels écarts entre environnements. Il indique le nombre d'usages restants. Sélectionnez un usage pour ouvrir son instance. Les connexions réseau figurent sous la liste.

Sans accès en lecture à l'infrastructure, les panneaux indiquent que les connexions réseau et les serveurs ne sont pas lisibles.

---

## Conseils

- **Commencez par la production** pour voir vos intégrations les plus critiques. La carte s'ouvre sur les instances de production.
- **Concentrez-vous sur des apps spécifiques** : Choisissez quelques apps dans le filtre Applications et utilisez la profondeur 1 ou 2 pour explorer le voisinage d'une application sans le paysage complet.
- **Basculez en vue Technique** : Lors du dépannage, activez **Afficher les middlewares** pour voir le chemin de données réel à travers les plateformes d'intégration.
- **Exportez pour la documentation** : Utilisez SVG pour créer des diagrammes d'architecture vectoriels, ou PNG lorsque vous avez besoin d'une image matricielle.
- **Alignez pour la clarté** : Après avoir glissé les nœuds en position, utilisez **Aligner sur la grille** pour créer des dispositions plus propres et mieux alignées.
- **Liens directs pour le partage** : Copiez l'URL après avoir défini les filtres pour partager des vues spécifiques avec des collègues.
- Pour **consulter la Carte des connexions** et examiner la topologie réseau de la connexion choisie, cliquez sur **Voir dans la carte des connexions** dans la section Connexions d'infrastructure.
