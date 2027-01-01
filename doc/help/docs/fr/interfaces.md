# Interfaces

Les interfaces décrivent les flux de données logiques entre vos applications. Chaque interface précise quelles données sont échangées et dans quel but, indépendamment de la mise en œuvre technique. Dans l'espace de travail, vous décrivez l'interface et dessinez ses flux. Vous documentez leur fonctionnement dans chaque environnement à travers ses instances, précisez les messages et le mappage de leurs champs, et associez d'autres interfaces, des documents et des pièces jointes.

## Premiers pas

Rendez-vous dans **Cartographie > Interfaces** pour voir votre registre d'intégration. Cliquez sur **Ajouter une interface** pour créer une nouvelle entrée, ou ouvrez-en une existante pour la modifier.

**Ajouter une interface** ouvre la page de l'interface sur l'onglet **Flux**, où se trouvent ses champs obligatoires :

- Le titre : un nom descriptif pour l'intégration
- **Application source** et **Application cible**, dans l'onglet **Flux**

Vous pouvez les remplir dans l'ordre de votre choix. Rien n'est enregistré tant que les trois ne sont pas remplis. Dès qu'ils le sont, Kadratis crée l'interface avec tout ce que contient le brouillon et lui attribue sa référence (`INT-4`). La page passe à l'interface, et **Instances**, **Mappage des données**, **Relations** et **Historique** s'ouvrent.

Définissez le **Type de route** dès le départ. Il détermine les flux générés automatiquement et le contenu des onglets Flux et Instances.

### Créer ou annuler { #cancelling-a-creation }

Tant que l'interface est en cours de création, son en-tête affiche **Créer** et **Annuler**. Ils restent jusqu'à ce que vous quittiez l'interface. **Ctrl+S** agit comme le bouton affiché.

- **Créer** enregistre l'interface quand le brouillon est complet et la laisse ouverte. S'il manque encore quelque chose, un titre vide affiche son message, le libellé de chaque champ manquant passe en rouge avec une icône d'alerte, et le titre ou le premier champ manquant prend le focus
- Une fois l'interface créée, **Créer** devient **Terminé**. **Terminé** enregistre ce que vous êtes en train de saisir et vous ramène à votre point de départ
- **Annuler** supprime l'interface. Si vous avez ajouté quelque chose après sa création, une confirmation liste ce qui sera supprimé. Vous pouvez annuler votre propre création sans le droit de supprimer des interfaces
- Dès qu'une autre personne y a apporté une modification, ou qu'une autre fiche y est liée, **Annuler** est refusé

Si vous quittez l'interface autrement (le menu, la flèche de retour), elle est conservée : elle est complète.

Avant la création de l'interface, **Annuler**, la flèche de retour ou Échap dans le titre partent sans rien enregistrer. Quand le brouillon contient quelque chose, une confirmation est demandée avant de l'abandonner. Un lien du menu demande la même chose.

---

## Travailler avec la liste

Recherchez une application, un libellé de flux, un nom de job, un titre de règle de mappage ou un champ mappé. Chaque interface trouvée apparaît une seule fois. La consultation et la modification des liens réseau nécessitent le droit de lecture sur l’infrastructure. Kadratis vérifie à nouveau vos droits à la confirmation.

**Colonnes par défaut** :

- **Référence** : La référence attribuée par Kadratis (`INT-4`)
- **Nom** : Nom de l'interface
- **Environnements** affiche un point de couleur pour chaque environnement où l'interface a une instance (PROD, QA, DEV, par exemple).
- **App source** et **App cible** présentent toutes les applications sources et destinataires.
- **Type de route** affiche les deux types si certains flux sont directs et d’autres passent par un middleware. Chacun des deux filtres retrouve l’interface.
- **Middleware** présente les applications intermédiaires par ordre alphabétique.
- **Modèle** et **Format** regroupent les valeurs utilisées par ses instances, tous flux confondus. Ils restent vides tant que personne n'a choisi de valeur. Survolez la cellule pour voir la liste complète.
- **Sociétés** : les sociétés pour lesquelles ses instances fonctionnent, tous environnements réunis. **Tout le groupe** remplace une liste qui nommerait toutes les sociétés en service. Une interface sans instance en service affiche les sociétés qu’elle pourrait servir (voir [Sociétés d’une interface](#companies-of-an-interface))
- **Cycle de vie** : Statut actuel
- **Criticité** : Importance métier
- **Créée** : Quand l'enregistrement a été créé

**Colonnes supplémentaires** (via le sélecteur de colonnes) :

- **Processus métier** : Processus métier lié. Sans la lecture des processus métier, une interface qui en a un affiche **Valeur que vous ne pouvez pas afficher**, et la colonne n'a ni filtre ni tri
- **Code d'interface** : Votre propre code court, s'il est renseigné
- **Type d'interface** : Votre propre classement de l'interface
- **Catégorie de données** : Type de données transférées
- **Contient des PII** : Si l'interface manipule des données personnelles
- **Restreint à** : Les sociétés auxquelles l'interface est restreinte, quand elle l'est
- **Société hors des applications** : **Oui** quand la restriction nomme une société d'aucune des deux applications
- **Couverture env.** indique le nombre d'environnements où l'interface a une instance.
- **Flux** indique le nombre de flux configurés dans ses instances.
- **Instances** indique le nombre de ses instances.

Les points de couleur de la colonne **Environnements** et les trois décomptes suivent les filtres **Environnement** et **Déploiements** placés au-dessus de la grille. Survolez l'en-tête d'une colonne de décompte pour en savoir plus ou cliquez dessus pour trier les résultats.

**Filtrage** :

- Recherche rapide par nom, référence, code d'interface, finalité métier, application, middleware, job ou message
- Filtres de colonne sur les colonnes texte
- Dans **Middleware**, cochez une ou plusieurs applications. Chaque interface qui passe par au moins une des applications cochées apparaît une seule fois. La référence (`APP-7`) distingue les applications de même nom. **Sans middleware** retrouve les interfaces sans application intermédiaire renseignée. Combinez ce filtre avec **Type de route** pour affiner les résultats.
- Dans **Modèle** ou **Format**, il suffit qu’une des valeurs cochées soit présente. En combinant REST et XML, vous retrouvez les interfaces qui utilisent les deux, même sur des flux différents. Chaque interface apparaît une seule fois.
- **Sociétés** et **Restreint à** filtrent par société. **Aucune** retrouve les interfaces sans société
- **Société hors des applications** filtre sur **Oui** pour retrouver les restrictions à revoir
- **Cycle de vie**, **Criticité**, **Processus métier**, **Type d'interface**, **Catégorie de données** et **Contient des PII** utilisent des filtres par cases à cocher : vous pouvez choisir plusieurs valeurs à la fois. Les filtres **Criticité**, **Type d'interface** et **Catégorie de données** proposent aussi **(Vide)** pour les interfaces sans valeur

Au-dessus de la grille, deux filtres portent sur les [instances](#instances) des interfaces. La croix les efface.

- **Environnement** désigne celui de l’instance (**Tous** par défaut)
- **Déploiements** porte sur l’emplacement des déploiements de l’instance (**Tous** par défaut)
    - **Au moins un hors de l'environnement de l'instance** trouve par exemple une instance de QA qui lit une source de production
    - **Flux entre deux environnements** trouve une instance dont un flux va d’un environnement à un autre
    - **Au moins un en Prod**, et de même pour chaque environnement, trouve les instances qui y utilisent un déploiement

Une même instance doit remplir les deux conditions. Par exemple, pour trouver les tests qui utilisent des systèmes de production, choisissez **QA** dans **Environnement** et **Au moins un en Prod** dans **Déploiements**. Une interface qui a sa propre instance de production apparaît uniquement si son instance de QA utilise aussi la production. La [Carte des interfaces](interface-map.md) a les mêmes filtres.

**Tri** :

- **Criticité** trie par gravité, dans l'ordre des niveaux définis dans [Classifications et continuité](it-ops-settings.md#classifications-et-continuite). Les interfaces sans valeur viennent en dernier

**Actions** :

- **Ajouter une interface** : Créer une nouvelle interface (nécessite `applications:member`)
- **Dupliquer l'interface** : Créer une copie d'une interface sélectionnée (nécessite `applications:member`). Sélectionnez exactement une ligne pour activer cette action. Une boîte de dialogue vous permet de choisir si vous voulez copier les instances, et si la copie est faite pour une société. Voir [Copier des interfaces](#copier-des-interfaces) ci-dessous.
- **Supprimer** retire les interfaces sélectionnées (`applications:admin`). Avant la confirmation, la fenêtre indique quelles interfaces ont des instances. Par défaut, ces interfaces sont conservées. Cochez **Supprimer également les instances** pour les supprimer avec leurs instances. Leurs connexions sont conservées. Le message précise ensuite quelles interfaces ont été supprimées et lesquelles ont été conservées, avec le motif.
- **Importer** et **Exporter** permettent de lire et de produire le [fichier des interfaces](#the-interface-file).

---

## Le fichier des interfaces { #the-interface-file }

Le fichier des interfaces est un fichier CSV ou un classeur Excel à une seule feuille. Chaque ligne décrit une interface, un flux (`leg`), une instance, un job, un flux configuré dans une instance ou un lien vers une connexion réseau. La colonne `row_type` indique le type de ligne. Les noms de colonnes restent en anglais dans toutes les langues. Le fichier utilise les codes des valeurs des listes de vos paramètres. Pour une interface, `interface_type` et `data_category` sont facultatifs.

Chaque job a une seule ligne (`job`), quel que soit le nombre de flux qui l’utilisent. Elle contient son nom, l’endroit où il s’exécute (`runs_on`) et ses paramètres. Sur la ligne d’un flux configuré dans une instance (`usage`), la colonne `jobs` cite ses jobs dans l’ordre : indiquez le `ref` de leurs lignes, séparés par `|`. Le fichier ne contient pas les liens entre les jobs et les messages, et l’import conserve ceux qui existent.

Avec le niveau Lecteur sur les applications, cliquez sur **Exporter** pour télécharger les résultats au format CSV ou Excel. L'export tient compte de la recherche, des filtres de colonne, d’**Environnement** et de **Déploiements**. Il inclut les flux et les instances avec leurs jobs. L'export des liens réseau et des serveurs qui exécutent des jobs demande un accès en lecture à l'infrastructure. Un message vous avertit s'ils ont été omis.

Les échanges simples gardent le format habituel. Si un flux est utilisé plusieurs fois dans une instance, par exemple, Kadratis ajoute des lignes pour décrire les liens entre les étapes. La colonne `file_version` indique alors 2. Vous pouvez vérifier ce fichier dans le même espace. Gardez toutes les lignes, colonnes et références sur une seule feuille. Avec l’éditeur étendu, vous pouvez modifier le statut d’un usage, les paramètres d’un job, les jobs d’un usage ou le choix d’une entrée existante. Vérifiez le rapport avant le chargement. Kadratis calcule le statut de l’instance à partir des usages.

Pour transférer tout l’espace avec les règles de mappage des champs, demandez à votre administrateur de transférer le tenant en incluant l’historique.

Avec le niveau Membre sur les applications, cliquez sur **Importer** et choisissez un fichier ou déposez-le dans la fenêtre **Importer le fichier des interfaces**. Si le fichier contient des liens réseau ou des serveurs qui exécutent des jobs, il faut aussi un accès en lecture à l’infrastructure.

1. Consultez le rapport. Il liste les enregistrements à créer ou à mettre à jour et explique les rejets éventuels. La section **À confirmer** signale les lignes qui utilisent un déploiement hors de l'environnement de leur instance, les jobs dont les paramètres ou les liens de messages seraient supprimés, et les autres interfaces concernées par la modification d'un job.
2. Cliquez sur **Charger** ou, si le rapport indique des changements à confirmer, sur **Confirmer et charger**.

Vous pouvez importer jusqu'à 100 interfaces par fichier. Une seule ligne rejetée bloque tout l'import. Charger deux fois les mêmes données ne crée aucun doublon. Les enregistrements absents du fichier sont conservés. Si les données changent après la vérification, consultez le rapport actualisé avant de relancer le chargement. Un fichier exporté avant que les jobs aient leurs propres lignes est refusé : exportez de nouveau les interfaces.

La fenêtre d’import propose deux fichiers pour démarrer. **Télécharger le modèle** donne les colonnes seules. **Télécharger un exemple** donne un classeur Excel avec une interface complète : deux flux via un middleware, une instance pour chacune des deux sociétés et un job qu’elles partagent. Sa feuille **Notes** dit ce que chaque colonne accepte, et sur quels types de ligne. Les références, comme `APP-11`, sont celles des données d’exemple Fromage & Co : remplacez-les par les vôtres. Vous pouvez aussi exporter quelques-unes de vos interfaces.

---

## L'espace de travail des Interfaces

Cliquez sur une ligne pour ouvrir l'espace de travail. Modifiez le nom dans l'en-tête et les propriétés de l'interface dans le panneau de droite. Trois de ses six onglets décrivent l’échange, de l’idée au détail :

- **Flux** dessine les flux logiques : les entrées, les sorties et ce qui achemine les données entre elles
- **Instances** documente le fonctionnement de ces flux dans chaque environnement : déploiements, jobs et connexions réseau
- **Mappage des données** précise les messages qui transitent et les champs qu’ils contiennent

**Vue d'ensemble** contient la spécification, **Relations** les liens avec les autres fiches, et **Historique** les [modifications de la fiche](record-history.md).

**Valeurs qui ne sont plus proposées** : le type d'interface, la catégorie de données, le cycle de vie, la criticité, la classification des données, le statut d'une instance, ainsi que le type de déclencheur, le modèle, le format produit et le mode d'authentification d'un job listent les valeurs encore proposées dans les [Paramètres de la cartographie](it-ops-settings.md). Une valeur dont la case **Ne plus proposer** est cochée reste sur les interfaces, les instances et les jobs qui l'ont déjà, et ils la gardent à l'enregistrement. Les autres ne peuvent pas la prendre, sur cette page ou par Kad.

L'en-tête propose **Voir sur la carte** et **Supprimer**. L'icône de corbeille affiche le nom de cette dernière action en infobulle (`applications:admin`). La confirmation effectue les mêmes vérifications que le bouton **Supprimer** de la liste et précise que la suppression est irréversible. Si l'interface a des instances, la fenêtre l’indique et propose **Supprimer également les instances**. Cochez cette option pour activer la suppression. Les instances sont supprimées avec l'interface et les connexions sont conservées. La liste s'ouvre ensuite.

### Propriétés de l'interface (panneau latéral)

Le panneau latéral reste visible sur chaque onglet. Cliquez sur son onglet **Propriétés** pour le replier ou le déplier. Faites glisser son bord gauche pour l'élargir ; un double-clic sur ce bord lui rend sa largeur habituelle, et votre navigateur retient la largeur choisie. Il regroupe ses champs en trois blocs :

**Identification** :

- **Référence** : Attribuée par Kadratis, en lecture seule
- **Code d'interface** : Votre propre code court
- **Sociétés** : Les sociétés que sert l'interface. Voir [Sociétés d'une interface](#companies-of-an-interface)
- **Processus métier** : Lien vers un processus métier du référentiel. Le choisir demande la lecture des processus métier : sans elle, le champ affiche **Valeur que vous ne pouvez pas afficher** quand un processus est défini, et l'enregistrement de l'interface conserve ce processus
- **Cycle de vie**
- **Créé le** et **Mis à jour le** : Dates en lecture seule

**Équipe** :

- **Responsables métier** : Parties prenantes métier redevables de l'intégration
- **Responsables IT** : Membres de l'équipe technique responsables de la maintenance

**Données et conformité** :

- **Type d'interface** (facultatif) : Votre propre classement de l'interface. Ses valeurs viennent de la liste **Types d'interface** des [Paramètres de la cartographie](it-ops-settings.md#interface-types)
- **Catégorie de données** (facultative) : Le type de données transférées
- **Criticité** : Importance métier
- **Classification des données** : Niveau de sensibilité
- **Contient des PII** : Lorsque cette option est activée, un champ **Description des PII** apparaît pour vous permettre de détailler quelles PII sont incluses
- **Résidence des données** : Pays où circulent les données

Les modifications de champs dans le panneau latéral sont enregistrées automatiquement : vous pouvez donc mettre à jour les propriétés depuis n'importe quel onglet sans changer de contexte. Les applications source et cible, le type de route et le middleware se définissent dans l'onglet Flux.

### Sociétés d'une interface { #companies-of-an-interface }

Kadratis réunit les sociétés desservies par chaque livraison. Avec une seule source et une seule cible, il tient compte des deux applications (voir [Applications](applications.md#panneau-proprietes)) :

- les sociétés que la source et la cible ont en commun ;
- sans société commune, les sociétés des deux.

Par exemple, SAP utilisé par A, B et C qui envoie vers Salesforce utilisé par A et B sert A et B. Une application de A qui envoie vers une application de B sert A et B. Les sociétés suivent les changements des deux applications. Le champ **Sociétés** a alors **Automatique** coché, suivi de ces sociétés. Il est coché par défaut. Quand toutes les sociétés en service de l’espace sont desservies, les écrans indiquent **Tout le groupe** au lieu de les énumérer. Quand ses instances fonctionnent pour d’autres sociétés que celles-ci, une icône d’information à côté du champ les nomme : ce sont celles que montrent la liste et la carte.

**Restreindre une interface** : quand les deux mêmes applications échangent des données différentes pour chaque société, créez une interface par société et cochez ses sociétés dans le champ **Sociétés**. Cocher une société décoche **Automatique** et restreint l'interface aux sociétés cochées. Le champ ne propose que les sociétés des applications sources et cibles. Recochez **Automatique**, ou décochez la dernière société, pour revenir aux sociétés calculées. Changer une source ou une cible est refusé quand la restriction nomme une société qui n'appartiendrait plus à aucune application source ou cible.

Si les données sont identiques et que seuls les déploiements varient d'une société à l'autre, gardez une seule interface et créez une [instance](#instances) par société.

Une société de la restriction qui n'appartient plus à aucune application source ou cible porte une icône d'avertissement. Décochez-la pour la retirer. Le filtre **Société hors des applications** de la liste retrouve ces interfaces.

Quand une société est retirée d'une application, les interfaces restreintes à cette société la perdent, ou sont supprimées quand c'était leur seule société. La fiche de l'application les liste avant tout enregistrement. Voir [Retirer une société](applications.md#removing-a-company).

**Sociétés et instances** : chaque flux d’une instance relie des déploiements qui servent une société de cette instance. L’instance sert les sociétés auxquelles elle est restreinte ou, sans restriction, toutes les sociétés de l’interface (voir [Instances](#instances)). Si vous modifiez les sociétés de l’interface, un déploiement peut ne plus servir aucune de ces sociétés. Le flux correspondant est alors retiré de son instance. Si une instance est restreinte à une société que l’interface ne sert plus, elle perd cette société. Avant tout enregistrement, une fenêtre liste les instances concernées, les flux laissés sans instance et les connexions qui perdent leur interface. Toute modification qui laisserait une restriction d’instance vide est refusée. Voir [Retirer une société](applications.md#removing-a-company).

---

### Vue d'ensemble

L'onglet Vue d'ensemble contient la **Spécification**, un document texte enrichi managé où vous décrivez l'interface de bout en bout : contexte métier, périmètre, contrat, exemples. C'est le document narratif principal de l'interface.

Décrivez dans cet onglet l'objectif et le périmètre de l'interface et résumez son fonctionnement. Détaillez les règles de mappage et les flux techniques dans leurs onglets respectifs.

---

### Flux { #flow }

À la création, choisissez les applications source et cible et le trajet. Pour un trajet via middleware, sélectionnez les applications qui acheminent les données. La liste propose les applications signalées comme ETL ou middleware.

Après enregistrement, suivez une ligne de gauche à droite. Survolez une sortie ou sélectionnez-la au clavier pour repérer les entrées qui l’alimentent. Un middleware peut transmettre les données sans les transformer.

Les flux directs sont regroupés. Chaque application apparaît une fois de chaque côté, avec une boîte **Direct** entre les sources et les destinations qu’elles alimentent. Si SAP envoie des données à Formation, Badge et Absences, le dessin montre une entrée et trois sorties. Des destinations partagent une boîte seulement si les mêmes sources les alimentent. Quand des flux aux libellés différents partagent une carte, celle-ci affiche leurs libellés, tout comme le champ **Flux**.

La source, la boîte et la destination ouvrent la même fenêtre. Quand la boîte contient plusieurs flux, choisissez celui à afficher dans **Flux**, en haut de la fenêtre.

Dans la fenêtre d’une entrée, d’une sortie, d’un middleware ou d’un flux direct existant, chaque champ s’enregistre tout seul : un choix aussitôt, un texte quand vous quittez le champ. La fenêtre reste ouverte jusqu’à ce que vous cliquiez sur **Fermer**. Si une modification supprime aussi des paramètres d’instance ou touche des règles de mappage, Kadratis demande d’abord une confirmation. **Retour** rétablit les champs.

Pour ajouter une source, cliquez sur **+** à côté d’**Entrées**. Pour ajouter une destination, cliquez sur **+** à côté de **Sorties**. Quand vous en ajoutez une, ou passez de **Direct** à **Via middleware** ou l’inverse, cliquez sur **Enregistrer** pour appliquer vos choix.

- Avec **Direct**, le **+** des sorties demande l’application cible et une ou plusieurs applications sources. Celui des entrées demande l’application source et une ou plusieurs applications cibles. Si l’interface n’a qu’une source ou qu’une cible, Kadratis la propose. Chaque couple d’applications a son propre flux. En direct, une règle de mappage lit les champs d’une seule source. Pour combiner les champs de plusieurs sources dans une même règle, utilisez un middleware.
- Avec **Via middleware**, une nouvelle entrée va de la source au middleware et une nouvelle sortie du middleware à la cible. Si l’interface a déjà une sortie derrière le middleware, une nouvelle entrée s’ouvre en **Via middleware** et alimente toutes les sorties. Une nouvelle sortie prend toutes les entrées de son middleware. Décochez ce qui ne convient pas.

Choisissez le middleware dans **Flux**. Si l’interface en utilise déjà un seul, Kadratis le présélectionne. Dans **Instances**, choisissez l’un de ses déploiements. Sur un flux existant, **Selon l’instance** indique que chaque instance peut utiliser un middleware différent.

Ouvrez une entrée pour choisir ses sorties, ou une sortie pour choisir ses entrées. Pour retirer un lien imposé par une règle active, modifiez d’abord la règle dans **Mappage des données**.

Vous pouvez passer en **Direct** depuis une entrée, une sortie ou la boîte du middleware, quand une seule entrée alimente la sortie. Depuis une entrée qui alimente plusieurs sorties, choisissez celle à modifier. L’entrée quitte le flux, sauf si elle alimente une autre sortie. Kadratis demande une confirmation seulement quand des instances ont déjà une configuration sur ce flux : elle sera à refaire.

Pour retirer une entrée, une sortie ou un flux direct, ouvrez-le et cliquez sur **Retirer**. Avant votre confirmation, la fenêtre liste les configurations, les liens réseau et les instances vides supprimés avec lui, les messages sans destination et les règles de mappage qui lisent l’entrée retirée. Les messages et leurs règles restent dans **Mappage des données**. Dans les règles listées, choisissez à nouveau l’entrée : le champ affiche **À préciser** en attendant. Quand une boîte contient plusieurs flux directs, seul celui choisi dans **Flux** est retiré. La dernière entrée et la dernière sortie n’ont pas de bouton **Retirer** : supprimez plutôt l’interface.

Ouvrez le middleware ou le flux direct pour voir les messages transmis à cette destination. Choisissez **Créer un message**, nommez-le puis cliquez sur **Créer et lier**. **Lier un message** ajoute un message existant. **Délier** conserve le message et toutes ses règles dans **Mappage des données**. Cliquez sur **Voir le mappage** à côté d’un message pour l’ouvrir. Dans le dessin, une icône de message dans la boîte centrale indique que des messages sont liés. Survolez-la pour en voir la liste, ou cliquez dessus pour ouvrir le premier dans **Mappage des données**.

#### Changer de route { #changing-the-route }

Pour modifier une seule livraison, ouvrez sa destination. Choisissez **Direct** ou un middleware et vérifiez les entrées qui alimentent cette destination. Par exemple, changer le trajet vers Formation conserve les livraisons Badge et Absences. Vérifiez les règles et les déploiements concernés avant de confirmer.

Quand vous modifiez le type de route, la source, la cible ou le middleware, un aperçu peut s’ouvrir. Kadratis demande une confirmation si le changement supprime une instance ou la configuration d’un flux, ou s'il touche une règle de mappage liée à un flux qui disparaît. L'aperçu indique les éléments suivants.

- Les instances et configurations supprimées, ou le message **Rien n'est supprimé. Les instances et leurs configurations restent.**
- Les connexions réseau qui n'auront plus de lien avec une interface
- Les flux remplacés par ceux de la nouvelle route, avec leur type de déclencheur, leur modèle, leur format et leur nom de job
- Les règles de mappage limitées à un flux qui disparaît. Pour chacune, choisissez un flux de la nouvelle route ou **Supprimer la règle**. Pour faire le même choix pour toutes les règles restantes, sélectionnez-le dans **Pour chaque règle sans choix** et cliquez sur **Appliquer**.
- Les obstacles au changement, par exemple un déploiement qui n'appartient pas à la nouvelle application

Si l’aperçu s’ouvre, rien n’est enregistré avant votre confirmation. Les changements sans aperçu sont enregistrés directement. Si vous revenez en arrière sans confirmer, l'interface reste en l'état.

---

<a id="environnements"></a>

### Instances { #instances }

Une instance est une façon dont l’interface fonctionne : dans un environnement, avec ses déploiements et ses jobs. Chaque instance a son propre dessin. Cliquez sur son nom pour le replier ou le déplier. Un lien depuis la [carte des interfaces](interface-map.md) vous amène à l’instance concernée. L’en-tête indique son environnement. Une instance de QA peut lire un déploiement de production.

Ouvrez la source ou la destination à configurer. En direct, la source, la boîte et la destination ouvrent la même fenêtre. Elle contient les déploiements, le statut, les [jobs](#jobs) et les connexions réseau de ce flux pour cette instance.

La fenêtre d’un flux existant enregistre chaque champ tout seul, comme dans [Flux](#flow), et se ferme avec **Fermer**. Une modification aux effets plus larges, par exemple le choix d’un déploiement d’un autre environnement, demande d’abord une confirmation.

**À compléter** signale un flux manquant. Ouvrez-le pour choisir ses déploiements. Si cette instance ne l’utilise pas, choisissez **Exclure de cette instance**. Un flux **Hors périmètre** ne compte ni dans le statut ni dans les sociétés desservies.

##### Sources et destinations { #sources-and-destinations }

Une instance peut utiliser plusieurs déploiements d’une même application, par exemple les deux déploiements de production d’un système d’usine. Cliquez sur **+** à côté d’**Entrées** (**Ajouter une source**) ou de **Sorties** (**Ajouter une destination**), puis choisissez le déploiement, son statut et, si vous le connaissez, son job. Kadratis le relie à tous les flux que son application a déjà dans cette instance. Le **+** est présent tant qu’un déploiement reste libre dans l’environnement de l’instance.

Via un middleware, une destination lit tous les déploiements de chacune de ses sources : **Alimenté par** indique **Tous les déploiements**. Choisissez un ou plusieurs déploiements pour ne lire que ceux-là.

##### Jobs { #jobs }

Un job est un nom et l’endroit où il s’exécute : un déploiement ou un serveur. Il porte ses propres paramètres techniques, et plusieurs flux et interfaces peuvent le partager. Un job est facultatif.

Saisissez le **Nom du job** et, dans **Exécuté sur**, l’application ou le serveur qui l’exécute. Pendant la saisie du nom, Kadratis propose les jobs existants, chacun avec son lieu d’exécution et les interfaces qui l’utilisent. Les jobs liés aux déploiements de la boîte viennent en premier, sous leur propre titre. Saisissez un nom, un lieu ou la référence d’une interface (`INT-33`) pour en trouver un. Choisissez-en un pour le lier avec ses paramètres. Si vous saisissez le nom et le lieu d’un job existant, Kadratis lie ce job. Un nom sans lieu crée un nouveau job, sauf si vous en choisissez un dans la liste.

**Ajouter un job** en ajoute un autre, dans toutes les fenêtres. Les jobs s’enchaînent dans l’ordre affiché.

- **Source ou destination** : un job ajouté ici appartient à ce flux. Un nouveau job reçoit le rôle **Extraction** sur une source et **Chargement** sur une destination. Derrière un middleware, la fenêtre montre aussi les jobs du middleware qui s’exécutent sur ce déploiement.
- **Direct** : saisissez les jobs une seule fois pour tous les flux de la boîte. Chaque flux garde ses déploiements, son statut, ses messages et ses connexions réseau. Les flux qui n’ont aucun job en commun sont dessinés séparément, chacun avec sa source et ses destinations. Les flux sans job restent regroupés avec les autres tant que la boîte ne se divise pas.
- **Middleware** : une seule boîte montre le middleware et les destinations qu’il alimente. Sa fenêtre liste les jobs qu’il exécute, ainsi que les jobs de ses sources et destinations qui s’exécutent ailleurs que sur leur propre déploiement. **Exécuté sur** propose d’abord le middleware, les sources qui l’alimentent et les destinations qu’il alimente. Décrivez le calcul dans **Mappage des données**.

Quand une boîte alimente plusieurs destinations, **S’applique à** indique si les jobs les servent toutes ou **Ce flux uniquement**. Le champ devient disponible dès qu’un job est saisi. Un flux sans job affiche un nom vide, même si les autres flux de sa boîte en ont un. Pour séparer une destination, ouvrez-la, choisissez **Ce flux uniquement** et saisissez un autre job : les autres flux gardent le leur.

Vous pouvez changer le nom ou le lieu d’un job dans ces fenêtres. Si une autre interface utilise ce job, l’interface ouverte reçoit son propre job, avec les mêmes paramètres et les mêmes liens de messages, et les autres interfaces gardent le leur. Sinon, le job lui-même est modifié. Pour renommer un job dans toutes ses interfaces, utilisez [sa fenêtre](#job-window).

La croix retire un job du flux. Retirer ou remplacer un job demande une confirmation quand des paramètres ou des liens de messages seraient perdus. Un job que plus aucun flux n’utilise est supprimé.

Une petite icône de terminal signale l’application ou le middleware où des jobs s’exécutent. Quand un job direct s’exécute en dehors des applications dessinées, ou quand l’endroit n’est pas précisé, l’icône est dans la boîte centrale. Survolez-la pour voir le nom des jobs, et l’endroit s’il est hors du dessin. Cliquez dessus pour ouvrir la fenêtre qui les liste.

Deux instances d’un même environnement peuvent utiliser les mêmes déploiements pour les mêmes sociétés, à condition que quelque chose les distingue, le plus souvent le job. Si une modification en faisait des doublons, par exemple le retrait d’un job, Kadratis la refuse et nomme les deux instances. Donnez un autre job à l’une des deux, ou supprimez-en une.

##### La fenêtre d’un job { #job-window }

La flèche au bout d’un job ouvre sa fenêtre. Sous le titre, **Utilisé par** nomme les interfaces qui utilisent le job. Chaque champ s’enregistre tout seul et vaut pour toutes ces interfaces.

- **Nom du job** et **Exécuté sur** : un nom et un lieu déjà pris par un autre job sont refusés
- **Rôle** : **Extraction**, **Transformation**, **Chargement**, un ou plusieurs
- **Type de déclencheur**, **Détails du déclenchement**, **Modèle** et **Format produit**. Le premier job d’un flux en reprend le type de déclencheur, le modèle et le format, s’ils sont renseignés
- **Mode d'authentification** et **URL de supervision**
- **Adresses source** et **Adresses cible** : une adresse par ligne
- **Notes**

**Messages dans INT-4** liste les messages de l’interface ouverte que ce job traite. Utilisez **Lier un message** pour en ajouter un, **Délier** pour le retirer et **Voir le mappage** pour ouvrir ses règles. Vous choisissez vous-même chaque lien.

##### Messages d’une instance { #instance-messages }

Par défaut, le middleware et le flux direct reprennent les messages définis dans **Flux**. Dès que vous ajoutez ou retirez un message ici, cette instance a sa propre liste pour cette destination. Si vous retirez le dernier message, la liste reste vide. Choisissez **Revenir à celle du flux** pour suivre à nouveau les changements du flux. L’icône de message de la boîte centrale liste les messages de cette instance. Toute modification des règles d’un message s’applique à tous les flux qui l’utilisent.

#### Ajouter ou modifier une instance { #environments }

Avec le droit `applications:member`, choisissez **Ajouter une instance** et remplissez la fenêtre.

1. **Environnement** : la liste propose les environnements où les applications de l’interface sont déployées.
2. **Statut** : il s’applique à l’instance et à tous ses flux. Vous pouvez ensuite modifier chacun dans sa propre fenêtre.
3. **Nom** et la restriction à certaines sociétés sont facultatifs.
4. Choisissez les déploiements source et destination, et celui du middleware s’il y en a un. Lorsqu’un seul déploiement est compatible dans cet environnement, il est présélectionné. Choisissez explicitement les déploiements des autres environnements. Quand une application n’a pas de déploiement dans cet environnement, **+ Créer le déploiement …** l’ajoute depuis la liste. En direct, choisissez un déploiement par application source et un par destination. Vous pouvez compléter un flux manquant plus tard.
5. **Nom du job** et **Exécuté sur** : choisissez un job existant, ou saisissez un nouveau nom et recherchez l’endroit où le job s’exécute (voir [Jobs](#jobs)). La liste des endroits commence par les déploiements que le job lit ou alimente. Viennent ensuite les autres applications déployées (un ordonnanceur, par exemple), puis les serveurs (pour une tâche planifiée, par exemple). Pour choisir ou voir un serveur, il faut avoir accès à Infrastructure. Sans cet accès, le champ indique que le serveur est masqué et vous ne pouvez pas le modifier. Un serveur ne peut pas être supprimé tant qu’un job s’y exécute. Quand l’instance a plusieurs jobs, ouvrez **Jobs** pour renseigner chacun d’eux.

Pour un démarrage commun, cliquez sur **Ajouter une destination** à côté de la première destination et choisissez chaque déploiement supplémentaire. Pour des démarrages séparés, créez une instance par site.

L’instance est active dès que l’un de ses flux est actif. Son statut est recalculé quand vous modifiez ou retirez un flux. Les sociétés desservies dépendent des déploiements. Une restriction réduit ce périmètre. Une deuxième instance dans le même environnement doit avoir d’autres déploiements, d’autres sociétés ou un autre job. Un nom ou un statut différent ne suffit pas.

À droite de l’en-tête d’une instance, deux icônes permettent de la modifier ou de la supprimer. **Modifier** change son environnement, son nom et sa restriction. Un nouvel environnement conserve les déploiements : vérifiez les écarts d’environnement et les règles de mappage qui deviennent applicables ou cessent de l’être. Retirer le dernier flux supprime aussi l’instance.

#### Déploiements et connexions réseau

Ouvrez une source ou une destination pour vérifier ses déploiements, son statut, ses jobs et ses connexions réseau. Un avertissement orange signale un déploiement hors de l’environnement ou du périmètre attendu. Un lien brisé orange indique un flux actif sans connexion réseau. Ouvrez l’icône du lien pour consulter les connexions. Il faut avoir accès à l’infrastructure. Retirer un lien conserve la [connexion](connections.md) dans le registre.

Pour lier une connexion, cliquez sur **Ajouter** dans les connexions réseau de sa fenêtre. La liste propose d’abord les connexions qui concernent un serveur du déploiement source ou destination. Décochez **Serveurs de ces déploiements uniquement** pour les voir toutes. Quand ces serveurs n’ont aucune connexion à proposer, la liste affiche d’emblée toutes les connexions.

---

### Mappage des données { #data-mapping }

Un message représente un type d’échange, par exemple une commande ou une annulation. Chaque message a ses propres groupes et règles. Sélectionnez un message dans le bandeau au-dessus des règles ou cliquez sur **Créer un message**. Vous pouvez choisir une destination dès maintenant ou lier le message plus tard dans **Flux**. Un même message peut desservir plusieurs destinations. La ligne sous le bandeau indique le message ouvert et ses destinations. Utilisez le crayon pour le renommer et la corbeille pour le supprimer. La suppression d’un message supprime ses règles et le retire de tous les flux auxquels il était lié. S’il contient des règles, la fenêtre montre d’abord ce que perd chaque sortie : le nombre de règles, les instances touchées et les entrées qu’elle ne reçoit plus. Si certaines règles n’indiquent pas leur sortie, seul le nombre total de règles est affiché. Avec ou sans règles, elle nomme les groupes que vous avez ajoutés, supprimés avec le message, et les jobs qui ne lui seront plus liés. Les jobs eux-mêmes et les déploiements restent. Le bouton indique **Supprimer quand même** quand le message a des règles, des groupes ajoutés ou des liens avec des flux ou des jobs, et **Supprimer** dans les autres cas.

Lisez chaque règle du champ source au champ cible en passant par l’opération. Dépliez ou repliez chaque groupe séparément. Utilisez les flèches de son en-tête pour voir les règles suivantes.

Recherchez un titre, un groupe ou un champ. Par exemple, la recherche `devise` peut retrouver la devise de la commande dans l’en-tête et le même champ source repris sur chaque ligne. Effacez la recherche pour retrouver toutes les règles.

1. Cliquez sur **+** à côté du groupe ou sur **Ajouter une règle**. Vérifiez les préfixes proposés et complétez les noms des champs. Vous pouvez écrire un champ avec sa structure, par exemple `commande.devise`.
2. Indiquez un titre, une opération et les champs source et cible. Les types des champs sont facultatifs. Une règle peut lire plusieurs champs ou fixer une valeur par défaut sans source.
3. Ouvrez **Règle métier, condition et portée** pour expliquer quand la règle s’applique, sélectionner les environnements et préciser son statut. Si la sélection est vide, la règle vaut pour tous les environnements déclarés. **Mise en œuvre et exemples** accueille les notes techniques et les exemples de valeurs.
4. Enregistrez la règle. Cliquez sur sa ligne pour la modifier. **Dupliquer** prépare une règle distincte avec les mêmes champs et paramètres. Donnez-lui un titre et vérifiez ses champs avant de l’enregistrer.

Utilisez **Gérer les groupes** pour créer, renommer ou supprimer un groupe. **En-tête** et **Ligne** sont permanents. Changez de groupe dans une règle pour la déplacer en conservant ses champs. Supprimer un groupe personnalisé laisse ses règles dans **Sans groupe**.

---

### Relations

L'onglet Relations montre ce dont cette interface dépend et ce qui dépend d'elle, avec ses liens et ses fichiers. Les documents de connaissance liés à l'interface viennent en premier, puis les interfaces en amont, les interfaces en aval, et les liens et fichiers. Le badge de l'onglet compte les interfaces en amont et en aval, et les liens et fichiers. Les documents de connaissance ne sont pas comptés.

**Interfaces en amont** et **Interfaces en aval** : un tableau chacune, avec la référence (`INT-4`), le nom, l'application source, l'application cible et le cycle de vie. Cliquez sur une ligne pour ouvrir l'interface. Une interface retirée reste listée, sa ligne grisée. Utilisez ces sections pour documenter un ordre, par exemple « Sync Commandes doit s'exécuter avant Sync Factures ».

Une dépendance va dans un seul sens. Si vous ajoutez l'interface B en amont de l'interface A, B apparaît en amont sur A uniquement. A n'apparaît pas en aval sur B.

**Ajouter et retirer des interfaces** (`applications:member`) : **Ajouter**, à droite d'une section, ouvre une recherche d'interfaces. Saisissez un nom ou une référence et choisissez un résultat : le lien est enregistré aussitôt. La recherche exclut cette interface et les interfaces déjà présentes dans la section. Pour retirer un lien, survolez la ligne et cliquez sur la croix au bout. Retirer un lien ne supprime aucune des deux interfaces. Les lecteurs voient les tableaux en lecture seule.

**Liens et fichiers** : les liens web de l'interface (spécifications, pages de documentation, tableaux de bord de supervision) et ses fichiers, une ligne chacun avec son nom, le domaine du lien ou la taille du fichier, et la date d'ajout. Cliquez sur un lien pour l'ouvrir dans un nouvel onglet, ou sur un fichier pour le télécharger. Avec `applications:member` :

- **Ajouter un lien** ouvre une boîte de dialogue pour une URL et un nom facultatif ; le lien est enregistré aussitôt. Pour modifier un lien, survolez sa ligne et cliquez sur le crayon.
- **Joindre un fichier** ouvre le sélecteur de fichiers. Vous pouvez aussi déposer des fichiers sur la section.
- Pour retirer un lien ou un fichier, survolez la ligne et cliquez sur la croix. Retirer un lien affiche un message et propose **Annuler**, qui recrée le lien. La suppression d'un fichier demande d'abord une confirmation.

**Astuce** : Joignez la spécification et les documents de mapping à l'interface, pour que les personnes qui l'exploitent les trouvent au même endroit.

---

## Copier des interfaces

Il existe trois façons de copier des interfaces dans Kadratis.

### Dupliquer l'interface (depuis la grille Interfaces)

Utilisez cela lorsque vous voulez une copie indépendante d'une interface, typiquement pour créer une intégration similaire entre les mêmes ou différentes applications.

1. Sélectionnez une interface dans la grille
2. Cliquez sur **Dupliquer l'interface**
3. Choisissez si vous voulez copier les instances (**Copier les instances**) :
   - **Sans les instances** : la copie reprend uniquement la définition de l'interface, les flux, les responsables et les métadonnées.
   - **Avec les instances** : la copie reprend aussi les instances et tout ce qui y est configuré. Vérifiez le descriptif de la copie avant de confirmer.
4. Dans **Sociétés de la copie**, gardez **Les mêmes que l'original**, ou réservez la copie à une société (voir ci-dessous)

Les groupes et les règles de mappage gardent leur ordre. Les affectations des champs, les conditions et les lieux de traitement se rapportent aux étapes correspondantes de la copie. Le choix d’une société nécessite le droit de lire les sociétés. Si l’interface change avant la confirmation, vérifiez les options de copie mises à jour.

Une copie avec les instances conserve leurs déploiements, leurs statuts, leurs exclusions et leurs liens réseau. Elle utilise les mêmes jobs que l’original : la modification d’un job partagé vaut pour les deux. Quand la copie remplace le déploiement où un job s’exécute, elle utilise le job du même nom sur le nouveau déploiement, ou le crée avec les mêmes paramètres. Les liens de messages des jobs vont vers les messages de la copie.

**Une copie pour une société** : utilisez-la quand les deux mêmes applications échangent les mêmes données pour une autre société, sur d'autres déploiements. Le champ propose les sociétés de la source et de la cible, et s'affiche quand elles en ont. La copie est restreinte à la société choisie. Chaque flux copié passe, côté par côté, sur le déploiement qui sert la société dans son environnement : parmi ceux qui la servent, celui qui a le moins de sociétés. Il reste sur un déploiement partagé par tout le groupe quand aucun autre ne sert la société de plus près. Un côté dont l'application n'utilise pas la société garde son déploiement, de même que ceux du middleware.

Si vous cochez **Copier les instances** et choisissez une société, la section **Instances à copier** liste les instances de l'interface, toutes cochées. Décochez celles que vous voulez exclure. Avant la confirmation, la fenêtre présente les flux, instance par instance.

- Les flux copiés sur les déploiements de la société, chacun avec ses deux déploiements
- Les flux non copiés et le motif. À une extrémité, plusieurs déploiements servent la société à égalité ou aucun ne la sert.
- **Aucun de ses flux ne peut être copié : cette instance n'est pas créée.**
- **Non copié (hors de la sélection)** regroupe les instances que vous avez décochées.

**Ce qui est copié** :

| Données | Copiées |
|---------|---------|
| Définition de l'interface (nom, apps, type de route) | Oui |
| Flux (extraction, transformation, chargement, direct) | Oui |
| Applications middleware | Oui |
| Responsables (métier et IT) | Oui |
| Sociétés de la restriction | Oui |
| Dépendances | Oui |
| Identifiants clés | Oui |
| Liens URL externes | Oui |
| Résidence des données | Oui |
| Spécification | Oui, avec ses images |
| Instances et leur configuration | Facultatif |
| Groupes et règles de mappage | Oui |
| Pièces jointes | Non |

La copie reçoit sa propre référence. En français, son nom se termine par « - copie ». Le code d’interface conserve le suffixe technique `-copy`. Un code vide reste vide.

### Migration de version (depuis le versionnage d'application)

Utilisez cela lors de la mise à niveau d'une application vers une nouvelle version et que vous devez migrer les interfaces vers la nouvelle version. Voir [Applications > Gestion des versions](applications.md#gestion-des-versions) pour les détails.

**Différences clés avec Dupliquer** :

| Aspect | Dupliquer | Migration de version |
|--------|-----------|----------------------|
| Objectif | Créer une copie indépendante | Migrer vers une nouvelle version d'app |
| Références d'app | Inchangées | Mises à jour vers la nouvelle version |
| Références middleware | Inchangées | Mises à jour si l'app est middleware |
| Dépendances | Copiées | Non copiées |
| Instances | Optionnel (déploiements inchangés, ou ceux de la société choisie) | Optionnel (déploiements mappés vers nouvelle app) |
| Cycle de vie | Préservé | Réinitialisé à Proposé |
| Suffixe de nom | « - copie » | « (nouvelle version) », dans votre langue |

---

## Demander à l'assistant

Demandez à Kad quelles sont les instances d'une interface, dans quels environnements, et quels déploiements elles utilisent, flux par flux.

Kad lit aussi les jobs : leur nom, l'application ou le serveur qui les exécute, leurs paramètres, les messages qui leur sont liés et les autres interfaces qui les utilisent. Il lit également le contenu des règles de mappage. Demandez par exemple : « Quelle interface lance le job Commandes de nuit ? » ou « Quelles règles d'INT-12 ont une condition ? »

Quand Kad lit une interface ou son historique, il ne reçoit ni les adresses source et cible, ni l'URL de supervision. Il vous invite à les consulter dans la fenêtre du job, dans l'onglet **Instances**.

Kad prépare les modifications des jobs sous forme d'aperçus que vous approuvez : ajouter un job, nouveau ou déjà utilisé par une interface, le modifier, le retirer, lier ou délier un message. Une modification vaut pour toutes les interfaces qui utilisent le job, et l'aperçu les nomme. Vous pouvez aussi demander un autre nom ou un autre lieu pour une seule interface. Kad ne peut pas annuler ces modifications : demandez-en une nouvelle.

[Kad](ai-assistant.md) lit le type de chaque interface et peut retrouver les interfaces par type. Il lit aussi leurs sociétés, calculées ou restreintes. Il peut restreindre une interface à certaines sociétés, ou effacer la restriction, sous forme d'aperçu que vous approuvez. Quand la modification retire des flux d’une instance, l'aperçu les liste, et l'approbation les vérifie de nouveau. Une telle modification ne peut pas être annulée : changez de nouveau les sociétés par un nouvel aperçu.

Kad peut rattacher une instance à un autre environnement en conservant ses déploiements. Vérifiez l'aperçu et approuvez la modification. Vous pouvez aussi demander à Kad de changer une route. Indiquez-lui quelles règles de mappage déplacer vers un nouveau flux et lesquelles supprimer. Vérifiez les instances, les configurations et les liens réseau concernés avant d'approuver.

Demandez à Kad de modifier le statut d’un seul usage. Si le même flux sert plusieurs fois, demandez à Kad de lister les usages de l’instance et précisez le numéro souhaité. Vérifiez les déploiements et le statut proposé avant d’approuver.

---

## Conseils

- **Documentez d'abord l'objectif** dans la **Spécification** de l'onglet Vue d'ensemble avant de détailler les flux et les instances.
- **Utilisez le panneau latéral depuis n'importe quel onglet** : Responsables, criticité, indicateur PII et le reste persistent immédiatement, vous pouvez donc les mettre à jour pendant que vous examinez les règles ou les instances.
- **Utilisez une seule interface pour plusieurs environnements** en créant une instance par environnement. Ajoutez des instances quand des sites ou des sociétés l'exécutent sur leurs propres déploiements.
- **Groupez vos règles de mappage** : Pour les interfaces ayant plus de quelques champs, organisez les règles en groupes de mappage (En-tête, Lignes d'articles, Pied de page, etc.). Cela rend la revue et l'analyse d'impact bien plus faciles.
- **Gardez le middleware explicite** : Si les données passent par un middleware, définissez le type de route sur **Via middleware** dans l'onglet Flux et choisissez les applications middleware. La Carte des interfaces affichera alors le chemin de données réel.
- Pour créer une interface semblable à une autre, cliquez sur **Dupliquer l'interface** afin de copier tous ses paramètres, puis modifiez ce qui diffère. Pour un seul émetteur et plusieurs destinataires, gardez une seule interface et ajoutez chaque destination dans **Flux**, avec le **+** à côté de **Sorties**.
- Dans **Instances**, **associez chaque source et chaque destination à sa connexion réseau** pour suivre le chemin complet de l'interface métier jusqu'au réseau.
