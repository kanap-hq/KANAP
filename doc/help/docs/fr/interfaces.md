# Interfaces

Les interfaces décrivent les flux de données logiques entre vos applications. Chaque interface précise quelles données sont échangées et dans quel but, indépendamment de la mise en œuvre technique. Dans l'espace de travail, vous décrivez l'interface et les tronçons que parcourent les données. Vous configurez son fonctionnement dans chaque environnement à travers ses instances, définissez les règles de mappage des champs et associez d'autres interfaces, des documents et des pièces jointes.

## Premiers pas

Rendez-vous dans **Cartographie > Interfaces** pour voir votre registre d'intégration. Cliquez sur **Ajouter une interface** pour créer une nouvelle entrée, ou ouvrez-en une existante pour la modifier.

**Ajouter une interface** ouvre la page de l'interface sur l'onglet **Flux**, où se trouvent ses champs obligatoires :

- Le titre : un nom descriptif pour l'intégration
- **Application source** et **Application cible**, dans l'onglet **Flux**

Vous pouvez les remplir dans l'ordre de votre choix. Rien n'est enregistré tant que les trois ne sont pas remplis. Dès qu'ils le sont, Kadratis crée l'interface avec tout ce que contient le brouillon et lui attribue sa référence (`INT-4`). La page passe à l'interface, et **Instances**, **Mappage des données**, **Relations** et **Historique** s'ouvrent.

Définissez le **Type de route** dès le départ. Il détermine les tronçons générés automatiquement et le contenu des onglets Flux et Instances.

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

Recherchez une application, un libellé de flux, un titre de règle de mappage ou un champ mappé. Chaque interface trouvée apparaît une seule fois. La consultation et la modification des liens réseau nécessitent le droit de lecture sur l’infrastructure. Kadratis vérifie à nouveau vos droits à la confirmation.

**Colonnes par défaut** :

- **Référence** : La référence attribuée par Kadratis (`INT-4`)
- **Nom** : Nom de l'interface
- **Environnements** affiche un point de couleur pour chaque environnement où l'interface a une instance (PROD, QA, DEV, par exemple).
- **App source** et **App cible** présentent toutes les applications sources et destinataires.
- **Type de route** affiche les deux types si certains flux sont directs et d’autres passent par un middleware. Chacun des deux filtres retrouve l’interface.
- **Middleware** présente les applications intermédiaires par ordre alphabétique.
- **Modèle** et **Format** regroupent les valeurs de tous les tronçons. Survolez la cellule pour voir la liste complète.
- **Sociétés** : Les sociétés de l'interface (voir [Sociétés d'une interface](#companies-of-an-interface))
- **Cycle de vie** : Statut actuel
- **Criticité** : Importance métier
- **Créée** : Quand l'enregistrement a été créé

**Colonnes supplémentaires** (via le sélecteur de colonnes) :

- **Processus métier** : Processus métier lié
- **Code d'interface** : Votre propre code court, s'il est renseigné
- **Type d'interface** : Votre propre classement de l'interface
- **Catégorie de données** : Type de données transférées
- **Contient des PII** : Si l'interface manipule des données personnelles
- **Restreint à** : Les sociétés auxquelles l'interface est restreinte, quand elle l'est
- **Société hors des applications** : **Oui** quand la restriction nomme une société d'aucune des deux applications
- **Couverture env.** indique le nombre d'environnements où l'interface a une instance.
- **Liaisons** indique le nombre de liaisons de ses instances.
- **Instances** indique le nombre de ses instances.
- **Demi-interfaces** indique le nombre de [demi-interfaces](#half-interfaces) utilisées par ses tronçons.

Les points de couleur de la colonne **Environnements** et les quatre décomptes tiennent compte des filtres du menu **Instances**. Survolez l'en-tête d'une colonne de décompte pour en savoir plus ou cliquez dessus pour trier les résultats.

**Filtrage** :

- Recherche rapide par nom, référence, code d'interface ou finalité métier
- Filtres de colonne sur les colonnes texte
- Dans **Middleware**, cochez une ou plusieurs applications. Chaque interface qui passe par au moins une des applications cochées apparaît une seule fois. La référence (`APP-7`) distingue les applications de même nom. **Sans middleware** retrouve les interfaces sans application intermédiaire renseignée. Combinez ce filtre avec **Type de route** pour affiner les résultats.
- Dans **Modèle** ou **Format**, il suffit qu’une des valeurs cochées soit présente. En combinant REST et XML, vous retrouvez les interfaces qui utilisent les deux, même sur des tronçons différents. Chaque interface apparaît une seule fois.
- **Sociétés** et **Restreint à** filtrent par société. **Aucune** retrouve les interfaces sans société
- **Société hors des applications** filtre sur **Oui** pour retrouver les restrictions à revoir
- **Cycle de vie**, **Criticité**, **Processus métier**, **Type d'interface**, **Catégorie de données** et **Contient des PII** utilisent des filtres par cases à cocher : vous pouvez choisir plusieurs valeurs à la fois. Les filtres **Criticité**, **Type d'interface** et **Catégorie de données** proposent aussi **(Vide)** pour les interfaces sans valeur

Au-dessus de la grille, cliquez sur **Instances** pour filtrer les interfaces en fonction de leurs [instances](#instances). Le bouton indique le nombre de filtres actifs. Cliquez sur la croix pour les effacer.

- **Environnement** désigne celui de l'instance (**Tous** par défaut).
- **Utilise un déploiement de** sélectionne les instances dont au moins une liaison utilise un déploiement de l'environnement choisi (**Indifférent** par défaut).
- **Utilise un autre environnement que le sien** sélectionne les instances qui utilisent un déploiement hors de leur environnement, par exemple une instance de QA qui lit une source de production.
- **Passage entre environnements** sélectionne les instances dont une liaison relie deux déploiements d'environnements différents.

Une même instance doit remplir toutes les conditions. Par exemple, pour trouver les tests qui utilisent des systèmes de production, choisissez **QA** dans **Environnement** et **Production** dans **Utilise un déploiement de**. Une interface qui a sa propre instance de production apparaît uniquement si son instance de QA utilise aussi la production. Le même menu permet de filtrer la [Carte des interfaces](interface-map.md) et l'onglet **Tronçons** d'une application middleware.

**Tri** :

- **Criticité** trie par gravité, dans l'ordre des niveaux définis dans [Classifications et continuité](it-ops-settings.md#classifications-et-continuite). Les interfaces sans valeur viennent en dernier

**Actions** :

- **Ajouter une interface** : Créer une nouvelle interface (nécessite `applications:member`)
- **Dupliquer l'interface** : Créer une copie d'une interface sélectionnée (nécessite `applications:member`). Sélectionnez exactement une ligne pour activer cette action. Une boîte de dialogue vous permet de choisir si vous voulez copier les liaisons d'environnement, et si la copie est faite pour une société. Voir [Copier des interfaces](#copier-des-interfaces) ci-dessous.
- **Supprimer** retire les interfaces sélectionnées (`applications:admin`). Avant la confirmation, la fenêtre indique quelles interfaces ont des liaisons et combien elles en ont. Par défaut, ces interfaces sont conservées. Cochez **Supprimer également les liaisons associées** pour les supprimer avec leurs liaisons. Leurs connexions sont conservées. Le message précise ensuite quelles interfaces ont été supprimées et lesquelles ont été conservées, avec le motif.
- **Importer** et **Exporter** permettent de lire et de produire le [fichier des interfaces](#the-interface-file).

### Par demi-interface

Au-dessus de la grille, choisissez **Par demi-interface** pour regrouper les résultats par tronçon partagé. Développez un groupe pour voir les interfaces qui l'utilisent. Le groupe **Sans demi-interface** réunit les autres. Choisissez **Par interface** pour revenir à la liste. Les deux vues partagent la recherche, les filtres de colonne et le menu **Instances**.

**Voir les N dans la liste** vous ramène à la liste filtrée sur cette demi-interface. Une pastille affiche **Demi-interface** et son nom, avec un bouton pour effacer le filtre. Si vous ouvrez une interface depuis un groupe, les flèches Précédent et Suivant de sa fiche vous permettent de parcourir les interfaces de ce groupe.

---

## Le fichier des interfaces { #the-interface-file }

Le fichier des interfaces est un fichier CSV ou un classeur Excel à une seule feuille. Chaque ligne décrit une interface, un tronçon, une demi-interface, une configuration partagée, une instance, une liaison ou un lien vers une connexion réseau. La colonne `row_type` indique le type de ligne. Les noms de colonnes restent en anglais dans toutes les langues. Le fichier utilise les codes des valeurs des listes de vos paramètres. Pour une interface, `interface_type` et `data_category` sont facultatifs.

Avec le niveau Lecteur sur les applications, cliquez sur **Exporter** pour télécharger les résultats au format CSV ou Excel. L'export tient compte de la recherche, des filtres de colonne, du menu **Instances** et du filtre par demi-interface. Il inclut les tronçons, les instances, les liaisons, les demi-interfaces et les configurations partagées. L'export des liens réseau et des serveurs qui exécutent des jobs demande un accès en lecture à l'infrastructure. Un message vous avertit s'ils ont été omis.

Les échanges simples gardent le format habituel. Si un tronçon est utilisé plusieurs fois dans une instance, par exemple, Kadratis ajoute des lignes pour décrire les liens entre les étapes. La colonne `file_version` indique alors 2. Vous pouvez vérifier ce fichier dans le même espace. Gardez toutes les lignes, colonnes et références sur une seule feuille. Avec l’éditeur étendu, vous pouvez modifier le statut d’un usage, les paramètres d’un traitement privé ou le choix d’une entrée existante. Vérifiez le rapport avant le chargement. Kadratis calcule le statut de l’instance à partir des usages.

Pour transférer tout l’espace avec les règles de mappage des champs, demandez à votre administrateur de transférer le tenant en incluant l’historique.

Avec le niveau Membre sur les applications, cliquez sur **Importer** et choisissez un fichier ou déposez-le dans la fenêtre **Importer le fichier des interfaces**. Si le fichier contient des liens réseau ou des serveurs qui exécutent des jobs, il faut aussi un accès en lecture à l’infrastructure.

1. Consultez le rapport. Il liste les enregistrements à créer ou à mettre à jour et explique les rejets éventuels. La section **À confirmer** signale les liaisons qui utilisent un déploiement hors de l'environnement de leur instance. Elle indique aussi combien d'autres interfaces sont concernées par la modification d'une demi-interface ou d'une configuration partagée.
2. Cliquez sur **Charger** ou, si le rapport indique des changements à confirmer, sur **Confirmer et charger**.

Vous pouvez importer jusqu'à 100 interfaces par fichier. Une seule ligne rejetée bloque tout l'import. Charger deux fois les mêmes données ne crée aucun doublon. Les enregistrements absents du fichier sont conservés. Si les données changent après la vérification, consultez le rapport actualisé avant de relancer le chargement.

Pour obtenir un modèle, exportez quelques interfaces simples.

---

## L'espace de travail des Interfaces

Cliquez sur une ligne pour ouvrir l'espace de travail. Parmi ses six onglets, **Historique** permet de consulter les [modifications de la fiche](record-history.md). Modifiez le nom dans l'en-tête et les propriétés de l'interface dans le panneau de droite.

**Valeurs qui ne sont plus proposées** : le type d'interface, la catégorie de données, le cycle de vie, la criticité, la classification des données, ainsi que le statut et le mode d'authentification d'une liaison listent les valeurs encore proposées dans les [Paramètres de la cartographie](it-ops-settings.md). Une valeur dont la case **Ne plus proposer** est cochée reste sur les interfaces et les liaisons qui l'ont déjà, et elles la gardent quand elles sont enregistrées. Les autres ne peuvent pas la prendre, sur cette page ou par Kad. Dans l'onglet **Flux**, un déclencheur, un modèle ou un format qui n'est plus proposé reste disponible tant qu'un tronçon de l'interface l'utilise.

L'en-tête propose **Voir sur la carte**, **Créer une série** (voir [Créer une série](#creating-a-series)) et **Supprimer**. L'icône de corbeille affiche le nom de cette dernière action en infobulle (`applications:admin`). La confirmation effectue les mêmes vérifications que le bouton **Supprimer** de la liste et précise que la suppression est irréversible. Si l'interface a des liaisons, la fenêtre les décrit et propose **Supprimer également les liaisons associées**. Cochez cette option pour activer la suppression. Les liaisons sont supprimées avec l'interface et les connexions sont conservées. La liste s'ouvre ensuite.

### Propriétés de l'interface (panneau latéral)

Le panneau latéral reste visible sur chaque onglet. Cliquez sur son onglet **Propriétés** pour le replier ou le déplier. Faites glisser son bord gauche pour l'élargir ; un double-clic sur ce bord lui rend sa largeur habituelle, et votre navigateur retient la largeur choisie. Il regroupe ses champs en trois blocs :

**Identification** :

- **Référence** : Attribuée par Kadratis, en lecture seule
- **Code d'interface** : Votre propre code court
- **Sociétés** : Les sociétés que sert l'interface. Voir [Sociétés d'une interface](#companies-of-an-interface)
- **Processus métier** : Lien vers un processus métier du référentiel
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

Par exemple, SAP utilisé par A, B et C qui envoie vers Salesforce utilisé par A et B sert A et B. Une application de A qui envoie vers une application de B sert A et B. Les sociétés suivent les changements des deux applications. Le champ **Sociétés** a alors **Automatique** coché, suivi de ces sociétés. Il est coché par défaut.

**Restreindre une interface** : quand les deux mêmes applications échangent des données différentes pour chaque société, créez une interface par société et cochez ses sociétés dans le champ **Sociétés**. Cocher une société décoche **Automatique** et restreint l'interface aux sociétés cochées. Le champ ne propose que les sociétés des applications sources et cibles. Recochez **Automatique**, ou décochez la dernière société, pour revenir aux sociétés calculées. Changer une source ou une cible est refusé quand la restriction nomme une société qui n'appartiendrait plus à aucune application source ou cible.

Si les données sont identiques et que seuls les déploiements varient d'une société à l'autre, gardez une seule interface et créez une [instance](#instances) par société.

Une société de la restriction qui n'appartient plus à aucune application source ou cible porte une icône d'avertissement. Décochez-la pour la retirer. Le filtre **Société hors des applications** de la liste retrouve ces interfaces.

Quand une société est retirée d'une application, les interfaces restreintes à cette société la perdent, ou sont supprimées quand c'était leur seule société. La fiche de l'application les liste avant tout enregistrement. Voir [Retirer une société](applications.md#removing-a-company).

Pour vérifier les **sociétés et liaisons** d'une interface, examinez ses instances. Chaque liaison relie des déploiements qui servent une société de son instance. L'instance sert les sociétés auxquelles elle est restreinte ou, sans restriction, toutes les sociétés de l'interface (voir [Instances](#instances)). Si vous modifiez les sociétés de l'interface, un déploiement peut ne plus servir aucune de ces sociétés. La liaison correspondante est alors supprimée. Si une instance est restreinte à une société que l'interface ne sert plus, elle perd cette société. Avant tout enregistrement, une fenêtre liste les liaisons et les instances concernées, les tronçons laissés sans liaison et les connexions qui perdent leur interface. Toute modification qui laisserait une restriction d'instance vide est refusée. Voir [Retirer une société](applications.md#removing-a-company).

---

### Vue d'ensemble

L'onglet Vue d'ensemble contient la **Spécification**, un document texte enrichi managé où vous décrivez l'interface de bout en bout : contexte métier, périmètre, contrat, exemples. C'est le document narratif principal de l'interface.

Décrivez dans cet onglet l'objectif et le périmètre de l'interface et résumez son fonctionnement. Détaillez les règles de mappage et les tronçons techniques dans leurs onglets respectifs.

---

### Flux { #flow }

À la création, choisissez les applications source et cible et le trajet. Pour un trajet via middleware, sélectionnez les applications qui acheminent les données. La liste propose les applications signalées comme ETL ou middleware.

Après enregistrement, suivez une liaison de gauche à droite. Survolez une sortie ou sélectionnez-la au clavier pour repérer les entrées qui l’alimentent. Un middleware peut transmettre les données sans les transformer.

Les transferts directs sont regroupés. Chaque application apparaît une fois de chaque côté, avec une boîte **Direct** entre les sources et les destinations qu’elles alimentent. Si SAP envoie des données à Formation, Badge et Absences, l’en-tête indique **Entrées (1) → Sorties (3)**. Des destinations partagent une boîte seulement si les mêmes sources les alimentent. Quand des transferts aux libellés différents partagent une carte, celle-ci affiche leurs libellés, tout comme le champ **Transfert**.

La source, la boîte et la destination ouvrent la même fenêtre. Quand la boîte contient plusieurs transferts, choisissez celui à afficher dans **Transfert**, en haut de la fenêtre.

Dans la fenêtre d’une entrée, d’une sortie, d’un middleware ou d’un transfert direct existant, chaque champ s’enregistre tout seul : un choix aussitôt, un texte quand vous quittez le champ. La fenêtre reste ouverte jusqu’à ce que vous cliquiez sur **Fermer**. Si une modification supprime aussi des paramètres d’instance ou touche des règles de mappage, Kadratis demande d’abord une confirmation. **Retour** rétablit les champs.

Quand vous ajoutez une entrée ou une sortie, ou passez de **Direct** à **Via middleware** ou l’inverse, cliquez sur **Enregistrer** pour appliquer vos choix.

Pour ajouter des transferts directs, cliquez sur **Sortie** et choisissez **Direct**. Sélectionnez l’application cible et une ou plusieurs applications sources. Avec **Entrée**, sélectionnez l’application source et une ou plusieurs applications cibles. Si l’interface n’a qu’une source ou qu’une cible, Kadratis la propose. Chaque couple d’applications a son propre transfert. En direct, une règle de mappage lit les champs d’une seule source. Pour combiner les champs de plusieurs sources dans une même règle, utilisez un middleware.

Avec **Via middleware**, **Entrée** ajoute un transfert de la source vers le middleware et **Sortie** un transfert du middleware vers la cible. Si l’interface n’a qu’une sortie derrière le middleware, une nouvelle entrée s’ouvre en **Via middleware** et alimente cette sortie, même si d’autres entrées l’alimentent déjà. S’il y a plusieurs sorties, la fenêtre les liste : cochez celles que la nouvelle entrée alimente.

Choisissez le middleware dans **Flux**. Si l’interface en utilise déjà un seul, Kadratis le présélectionne. Dans **Instances**, choisissez l’un de ses déploiements. Sur un transfert existant, **Selon l’instance** indique que chaque instance peut utiliser un middleware différent.

Ouvrez une entrée pour choisir ses sorties, ou une sortie pour choisir ses entrées. Pour retirer une liaison imposée par une règle active, modifiez d’abord la règle dans **Mappage des données**.

Depuis une entrée existante, vous pouvez passer en **Direct** si cette entrée alimente seule une sortie indépendante. Si plusieurs sorties conviennent, choisissez celle à modifier. L’entrée reste disponible via le middleware.

Pour retirer une entrée, une sortie ou un transfert direct, ouvrez-le et cliquez sur **Retirer**. Avant votre confirmation, la fenêtre liste les liaisons, les liens réseau et les instances vides supprimés avec lui, les messages sans destination et les règles de mappage qui lisent l’entrée retirée. Les messages et leurs règles restent dans **Mappage des données**. Dans les règles listées, choisissez à nouveau l’entrée : le champ affiche **À préciser** en attendant. Quand une boîte contient plusieurs transferts directs, seul celui choisi dans **Transfert** est retiré. La dernière entrée et la dernière sortie n’ont pas de bouton **Retirer** : supprimez plutôt l’interface.

Ouvrez le middleware ou le transfert direct pour voir les messages transmis à cette destination. Choisissez **Créer un message**, nommez-le puis cliquez sur **Créer et lier**. **Lier un message** ajoute un message existant. **Délier** conserve le message et toutes ses règles dans **Mappage des données**. Cliquez sur **Voir le mappage** à côté d’un message pour l’ouvrir. Dans le dessin, une icône de message dans la boîte centrale indique que des messages sont liés. Survolez-la pour en voir la liste, ou cliquez dessus pour ouvrir le premier dans **Mappage des données**.

#### Changer de route { #changing-the-route }

Pour modifier une seule livraison, ouvrez sa destination. Choisissez un trajet direct ou un middleware et vérifiez les entrées qui alimentent cette destination. Par exemple, changer le trajet vers Formation conserve les livraisons Badge et Absences. Vérifiez les règles et les déploiements concernés avant de confirmer.

Quand vous modifiez le type de route, la source, la cible ou le middleware, un aperçu peut s’ouvrir. Kadratis demande une confirmation si le changement supprime une instance ou une liaison, ou s'il touche une règle de mappage liée à un tronçon qui disparaît. L'aperçu indique les éléments suivants.

- Les instances et liaisons supprimées, ou le message **Rien n'est supprimé. Les instances et leurs liaisons restent.**
- Les connexions réseau qui n'auront plus de lien avec une interface
- Les tronçons remplacés par ceux de la nouvelle route, avec leur type de déclencheur, leur modèle, leur format et leur nom de job
- Les règles de mappage limitées à un tronçon qui disparaît. Pour chacune, choisissez un tronçon de la nouvelle route ou **Supprimer la règle**. Pour faire le même choix pour toutes les règles restantes, sélectionnez-le dans **Pour chaque règle sans choix** et cliquez sur **Appliquer**.
- Les obstacles au changement, par exemple un déploiement qui n'appartient pas à la nouvelle application ou une demi-interface incompatible avec les nouvelles applications

Si l’aperçu s’ouvre, rien n’est enregistré avant votre confirmation. Les changements sans aperçu sont enregistrés directement. Si vous revenez en arrière sans confirmer, l'interface reste en l'état.

---

<a id="environnements"></a>

### Instances { #instances }

Chaque instance a son propre dessin. Cliquez sur son nom pour le replier ou le déplier. Un lien depuis la [carte des interfaces](interface-map.md) vous amène à l’instance concernée. L’en-tête indique son environnement. Une instance de QA peut lire un déploiement de production.

Ouvrez l’entrée ou la sortie à configurer. En direct, la source, la boîte et la destination ouvrent la même fenêtre. Dans **Adresses, format et réseau**, choisissez le déclencheur, le modèle et le format du transfert pour cette instance. Vous pouvez par exemple recevoir du CSV et envoyer du XML. Votre navigateur conserve le dernier état de la section, ouvert ou replié.

La fenêtre d’une liaison existante enregistre chaque champ tout seul, comme dans [Flux](#flow), et se ferme avec **Fermer**. Une modification aux effets plus larges, par exemple sur une configuration partagée, demande d’abord une confirmation.

Les transferts directs sont regroupés par déploiement, autour d’une boîte **Direct**. Saisissez le nom du job et **Exécuté sur** une seule fois pour tous les transferts de la boîte. Chaque transfert garde ses déploiements, son statut, ses messages, ses adresses et ses connexions réseau.

Une petite icône de terminal signale l’application ou le middleware où un job s’exécute. Quand un job s’exécute en dehors des applications dessinées, ou quand l’endroit n’est pas précisé, l’icône est dans la boîte centrale. Survolez-la pour voir le nom du job, et l’endroit s’il est hors du dessin. Cliquez dessus pour ouvrir le job.

Les transferts dont les noms de job diffèrent sont dessinés séparément, chacun avec sa source et ses destinations. Il en va de même pour un même nom de job exécuté à des endroits différents. Pour séparer une destination, ouvrez-la, choisissez **Ce transfert uniquement** dans **S’applique à** et saisissez un autre nom de job. Ce choix apparaît dès que le groupe a un nom de job. Les transferts sans nom de job restent regroupés avec les autres tant qu’un seul nom de job est connu.

Deux instances d’un même environnement peuvent utiliser les mêmes déploiements pour les mêmes sociétés, à condition que quelque chose les distingue, le plus souvent le nom du job. Si une modification en faisait des doublons, par exemple en vidant un nom de job, Kadratis la refuse et nomme les deux instances. Donnez un autre job à l’une des deux, ou supprimez-en une.

Ouvrez le middleware pour voir les entrées, les jobs et la sortie de ce trajet. Cliquez sur une ligne pour la modifier. Si le middleware exécute un job distinct, choisissez **Ajouter un job technique**. Cette étape s’ajoute au flux. Configurez-la dans chaque instance. Décrivez le calcul dans **Mappage des données**.

Par défaut, le middleware et le transfert direct reprennent les messages définis dans **Flux**. Dès que vous ajoutez ou retirez un message ici, cette instance a sa propre liste pour cette destination. Si vous retirez le dernier message, la liste reste vide. Choisissez **Revenir à celle du flux** pour suivre à nouveau les changements du flux. L’icône de message de la boîte centrale liste les messages de cette instance. Toute modification des règles d’un message s’applique à tous les trajets qui l’utilisent.

**À compléter** signale un transfert manquant. Ouvrez-le pour choisir ses déploiements. Si cette instance ne l’utilise pas, choisissez **Exclure de cette instance**. Un transfert **Hors périmètre** ne compte ni dans le statut ni dans les sociétés desservies.

#### Demi-interfaces { #half-interfaces }

Une demi-interface est une extraction ou un chargement que plusieurs interfaces partagent. L’application métier, le middleware et le sens de l’échange sont les mêmes. Elle fournit les valeurs par défaut de chaque liaison. Ses [configurations partagées](#shared-configurations) contiennent les déploiements et les valeurs techniques. Chaque liaison peut avoir son propre déclencheur et son propre modèle.

Dans **Flux**, ouvrez l’entrée ou la sortie et cliquez sur le nom de la demi-interface pour consulter son application, son middleware, ses usages et son historique. Pour supprimer une demi-interface ou une configuration inutilisée, ouvrez l’[onglet Tronçons du middleware](applications.md#legs). Cette opération demande le niveau Administrateur sur les applications.

Une demi-interface est créée par une [série](#creating-a-series) avec **Partager le tronçon commun**, par le [fichier des interfaces](#the-interface-file) ou par Kad. Pour qu’un même job serve à plusieurs interfaces, ouvrez l’entrée ou la sortie dans **Instances** et choisissez **Réutiliser un traitement**. Le bouton apparaît quand une autre instance a déjà un traitement entre les mêmes déploiements et dans le même format.

Quand un tronçon utilise une demi-interface, la fenêtre de l’entrée ou de la sortie propose deux actions avec le droit `applications:member`.

- **Modifier pour tous** permet de modifier le nom et les quatre valeurs de la demi-interface. L'aperçu liste les interfaces et les instances concernées. Confirmez avec **Enregistrer pour tous**.
- **Rendre indépendant** donne au tronçon sa propre copie des valeurs actuelles. Ses liaisons qui utilisaient une configuration partagée reçoivent aussi leur propre copie des valeurs et des liens réseau. La demi-interface reste disponible pour les autres interfaces.

#### Ajouter ou modifier une instance { #environments }

Avec le droit `applications:member`, choisissez **Ajouter une instance** et remplissez la fenêtre.

1. **Environnement** : la liste propose les environnements où les applications de l’interface sont déployées.
2. **Statut** : il s’applique à l’instance et à tous ses transferts. Vous pouvez ensuite modifier chaque transfert dans sa propre fenêtre.
3. **Nom** et la restriction à certaines sociétés sont facultatifs.
4. Choisissez les déploiements source et destination, et celui du middleware s’il y en a un. Lorsqu’un seul déploiement est compatible dans cet environnement, il est présélectionné. Choisissez explicitement les déploiements des autres environnements. En direct, choisissez un déploiement par application source et un par destination. Vous pouvez compléter un tronçon manquant plus tard.
5. **Nom du job** et **Exécuté sur** : recherchez l’endroit où le job s’exécute. La liste commence par les déploiements que le job lit ou alimente. Viennent ensuite les autres applications déployées (un ordonnanceur, par exemple), puis les serveurs (pour une tâche planifiée, par exemple). Pour choisir ou voir un serveur, il faut avoir accès à Infrastructure. Sans cet accès, le champ indique que le serveur est masqué et vous ne pouvez pas le modifier. Un serveur ne peut pas être supprimé tant qu’un job s’y exécute. Quand l’instance a plusieurs jobs, ouvrez **Jobs** pour renseigner chacun d’eux.

Pour un démarrage commun, cliquez sur **Ajouter une destination** à côté de la première destination et choisissez chaque déploiement supplémentaire. Pour des démarrages séparés, créez une instance par site.

L’instance est active dès qu’un transfert est actif. Son statut est recalculé quand vous modifiez ou retirez un transfert. Les sociétés desservies dépendent des déploiements. Une restriction réduit ce périmètre. Une deuxième instance dans le même environnement doit se distinguer par son transfert ou les sociétés concernées. Changer seulement le nom ou le statut laisse le transfert identique.

À droite de l’en-tête d’une instance, trois icônes permettent de lui ajouter un transfert, de la modifier ou de la supprimer. Un transfert relie un déploiement source à un déploiement destination, sur l’un des tronçons de l’interface. **Ajouter un transfert** en ajoute un à la même instance, avec un autre déploiement ou un autre job. Deux transferts entre les mêmes déploiements ont chacun leur nom de job. **Modifier** change l’environnement de l’instance, son nom et sa restriction. Un nouvel environnement conserve les déploiements : vérifiez les écarts d’environnement et les règles de mappage qui deviennent applicables ou cessent de l’être. Retirer le dernier transfert supprime aussi l’instance.

#### Déploiements et connexions réseau

Ouvrez un transfert pour vérifier ses déploiements, son job, l’authentification, les adresses, le déclenchement, la supervision et les notes. Un avertissement orange signale un déploiement hors de l’environnement ou du périmètre attendu. Un lien brisé orange indique un transfert actif sans connexion réseau. Ouvrez l’icône du lien pour consulter les connexions. Il faut avoir accès à l’infrastructure. Retirer un lien conserve la [connexion](connections.md) dans le registre.

Pour lier une connexion, cliquez sur **Ajouter** dans les connexions réseau du transfert. La liste propose d’abord les connexions qui concernent un serveur du déploiement source ou destination. Décochez **Serveurs de ces déploiements uniquement** pour les voir toutes. Quand ces serveurs n’ont aucune connexion à proposer, la liste affiche d’emblée toutes les connexions.

#### Configurations partagées { #shared-configurations }

Quand Kadratis propose un résultat existant, vérifiez le job, le format, les adresses et les connexions réseau. Choisissez ce résultat pour reprendre le traitement ou cliquez sur **Garder un traitement indépendant**. Le retour au formulaire conserve votre saisie. Chaque usage garde son statut.

La modification d’une adresse partagée concerne tous les usages de l’aperçu, y compris ceux hors filtre. Pour modifier ce seul usage, cliquez d’abord sur **Rendre indépendant**. Il conserve ses paramètres et ses liens vers les mêmes connexions.

---

### Mappage des données { #data-mapping }

Un message représente un type d’échange, par exemple une commande ou une annulation. Chaque message a ses propres groupes et règles. Sélectionnez un message dans le bandeau au-dessus des règles ou cliquez sur **Créer un message**. Vous pouvez choisir une destination dès maintenant ou lier le message plus tard dans **Flux**. Un même message peut desservir plusieurs destinations. La ligne sous le bandeau indique le message ouvert et ses destinations. Utilisez le crayon pour le renommer et la corbeille pour le supprimer. Un message qui contient encore des règles est conservé : supprimez d’abord ses règles. La suppression d’un message le retire de tous les trajets auxquels il était lié.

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
3. Choisissez si vous voulez copier les liaisons d'environnement :
   - **Sans liaisons** reprend uniquement la définition de l'interface, les tronçons, les responsables et les métadonnées.
   - **Avec liaisons** inclut aussi les instances et les liaisons. Vérifiez le descriptif de la copie avant de confirmer.
4. Choisissez au besoin une société dans **Pour une société** (voir ci-dessous). **Non, garder ses sociétés** est la valeur par défaut

Les groupes et les règles de mappage gardent leur ordre. Les affectations des champs, les conditions et les lieux de traitement se rapportent aux étapes correspondantes de la copie. Le choix d’une société nécessite le droit de lire les sociétés. Si l’interface change avant la confirmation, vérifiez les options de copie mises à jour.

Une copie avec les liaisons conserve les déploiements, les paramètres, les statuts, les exclusions et les liens réseau. Elle est indépendante de l’original.

**Pour une société** : utilisez-le quand les deux mêmes applications échangent les mêmes données pour une autre société, sur d'autres déploiements. Le champ propose les sociétés de la source et de la cible, et s'affiche quand elles en ont. La copie est restreinte à la société choisie. Chaque liaison copiée passe, côté par côté, sur le déploiement qui sert la société dans son environnement : parmi ceux qui la servent, celui qui a le moins de sociétés. Un côté dont l'application n'utilise pas la société garde son déploiement, de même que ceux du middleware.

Si vous cochez **Copier les liaisons d'environnement** et choisissez une société, la section **Instances à copier** liste les instances de l'interface, toutes cochées. Décochez celles que vous voulez exclure. Avant la confirmation, la fenêtre présente les résultats pour chaque instance.

- Les liaisons copiées sur les déploiements de la société, chacune avec son tronçon et ses deux déploiements
- Les liaisons non copiées et le motif. À une extrémité, plusieurs déploiements servent la société à égalité ou aucun ne la sert.
- **Aucune de ses liaisons ne peut être copiée : cette instance n'est pas créée.**
- **Non copié (hors de la sélection)** regroupe les instances que vous avez décochées.

**Ce qui est copié** :

| Données | Copiées |
|---------|---------|
| Définition de l'interface (nom, apps, type de route) | Oui |
| Tronçons (extraction, transformation, chargement, direct) | Oui |
| Applications middleware | Oui |
| Responsables (métier et IT) | Oui |
| Sociétés de la restriction | Oui |
| Dépendances | Oui |
| Identifiants clés | Oui |
| Liens URL externes | Oui |
| Résidence des données | Oui |
| Spécification | Oui, avec ses images |
| Instances et liaisons | Facultatif |
| Groupes et règles de mappage | Oui |
| Pièces jointes | Non |

La copie reçoit sa propre référence. En français, son nom se termine par « - copie ». Le code d’interface conserve le suffixe technique `-copy`. Un code vide reste vide.

### Créer une série { #creating-a-series }

Cliquez sur **Créer une série** dans l'en-tête d'une interface quand une application envoie les mêmes données à plusieurs autres ou les reçoit de plusieurs applications. L'interface de départ sert de modèle. Ce bouton demande le droit `applications:member`.

Choisissez une extrémité de flux. Chaque nouvelle application reçoit une copie de l’interface. Les autres flux restent identiques. Pour chaque copie, nommez l’interface et choisissez les déploiements de remplacement. Vérifiez l’aperçu avant de créer la série.

Si la fenêtre demande quelles applications envoient ou reçoivent les données, suivez les étapes de la série simple.

1. Sous **Cette interface**, choisissez **Alimente plusieurs cibles** (la source reste la même, les cibles changent) ou **Reçoit de plusieurs sources**.
2. Sous **Applications de l'autre côté**, sélectionnez les applications. Chacune donne lieu à une ligne.
3. Pour chaque ligne, sous **Créer ou compléter une interface**, choisissez **Nouvelle interface** et renseignez son nom et éventuellement un code métier. Vous pouvez aussi choisir une interface existante qui suit la même route entre les deux applications. Pour chaque instance du modèle, sélectionnez ensuite un déploiement de l'application de la ligne. Les déploiements de l'environnement de l'instance apparaissent en premier.
4. Si la route passe par un middleware, **Partager le tronçon commun** permet à toute la série d’utiliser la même demi-interface. Si le tronçon était privé, seules les liaisons réutilisées par la série deviennent des configurations partagées. Leurs liens réseau les suivent. Si le tronçon était déjà partagé, ses liaisons privées restent privées.
5. Cliquez sur **Vérifier** pour consulter l'aperçu ligne par ligne. Il indique l'interface créée ou complétée, chaque nouvelle instance et ses liaisons, les environnements réellement utilisés et les écarts éventuels, les éléments à compléter et les effets du partage du tronçon. Confirmez avec **Créer N interfaces** ou **Compléter les interfaces**.

Une nouvelle interface reprend du modèle la route, le middleware, le type d’interface, la catégorie de données, la finalité et le processus métier, la classification des données, les champs de données personnelles, les objets métier, les principaux cas d’utilisation et les règles fonctionnelles. Seul le tronçon du côté conservé garde ses valeurs. La série ne copie ni les points de terminaison, ni les transformations, ni le mappage, ni les liens réseau, ni les dépendances. Les instances qui réutilisent une configuration partagée utilisent directement ses points de terminaison et ses liens réseau. Une série peut contenir jusqu'à 50 lignes, 10 instances par ligne et 100 instances au total.

### Migration de version (depuis le versionnage d'application)

Utilisez cela lors de la mise à niveau d'une application vers une nouvelle version et que vous devez migrer les interfaces vers la nouvelle version. Voir [Applications > Gestion des versions](applications.md#gestion-des-versions) pour les détails.

**Différences clés avec Dupliquer** :

| Aspect | Dupliquer | Migration de version |
|--------|-----------|----------------------|
| Objectif | Créer une copie indépendante | Migrer vers une nouvelle version d'app |
| Références d'app | Inchangées | Mises à jour vers la nouvelle version |
| Références middleware | Inchangées | Mises à jour si l'app est middleware |
| Dépendances | Copiées | Non copiées |
| Liaisons | Optionnel (déploiements inchangés, ou ceux de la société choisie) | Optionnel (déploiements mappés vers nouvelle app) |
| Cycle de vie | Préservé | Réinitialisé à Proposé |
| Suffixe de nom | « - copie » | « (new version) » |

---

## Demander à l'assistant

Demandez à Kad quelles sont les instances d'une interface, à quels environnements elles sont rattachées et quels déploiements leurs liaisons utilisent, tronçon par tronçon.

[Kad](ai-assistant.md) lit le type de chaque interface et peut retrouver les interfaces par type. Il lit aussi leurs sociétés, calculées ou restreintes. Il peut restreindre une interface à certaines sociétés, ou effacer la restriction, sous forme d'aperçu que vous approuvez. Quand la modification supprime des liaisons, l'aperçu les liste, et l'approbation les vérifie de nouveau. Une telle modification ne peut pas être annulée : changez de nouveau les sociétés par un nouvel aperçu.

Kad peut rattacher une instance à un autre environnement en conservant ses déploiements. Il peut partager une liaison enregistrée sur une demi-interface ou préparer une série pour créer ou compléter des interfaces. Vérifiez l'aperçu et approuvez la modification. Vous pouvez aussi demander à Kad de changer une route. Indiquez-lui quelles règles de mappage déplacer vers un nouveau tronçon et lesquelles supprimer. Vérifiez les instances, les liaisons et les liens réseau concernés avant d'approuver.

Demandez à Kad de modifier le statut d’un seul usage. Si le même tronçon sert plusieurs fois, demandez à Kad de lister les usages de l’instance et précisez le numéro souhaité. Vérifiez les déploiements et le statut proposé avant d’approuver.

---

## Conseils

- **Documentez d'abord l'objectif** dans la **Spécification** de l'onglet Vue d'ensemble avant de détailler les tronçons et les liaisons.
- **Utilisez le panneau latéral depuis n'importe quel onglet** : Responsables, criticité, indicateur PII et le reste persistent immédiatement, vous pouvez donc les mettre à jour pendant que vous examinez les règles ou les liaisons.
- **Utilisez une seule interface pour plusieurs environnements** en créant une instance par environnement. Ajoutez des instances quand des sites ou des sociétés l'exécutent sur leurs propres déploiements.
- **Partagez ce qui est commun** : quand un même job sert à plusieurs interfaces, choisissez **Réutiliser un traitement** dans **Instances**. Quand vous créez une série, **Partager le tronçon commun** donne la même demi-interface à toutes ses interfaces.
- **Groupez vos règles de mappage** : Pour les interfaces ayant plus de quelques champs, organisez les règles en groupes de mappage (En-tête, Lignes d'articles, Pied de page, etc.). Cela rend la revue et l'analyse d'impact bien plus faciles.
- **Gardez le middleware explicite** : Si les données passent par un middleware, définissez le type de route sur **Via middleware** dans l'onglet Flux et choisissez les applications middleware. La Carte des interfaces affichera alors le chemin de données réel.
- Pour créer une interface semblable à une autre, cliquez sur **Dupliquer l'interface** afin de copier tous ses paramètres, puis modifiez ce qui diffère. Pour un seul émetteur et plusieurs destinataires, utilisez **Créer une série**.
- Dans la fenêtre de liaison, **associez chaque liaison à sa connexion réseau** pour suivre le chemin complet de l'interface métier jusqu'au réseau.
