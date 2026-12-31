# Paramètres de la cartographie

La page **Paramètres de la cartographie** vous permet de personnaliser les valeurs des menus déroulants utilisés dans toute la Cartographie. Ces listes contrôlent les options qui apparaissent lorsque les utilisateurs créent ou modifient des Applications, Interfaces, Actifs, Connexions et Sites. Les modifications ici s'appliquent à tous les utilisateurs de votre espace de travail.

Pour la lisibilité des cartes, les **Entités** et les **Rôles de serveur** incluent également un champ **Niveau du graphe** utilisé par le placement basé sur les rôles de la Carte des connexions.

## Où trouver cette page

- Module : **Cartographie**
- Chemin : **Cartographie > Paramètres**, dernière entrée du menu
- Autorisations :
  - Vous avez besoin au minimum de `settings:reader` pour consulter les onglets **Listes** et **Vulnérabilités**.
  - Vous avez besoin de `settings:admin` pour modifier les valeurs.
  - Vous avez besoin de `infrastructure:admin` pour voir les onglets **Netbox** et **GLPI**.

Vous ne voyez que les onglets que vos autorisations permettent. Si vous ne voyez pas l'entrée **Paramètres** dans le tiroir de la Cartographie, demandez à votre administrateur de vous accorder les autorisations appropriées. D'autres écrans appellent cette page les paramètres de l'IT.

## Organisation de la page

La page compte quatre onglets. Chacun a sa propre adresse : un lien ou un favori ouvre le bon onglet.

- **Listes** (`/it/settings/lists`) contient les valeurs des listes déroulantes décrites sur cette page.
- **Vulnérabilités** (`/it/settings/vulnerabilities`) dit quels systèmes d'exploitation comptent et quels e-mails partent. Il s'affiche quand les vulnérabilités sont suivies. Voir [Vulnérabilités](#vulnerabilities).
- **Netbox** (`/it/settings/netbox`) montre la dernière synchronisation et dit quels rôles, sites, systèmes d'exploitation et clusters Netbox correspondent aux vôtres. Vous vérifiez les objets et mettez à jour Kadratis dans [Import de l'inventaire](inventory-import.md#netbox). Voir [Synchronisation Netbox](netbox.md).
- **GLPI** (`/it/settings/glpi`) montre la dernière lecture de GLPI et dit quel site correspond à chaque lieu de GLPI. Voir [Sites](inventory-import.md#sites).

`/it/settings` ouvre le premier onglet que vous pouvez voir. L'ancienne adresse `/it/settings?tab=netbox` ouvre l'onglet **Netbox**. `/it/netbox` ouvre la vérification, dans **Import de l'inventaire**.

Les modifications s'enregistrent d'elles-mêmes. Un seul indicateur, dans l'en-tête de la page, dit si elles sont en cours d'enregistrement, enregistrées ou non enregistrées. Quand une liste est refusée, la raison s'affiche sous cette liste et la liste revient à ses valeurs enregistrées.

Dans l'onglet **Listes**, les listes sont regroupées en cinq sections repliables :

1. **Classifications et continuité**
2. **Sites**
3. **Serveurs et connexions**
4. **Applications, services et interfaces**
5. **Incidents**

Les listes des technologies sont dans deux sections : **Familles de technologies** et **Zones d'administration** sous **Serveurs et connexions**, **Types d'hébergement** sous **Sites**. Les autres écrans appellent cette page les paramètres de la cartographie.

Dans une section, les listes sont triées par nom, sauf les quatre catalogues de **Classifications et continuité**, qui gardent leur ordre métier. Chaque liste apparaît comme un panneau extensible, avec une courte indication de l'endroit où ses valeurs sont utilisées (par exemple, *Applications / Choix de la catégorie*). Quand les valeurs ne disent pas à quoi sert une liste, une icône d'information à côté de son nom le dit au survol. Cliquez sur un en-tête de panneau pour le développer et voir les valeurs. Le contenu de chaque section ne se charge que lorsque vous la développez pour la première fois, ce qui maintient la rapidité de la page même avec de nombreuses listes.

### Contrôles de l'éditeur

Chaque liste est un tableau : le nom, les colonnes propres à la liste, **Ne plus proposer**, puis deux icônes par ligne, **Traduire** et **Supprimer**. Les sous-réseaux n'ont pas de nom : un sous-réseau se reconnaît à son site et à son CIDR, et n'a pas d'icône **Traduire**.

- **Ajouter un élément**, sous le tableau, ajoute une ligne en bas de la liste, le curseur dans son nom. Son champ de nom affiche un exemple propre à la liste. Une ligne laissée vide n'est jamais enregistrée.
- Les valeurs gardent l'ordre affiché. Kadratis ne les trie pas.
- Un nom saisi s'enregistre peu après votre dernière frappe, ou quand vous quittez le champ. Une case cochée ou un choix s'enregistre aussitôt. Rien ne s'enregistre tant qu'une ligne de la liste enfreint une règle ci-dessous.
- Les zones d'administration et les catalogues de classification ont une poignée au début de chaque ligne : faites glisser une ligne par cette poignée pour la déplacer. Au clavier, placez le focus sur la poignée, appuyez sur Espace, déplacez la ligne avec les flèches et appuyez de nouveau sur Espace.
- Une valeur qui ne peut pas changer s'affiche comme une ligne de texte, sans case ni icône.

Pour les longues listes (plus de 25 lignes), le tableau virtualise les lignes, affichant environ 20 à la fois avec un défilement fluide et des en-têtes fixes.

### Les noms identifient les valeurs

Vous ne voyez et ne saisissez jamais que des **noms**. Kadratis génère un code interne stable à partir du nom lors du premier enregistrement d'une valeur et le conserve définitivement : renommer une valeur ne casse donc jamais les enregistrements qui l'utilisent. Ce code est visible des intégrateurs dans l'API et peut être utilisé dans les fichiers importés, mais l'export écrit les noms et l'import accepte l'un comme l'autre.

Parce que les noms identifient les valeurs, quelques règles s'appliquent au sein d'une liste :

- chaque valeur doit avoir un nom (un astérisque marque la colonne **Nom**), et deux valeurs ne peuvent pas porter le même nom (la casse n'est pas prise en compte), dans la liste ou tel qu'affiché dans votre langue ;
- un nom ne peut pas être identique au code interne d'une autre valeur de la même liste ;
- les noms des **Méthodes d'accès** ne peuvent contenir ni virgule ni point-virgule, car l'export les regroupe dans une seule cellule séparée par des virgules.

Une liste qui enfreint l'une de ces règles n'est pas enregistrée tant que vous ne l'avez pas corrigée ; la ligne indique ce qui ne va pas.

### Supprimer une valeur

**Supprimer** (l'icône de corbeille) efface sans confirmation une valeur que rien n'utilise. Lorsque des enregistrements référencent encore la valeur, Kadratis indique combien (applications, actifs, interfaces, connexions, sites, incidents, sous-réseaux…), avec un lien vers la liste filtrée lorsqu'une liste peut être filtrée sur ce champ, et propose **Ne plus proposer** à la place : la valeur reste visible sur les enregistrements qui l'utilisent déjà et n'est plus proposée pour les nouveaux. Le bouton **Ne plus proposer** de la boîte de dialogue coche la case pour vous. Une valeur utilisée n'est jamais supprimée, même via l'API.

Les valeurs intégrées que Kadratis gère lui-même (les quatre statuts de cycle de vie, les domaines Workgroup et N/A) ne peuvent être ni modifiées ni supprimées : elles portent la mention **Intégré**. Les zones réseau et types d'actif par défaut, ainsi que le fournisseur cloud Autre, peuvent être modifiés et retirés, mais pas supprimés : le serveur les recréerait.

### Traduire vos valeurs

Une liste affiche chaque valeur sous le nom que le reste de Kadratis affiche dans votre langue : la traduction saisie par votre espace de travail pour cette langue, sinon la traduction livrée avec Kadratis tant que la valeur garde son nom livré, sinon le nom lui-même. Un utilisateur francophone voit la zone réseau livrée Guest sous le nom « Invités », ici comme sur les enregistrements.

Saisir un nouveau nom dans la liste en fait le nom de base de la valeur. La traduction saisie par votre espace de travail pour votre langue disparaît, pour que le champ garde ce que vous avez saisi ; les traductions des autres langues restent. Saisir dans votre langue le nom que Kadratis livre pour une valeur livrée rend à la valeur son nom et ses traductions livrés.

L'icône **Traduire** ouvre les langues de la valeur : le nom de base (et la description, pour les zones d'administration et les niveaux de classification) ainsi qu'un champ par langue. Un champ laissé vide montre ce qui est affiché à la place, traduction livrée comprise. L'icône est mise en évidence quand la valeur a une traduction saisie par votre espace de travail. L'enregistrement des traductions ne modifie jamais le texte de base, et un nom traduit peut être utilisé dans les fichiers CSV et l'API au même titre que le nom lui-même ; c'est pourquoi il ne doit pas faire doublon avec une autre valeur de la liste.

### Rétablir les listes par défaut

**Rétablir les listes par défaut**, dans l'en-tête de l'onglet **Listes**, remet les listes aux valeurs livrées avec Kadratis, après confirmation. Il faut `settings:admin`. Les modifications pas encore enregistrées sont d'abord enregistrées.

- Chaque valeur livrée revient avec son nom et ses traductions livrés, de nouveau proposée, même si vous l'aviez renommée ou retirée ; une valeur livrée que vous avez supprimée revient aussi, sauf si une valeur que vous gardez porte maintenant son nom. Les traductions saisies par votre espace de travail pour elle disparaissent.
- Une valeur que vous avez ajoutée reste quand des enregistrements l'utilisent, telle quelle, après les valeurs livrées et dans son ordre d'avant. Une valeur que vous avez ajoutée et que rien n'utilise disparaît. Les sous-réseaux restent seulement quand des actifs les utilisent, avec les zones réseau dont ils ont besoin.
- Une zone d'administration que vous avez ajoutée et qui est conservée passe en dernier, comme la moins sensible : déplacez-la à sa place. Un niveau de classification conservé devient le moins critique, une vague de reprise conservée la dernière.
- Un nom livré qui entrerait en conflit avec une valeur conservée reste tel qu'il est.

Les enregistrements ne changent jamais : ils gardent leurs valeurs.

---

## Sites

### Fournisseurs cloud

Fournisseurs cloud utilisés par les serveurs et les sites (ex. : AWS, Azure, GCP).

Autre est une valeur intégrée. Elle peut être retirée, mais pas supprimée, et une liste enregistrée qui ne la contient pas la retrouve. AWS, Azure et GCP peuvent être supprimés.

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Actifs > panneau Propriétés > **Fournisseur cloud** (lecture seule, dérivé du site)
- Espace de travail Sites > Onglet Vue d'ensemble > **Fournisseur cloud** (lorsque le type d'hébergement est cloud)

### Types d'hébergement

Où sont hébergés les sites et les technologies. Valeurs par défaut : Sur site, Colocation, Cloud public, Cloud privé, SaaS.

**Colonnes** : Nom, Catégorie (**Sur site / colocation** ou **Cloud / SaaS**), Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Sites > Onglet Vue d'ensemble > Champ **Type d'hébergement**
- Espace de travail Technologies > panneau Propriétés > **Type d'hébergement**, et la fenêtre de nouvelle technologie. Voir [Technologies](technologies.md#type-dhebergement).

Un type utilisé par une technologie ne peut pas être supprimé : cochez plutôt **Ne plus proposer**.

La catégorie détermine quels champs apparaissent lors de la modification d'un Site :
- **Sur site / colocation** affiche Société d'exploitation et champs Datacenter
- **Cloud / SaaS** affiche Fournisseur cloud, Région et champs d'informations complémentaires

---

## Serveurs et connexions

### Zones d'administration

Les zones de votre modèle d'administration. Kadratis fournit les trois tiers du modèle d'administration en tiers, une bonne pratique reconnue :

- **Tier 0 (cœur de confiance)** : les annuaires comme Active Directory ou Entra ID, la PKI, les outils d'administration de l'identité, et les systèmes qui les hébergent.
- **Tier 1 (serveurs et applications)** : les serveurs métier, les applications, les bases de données et le middleware.
- **Tier 2 (postes de travail)** : les postes de travail et les équipements des utilisateurs.

Renommez-les, ajoutez les vôtres ou retirez-les selon votre politique d'administration ou votre modèle d'accès à privilèges. Les trois tiers apparaissent tant que la liste n'a jamais été enregistrée. Une fois la liste enregistrée, même vide, Kadratis ne les ajoute plus : ajoutez-les vous-même si vous en avez besoin.

L'ordre de la liste compte : la première zone est la plus sensible. Faites glisser une ligne par sa poignée pour la déplacer. Une nouvelle zone s'ajoute en bas, comme la moins sensible : déplacez-la ensuite à sa place. Une zone livrée affiche son nom et sa description dans votre langue tant que vous ne les modifiez pas. La page [Zones d'administration](administration-view.md) affiche les zones dans cet ordre et contrôle les actifs par rapport à la première zone encore proposée.

**Colonnes** : Nom, Groupe d'administrateurs, Description, Ne plus proposer

- **Groupe d'administrateurs** : le groupe de l'annuaire ou l'équipe qui administre la zone, par exemple « Admins du domaine ».

**Où c'est utilisé** :
- Espace de travail Actifs > panneau Propriétés > **Zone d'administration**
- Espace de travail Technologies > panneau Propriétés > **Zone d'administration**, pour les technologies de la famille **Annuaire et identité**
- **Cartographie > Zones d'administration**, qui compte les actifs et les services d'annuaire de chaque zone, lance les points de contrôle et affecte les zones en masse. Voir [Zones d'administration](administration-view.md).

Une zone qui n'est plus proposée reste sur les technologies et les actifs déjà placés dedans.

### Familles de technologies

Le genre de chaque technologie : base de données, hyperviseur, annuaire et identité, etc. La liste des technologies et les rapports regroupent les technologies par famille, et la page [Zones d'administration](administration-view.md) trouve les services d'annuaire par la famille **Annuaire et identité**.

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Technologies > en-tête et panneau Propriétés > **Famille**, et la fenêtre de nouvelle technologie

La famille **Système d'exploitation** désigne les systèmes d'exploitation : une technologie de cette famille ajoutée à un serveur qui n'en a pas devient son système d'exploitation. Voir [Technologies](technologies.md#systemes-dexploitation).

La liste par défaut a une famille **Réseau** pour les commutateurs, routeurs et répartiteurs de charge, et une famille **Sécurité** pour les pare-feu et passerelles VPN. **Sécurité** s'appelait auparavant **Réseau et sécurité**. Une liste que vous avez déjà modifiée garde ses familles et leurs noms. Un produit réseau adopté depuis le catalogue va alors dans l'ancienne famille **Réseau et sécurité**.

### Types de connexion

Catalogue à deux niveaux (catégorie et entrée) des protocoles de connexion, avec les ports courants.

**Colonnes** : Nom, Catégorie (ex. : Base de données, Accès distant), Ports courants, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Connexions > Sélecteur **Type de connexion**

Le champ **Ports courants** est en texte libre: vous pouvez saisir des ports uniques (`443`), des listes (`80, 443`), des plages (`9101-9103`), ou un mot comme `multiple`. Les types personnalisés livrés n'ont pas de port fixe : leur champ est vide, et le port est indiqué sur chaque connexion.

Une catégorie livrée, et les ports livrés écrits en toutes lettres (comme `multiple`), s'affichent dans votre langue. Les saisir dans votre langue les garde livrés.

Les catégories par défaut incluent : Application, Authentification, Sauvegarde, Base de données, Email, Partage de fichiers, Transfert de fichiers, Messagerie, Supervision, Services réseau, Accès distant, Réplication, Stockage, VPN / Tunnel, Générique.

### Domaines

Domaines Active Directory ou DNS des actifs. Les entrées intégrées ne peuvent pas être modifiées. Le suffixe DNS sert à calculer le nom de domaine complet (FQDN) de chaque actif.

**Colonnes** : Nom, Suffixe DNS, Forêt, Nombre de comptes, Nombre d'ordinateurs, Approbations, Ne plus proposer

- **Forêt** : la forêt Active Directory du domaine, telle qu'affichée dans Domaines et approbations Active Directory.
- **Nombre de comptes** et **Nombre d'ordinateurs** : le nombre de comptes utilisateurs et d'ordinateurs du domaine, tels que comptés dans Utilisateurs et ordinateurs Active Directory ou par un décompte des objets utilisateur et ordinateur du domaine. Nombres entiers uniquement.

Survolez les en-têtes **Forêt**, **Nombre de comptes** et **Nombre d'ordinateurs** pour savoir où trouver chaque valeur.
- **Approbations** : le bouton indique combien d'approbations a le domaine. Cliquez dessus pour lister les autres domaines avec lesquels il a une relation d'approbation, tels qu'affichés dans Domaines et approbations Active Directory. **Ajouter un domaine approuvé** en ajoute un ; choisissez son **Sens** : **sortante** (ce domaine approuve l'autre, dont les comptes peuvent accéder à ses ressources), **entrante** (l'autre domaine approuve celui-ci) ou **bidirectionnelle** (les deux). La boîte de dialogue montre aussi, en lecture seule, les approbations déclarées sur d'autres domaines envers celui-ci. Le bouton apparaît une fois le domaine enregistré, et demande au moins un autre domaine dans la liste.

**Où c'est utilisé** :
- Espace de travail Actifs > Onglet Réseau > Sélecteur **Domaine**
- Espace de travail Actifs > Onglet Réseau > **FQDN** (auto-calculé depuis hostname + suffixe DNS)
- **Cartographie > Zones d'administration** : domaines groupés par forêt, avec leurs approbations, leurs comptages et leurs contrôleurs de domaine. Voir [Zones d'administration](administration-view.md#services-dannuaire-et-domaines).

**Entrées système** (ne peuvent pas être modifiées ni supprimées, et s'affichent comme une ligne de texte) :
- **Workgroup**: Pour les actifs autonomes non joints à un domaine
- **N/A**: Pour les types d'actifs où l'appartenance au domaine ne s'applique pas (ex. : équipements réseau, baies)

**Comportement de remplissage automatique** : Lors de l'ajout d'un nouveau domaine, le suffixe DNS se remplit automatiquement à partir du nom que vous saisissez, jusqu'à ce que vous le modifiiez vous-même.

**Exemple** : Un domaine nommé « Corporate AD » avec le suffixe DNS `corp.example.com` produirait un FQDN de `hostname.corp.example.com` pour un actif avec le hostname `web-server-01`.

### Entités

Points de terminaison utilisés dans les connexions et les cartes (ex. : Utilisateurs internes, Internet, Réseaux partenaires, Systèmes externes). Le niveau du graphe fixe leur position par défaut sur la carte.

**Colonnes** : Nom, Niveau du graphe, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Connexions > Champs **Entité source** et **Entité cible**
- Carte des connexions > Les entités apparaissent comme des points de terminaison de flux et utilisent leur niveau du graphe pour le placement vertical (les entités par défaut sont Haut)

### Valeurs du niveau du graphe

Le niveau du graphe contrôle la bande verticale préférée dans la Carte des connexions lorsque le **Placement basé sur les rôles** est activé :

- **Haut** : Points de terminaison les plus exposés aux utilisateurs ou externes
- **Intermédiaire haut** : Couche applicative/service supérieure
- **Centre** : Couche intermédiaire neutre/par défaut
- **Intermédiaire bas** : Infrastructure de support
- **Bas** : Points de terminaison orientés données/stockage

### Types d'adresse IP

Types d'adresses IP des actifs. Utile pour distinguer différentes interfaces réseau comme les IP host, les interfaces de gestion et les réseaux de stockage.

**Colonnes** : Nom, Ne plus proposer

**Valeurs par défaut** : Host, IPMI, Management, iSCSI

**Où c'est utilisé** :
- Espace de travail Actifs > Onglet Réseau > Section **Adresses IP** > Menu déroulant **Type**

Les actifs peuvent avoir plusieurs adresses IP, chacune avec son propre type. Par exemple, un serveur physique peut avoir :
- Une IP **Host** pour le trafic applicatif
- Une IP **IPMI** pour la gestion hors bande
- Une IP **iSCSI** pour la connectivité réseau de stockage

### Zones réseau

Zones réseau utilisées pour classer les sous-réseaux et décrire la connectivité (ex. : LAN, DMZ, LAN industriel, WiFi, Cloud public, Invité, Management, Stockage, VPN).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Liste des sous-réseaux > Sélecteur **Zone réseau**
- Espace de travail Actifs > Onglet Réseau > **Zone réseau** (auto-remplie lorsqu'un sous-réseau est sélectionné)

### Sous-réseaux

Définissez les sous-réseaux avec la notation CIDR et, si besoin, leur VLAN. Chaque sous-réseau appartient à une zone réseau et à un site.

**Colonnes** : Site, CIDR, VLAN (1-4094), Zone réseau, Description, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Actifs > Onglet Réseau > Sélecteur **Sous-réseau**

**Règles de validation** :
- Chaque sous-réseau a besoin d'un site et d'une zone réseau
- Le CIDR doit être une notation IPv4 valide (ex. : `192.168.1.0/24`)
- Les numéros VLAN doivent être des nombres entiers entre 1 et 4094
- Les numéros CIDR et VLAN sont uniques par site (les mêmes valeurs peuvent exister à des sites différents)

Le champ qui enfreint une règle est marqué en rouge pendant la saisie, avec la règle sous sa colonne, et la liste s'enregistre dès que toutes les lignes les respectent. Un nouveau sous-réseau commence au premier site, dans la zone LAN, avec le curseur dans son CIDR.

**Auto-remplissage** : Lorsque vous sélectionnez un sous-réseau sur un actif, la zone réseau est automatiquement remplie depuis la configuration du sous-réseau.

### Rôles de serveur

Rôles attribués aux serveurs lors de la liaison avec les instances d'application (ex. : Serveur web, Serveur de base de données, Worker). Le niveau du graphe fixe leur position sur la carte des connexions.

**Colonnes** : Nom, Niveau du graphe, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Applications > Onglet Serveurs > Menu déroulant **Rôle** lors de la liaison d'un actif à une instance
- Carte des connexions > Bande de placement dérivée des rôles pour les serveurs et clusters

Exemples par défaut intégrés :
- `web`, `proxy` > **Haut**
- `app`, `cloud-service` > **Intermédiaire haut**
- `db` > **Bas**

### Types d'actif

Types logiques des serveurs et des actifs d'infrastructure (ex. : Serveur physique, Machine virtuelle, Conteneur, Serverless, Appliance). Les actifs physiques peuvent suivre les informations matérielles et de support.

**Colonnes** : Nom, Physique, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Actifs > panneau Propriétés > Champ **Type d'actif**
- Synchronisation Netbox > **Correspondances** > **Rôles Netbox > Type d'actif** (voir [Synchronisation Netbox](netbox.md))

---

## Applications, services et interfaces

### Méthodes d'accès

Modes d'accès des utilisateurs aux applications (ex. : Web, mobile, VDI).

**Colonnes** : Nom, Ne plus proposer

**Valeurs par défaut** : Web, Application installée localement, Application mobile, IHM propriétaire (interface industrielle), Terminal / CLI, VDI / Bureau distant, Borne

**Où c'est utilisé** :
- Espace de travail Applications > Onglet Technique et support > Champ multi-sélection **Méthodes d'accès**

**Conseil** : Personnalisez les méthodes d'accès pour correspondre à la manière dont votre organisation catégorise l'accès aux applications. Par exemple, ajoutez « Citrix » ou « Client léger » si ce sont des modes d'accès courants dans votre environnement.

### Catégories d'application

Catégories qui décrivent la finalité principale de chaque application ou service.

**Colonnes** : Nom, Ne plus proposer

**Valeurs par défaut** : Métier, Productivité, Sécurité, Analytique, Développement, Intégration, Infrastructure

**Où c'est utilisé** :
- Espace de travail Applications > Onglet Vue d'ensemble > Champ **Catégorie**
- Liste Applications > Colonne et filtre **Catégorie**

**Conseil** : Personnalisez les catégories pour correspondre à la terminologie de votre organisation. Par exemple, renommez « Métier » en « Applications métier » si c'est ainsi que votre équipe les désigne.

### Classifications et continuité

La première section de l'onglet **Listes** contient les niveaux utilisés pour classifier les applications, et les technologies dans leur onglet Conformité. Elle a une liste par catalogue, dans cet ordre, chacune enregistrée à part :

- **Criticité business** : les niveaux qu'une application peut recevoir. Chaque niveau a un nom, une description affichée sous le nom au moment du choix, une **durée maximale tolérable d'interruption (DMIA)** facultative en minutes entières (vide signifie aucune limite) et la case **Ne plus proposer**. La DMIA documente le niveau et déclenche un avertissement sur une application dont le RTO l'atteint ; c'est un attribut du niveau, pas une valeur saisie sur les applications.
- **Criticité cyber** : niveaux de conséquences indépendants.
- **Confidentialité des données** : le catalogue des classes de données, avec descriptions.
- **Vagues de reprise** : étapes ordonnées de restauration ; l'ordre n'est ni une gravité ni une estimation de durée.

**L'ordre est la position dans la liste.** Les catalogues de gravité vont du niveau le plus critique en haut au moins critique en bas ; les vagues de reprise suivent l'ordre de restauration. Faites glisser un niveau par sa poignée pour le déplacer ; la position détermine l'ordre de tri des listes, la règle du « niveau le plus élevé » utilisée par les interfaces et les connexions, et l'ordre des menus de sélection. **Ajouter un élément** ajoute un niveau en bas de la liste. Un catalogue compte au plus 100 niveaux.

Chaque catalogue garde au moins un niveau proposé : la case **Ne plus proposer** du dernier ne peut pas être cochée, et sa suppression est refusée.

**Modifier le catalogue ne modifie jamais les applications.** Une application enregistre le code de son niveau. Renommer un niveau, modifier sa description ou sa DMIA et réordonner le catalogue laissent chaque application sur le même niveau et n'invalident pas les revues. Un niveau encore utilisé par une application, une interface ou une connexion ne peut pas être supprimé ; cochez plutôt **Ne plus proposer** : il reste visible sur les enregistrements existants et n'est plus proposé pour les nouveaux.

Les codes sont générés à partir des noms et ne sont jamais affichés ; les règles de nommage ci-dessus s'appliquent.

Les niveaux business alimentent aussi la criticité opérationnelle des interfaces et des connexions. Les dérivations incomplètes sont signalées comme telles ; elles ne sont pas traitées comme le niveau le plus faible.

#### Confidentialité des données

La liste **Confidentialité des données** contient les classes de données utilisées par les applications et les interfaces. Kadratis livre quatre niveaux (Public, Interne, Confidentiel, Restreint) ; comme les autres niveaux, ils peuvent être renommés, retirés, ou supprimés tant que rien ne les utilise.

**Où c'est utilisé** :
- Espace de travail Applications > Onglet Conformité > Champ **Classification données**
- Espace de travail Interfaces > Panneau Propriétés > Champ **Classification données**
- Liste Applications > Colonne **Classification données**

### Modèles d'intégration

Modèles d'intégration utilisés par les jobs d'interface (ex. : API REST, Batch fichier, File d'attente, Staging BDD).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Jobs d'interface > Champ **Modèle**

### Modes d'authentification d'interface

Modes d'authentification des jobs d'interface (ex. : Compte de service, OAuth2, Clé API, Certificat).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Jobs d'interface > Champ **Mode d'authentification**

### Catégories de données d'interface

Catégories de données métier des interfaces (ex. : Master Data, Transactionnel, Reporting, Contrôle).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Espace de travail Interfaces > Champ **Catégorie de données**

### Formats de données d'interface

Formats de données des jobs d'interface (ex. : CSV, JSON, XML, IDoc, Binaire).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Jobs d'interface > Champ **Format produit**

### Protocoles d'interface

Ce catalogue contient les noms de protocoles tels que HTTP/REST, gRPC et SFTP.

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Seule la page des paramètres utilise cette liste. La modifier ne change aucune instance d'interface.

### Types de déclenchement d'interface

Types de déclenchement des jobs d'interface (ex. : Événementiel, Planifié, Temps réel, Manuel).

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Jobs d'interface > Champ **Type de déclencheur**

### Types d'interface { #interface-types }

Votre propre classement des interfaces. Le champ est facultatif. Vous pouvez renommer, ajouter et retirer toutes les valeurs ; une valeur utilisée ne peut pas être supprimée.

**Colonnes** : Nom, Ne plus proposer

**Valeurs par défaut** : Interne, Intragroupe, Client, Fournisseur, Banque, Réglementaire, Prestataire, Technique

**Où c'est utilisé** :
- Espace de travail Interfaces > Champ **Type d'interface**
- Liste Interfaces > Colonne et filtre **Type d'interface**
- Carte des interfaces > Filtre **Type d'interface**

### Statuts du cycle de vie

Options de cycle de vie communes aux applications, aux instances d'application, aux interfaces, aux instances d'interface et aux serveurs.

**Colonnes** : Nom, Ne plus proposer

**Statuts intégrés** : Proposé, Actif, Obsolète et Retiré sont des libellés dans votre langue, marqués **Intégré**. Ils ne peuvent être ni renommés, ni retirés, ni supprimés. Les statuts que vous ajoutez se modifient comme toute autre valeur.

**Où c'est utilisé** :
- Applications, instances d'application, interfaces, instances d'interface, actifs > Champs **Statut** et **Cycle de vie**

---

## Incidents

### Catégories d'incident

Catégories utilisées pour classer les entrées du registre des incidents.

**Colonnes** : Nom, Ne plus proposer

**Où c'est utilisé** :
- Incidents > Sélecteur **Catégorie**

---

## Vulnérabilités { #vulnerabilities }

L'onglet **Vulnérabilités** contient sept paramètres pour tout l'espace de travail. Chaque choix s'enregistre dès que vous le faites.

| Paramètre | Ce qu'il fait | Par défaut |
|---|---|---|
| **Systèmes d'exploitation** | Quand les vulnérabilités du système d'exploitation d'un serveur sont comptées et envoyées par e-mail. **Quand la version exacte est connue** : pour les serveurs dont la version exacte est renseignée et comparable, comme Windows Server. **Toujours** : pour tous les serveurs, Linux compris. **Jamais** : pour aucun serveur | **Quand la version exacte est connue** |
| **Sévérité** | La sévérité la plus basse envoyée par e-mail : **Critique**, **Élevée**, **Moyenne** ou **Faible** | **Élevée** |
| **Vulnérabilités à confirmer** | Si les e-mails comprennent les vulnérabilités que la version connue ou les sources ne permettent pas de trancher. Leur colonne **Correspondance** commence par « À confirmer » | Activé |
| **Prévenir quand personne n'est responsable** | Les personnes qui reçoivent les e-mails sur les technologies et les logiciels d'applications sans responsable IT dont le compte est actif. Chaque personne doit pouvoir lire l'infrastructure et avoir activé ses notifications par e-mail. Aucun e-mail ne part pour les utilitaires ni pour les paquets Linux | Personne |
| **Kad vérifie chaque import** | Si Kad répond à ce qu'il peut parmi les questions après chaque [import d'inventaire](inventory-import.md#kad). Désactivé, il vérifie quand vous le demandez. Ce paramètre s'affiche quand votre espace de travail a l'assistant | Activé |
| **Recenser les utilitaires lus dans l'inventaire** | Si l'[import de l'inventaire](inventory-import.md#utilities) recense les outils courants comme Chrome, 7-Zip ou les agents. Désactivé, il laisse les nouveaux de côté, et vos fiches actuelles restent | Activé |
| **Inclure les utilitaires dans les alertes de vulnérabilité** | Si les vulnérabilités de vos [utilitaires](utilities.md#alerts) comptent dans les listes, sur les fiches et sur le tableau de bord. Désactivé, elles restent visibles sur la fiche de chaque utilitaire et sur la page Vulnérabilités | Désactivé |

**Systèmes d'exploitation** vaut pour les systèmes d'exploitation dont personne n'a réglé les alertes. Quand quelqu'un a inclus ou exclu un système d'exploitation ou l'une de ses versions, ce choix reste. Voir [Serveurs dont la version exacte est connue](vulnerabilities.md#known-servers).

**Inclure les utilitaires dans les alertes de vulnérabilité** vaut pour les utilitaires dont personne n'a réglé les alertes. Quand quelqu'un a utilisé l'interrupteur d'un utilitaire ou de l'une de ses versions, ce choix reste. Activer ce paramètre n'annonce rien de ce qui a été publié avant.

**Sévérité**, **Vulnérabilités à confirmer** et **Prévenir quand personne n'est responsable**, sous **Notifications par e-mail**, ne changent que les e-mails. La page Vulnérabilités et les compteurs restent les mêmes. Une vulnérabilité connue comme exploitée est toujours envoyée. Voir [Notifications par e-mail](vulnerabilities.md#notifications-par-e-mail).

---

## Impact des modifications sur les données existantes

- **Les enregistrements existants conservent leur valeur**: Renommer ne modifie que ce que les utilisateurs voient, pas les données sous-jacentes.
- **Valeurs qui ne sont plus proposées** (**Ne plus proposer** coché) :
  - Restent valides pour les enregistrements qui les utilisent déjà.
  - Sont masquées des menus déroulants lors de la création de nouveaux enregistrements.
  - Apparaissent toujours lors de la modification si l'enregistrement utilise déjà cette valeur.
- **Nouvelles valeurs** deviennent immédiatement disponibles dans les menus déroulants concernés et sont validées côté serveur.

Cette approche vous permet de faire évoluer votre taxonomie au fil du temps sans casser les enregistrements existants.

---

## Référence rapide : quelle liste alimente quel champ

| Liste | Où c'est utilisé |
|-------|------------------|
| **Méthodes d'accès** | Applications (Onglet Technique et support > Méthodes d'accès) |
| **Catégories d'application** | Applications (Catégorie) |
| **Zones d'administration** | Actifs (panneau Propriétés > Zone d'administration), Technologies de la famille Annuaire et identité (panneau Propriétés > Zone d'administration), page Zones d'administration |
| **Fournisseurs cloud** | Actifs (Fournisseur), Sites (Fournisseur cloud) |
| **Types de connexion** | Connexions (Type de connexion) |
| **Domaines** | Actifs (Onglet Réseau > Domaine, FQDN), page Zones d'administration |
| **Entités** | Connexions (Entité source/cible), Carte des connexions (placement par niveau du graphe) |
| **Types d'hébergement** | Sites (Vue d'ensemble), Technologies (Type d'hébergement) |
| **Modèles d'intégration** | Jobs d'interface (Modèle) |
| **Modes d'authentification d'interface** | Jobs d'interface (Mode d'authentification) |
| **Catégories de données d'interface** | Interfaces (Catégorie de données) |
| **Formats de données d'interface** | Jobs d'interface (Format produit) |
| **Protocoles d'interface** | Paramètres uniquement |
| **Types de déclenchement d'interface** | Jobs d'interface (Type de déclencheur) |
| **Types d'interface** | Interfaces (Type d'interface) |
| **Catégories d'incident** | Incidents (Catégorie) |
| **Types d'adresse IP** | Actifs (Onglet Réseau > Adresses IP > Type) |
| **Statuts du cycle de vie** | Applications, instances d'application, interfaces, instances d'interface, actifs |
| **Zones réseau** | Sous-réseaux (Zone réseau), Actifs (auto-rempli depuis le sous-réseau) |
| **Sous-réseaux** | Actifs (Onglet Réseau > Adresses IP > Sélecteur de sous-réseau) |
| **Rôles de serveur** | Applications > Onglet Serveurs (rôle lors de la liaison actif-app), Carte des connexions (placement par niveau du graphe) |
| **Types d'actif** | Actifs (panneau Propriétés > Type d'actif), correspondances de rôles Netbox |
| **Familles de technologies** | Technologies (Famille), page Zones d'administration (services d'annuaire) |

---

## Conseils

- **Alignez les noms avec votre terminologie**: Revoyez les valeurs par défaut et renommez les valeurs pour correspondre à la manière dont votre organisation parle de ces concepts. Les enregistrements conservent leur lien avec la valeur ; seul le nom change.
- **Retirez progressivement**: Lors de la transition vers une nouvelle valeur, cochez **Ne plus proposer** sur l'ancienne plutôt que de la supprimer. Cela préserve les données historiques tout en orientant les utilisateurs vers les nouvelles options.
- **Coordonnez les classifications de données avec la sécurité**: Les modifications des classifications de données doivent être alignées avec vos politiques de sécurité de l'information. Consultez la conformité avant d'ajouter ou renommer les niveaux de classification.
- **Utilisez les ports courants comme documentation**: Le champ **Ports courants** des types de connexion est informatif. Remplissez-le pour aider les utilisateurs à comprendre quels ports chaque type de connexion utilise couramment.
- **Ajustez la lisibilité des cartes avec les niveaux**: Gardez les niveaux du graphe des entités et des rôles de serveur alignés avec vos couches d'architecture (edge, app, données) pour des dispositions de Carte des connexions plus claires.
