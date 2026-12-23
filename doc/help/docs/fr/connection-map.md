# Carte des connexions

La Carte des connexions est une visualisation interactive de la topologie de votre réseau d'infrastructure. Les serveurs, clusters et entités externes apparaissent comme des nœuds ; les connexions entre eux sont les arêtes. Utilisez-la pour explorer les dépendances, tracer les chemins de connexion et exporter des diagrammes pour la documentation d'architecture ou les revues de sécurité.

## Où la trouver

Rendez-vous dans **Cartographie > Carte des connexions** pour ouvrir la visualisation.

**Autorisations** : Vous avez besoin d'au moins `applications:reader` pour consulter la carte.

---

## Comprendre la visualisation

La carte utilise une disposition de graphe à forces dirigées où :

- **Les nœuds** représentent les serveurs, clusters ou entités externes
- **Les arêtes** représentent les connexions entre composants d'infrastructure
- **Les couleurs** indiquent le type d'hébergement (sur site, cloud) ou le type de nœud
- **Le placement par rôle** (activé par défaut) conserve la disposition à forces mais pousse les nœuds dans des bandes hiérarchiques de haut en bas

La carte affiche tous les nœuds à l'écran à l'ouverture et quand un filtre change le résultat.

### Types de nœuds

| Type | Forme | Couleur de bordure | Description |
|------|-------|--------------------|-------------|
| **Serveurs** | Rectangle arrondi | Vert (sur site) ou bleu (cloud) | Instances d'infrastructure individuelles (VM, conteneurs, etc.) |
| **Clusters** | Rectangle arrondi, bordure pointillée | Cyan | Groupes de serveurs agissant comme une seule unité logique |
| **Entités** | Pastille / forme stade | Orange | Points de terminaison logiques (systèmes externes, services SaaS) |

Un cluster amène ses membres en service : chacun est un nœud serveur, relié au cluster par une ligne pointillée. Voir [Visualisation des clusters](#cluster-visualization).

---

## Filtres

Toutes les options se trouvent dans une seule barre au-dessus de la carte.

### Environnement

Choisissez l'environnement que montre la carte. Par défaut sur **Prod**. Une connexion apparaît dès que l'une de ses extrémités est un serveur ou un cluster de cet environnement. Une connexion entre deux entités suit les équipements qu'elle traverse, et apparaît dans tous les environnements si elle n'en indique aucun. Choisissez **Tous** pour afficher toutes les connexions.

### Cycle de vie

Cochez les statuts de cycle de vie des connexions à afficher (Actif, Planifié, Obsolète, etc.). Par défaut sur **Actif**.

### Applications

Choisissez une ou plusieurs applications pour voir les connexions des serveurs sur lesquels elles s'exécutent, dans l'environnement choisi. La liste contient les applications qui y ont un serveur. Une application affectée à un cluster apporte le cluster et ses membres. Par défaut sur **Toutes les applications**.

### Serveurs

Choisissez les serveurs, clusters ou entités à mettre en avant, regroupés par type. Si des applications sont choisies, la carte part de leurs serveurs et de ceux que vous choisissez ici. Par défaut sur **Tous les serveurs**.

Le champ affiche les éléments sélectionnés en texte. Quand ils ne tiennent pas, il se termine par **+N**, et le survol du champ les montre tous. Ouvrez le champ et décochez un élément pour le retirer.

### Profondeur

Limite l'étendue de la carte autour des applications et des serveurs choisis :

- **Tout** : Afficher toutes les connexions (sans limite)
- **0** : Afficher les éléments sélectionnés, leurs clusters, les entités auxquelles ils sont reliés et les connexions entre eux
- **1-5** : Afficher les connexions dans un rayon de N étapes autour des éléments sélectionnés

Une connexion est toujours affichée en entier, avec les équipements qu'elle traverse, et compte pour une étape. Traverser un pare-feu n'amène pas ses autres connexions : choisissez le pare-feu dans **Serveurs** pour les voir.

La profondeur passe de **Tout** à **1** quand vous choisissez une première application ou un premier serveur. D'ici là, elle reste sur **Tout**.

---

## Options d'affichage

### Libellé des liens

Choisissez ce qu'affichent les liens : **Ports** (par défaut), **Référence** ou **Nom**. Ce choix conserve le zoom, la sélection et la position des nœuds. Les exports portent les mêmes libellés.

### Afficher les connexions multi-serveurs

Bascule la visibilité des connexions multi-serveurs (connexions impliquant plus de deux serveurs dans une topologie maillée). Activé par défaut.

### Afficher les couches de connexion

Lorsque activé (par défaut), chaque leg d'une connexion multi-leg est rendu comme sa propre arête, vous permettant de voir comment elle est routée à travers les points intermédiaires. Lorsque désactivé, les connexions sont rendues comme de simples arêtes source-vers-destination.

### Placement par rôle

Lorsque activé (par défaut), la carte conserve sa disposition à forces mais ajoute un guidage hiérarchique vertical :

- Bandes **Haut / Supérieur / Centre / Inférieur / Bas**
- **Les serveurs** utilisent les assignations de rôles configurées dans les paramètres Cartographie
- **Les entités** utilisent leur **Niveau du graphe** configuré (par défaut Haut)
- **Les serveurs non assignés** retombent au Centre
- **Les clusters** utilisent les rôles qui leur sont affectés, sinon le niveau de plus haute priorité de leurs membres. Un membre prend aussi les rôles de son cluster

Utilisez cette bascule lorsque vous voulez une vue de topologie qui se lit comme des niveaux d'architecture (composants en façade en haut, magasins de données en bas). Le paramètre est uniquement par session et se réinitialise au rechargement de la page.

---

## Contrôles du graphe

Le panneau de contrôle sur le côté gauche de la carte fournit ces outils :

| Contrôle | Action | Description |
|----------|--------|-------------|
| Pause / Lecture | **Geler / dégeler** | Mettre en pause la simulation à forces pour positionner manuellement les nœuds |
| Réticule | **Centrage automatique** | Basculer le centrage automatique lors de la sélection de nœuds (mis en évidence lorsque activé) |
| Zoom + | **Zoom avant** | Augmenter le niveau de zoom |
| Zoom - | **Zoom arrière** | Diminuer le niveau de zoom |
| Grille | **Aligner sur la grille** | Aligner tous les nœuds sur une grille pour des dispositions plus propres |
| SVG | **Exporter en SVG** | Télécharger la vue actuelle comme image vectorielle |
| PNG | **Exporter en PNG** | Télécharger la carte entière au format PNG |

Vous pouvez également zoomer avec la molette de la souris et faire un panoramique en cliquant et faisant glisser l'arrière-plan.

---

## Interagir avec la carte

### Sélectionner des nœuds

Cliquez sur un nœud serveur ou cluster pour mettre en évidence ses connexions et ouvrir un panneau de détails affichant :

- **Type de serveur**, **Site du serveur**, **Système d'exploitation**, **Segment réseau**, **Adresse IP**, **Cluster**
- **Applications affectées** : Apps s'exécutant sur ce serveur, regroupées par environnement. Quand un environnement contient plusieurs déploiements d'une app, son [libellé](applications.md#deployments) suit le nom de l'app. Sur un membre, une app affectée à son cluster s'affiche « via » le nom du cluster. Cliquez sur un nom d'app pour l'ouvrir.
- Bouton **Ouvrir le serveur** ou **Voir le cluster** pour ouvrir l'espace de travail. **Voir le cluster** ouvre le cluster sur son onglet **Exploitation**, où se gèrent ses membres

Le panneau liste chaque adresse IP du serveur. Le segment réseau est la zone réseau du sous-réseau de la première adresse IP. Sur un membre, **Cluster** nomme chaque cluster auquel il appartient, et chaque nom ouvre ce cluster.

Cliquez sur un nœud entité pour voir son type et son environnement.

### Sélectionner des arêtes

Cliquez sur une connexion pour mettre en évidence tout son trajet, d'une extrémité à l'autre, à travers chaque équipement traversé. Le panneau affiche :

- Les points de la connexion, dans l'ordre (par exemple `PAR-FW-01 → GOU-FW-01 → PAR-SQL-CL01`)
- **Objet**, **Protocoles**, **Ports usuels**, **Criticité**
- **Topologie** : Serveur à serveur ou Multi-serveur
- Bouton **Ouvrir la connexion** pour ouvrir l'espace de travail de la connexion
- La section **Interfaces associées** indique les interfaces applicatives qui utilisent cette connexion. Chaque carte indique l'interface, le tronçon et l'instance. Si le lien appartient à une configuration partagée, les instances qui l'utilisent sont listées sous celle-ci. La carte propose deux actions.
  - Cliquer sur **Ouvrir l'interface** pour consulter l'interface
  - Cliquer sur **Voir dans la carte des interfaces** pour retrouver l'interface dans son contexte, dans l'environnement de son instance

### Faire glisser des nœuds

Faites glisser n'importe quel nœud pour le repositionner. Pendant que la simulation tourne, la disposition s'ajuste autour du nœud déplacé. Lorsque la simulation est gelée, faire glisser déplace le nœud librement sans affecter les autres.

---

## Liens directs

La carte prend en charge les paramètres URL pour partager des vues spécifiques :

| Paramètre | Description | Exemple |
|-----------|-------------|---------|
| `environment` | Présélectionner **Environnement** (`all` pour tous les environnements) | `prod`, `qa`, `all` |
| `lifecycles` | Pré-sélectionner les filtres de cycle de vie (séparés par virgules) | `active,planned` |
| `focusConnectionId` | Mettre en évidence une connexion. La carte renseigne ce paramètre à la sélection d'une connexion pour la rouvrir au rechargement de la page ou à l'ouverture d'un lien partagé | `CONN-1` |
| `applicationIds` | Présélectionner des applications (séparées par virgules) | UUIDs |
| `rootIds` | Pré-sélectionner serveurs/clusters/entités à mettre en avant (séparés par virgules) | UUIDs |
| `depth` | Définir la limite de profondeur | `0`, `1`, `all` |

**Exemple** : `/it/connection-map?environment=prod&rootIds=abc123&depth=1`

Quand les filtres masquent la connexion d'un lien, la carte l'indique et propose de l'ouvrir.

---

## Visualisation des clusters { #cluster-visualization }

Les clusters apparaissent comme des nœuds distincts avec une bordure cyan pointillée :

- Un cluster sur la carte montre ses membres en service, reliés à lui par des lignes pointillées, même quand aucune connexion ne les nomme. Une connexion sur le cluster vaut pour chacun d'eux. Voir [Connexions sur un cluster](connections.md#connections-on-a-cluster)
- Au-delà de dix membres, les membres qu'aucune connexion ne nomme sont repliés. Le cluster affiche **+N** après son environnement, et son infobulle donne le nombre de membres masqués. Un membre choisi dans **Serveurs** reste toujours affiché
- Un membre choisi dans **Serveurs** amène les connexions de ses clusters : ses clusters comptent aussi comme choisis
- Les membres gardent leurs propres connexions en plus de celles du cluster

---

## Configurer les niveaux du graphe

Vous pouvez contrôler où les nœuds tendent à apparaître verticalement en modifiant les niveaux dans **Cartographie > Paramètres** :

- Liste **Rôles serveur** : définir le Niveau du graphe pour chaque rôle (ex. : Web = Haut, BD = Bas)
- Liste **Entités** : définir le Niveau du graphe pour chaque type d'entité (les entités sont par défaut au niveau Haut)

Les changements de niveau prennent effet au prochain chargement des données de la carte.

---

## Conseils

- **Partez des applications** : Choisissez une application dans **Applications** pour voir ses connexions sans connaître les noms de ses serveurs.
- **Suivez une connexion** : Sélectionnez une connexion pour faire ressortir tout son trajet, puis copiez l'adresse pour la partager.
- **Exportez pour la documentation d'architecture** : SVG produit des diagrammes réseau vectoriels adaptés à la documentation ; PNG produit une image matricielle haute résolution.
- **Activez les couches pour le dépannage** : Activez **Afficher les couches de connexion** pour voir exactement comment les connexions multi-leg sont routées dans votre infrastructure.
- **Utilisez les niveaux de rôles pour les vues d'architecture** : Gardez **Placement par rôle** activé lors de la présentation de diagrammes d'architecture en couches.
- **Recoupez avec la Carte des interfaces** : Utilisez **Voir dans la carte des interfaces** dans le panneau des interfaces associées pour voir quelles interfaces métier dépendent d'une connexion d'infrastructure donnée.
- **Alignez et gelez avant d'exporter** : Après avoir positionné les nœuds, gelez la disposition et utilisez **Aligner sur la grille** pour produire la sortie la plus propre.
