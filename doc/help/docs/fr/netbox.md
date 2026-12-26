# Synchronisation Netbox

[Netbox](https://netboxlabs.com/docs/netbox/) décrit votre infrastructure physique et virtuelle : équipements, machines virtuelles, baies, sites, adresses. Kadratis lit cet inventaire et maintient ses actifs en phase avec lui.

Le partage des rôles est volontaire. Netbox reste la référence pour les équipements qu'il décrit : le nom, le numéro de série, la position en baie ou l'adresse principale viennent toujours de là. Kadratis conserve la couche métier autour de chaque actif : environnement, applications, contrats et coûts, support, dates, relations, notes. Vous arrêtez de ressaisir l'inventaire, et vous gardez tout ce que Netbox ne connaît pas.

## Où le trouver

- Module : **Cartographie**
- Chemin : **Cartographie > Import de l'inventaire**, vue **Netbox**, pour vérifier et appliquer. Les correspondances sont dans **Cartographie > Paramètres**, onglet **Netbox**.
- Route : `/it/inventory?source=netbox` pour la vérification, `/it/settings/netbox` pour les correspondances. L'ancienne adresse `/it/netbox` ouvre la vérification, et `/it/settings?tab=netbox` ouvre l'onglet.
- Paramètres de connexion : **Administration > Intégrations**
- Permission : `infrastructure:admin`, pour la carte de connexion, la vérification et l'onglet **Netbox**. Avec cette permission, l'entrée **Paramètres** du menu de la Cartographie apparaît même si vous ne voyez pas les listes de l'onglet **Listes**.
- Disponible dans l'édition cloud et dans l'édition on-premise. Aucun indicateur de fonctionnalité à activer.

---

## Avant de commencer

**Une instance Netbox joignable par Kadratis.** Kadratis appelle Netbox depuis le serveur, pas depuis votre navigateur. L'adresse que vous saisissez doit être résolue et répondre depuis l'endroit où Kadratis s'exécute. Dans l'édition cloud, cette adresse doit être publique : une adresse privée ou interne est refusée à l'enregistrement de la connexion, puis avant chaque appel. Dans l'édition on-premise, une adresse sur votre propre réseau est précisément ce qui est attendu.

**Un jeton d'API en lecture.** Dans Netbox, ouvrez le menu utilisateur en haut à droite, puis **API tokens**, et créez-en un. Un jeton en lecture seule suffit : Kadratis n'écrit jamais rien dans Netbox. Donnez-lui une description pour le reconnaître plus tard, et renouvelez-le comme n'importe quel autre secret de service.

**Une décision sur le certificat.** Si votre Netbox présente un certificat auquel Kadratis ne fait pas confiance, typiquement un certificat auto-signé ou interne, vous pouvez activer **Ignorer les erreurs de certificat**. La connexion reste chiffrée, mais le certificat n'est plus vérifié : réservez cette option à un certificat que vous connaissez, sur un réseau que vous maîtrisez. Sur un Netbox exposé publiquement, installez plutôt un certificat reconnu.

---

## Connecter Kadratis à Netbox

Ouvrez **Administration > Intégrations**, puis la carte **Inventaire Netbox**.

| Champ | Ce qu'il faut saisir |
|-------|----------------------|
| **Activer la synchronisation Netbox** | L'interrupteur principal. Désactivé, Kadratis n'appelle jamais Netbox, ni à la main ni automatiquement. |
| **Adresse Netbox** | L'adresse que vous utilisez pour ouvrir Netbox dans un navigateur, par exemple `https://netbox.example.com`. Videz-la et enregistrez pour retirer la connexion. |
| **Jeton d'API** | Le jeton créé dans Netbox : ouvrez le menu utilisateur en haut à droite, puis **API tokens**. Un jeton en lecture seule suffit. Un jeton enregistré n'est jamais réaffiché : le champ affiche des points, avec **Remplacer** à côté pour en saisir un nouveau. Une nouvelle adresse vide le jeton enregistré : le champ le redemande. |
| **Délai d'attente des requêtes (secondes)** | Temps d'attente avant d'abandonner, entre 5 et 120. Laissez vide pour utiliser 30. |
| **Environnement des nouveaux actifs** | Appliqué aux actifs créés par cette intégration. Il n'est jamais modifié ensuite. |
| **Ignorer les erreurs de certificat** | Désactivé par défaut. Voir ci-dessus. |
| **Synchronisation automatique** | S'exécute toutes les heures et applique les changements automatiquement. Laissez-la désactivée tant que votre première exécution ne vous convient pas. |

L'icône d'information à côté d'un champ indique où trouver sa valeur.

**Tester** effectue un appel en lecture seule avec les valeurs de la carte, enregistrées ou non, dès que l'adresse et le jeton sont renseignés. La ligne d'état en haut à droite de la carte donne le résultat : « Dernier test réussi le … » avec la version de Netbox trouvée, ou la raison de l'échec. Lancez-le après chaque changement d'adresse ou de jeton. Le test des valeurs enregistrées est conservé et s'affiche de nouveau quand vous revenez sur la page, avec la version ou la raison ; le test de valeurs non enregistrées reste affiché jusqu'à ce que vous quittiez la page. Sans test, la ligne d'état indique **Enregistré, pas encore testé** ou **Jamais testé**, et **Modifications non enregistrées** tant que la carte contient des changements. **Enregistrer** est disponible dès que quelque chose a changé. Une fois les paramètres enregistrés, la carte propose un lien **Configurer la synchronisation**, qui mène à l'onglet **Netbox** de **Cartographie > Paramètres**.

**Retirer la connexion.** Videz l'adresse, enregistrez, puis confirmez. Kadratis supprime l'adresse et le jeton, coupe la connexion et la synchronisation automatique, et écrit une entrée au journal d'audit. Les actifs importés restent, avec leur lien vers Netbox, ainsi que vos correspondances, à part celles des clusters. Une nouvelle connexion vous demande de refaire celles des clusters, et repart d'une synchronisation que vous appliquez vous-même avant que l'exécution horaire ne reprenne.

---

## Choisir ce qui est importé

L'onglet **Netbox** de **Cartographie > Paramètres** contient quatre tableaux. Les deux premiers déterminent tout le périmètre de l'import.

- **Rôles Netbox > Type d'actif**. Chaque rôle d'équipement connu de Netbox reçoit un type d'actif, ou **Ne pas importer**.
- **Sites Netbox > Site**. Chaque site Netbox reçoit l'un de vos sites, ou **Ne pas importer**.

Tout ce qui reste sur **Ne pas importer** est laissé de côté : ces objets ne sont jamais créés, jamais mis à jour, jamais signalés comme absents. C'est ainsi que vous écartez les bandeaux de prises, les panneaux de brassage ou un site de laboratoire tout en important les serveurs qui les entourent.

Un type d'actif choisi pour un rôle est utilisé tant que la correspondance est enregistrée. La liste **Types d'actif** de **Cartographie > Paramètres** cite les correspondances de rôles Netbox parmi ses usages et ne le supprime pas, et la restauration des listes par défaut le conserve. Modifiez d'abord la correspondance.

Une ligne supplémentaire figure parmi les rôles : **Machines virtuelles**. Toutes les machines virtuelles de Netbox passent par cette seule ligne, quel que soit le rôle que Netbox leur donne : une décision couvre l'ensemble. Une machine virtuelle prend le site de son cluster lorsqu'elle n'en porte pas elle-même.

Chaque ligne indique combien d'équipements et de machines virtuelles elle représente, ce qui vous montre la portée réelle d'un choix. Quand un nom Netbox correspond clairement à l'un des vôtres, la ligne est préremplie et marquée **Suggéré**. Une suggestion n'est qu'une proposition : rien n'est pris en compte avant d'être enregistré. Un choix s'enregistre dès que vous le faites. Une suggestion ne s'enregistre que si vous la gardez. Tant que des suggestions attendent, un message en haut de l'onglet indique combien, avec **Garder les suggestions** à côté. Tant qu'aucun rôle ou aucun site n'est enregistré, la vérification le dit et vous ramène à cet onglet.

Mettre un site en correspondance fait aussi passer ses emplacements Netbox en sous-sites du site que vous avez choisi. Seuls les emplacements de premier niveau de ce site, et seulement ceux dans lesquels se trouve réellement un équipement importé. Un équipement placé plus bas, dans « Bâtiment A > Étage 1 > Salle 101 », est rattaché à « Bâtiment A » : Kadratis enregistre où se trouve un équipement au niveau d'un site et d'un bâtiment, pas d'une salle. Rien n'est à configurer pour cela.

### Systèmes d'exploitation

Le troisième tableau met chaque plateforme Netbox en correspondance avec une technologie. Netbox dit « Debian 12 » là où vos technologies ont Debian avec sa version « 12 (Bookworm) » : c'est ici que les deux sont rapprochés. Chaque ligne indique combien d'objets utilisent cette plateforme.

La liste propose vos technologies de la famille **Système d'exploitation**, seules et avec chacune de leurs versions, puis les systèmes d'exploitation du catalogue des technologies que vous n'avez pas encore ajoutés. La valeur retenue est le nom de la technologie, avec sa version quand vous en choisissez une. À l'exécution suivante, Kadratis enregistre cette technologie et cette version comme système d'exploitation du serveur, et ajoute à vos technologies une entrée du catalogue quand vous en avez choisi une.

Les lignes sont préremplies quand Kadratis voit la réponse : le même nom, ou le seul choix dont le nom commence par le nom de la plateforme. « Debian 12 » suggère « Debian 12 (Bookworm) ». Comme pour les autres tableaux, une suggestion ne compte qu'une fois enregistrée.

Ce tableau n'est pas un filtre. Une plateforme laissée sur **Aucune correspondance** n'écarte jamais rien de l'import. L'équipement entre et son système d'exploitation reste exactement tel qu'il est. Mettez la plateforme en correspondance plus tard et l'exécution suivante renseigne le champ.

Netbox accorde les droits de lecture par type d'objet : un jeton autorisé à lire les équipements, les rôles et les sites peut malgré tout se voir refuser les plateformes. Les rôles et les sites continuent de fonctionner et l'import n'est pas affecté. Seule cette section reste vide, et elle en dit la raison.

### Clusters { #clusters }

La section **Clusters** associe chaque cluster Netbox à un cluster de votre espace de travail : un actif marqué comme cluster et en service. Chaque ligne indique combien de machines virtuelles le cluster Netbox contient. Un cluster du même nom est suggéré et, comme ailleurs, une suggestion ne compte qu'une fois enregistrée.

À la synchronisation suivante, chaque machine virtuelle d'un cluster associé est ajoutée aux relations **Contient** du cluster correspondant. Une technologie installée sur le cluster atteint alors la machine et les applications qu'elle héberge. Une machine dont seul le cluster change apparaît sous **À mettre à jour**, avec une ligne **Cluster**. Une machine créée par la synchronisation rejoint son cluster tout de suite.

Quand un hôte membre du cluster associé contient aujourd'hui la machine, la rattacher au cluster remplace le lien de l'hôte. La vérification le montre sur la ligne de la machine, avec une ligne **Placement** de l'hôte vers le cluster. Voir [Machines virtuelles sur un cluster](assets.md#virtual-machines-on-a-cluster).

Hors ce cas, l'import ne fait qu'ajouter :

- Une machine déjà présente dans un autre cluster y reste. La fenêtre **Ce qui va changer** le signale avant que vous appliquiez, pour que vous puissiez retirer cette relation à la main si elle est périmée.
- Modifier une correspondance ajoute les machines au nouveau cluster et les garde dans l'ancien.
- Une machine que vous retirez de son cluster y revient à la synchronisation suivante, tant qu'elle se trouve dans ce cluster Netbox et que la correspondance existe. Pour la retirer définitivement, supprimez d'abord la correspondance, puis la relation.

Un cluster Netbox laissé sur **Aucune correspondance** ne rattache rien et ne bloque pas l'import. La fenêtre **Ce qui va changer** le mentionne une fois. Une correspondance vers un actif supprimé, retiré ou qui n'est plus un cluster ne rattache rien non plus, et chaque synchronisation la signale par un avertissement. Elle ne vous empêche pas d'enregistrer les autres correspondances.

Les hôtes ne sont pas rattachés : les membres d'un cluster restent à gérer par vous depuis la fiche du cluster. Si le jeton d'API ne peut pas lire les clusters, la section le dit et le reste de l'onglet continue de fonctionner.

---

## La première synchronisation

Dans l'onglet **Netbox**, cliquez sur **Synchroniser maintenant**, ou ouvrez **Cartographie > Import de l'inventaire** et choisissez **Netbox**. Kadratis lit Netbox et montre ce qu'il a trouvé, sans rien écrire. **Relire Netbox** rafraîchit les listes.

Les objets sont répartis en quatre listes.

**À décider**

- **À décider** : les objets que Kadratis ne tranchera pas seul. Rien ne leur arrive tant que vous ne les traitez pas.
- **N'ont pas pu être enregistrés** : les objets qu'une exécution précédente n'a pas pu écrire, avec la raison. Ils sont essayés de nouveau au prochain **Appliquer**.
- **Absents de Netbox** : les actifs liés lors d'une exécution précédente dont l'objet Netbox a disparu. Voir [Absents de Netbox](#absents-de-netbox).

**Prêt**

- **À créer** : les objets sans équivalent dans votre espace de travail.
- **À mettre à jour** : les objets rapprochés d'un actif existant qui diffère. Chacun liste les champs qui changent, sous la forme `avant → après`.
- **Ne sont plus dans Netbox** : les actifs dont l'objet vient de disparaître. **Appliquer** en prend note, puis vous décidez de ce que devient l'actif.

**Écarté** regroupe par raison les objets laissés de côté : rôle sans correspondance, site sans correspondance, sans nom dans Netbox, ignoré par vous. Cliquez sur une raison pour voir les premiers noms. Ce que vous venez d'écarter est dans **Ignoré par vous**, sous **Laissés de côté au prochain Appliquer**, et **Appliquer** enregistre ce choix. **Lié** donne les objets déjà rattachés à un actif.

### Corriger les listes avant d'appliquer

Kadratis reconnaît un actif à son numéro de série, à son nom d'hôte ou à son nom. Un équipement que vous avez renommé, sans aucun de ces éléments en commun, apparaît dans **À créer** et serait créé une seconde fois. Réglez cela avant. Un premier rapprochement indique sur quoi il repose (« Reconnu par son numéro de série »), ce qui vous permet de repérer une erreur.

- **Accepter** : prend l'actif proposé, quand il n'y en a qu'un.
- **Choisir autre chose** : cherchez le bon actif, ou choisissez **Nouvel actif**. Un objet lié passe dans **À mettre à jour** et montre ce que Netbox va changer sur cet actif.
- **Écarter** : l'objet est laissé de côté pour cette synchronisation et les suivantes. Aucun actif ne change. Il quitte **Prêt** aussitôt et passe dans **Écarté**, raison **Ignoré par vous**.
- **Reprendre** : annule votre décision.

Cochez plusieurs lignes pour les accepter ou les écarter ensemble. Les touches et **Annuler** sont les mêmes que pour les logiciels : voir [Décider](inventory-import.md#decider). Un objet déjà lié par une exécution précédente n'a pas de bouton : il est réglé, et la ligne montre seulement ce qui change.

Vos décisions sont gardées dans l'onglet ouvert du navigateur jusqu'à ce que vous appliquiez. Le navigateur vous avertit avant de fermer ou de recharger l'onglet, ce qui les perdrait. Une fois appliquées, elles tiennent : la synchronisation automatique suit les liens que vous avez faits.

### Appliquer

Cliquez sur **Appliquer**. La fenêtre **Ce qui va changer** donne le nombre d'objets à créer et à mettre à jour, les sous-sites concernés et les avertissements, par exemple un système d'exploitation que Kadratis ne trouve pas parmi ses technologies. Cliquez sur **Appliquer** dans la fenêtre pour les écrire. Les objets déjà identiques ne sont pas touchés.

Un gros inventaire se vérifie par lots de 500. Le bouton devient alors **Appliquer ce lot**, et le lot suivant est lu de lui-même une fois le premier écrit. Une synchronisation que vous lancez ne crée et ne modifie que des objets qui vous ont été montrés.

L'application se déroule en arrière-plan. La page la suit et se rafraîchit d'elle-même à la fin.

---

## Comment les objets sont rapprochés des actifs existants

Un premier import dans un Kadratis déjà rempli doit retrouver les actifs que vous avez, au lieu de les dupliquer. Kadratis essaie quatre pistes, dans cet ordre, et s'arrête à la première qui donne un résultat :

1. **Un lien existant**. L'objet avait déjà été rapproché d'un actif lors d'une exécution précédente.
2. **Le numéro de série**. Il résiste à un renommage de part et d'autre.
3. **Le nom d'hôte**, pris en entier. `par-esx-01.example.com` dans Netbox désigne l'actif dont le nom d'hôte est écrit ainsi. C'est aussi l'actif `par-esx-01` lorsque `example.com` fait partie de vos domaines, puisque vous avez déclaré ce suffixe vous-même.
4. **Le nom de l'actif**, sans tenir compte de la casse, lu de la même manière.

Si une piste trouve exactement un actif, c'est le bon. Si elle en trouve plusieurs, Kadratis s'arrête là et classe l'objet dans **À décider**, avec la liste des candidats. Il ne fusionne jamais sur une supposition.

**Deux indices sont des propositions, jamais des rapprochements.** Quand aucune des quatre pistes n'identifie l'objet, Kadratis cherche une ressemblance plutôt que de créer aussitôt.

- **Un nom qui commence pareil.** Un actif dont le nom ou le nom d'hôte ne correspond qu'à la première partie du nom Netbox, jusqu'au premier point, est proposé comme candidat. Dans un inventaire qui nomme les équipements `dl3.robot-15ms.ie2000`, cette première partie est un bâtiment et non une machine : un seul actif nommé `dl3` absorberait tout l'étage sans bruit.
- **Une adresse déjà portée.** Un actif qui porte déjà l'adresse principale de l'objet est proposé de la même façon. Les adresses sont réutilisées, partagées entre les membres d'un cluster, ou simplement périmées.

Dans les deux cas l'objet n'est pas créé. Il part dans **À décider** avec cet actif en suggestion, sous « Un actif porte un nom proche. Indiquez s'il s'agit du même équipement. » ou « Un actif utilise déjà l'adresse... », et un clic règle la question. Aucun de ces deux indices ne lie quoi que ce soit de lui-même, même quand un seul actif est trouvé : un mauvais lien laisserait Netbox écraser le mauvais actif. La synchronisation automatique suit la même règle et n'écrit rien pour un tel objet : un nouvel équipement Netbox ne devient jamais un doublon à votre insu.

Deux règles complètent le dispositif :

- **Un actif appartient à un seul objet Netbox**, et réciproquement. La base de données le garantit. Un actif déjà détenu par un autre objet est hors de portée pour tous les autres, et lier un actif déjà pris est refusé par un message qui nomme l'objet qui le détient. Si deux objets Netbox atteignent le même actif libre, les deux vous sont soumis.
- **Un équipement supprimé puis recréé dans Netbox est repris.** Il revient avec un nouvel identifiant Netbox : l'ancienne fiche passe en absente, libère son actif, et le nouvel objet le reprend par son nom d'hôte dans la même exécution. Si un autre objet a pris cet actif entre-temps, l'équipement de retour est traité comme un nouvel objet.

---

## Les champs gérés par Netbox

| Gérés par Netbox | Qui restent à vous |
|------------------|-------------------------------|
| Nom | Environnement |
| Nom d'hôte et domaine | Notes et description |
| Numéro de série | Dates, support et garantie |
| Fabricant et modèle | Contrats et coûts |
| Baie et unité de baie | Applications hébergées sur l'actif |
| Adresse IP principale | Connexions et autres relations |
| Système d'exploitation | Pièces jointes, tâches, incidents |
| Cycle de vie | Tout le reste de la fiche |
| Site | |
| Sous-site | |

Sur un actif lié à Netbox, un champ géré porte la mention **Géré par Netbox** et n'est pas modifiable. Modifiez-le dans Netbox : l'exécution suivante le reprend. Tout le reste de la fiche reste modifiable comme d'habitude.

**Quand l'inventaire de GLPI est lu lui aussi, le système d'exploitation vient de GLPI.** Netbox garde les autres champs, et donne de nouveau le système d'exploitation quand GLPI ne voit plus le serveur. Voir [GLPI et Netbox ensemble](inventory-import.md#glpi-et-netbox-ensemble).

**Seuls les champs que Netbox renseigne réellement pour cet objet sont verrouillés.** Netbox n'a pas la notion de domaine, un équipement n'a souvent pas de plateforme, et il n'a parfois pas d'adresse principale. Ces champs restent à vous de compléter, et comme une synchronisation n'écrit jamais une valeur vide, ce que vous y saisissez n'est jamais écrasé. La fiche de l'actif le dit en une ligne : « Netbox renseigne les champs qu'il fournit. Les autres sont à vous de compléter. »

Chaque exécution met cette liste à jour, y compris sur un objet où rien n'a changé. Ajoutez une plateforme dans Netbox : le système d'exploitation est repris à l'exécution suivante, et verrouillé à partir de là. Un actif importé avant ce fonctionnement garde tous ses champs verrouillés jusqu'à sa prochaine synchronisation.

La fiche de l'actif porte aussi une ligne **Source** : la date de la dernière synchronisation, un lien **Ouvrir dans Netbox**, et un avertissement quand l'objet n'y est plus.

### Règles à connaître

**Une valeur vide dans Netbox n'efface jamais une valeur existante.** Si Netbox n'a pas de numéro de série et que l'actif en a un, le numéro de série est conservé. Seule une valeur réellement présente dans Netbox est écrite.

**Les modifications manuelles sont corrigées.** Chaque exécution compare aux valeurs réelles de l'actif : un champ géré modifié autrement est remis en ligne à l'exécution suivante.

**Un point n'est un domaine que si vous le dites.** Un nom Netbox est découpé en nom d'hôte et domaine lorsqu'il se termine par un suffixe DNS de votre liste de domaines, dans **Cartographie > Paramètres**. Le suffixe le plus long l'emporte : un nom terminé par `corp.example.com` prend ce domaine plutôt que `example.com`. Tout le reste n'est qu'un nom : `dl3.robot-15ms.ie2000` devient le nom d'hôte tel quel, points compris, et le domaine n'est pas touché. Rien n'est signalé, car il n'y a rien d'anormal. Pour faire reconnaître un suffixe, ajoutez le domaine dans les paramètres : l'exécution suivante découpe le nom d'elle-même.

Les actifs importés avant cette règle, dont le nom d'hôte avait été coupé au premier point, sont remis en ligne par l'exécution suivante. La correction apparaît dans la vérification comme un simple changement de nom d'hôte.

**Le renommage est compris.** Une différence de casse n'est pas un renommage. Un suffixe de domaine que vous avez déclaré non plus : `PAR-ESX-01` et `par-esx-01.example.com` désignent la même machine que `par-esx-01` lorsque `example.com` fait partie de vos domaines.

**Le cycle de vie suit un tableau fixe.**

| Statut Netbox | Cycle de vie |
|---------------|--------------------|
| Planned, Staged, Inventory | Proposé |
| Active, Offline, Failed, Paused | Actif |
| Decommissioning | Déprécié |
| Tout autre statut | Inchangé, avec un avertissement |

**Offline, Failed et Paused restent visibles.** Le cycle de vie reste Actif, car l'équipement est toujours en service sur le papier. Kadratis conserve le statut Netbox et l'affiche comme un avis : sur l'actif, à côté de sa source (« Statut Netbox : En panne »), dans la liste **Lié**, et parmi les avertissements affichés avant d'appliquer. Un changement de ce seul statut dans Netbox ne réécrit jamais l'actif.

Une synchronisation ne passe jamais un actif en **Retiré**. Retirer un équipement est une décision qui vous revient, depuis la liste **Absents de Netbox**.

**L'environnement est posé une seule fois.** Les nouveaux actifs reçoivent l'environnement choisi sur la carte d'intégration. Les exécutions suivantes n'y touchent plus : vous pouvez le corriger, il reste corrigé.

**Les valeurs inconnues de Kadratis sont ignorées, jamais inventées.** Un statut de cycle de vie sans équivalent, ou un système d'exploitation sans correspondance dans **Correspondances** et sans technologie de ce nom dans la famille **Système d'exploitation** ni dans le catalogue, reste inchangé et fait l'objet d'un avertissement. Mettez la plateforme en correspondance, ou ajoutez la technologie, puis relancez. Une adresse principale en IPv6 est laissée de côté de la même manière, avec le message « L'adresse principale est une adresse IPv6, qui n'est pas encore importée. »

**Les sous-sites sont partagés entre les équipements.** Un sous-site est une seule ligne sur un site, et chaque actif qui y est placé pointe vers elle. Renommer l'emplacement Netbox renomme cette ligne unique : tous les équipements qui la portent suivent d'un coup, y compris ceux que vous y avez classés vous-même. Rien ne bouge actif par actif.

**Un sous-site créé à la main est adopté, pas dupliqué.** Quand un emplacement Netbox porte le même nom qu'un sous-site que vous utilisez déjà sur ce site, Kadratis relie les deux : votre ligne garde son identité, prend l'orthographe de Netbox, et porte la mention **Netbox** à partir de là. Vos actifs restent où ils sont.

**Rien n'est jamais supprimé.** Un emplacement retiré de Netbox laisse son sous-site en place, avec les actifs qui le portent. Un sous-site lié à Netbox reste modifiable : renommez-le ou supprimez-le, et l'exécution suivante le remet en ligne, en le recréant si un actif en a encore besoin.

**Un équipement sans emplacement conserve son sous-site.** Seul un emplacement réellement présent dans Netbox est écrit, la même règle que pour tout autre champ géré. Les machines virtuelles n'en reçoivent jamais : une machine virtuelle Netbox ne porte aucun emplacement.

**Deux emplacements de même nom sur un même site.** Netbox accepte « Local technique » et « local technique » côte à côte, Kadratis non. Le premier importé l'emporte, et l'autre est signalé par un avertissement. Il en va de même quand deux sites Netbox sont mis en correspondance avec le même site et portent tous deux un emplacement de même nom.

**Si Netbox ne renvoie pas ses emplacements**, l'exécution se poursuit avec les équipements et laisse tous les sous-sites intacts, avec une note en ce sens avant que vous appliquiez. Une affectation partielle serait pire que pas d'affectation du tout.

**Un nouvel actif reprend le fournisseur de son site** quand ce fournisseur existe dans vos paramètres IT, et « Autre » sinon. Netbox n'a pas la notion de fournisseur d'hébergement.

**Une exécution qui échoue en série s'arrête.** Après 10 objets consécutifs impossibles à enregistrer, l'exécution s'arrête et est signalée en échec, plutôt que de remplir la liste d'erreurs puis d'annoncer une réussite.

**Une lecture partielle ne déclare jamais d'absent.** Si Netbox contient plus de pages que Kadratis n'en lit en une exécution, rien n'est signalé comme absent et un message accompagne le résultat.

**Un redémarrage du serveur ne bloque pas la page.** **Synchroniser maintenant** redevient disponible aussitôt ; une exécution interrompue par le redémarrage est signalée comme arrêtée avant la fin.

---

## Synchronisation automatique

Activez **Synchronisation automatique** sur la carte d'intégration : Kadratis exécute le même traitement toutes les heures et applique les changements sans aperçu. L'interrupteur est propre à chaque organisation, et seules celles qui l'ont activé sont traitées. Le traitement horaire ne fait jamais le premier import : il démarre une fois que vous avez appliqué vous-même une synchronisation et qu'elle s'est terminée sans erreur. D'ici là, l'interrupteur peut être activé sans que rien ne s'exécute. Une adresse qui mène à un autre serveur Netbox compte comme un nouveau premier import. Chaque actif est reconnu par son numéro de série, ou par son nom quand il n'en a pas. Les autres repassent par la vérification, et vous refaites les correspondances des clusters. Le traitement horaire est aussi suspendu tant qu'une vérification n'est pas terminée, aussi longtemps que des objets attendent leur lot, car il importerait ce que personne n'a lu. Il reprend dès qu'une synchronisation que vous appliquez ne laisse plus rien en attente.

Les objets qui demandent une décision ne sont jamais tranchés automatiquement. Ils s'accumulent dans **À décider** et vous attendent.

Les sous-sites sont aussi créés et renommés par l'exécution automatique. Une organisation dont le premier import est déjà fait les reçoit à l'exécution horaire suivante, sans aperçu au préalable.

Une exécution manuelle et une exécution automatique ne se chevauchent pas : si l'une est déjà en cours, l'autre ne fait rien et réessaie plus tard. Dans l'édition cloud, une organisation dont l'abonnement est suspendu ou dont la période d'essai est terminée est laissée de côté jusqu'à régularisation. Les installations on-premise ne sont pas concernées.

---

## L'onglet Netbox

L'onglet **Netbox** de **Cartographie > Paramètres** résume la dernière exécution : quand elle a eu lieu, si elle a été lancée à la main ou automatiquement, sa durée, son résultat, et le nombre d'objets liés ou à regarder. **Synchroniser maintenant** ouvre la vérification. En dessous se trouvent les quatre tableaux de correspondances.

## La liste Lié

Dans la vérification, **Lié** montre chaque objet rattaché à un actif, avec son type, son actif, le dernier message et la date à laquelle il a été vu pour la dernière fois. Le champ de recherche porte sur le nom Netbox, le nom de l'actif et sa référence. Cliquez sur le nom pour ouvrir l'objet dans Netbox, ou sur l'actif pour ouvrir sa fiche.

## Absents de Netbox

**Kadratis ne supprime jamais un actif.** Quand un objet disparaît de Netbox, l'actif, ses liens et son historique restent exactement tels quels. L'objet est listé sous **À décider**, dans **Absents de Netbox** :

- **Retirer** met le cycle de vie de l'actif à Retiré et conserve tout le reste. Une confirmation vous est demandée, puis c'est écrit tout de suite, sans attendre **Appliquer**.
- **Écarter** laisse l'actif tel quel et enlève l'objet de la liste.

Sous **Écarté**, raison **Ignoré par vous**, **Reprendre** remet un objet dans les listes.

Deux garde-fous s'appliquent. Rien n'est signalé comme absent si l'appel à Netbox a échoué, ou si Netbox a renvoyé un inventaire vide : une panne n'est pas une mise hors service. Et un actif dont l'objet Netbox a disparu redevient libre, si bien que la même machine recréée dans Netbox s'y rattache au lieu de créer un doublon.

---

## La tuile du tableau de bord

Une tuile **Synchronisation Netbox** est disponible sur votre tableau de bord personnel. Elle est désactivée par défaut. Pour l'activer, cliquez sur **Personnaliser l'accueil**, puis sur **Ajouter une tuile** dans la section **Cartographie**, et choisissez **Synchronisation Netbox**. Voir [Personnaliser votre tableau de bord](my-dashboard.md#customizing-the-budget-section). La tuile demande `infrastructure:admin`, comme le reste de l'intégration.

La tuile reste discrète quand il n'y a rien à faire : une ligne indiquant que la synchronisation est à jour, avec l'heure de la dernière exécution. Quand quelque chose demande votre attention, elle ne liste que cela, objets à décider, actifs absents de Netbox, erreurs ou exécution échouée, et chaque ligne ouvre la vérification, où vous la traitez.

---

## Résolution des problèmes

| Ce que vous voyez | Ce que cela signifie en général |
|-------------------|----------------------------------|
| Netbox a refusé le jeton d'API | Le jeton a été tronqué au collage, a expiré, ou est restreint à une autre adresse. Créez-en un nouveau dans Netbox et enregistrez-le. |
| Cette adresse pointe vers un réseau privé | L'édition cloud ne joint que des adresses publiques. Publiez Netbox à une adresse joignable par Kadratis, ou installez Kadratis on-premise à côté de lui. |
| Le certificat Netbox n'a pas pu être vérifié | Netbox présente un certificat auquel Kadratis ne fait pas confiance. Installez un certificat reconnu, ou activez **Ignorer les erreurs de certificat** s'il s'agit d'un de vos certificats. |
| Le serveur Netbox n'a pas répondu à temps | Netbox est lent, injoignable, ou derrière un pare-feu qui bloque l'appel. Vérifiez depuis le serveur Kadratis, puis augmentez le délai d'attente des requêtes si l'instance est simplement volumineuse. |
| Des objets sont dans **Écarté**, raison « Rôle sans correspondance » ou « Site sans correspondance » | C'est attendu pour tout ce que vous avez laissé sur **Ne pas importer**. Si vous les voulez, mettez le rôle ou le site en correspondance et relisez Netbox. |
| Un avertissement signale un système d'exploitation absent de votre catalogue | La plateforme Netbox n'a pas de correspondance dans **Correspondances > Systèmes d'exploitation**, et son nom ne correspond à aucune technologie de la famille **Système d'exploitation** ni à aucun système d'exploitation du catalogue. Mettez-la en correspondance à cet endroit, ou ajoutez la technologie dans **Cartographie > Technologies**, puis relancez. D'ici là, le système d'exploitation reste inchangé. |
| « Netbox n'a pas renvoyé ses plateformes » | Le jeton d'API ne peut pas lire les plateformes. Accordez-lui la permission sur `dcim.platform` dans Netbox, ou laissez-le ainsi : les équipements s'importent toujours, seule la mise en correspondance des systèmes d'exploitation est hors de portée. |
| Un actif se retrouve avec le nom Netbox complet comme nom d'hôte | Le nom ne se termine pas par un suffixe DNS de votre liste de domaines, Kadratis le garde donc tel quel. C'est le résultat attendu pour un nom dont les points font partie du nom. S'il s'agit bien d'un domaine, ajoutez-le dans **Cartographie > Paramètres** et relancez. |
| L'exécution a échoué après quelques objets | Dix objets consécutifs n'ont pas pu être enregistrés, l'exécution s'est donc arrêtée. La cause est en général la même pour tous, et les détails figurent dans le journal du serveur. |
| « Netbox a renvoyé plus de pages que prévu. Certains objets n'ont pas été examinés. » | L'inventaire est plus grand que ce qu'une exécution lit. Ce qui a été lu est appliqué, et rien n'est marqué absent. Restreignez le périmètre dans **Correspondances** pour que l'exécution couvre ce qui compte pour vous. |
| Un sous-site signale que son nom est déjà utilisé | Deux emplacements Netbox de ce site portent le même nom, ou deux sites mis en correspondance pointent vers le même site et portent chacun un emplacement de ce nom. Renommez l'un des deux dans Netbox, ou fusionnez-les là-bas. Les équipements sont importés dans tous les cas, sans sous-site. |
| « Netbox n'a pas renvoyé ses clusters » | Le jeton d'API ne peut pas lire les clusters. Accordez-lui la permission sur `virtualization.cluster` dans Netbox, ou laissez-le ainsi : les équipements s'importent toujours, seul le rattachement des machines virtuelles à leur cluster est hors de portée. |
| Une machine virtuelle n'a pas été rattachée à son cluster | Son cluster Netbox n'a pas de correspondance dans **Correspondances > Clusters**, ou la correspondance désigne un actif retiré ou qui n'est plus un cluster. Corrigez la correspondance, puis relancez la synchronisation. |
| « Netbox n'a pas renvoyé ses emplacements » | Le jeton d'API ne peut pas lire les emplacements. Accordez-lui la permission sur `dcim.location` dans Netbox, ou laissez-le ainsi : l'import des équipements n'est pas affecté. |

---

## Conseils

- **Les correspondances d'abord, la synchronisation ensuite.** Les correspondances définissent le périmètre. Commencez par les rôles et les sites dont vous êtes sûr, lancez une exécution, puis élargissez.
- **Déclarez d'abord vos suffixes DNS.** Un nom Netbox n'est découpé en nom d'hôte et domaine que s'il se termine par un suffixe présent dans **Cartographie > Paramètres**. Ajoutez les domaines que vous utilisez avant la première exécution, et les noms arrivent déjà découpés.
- **Lisez les listes de la première exécution.** C'est la seule où tous les rapprochements sont nouveaux, donc la seule qui mérite une lecture ligne à ligne.
- **Équipements renommés : vérifiez la liste À créer.** Tout ce que vous y reconnaissez est sur le point d'être dupliqué. Liez-le à son actif avec **Choisir autre chose**, ou renseignez son numéro de série ou son nom d'hôte sur cet actif et cliquez sur **Relire Netbox**.
- **Renseignez les numéros de série.** C'est le rapprochement le plus solide. Les actifs qui portent un numéro de série survivent aux renommages des deux côtés sans jamais atterrir dans **À décider**.
- **Attendez avant d'activer l'exécution horaire.** Deux exécutions manuelles propres d'affilée, la seconde n'annonçant aucun changement, signifient que les correspondances et les rapprochements sont justes.
