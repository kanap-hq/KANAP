# Import de l'inventaire

L'import de l'inventaire apporte dans vos fiches les logiciels de vos serveurs, avec leurs versions exactes. Vos vulnérabilités sont alors comparées à ce qui tourne vraiment sur chaque serveur : une faille déjà corrigée sur un serveur n'y compte plus.

L'inventaire vient d'un fichier, de GLPI ou de Netbox, sur un même écran qui fonctionne de la même façon pour les trois :

1. Kadratis lit la source et reconnaît ce qu'il peut.
2. **Votre avis** vous interroge sur le reste, en mots simples.
3. **Ce qui va changer** liste ce qui est prêt.
4. **Mettre à jour Kadratis** l'écrit.

Vos fiches ne changent qu'avec ce bouton. Il y a une exception : la mise à jour automatique de GLPI ou de Netbox, une fois que vous l'avez activée.

## Où le trouver

- Chemin : **Cartographie > Import de l'inventaire**, dans le groupe **Infrastructure**, sous **Actifs**
- Route : `/it/inventory`
- Permission : `infrastructure:admin`, pour voir la page et pour tout ce qu'elle permet. Pour lier un logiciel à l'une de vos applications, il faut aussi `applications:member`. Pour arrêter ou reprendre le recensement des utilitaires, il faut `settings:admin`.

Une application que vous ne pouvez pas lire s'affiche « Une application que vous ne pouvez pas voir ». Une personne qui la voit répond pour cette ligne.

## Les sources

- **Fichier** : un fichier CSV ou Excel, exporté de n'importe quel outil d'inventaire ou rempli à la main. Il donne les serveurs et leurs logiciels.
- **GLPI** : les ordinateurs d'un GLPI connecté et leurs logiciels, lus directement. Voir [GLPI](#glpi) plus bas.
- **Netbox** : les équipements et les machines virtuelles d'un Netbox connecté. Voir [Netbox](#netbox) plus bas.

Quand GLPI ou Netbox est connecté, un choix en haut de la page permet de passer d'une source à l'autre. La page s'ouvre sur la dernière source que vous avez choisie, dans le même navigateur. Chacune a ses propres questions et ses propres changements, et **Mettre à jour Kadratis** écrit ceux de la source affichée. La ligne sous le titre donne la date de la dernière lecture, avec le nombre de serveurs et de logiciels.

## Charger un fichier

1. Cliquez sur **Télécharger le modèle** pour obtenir un fichier vide avec les bons titres de colonnes, puis remplissez-le. Vous pouvez aussi utiliser l'export de votre propre outil.
2. Si le fichier couvre tout votre parc, cochez d'abord **Signaler les serveurs absents de ce fichier** : le fichier est lu dès que vous le donnez.
3. Déposez le fichier sur la page, ou cliquez sur **Choisir un fichier**.

Kadratis lit le fichier tout de suite, puis montre ses questions et ce qui va changer. S'il refuse le fichier, rien n'est chargé : la raison s'affiche sur place, avec la ligne concernée. Corrigez le fichier et donnez-le de nouveau.

Pour en charger un autre plus tard, cliquez sur **Autre fichier**. **Retour à la liste** revient à la page sans rien charger.

Un fichier contient au plus 20 Mo et 200 000 lignes. Découpez un fichier plus gros en plusieurs, et laissez **Signaler les serveurs absents de ce fichier** décoché pour chacun.

### Colonnes

Écrivez une ligne par logiciel et par serveur. Seule la colonne **Serveur** est obligatoire. Une ligne sans logiciel ajoute le serveur seul.

| Colonne | Ce qu'il faut saisir |
|--------|---------------|
| **Serveur** | Le nom du serveur. |
| **Identifiant du serveur** | Son identifiant dans votre outil d'inventaire. Il permet de reconnaître le serveur d'un fichier à l'autre, même après un changement de nom. |
| **Nom complet (FQDN)** | Par exemple `srv-app-01.example.com`. Il permet de reconnaître le serveur quand il n'y a pas d'identifiant. |
| **Numéro de série** | Le moyen le plus sûr de retrouver le serveur parmi vos actifs. |
| **Type de machine** | Par exemple `serveur` ou `ordinateur portable`. Il distingue les postes de travail. Les machines Windows 10 et 11 sont des postes de travail, quoi que dise cette colonne. |
| **Site** | L'endroit où se trouve le serveur. Le nom d'un de vos sites est reconnu. Pour un autre nom, Kadratis vous demande une fois de quel site il s'agit. |
| **Système d'exploitation**, **Version du système**, **Build du système** | Le système d'exploitation du serveur, avec son numéro exact. Pour Linux, le build est le noyau qui tourne, tel que `uname -r` le donne. |
| **Éditeur**, **Logiciel**, **Version** | Ce qui est installé, tel que votre outil l'écrit. Donnez le numéro de version complet : c'est à lui que les vulnérabilités sont comparées. Un texte comme `latest` ou `installed` n'est pas un numéro de version : voir [Versions sans numéro](#versions-sans-numero). |
| **Format du paquet** | Pour un paquet Linux : `deb`, `rpm` ou `apk`. Avec lui, et si le fichier contient tous les paquets du serveur, les [paquets Linux](vulnerabilities.md#linux-packages) sont examinés un par un. |
| **Composant** | `système`, `intégrée` ou `mise à jour` pour une partie du système d'exploitation. Laissez la cellule vide pour un programme. |

Les titres sont acceptés en anglais, en français, en allemand et en espagnol, avec ou sans majuscules, accents et espaces. Ce qui décrit le serveur peut figurer sur n'importe laquelle de ses lignes.

Vous pouvez charger l'export d'un autre outil tel quel. Seule sa colonne des noms de serveurs doit s'intituler **Serveur**. Les colonnes que Kadratis ne connaît pas sont laissées de côté, et la page les nomme après la lecture. Quand deux colonnes ont le même titre, la première est lue.

### Versions sans numéro

Un outil écrit parfois un mot comme `latest` ou `installed` à la place d'un numéro. Kadratis ne crée pas de version pour cela, et la ligne le dit : « latest : pas un numéro de version, ignoré ». `n/a`, `unknown`, `none` et les mots de ce genre comptent comme une cellule vide, et la ligne n'indique aucune version.

Dans les deux cas, la version et le numéro exact déjà présents sur la fiche restent. Un serveur qui n'avait pas ce logiciel le reçoit avec une version inconnue.

Quand une version de votre technologie porte un nom sans chiffre, comme `XP`, elle est reconnue par ce nom. Un serveur dont la fiche a déjà un numéro de version garde ce numéro.

### Les serveurs absents du fichier

Cochez **Signaler les serveurs absents de ce fichier** quand le fichier couvre tout votre parc. Pour chaque serveur déjà lu qui n'y est pas, Kadratis vous demande alors s'il faut retirer sa fiche. Laissez la case vide pour un fichier partiel : les serveurs qu'il ne mentionne pas restent tels quels.

La case ne concerne que les serveurs. Pour un serveur présent dans le fichier, ses lignes donnent toujours tous ses logiciels : Kadratis vous interroge sur ce qu'un nouveau fichier ne donne plus pour lui.

L'import n'efface aucun serveur, que la case soit cochée ou non.

## Votre avis { #your-input }

**Votre avis** contient seulement ce que Kadratis ne sait pas. Les serveurs viennent en premier, puis les logiciels, les plus vulnérables d'abord, puis les [différences](#differences). Chaque ligne est une question, avec la raison pour laquelle elle est posée et ses réponses en boutons. Cliquez sur le nom d'un serveur ou d'un logiciel pour voir ses détails et les décisions déjà prises. Un nombre de logiciels ou de serveurs ouvre leur liste.

Sans réponse, la ligne attend. Tout le reste peut s'écrire, et vous pouvez répondre un autre jour. Vos réponses sont enregistrées au fur et à mesure et gardées pour les prochains imports et les prochaines versions.

### Serveurs

Kadratis cherche chaque serveur parmi vos actifs par son numéro de série, puis son nom complet, puis son nom.

- **Il en trouve un, sans contradiction** : le serveur est prêt, sous **Ce qui va changer**.
- **Il ne trouve rien de semblable** : le serveur est proposé comme nouveau, lui aussi sous **Ce qui va changer**.
- **Il a un doute**, par exemple un autre numéro de série, une fiche retirée ou deux machines du même nom : il vous pose la question. Répondez oui, ou choisissez **Nouveau serveur**, **Autre chose**, **Déjà dans Kadratis…** ou **Ignorer**.

Les logiciels d'un serveur qui attend une réponse attendent avec lui.

### Logiciels

Kadratis donne à chaque logiciel l'un des [trois types](utilities.md#three-types) : application, technologie ou utilitaire. Un produit du catalogue est une technologie. Les agents, les navigateurs, les outils bureautiques et d'administration sont des utilitaires. Un logiciel qui porte le nom de l'une de vos applications rejoint cette application. L'import ne crée ni technologie ni utilitaire du nom de l'une de vos applications, sauf si vous le choisissez.

Kadratis ne vous interroge que sur les logiciels qu'il ne sait pas placer :

- **Quand il a un produit à proposer**, il vous demande de le confirmer.
- **Quand il ne connaît pas le nom**, il demande « Un utilitaire ? ». **Oui, un utilitaire** en crée un.
- **Autre chose** ouvre les autres propositions et une recherche dans vos technologies, vos utilitaires, vos applications, le catalogue et les noms de CVE.org. Vous pouvez aussi y créer une technologie, une application ou un utilitaire. Pour lui donner un autre nom, tapez d'abord ce nom. Une nouvelle application reçoit un déploiement dans l'environnement de chaque serveur qui a ce logiciel, et demande la permission `applications:member`.
- **Ignorer** : laisse le logiciel de côté, maintenant et aux prochains imports.

### Différences

Quand l'inventaire et une fiche ne disent pas la même chose, c'est une question comme les autres. Ce qu'une personne a saisi reste, jusqu'à ce que vous en décidiez autrement.

| Ce qui diffère | Vos réponses |
|--------------|--------------|
| Une version, un système d'exploitation, un nom, un numéro de série, une adresse IP, une baie | **Prendre 13.2.9** corrige la fiche. **Garder 13.2.1** la laisse telle quelle. Pour une valeur longue, les boutons affichent **Prendre l'inventaire** et **Garder**. |
| Un logiciel que l'inventaire ne lit plus sur un serveur, ou qu'il ne suit plus | **Retirer** l'enlève du serveur dans Kadratis. Il revient si un import le lit de nouveau. **Garder** le laisse. |
| Un logiciel ou un système d'exploitation que quelqu'un a retiré de la fiche, et que l'inventaire lit encore | **Remettre** ou **Laisser retiré**. |
| Un serveur que l'inventaire ne lit plus | **Retirer la fiche** la fait passer au cycle de vie Retiré et ne supprime rien. **Garder** laisse la fiche telle quelle. |
| L'application du logiciel n'a pas de déploiement dans l'environnement du serveur, ou en a plusieurs | Choisissez le **Déploiement**, puis **Valider**. Ou **Ignorer**. |
| Plusieurs réponses sont possibles, comme deux numéros exacts qui se contredisent, ou la valeur relève d'une autre source comme Netbox | **Ouvrir la fiche** pour régler la question sur place, ou **Garder**. |

**Dans quel déploiement se trouve ce serveur ?** Le menu liste les déploiements en service de l'application, puis un nouveau déploiement pour chaque environnement qui n'en a pas. **Autre déploiement…** en crée un à côté des autres, par exemple un second déploiement de production pour une société : indiquez son environnement, son nom et ses sociétés. Les sociétés proposées sont celles de l'application. Kadratis sélectionne le seul déploiement de l'application, ou un nouveau dans l'environnement du serveur. Changez-le si besoin. Quand l'application a exactement un déploiement dans cet environnement, Kadratis ne demande rien : la ligne du logiciel le montre dans **Ce qui va changer**, et vous pouvez le changer à cet endroit. Si le déploiement choisi n'est plus en service au moment de la mise à jour, la question revient. Quand plusieurs serveurs posent la même question pour une application, cochez **Aussi pour les autres serveurs dans ce cas** pour répondre une seule fois.

Quand vous prenez l'inventaire, la fiche change à la prochaine mise à jour. D'ici là, la ligne est sous **Fiches mises à jour**. Une fois que vous avez pris une version, les prochains imports la tiennent à jour.

Quand vous gardez votre fiche, la question ne revient que si l'inventaire ou votre fiche dit autre chose.

### La vérification de Kad { #kad }

Quand votre espace de travail a l'assistant, Kad parcourt les questions après chaque import. Elles attendent qu'il ait fini, et une ligne dit combien il en reste. **Voir les questions sans attendre** les affiche tout de suite.

Ce que Kad tranche rejoint **Ce qui va changer** ou ce qui est laissé de côté, avec la marque « Kad » et sa raison. Rien n'est écrit avant **Mettre à jour Kadratis**, et vous pouvez corriger chacune de ses réponses.

Il choisit parmi les propositions d'une ligne, ou laisse de côté un composant dont le nom dit ce que c'est, comme un pilote, une mise à jour ou une bibliothèque. Il vérifie chaque choix deux fois. Quand un doute reste, par exemple un autre éditeur ou une machine qui est peut-être une machine de test, il suggère une réponse : la question reste, avec la marque « Kad » et sa raison. **Accepter les 6 suggestions de Kad** les accepte toutes ensemble. Sans suggestion, la question dit ce qui manque. Il propose aussi le type d'un logiciel, avec sa raison.

Certaines décisions vous reviennent toujours :

- créer un serveur quand une fiche lui ressemble ;
- un lien qui pourrait fusionner deux serveurs ;
- un environnement d'exécution comme Java, qui a ses propres vulnérabilités ;
- ce qu'une personne a déjà décidé ou repris.

Si Kad s'arrête avant la fin, la page dit pourquoi, et **Laisser Kad vérifier** le relance. Quand il a atteint sa limite du jour, il reprend de lui-même le lendemain. Quand les messages inclus du mois sont épuisés, il reprend dès qu'il y a de nouveau des messages. Avec le modèle d'IA inclus, ses vérifications utilisent les [messages inclus](ai-models.md) de l'espace de travail, partagés avec l'assistant. Pour qu'il ne vérifie que sur votre demande, désactivez **Kad vérifie chaque import** dans les [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities). Une vérification en cours que personne n'a demandée s'arrête alors.

Le modèle d'IA reçoit l'éditeur, le nom, les versions et les systèmes d'un logiciel, ainsi que ses propositions. Pour un serveur, il reçoit le nom complet de la machine, domaine compris, son système, et le nom et le système des fiches auxquelles elle peut correspondre. Il ne reçoit jamais d'adresse ni de numéro de série.

## Ce qui va changer

**Ce qui va changer** contient tout ce que la prochaine mise à jour écrit. Corrigez une ligne si besoin :

- **Nouveaux serveurs** : chacun a un type, un environnement et un site, proposés d'après l'inventaire, vos derniers choix et vos autres serveurs. Un site que vous créez ici est écrit avec le reste, quand vous cliquez sur **Mettre à jour Kadratis**. Changez-les sur la ligne, ou pour tous les nouveaux serveurs sur la ligne **Pour tous**. **Modifier** relie le serveur à une fiche que vous avez déjà. **Ignorer** le laisse de côté, avec ses logiciels.
- **Serveurs déjà dans Kadratis** : la fiche reconnue pour chaque serveur, et pourquoi.
- **Fiches mises à jour** : un nouveau système d'exploitation ou un nouveau numéro exact sur un serveur que vous avez déjà, les différences où vous avez pris l'inventaire, et les technologies et utilitaires à compléter.
- **Applications**, **Technologies** et **Utilitaires** : ce que devient chaque logiciel, avec les serveurs où il se trouve. Voir [Le type de chaque logiciel](#utilities). Une nouvelle application montre aussi les environnements de ses déploiements. Une application que vous avez déjà montre le déploiement où vont ses nouveaux serveurs : cliquez dessus pour en choisir un autre. **Autre déploiement…** permet aussi de choisir lesquels de ces serveurs y vont.

Une technologie ou un utilitaire saisi à la main sans identifiant est complété à la prochaine mise à jour, quand Kadratis est certain du produit : le même nom, et aucun autre éditeur. La ligne indique, par exemple, « À compléter : éditeur Grafana Labs, identifiants de Grafana ». Son nom reste, et les identifiants que vous avez retirés ne reviennent pas. La mise à jour automatique de GLPI ne complète pas ces fiches.

**Modifier** corrige ce que Kadratis ou Kad a trouvé. **Annuler** annule votre propre réponse.

Quand vous modifiez ou ignorez un logiciel déjà écrit sur vos serveurs, ses liens restent. Kadratis vous demande alors s'il faut les retirer.

### Le type de chaque logiciel { #utilities }

Un logiciel que la mise à jour crée a un menu pour son type : **Nouvelle application**, **Nouvelle technologie** ou **Nouvel utilitaire**. Kadratis en propose un. Changez-le avant de mettre à jour, et l'import retient votre choix.

Un logiciel qui rejoint l'une de vos applications devient son [logiciel suivi](applications.md#tracked-software). La mise à jour relie le serveur à l'application et renseigne la version. Il faut la permission `applications:member`.

Après **Retirer** sur le logiciel suivi d'une application, l'import continue ses déploiements, et ne lui suit aucun logiciel tant que quelqu'un n'en a pas choisi un. Après un changement de logiciel, l'import suivant écrit les versions sur le nouveau.

Si vous ne voulez pas recenser les utilitaires, cliquez sur **Ne plus recenser les utilitaires** dans le groupe **Utilitaires**. Il faut le droit d'administrer les paramètres de la cartographie (`settings:admin`), et le bouton s'affiche quand les vulnérabilités sont suivies. Les nouveaux utilitaires sont alors laissés de côté, sous **Utilitaires, que vous ne recensez pas**. Ceux que vous avez déjà restent à jour. **Reprendre** en recense un seul, et **Recenser de nouveau les utilitaires** les ramène tous.

Après la mise à jour, **Voir les utilitaires** ouvre leur liste. Voir [Utilitaires](utilities.md).

### Ce qui est laissé de côté

**Voir ce qui est laissé de côté (128)**, en bas de la page, montre ce qui ne sera pas écrit, regroupé par raison. Kadratis laisse de côté de lui-même les composants du système, les applications livrées avec lui, les mises à jour, les bibliothèques, les paquets courants des distributions Linux et les postes de travail. Il lit seulement les postes de travail qui ont déjà une fiche dans vos actifs.

**Postes de travail** : une machine sous Windows 10 ou 11 est un poste de travail. La ligne sous le titre les compte, par exemple « 3 postes Windows 11 laissés de côté », avec **Reprendre**. Utilisez-le quand certaines de ces machines servent de serveurs : elles sont alors lues comme les autres. Au-delà de 200, leurs logiciels arrivent avec la lecture suivante.

Ce qui est laissé de côté le reste aux prochains imports, quelle que soit sa version, jusqu'à ce que vous cliquiez sur **Reprendre**. Sur une ligne que Kadratis a laissée de côté lui-même, vous choisissez alors ce que c'est. Un composant laissé de côté par Kad est examiné de nouveau quand un import trouve un produit auquel il pourrait correspondre.

Les fiches que vous avez gardées telles quelles sont ici aussi. **Reprendre** pose de nouveau la question.

## Mettre à jour Kadratis

**Mettre à jour Kadratis (42)** donne le nombre de lignes prêtes. Un clic les écrit toutes. Une ligne dit ensuite ce qui a été fait et combien de questions sont en attente, et **Voir le détail** ouvre le **Bilan de l'import**. Quand il n'y a rien à écrire, le bouton est absent.

Si l'inventaire a changé entre-temps, rien n'est écrit. La page montre la nouvelle liste : vérifiez-la, puis cliquez de nouveau.

Vous pouvez mettre à jour aussi souvent que vous le voulez. La page [Vulnérabilités](vulnerabilities.md) compare ensuite la version exacte de chaque serveur. Un serveur Linux qui liste tous ses paquets est comparé aux avis de sa distribution : voir [Paquets Linux](vulnerabilities.md#linux-packages).

Ce qu'un inventaire apporte pour la première fois n'envoie aucun e-mail. Une vulnérabilité publiée plus tard est annoncée comme d'habitude.

### Numéros exacts

Quand une personne a laissé un numéro exact vide, la mise à jour le remplit, et les suivantes le tiennent à jour. Elle n'écrase jamais un numéro saisi par une personne.

Par exemple, vous avez saisi Grafana 13.2 sur un serveur, sans son numéro exact, et l'inventaire lit 13.2.9. La ligne indique « Numéro exact à remplir : 13.2.9 ».

- Seul le numéro est écrit. La version, la note et l'auteur du lien restent, et l'historique du serveur dit quel import a rempli le numéro.
- Dès que vous modifiez ou videz le numéro, il est à vous. Un import ne l'écrit plus, et Kadratis vous interroge quand il en lit un autre.
- Quand deux champs ou deux inventaires disent plus ou moins du même numéro, le plus précis est gardé. Une lecture moins précise ne l'enlève pas ensuite. Cela compte pour Windows, dont la dernière partie est le niveau de correctif : `10.0.20348.2402` reste quand une lecture dit seulement `10.0.20348`.
- Quand un serveur Windows est lu avec deux niveaux de correctif qui se contredisent, comme `10.0.20348.2402` et `10.0.20348.2966`, Kadratis n'en prend aucun et vous demande de saisir le bon sur la fiche. Si vous avez déjà saisi l'un des deux, il ne demande rien.
- Quand vous reprenez le logiciel ou le serveur, un numéro rempli par un import est vidé. Un numéro que vous avez saisi reste.
- Sur un lien que vous avez saisi, la mise à jour automatique de GLPI attend que vous ayez fait vous-même une première mise à jour. Ensuite, elle tient le numéro à jour toute seule.

### Lignes refusées

Une fiche peut refuser un changement, par exemple parce que son site a été supprimé ou que son nom est déjà pris. Le reste est écrit quand même. Le bilan nomme chaque ligne refusée avec la raison, et la ligne redevient une question. Un système d'exploitation refusé est essayé de nouveau à la mise à jour suivante.

### Historique

Le bouton **Historique**, en haut à droite de la page pour un fichier et pour GLPI, montre les fichiers chargés, les lectures de GLPI et les changements appliqués, avec la date et la personne. **Afficher le détail** ouvre le bilan complet.

## L'import suivant

Donnez un nouveau fichier, ou relisez GLPI, quand vous voulez des versions à jour. Seul ce qui est nouveau demande votre attention :

- Un système d'exploitation ou un logiciel mis à jour, que vous avez déjà, passe directement dans **Ce qui va changer**.
- Un logiciel disparu, ou une version différente de celle qu'une personne a saisie, est une question.
- Une technologie que vous avez retirée d'un serveur ne revient que si vous répondez **Remettre**.
- Ce que vous avez laissé de côté le reste.

## GLPI

La vue **GLPI** lit l'inventaire que vos agents GLPI envoient déjà. Rien n'est écrit dans GLPI.

### L'activer

1. Dans **Administration > Intégrations**, connectez GLPI : son adresse et un jeton utilisateur. C'est la même connexion que pour les tickets, et l'inventaire est lu même quand l'import de tickets est désactivé.
2. Activez **Lire l'inventaire des logiciels**, puis enregistrez.
3. Dans l'import de l'inventaire, ouvrez la vue **GLPI** et cliquez sur **Lire maintenant**. La ligne sous le titre donne la date de la lecture et ce qu'elle a trouvé.

Dans Kadratis, la carte GLPI demande la permission `ai_settings:admin`, et ses deux options d'inventaire demandent `infrastructure:admin`.

Dans GLPI, le compte doit avoir le droit de lire les ordinateurs et les logiciels, sur toutes les entités. Quand il ne voit pas tous les ordinateurs, la page le dit, et les serveurs qu'il ne voit pas ne sont pas signalés comme disparus.

### Sites

GLPI donne un lieu à chaque ordinateur, par exemple `France > Lyon > Salle 2`. Kadratis cherche un de vos sites qui porte le même nom, en commençant par le plus précis : `Salle 2`, puis `Lyon`, puis `France`.

- **Le nom est trouvé** : le nouveau serveur reçoit ce site.
- **Le nom n'est pas trouvé** : Kadratis vous pose une seule question, quel que soit le nombre de serveurs à cet endroit. Choisissez un site, ou créez-en un : il est écrit avec le reste quand vous cliquez sur **Mettre à jour Kadratis**. Une case à cocher donne la même réponse aux autres lieux voisins, par exemple à toutes les salles d'un bâtiment.
- **GLPI ne donne pas de lieu** : le nouveau serveur reçoit la proposition habituelle, avec la mention **Lieu absent de GLPI**.

Pour un serveur qui a déjà une fiche, un autre site est une différence : les deux valeurs sont affichées, et rien ne change sans votre réponse. Une case à cocher donne la même réponse à tous les serveurs dans le même cas.

Vos réponses sont conservées dans **Cartographie > Paramètres**, onglet **GLPI**, à côté de **Netbox**. Le bouton **Correspondances** de la vue **GLPI** y mène. Le tableau liste les lieux de GLPI, le nombre de serveurs et le site de chacun. Changez une ligne quand vous le souhaitez : les nouveaux serveurs suivent aussitôt, et les fiches qui existent déjà deviennent des différences dans l'import. Avant la première lecture, l'onglet propose **Lire maintenant**.

Dans GLPI, le compte doit avoir le droit de lire les lieux. Sans lui, les serveurs sont lus sans lieu.

### Mise à jour automatique

Activez **Mettre à jour automatiquement** pour que GLPI soit lu toutes les 6 heures. Cela commence après une première lecture lancée par une personne. Les serveurs déjà écrits restent à jour : leur système d'exploitation, et les logiciels déjà écrits sur au moins un serveur. Quand une application se trouve sur un de ces serveurs de plus, Kadratis met ce serveur dans le seul déploiement de son environnement, ou dans celui que vous avez choisi ici. Les nouveaux serveurs, les nouveaux logiciels et les différences vous attendent sur la page, tout comme un système d'exploitation qui n'est pas encore parmi vos technologies.

### Quand GLPI change

- **Un ordinateur ajouté de nouveau.** GLPI lui donne un nouveau numéro. Kadratis le reconnaît par son numéro de série, ou par son nom quand il n'en a pas, et garde sa fiche. Les détails du serveur montrent le changement sous **Décisions**.
- **Une autre adresse GLPI.** Lisez-la une fois vous-même. Les serveurs sont reconnus de la même façon. Les autres sont lus comme de nouveaux serveurs, et Kadratis vous interroge sur ceux que la nouvelle adresse n'a pas. Rien n'est écrit automatiquement tant que vous n'avez pas vérifié les serveurs et confirmé une fois ici, avec **Mettre à jour Kadratis**, ou avec **Confirmer ces serveurs** quand il n'y a rien à écrire.
- **Une lecture qui échoue.** Vos fiches restent telles quelles. Une lecture prend au plus 20 minutes, 200 Mo et 300 000 lignes par table de GLPI (les postes de travail et leurs logiciels comptent aussi).

### GLPI et Netbox ensemble

Chacun donne ce qu'il connaît le mieux :

| Information | Netbox et GLPI connaissent tous deux le serveur | GLPI est seul à le connaître |
|-------------|--------------------------------------|---------------------|
| Nom, type, site, baie, numéro de série, adresse IP | Netbox | GLPI remplit ce qui est vide (nom d'hôte, numéro de série, adresse IP, baie). Un autre site est une différence. |
| Système d'exploitation et sa version | GLPI | GLPI |
| Logiciels | GLPI | GLPI |
| Ce qu'une personne a saisi | Conservé (la mise à jour remplit un numéro exact vide) | Conservé (la mise à jour remplit un numéro exact vide) |

- Un serveur absent de Netbox porte la mention **Netbox ne le connaît pas.**
- Quand un serveur disparaît de l'un des deux, Kadratis vous interroge à son sujet. Vous pouvez retirer sa fiche une fois que l'autre ne le voit plus non plus.
- Quand GLPI est déconnecté, que la lecture de son inventaire est désactivée ou qu'aucune lecture n'a réussi depuis sept jours, Netbox donne de nouveau le système d'exploitation à sa prochaine synchronisation.

## Netbox

La vue **Netbox** contient les équipements et les machines virtuelles de votre Netbox. Elle fonctionne de la même façon, à quelques différences près :

- **Relire Netbox** rafraîchit la page. **Correspondances** ouvre les paramètres qui disent quels rôles et quels sites sont importés.
- **Ignorer** et **Garder** sont enregistrés tout de suite : ils ne changent aucun actif. Relier, créer et retirer attendent **Mettre à jour Kadratis**, dans l'onglet ouvert du navigateur. Fermer l'onglet les perd.
- Un grand inventaire se traite par parties de 500 objets. La partie suivante apparaît après la mise à jour.
- Quand la synchronisation automatique est activée, l'exécution horaire écrit ce qui ne pose aucune question. Le reste vous attend ici.

Les règles de rapprochement et les champs que Netbox renseigne sont décrits dans [Synchronisation Netbox](netbox.md).
