# Vulnérabilités

La page Vulnérabilités montre les vulnérabilités publiées (CVE) qui concernent les versions de vos logiciels en service, et ce qu'elles atteignent : les serveurs qui portent une version concernée et les applications qui l'utilisent. Elle dit que mettre à jour en premier. Vous traitez chaque vulnérabilité et notez ce que vous avez fait. Ces logiciels sont vos [technologies](technologies.md), vos [utilitaires](utilities.md) et les [logiciels suivis](applications.md#tracked-software) de vos applications.

Ouvrez-la depuis **Cartographie > Vulnérabilités**, dans le groupe **Sécurité et risques**. Il faut `infrastructure:reader` pour la consulter et `infrastructure:member` pour changer un état. Les nombres et les listes d'applications n'apparaissent que si vous pouvez aussi lire les applications.

## Disponibilité

Les vulnérabilités sont suivies par défaut dans le cloud. Sur une installation sur site, elles restent désactivées tant que votre administrateur ne les active pas dans [Flux externes](external-feeds.md), et le serveur doit alors joindre la NVD (la base nationale des vulnérabilités des États-Unis) et la liste CVE.org, ou un miroir de chacune. Le même interrupteur lit aussi trois sources d'exploitation, ou un miroir de chacune : le catalogue de la CISA, la base européenne des vulnérabilités de l'ENISA et les scores EPSS du jour. Les correctifs annoncés par les éditeurs, un fichier public signé par Kadratis, ont leur propre interrupteur (voir [Flux externes](external-feeds.md#vendor-fixes)). Tant qu'elles sont désactivées, Kadratis n'en montre rien : ni page, ni colonne dans les listes des technologies, des actifs et des applications, ni onglet, section ou badge sur une fiche, ni tuile au tableau de bord, ni réglage de notification, ni e-mail. Kad ne répond pas non plus sur les vulnérabilités.

## Comment Kadratis les trouve { #comment-kanap-les-trouve }

Kadratis lit trois sources toutes les 6 heures et les compare à vos technologies :

- **La NVD** : les vulnérabilités analysées par la base nationale des vulnérabilités des États-Unis. La NVD n'analyse pas toutes les vulnérabilités. Beaucoup restent longtemps sans identifiant de produit, et certaines n'en reçoivent jamais.
- **La liste CVE.org** : les fiches que les éditeurs rédigent eux-mêmes pour leurs propres produits. Une vulnérabilité publiée par son éditeur apparaît même quand la NVD ne l'a pas analysée.
- **Les correctifs annoncés par les éditeurs (Kadratis)** : la NVD et CVE.org ne disent pas toujours quelle version corrige une vulnérabilité. L'éditeur le dit souvent dans ses notes de version. Un fichier public signé par Kadratis rassemble ces correctifs, avec la page et le passage qui les annoncent. Il couvre certains produits seulement, et sert aux technologies issues du catalogue. Une entrée absente ne dit rien : votre version peut être concernée ou non.

Les fiches de CVE.org sont utilisées selon les [conditions d'utilisation du programme CVE](https://www.cve.org/Legal/TermsOfUse).

Chaque technologie est comparée ainsi :

- **Produits** : une technologie est comparée par ses identifiants CPE produit et ses noms CVE.org (voir [Technologies](technologies.md#vulnerability-identifiers)). Les identifiants CPE servent aussi aux fiches CVE.org qui en portent, comme celles de Red Hat. Pour une technologie qui n'a ni l'un ni l'autre, rien n'est recherché : la liste des technologies affiche **Sans identifiant**. Les systèmes d'exploitation du catalogue ont aussi des identifiants CPE. Red Hat Enterprise Linux reçoit aussi les vulnérabilités que Red Hat classe sous ses flux d'applications (AppStream). Les technologies retirées sont écartées.
- **Noms CVE.org** : les noms d'éditeur et de produit tels que l'éditeur les écrit dans ses fiches, par exemple l'éditeur `SAP_SE` et le produit `SAP HANA Database`. La comparaison ignore la casse et la ponctuation, et demande pour le reste le nom exact. Un nom proche ne correspond pas : chaque variante d'un produit se déclare donc à part. SQL Server est plus simple : le nom d'une mise à jour cumulative vaut pour ceux de toutes les mises à jour de la même version. Un nom peut porter une version : il ne vaut alors que pour les versions de la technologie dont le libellé commence par cette version, par exemple `2019` pour `Windows Server 2019`. Quand un libellé commence par plusieurs d'entre elles, seule la plus longue compte : `2012 R2` porte `2012` et `2012 R2`, et ne reçoit que le nom de `2012 R2`.
- **Versions** : seules les versions en service comptent : installées sur un serveur en service, ou utilisées par une application en service. Les vulnérabilités publiées des autres versions s'affichent seulement sur la technologie, pour information (voir [Technologies](technologies.md#vulnerabilities)).
- **Numéros de version** : les versions se comparent sur leurs nombres, partie par partie. `2016 SP3` compte comme 2016 et `19c` comme 19. Quand l'éditeur numérote aussi un build, un patch ou un correctif, ce numéro est comparé à son tour : `14.1-73.56` vient avant `14.1-73.57`. Une version de moins de trois nombres vaut pour toute sa branche : `9.0` couvre tous les `9.0.x`. Une version que Kadratis ne peut pas comparer, comme un libellé sans nombre, compte comme concernée.
- **Versions des fiches éditeur** : les mêmes règles s'appliquent aux versions qu'une fiche CVE.org liste. Une version que Kadratis ne peut pas comparer à celles de l'éditeur compte comme concernée, et sa colonne **Correspondance** indique **À confirmer**. C'est le cas quand votre version porte le nom d'une année et que l'éditeur numérote ses composants, par exemple `2021` face à `106`. Vérifiez alors dans la fiche de l'éditeur si votre version est concernée.
- **Distributions Linux seulement** : la NVD donne parfois une vulnérabilité d'un logiciel pour certaines distributions Linux seulement, sans dire quelles versions sont concernées. La faille est alors peut-être dans les seuls paquets de ces distributions. Quand la description de la vulnérabilité le dit, un serveur connu pour tourner sous une autre distribution, ou sous une version plus récente que celles nommées, n'est pas concerné. Debian et Ubuntu comptent pour une même famille, tout comme Red Hat Enterprise Linux et ses proches. Sinon, la ligne est **À confirmer**, et le panneau latéral les nomme, par exemple « À confirmer depuis le 27 déc. 26 : la NVD la limite à Debian 9, 10, 11 · Ubuntu 20.04, 21.10 ». Quand une autre source donne les versions, c'est elle qui tranche.
- **Windows seulement** : certaines vulnérabilités d'un logiciel n'existent que sous Windows, comme CVE-2022-3734 pour Redis. Quand la NVD et la description de la vulnérabilité le disent toutes les deux, un serveur connu pour tourner sous un autre système n'est pas concerné.
- **Java et les autres produits Oracle** : pour chaque branche, les avis d'Oracle ne citent que la dernière version maintenue, par exemple `21.0.12.1` pour Java 21. Un Java plus ancien de la même branche compte comme concerné, quel que soit son éditeur : Oracle, Eclipse Temurin, Amazon Corretto et les autres. `8u402` et `1.8.0_402` sont lus comme le même numéro. Pour les autres produits Oracle, comme WebLogic Server ou VirtualBox, une version plus ancienne de la même branche est **À confirmer** : vérifiez l'avis d'Oracle. Une version plus récente n'est pas concernée.
- **Systèmes d'exploitation** : Red Hat Enterprise Linux, Debian, Oracle Linux, AlmaLinux, Rocky Linux, SUSE Linux Enterprise Server et CentOS se comparent sur leur version majeure, et Ubuntu sur son année et son mois, comme la NVD les publie : `9.4` reçoit les vulnérabilités de `9`, et `22.04.3 LTS` celles de `22.04`. IBM AIX, IBM i et Oracle Solaris se comparent sur leurs deux premiers nombres : `7.3.2` reçoit les vulnérabilités de `7.3`. Sans [version exacte](#exact-version), Windows Server se compare sur son année seule : une version `2019` est concernée par toutes les vulnérabilités de Windows Server 2019, y compris celles qu'une mise à jour a déjà corrigées. Avec elle, par exemple `10.0.17763.5329`, Kadratis tient compte des mises à jour installées. 2012 et 2012 R2 sont distingués par leur libellé, comme 2008 et 2008 R2.
- **Version inconnue** : un serveur ou une application qui ne nomme aucune version est potentiellement concerné par les vulnérabilités qui touchent au moins une des versions enregistrées sur la technologie. Quand la technologie n'a aucune version, toutes les vulnérabilités du produit comptent. La ligne affiche **Non renseignée** dans la colonne **Version**.
- **Distributions Linux** : une distribution publie ses vulnérabilités par paquet. Quand l'inventaire d'un serveur liste ses paquets, Kadratis compare chacun à ce que la distribution publie (voir [Paquets Linux](#linux-packages)). Sans cette liste, Kadratis ne voit que les vulnérabilités que l'éditeur attribue à une version de la distribution. Pour savoir si un tel serveur est exposé, vérifiez le paquet dans le suivi de sécurité du distributeur : la technologie y mène, sous sa table des versions (voir [Technologies](technologies.md#versions-issues-du-catalogue)).

Certaines vulnérabilités ne s'appliquent que lorsque deux produits tournent ensemble, par exemple Tomcat sur Windows. Kadratis les montre pour le seul produit vulnérable : l'une d'elles peut donc apparaître pour une installation qu'elle ne touche pas. Marquez-la **Non concernée**.

La NVD et CVE.org se contredisent parfois sur une version. Kadratis compare alors ce que chacune dit de la branche de cette version, par exemple 13.2 pour la version 13.2.9 :

- **Une source montre que votre version a le correctif** : cette source décide, et la version est écartée. Par exemple, la NVD liste toutes les versions d'un produit, et CVE.org dit que la branche 13.2 est corrigée à partir de 13.2.9. Votre 13.2.9 est écartée. Une liste de versions isolées, ou un correctif publié pour une autre branche, ne suffit pas à écarter une version.
- **L'autre source donne aussi des limites pour cette branche, et y inclut toujours votre version** : la ligne reste, et sa colonne **Correspondance** indique **Sources en désaccord**. Elle compte comme les autres lignes. Comparez les deux lectures dans le [panneau latéral](#traiter-une-vulnerabilite), puis choisissez l'état.
- **Aucune source ne montre de correctif pour votre version** : une seule source qui la rapproche suffit à garder la ligne.
- **Anciennes vulnérabilités de Windows Server et de SQL Server** : jusqu'au début de 2021, Microsoft ne publiait pas le build qui corrige chaque vulnérabilité. Ses mises à jour sont cumulatives : Kadratis écarte la vulnérabilité quand le build installé atteint celui d'une mise à jour publiée au moins 12 mois plus tard, sauf pour les quelques-unes qui demandent un réglage ou une mise à jour à part. La même règle vaut quand seule la NVD nomme une version de Windows Server, sans build. Elle vaut aussi pour SQL Server 2016 à 2022. Ce qui reste douteux demeure **À confirmer** : ces exceptions, et les vulnérabilités de 2012 et 2012 R2 publiées avant octobre 2016, date à laquelle leurs mises à jour sont devenues cumulatives.

Les correctifs annoncés par les éditeurs ajoutent des lignes ou les précisent. À eux seuls, ils ne retirent pas une ligne que la NVD ou CVE.org garde : quand l'éditeur dit que votre version a le correctif et qu'une autre source l'inclut toujours, la ligne reste, et sa colonne **Correspondance** indique « À confirmer : les sources divergent ».

Un éditeur peut n'annoncer aucun correctif pour la branche de votre version, seulement pour des branches plus récentes. Votre version est alors plus ancienne que le premier correctif, ou entre deux correctifs. Quand aucune autre source ne tranche, la ligne indique « À confirmer : version non comparable », et le panneau latéral nomme la première version corrigée au-dessus de la vôtre.

La colonne **Source** de la liste indique les sources qui l'ont rapprochée. Quand la NVD n'a pas encore noté une vulnérabilité, Kadratis affiche le score et la sévérité de la fiche de l'éditeur. Une vulnérabilité rejetée par CVE.org ou par la NVD ne rapproche plus.

Les changements comptent tout de suite. Quand vous ajoutez une technologie ou un identifiant CPE produit, Kadratis cherche aussitôt ce produit dans la NVD ; la section **Vulnérabilités** de la technologie indique « Recherche des vulnérabilités en cours… » jusqu'à la fin de la recherche. Quand la recherche n'a pas pu aboutir, ou quand rien n'a été recherché, la section dit pourquoi. Quand un nom CVE.org, une version, un serveur ou une application d'une technologie change, Kadratis rapproche à nouveau la technologie dès que le changement est enregistré. **Actualiser**, dans la section **Vulnérabilités** de la technologie, fait la même chose à la main.

### Paquets Linux { #linux-packages }

Une distribution corrige ses paquets sans changer le numéro de l'éditeur : `openssl 3.0.13-0ubuntu3.18` contient des correctifs qu'OpenSSL 3.0.13 n'a pas. Quand un [inventaire](inventory-import.md) liste les paquets d'un serveur, Kadratis compare chaque version aux avis de la distribution elle-même. Une vulnérabilité que le paquet installé corrige déjà ne compte pas. Un administrateur peut désactiver cette source sur la page [Flux externes](external-feeds.md#linux-packages) : les paquets ne sont alors plus examinés, et la fiche du serveur ou de l'application le dit.

- **Distributions lues** : Ubuntu 18.04 à 26.04 (versions à support long terme), Debian 11 à 13, Red Hat Enterprise Linux et AlmaLinux 8 à 10, SUSE Linux Enterprise Server (et SLES for SAP) 15 SP6 et SP7, Alpine Linux 3.18 à 3.25. Sur une autre distribution, les paquets ne sont pas examinés et la fiche du serveur ou de l'application le dit. Une distribution publie peu ou rien pour une version dont le support est terminé : un petit nombre de vulnérabilités n'y signifie pas que le serveur est sûr.
- **SUSE Linux Enterprise Server 16** : non examiné. Les avis publics que Kadratis lit (OSV.dev) n'ont pas toutes les mises à jour que SUSE publie pour cette version, et un serveur serait dit à jour par erreur. Sa fiche donne cette raison.
- **Ce que cela remplace** : sur un serveur dont les paquets sont examinés, ils prennent la place des vulnérabilités de son système d'exploitation et des technologies que la distribution a installées. Une vulnérabilité trouvée des deux façons compte une fois. Un serveur sans liste complète de paquets garde la comparaison décrite plus haut.
- **Noyau** : seul le noyau qui tourne est examiné, sans les plus anciens encore installés. Quand l'inventaire ne dit pas lequel tourne, le plus récent installé est examiné et ses vulnérabilités sont **à confirmer**. Quand le noyau n'est pas examiné, la fiche dit pourquoi. Par exemple, l'inventaire ne liste pas son paquet, ou ses avis restent à lire. La sévérité de ses vulnérabilités vient surtout de la NVD. Kadratis lit la NVD pour le noyau dès qu'un serveur a un noyau examiné. Après un premier inventaire, la sévérité arrive avec la lecture suivante, dans les 6 heures.
- **Noyaux plus récents d'Ubuntu** : Ubuntu remplace ses noyaux plus récents (HWE, AWS, Azure et autres) série par série, et cesse de corriger la précédente. Les vulnérabilités d'une série remplacée demandent alors la dernière série du même type : `7.0.0-56.56~24.04.1` pour un noyau `6.14` sur Ubuntu 24.04. Le noyau d'origine de la version d'Ubuntu (`6.8` sur 24.04) garde ses propres correctifs.
- **Redémarrage** : quand le noyau corrigé, ou un plus récent, est déjà installé et ne tourne pas encore, la ligne indique **Redémarrer**.
- **Ubuntu Pro** : certains correctifs sont publiés pour les seuls abonnés Ubuntu Pro. Ils sont comptés à part, avec la version qui les apporte.
- **SUSE LTSS** : une fois terminé le support général d'un service pack (décembre 2025 pour 15 SP6), SUSE ne le corrige plus que pour les abonnés Long Term Service Pack Support (LTSS). Ces correctifs sont comptés à part de la même façon. SLES for SAP les reçoit toujours : ils y comptent donc comme toute autre mise à jour.
- **SUSE service packs** : les modules d'un service pack sont lus ensemble. Un paquet resté d'un service pack plus ancien est comparé aux correctifs de ce service pack. Les outils clients de SUSE Manager et de SUSE Multi-Linux Manager, comme `venv-salt-minion`, sont lus pour tous les service packs. Ce qu'un correctif à chaud (live patch) corrige sur le noyau qui tourne ne compte plus.
- **Ce qui manque pour SUSE** : quelques correctifs arrivent dans des mises à jour qu'OSV.dev n'a pas. Un paquet à qui il ne manque que l'un d'eux, le plus souvent un paquet resté d'un service pack plus ancien, n'a pas de ligne. Lancez `zypper list-updates` sur le serveur pour être sûr qu'il ne manque rien. À l'inverse, SUSE cite parfois de nouveau une vulnérabilité dans une mise à jour ultérieure du même paquet. Kadratis demande alors la version la plus récente des deux, comme le font le plus souvent les listes de SUSE, même quand une mise à jour précédente l'avait déjà corrigée.
- **Sans correctif publié, ou pas encore évaluées** : les vulnérabilités connues pour lesquelles la distribution n'a publié aucun correctif sont un nombre sur la fiche du serveur. Il comprend celles que la distribution n'a pas encore évaluées. Il n'y a rien à installer pour elles. Red Hat, AlmaLinux, SUSE, Alpine et Debian 11 ne publient que les vulnérabilités qu'elles ont corrigées : ce nombre n'y est donc pas connu. Sur AlmaLinux, le nombre sous **Corrige** peut être un peu bas, car ses avis nomment moins de vulnérabilités que ceux de Red Hat. Les versions vers lesquelles aller sont justes. Pour Alpine, il manque aux avis que Kadratis lit 0,2 % à 0,6 % des correctifs que la distribution liste elle-même.
- **Non reconnus** : un paquet venu d'un autre dépôt, comme SUSE Package Hub ou openSUSE, ou construit sur place, n'est pas examiné. La fiche du serveur en donne le nombre et les noms. Sur SUSE, il en va de même d'un paquet plus ancien qu'un correctif que SUSE n'a publié que pour un produit que Kadratis ne lit pas, comme un paquet resté de SUSE Linux Enterprise Server 12.
- **À confirmer** : Kadratis ne tranche pas quand l'inventaire laisse un doute, par exemple quand Red Hat publie le logiciel en plusieurs modules, ou ne l'a corrigé que pour son support étendu. Survolez le nombre pour lire la raison. Quand aucune version à installer n'est connue non plus, la ligne indique **À confirmer** à la place de la version.

### Conteneurs { #containers }

Les conteneurs d'une application sont examinés de la même façon, à partir de la liste de leurs composants. Dans l'onglet **Vulnérabilités** de l'application, sous **Conteneurs**, **Ajouter un fichier CycloneDX** prend le fichier d'une ou de plusieurs images, au format CycloneDX (JSON). La plupart des analyseurs d'images l'écrivent, par exemple :

```bash
syft nginx:1.27-alpine -o cyclonedx-json=nginx.cdx.json
trivy image --format cyclonedx --output nginx.cdx.json nginx:1.27-alpine
```

- **Ce qui est examiné** : les paquets de la distribution Linux de l'image. Les autres composants (npm, PyPI, Maven et autres) ne le sont pas : leur nombre figure sur la ligne du conteneur. Une image sans la bibliothèque de base de sa distribution, comme celle qui ne contient qu'un seul programme, n'est pas examinée, et sa ligne le dit. Une image dont le fichier donne plus de 20 versions d'un même paquet ne l'est pas non plus : une image n'en contient jamais autant, et sa ligne compte les versions laissées de côté. La branche de développement d'Alpine (`edge`) n'est pas examinée non plus.
- **Deux fichiers d'une même image** : quand l'application a déjà un conteneur de la même image, quelle que soit son étiquette, Kadratis nomme celui que le fichier remplacerait, avec sa date. C'est celui qui a la même étiquette, ou celui dont l'étiquette commence de la même façon, comme `15` pour `15.10`. Vous choisissez **Remplacer** ou **Garder les deux**. Quand les étiquettes n'ont rien en commun, comme `15` et `16`, la réponse proposée est **Garder les deux**. Les vulnérabilités que la nouvelle image a corrigées quittent l'application dès que l'image est examinée.
- **Chaque jour** : Kadratis garde la liste des paquets et la compare aux nouveaux avis, sans autre fichier. Le fichier lui-même n'est pas conservé.
- **Où elles comptent** : sur l'application, une fois, même quand l'un de ses serveurs a la même vulnérabilité. Dans **À mettre à jour**, un paquet nomme les applications dont les conteneurs le portent.
- **Limites** : 20 Mo et 50 000 composants par fichier, 200 conteneurs par application. Les fichiers SPDX et le format XML sont refusés.

### Sources des paquets

La comparaison se fait sur votre serveur Kadratis : il télécharge ce que les distributions publient, et la liste de vos paquets n'est envoyée nulle part. Kadratis n'envoie aucun e-mail sur les vulnérabilités des paquets.

Sources : avis de sécurité d'Ubuntu, Canonical, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Suivi de sécurité de Debian et avis de sécurité de Red Hat, par [OSV.dev](https://osv.dev), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Errata d'AlmaLinux, licence MIT. Mises à jour de sécurité de SUSE, par OSV.dev, CC BY 4.0. Suivi de sécurité d'Alpine, par OSV.dev, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Kadratis garde, pour chaque paquet, les versions qui corrigent chaque vulnérabilité.

### Version exacte { #exact-version }

Un serveur ou une application peut porter la version exacte installée, par exemple 13.2.9 sur la version 13.2 (voir [Technologies](technologies.md#exact-version)). Kadratis compare alors ce numéro :

- **Vulnérabilités corrigées** : une vulnérabilité corrigée dans la 13.2.9 ne compte plus pour le serveur en 13.2.9. Elle compte toujours pour un serveur en 13.2.1, et pour un serveur en 13.2 sans version exacte.
- **La ligne** : elle reste tant qu'un serveur ou une application est concerné. Ses compteurs, ses filtres et son panneau latéral laissent les autres de côté. Quand plus aucun serveur ni aucune application n'est concerné, la ligne indique **Écartée** ou **Ne correspond plus**.
- **Cas incertains** : la NVD nomme parfois autrement les mises à jour d'une version, comme l'Update 3c d'ESXi 8.0. Quand aucune source ne montre de correctif pour votre numéro, la ligne reste et indique « À confirmer : version non comparable ».
- **Autres façons d'écrire un numéro** : un inventaire lit Python sous Windows comme `3.12.3150.0`, que Kadratis compare comme 3.12.3. Un build de Windows peut être saisi `20348.6019` : Kadratis le compare comme `10.0.20348.6019`.
- **Distributions Linux, IBM AIX, IBM i et Oracle Solaris** : une version exacte n'y change rien, car leurs éditeurs livrent des correctifs sans changer ce numéro.

### Numéro exact inconnu { #exact-number-unknown }

Une version comme 23.4 peut cacher plusieurs numéros exacts. Quand une vulnérabilité est corrigée dans la 23.4.88 et qu'un serveur indique seulement 23.4, le correctif y est peut-être déjà. La ligne indique alors **Numéro exact inconnu** dans la colonne **Correspondance**. Un point d'interrogation à côté de la version nomme les serveurs et les applications à vérifier.

- **Que faire** : renseignez le numéro exact sur le serveur ou l'application. Kadratis sait alors si la vulnérabilité le concerne encore.
- **D'ici là** : la ligne reste ouverte et comptée.
- **Sur les fiches** : un point d'interrogation à côté de la version dit combien de vulnérabilités sont peut-être déjà corrigées. Cliquez sur la version pour aller là où son numéro se saisit.
- **Dans À mettre à jour** : un point d'interrogation suit **Installée**. Cliquez sur la ligne, puis sur **Saisir le numéro** dans le panneau latéral.
- **Deux fiches de la même version avec des nombres différents** : souvent, l'une a son numéro exact et l'autre ne l'a pas.

Ce repère n'apparaît pas quand aucune version n'est renseignée, quand le correctif est dans une autre branche, ni pour les distributions Linux, IBM AIX, IBM i et Oracle Solaris.

## Alertes

Chaque technologie et chaque version est dans les alertes de vulnérabilité ou hors d'elles. Vous choisissez sur la technologie, dans sa table des versions : l'interrupteur **Inclure dans les alertes de vulnérabilité** règle la technologie, et la colonne **Alertes** porte un interrupteur par version. Voir [Alertes de vulnérabilité](technologies.md#alertes-de-vulnerabilite). Une version suit le réglage de sa technologie, sauf si elle a le sien. Un serveur ou une application qui n'indique aucune version suit la technologie. Un [utilitaire](utilities.md#alerts) a les mêmes interrupteurs sur sa fiche. Une application a un seul interrupteur, pour son [logiciel suivi](applications.md#tracked-software).

Trois sortes de logiciels sont hors des alertes par défaut :

- **Systèmes d'exploitation** : sans la version exacte d'un serveur, un système d'exploitation remonterait un très grand nombre de vulnérabilités. Les [serveurs dont la version exacte est connue](#known-servers) peuvent compter malgré tout. La liste CVE.org en ajoute beaucoup : les éditeurs de systèmes d'exploitation listent la version entière comme concernée.
- **Services cloud gérés par un fournisseur** : une technologie hébergée en cloud public ou en SaaS, ou une entrée du catalogue que le fournisseur fait tourner. Le fournisseur corrige un service en ligne, donc ses vulnérabilités ne vous demandent aucune action. Une technologie en cloud privé reste dans les alertes.
- **Utilitaires** : les vulnérabilités des outils courants sont nombreuses et rarement urgentes. Un administrateur peut inclure tous les utilitaires dans les [paramètres de la cartographie](it-ops-settings.md#vulnerabilities).

Vous pouvez les inclure de nouveau sur leur fiche. Pour suivre une seule version d'un système d'exploitation, par exemple celle de vos serveurs les plus exposés, désactivez d'abord l'interrupteur de la technologie, puis activez celui de cette version dans la colonne **Alertes**. Les autres versions restent hors des alertes.

Sur SUSE Linux Enterprise Server, basculer l'interrupteur d'une version de base bascule de la même façon les interrupteurs de ses service packs, et un service pack peut ensuite être changé seul.

Une version hors des alertes reste rapprochée des vulnérabilités. Elle reste dans la section **Vulnérabilités** de la technologie, et ses lignes restent sur cette page, avec le filtre **Alertes**. Tout le reste les écarte :

- Cette page ne montre par défaut que les lignes dans les alertes.
- Les e-mails n'annoncent que les lignes dans les alertes.
- Les colonnes **Vulnérabilités à traiter** des listes des technologies, des actifs et des applications ne comptent que les lignes dans les alertes, comme les fiches, les badges et la tuile du tableau de bord.

### Serveurs dont la version exacte est connue { #known-servers }

Par défaut, les vulnérabilités d'un système d'exploitation comptent et partent par e-mail pour les serveurs dont la version exacte est connue, et pour eux seuls :

- **Quels numéros** : la version exacte doit être assez complète pour dire quels correctifs sont installés, et pouvoir se comparer à ce que publient les sources. C'est le cas de Windows Server, avec quatre nombres : `10.0.17763.5329` donne la mise à jour installée, alors que `10.0.17763` est le même sur tous les Windows Server 2019. Les autres systèmes en demandent trois. Les distributions Linux, IBM AIX, IBM i et Oracle Solaris restent hors des alertes.
- **Aucun e-mail pour le passé** : quand un serveur entre dans les alertes, les vulnérabilités déjà trouvées sur lui apparaissent sur cette page et ne sont pas annoncées.
- **Votre choix passe d'abord** : un système d'exploitation ou une version que quelqu'un a exclu reste hors des alertes, avec ou sans version exacte. Celui que quelqu'un a inclus compte pour tous ses serveurs.

Le paramètre **Systèmes d'exploitation** étend cela à tous les serveurs, ou à aucun. Voir [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities).

## Ce que Kadratis compte { #what-kanap-counts }

Une vulnérabilité atteint un serveur ou une application par des liens directs uniquement, partout : sur cette page, dans les listes, sur les fiches, au tableau de bord et dans Kad.

- **Serveur** : la technologie et la version sont renseignées sur le serveur lui-même. Un serveur retiré n'est pas compté.
- **Cluster** : ce qui est renseigné sur le cluster lui-même, plus ce qui est renseigné sur ses membres en service. Un cluster compte les vulnérabilités de ses membres, dans sa colonne de liste, son badge et sa fiche. Filtrer cette page sur un cluster montre aussi les lignes de ses membres.
- **Application** : l'application déclare la technologie et la version, ou l'un de ses serveurs de déploiement les a renseignées sur lui-même. Une application affectée à un cluster compte le cluster et ses membres en service. Une technologie à la fois déclarée et hébergée compte une fois. Une application désactivée, ou dont la date de désactivation est passée, n'est pas comptée. Le [logiciel suivi](applications.md#tracked-software) de l'application compte aussi. Les utilitaires installés sur ses serveurs, et les logiciels que d'autres applications y suivent, ne comptent que sur le serveur.

Les comptes par serveur et par application, dans les listes, sur les fiches, au tableau de bord et dans Kad, suivent les mêmes règles :

- **Quelles vulnérabilités** : celles encore **À traiter** dont la technologie ou la version est dans les alertes. Chaque vulnérabilité compte une fois, même quand elle concerne plusieurs versions. Une vulnérabilité qui ne concerne pas la version exacte d'un serveur ou d'une application n'y compte pas.
- **Sévérité** : celle de la NVD, ou celle de l'éditeur (CVE.org) quand la NVD n'a pas encore évalué la vulnérabilité. **Grave** veut dire critique ou élevée. **Non évaluée** veut dire que ni l'une ni l'autre n'a donné de sévérité. C'est courant pour le noyau Linux, surtout pour les vulnérabilités récentes. Un filtre sur **Critique** ou **Élevée** les laisse de côté, et cocher **Non évaluée** les fait réapparaître.
- **Hors service** : un serveur retiré ou une application désactivée ne compte rien. Sa cellule reste vide.

Sur un serveur Linux dont les paquets sont examinés, les vulnérabilités de ses paquets comptent avec les autres, sur le serveur, ses clusters et ses applications (voir [Paquets Linux](#linux-packages)). Les paquets d'un [conteneur](#containers) comptent sur son application.

Une machine virtuelle ou un invité ne compte pas les vulnérabilités de son hôte. Une vulnérabilité de VMware ESXi ne compte que sur les hôtes ESXi. Compter par les hôtes mettrait une seule vulnérabilité d'un hyperviseur sur presque tous les serveurs et applications d'un parc virtualisé.

La portée par un autre actif reste visible, sans être comptée : dans le panneau latéral d'une vulnérabilité, sous **Par un autre actif**, et sur la fiche d'un actif, sous une ligne fermée **Plateforme sous-jacente (n)** de sa section **Vulnérabilités**. Cette ligne regroupe ce qui vient seulement d'un hôte, comme l'ESXi de l'hôte sur lequel tourne une machine virtuelle. Voir [Actifs](assets.md#asset-vulnerabilities).

## Les deux onglets { #tabs }

**À mettre à jour** dit par quoi commencer (voir [Que mettre à jour en premier](#to-update)). **Vulnérabilités** liste les vulnérabilités une par une (voir [La liste](#the-list)). La page s'ouvre sur **À mettre à jour**. Un lien qui porte des filtres, comme ceux des e-mails et des fiches, ouvre **Vulnérabilités**. Vos filtres vous suivent d'un onglet à l'autre.

### Non vérifiés { #not-verified }

Une ligne au-dessus de la grille compte ce que Kadratis n'a pas pu vérifier, par exemple « Non vérifiés : 14 logiciels · 12 serveurs · 5 équipements (7 vulnérabilités exploitées possibles) · 1 conteneur ». Survolez un nombre pour en lire les raisons. Cliquez dessus pour voir les noms. Chaque nom ouvre l'onglet **Vulnérabilités** de sa fiche (la page même pour un utilitaire), où vous la complétez. Celui d'un équipement ouvre son onglet **Exploitation**, où sa version se saisit. À côté d'un serveur Linux ou d'un conteneur, quelques mots disent pourquoi il n'a pas été examiné, par exemple « aucun inventaire importé » : survolez-les pour en lire le détail. La ligne suit les filtres sur les serveurs, les applications et les logiciels. Les fiches des actifs et des applications l'affichent aussi, et la tuile du tableau de bord donne les nombres. Quand Kadratis n'a pas pu lire ce qui n'est pas vérifié, la ligne indique « Non vérifiés : lecture impossible », et **Réessayer** relance la lecture.

| Raison | Que faire |
|---|---|
| **Logiciels sans identifiant** | Ouvrez la fiche : son onglet **Vulnérabilités** propose des [produits au nom proche](technologies.md#known-product). Vous pouvez aussi ajouter ses [identifiants](technologies.md#vulnerability-identifiers) |
| **Logiciels dont la recherche a échoué** | Rien dans un premier temps : Kadratis réessaie à la prochaine lecture. Si cela dure, voir [Flux externes](external-feeds.md#etat-des-lectures) |
| **Applications dont le logiciel suivi reste à choisir** | Le nom et l'éditeur de l'application disent de quel produit il s'agit, et personne ne l'a confirmé. Ouvrez l'application : son onglet **Vulnérabilités** propose le produit, et un clic le confirme (voir [Logiciel suivi](applications.md#tracked-software)) |
| **Serveurs sans système d'exploitation** | Renseignez le [système d'exploitation](assets.md#systeme-dexploitation) du serveur, à la main ou par un [inventaire](inventory-import.md). Seuls les serveurs physiques et les machines virtuelles en service sont comptés, hors clusters |
| **Serveurs Windows sans niveau de correctif** | Renseignez la [version exacte](#exact-version) avec ses quatre nombres, comme `10.0.20348.2000`, à la main ou par un [inventaire](inventory-import.md) |
| **Serveurs Linux dont les paquets ne sont pas examinés** | Importez un [inventaire](inventory-import.md) qui liste tous les paquets du serveur et nomme sa distribution. La raison, à côté du nom, dit ce qui manque : « aucun inventaire importé », « pas de liste de paquets dans l'inventaire » ou « liste de paquets incomplète ». Pour une distribution « non pris en charge », il n'y a rien à compléter (voir [Paquets Linux](#linux-packages)) |
| **Équipements sans version exacte** | Saisissez la [version exacte](#exact-version) de leur système, avec au moins trois nombres. Par exemple, le numéro complet d'un pare-feu dont la fiche indique seulement FortiOS 7.4 |
| **Conteneurs dont les paquets ne sont pas examinés** | La raison s'affiche à côté du nom. Ajoutez un nouveau [fichier CycloneDX](#containers) quand la liste des paquets est incomplète |

Les équipements de cette liste ont un système autre que Windows Server et les distributions Linux, qui ont leurs propres raisons. IBM AIX, IBM i, Oracle Solaris, FreeBSD et OpenBSD n'y figurent pas, car leur numéro de version ne dit pas quels correctifs sont installés. Les vulnérabilités de ces équipements restent hors des alertes tant que la version exacte n'est pas saisie : la ligne dit combien d'exploitées sont possibles. Quand plusieurs équipements ont le même système, un lien comme **Saisir les versions de FortiOS** ouvre la page où les saisir toutes. Ces équipements n'apparaissent qu'avec le réglage d'origine des systèmes d'exploitation (voir [Serveurs dont la version exacte est connue](#known-servers)). Un système que quelqu'un a sorti des alertes n'y figure pas.

Les applications développées en interne et les services gérés par un fournisseur n'y sont pas comptés. Les produits du catalogue sous le nom desquels rien n'est publié non plus, ni les applications sans logiciel suivi dont le nom laisse un doute sur le produit. Les vulnérabilités d'Active Directory, par exemple, sont publiées sous Windows Server.

## La liste { #the-list }

Les vulnérabilités des paquets Linux ne sont pas dans cette liste. Une ligne au-dessus de la grille donne le nombre total de CVE sous vos filtres, paquets compris, puis combien sont sur les seuls paquets Linux. Dans cette ligne, **Voir les mises à jour** les ouvre dans **À mettre à jour**, une ligne par paquet.

Quand vous cherchez une CVE que seuls des paquets Linux portent, la liste vide le dit, par exemple « CVE-2025-39682 concerne 5 paquets Linux. », et **Voir les 5 mises à jour** les ouvre. Quand vous cherchez un logiciel sans identifiant, la liste indique « Kadratis ne peut rien chercher pour ce logiciel. » et propose un lien pour l'identifier.

La liste utilise la grille standard : une ligne par technologie, version et vulnérabilité. Les vulnérabilités exploitées activement viennent en premier, puis les plus sévères. Une vulnérabilité qui concerne trois versions de SQL Server donne trois lignes, chacune avec son propre état. Elle s'ouvre sur les lignes **À traiter** qui sont dans les alertes : videz le filtre de la colonne **État** pour voir les autres états.

L'icône d'information à côté du titre de la page indique quand Kadratis a lu chaque source pour la dernière fois, une par ligne : la NVD, les éditeurs (CVE.org), les correctifs annoncés par les éditeurs (Kadratis), les catalogues d'exploitation (CISA KEV, EU KEV, EPSS et EUVD) et les distributions Linux de vos serveurs. La plupart des sources indiquent le jour et l'heure de la dernière lecture. Kadratis indique quand son fichier a été écrit, et EPSS le jour de ses scores. Une source désactivée n'y figure pas. Un avertissement s'affiche à côté de l'icône quand la dernière lecture d'une source a échoué, quand une source n'a jamais été lue, ou quand ses données sont trop anciennes : plus de 3 jours sans lecture, des scores EPSS qui n'ont pas été mis à jour depuis plus de 3 jours, plus de 14 jours pour une distribution Linux, ou un fichier Kadratis écrit depuis plus d'un jour. Avec plusieurs avertissements, leur nombre s'affiche et l'icône nomme chaque source. Le tableau de bord, les [Flux externes](external-feeds.md#etat-des-lectures) et Kad suivent la même règle. Un avertissement s'affiche aussi quand Kadratis n'a pas pu comparer les sources avec les logiciels ou les paquets Linux de votre espace de travail, par exemple « La dernière comparaison avec vos logiciels a échoué ». La page montre alors les résultats de la dernière comparaison réussie, et les e-mails en attente partent à la suivante. Le tableau de bord et Kad le signalent aussi. Quand l'état des sources ne peut pas être lu, la page indique **État des sources indisponible**.

**Alertes**, **Publiée**, **Applications** et **Exploitées seulement** sont au-dessus de la grille. **Alertes** choisit les lignes selon leur réglage d'alertes : **Incluses** (par défaut), **Exclues** ou **Toutes**. Sous **Toutes**, les lignes hors des alertes sont grisées. Quel que soit le choix, la page porte sur les logiciels reliés à vos serveurs et à vos applications. Quand aucune ligne n'est dans les alertes et que certaines sont exclues, la liste vide propose **Afficher les exclues**. **Publiée** garde les vulnérabilités selon leur date de publication : **Toutes** (par défaut), **Moins de 7 jours**, **Moins de 30 jours**, **Moins de 90 jours**, **Moins d'un an** ou **Plus d'un an**. La période se compte à partir d'aujourd'hui, donc un lien enregistré ou partagé continue de montrer les plus récentes. **Applications** garde ce qui fait tourner vos applications les plus importantes : celles du plus haut niveau de criticité métier, celles **Accessible depuis Internet**, ou les deux. Avec les deux cases cochées, une application qui est l'une ou l'autre est gardée. L'adresse porte `application_marks=critical,external_facing`. Le filtre agit aussi dans **À mettre à jour**, porte sur les applications que vous pouvez lire, et n'apparaît qu'aux personnes qui peuvent lire les applications. **Exploitées seulement** ne garde que les vulnérabilités listées comme exploitées activement. L'adresse porte `exploited=1`. **Réinitialiser les filtres** ramène la page à son état d'ouverture : les lignes **À traiter**, les vulnérabilités exploitées activement en premier, **Alertes** sur **Incluses**, **Publiée** sur toutes les dates, **Applications** sur **Toutes** et **Exploitées seulement** éteint. L'export et un changement d'état en masse suivent ces quatre paramètres.

**Colonnes** :

| Colonne | Ce qu'elle montre |
|---|---|
| **CVE** | L'identifiant de la vulnérabilité, par exemple `CVE-2024-1234` |
| **Sévérité** | **Critique**, **Élevée**, **Moyenne**, **Faible**, **Aucune** ou **Non évaluée**. Une icône d'alerte suit le nom quand la CISA ou l'Union européenne liste la vulnérabilité. Son infobulle nomme les catalogues, et l'usage par des rançongiciels quand la CISA l'enregistre. Une icône d'information signale un score publié par l'éditeur : la NVD n'a pas encore évalué la vulnérabilité |
| **Exploitée** | **Oui** ou **Non**. Masquée par défaut : l'icône de **Sévérité** montre le même fait |
| **Score** | Le score CVSS. Masquée par défaut |
| **EPSS (%)** | La probabilité d'exploitation dans les 30 jours qui viennent, en pourcentage dans la langue de votre écran. Par exemple, 15,3 %. Le panneau latéral ajoute le centile |
| **Résumé** | La description de la vulnérabilité. Masquée par défaut |
| **Logiciel** | Le logiciel concerné, avec sa référence. Le logiciel suivi d'une application s'affiche sous le nom de l'application, avec « +1 » quand une autre application le suit aussi |
| **Type** | **Technologie**, **Utilitaire** ou **Application**. Voir [Les trois types](utilities.md#three-types). Masquée par défaut |
| **Version** | Le numéro exact lu par l'inventaire ou saisi à la main, par exemple `2.4.52-1ubuntu4.6`. Quand il y en a plusieurs, la cellule affiche le premier et le nombre des autres, `2.4.52-1ubuntu4.6 + 1` : survolez-la pour les lire. La version de la fiche, comme `2.4`, ne s'affiche que là où aucun numéro exact n'est connu. Le filtre de la colonne liste les versions des fiches. **Non renseignée** quand un serveur ou une application utilise la technologie sans nommer sa version : la ligne est alors potentiellement concernée |
| **Corrigée en** | La version qui corrige la vulnérabilité. **À confirmer** quand les sources laissent un doute sur la ligne. **Non indiquée** quand aucune source ne nomme de correctif |
| **Éditeur** | L'éditeur du logiciel. Masquée par défaut |
| **Serveurs** | Le premier serveur en service qui a cette version renseignée sur lui-même, puis le nombre des autres. Survolez pour lire les noms. Les clusters et les serveurs qui tournent dans un autre ne sont pas comptés. Voir [Ce que Kadratis compte](#what-kanap-counts) |
| **Applications** | Les applications qui déclarent cette version, ou qui tournent sur un serveur qui l'a renseignée, les plus critiques d'abord. La criticité la plus haute s'affiche en orange, et un globe signale une application accessible depuis Internet. Celles que vous ne pouvez pas consulter sont comptées sans leur nom |
| **Source** | Les sources qui ont rapproché la ligne : **NVD**, **Éditeur** (la fiche que l'éditeur a publiée sur CVE.org), **Kadratis** (les correctifs annoncés par les éditeurs), ou plusieurs d'entre elles. Masquée par défaut |
| **État** | **À traiter**, **Traitée** ou **Non concernée** |
| **Note** | La note de la ligne. Masquée par défaut |
| **Publication** | La date de publication |
| **Correspondance** | Ce qui n'est pas certain sur la ligne : **Sources en désaccord**, **À confirmer** (version non comparable), **Potentielle** (aucune version renseignée) ou **Numéro exact inconnu** (voir [Numéro exact inconnu](#exact-number-unknown)). Sinon, la case est vide quand la version est dans l'intervalle publié. Une ligne qui ne correspond plus est grisée et indique **Écartée** quand une source l'a décidé, ou **Ne correspond plus** dans les autres cas, par exemple quand la version n'est plus en service. Tant qu'une source laisse un doute, un point d'interrogation à côté de la **Version** en donne la raison au survol. Survolez la valeur pour lire la raison complète, qui a décidé et quand. Le filtre de la colonne nomme chaque cas en entier, **Concernée** compris |

**Filtres** : chaque colonne a son propre filtre sous son en-tête. **Serveurs** et **Applications** listent les serveurs et les applications qu'une vulnérabilité atteint par liens directs : cherchez-en un par nom ou par référence et cochez-en un ou plusieurs. Plusieurs valeurs gardent les lignes de l'une d'elles, et un filtre dans les deux colonnes garde les lignes qui répondent aux deux. Le filtre **Applications** demande le droit de lire les applications. **Sévérité**, **Logiciel**, **Type**, **Version**, **Éditeur**, **Source**, **Correspondance**, **État** et **Exploitée** proposent des cases à cocher (**Version** propose aussi **Non renseignée**, **Exploitée** propose **Oui** et **Non**), **Score** un nombre, **EPSS (%)** un pourcentage minimal de 0 à 100, **Publication** une date, **CVE** et **Résumé** un texte. **Source** propose **NVD**, **Éditeur**, **Kadratis** et **NVD et éditeur** : une ligne que plusieurs sources ont rapprochée reste sous chacune d'elles, et **NVD et éditeur** ne garde que les lignes que ces deux-là ont rapprochées. Les lignes encore **À traiter** qui ne correspondent plus ne s'affichent que si vous cochez **Écartée** ou **Ne correspond plus** sous **Correspondance**. L'export et le changement d'état en masse le suivent, comme les autres filtres de colonne. La zone de recherche au-dessus de la grille porte sur l'identifiant CVE, le résumé et le nom ou la référence complète du logiciel. Elle trouve aussi un serveur ou un équipement par son nom, son nom d'hôte ou sa référence complète (`AST-10`), et une application par son nom ou sa référence complète. La page montre alors ce qui les concerne, dans les deux onglets et dans [Non vérifiés](#not-verified). Les applications que vous ne pouvez pas consulter ne sont pas cherchées.

**Tri** par **Exploitée**, **Sévérité**, **Score**, **EPSS (%)**, **Publication**, **CVE** ou **Logiciel**. **Choisir les colonnes** affiche ou masque des colonnes, et la grille retient votre choix. Si vous aviez déjà changé vos colonnes, elles restent telles quelles : ajoutez-y **Corrigée en**.

**Liens** : la page lit ses filtres dans son adresse, ce qui permet de partager une vue filtrée. Recharger la page ou revenir en arrière garde les filtres. `?view=updates` ouvre **À mettre à jour** et `?view=list` ouvre **Vulnérabilités**. `?unverified=software`, `servers`, `devices` ou `containers` ouvre les noms des [non vérifiés](#not-verified). `?technology=TEC-4` garde une technologie (`UTI-3` un utilitaire), `?kind=utility,application` un ou plusieurs types, `?version=none` les lignes sans version renseignée, `?state=all` tous les états, `?published=30d` les vulnérabilités publiées dans les 30 derniers jours (`7d`, `30d`, `90d`, `1y` ou `older1y`, comme le filtre **Publiée**), `?period=30` la même chose par le filtre de la colonne **Publiée**, `?alerts=excluded` ou `?alerts=all` les lignes hors des alertes, `?exploited=1` les vulnérabilités exploitées activement, `?match=ruled_out` les lignes écartées. Le bouton des e-mails utilise `digest` (voir [Notifications par e-mail](#notifications-par-e-mail)).

**Actif et application** : `?asset=AST-12` ouvre la page avec le filtre de la colonne **Serveurs** posé sur un actif, et `?application=APP-4` avec le filtre de la colonne **Applications** posé sur une application, par liens directs (voir [Ce que Kadratis compte](#what-kanap-counts)). Les listes des actifs et des applications et leurs fiches ouvrent la page ainsi. Videz le filtre de la colonne pour voir les autres lignes. Il faut pouvoir lire l'application pour filtrer dessus.

**Touchant le parc** : `?estate=1` garde les vulnérabilités des logiciels installés sur un actif en service ou utilisés par une application en service. Les liens vers les CVE critiques de la tuile **Vulnérabilités du parc** du tableau de bord ouvrent la page avec ce filtre. Une ligne au-dessus de la grille affiche **Touchant le parc · retirer**. **retirer** l'enlève.

**Réinitialiser les filtres** enlève aussi ces filtres, et celui d'un e-mail. L'export et le changement d'état en masse les suivent.

## Que mettre à jour en premier { #to-update }

Une seule mise à jour corrige souvent des centaines de vulnérabilités. **À mettre à jour** est un plan de travail : chaque ligne donne une version en place, ce qu'il y a à faire et qui est exposé. Commencez par la première ligne. Les lignes sont dans cet ordre :

1. Celles qui ont une vulnérabilité exploitée activement.
2. Celles qui concernent une application au plus haut niveau de criticité de votre espace.
3. Celles qui concernent une application accessible depuis Internet (**Exposition externe** sur sa fiche).
4. Celles qui ont le plus de vulnérabilités exploitées, puis de critiques ou élevées.
5. Celles dont la mise à jour corrige le plus, puis celles qui touchent le plus de serveurs.

Chaque règle départage les lignes que les précédentes laissent à égalité. Il n'y a pas de score. Une ligne sans correctif suit le même ordre. Seules les applications que vous pouvez consulter comptent : deux personnes peuvent donc voir un ordre différent.

Il y a une ligne par technologie, version et numéro exact installé. Deux serveurs en 13.2.1 et 13.2.4 donnent deux lignes. La vue compte les vulnérabilités **À traiter** qui sont dans les alertes, comme la liste à son ouverture. Le total sous la grille compte les lignes, par exemple « Total : 232 lignes ».

| Colonne | Ce qu'elle montre |
|---|---|
| **Logiciel ou paquet** | Le logiciel ou le [paquet](#packages-of-linux-servers) à mettre à jour. Le filtre de la colonne propose les deux |
| **Installée** | La version en place, avec son [numéro exact](#exact-version) quand il est renseigné, par exemple `13.2.1` ou `10.0.20348.2000 (2022)`. **Non renseignée** quand aucune version n'est indiquée |
| **À faire** | `13.2.9` : le numéro à installer, dans la même version. **Passer en 8.2.37** : un numéro d'une autre version. **Après 2.4.71** : les sources citent la 2.4.71 comme dernière version touchée, installez donc une version plus récente. **Mettre à jour le paquet** : le logiciel a été installé depuis un paquet, avec un numéro comme `1.24.0-2ubuntu7` (voir [Paquets Linux](#ce-quil-faut-garder-en-tete)). **Redémarrer** : le noyau corrigé est installé et ne tourne pas encore. Sinon, pourquoi il n'y a rien à installer, comme **Aucun correctif indiqué**. Le filtre propose **Mise à jour**, **Changement de version**, **Redémarrage** et **Aucun correctif** |
| **Exploitées**, **Critiques ou élevées** | « 5 sur 7 » : la mise à jour en corrige 5 sur les 7 à traiter. Un nombre seul : elle les corrige toutes |
| **Serveurs**, **Applications** | Comme dans [la liste](#the-list) |
| **Fin de support** | La fin de support de la version en place |
| **Corrige**, **À confirmer**, **Reste ouverte** | Voir [Corrigées, à confirmer, restent ouvertes](#closed-to-confirm-left-open). Masquées par défaut |

Une ligne au-dessus de la grille estime, avant toute installation, ce que changeraient les mises à jour, par exemple « 225 exploitées. Avec les mises à jour proposées : 184 ne seraient plus signalées · 8 resteraient sur une partie du parc · 33 resteraient à traiter ou à vérifier ». Elle suit vos filtres, et chaque vulnérabilité y compte une fois :

- **Ne seraient plus signalées** : sur toutes les lignes où elle est présente, la mise à jour affichée sous **À faire** la corrige, ou la version à installer n'est pas concernée.
- **Resteraient sur une partie du parc** : la mise à jour la corrige sur certaines lignes, et elle reste ouverte ou à confirmer sur d'autres.
- **Resteraient à traiter ou à vérifier** : aucune mise à jour affichée ne la corrige avec certitude. Celles à confirmer sur toutes leurs lignes sont ici, ainsi que celles que seule une version suivante corrigerait.

Cliquez sur l'un des deux derniers nombres pour ouvrir **Vulnérabilités** sur ce qu'il compte : seulement les lignes encore ouvertes ou à confirmer. Une ligne au-dessus de la liste nomme ce filtre, par exemple **Resteraient sur une partie du parc · retirer**, et **retirer** l'enlève. Le bouton de retour de votre navigateur ramène aux mises à jour.

Ces nombres laissent de côté ce qui est hors des alertes, comme les utilitaires et la plupart des systèmes d'exploitation par défaut. Quand des vulnérabilités exploitées s'y trouvent sans être ailleurs dans les alertes, une autre ligne en donne le nombre sous vos filtres, par exemple « Hors des alertes : 47 vulnérabilités exploitées ». Cliquez dessus pour les ouvrir dans **Vulnérabilités**, avec **Alertes** sur **Exclues** et **Exploitées seulement** activé. Quand ce nombre n'a pas pu être lu, la ligne indique « Hors des alertes : lecture impossible », et **Réessayer** relance la lecture.

La liste ne contient pas les vulnérabilités présentes sur les seuls paquets Linux. Une ligne en donne le nombre, par exemple « 33 CVE en tout, dont 12 sur les seuls paquets Linux », et **Les voir** les ouvre dans un panneau latéral. Chacune dit où elle reste, par exemple « Reste : openssl sur SRV-1 + 3 », ou ce qui est à confirmer.

### Paquets des serveurs Linux { #packages-of-linux-servers }

Une ligne peut aussi être un paquet, avec sa distribution : `openssl (Ubuntu 24.04)`, installé en `3.0.13-0ubuntu3.4`, à mettre à jour vers `3.0.13-0ubuntu3.18`. Elle regroupe tous les serveurs et conteneurs qui ont cette version. La version vers laquelle aller est celle que la distribution publie, et elle corrige toutes les vulnérabilités comptées sous **Corrige**. **Reste ouverte** contient les vulnérabilités corrigées pour les seuls abonnés Ubuntu Pro ou SUSE LTSS. Quand un paquet n'a pas d'autre correctif, la ligne indique **Corrigée par Ubuntu Pro seulement** ou **Corrigée par SUSE LTSS seulement**. Le panneau latéral nomme les paquets installés à partir de cette source. Voir [Paquets Linux](#linux-packages).

### Comment la version est choisie

Kadratis propose les versions que la NVD, les fiches des éditeurs ou les annonces des éditeurs indiquent comme corrigées. Certaines sources ne citent que la dernière version touchée. Pour une technologie du catalogue, Kadratis propose alors la dernière version publiée dans la même branche, telle que la donne endoflife.date. Quand il n'en connaît pas de plus récente, la ligne indique **Après** la version touchée, par exemple **Après 2.4.71** : vérifiez auprès de l'éditeur quelle version plus récente installer. Kadratis choisit sur toutes les vulnérabilités ouvertes de la ligne, même quand un filtre n'en montre qu'une partie :

- **D'abord dans la version installée** : le plus petit numéro qui corrige toutes les vulnérabilités pour lesquelles cette version a un correctif. Par exemple, de 13.2.1 à 13.2.9.
- **Sinon dans une version suivante** : quand les sources n'indiquent aucun correctif dans la version installée, Kadratis regarde les versions suivantes enregistrées sur la technologie et dont le support n'est pas terminé. Il prend celle qui corrige le plus de vulnérabilités, et la plus proche quand plusieurs en corrigent autant. Quand aucune d'elles n'a de correctif, il peut proposer une version suivante que les sources nomment et qui n'est pas enregistrée sur la technologie. Vérifiez que cette version est encore supportée.
- **Aucun correctif indiqué** : aucune des deux recherches n'a trouvé de version. Un correctif peut quand même exister : vérifiez auprès de l'éditeur.
- **Version non renseignée** : renseignez la version sur les serveurs et les applications pour obtenir une proposition.
- **Version à préciser** : la version enregistrée ne contient aucun numéro, par exemple « Cloud Premium ». Saisissez le numéro installé. Si l'éditeur héberge le logiciel, sortez-le des alertes.
- **Produit à préciser** : la technologie réunit vCenter Server et ESXi, dont les numéros de version ne se suivent pas. Reliez chaque serveur à la technologie de son produit.

Quand une mise à jour dans la version installée ne corrige pas tout, le panneau latéral dit ce qu'une version suivante apporterait, par exemple « 11.0 (11.0.23) en corrigerait 2 de plus ». La ligne au-dessus de la grille ne compte pas ces 2 vulnérabilités parmi celles qui ne seraient plus signalées.

### Corrigées, à confirmer, restent ouvertes { #closed-to-confirm-left-open }

- **Corrigées** : la nouvelle version contient le correctif, ou ne fait pas partie des versions concernées.
- **À confirmer** : les sources ne le disent pas clairement. Elles divergent, ou elles ne donnent aucune limite : une fiche qui déclare concernées toutes les versions d'un produit, sans la version qui corrige, reste ici. Ces vulnérabilités ne sont pas comptées comme corrigées. Consultez l'avis de l'éditeur. Quand seule l'annonce de l'éditeur nomme le correctif et qu'une autre source cite encore la nouvelle version, Kadratis propose cette version et laisse la vulnérabilité ici. Celles que corrigerait la mise à jour d'un logiciel installé depuis un paquet Linux sont ici aussi (voir [Paquets Linux](#ce-quil-faut-garder-en-tete)).
- **Restent ouvertes** : une source donne des limites, et la nouvelle version est encore dedans.

Sans version vers laquelle aller, **À confirmer** et **Reste ouverte** décrivent la version en place, et la colonne **Corrige** reste vide.

### Le panneau latéral et les filtres

Cliquez sur une ligne pour ouvrir son panneau latéral. Il dit combien de vulnérabilités la mise à jour corrige, par exemple « Corrige 5 vulnérabilités sur 7 », puis liste les serveurs, les applications et les vulnérabilités sous **Corrigées**, **À confirmer** et **Restent ouvertes** : les 200 premières de chaque groupe, les exploitées puis les plus sévères d'abord. Cliquez sur une CVE pour ouvrir son propre panneau.

Filtrez **Serveurs** sur un serveur pour voir les mises à jour dont il a besoin, ou **Sévérité** sur **Critique** pour voir les lignes qui ont des vulnérabilités critiques et ne compter que celles-ci. Un filtre sur les vulnérabilités (sévérité, exploitation, dates, texte, source) change les lignes montrées et leurs nombres. La version vers laquelle aller reste la même : une ligne peut donc ne corriger aucune des vulnérabilités montrées, quand sa mise à jour ne corrige que celles que le filtre masque. Une ligne au-dessus de la grille, **Filtré aussi par**, nomme les filtres qui n'ont pas de colonne dans cet onglet, et **retirer** les enlève. Les filtres **État** et **Alertes** ne s'appliquent pas ici. Vous changez un état dans la liste ou dans le panneau d'une CVE.

**Exporter** télécharge les lignes qui répondent aux filtres dans un fichier CSV ou Excel, dans le même ordre. Le fichier ajoute les vulnérabilités ouvertes de chaque ligne, la version suivante qui en corrigerait davantage, les noms des serveurs et des applications et, pour un paquet, la raison pour laquelle certaines vulnérabilités sont à confirmer.

Une fois un serveur mis à jour, renseignez sa nouvelle version exacte. Les vulnérabilités corrigées ne comptent plus pour ce serveur.

### Ce qu'il faut garder en tête

- **Vulnérabilités de la nouvelle version** : celles qui ne sont connues que dans la nouvelle version ne sont pas comptées. Une fois la mise à jour renseignée, la page les liste comme pour toute version.
- **Paquets Linux** : sur un serveur dont les paquets sont examinés, les lignes tiennent déjà compte des correctifs de la distribution (voir [Paquets Linux](#linux-packages)). Sur un autre serveur, un paquet Debian ou RPM peut déjà fournir le correctif sous le numéro propre à la distribution, comme `2.4.57-2+deb12u1`. Quand le numéro installé est celui d'un paquet, la ligne indique **Mettre à jour le paquet** : mettez-le d'abord à jour depuis son dépôt. L'infobulle et le panneau latéral donnent la version corrigée par l'éditeur, quand elle est connue. Les vulnérabilités qu'elle corrige sont comptées sous **À confirmer** : le dépôt de la distribution a peut-être déjà apporté le correctif, ou ne l'a pas encore. Le filtre de **À faire** range ces lignes sous **Mise à jour**. Le suivi de sécurité de la distribution dit si le correctif est déjà installé.
- **Logiciels en cours de recherche** : quand rien ne s'affiche et que des logiciels n'ont pas encore été entièrement recherchés, la vue vide dit combien. Tant qu'une recherche est en cours, la ligne du bas des deux onglets dit pour combien de logiciels, et si elle concerne les paquets Linux : jusqu'à la fin, la liste et son export sont incomplets.

## Changer l'état de plusieurs lignes

Avec `infrastructure:member`, cochez les lignes à changer. La case de l'en-tête sélectionne toutes les lignes du filtre, y compris celles qui ne sont pas encore chargées ; vous pouvez ensuite en décocher. Un bandeau au-dessus de la grille indique combien de lignes sont sélectionnées, et **Tout désélectionner** vide la sélection.

**Changer l'état (n)** demande alors :

- L'**État** à donner.
- Une **Note commune**, facultative. Sans note, chaque ligne garde la sienne.

Avant que vous confirmiez, la fenêtre indique combien de lignes le changement touche, sur combien de vulnérabilités. Une ligne trouvée après ce comptage reste telle quelle. Au-delà de 5 000 lignes, resserrez les filtres ou sélectionnez moins de lignes.

Par exemple, pour marquer toutes les versions non renseignées de PostgreSQL comme non concernées : filtrez **Logiciel** sur PostgreSQL et **Version** sur **Non renseignée**, cochez la case de l'en-tête, cliquez sur **Changer l'état**, choisissez **Non concernée** et écrivez la raison dans la note.

## Traiter une vulnérabilité

Cliquez sur une ligne pour ouvrir sa vulnérabilité dans un panneau latéral. Son en-tête reste visible, avec l'identifiant CVE, la sévérité, l'icône d'information quand le score vient de l'éditeur, et l'icône d'alerte quand la vulnérabilité est exploitée activement. **Fermer** (la croix) ou Échap ferme le panneau. Le panneau couvre toutes les technologies et versions que la vulnérabilité concerne. Vous voyez, dans cet ordre :

- **Logiciels et versions** : chaque version concernée, avec son **État** et une note. Le numéro exact prend la place de la version. Quand il y en a plusieurs, une ligne les liste, par exemple « Installé : 2.4.58 · 2.4.52 · 2.4 (numéro exact inconnu) ». Sous chaque version, les badges des sources qui l'ont rapprochée, et une ligne qui dit quelle source a décidé, depuis quand, et la version qui corrige la vulnérabilité quand la source la nomme. Par exemple : « Écartée par CVE.org le 27 déc. 26 : corrigée dans 13.2.9 ». **Pourquoi cette ligne** ouvre les critères de chaque source en clair, chaque ligne commençant par sa source, par exemple « NVD : Identifiant CPE a:apache:tomcat : versions antérieures à 9.0.99 » ou « CVE.org : Apache Software Foundation · Apache Tomcat : versions 9.0.0 à 9.0.98 concernées ». Quand deux sources divergent, la ligne sous la version les nomme toutes les deux. Pour un correctif annoncé par l'éditeur, **Pourquoi cette ligne** donne la version corrigée, par exemple « Kadratis : corrigée dans 13.2.9 », le lien **Annonce de l'éditeur** et le passage cité de cette page. Quand votre version est plus ancienne que le premier correctif, ce détail le dit : « Kadratis : corrigée à partir de 13.2.9. Votre version, 12.4.1, est plus ancienne. » Il est déjà ouvert quand les sources divergent, et montre la lecture de chacune. Quand un numéro exact manque, la version indique **Numéro exact inconnu** : survolez ce texte pour voir sur quels serveurs ou applications.
- La description, coupée à trois lignes (**Voir plus** affiche la suite), le vecteur CVSS et les liens de référence (avis de l'éditeur, correctifs).
- **Sources** : l'état de la vulnérabilité à la NVD (**analysée**, **en attente d'analyse**, **non analysée**, **rejetée** ou **pas encore rattachée à ce produit**), avec un lien vers sa fiche NVD. Quand Kadratis a lu la fiche de l'éditeur, une seconde ligne indique qui l'a publiée et quand, sa dernière mise à jour, et **Voir sur CVE.org**.
- **Exploitation**, quand un catalogue, un score EPSS ou un identifiant européen est connu. Voir [Exploitation](#exploitation).
- **Serveurs** : chaque serveur qui a une version concernée renseignée sur lui-même, avec la technologie et son numéro exact. Là où aucun numéro n'est connu, la version s'affiche, suivie de « (numéro exact inconnu) » quand ce numéro aiderait à trancher. Les serveurs atteints par un autre actif, comme une machine virtuelle sur un hôte ou un cluster par ses membres, sont masqués derrière un bouton, par exemple **Afficher aussi les 4 serveurs atteints par un autre actif**. Ils s'affichent sous leur propre titre, **Par un autre actif**, avec l'actif par lequel ils sont atteints. Ils ne sont pas comptés.
- **Applications** : chaque application qui utilise une version concernée, listée une fois par version ou numéro exact avec ses serveurs (trois au plus, puis « et 2 autres »). Une application qui déclare la technologie, ou qui tourne sur un serveur qui l'a renseignée, vient en premier. Les autres sont derrière le même genre de bouton et ne sont pas comptées.

Quand aucun serveur ou aucune application n'est directement concerné, le panneau le dit, et le bouton affiche toujours les autres.

Une version hors des alertes est grisée, avec ses serveurs et ses applications. Quand une partie seulement est dans les alertes, une ligne au-dessus de la liste dit combien, par exemple « 3 serveurs, dont 1 dans les alertes ».

Réglez l'état de chaque version :

| État | Signification |
|---|---|
| **À traiter** | Personne ne l'a encore examinée |
| **Traitée** | La version est corrigée, ou un contournement est en place |
| **Non concernée** | La vulnérabilité ne s'applique pas à votre installation |

Quand la version est sur des serveurs, une ligne sous l'état dit ce qu'il couvre, par exemple « Vaut pour les 2 serveurs en 13.2 ». La note dit comment, par exemple « corrigé le 12 mars, changement CHG-123 ». Elle s'enregistre quand vous quittez le champ. Le journal d'audit garde qui a changé un état, et quand. Vous pouvez aussi demander à [Kad](#demander-a-lassistant) de changer un état.

Kadratis change un état que vous avez choisi dans un seul cas. Une ligne **Traitée** revient **À traiter** quand une nouvelle version exacte devient concernée après votre décision : par exemple, vous avez passé tous les serveurs en 13.2.9, puis un serveur arrive en 13.2.1. Le panneau latéral dit quand et pour quelle version, l'historique garde le changement, les responsables IT reçoivent un e-mail sur cette version, et votre note reste. Quand un [import de l'inventaire](inventory-import.md) apporte cette version, la ligne revient **À traiter** sans e-mail. Une source qui change ses données sans concerner de nouvelle version, ou un serveur que vous aviez déjà et qui change de version, laisse la ligne telle quelle. Une ligne **Non concernée** ne bouge jamais.

Quand une version ne correspond plus (vous l'avez mise à jour, la technologie a été retirée, une source a changé ses données ou écarte la version), sa ligne ne compte plus nulle part :

- **Encore À traiter, jamais annoncée par e-mail ni annotée** : la ligne disparaît.
- **Encore À traiter, déjà annoncée par e-mail ou annotée** : la ligne reste, grisée, pour que vous puissiez savoir ce qu'elle est devenue. La liste l'affiche quand vous cochez **Écartée** ou **Ne correspond plus** dans le filtre de la colonne **Correspondance**. Le panneau latéral donne la raison.
- **Déjà examinée** : la ligne reste, grisée, avec son état.

Une ligne qui est restée revient telle quelle si la version correspond de nouveau.

## Exploitation { #exploitation }

Une vulnérabilité est **exploitée activement** quand le catalogue de la CISA (États-Unis) ou celui de l'Union européenne la liste, ou les deux. Une icône d'alerte se place à côté de la sévérité, dans la liste et dans le panneau latéral. Son infobulle nomme les catalogues qui listent la vulnérabilité. Quand la CISA enregistre un usage dans des campagnes de rançongiciels, l'infobulle le dit.

L'**EPSS** est la probabilité que la vulnérabilité soit exploitée dans les 30 jours qui viennent. [FIRST](https://www.first.org/epss) la calcule chaque jour. La colonne **EPSS (%)** l'affiche en pourcentage. Le panneau latéral ajoute le centile du jour quand FIRST en publie un, et le jour du score. Le panneau nomme la méthode : EPSS : FIRST.

Le panneau latéral montre aussi l'identifiant **EUVD** quand la correspondance européenne en a un, avec le lien **Voir sur la base européenne des vulnérabilités (ENISA)**. La base européenne des vulnérabilités de l'ENISA est le catalogue européen utilisé pour l'examen des vulnérabilités dans le cadre de NIS2. Le panneau nomme la source : ENISA, base européenne des vulnérabilités.

La liste s'ouvre sur les vulnérabilités exploitées activement, puis les plus sévères. **Exploitées seulement**, au-dessus de la grille, garde ces lignes (`?exploited=1`). **Réinitialiser les filtres** l'éteint. L'export et un changement d'état en masse le suivent.

L'e-mail aux responsables IT annonce une vulnérabilité exploitée quelle que soit sa sévérité, sur les versions dans les alertes, avec les mêmes règles que les autres : publiée dans les 30 derniers jours, sur un produit auquel la technologie était déjà comparée, encore à traiter. Une vulnérabilité déjà détectée qui rejoint ensuite un catalogue est annoncée une fois, comme désormais exploitée, si elle est dans les alertes.

## Export

**Exporter** télécharge les vulnérabilités qui répondent aux filtres dans un fichier CSV ou Excel, une ligne par ligne de la grille, dans son ordre. Le séparateur du fichier CSV et le nom de la feuille suivent la langue de votre écran. Les titres des colonnes et les valeurs fixes sont en anglais dans toutes les langues. Dans le fichier Excel, les scores, l'EPSS et les dates sont des valeurs qu'Excel sait trier et filtrer. Sa colonne **Match** donne `Version in range` (à l'écran, vide), `Exact number unknown` (**Numéro exact inconnu**), `To confirm: the sources disagree` (**Sources en désaccord**), `Version not comparable` (**À confirmer**), `Version unknown` (**Potentielle**), `Ruled out` (**Écartée**) ou `No longer matches` (**Ne correspond plus**). Sa colonne **State** donne `To review` (**À traiter**), `Handled` (**Traitée**) ou `Not affected` (**Non concernée**). La colonne **Source** donne `NVD`, `CVE.org` ou `Kadratis`, séparés par des virgules quand plusieurs sources ont rapproché la ligne. Les trois dernières colonnes sont `Type`, `Software of`, qui nomme les applications qui suivent le logiciel, et `Exact versions`, qui liste les numéros exacts en place. `not recorded elsewhere` termine cette liste quand des serveurs ou des applications n'en ont pas. Au-delà de 10 000 vulnérabilités, resserrez d'abord les filtres.

## Notifications par e-mail

Après chaque vérification, les responsables IT d'une technologie reçoivent un e-mail sur ses nouvelles vulnérabilités encore à traiter, sur les versions dans les alertes. L'e-mail comprend une vulnérabilité à partir de la sévérité choisie dans les [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities) (**Élevée** par défaut), ou connue comme exploitée quelle que soit sa sévérité :

- **Ce qui est annoncé** : une vulnérabilité publiée dans les 30 derniers jours sur un produit auquel la technologie était déjà comparée, même la première trouvée pour ce produit, quand elle atteint cette sévérité ou est listée comme exploitée, ou une vulnérabilité connue qui vient de monter à cette sévérité. La même règle vaut pour une vulnérabilité qui se met à correspondre à l'une de vos versions parce qu'une source a corrigé ses données ou que Kadratis la compare mieux. Pour une ligne que seuls les correctifs annoncés par les éditeurs apportent, les 30 jours courent depuis l'entrée du correctif dans le fichier, et la vulnérabilité doit avoir été publiée dans les 180 derniers jours. Celle connue comme exploitée est annoncée quel que soit son âge. Une vulnérabilité **Traitée** qui revient à traiter suit la même règle de sévérité, quel que soit son âge, pour la nouvelle version seulement. Une vulnérabilité à confirmer laissée de côté par les e-mails est annoncée quand une source la confirme.
- **Ce qui ne l'est pas** : ce que vous venez d'ajouter reste silencieux : une technologie, un identifiant CPE, un nom CVE.org, ou un serveur ou une application que vous reliez à une technologie. L'exception est une vulnérabilité **Traitée** qui revient à traiter, comme ci-dessus. Une technologie retirée puis remise en service, la première comparaison d'une technologie avec la liste CVE.org et la première lecture des correctifs annoncés par les éditeurs restent silencieuses aussi. Leurs résultats attendent sur cette page. Votre espace de travail peut aussi laisser de côté les vulnérabilités à confirmer, sauf celles connues comme exploitées.
- **Combien** : 25 lignes au plus, une par technologie et par vulnérabilité. Chaque CVE citée ouvre son détail. **Ouvrir les vulnérabilités** ouvre cette page sur toutes les vulnérabilités de l'e-mail, dans tous les états, y compris celles au-delà des 25 lignes. La mention **Annoncées par un e-mail · retirer** s'affiche alors au-dessus de la liste : **retirer** enlève ce filtre.
- **Combien de fois** : chaque personne entend parler d'une vulnérabilité sur une technologie une seule fois pour chaque version. Un serveur qui passe à une autre version encore concernée ne déclenche aucun envoi, pas plus qu'une version exacte que vous saisissez pour un serveur déjà annoncé. Une version qui devient concernée lors d'une vérification, par exemple parce qu'un premier correctif était incomplet, est annoncée. Une vulnérabilité laissée de côté lors de sa vérification n'est annoncée plus tard que si sa sévérité monte à celle choisie, si une source la confirme ou si elle devient connue comme exploitée. Une ligne écartée qui correspond de nouveau n'est annoncée une seconde fois que si un e-mail vous avait dit qu'elle était écartée. Si la vulnérabilité est entre-temps connue comme exploitée, un e-mail le dit. Quand une vulnérabilité qui vous a été annoncée est écartée, l'e-mail suivant le dit en une ligne.
- **Quand un e-mail n'a pas pu partir** : Kadratis le renvoie aux vérifications suivantes, pendant 7 jours. Il revérifie d'abord les droits et les paramètres de notification de la personne, et l'état des vulnérabilités : celles examinées depuis, ou sorties des alertes, sont laissées de côté. [Flux externes](external-feeds.md#etat-des-lectures) indique les e-mails en attente et la cause du dernier échec.

Les destinataires sont les responsables IT de la technologie dont le compte est actif et qui peuvent lire l'infrastructure. Pour le logiciel suivi d'une application, ce sont les responsables IT des applications en service qui le suivent. Quand une technologie ou une application n'a aucun responsable IT dont le compte est actif, l'e-mail va aux personnes choisies sous **Prévenir quand personne n'est responsable** dans les [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities), si elles peuvent lire l'infrastructure. La ligne indique alors « Sans responsable IT ». Personne n'est choisi au départ : personne n'est donc prévenu. Aucun e-mail ne part pour les utilitaires ni pour les paquets Linux. Chacun les reçoit une fois l'interrupteur **Notifications par e-mail** activé dans ses paramètres de notification (il est désactivé au départ), et peut couper ceux-ci seulement sous **Notifications des technologies**. Voir [Mon compte](my-account.md#notifications). Aucun e-mail ne part tant que l'envoi d'e-mails n'est pas configuré sur votre installation.

## Où les vulnérabilités apparaissent aussi

- **Liste des technologies** : la colonne **Vulnérabilités à traiter**, en orange quand certaines sont critiques ou élevées. Voir [Technologies](technologies.md#travailler-avec-la-liste).
- **Fiche technologie** : l'onglet **Vulnérabilités**. Voir [Technologies](technologies.md#vulnerabilities).
- **Fiche utilitaire** : la section **Vulnérabilités**. Voir [Utilitaires](utilities.md#record).
- **Listes des actifs et des applications** : la colonne **Vulnérabilités à traiter**. Voir [Actifs](assets.md#working-with-the-list) et [Applications](applications.md#working-with-the-list).
- **Fiches actif et application** : l'onglet **Vulnérabilités** et le badge des vulnérabilités graves dans l'en-tête. Voir [Actifs](assets.md#asset-vulnerabilities) et [Applications](applications.md#application-vulnerabilities).
- **Tableau de bord** : la tuile **Vulnérabilités du parc**. Voir [Mon tableau de bord](my-dashboard.md#vulnerabilities).
- **Kad** : l'assistant répond aux questions sur les vulnérabilités et change leur état. Voir [Demander à l'assistant](#demander-a-lassistant).

## Demander à l'assistant

[Kad](ai-assistant.md) lit les vulnérabilités avec les mêmes droits que cette page. Il compte les lignes et les CVE distinctes, comme la page, garde les technologies en usage dans le parc quand vous le demandez, et dit quand Kadratis a lu chaque source pour la dernière fois et lesquelles ont des données trop anciennes. Pour une technologie, il ne dit qu'il n'y a aucune vulnérabilité connue qu'après une recherche réussie, et donne sinon la raison. Il dit aussi où un numéro exact manque et quelles vulnérabilités il pourrait trancher, et compare deux fiches de la même version, CVE par CVE. Demandez par exemple : « Combien de vulnérabilités critiques sont à traiter sur PostgreSQL, par version ? » ou « Quelles CVE exploitées touchent APP-4 ? »

Kad répond aussi à partir de l'onglet **À mettre à jour**, avec les mêmes lignes dans le même ordre. Demandez par exemple : « Que faut-il mettre à jour en premier ? » ou « De quelles mises à jour AST-12 a-t-il besoin ? » Il donne la version vers laquelle aller, ce qu'elle corrige, ce qui reste à confirmer ou ouvert, et les serveurs et applications concernés.

Avec `infrastructure:member`, Kad change aussi l'état des lignes, et chaque changement arrive sous forme d'aperçu que vous approuvez :

- Nommez une CVE pour changer toutes ses lignes, ou ajoutez une technologie, ou une technologie et une version.
- Ou décrivez les lignes avec les filtres de la page, par exemple les lignes critiques d'une technologie.
- Donnez une note pour l'écrire sur chaque ligne. Sans note, chaque ligne garde la sienne.

Un changement porte sur 5 000 lignes au plus, comme **Changer l'état**. L'aperçu dit combien de lignes et de CVE changent, et combien sont hors des alertes. Quand des lignes qui ne correspondent plus repassent **À traiter**, il les compte : elles ne reviennent pas dans la liste. Quand vous ne nommez aucune version, Kad laisse telles quelles les lignes encore **À traiter** qui ne correspondent plus. **Acceptée** n'est pas un état : Kad propose **Traitée** avec une note comme « risque accepté », ou **Non concernée**, et attend votre choix. Demandez à Kad d'annuler un changement qu'il a fait dans la conversation. Il refuse quand une ligne a changé depuis.

Demandez par exemple : « Passe CVE-2024-3094 en non concernée sur TEC-3 version 5.6, le paquet n'est pas installé » ou « Passe les lignes critiques de PostgreSQL 14 en traitée avec la note "corrigé en mars" ».

Le nouveau rapprochement (**Actualiser**) reste dans la section **Vulnérabilités** de la technologie. Voir [Technologies](technologies.md#vulnerabilities).

## Conseils

- **Renseignez les identifiants CPE** : la plupart des technologies du catalogue les ont déjà, systèmes d'exploitation compris. Pour les autres, cherchez le produit dans le dictionnaire CPE du NIST.
- **Ajoutez les noms CVE.org** : ils apportent des vulnérabilités que la NVD n'a pas analysées. Beaucoup de technologies du catalogue les ont déjà.
- **Saisissez les versions** : un serveur ou une application sans version est potentiellement concerné par bien plus de vulnérabilités, ce qui masque l'exposition réelle.
- **Écrivez la note** : la personne qui lira la vulnérabilité ensuite voit ce qui a été fait.
