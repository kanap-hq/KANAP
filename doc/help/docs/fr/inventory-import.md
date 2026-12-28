# Import de l'inventaire

L'import de l'inventaire apporte dans vos fiches les logiciels de vos serveurs, avec leurs versions exactes. Vos vulnérabilités sont alors comparées à ce qui tourne vraiment sur chaque serveur : une faille déjà corrigée sur un serveur n'y compte plus.

L'inventaire vient d'un fichier, de GLPI ou de Netbox. Kadratis reconnaît seul la plupart des logiciels et vous interroge sur le reste. Chaque question vient une seule fois : votre réponse est gardée pour les prochains imports et les prochaines versions.

Rien de ce que vous faites sur cette page ne change vos serveurs, vos technologies ou vos applications avant que vous cliquiez sur **Appliquer**. Il y a trois exceptions : **Mettre à jour**, dans **Différences**, qui vous montre d'abord ce qui va changer, **Retirer**, sur un objet Netbox, et la mise à jour automatique de GLPI ou de Netbox, une fois que vous l'avez activée.

## Où le trouver

- Chemin : **Cartographie > Import de l'inventaire**, dans le groupe **Infrastructure**, sous **Actifs**
- Route : `/it/inventory`
- Permission : `infrastructure:admin`, pour voir la page et pour tout ce qu'elle permet. Pour lier un logiciel à l'une de vos applications, il faut aussi `applications:member`.

Une application que vous ne pouvez pas lire s'affiche « Une application que vous ne pouvez pas voir ». Une personne qui la voit s'occupe de cette ligne.

## Les sources

- **Fichier** : un fichier CSV ou Excel, exporté de n'importe quel outil d'inventaire ou rempli à la main. Il donne les serveurs et leurs logiciels.
- **GLPI** : les ordinateurs d'un GLPI connecté et leurs logiciels, lus directement. Voir [GLPI](#glpi) plus bas.
- **Netbox** : les équipements et les machines virtuelles d'un Netbox connecté. Voir [Netbox](#netbox) plus bas.

Quand GLPI ou Netbox est connecté, un choix en haut de la page permet de passer d'une source à l'autre. Chaque vue a ses propres listes, et **Appliquer** écrit ce que la vue montre. La ligne sous le titre donne la date de la dernière lecture, avec le nombre de serveurs et d'installations.

## Charger un fichier

1. Cliquez sur **Charger un fichier**.
2. Cliquez sur **Télécharger le modèle** pour obtenir un fichier vide avec les bons titres de colonnes, puis remplissez-le.
3. Déposez votre fichier dans la fenêtre. **Vérification préalable** le lit et dit ce qu'elle trouve, sans rien charger.
4. Chargez-le. Les listes de la page se remplissent.

Un fichier contient au plus 20 Mo et 200 000 lignes. Quand une ligne comporte une erreur, rien n'est chargé et la fenêtre indique la ligne. Découpez un fichier plus gros en plusieurs, et laissez **Le fichier donne tous les serveurs** décoché pour chacun.

### Colonnes

Écrivez une ligne par logiciel et par serveur. Seule la colonne **Serveur** est obligatoire. Une ligne sans logiciel ajoute le serveur seul.

| Colonne | Ce qu'il faut saisir |
|--------|---------------|
| **Serveur** | Le nom du serveur. |
| **Identifiant du serveur** | Son identifiant dans votre outil d'inventaire. Il permet de reconnaître le serveur d'un fichier à l'autre, même après un changement de nom. |
| **Nom complet (FQDN)** | Par exemple `srv-app-01.example.com`. Il permet de reconnaître le serveur quand il n'y a pas d'identifiant. |
| **Numéro de série** | Le moyen le plus sûr de retrouver le serveur parmi vos actifs. |
| **Type de machine** | Par exemple `serveur` ou `ordinateur portable`. Il distingue les postes de travail. |
| **Système d'exploitation**, **Version du système**, **Build du système** | Le système d'exploitation du serveur, avec son numéro exact. Pour Linux, le build est le noyau qui tourne, tel que `uname -r` le donne. |
| **Éditeur**, **Logiciel**, **Version** | Ce qui est installé, tel que votre outil l'écrit. Donnez le numéro de version complet : c'est à lui que les vulnérabilités sont comparées. Un texte comme `latest` ou `installed` n'est pas un numéro de version : voir [Versions sans numéro](#versions-sans-numero). |
| **Format du paquet** | Pour un paquet Linux : `deb`, `rpm` ou `apk`. Avec lui, et si le fichier contient tous les paquets du serveur, les [paquets Linux](vulnerabilities.md#linux-packages) sont examinés un par un. |
| **Composant** | `système`, `intégrée` ou `mise à jour` pour une partie du système d'exploitation. Laissez la cellule vide pour un programme. |

Les titres sont acceptés en anglais, en français, en allemand et en espagnol, avec ou sans majuscules, accents et espaces. Ce qui décrit le serveur peut figurer sur n'importe laquelle de ses lignes.

Vous pouvez charger l'export d'un autre outil tel quel. Seule sa colonne des noms de serveurs doit s'intituler **Serveur**. Les colonnes que Kadratis ne connaît pas sont laissées de côté, et la vérification les nomme. Quand deux colonnes ont le même titre, la première est lue.

### Versions sans numéro

Un outil écrit parfois un mot comme `latest` ou `installed` à la place d'un numéro. Kadratis ne crée pas de version pour cela, et la ligne le dit avant **Appliquer** : « latest : pas un numéro de version, ignoré ». `n/a`, `unknown`, `none` et les mots de ce genre comptent comme une cellule vide, et la ligne n'indique aucune version.

Dans les deux cas, la version et le numéro exact déjà présents sur la fiche restent. Un serveur qui n'avait pas ce logiciel le reçoit avec une version inconnue.

Quand une version de votre technologie porte un nom sans chiffre, comme `XP`, elle est reconnue par ce nom. Un serveur dont la fiche a déjà un numéro de version garde ce numéro.

### Les serveurs absents du fichier

Cochez **Signaler les serveurs absents de ce fichier** quand le fichier couvre tout votre parc. Un serveur déjà lu qui n'y est pas apparaît alors dans **Différences**, sous **Serveur qui n'est plus lu**. Laissez la case vide pour un fichier partiel : les serveurs qu'il ne mentionne pas restent tels quels.

L'import n'efface rien, que la case soit cochée ou non. Un serveur disparu garde sa fiche tant que vous ne la modifiez pas vous-même.

La case ne concerne que les serveurs. Pour un serveur présent dans le fichier, ses lignes donnent toujours tous ses logiciels : ce qu'un nouveau fichier ne donne plus pour lui est signalé dans **Différences**.

## Les listes

### À décider

**À décider** contient ce dont Kadratis n'est pas sûr. Les serveurs viennent en premier, puis les logiciels, les plus vulnérables d'abord. Chaque ligne montre ce que la source a vu, une proposition et la raison de la question, par exemple « Même nom, autre éditeur. » ou « Aucune fiche de ce nom. »

Cliquez sur le nom d'une ligne pour voir ses serveurs, ses versions et les décisions déjà prises.

### Prêt

**Prêt** contient ce que le prochain **Appliquer** écrira : ce que Kadratis a reconnu avec certitude, et ce que vous avez accepté. Vous pouvez encore tout modifier.

### Serveurs à mettre à jour

Sous **Prêt**, **Serveurs à mettre à jour** liste les serveurs qui ont déjà une fiche et dont le système d'exploitation est nouveau ou a changé, même si seul son numéro exact est différent. Chaque ligne dit ce que contient la fiche et ce que **Appliquer** écrira. Un système d'exploitation saisi par une personne reste tel quel : s'il diffère, il apparaît dans **Différences**.

### En attente d'un serveur

Sous **Prêt**, **En attente d'un serveur** liste les logiciels que Kadratis a reconnus sur des serveurs encore à décider. Le nombre de l'onglet **Prêt** les comprend. **Appliquer** n'écrit rien pour eux, et son propre nombre les laisse de côté. Un lien mène aux serveurs à décider.

### Écarté

**Écarté** contient ce qui ne sera pas écrit, regroupé par raison. Cliquez sur un groupe pour l'ouvrir. Kadratis écarte de lui-même les composants du système, les applications livrées avec lui, les mises à jour, les bibliothèques, les paquets courants des distributions Linux et les postes de travail.

Ce qui est écarté le reste aux prochains imports, quelle que soit sa version, jusqu'à ce que vous le repreniez. Un composant écarté par Kad fait exception : voir [La vérification de Kad](#kad).

### Différences

**Différences** apparaît quand l'inventaire et vos fiches ne disent pas la même chose. **Appliquer** n'y change rien : ce qu'une personne a saisi reste, jusqu'à ce que vous en décidiez autrement.

Quand l'inventaire a raison, cliquez sur **Mettre à jour** sur la ligne, ou cochez plusieurs lignes et cliquez sur **Mettre à jour** au-dessus de la liste. La fenêtre **Ce qui va changer** montre ce qui sera écrit. Cliquez sur **Mettre à jour** dans la fenêtre pour confirmer.

L'effet de **Mettre à jour** dépend de la différence :

- **Autre version** : le serveur prend la version de l'inventaire. Les prochains imports la tiennent ensuite à jour.
- **Autre système d'exploitation**, **Autre nom**, **Autre numéro de série**, **Autre adresse IP**, **Autre baie** : la fiche prend la valeur de l'inventaire.
- **N'est plus lu**, **N'est plus mis à jour** : le logiciel est retiré du serveur dans Kadratis. Il revient si un import le lit de nouveau.
- **Lien supprimé par une personne**, **Système supprimé par une personne** : il est remis.
- **Aucun déploiement pour ce serveur** : le déploiement est créé, et le serveur y est relié.

Une ligne sans **Mettre à jour** se règle sur la fiche elle-même : ouvrez le serveur, la technologie ou l'application depuis la ligne. C'est le cas quand plusieurs réponses sont possibles, quand un serveur n'est plus lu, et pour les champs que Netbox remplit.

La liste est relue à chaque import et à chaque changement d'une fiche. Elle ne garde aucune différence passée : une ligne quitte la liste d'elle-même quand la fiche et l'inventaire concordent, et une différence que vous laissez telle quelle y reste, avec sa date.

Un numéro exact resté vide sur la fiche est dans **Prêt** : voir [Numéros exacts](#numeros-exacts).

| Différence | Ce que cela signifie |
|------------|---------------|
| **Autre version** | Un lien saisi par une personne, ou écrit par une autre source, indique une autre version, ou un autre numéro exact. |
| **Plusieurs numéros exacts lus** | Un lien a la bonne version sans son numéro exact, et l'inventaire en lit plusieurs pour lui sur le même serveur. La ligne les donne, et aucun n'est écrit : saisissez le bon sur le serveur. |
| **Autre système d'exploitation** | La fiche du serveur indique un autre système d'exploitation, ou une personne a saisi un autre numéro exact pour lui. |
| **N'est plus lu** | L'inventaire avait écrit ce lien et ne voit plus le logiciel, ou cette version du logiciel, sur le serveur. La date dit depuis quand le logiciel a disparu. |
| **N'est plus mis à jour** | L'inventaire avait écrit ce lien, puis quelqu'un a repris le logiciel ou le serveur, l'a écarté ou a choisi autre chose. Le lien reste tel quel sur la fiche, et les imports ne le modifient plus. |
| **Lien supprimé par une personne** | Quelqu'un a retiré la technologie du serveur, et l'inventaire la voit toujours. |
| **Système supprimé par une personne** | De même, pour le système d'exploitation. |
| **Serveur qui n'est plus lu** | GLPI, ou un fichier chargé avec **Signaler les serveurs absents de ce fichier**, ne mentionne plus celui-ci. **Toujours dans Netbox** veut dire que Netbox l'a encore. |
| **Netbox donne un autre système d'exploitation** | GLPI et Netbox ne disent pas la même chose. Le système d'exploitation lu par GLPI est conservé. |
| **Autre nom**, **Autre numéro de série**, **Autre adresse IP**, **Autre baie** | GLPI donne une autre valeur que la fiche. La page du serveur montre aussi les deux valeurs. |
| **Aucun déploiement pour ce serveur** | Le logiciel est l'une de vos applications, et elle n'a pas de déploiement dans l'environnement du serveur. |
| **Plusieurs déploiements possibles** | L'application a plusieurs déploiements dans cet environnement. Choisissez-en un sur l'application. |

## Décider

| Geste | Touche | Ce qu'il fait |
|---------|-----|--------------|
| **Accepter** | `A` | Prend la proposition affichée. |
| **Choisir autre chose** | `C` | Ouvre les autres propositions et une recherche dans vos technologies, vos applications, le catalogue et les noms de CVE.org. Vous pouvez aussi créer une technologie ou une [application](#new-application). |
| **Écarter** | `E` | Laisse la ligne de côté, maintenant et aux prochains imports. |
| **Annuler** | `Z` | Revient sur la dernière décision, puis sur la précédente. |
| **Reprendre** | | Annule une décision dans **Prêt** ou **Écarté**. La ligne revient à ce que Kadratis avait trouvé. Sur une ligne écartée par Kadratis, vous choisissez ce que c'est. |

Les flèches haut et bas passent d'une ligne à l'autre. Cochez plusieurs lignes pour les accepter, les écarter ou les lier ensemble à une même technologie.

Reprendre, écarter ou modifier une ligne déjà appliquée ne retire aucun lien de vos fiches. Les liens qu'elle avait écrits restent tels quels, le message dit combien, et ils apparaissent dans **Différences** sous **N'est plus mis à jour**. Choisissez de nouveau la même technologie, et le prochain **Appliquer** les met à jour comme avant. Seul un numéro exact qu'un import avait rempli sur un lien saisi par une personne est vidé.

Vos décisions sont enregistrées au fur et à mesure. Vous pouvez quitter la page et revenir plus tard. **Annuler** fonctionne tant que vous n'avez pas appliqué, chargé un fichier ou quitté la page. Ensuite, utilisez **Reprendre**.

### Nouvelle application { #new-application }

Certains logiciels sont l'une de vos applications : un programme écrit pour vous, ou un service qui a ses propres responsables. Quand elle n'a pas encore de fiche, choisissez **Nouvelle application** dans la fenêtre qui s'ouvre avec **Choisir** ou **Choisir autre chose**.

Pour lui donner un autre nom que celui du logiciel, tapez d'abord ce nom dans la recherche. La ligne passe dans **Prêt**, comme vos autres décisions. **Appliquer** crée ensuite l'application, avec un déploiement dans l'environnement de chaque serveur qui a ce logiciel, et lui relie les serveurs. Il faut la permission `applications:member`.

**Nouvelle technologie** convient à un logiciel que vous suivez par ses versions et ses vulnérabilités. Elle est aussi créée par **Appliquer**.

### La vérification de Kad { #kad }

Quand votre espace de travail a l'assistant, Kad parcourt **À décider** après chaque import. Vous pouvez continuer à travailler pendant ce temps : un bandeau au-dessus des listes dit combien de lignes il reste, puis ce que Kad a fait quand il a terminé. Ce qu'il tranche va dans **Prêt** ou **Écarté**, avec la mention « Kad » et sa raison. Rien n'est écrit sur une fiche avant **Appliquer**, et **Reprendre** annule n'importe laquelle de ses décisions.

Kad choisit parmi les propositions d'une ligne, ou écarte un composant dont le nom dit ce que c'est, comme un pilote, une mise à jour ou une bibliothèque. Il vérifie chaque choix deux fois. Quand il ne peut pas trancher une ligne, il vous la laisse et dit ce qui manque.

Quand il a une réponse mais qu'un doute reste, par exemple un autre éditeur ou une machine qui est peut-être une machine de test, il la suggère. La ligne reste dans **À décider**, avec sa suggestion en premier et une raison qui commence par « Suggéré, à confirmer ». **Accepter** prend la suggestion, et la décision est la vôtre. Quand il suggère d'écarter un logiciel, la proposition affiche **Écarter**, et **Accepter** l'écarte. Cochez **Suggéré par Kad seulement** pour voir ces lignes ensemble, puis sélectionnez celles qui vous conviennent et acceptez-les en une fois. Une suggestion disparaît quand un import ultérieur change ce que la ligne peut être.

Certaines décisions vous reviennent toujours :

- créer un serveur ;
- un lien qui pourrait fusionner deux serveurs ;
- un environnement d'exécution comme Java, qui a ses propres vulnérabilités ;
- ce qu'une personne a déjà décidé ou repris.

Un composant que Kad a écarté est examiné de nouveau quand un import trouve un produit auquel il pourrait correspondre.

Dans **Prêt**, cochez **Décisions de Kad seulement** pour relire ses choix.

Si Kad s'arrête avant la fin, la page dit pourquoi, et **Laisser Kad vérifier** le relance. Quand il a atteint sa limite du jour, il reprend de lui-même le lendemain ; quand les messages inclus du mois sont épuisés, il reprend quand il y a de nouveau des messages. Avec le modèle d'IA inclus, ses vérifications utilisent les [messages inclus](ai-models.md) de l'espace de travail, partagés avec l'assistant. Pour qu'il ne vérifie que sur votre demande, désactivez **Kad vérifie chaque import** dans les [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities). Une vérification en cours que personne n'a demandée s'arrête alors.

Le modèle d'IA reçoit l'éditeur, le nom, les versions et les systèmes d'un logiciel, ainsi que ses propositions. Pour un serveur, il reçoit le nom complet de la machine, domaine compris, son système, et le nom et le système des fiches auxquelles elle peut correspondre. Il ne reçoit jamais d'adresse ni de numéro de série.

### Serveurs

Kadratis cherche chaque serveur parmi vos actifs par son numéro de série, puis son nom complet, puis son nom. S'il en trouve un sans contradiction, le serveur est prêt. En cas de doute, par exemple un autre numéro de série ou une fiche retirée, il vous pose la question.

Un serveur n'est créé que si vous le demandez. Acceptez un serveur qui n'a pas de fiche, puis donnez son type, son environnement et son site. Si vous en acceptez plusieurs, la réponse vaut pour tous.

### Postes de travail

Les postes de travail ne sont pas importés. Seuls sont lus ceux qui ont déjà une fiche dans vos actifs. Les autres sont dans **Écarté**, groupe **Postes de travail**.

## La colonne Vulnérabilités

La colonne **Vulnérabilités** vous aide à commencer par le plus important. Elle compte les vulnérabilités publiées pour le produit, toutes versions confondues, et dit combien sont connues comme exploitées. Après **Appliquer**, la page [Vulnérabilités](vulnerabilities.md) compare la version exacte de chaque serveur et garde celles qui le concernent.

- **À confirmer** : le logiciel est un paquet d'une distribution Linux. La distribution ajoute des correctifs à ses paquets sans changer le numéro de l'éditeur, donc la version seule ne suffit pas à trancher. Après **Appliquer**, un serveur qui liste tous ses paquets est comparé aux avis de la distribution elle-même : voir [Paquets Linux](vulnerabilities.md#linux-packages).
- **Non comptées** : il n'y a pas encore de produit pour lequel les compter.

La colonne s'affiche quand votre espace de travail suit la liste CVE.org.

Ce qu'un inventaire apporte pour la première fois n'envoie aucun e-mail. Une vulnérabilité publiée plus tard est annoncée comme d'habitude.

## Appliquer

1. Cliquez sur **Appliquer**. La fenêtre **Ce qui va changer** liste les serveurs, les technologies, les versions, les liens et les systèmes d'exploitation à écrire, avec leurs noms. Chaque ligne montre les premiers noms, jusqu'à cent si vous le demandez, et le total. Rien n'est encore écrit.
2. Cliquez sur **Appliquer** dans la fenêtre pour les écrire.
3. Le **Bilan de l'import** dit ce qui a été écrit.

Si l'inventaire a changé pendant votre lecture, rien n'est écrit : la fenêtre montre la nouvelle liste et vous confirmez de nouveau.

Ce qui attend encore une décision est laissé pour la fois suivante. Vous pouvez appliquer aussi souvent que vous le voulez.

### Numéros exacts

Quand une personne a laissé un numéro exact vide, un import le remplit une fois que vous cliquez sur **Appliquer**, et le tient à jour aux imports suivants. Il n'écrase jamais un numéro saisi par une personne.

Par exemple, vous avez saisi Grafana 13.2 sur un serveur, sans son numéro exact, et l'inventaire lit 13.2.9. La ligne est dans **Prêt** et indique « Numéro exact à remplir : 13.2.9 ». Pour un système d'exploitation, elle est dans **Serveurs à mettre à jour**. Vous pouvez l'écarter comme toute autre ligne.

- **Appliquer** écrit le numéro et rien d'autre. La version, la note et l'auteur du lien restent, et l'historique du serveur dit quel import a rempli le numéro.
- Les imports suivants tiennent le numéro à jour, en passant par **Prêt** et **Appliquer**. Ils ne retirent jamais le lien et ne changent jamais sa version.
- Dès que vous modifiez ou videz le numéro, il est à vous. Un import ne l'écrit plus, et un autre numéro lu apparaît dans **Différences**.
- Quand vous reprenez le logiciel ou le serveur, un numéro rempli par un import est vidé. Un numéro que vous avez saisi reste.
- La mise à jour automatique de GLPI attend votre premier **Appliquer** sur un lien que vous avez saisi. Ensuite, elle tient le numéro à jour toute seule.

### Lignes refusées

Une fiche peut refuser un changement, par exemple parce que son site a été supprimé ou que son nom est déjà pris. Le reste est écrit quand même. Le bilan nomme chaque ligne refusée avec la raison, et la ligne revient dans **À décider**. Un système d'exploitation refusé est essayé de nouveau au prochain **Appliquer**.

### Historique

Le bouton **Historique**, en haut à droite de la page, montre les fichiers chargés, les lectures de GLPI et les changements appliqués, avec la date et la personne. Chaque entrée dit ce qui a changé, par exemple les liens créés ou mis à jour, ou que rien n'a changé. **Afficher le détail** ouvre le bilan complet.

## L'import suivant

Chargez un nouveau fichier, ou relisez GLPI, quand vous voulez des versions à jour. Seul ce qui est nouveau demande votre attention.

- **Système d'exploitation mis à jour** : le serveur apparaît sous **Prêt**, dans **Serveurs à mettre à jour**, et **Appliquer** écrit la nouvelle version.
- **Logiciels mis à jour** : ils passent dans **Prêt**, et **Appliquer** écrit la nouvelle version sur le serveur.
- **Logiciels disparus** : le lien reste sur la fiche et apparaît dans **Différences**. **Mettre à jour** le retire.
- **Liens saisis par une personne** : un import remplit seulement leur [numéro exact](#numeros-exacts) quand il est vide, une fois que vous l'appliquez. Si la version diffère, elle apparaît dans **Différences**, où **Mettre à jour** prend la version de l'inventaire.
- **Technologies que vous avez retirées d'un serveur** : elles ne reviennent pas sur ce serveur, sauf si vous cliquez sur **Mettre à jour** dans **Différences**.
- **Ce que vous avez écarté** : cela reste écarté.

## GLPI

La vue **GLPI** lit l'inventaire que vos agents GLPI envoient déjà. Rien n'est écrit dans GLPI.

### L'activer

1. Dans **Administration > Intégrations**, connectez GLPI : son adresse et un jeton utilisateur. C'est la même connexion que pour les tickets, et l'inventaire est lu même quand l'import de tickets est désactivé.
2. Activez **Lire l'inventaire des logiciels**, puis enregistrez.
3. Dans l'import de l'inventaire, ouvrez la vue **GLPI** et cliquez sur **Lire maintenant**. La ligne sous le titre donne la date de la lecture et ce qu'elle a trouvé.

Dans Kadratis, la carte GLPI demande la permission `ai_settings:admin`, et ses deux options d'inventaire demandent `infrastructure:admin`.

Dans GLPI, le compte doit avoir le droit de lire les ordinateurs et les logiciels, sur toutes les entités. Quand il ne voit pas tous les ordinateurs, la page le dit, et les serveurs qu'il ne voit pas ne sont pas signalés comme disparus.

### Mise à jour automatique

Activez **Mettre à jour automatiquement** pour que GLPI soit lu toutes les 6 heures. Cela commence après une première lecture lancée par une personne. Les serveurs que vous avez déjà appliqués restent à jour : leur système d'exploitation, et les logiciels que vous avez déjà appliqués sur au moins un serveur. Les nouveaux serveurs et les nouveaux logiciels vous attendent dans les listes, tout comme un système d'exploitation qui n'est pas encore parmi vos technologies.

### Quand GLPI change

- **Un ordinateur ajouté de nouveau.** GLPI lui donne un nouveau numéro. Kadratis le reconnaît par son numéro de série, ou par son nom quand il n'en a pas, et garde sa fiche. Les détails du serveur montrent le changement sous **Décisions**.
- **Une autre adresse GLPI.** Lisez-la une fois vous-même. Les serveurs sont reconnus de la même façon. Les autres sont lus comme de nouveaux serveurs, et ceux que la nouvelle adresse n'a pas apparaissent dans **Différences**. La mise à jour automatique attend que vous ayez vérifié les serveurs et cliqué sur **Appliquer**.
- **Une lecture qui échoue.** Vos fiches restent telles quelles. Une lecture prend au plus 20 minutes, 200 Mo et 300 000 lignes par table de GLPI (les postes de travail et leurs logiciels comptent aussi).

### GLPI et Netbox ensemble

Chacun donne ce qu'il connaît le mieux :

| Information | Netbox et GLPI connaissent tous deux le serveur | GLPI est seul à le connaître |
|-------------|--------------------------------------|---------------------|
| Nom, type, site, baie, numéro de série, adresse IP | Netbox | GLPI remplit ce qui est vide (nom d'hôte, numéro de série, adresse IP, baie) |
| Système d'exploitation et sa version | GLPI | GLPI |
| Logiciels | GLPI | GLPI |
| Ce qu'une personne a saisi | Conservé (GLPI remplit un numéro exact vide, avec **Appliquer**) | Conservé (GLPI remplit un numéro exact vide, avec **Appliquer**) |

- Un serveur absent de Netbox porte la mention **Netbox ne le connaît pas.**
- Quand un serveur disparaît de l'un des deux, il est signalé. Vous pouvez le retirer une fois que l'autre ne le voit plus non plus.
- Quand GLPI est déconnecté, que la lecture de son inventaire est désactivée ou qu'aucune lecture n'a réussi depuis sept jours, Netbox donne de nouveau le système d'exploitation à sa prochaine synchronisation.

## Netbox

La vue **Netbox** contient les équipements et les machines virtuelles de votre Netbox. Elle fonctionne de la même façon, à quelques différences près :

- **Lié** remplace **Différences** : la liste donne les objets déjà rattachés à un actif.
- **Relire Netbox** rafraîchit les listes. **Correspondances** ouvre les paramètres qui disent quels rôles et quels sites sont importés.
- Vos décisions sont gardées dans l'onglet ouvert du navigateur jusqu'à ce que vous appliquiez. Fermer l'onglet les perd.
- **Retirer** passe en retiré un actif qui n'est plus dans Netbox. Une confirmation vous est demandée, puis c'est écrit tout de suite, sans attendre **Appliquer**.
- Quand la synchronisation automatique est activée, l'exécution horaire applique ce qui ne pose aucune question. Ce qui demande une décision vous attend ici.

Les règles de rapprochement et les champs que Netbox renseigne sont décrits dans [Synchronisation Netbox](netbox.md).
