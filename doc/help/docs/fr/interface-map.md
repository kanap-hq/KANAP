# Carte des interfaces

La Carte des interfaces est une représentation interactive des échanges entre vos applications. Elle propose deux vues :

- **Flux** montre les flux que vous décrivez entre vos applications, déployés ou non.
- **Instances** montre les [instances](interfaces.md#instances) de ces flux, entre les déploiements réellement utilisés.

Vous pouvez commencer par les flux seuls, puis documenter les instances des interfaces qui en ont besoin.

Quand vous ouvrez la carte depuis une interface, elle s'ouvre sur les flux. Si elle ne peut pas dessiner l'interface, elle dit pourquoi : elle n'a pas encore de flux complet, ou les filtres actuels la masquent. Le bouton **Flux** ouvre alors l'onglet Flux de l'interface. Depuis une connexion réseau, la carte s'ouvre sur l'instance concernée.

## Où la trouver

Rendez-vous dans **Cartographie > Carte des interfaces** pour ouvrir la visualisation.

**Autorisations** : Vous avez besoin d'au moins `applications:reader` pour consulter la carte.

---

## Comprendre la visualisation

La carte cadre toutes les applications à l'ouverture et lorsqu'un filtre modifie les résultats. Dans la vue Flux, chaque rectangle indique le nom de l'application et son nombre d'interfaces. Les flèches indiquent le sens des échanges.

Dans **Libellé des liens**, choisissez **Code d'interface** (par défaut), **Référence** ou **Nom**. Si une interface n’a pas de code, sa référence s’affiche à la place, par exemple `INT-8`. Vous conservez le zoom et la sélection en changeant de libellé.

### Flux et Instances

Choisissez la vue au début de la barre située au-dessus de la carte.

**Flux** (par défaut) :

- Affiche un rectangle par application, et un lien par flux, de sa source à sa cible
- Dessine tous les flux complets des interfaces affichées, même sans instance documentée
- Avec **Afficher les middlewares**, fait passer chaque flux par ses applications middleware, représentées par des losanges. Un flux qui passe par un middleware sans le nommer porte la mention **Via middleware** sur son lien
- Idéale pour comprendre et présenter les flux de données métier

**Instances** :

- Affiche un nœud par déploiement, avec le nom de l'application et le [libellé](applications.md#deployments) du déploiement. Un déploiement qui sert uniquement de relais apparaît sous la forme d'un losange, symbole du middleware
- Trace un lien entre les deux déploiements de chaque configuration partagée, et un lien par tronçon d’une instance qui ne partage rien
- Sur un lien utilisé par une seule instance, indique le libellé de l'interface et son tronçon. Pour une configuration partagée par plusieurs instances, indique le nom de la demi-interface et le nombre de ces instances
- Signale sur le lien si les déploiements se trouvent dans deux environnements différents (`QA → Production`) ou si le lien passe hors de l'environnement de son instance
- Idéale pour vérifier ce qui tourne dans chaque environnement et pour diagnostiquer un incident

Les applications choisies et les autres filtres vous suivent d'une vue à l'autre.

Votre choix de libellé s'applique aux deux vues et aux exports SVG et PNG.

---

## Filtres

Toutes les options se trouvent dans une seule barre au-dessus de la carte. **Environnement** et **Déploiements** apparaissent uniquement dans la vue Instances : un flux est décrit une fois pour tous les environnements.

### Environnement

Choisissez l’environnement des instances d’interface à afficher sur la carte. La valeur par défaut est **Prod**. Choisissez **Tous** pour afficher tous les environnements.

### Déploiements

Affinez les instances selon l’emplacement de leurs déploiements, comme dans la [liste des interfaces](interfaces.md#travailler-avec-la-liste) :

- **Au moins un dans un autre environnement** : les instances dont un déploiement est hors de leur environnement
- **Tronçon entre deux environnements** : les instances dont un tronçon va d’un environnement à un autre
- **Au moins un en Prod**, et de même pour chaque environnement : les instances qui y utilisent un déploiement

La sélection s'applique aussi au panneau latéral et aux connexions d'infrastructure associées.

### Type d'interface

Cochez un ou plusieurs [types d'interface](it-ops-settings.md#interface-types) pour n'afficher que leurs interfaces, avec leurs applications. **Non défini** affiche les interfaces sans type. Par défaut : **Tous les types**.

### Cycle de vie

Cochez les statuts de cycle de vie des interfaces à afficher (Actif, Planifié, Obsolète, etc.). Par défaut sur **Actif**.

### Société

Choisissez une ou plusieurs sociétés pour n'afficher que les interfaces qui servent l'une d'elles, avec leurs applications. Dans la vue Flux, une interface apparaît quand elle sert la société, comme dans la [liste des interfaces](interfaces.md#travailler-avec-la-liste). Dans la vue Instances, la carte examine chaque instance : une interface qui a une instance pour la société A et une autre pour la société B apparaît pour les deux, chaque fois avec son propre trajet. Quand une société est choisie, les panneaux de la carte nomment les sociétés desservies. Par défaut : **Toutes les sociétés**.

### Applications

Concentrer la carte sur des applications ou services spécifiques :

1. Cliquez sur le menu déroulant **Applications**
2. Choisissez une ou plusieurs options (regroupées sous **Applications** et **Services d'infrastructure**)
3. La carte filtre pour afficher uniquement les interfaces connectées à votre sélection

Dans la vue Instances, la liste propose les déploiements de chaque application.

Lorsque vous choisissez au moins une application ici, le filtre **Profondeur** bascule automatiquement de **Tout** à **1** afin que vous ne voyiez que le voisinage immédiat.

### Profondeur

Limite le nombre de sauts à partir des applications sélectionnées à afficher :

- **Tout** : Afficher tous les nœuds connectés (pas de limite)
- **1-5** : Afficher uniquement les nœuds dans un rayon de N sauts des applications sélectionnées

Les nœuds middleware ne comptent pas comme un saut : le compteur de profondeur ne s'incrémente que lors de la traversée d'un nœud d'application principale.

Ce filtre demande au moins une application. Tant que vous n’en choisissez pas, la valeur reste sur **Tout**.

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

Cliquez sur une arête d'interface pour voir les détails de l'interface dans le panneau latéral. Quand le lien passe par un middleware, la carte met en évidence tout le trajet, de la source aux cibles qu'elle alimente. Les arêtes ont une zone de clic invisible plus large, vous n'avez donc pas besoin de cliquer précisément sur la ligne.

### Faire glisser des nœuds

Faites glisser n'importe quel nœud pour le repositionner manuellement. Pendant que la simulation tourne, la disposition continue de s'ajuster autour du nœud déplacé. Lorsque la simulation est gelée, le nœud reste exactement où vous le placez.

### Effacer la sélection

Cliquez sur l'arrière-plan vide de la carte (ou **Fermer** dans le panneau latéral) pour fermer le panneau de détails.

### Liens directs

La carte prend en charge les paramètres URL pour partager des vues spécifiques :

| Paramètre | Description | Exemple |
|-----------|-------------|---------|
| `view` | Choisir la vue : `flows` (Flux) ou `instances` | `instances` |
| `middleware` | Activer **Afficher les middlewares** dans la vue Flux | `1` |
| `environment` | Présélectionner **Environnement** (`all` pour tous les environnements) | `prod`, `dev`, `all` |
| `used_environment` | Présélectionner **Au moins un en** pour un environnement, dans **Déploiements** | `prod` |
| `outside_interface_instance_environment` | Présélectionner **Au moins un dans un autre environnement** | `true` |
| `cross_environment` | Présélectionner **Tronçon entre deux environnements** | `true` |
| `lifecycles` | Pré-sélectionner les filtres de cycle de vie (séparés par virgules) | `active,planned` |
| `focusInterfaceId` | Mettre en évidence une interface. La carte renseigne ce paramètre à la sélection d'une interface pour la rouvrir au rechargement de la page ou à l'ouverture d'un lien partagé | `INT-1` |
| `companies` | Pré-sélectionner des sociétés (séparées par virgules) | UUIDs |
| `rootIds` | Pré-sélectionner les applications à mettre en avant (séparés par virgules) | UUIDs |
| `depth` | Définir la limite de profondeur | `1`, `2`, `all` |

**Exemple** : `/it/interface-map?rootIds=abc123&depth=2`

Sans `view`, une adresse qui vise une instance, un déploiement ou un environnement autre que Prod ouvre la vue Instances. Les liens que vous avez déjà partagés restent valables.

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
- **Messages** : ce que l’application reçoit, envoie et, pour un middleware, relaie. Cliquez sur un message pour ouvrir son mappage. Quand une société est choisie dans le filtre, le panneau nomme aussi les sociétés desservies
- **Ouvrir l'application** : Ouvre l'espace de travail de l'application

Dans la vue Instances, chaque nœud représente un déploiement. Son panneau affiche uniquement les serveurs de ce déploiement, ses **Rôles** dans les interfaces affichées (source, middleware, cible) et ses **Transformations internes**. Il s'agit des tronçons qui partent et aboutissent au même déploiement et que la carte ne trace pas.

### Panneau Interface

Dans la vue Flux, chaque lien représente un flux d'une interface. Son panneau présente les informations suivantes.

- Les applications source et cible, la **Criticité**, la **Route** et le **Middleware** quand le flux le nomme
- **Messages** : les messages qui transitent sur ce lien. Cliquez sur l’un d’eux pour ouvrir son mappage
- **Sociétés** : les sociétés desservies, quand une société est choisie dans le filtre
- **Ouvrir l'interface** : ouvre l'espace de travail de l'interface
- **Voir les instances** : ouvre la vue Instances sur cette interface, si elle en a. Si aucune ne tourne dans l'environnement choisi, la carte affiche tous les environnements

Dans la vue Instances, sélectionnez un lien pour voir ses déploiements, ses points de terminaison et le nom du job, s'il est renseigné. Le panneau affiche les valeurs partagées une seule fois. Il présente jusqu'à dix usages, chacun avec son interface, son instance, son environnement, son tronçon et ses éventuels écarts entre environnements. Il indique le nombre d'usages restants. Sélectionnez un usage pour ouvrir son instance. Les messages et les connexions réseau figurent dans le même panneau. Chaque carte de connexion indique la source, la destination, les protocoles ainsi que les instances et les tronçons desservis. **Ouvrir la connexion** ouvre l'espace de travail de la connexion. **Voir dans la carte des connexions** ouvre la topologie d'infrastructure, centrée sur la connexion.

Sans accès en lecture à l'infrastructure, les panneaux indiquent que les connexions réseau et les serveurs ne sont pas lisibles.

---

## Conseils

- **Commencez par les flux** : la vue Flux suffit pour partager la circulation des données entre applications. Documentez les instances là où le détail technique compte.
- **Concentrez-vous sur des apps spécifiques** : Choisissez quelques apps dans le filtre Applications et utilisez la profondeur 1 ou 2 pour explorer le voisinage d'une application sans le paysage complet.
- **Passez à la vue Instances** : lors d'un dépannage, elle montre les déploiements, les jobs et les connexions réseau d'un flux.
- **Exportez pour la documentation** : Utilisez SVG pour créer des diagrammes d'architecture vectoriels, ou PNG lorsque vous avez besoin d'une image matricielle.
- **Alignez pour la clarté** : Après avoir glissé les nœuds en position, utilisez **Aligner sur la grille** pour créer des dispositions plus propres et mieux alignées.
- **Liens directs pour le partage** : Copiez l'URL après avoir défini les filtres pour partager des vues spécifiques avec des collègues.
- Pour **consulter la Carte des connexions** et examiner la topologie réseau de la connexion choisie, cliquez sur **Voir dans la carte des connexions** dans la section Connexions d'infrastructure.
