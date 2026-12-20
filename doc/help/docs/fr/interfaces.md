# Interfaces

Les interfaces décrivent les flux de données logiques entre vos applications. Chaque interface précise quelles données sont échangées et dans quel but, indépendamment de la mise en œuvre technique. Dans l'espace de travail, vous décrivez l'interface et les tronçons que parcourent les données. Vous configurez son fonctionnement dans chaque environnement à travers ses instances, définissez les règles de mappage des champs et associez d'autres interfaces, des documents et des pièces jointes.

## Premiers pas

Rendez-vous dans **Cartographie > Interfaces** pour voir votre registre d'intégration. Cliquez sur **Ajouter une interface** pour créer une nouvelle entrée, ou ouvrez-en une existante pour la modifier.

**Ajouter une interface** ouvre la page de l'interface sur l'onglet **Flux**, où se trouvent ses champs obligatoires :

- Le titre : un nom descriptif pour l'intégration
- **Application source** et **Application cible**, dans l'onglet **Flux**
- **Catégorie de données**, dans le panneau Propriétés : le type de données transférées

Vous pouvez les remplir dans l'ordre de votre choix. Rien n'est enregistré tant que les quatre ne sont pas remplis. Dès qu'ils le sont, Kadratis crée l'interface avec tout ce que contient le brouillon et lui attribue sa référence (`INT-4`). La page passe à l'interface, et **Environnements**, **Mappage des données**, **Relations** et **Historique** s'ouvrent.

Définissez le **Type de route** dès le départ. Il détermine les tronçons générés automatiquement et le contenu des onglets Flux et Environnements.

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

La grille Interfaces affiche votre registre d'intégration en un coup d'œil.

**Colonnes par défaut** :

- **Référence** : La référence attribuée par Kadratis (`INT-4`)
- **Nom** : Nom de l'interface
- **Environnements** affiche un point de couleur pour chaque environnement où l'interface a une instance (PROD, QA, DEV, par exemple).
- **App source** et **App cible** : Les applications connectées
- **Type de route** distingue les flux directs des flux qui passent par un middleware.
- **Middleware** présente les applications intermédiaires par ordre alphabétique.
- **Modèle** et **Format** regroupent les valeurs de tous les tronçons. Survolez la cellule pour voir la liste complète.
- **Sociétés** : Les sociétés de l'interface (voir [Sociétés d'une interface](#companies-of-an-interface))
- **Cycle de vie** : Statut actuel
- **Criticité** : Importance métier
- **Créée** : Quand l'enregistrement a été créé

**Colonnes supplémentaires** (via le sélecteur de colonnes) :

- **Processus métier** : Processus métier lié
- **Code d'interface** : Votre propre code court, s'il est renseigné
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
- **Cycle de vie**, **Criticité**, **Processus métier**, **Catégorie de données** et **Contient des PII** utilisent des filtres par cases à cocher : vous pouvez choisir plusieurs valeurs à la fois. Le filtre **Criticité** propose aussi **(Vide)** pour les interfaces sans criticité

Au-dessus de la grille, cliquez sur **Instances** pour filtrer les interfaces en fonction de leurs [instances](#instances). Le bouton indique le nombre de filtres actifs. Cliquez sur la croix pour les effacer.

- **Rattachement** désigne l'environnement de l'instance (**Tous** par défaut).
- **Utilise un déploiement de** sélectionne les instances dont au moins une liaison utilise un déploiement de l'environnement choisi (**Indifférent** par défaut).
- **Utilise un autre environnement que son rattachement** sélectionne les instances qui utilisent un déploiement hors de leur environnement, par exemple une instance de QA qui lit une source de production.
- **Passage entre environnements** sélectionne les instances dont une liaison relie deux déploiements d'environnements différents.

Une même instance doit remplir toutes les conditions. Par exemple, pour trouver les tests qui utilisent des systèmes de production, choisissez **QA** dans **Rattachement** et **Production** dans **Utilise un déploiement de**. Une interface qui a sa propre instance de production apparaît uniquement si son instance de QA utilise aussi la production. Le même menu permet de filtrer la [Carte des interfaces](interface-map.md) et l'onglet **Tronçons** d'une application middleware.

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

Le fichier des interfaces est un fichier CSV ou un classeur Excel à une seule feuille. Chaque ligne décrit une interface, un tronçon, une demi-interface, une configuration partagée, une instance, une liaison ou un lien vers une connexion réseau. La colonne `row_type` indique le type de ligne. Les noms de colonnes restent en anglais dans toutes les langues. Le fichier utilise les codes des valeurs des listes de vos paramètres.

Avec le niveau Lecteur sur les applications, cliquez sur **Exporter** pour télécharger les résultats au format CSV ou Excel. L'export tient compte de la recherche, des filtres de colonne, du menu **Instances** et du filtre par demi-interface. Il inclut les tronçons, les instances, les liaisons, les demi-interfaces et les configurations partagées. L'export des liens réseau demande un accès en lecture à l'infrastructure. Un message vous avertit si ces liens ont été omis.

Avec le niveau Membre sur les applications, cliquez sur **Importer** et choisissez un fichier ou déposez-le dans la fenêtre **Importer le fichier des interfaces**. Si le fichier contient des liens réseau, il faut aussi un accès en lecture à l’infrastructure.

1. Consultez le rapport. Il liste les enregistrements à créer ou à mettre à jour et explique les rejets éventuels. La section **À confirmer** signale les liaisons qui utilisent un déploiement hors de l'environnement de rattachement de leur instance. Elle indique aussi combien d'autres interfaces sont concernées par la modification d'une demi-interface ou d'une configuration partagée.
2. Cliquez sur **Charger** ou, si le rapport indique des changements à confirmer, sur **Confirmer et charger**.

Vous pouvez importer jusqu'à 100 interfaces par fichier. Une seule ligne rejetée bloque tout l'import. Charger deux fois les mêmes données ne crée aucun doublon. Les enregistrements absents du fichier sont conservés. Si les données changent après la vérification, consultez le rapport actualisé avant de relancer le chargement.

Pour obtenir un modèle, exportez quelques interfaces.

---

## L'espace de travail des Interfaces

Cliquez sur une ligne pour ouvrir l'espace de travail. Parmi ses six onglets, **Historique** permet de consulter les [modifications de la fiche](record-history.md). Modifiez le nom dans l'en-tête et les propriétés de l'interface dans le panneau de droite.

**Valeurs qui ne sont plus proposées** : la catégorie de données, le cycle de vie, la criticité, la classification des données, ainsi que le statut et le mode d'authentification d'une liaison listent les valeurs encore proposées dans les [Paramètres de la cartographie](it-ops-settings.md). Une valeur dont la case **Ne plus proposer** est cochée reste sur les interfaces et les liaisons qui l'ont déjà, et elles la gardent quand elles sont enregistrées. Les autres ne peuvent pas la prendre, sur cette page ou par Kad. Dans l'onglet **Flux**, un déclencheur, un modèle ou un format qui n'est plus proposé reste disponible tant qu'un tronçon de l'interface l'utilise.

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

- **Criticité** : Importance métier
- **Catégorie de données** (obligatoire) : Le type de données transférées
- **Classification des données** : Niveau de sensibilité
- **Contient des PII** : Lorsque cette option est activée, un champ **Description des PII** apparaît pour vous permettre de détailler quelles PII sont incluses
- **Résidence des données** : Pays où circulent les données

Les modifications de champs dans le panneau latéral sont enregistrées automatiquement : vous pouvez donc mettre à jour les propriétés depuis n'importe quel onglet sans changer de contexte. Les applications source et cible, le type de route et le middleware se définissent dans l'onglet Flux.

### Sociétés d'une interface { #companies-of-an-interface }

Kadratis calcule les sociétés d'une interface à partir de ses deux applications (voir [Applications](applications.md#panneau-proprietes)) :

- les sociétés que la source et la cible ont en commun ;
- sans société commune, les sociétés des deux.

Par exemple, SAP utilisé par A, B et C qui envoie vers Salesforce utilisé par A et B sert A et B. Une application de A qui envoie vers une application de B sert A et B. Les sociétés suivent les changements des deux applications. Le champ **Sociétés** a alors **Automatique** coché, suivi de ces sociétés. Il est coché par défaut.

**Restreindre une interface** : quand les deux mêmes applications échangent des données différentes pour chaque société, créez une interface par société et cochez ses sociétés dans le champ **Sociétés**. Cocher une société décoche **Automatique** et restreint l'interface aux sociétés cochées. Le champ ne propose que les sociétés de la source et de la cible. Recochez **Automatique**, ou décochez la dernière société, pour revenir aux sociétés calculées. Changer la source ou la cible est refusé quand la restriction nomme une société d'aucune des deux nouvelles applications.

Si les données sont identiques et que seuls les déploiements varient d'une société à l'autre, gardez une seule interface et créez une [instance](#instances) par société.

Une société de la restriction qui n'est plus une société de la source ni de la cible porte une icône d'avertissement. Décochez-la pour la retirer. Le filtre **Société hors des applications** de la liste retrouve ces interfaces.

Quand une société est retirée d'une application, les interfaces restreintes à cette société la perdent, ou sont supprimées quand c'était leur seule société. La fiche de l'application les liste avant tout enregistrement. Voir [Retirer une société](applications.md#removing-a-company).

Pour vérifier les **sociétés et liaisons** d'une interface, examinez ses instances. Chaque liaison relie des déploiements qui servent une société de son instance. L'instance sert les sociétés auxquelles elle est restreinte ou, sans restriction, toutes les sociétés de l'interface (voir [Environnements](#environnements)). Si vous modifiez les sociétés de l'interface, un déploiement peut ne plus servir aucune de ces sociétés. La liaison correspondante est alors supprimée. Si une instance est restreinte à une société que l'interface ne sert plus, elle perd cette société. Avant tout enregistrement, une fenêtre liste les liaisons et les instances concernées, les tronçons laissés sans liaison et les connexions qui perdent leur interface. Toute modification qui laisserait une restriction d'instance vide est refusée. Voir [Retirer une société](applications.md#removing-a-company).

---

### Vue d'ensemble

L'onglet Vue d'ensemble contient la **Spécification**, un document texte enrichi managé où vous décrivez l'interface de bout en bout : contexte métier, périmètre, contrat, exemples. C'est le document narratif principal de l'interface.

Décrivez dans cet onglet l'objectif et le périmètre de l'interface et résumez son fonctionnement. Détaillez les règles de mappage et les tronçons techniques dans leurs onglets respectifs.

---

### Flux

L'onglet Flux définit la route de l'interface, puis les **tronçons** partagés qui la composent.

**Flux logique** :

- **Application source** et **Application cible** (obligatoires)
- **Type de route** : Direct ou Via middleware
- **Applications middleware** : Affiché uniquement lorsque le type de route est Via middleware. La liste est restreinte aux applications marquées comme ETL/middleware.

Le **modèle de tronçons** décrit les étapes du flux. La même définition s'applique dans tous les environnements. Vous pouvez modifier les champs suivants pour chaque tronçon.

- **Type de tronçon** : Extraction, Transformation, Chargement ou Direct (défini automatiquement en fonction de la route d'intégration)
- **De -> Vers** : Quel rôle gère chaque étape (App source, App cible ou Middleware)
- Le **Type de déclencheur** détermine comment le tronçon démarre (sur planification, sur événement ou manuellement, par exemple).
- Le **Modèle** indique le mode d'intégration (traitement par lots, temps réel, publication et abonnement, par exemple).
- **Format** : Le format des données (ex. : JSON, XML, CSV, fichier plat)
- **Nom du job** : Un nom de job ou de processus par défaut optionnel

Si aucun tronçon n'apparaît encore, choisissez les applications source et cible. Kadratis génère les tronçons à partir de l'**Application source**, de l'**Application cible** et du **Type de route**.

#### Changer de route { #changing-the-route }

Quand vous modifiez le type de route, la source, la cible ou le middleware, un aperçu peut s’ouvrir. Kadratis demande une confirmation si le changement supprime une instance ou une liaison, ou s'il touche une règle de mappage liée à un tronçon qui disparaît. L'aperçu indique les éléments suivants.

- Les instances et liaisons supprimées, ou le message **Rien n'est supprimé. Les instances et leurs liaisons restent.**
- Les connexions réseau qui n'auront plus de lien avec une interface
- Les tronçons remplacés par ceux de la nouvelle route, avec leur type de déclencheur, leur modèle, leur format et leur nom de job
- Les règles de mappage limitées à un tronçon qui disparaît. Pour chacune, choisissez un tronçon de la nouvelle route ou **Supprimer la règle**. Pour faire le même choix pour toutes les règles restantes, sélectionnez-le dans **Pour chaque règle sans choix** et cliquez sur **Appliquer**.
- Les obstacles au changement, par exemple un déploiement qui n'appartient pas à la nouvelle application ou une demi-interface incompatible avec les nouvelles applications

Si l’aperçu s’ouvre, rien n’est enregistré avant votre confirmation. Les changements sans aperçu sont enregistrés directement. Cliquez sur **Annuler** ou appuyez sur Échap pour conserver l'interface en l'état.

#### Demi-interfaces { #half-interfaces }

Une demi-interface est une extraction ou un chargement que plusieurs interfaces partagent. L'application métier, le middleware et le sens de l'échange sont les mêmes. Vous définissez une seule fois le nom, le type de déclencheur, le modèle, le format et le nom du job pour toutes les interfaces qui l'utilisent. Dans chaque environnement, les [configurations partagées](#shared-configurations) de la demi-interface contiennent les déploiements et les valeurs techniques.

Quand un tronçon utilise une demi-interface, la mention **Demi-interface** et son nom figurent sous le type du tronçon. Les valeurs sont en lecture seule dans cet onglet. Cliquez sur le nom pour consulter le sens de l'échange, l'application, le middleware, les interfaces et les instances qui utilisent la demi-interface (**Utilisée par**), ainsi que son historique. Pour supprimer une demi-interface ou une configuration inutilisée, ouvrez l'[onglet Tronçons du middleware](applications.md#legs). Cette opération demande le niveau Administrateur sur les applications.

Avec le droit `applications:member`, le menu en bout de ligne du tronçon propose les actions suivantes.

- **Partager ce tronçon** pour une extraction ou un chargement dont l'application et le middleware sont connus. Donnez un nom à la demi-interface. Avec un seul middleware, Kadratis propose « application → middleware · interface ». Le tronçon conserve ses valeurs. Confirmez avec **Partager**.
- **Réutiliser une demi-interface** apparaît sous un tronçon privé s'il existe une demi-interface de même sens pour la même application et le même middleware. Choisissez-en une. L'aperçu liste les valeurs du tronçon qu'elle remplace et les instances de cette interface. Confirmez avec **Réutiliser**.
- **Modifier pour tous** permet de modifier le nom et les quatre valeurs d'un tronçon partagé. L'aperçu liste les interfaces et les instances concernées. Confirmez avec **Enregistrer pour tous**.
- **Rendre indépendant** donne au tronçon partagé sa propre copie des valeurs actuelles. Ses liaisons qui utilisaient une configuration partagée reçoivent aussi leur propre copie des valeurs et des liens réseau. La demi-interface reste disponible pour les autres interfaces.

---

### Environnements

L'onglet Environnements présente les instances de l'interface pour vous montrer où et comment elle fonctionne.

#### Instances { #instances }

Une instance correspond à l'exécution de l'interface dans un environnement. La plupart des interfaces ont une instance par environnement, par exemple une en production et une en QA. Un environnement peut accueillir plusieurs instances de la même interface si elles utilisent des déploiements distincts, par exemple pour un site Nord et un site Sud ou pour une production par société. Chaque instance possède les éléments suivants.

- Un **Rattachement** à un environnement. Les déploiements peuvent se trouver ailleurs. Si une instance de QA lit une source de production, par exemple, l'onglet le signale.
- Un **Nom** facultatif. Il devient obligatoire quand l'environnement contient déjà une instance, pour les distinguer (par exemple « Site Nord »). Une instance sans nom, seule dans son environnement, porte le nom de cet environnement.
- Un **Cycle de vie**, celui de l'interface par défaut.
- Des **Sociétés**. Sans sélection, l'instance sert toutes les sociétés de l'interface. Cochez certaines de ces sociétés pour restreindre l'instance à celles-ci.
- Au plus une liaison par tronçon.

Pour un même environnement et les mêmes sociétés, Kadratis vérifie tout le chemin à l’enregistrement, à la copie ou à l’import d’une instance. Changer le nom ou le statut ne suffit pas à distinguer deux transferts identiques. Pour des transferts parallèles, précisez ce qui diffère, par exemple le nom du job ou une adresse.

Chaque instance affiche son nom, son cycle de vie, sa restriction et le nombre de tronçons couverts (par exemple **2 sur 3 tronçons**). La mention **Chemin discontinu** indique qu'un tronçon se termine sur un déploiement différent de celui où commence le suivant.

Deux **vues** sont disponibles. La vue **Colonnes** présente une ligne par tronçon et une colonne par instance. Les colonnes sont regroupées par environnement. La vue **Lignes** présente une ligne par liaison, avec des filtres par environnement et par société. L'onglet s'ouvre en vue **Colonnes** jusqu'à huit instances et en vue **Lignes** au-delà. Si vous ouvrez une instance depuis la [Carte des interfaces](interface-map.md), elle apparaît en surbrillance dans cet onglet.

**Gestion des instances** (`applications:member`)

- Cliquez sur **Ajouter une instance** ou sur **+** dans un groupe d'environnement. Dans la fenêtre, renseignez le rattachement, le nom, le cycle de vie et les sociétés, puis choisissez un tronçon et ses deux déploiements. Une instance commence avec une liaison.
- Le menu d'une instance propose **Modifier** (nom, cycle de vie, sociétés), **Ajouter une liaison** pour chaque tronçon non couvert, **Ajouter une instance pour une société**, **Changer le rattachement** et **Supprimer**.
- **Ajouter une instance pour une société** crée à partir de cette instance une autre instance du même environnement, restreinte à la société choisie. Chaque liaison passe sur le déploiement de cette société, comme dans une [copie pour une société](#copier-des-interfaces). La fenêtre indique les éléments repris et ceux écartés, avec le motif. Les nouvelles liaisons sont privées, même si les liaisons d'origine utilisent une configuration partagée.
- **Changer le rattachement** permet de choisir un autre environnement pour l'instance. Ses liaisons conservent leurs déploiements. L'aperçu indique quelles règles de mappage commencent ou cessent de s'appliquer et quels écarts entre environnements apparaissent ou disparaissent. Confirmez avec **Changer le rattachement**.
- **Supprimer** retire l'instance, ses liaisons et leurs liens vers les connexions réseau. L'aperçu les liste et indique les demi-interfaces et les configurations partagées qui seront conservées.

La suppression de la dernière liaison d'une instance supprime aussi l'instance. L'aperçu vous en avertit.

#### Cellules et liaisons

Une cellule correspond à un tronçon d'une instance. Une liaison y indique les deux déploiements qui exécutent ce tronçon. La cellule affiche les informations suivantes.

- Le statut de la liaison ou la mention **Liaison manquante**
- Les deux déploiements, chacun avec son application et son [libellé](applications.md#deployments)
- La mention **Demi-interface** ou **Configuration partagée de**, suivie du nom, en cas de partage
- La première connexion réseau et le nombre de connexions supplémentaires (`+2`). Une liaison au statut **Actif** sans connexion réseau affiche une icône orange avec l'infobulle **Connexion manquante**.
- Les écarts entre environnements, en orange, avec les mentions **Relie deux environnements différents**, **Utilise un environnement hors de son rattachement** ou **Production utilisée hors production**.
- Une icône d'avertissement orange si un déploiement ne sert aucune des sociétés de l'interface. L'infobulle précise le côté concerné. Kadratis conserve cette liaison en l'état.


**La fenêtre de liaison** s'ouvre quand vous cliquez sur **+** dans une cellule vide ou sur **Modifier** dans le menu d'une cellule. Le sous-titre indique le type de déclencheur, le modèle et le format du tronçon. La fenêtre contient les éléments suivants.

- Les deux déploiements, à choisir selon leur rôle. Les déploiements proposés servent une société de l'instance. Ceux de son environnement de rattachement apparaissent en premier. Cliquez sur **Voir les autres environnements** pour afficher les autres. La **Suggestion** tient compte des tronçons voisins de l'instance. Cliquez sur **Utiliser** pour l'accepter. Si aucun déploiement ne convient à une extrémité, la fenêtre explique pourquoi.
- Le chemin de l'instance, déploiement par déploiement, avec ses écarts.
- L'**Outil d'intégration** si plusieurs applications middleware peuvent exécuter le tronçon.
- Le **Statut**, à choisir parmi les [statuts du cycle de vie](it-ops-settings.md#statuts-du-cycle-de-vie). Une nouvelle liaison démarre au statut **Proposé**.
- Les champs **Mode d'authentification**, **Point de terminaison source**, **Point de terminaison cible**, **Détails du déclenchement**, **Nom du job spécifique** (qui remplace celui du tronçon), **URL de supervision** et **Notes**.
- La section **Connexions réseau** permet d'ajouter et de retirer des liens vers les connexions de votre [registre des connexions](connections.md). Les modifications prennent effet immédiatement. Ces liens permettent de suivre le chemin de l'interface jusqu'au réseau. Leur lecture demande un accès à l'infrastructure.

Cliquez sur **Enregistrer** pour mettre à jour la liaison. **Retirer** affiche un aperçu avant de supprimer la liaison et ses liens. Les connexions réseau restent dans le registre. Les lecteurs peuvent consulter les mêmes informations dans une fenêtre en lecture seule.

#### Configurations partagées { #shared-configurations }

Une configuration partagée regroupe au même endroit les éléments d'une liaison de demi-interface. Elle contient les deux déploiements, les valeurs techniques (statut, mode d'authentification, points de terminaison, détails du déclenchement, nom du job, URL de supervision, notes, outil d'intégration) et les connexions réseau. Les liaisons de plusieurs interfaces l'utilisent. Une seule modification s'applique à toutes ces liaisons.

Lorsque vous partagez une liaison, la configuration conserve le format produit et le nom du job en vigueur à ce moment-là. Ces valeurs restent en place si vous modifiez les valeurs par défaut de la demi-interface. La liste propose les configurations compatibles utilisées par une autre instance. Vous retrouvez les configurations inutilisées dans [l'onglet Tronçons du middleware](applications.md#legs).

Dans cet **exemple**, SAP envoie une extraction des données clients à la plateforme d'intégration, qui la transmet au CRM, à la boutique en ligne et à l'entrepôt de données. Ces trois interfaces ont le même tronçon d'extraction. Partagez ce tronçon une seule fois sous forme de demi-interface nommée « SAP → Plateforme d'intégration · Référentiel clients ». En production, une configuration partagée réunit les déploiements de production de SAP et de la plateforme, le job d'extraction et le point de terminaison. Les liaisons de production des trois interfaces l'utilisent. Si le point de terminaison change, **Modifier pour tous** le met à jour pour les trois interfaces, dont l'aperçu indique les noms.

Sur un tronçon qui utilise une demi-interface, vous disposez des options suivantes.

- La fenêtre d'une cellule vide ou privée propose **Utiliser une configuration partagée**. Choisissez l'une des configurations compatibles. Celles de l'environnement de rattachement de l'instance apparaissent en premier. Chacune indique son statut ainsi que les interfaces, les instances et les environnements qui l'utilisent. L'aperçu compare les valeurs de la liaison à celles de la configuration et liste les éléments perdus, y compris les liens réseau. Confirmez avec **Utiliser** ou **Remplacer**. Si aucune configuration ne convient, la fenêtre indique **Aucune configuration partagée compatible.**
- **Voir** ouvre la fenêtre d'une cellule partagée. Elle présente la liaison et les connexions réseau de sa configuration. Tout ajout ou retrait de connexion dans cette fenêtre s'applique après aperçu à toutes les liaisons qui utilisent la configuration.
- Dans le menu d'une cellule partagée, **Modifier pour tous** permet de changer les déploiements et les valeurs de la configuration. L'aperçu liste les interfaces et les instances concernées et leurs écarts entre environnements.
- **Rendre indépendante** donne à la liaison sa propre copie des valeurs et des liens réseau. La configuration reste disponible pour les autres liaisons. Pour retirer une liaison partagée, rendez-la d'abord indépendante.

Pour partager une liaison privée, enregistrez vos modifications puis choisissez **Partager cette configuration**. L'aperçu indique combien de liens réseau passeront à la configuration partagée. Les déploiements, les valeurs et le statut restent identiques. D'autres instances peuvent alors utiliser cette configuration. Vous pouvez aussi créer une configuration partagée à partir d'[une série](#creating-a-series), du [fichier des interfaces](#the-interface-file) ou avec [Kad](ai-assistant.md).

---

### Mappage des données

L'onglet Mappage des données est l'endroit où vous décrivez comment les champs source deviennent des champs cibles. Il est organisé autour de deux concepts :

- **Les règles de mappage** décrivent une seule décision de mappage : un ou plusieurs champs source, un ou plusieurs champs cibles, une opération (copie directe, transformation, lookup, division, fusion, filtre, valeur par défaut ou opération personnalisée), et des notes optionnelles de condition / métier / middleware.
- **Les groupes de mappage** sont des dossiers qui organisent les règles en sections thématiques (par exemple « En-tête », « Bloc client », « Lignes d'articles », « Pied de page »). Les règles peuvent être assignées à un groupe ou laissées non groupées. Deux groupes de base, **En-tête** et **Article**, sont toujours présents ; vous pouvez en ajouter d'autres.

L'onglet fonctionne sur le **jeu de mappage par défaut** de l'interface. La barre d'en-tête affiche le nom du jeu, le numéro de révision actuel, et les nombres de règles et de groupes.

**Filtrage des règles** :

Utilisez le menu déroulant **Vue de groupe** au-dessus du tableau des règles pour vous concentrer sur :

- **Toutes les règles** (par défaut)
- Règles **Non groupées** (avec le compte)
- Un groupe spécifique (affichant l'ordre, le titre et le nombre de règles)

**Gérer les groupes** :

Cliquez sur **Gérer les groupes** pour ouvrir le gestionnaire de groupes. Depuis là, vous pouvez :

- Ajouter un nouveau groupe (titre, description optionnelle, ordre)
- Modifier un groupe existant
- Supprimer un groupe non-base (les règles qui lui sont assignées sont déplacées vers Non groupées)

Les groupes de base **En-tête** et **Article** peuvent être sélectionnés mais ne peuvent être ni modifiés ni supprimés.

**Ajouter ou modifier une règle** :

Cliquez sur **Ajouter une règle** ou cliquez sur n'importe quelle ligne de règle pour ouvrir le tiroir de règle sur la droite. Champs de la règle :

- **Titre de la règle** (obligatoire) et **Clé de règle** optionnelle (un identifiant technique stable pour les exports ou systèmes en aval)
- **Groupe** : Assigner à un groupe ou laisser Non groupée
- **Champ(s) source** : Une ligne par liaison source. Chaque ligne a un **chemin** (ex. : `origin.customerId`) et un **type** optionnel (string, number, date, etc., ou tout descripteur en texte libre). Utilisez plusieurs lignes pour modéliser des mappages 1:N ou N:1.
- **Champ(s) cible** : Même structure, une ligne par liaison de destination
- **Opération** : Copie directe, Transformation, Lookup, Division, Fusion, Filtre, Valeur par défaut, ou **Autre** (avec un libellé en texte libre)
- **S'applique au tronçon** permet de limiter la règle à un tronçon, par exemple celui d'extraction. Sinon, gardez **Tous les tronçons**.
- **Environnements** permet de restreindre la règle à certains environnements où l'interface a des liaisons. Sinon, gardez **Tous les environnements déclarés**.
- **Ordre** : Ordre d'affichage dans le groupe
- **Condition** : Quand la règle s'applique
- **Règle métier** : Explication en langage naturel de la logique métier
- **Note middleware / transformation** : Notes d'implémentation pour l'équipe middleware ou ETL
- **Remarques** : Tout autre point à noter

Le tableau de mappage résume chaque règle en listant les liaisons source, une flèche, et les liaisons cibles, plus l'opération, le groupe auquel elle appartient et le tronçon auquel elle s'applique. Cliquez sur une ligne pour la modifier, ou utilisez les icônes de la ligne pour modifier ou supprimer.

**Conseil** : Gardez une règle par décision logique plutôt qu'une règle par champ. Une règle qui prend trois champs source et produit un champ cible concaténé est plus claire que trois lignes presque identiques, et le champ opération rend l'intention explicite.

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
   - **Avec liaisons** (option **Copier les liaisons d'environnement**) inclut les instances et leurs liaisons. Chaque liaison conserve ses déploiements source et cible et son outil d'intégration. Elle démarre au statut **Proposé**. Les points de terminaison, l'authentification, les noms de jobs et les autres détails propres à l'environnement restent vides.
4. Choisissez au besoin une société dans **Pour une société** (voir ci-dessous). **Non, garder ses sociétés** est la valeur par défaut

La copie est indépendante. Un tronçon partagé devient un tronçon privé de même définition. Toutes les liaisons copiées sont privées. Les mêmes champs sont effacés, que la liaison d'origine soit privée ou partagée. Chaque instance conserve son nom, son environnement et ses sociétés. Les liens réseau restent sur l'original.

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
| Groupes et règles de mappage | Non |
| Pièces jointes | Non |

La copie reçoit sa propre référence. En français, son nom se termine par « - copie ». Le code d’interface conserve le suffixe technique `-copy`. Un code vide reste vide.

### Créer une série { #creating-a-series }

Cliquez sur **Créer une série** dans l'en-tête d'une interface quand une application envoie les mêmes données à plusieurs autres ou les reçoit de plusieurs applications. L'interface de départ sert de modèle. Ce bouton demande le droit `applications:member` et une interface avec une source et une cible.

1. Sous **Cette interface**, choisissez **Alimente plusieurs cibles** (la source reste la même, les cibles changent) ou **Reçoit de plusieurs sources**.
2. Sous **Applications de l'autre côté**, sélectionnez les applications. Chacune donne lieu à une ligne.
3. Pour chaque ligne, sous **Créer ou compléter une interface**, choisissez **Nouvelle interface** et renseignez son nom et éventuellement un code métier. Vous pouvez aussi choisir une interface existante qui suit la même route entre les deux applications. Pour chaque instance du modèle, sélectionnez ensuite un déploiement de l'application de la ligne. Les déploiements de l'environnement de rattachement de l'instance apparaissent en premier.
4. Si la route passe par un middleware, **Partager le tronçon commun** permet à toute la série d’utiliser la même demi-interface. Si le tronçon était privé, seules les liaisons réutilisées par la série deviennent des configurations partagées. Leurs liens réseau les suivent. Si le tronçon était déjà partagé, ses liaisons privées restent privées.
5. Cliquez sur **Vérifier** pour consulter l'aperçu ligne par ligne. Il indique l'interface créée ou complétée, chaque nouvelle instance et ses liaisons, les environnements réellement utilisés et les écarts éventuels, les éléments à compléter et les effets du partage du tronçon. Confirmez avec **Créer N interfaces** ou **Compléter les interfaces**.

Une nouvelle interface reprend du modèle la route, le middleware, la catégorie de données, la finalité et le processus métier, la classification des données, les champs de données personnelles, les objets métier, les principaux cas d’utilisation et les règles fonctionnelles. Seul le tronçon du côté conservé garde ses valeurs. La série ne copie ni les points de terminaison, ni les transformations, ni le mappage, ni les liens réseau, ni les dépendances. Les instances qui réutilisent une configuration partagée utilisent directement ses points de terminaison et ses liens réseau. Une série peut contenir jusqu'à 50 lignes, 10 instances par ligne et 100 instances au total.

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

[Kad](ai-assistant.md) lit les sociétés de chaque interface, calculées ou restreintes. Il restreint aussi une interface à certaines sociétés, ou efface la restriction, sous forme d'aperçu que vous approuvez. Quand la modification supprime des liaisons, l'aperçu les liste, et l'approbation les vérifie de nouveau. Une telle modification ne peut pas être annulée : changez de nouveau les sociétés par un nouvel aperçu.

Kad peut rattacher une instance à un autre environnement en conservant ses déploiements. Il peut partager une liaison enregistrée sur une demi-interface ou préparer une série pour créer ou compléter des interfaces. Vérifiez l'aperçu et approuvez la modification. Vous pouvez aussi demander à Kad de changer une route. Indiquez-lui quelles règles de mappage déplacer vers un nouveau tronçon et lesquelles supprimer. Vérifiez les instances, les liaisons et les liens réseau concernés avant d'approuver.

---

## Conseils

- **Documentez d'abord l'objectif** dans la **Spécification** de l'onglet Vue d'ensemble avant de détailler les tronçons et les liaisons.
- **Utilisez le panneau latéral depuis n'importe quel onglet** : Responsables, criticité, indicateur PII et le reste persistent immédiatement, vous pouvez donc les mettre à jour pendant que vous examinez les règles ou les liaisons.
- **Utilisez une seule interface pour plusieurs environnements** en créant une instance par environnement. Ajoutez des instances quand des sites ou des sociétés l'exécutent sur leurs propres déploiements.
- **Partagez les tronçons communs** quand un middleware reçoit la même extraction pour plusieurs interfaces. Créez une seule demi-interface pour le tronçon et utilisez une configuration partagée par environnement.
- **Groupez vos règles de mappage** : Pour les interfaces ayant plus de quelques champs, organisez les règles en groupes de mappage (En-tête, Lignes d'articles, Pied de page, etc.). Cela rend la revue et l'analyse d'impact bien plus faciles.
- **Gardez le middleware explicite** : Si les données passent par un middleware, définissez le type de route sur **Via middleware** dans l'onglet Flux et choisissez les applications middleware. La Carte des interfaces affichera alors le chemin de données réel.
- Pour créer une interface semblable à une autre, cliquez sur **Dupliquer l'interface** afin de copier tous ses paramètres, puis modifiez ce qui diffère. Pour un seul émetteur et plusieurs destinataires, utilisez **Créer une série**.
- Dans la fenêtre de liaison, **associez chaque liaison à sa connexion réseau** pour suivre le chemin complet de l'interface métier jusqu'au réseau.
