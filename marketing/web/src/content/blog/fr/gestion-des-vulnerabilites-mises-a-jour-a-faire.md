---
title: "Gestion des vulnérabilités : comment Kadratis vous aide"
description: "Chaque semaine apporte ses failles critiques. Kadratis les compare à ce qui est installé sur vos serveurs et vous donne la liste des mises à jour à faire, en commençant par les plus urgentes."
date: 2026-12-31
topic: compliance
features: [it-landscape]
author: Friedrich
authorRole: Fondateur, DSI
draft: true
translationKey: vulnerability-management
---

Jeudi matin, le flux annonce trente nouvelles failles critiques. Le RSSI demande lesquelles nous concernent. L'équipe infrastructure ouvre un tableur, cherche les produits, les versions, les serveurs, se connecte à droite et à gauche pour vérifier. Le lendemain, elle a une liste de failles. Il lui manque l'essentiel : quelles mises à jour faire, et par laquelle commencer.

C'est la réponse que donne la page Vulnérabilités de Kadratis.

## Le principe : comparer deux listes

D'un côté, ce qui est installé chez vous. De l'autre, les failles publiées dans le monde, avec les versions qui les corrigent. Kadratis rapproche les deux et garde ce qui vous concerne.

![Kadratis compare ce qui est installé chez vous à ce qui est publié, puis donne les mises à jour à faire, dans l'ordre.](/blog/vulnerabilities-principle-fr-2026-12-31.png)

1. **Votre inventaire dit ce qui est installé.** Kadratis lit les logiciels de vos serveurs et leurs numéros de version dans un fichier ou dans GLPI. Netbox peut compléter la description des serveurs. Kadratis n'installe aucun agent.
2. **Les sources publiques disent ce qui est vulnérable.** Elles recensent les failles, signalent celles qui sont déjà exploitées et annoncent les correctifs. Kadratis les relit toutes les 6 heures ou chaque jour, selon la source.
3. **Kadratis compare.** Une faille qui ne touche pas vos versions n'apparaît pas dans votre liste.
4. **Vous obtenez les mises à jour à faire**, avec les serveurs et les applications métier concernés.

Le travail de départ est donc l'inventaire. Ensuite, la comparaison se refait toute seule : une faille publiée cette nuit apparaît sur la page sans que personne ne la cherche.

## Prioriser les mises à jour

![L'onglet « À mettre à jour » : une ligne par version installée, avec la version à installer et ce qu'elle corrige.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

Une seule mise à jour corrige souvent des dizaines de failles. La page s'ouvre donc sur les mises à jour, pas sur les failles. Chaque ligne donne la version installée, ce qu'il faut faire, les serveurs et les applications concernés. Par exemple : Grafana 13.2.1, installer la 13.2.9.

Les lignes sont déjà dans l'ordre :

1. D'abord, les versions touchées par une faille **exploitée**, c'est-à-dire déjà utilisée dans des attaques selon la CISA, l'agence américaine de cybersécurité, ou l'Union européenne.
2. Puis celles qui touchent vos **applications les plus critiques**.
3. Puis celles qui touchent une application **accessible depuis Internet**.

À égalité, le nombre de failles graves et de serveurs concernés départage. Il n'y a pas de score à interpréter : vous pouvez expliquer l'ordre à votre équipe en trois phrases.

Quand aucun correctif n'est connu, la ligne le dit. Et quand Kadratis n'a pas pu vérifier un logiciel ou un serveur, il le compte à part, sous **Non vérifiés**, avec la raison. Une liste courte ne passe donc pas pour une bonne nouvelle quand il manque des informations.

## Le numéro exact fait la différence

Savoir qu'un serveur est en Grafana 13.2 ne suffit pas. En 13.2.1, il lui manque des correctifs ; en 13.2.9, il les a. C'est encore plus net avec Windows Server : sans le niveau de correctif, un Windows Server 2019 semble touché par toutes les failles publiées pour cette version, y compris celles que vos mises à jour ont déjà corrigées.

L'inventaire apporte ces numéros. Kadratis retire alors ce qui est déjà corrigé, serveur par serveur. Quand un numéro manque, la ligne indique **Numéro exact inconnu** et nomme les serveurs à vérifier.

## Les sources lues par Kadratis

Aucune base ne dit tout. Kadratis en lit plusieurs, et chacune apporte sa part :

- **Les failles et les versions touchées** : la NVD, la base des États-Unis, et CVE.org, où les éditeurs déclarent leurs failles.
- **Les failles déjà exploitées** : le catalogue de la CISA et celui de l'Union européenne.
- **Le risque d'exploitation** : l'EPSS, la probabilité qu'une faille soit exploitée dans les 30 jours, recalculée chaque jour.
- **La référence européenne** : l'EUVD, la base de l'ENISA, l'agence européenne de cybersécurité. Kadratis affiche le numéro européen de la faille et le lien vers sa fiche.
- **Les paquets Linux** : les avis de sécurité des distributions elles-mêmes.
- **Les versions disponibles** : endoflife.date, pour proposer la dernière version de la même branche quand les autres sources ne nomment pas celle qui corrige.

## Ce qu'ajoute la source Kadratis

La NVD et CVE.org disent bien qu'une faille existe. Elles ne disent pas toujours quelle version la corrige, ou le disent avec retard.

Un exemple récent. Le 22 décembre, une faille critique de Grafana est publiée, CVE-2026-142621 : elle peut permettre d'exécuter du code sur le serveur. Le 31 décembre, la NVD ne l'a pas encore analysée. La fiche de CVE.org cite cinq versions touchées, sans donner celle qui corrige. L'information existe pourtant : Grafana l'a écrite dans les [notes de version de la 13.2.9](https://github.com/grafana/grafana/releases/tag/v13.2.9), le jour même.

Personne n'a le temps de lire les notes de version de tous ses logiciels. Nous avons donc construit notre propre source, qui le fait :

- **Un robot lit les annonces des éditeurs** : notes de version et avis de sécurité de 35 produits, dont Grafana, Keycloak, NGINX, Node.js, Redis et une partie de la gamme Cisco.
- **Il note la version qui corrige chaque faille**, avec le passage de l'éditeur et le lien vers sa page. Vous pouvez vérifier.
- **Dans le doute, il ne publie rien.** Quand le texte est trop libre pour le robot, une IA le lit, et un programme contrôle sa réponse : la citation doit figurer mot pour mot sur la page de l'éditeur.

Reprenons l'exemple de Grafana, avec un serveur en 13.2.1. Avec la NVD et CVE.org seules, la faille n'apparaîtrait pas dans votre liste : la première ne l'a pas encore analysée, la seconde ne cite pas cette version. Avec la source Kadratis, elle y est, et la ligne vous dit d'installer la 13.2.9.

Cette source complète les autres, elle ne les remplace pas. Quand elle annonce un correctif qu'une autre source contredit, Kadratis garde la faille dans la liste et la marque « À confirmer ».

Le fichier est [public et signé](https://github.com/kanap-hq/kadratis-advisories). Chacun peut le réutiliser, même sans Kadratis. Kadratis le télécharge en entier et compare sur place : cette source ne reçoit rien sur vos logiciels.

## Linux et les conteneurs

![La fiche d'un serveur Linux : les paquets à mettre à jour, avec la version publiée par la distribution.](/screenshots/blog/vulnerabilities-linux-server-2026-12-31.png)

Sous Linux, le numéro de version de l'éditeur ne suffit pas. Une distribution corrige ses paquets sans changer ce numéro : `openssl 3.0.13-0ubuntu3.18` contient des correctifs que la version 3.0.13 d'OpenSSL n'a pas. Kadratis compare donc chaque paquet aux avis de la distribution elle-même : Ubuntu, Debian, Red Hat Enterprise Linux, AlmaLinux, SUSE Linux Enterprise Server 15 et Alpine Linux. La ligne donne la version du paquet à installer, ou **Redémarrer** quand le noyau corrigé est installé mais ne tourne pas encore.

Pour un conteneur, ajoutez à l'application la liste des composants de son image, un fichier CycloneDX que des outils comme Syft ou Trivy produisent en une commande. Kadratis garde la liste des paquets et la compare chaque jour aux nouveaux avis.

## De la faille à l'application métier

![La fiche d'une application critique : ses vulnérabilités, logiciel par logiciel.](/screenshots/blog/vulnerabilities-critical-application-2026-12-31.png)

La même faille n'a pas le même poids sur le portail client que sur un serveur de test. Kadratis connaît déjà vos applications, leur criticité, leurs responsables et les serveurs qui les hébergent. Chaque mise à jour affiche donc les applications qu'elle concerne, et la fiche de chaque application résume ses failles. Son responsable voit où elle en est sans ouvrir la page des vulnérabilités.

La criticité vient de la classification de vos applications, présentée dans l'article [Classer ses applications](/fr/blog/classer-ses-applications-nis2).

## Décider et tracer

Chaque faille porte un état : à traiter, traitée ou non concernée. Une note dit pourquoi, par exemple « corrigé le 12 mars, changement CHG-123 », et le journal d'audit garde qui a changé quoi, et quand. Le changement d'état se fait aussi en masse, et la liste s'exporte pour le comité sécurité ou l'auditeur.

Les responsables IT d'une technologie peuvent recevoir un e-mail pour ses nouvelles failles critiques, élevées ou exploitées. Chacun active ces e-mails dans ses paramètres de notification. Et Kad, l'agent IA de Kadratis, répond aux questions sur les vulnérabilités, dans la limite des droits de chacun.

## Ce que Kadratis ne fait pas

Kadratis lit un inventaire, il ne scanne pas votre réseau. Un scanner trouve ce que personne n'a déclaré ; Kadratis relie ce qui est connu à vos applications et à vos responsables. Les deux se complètent.

Quelques limites à connaître :

- Les postes de travail sont laissés de côté : la page porte sur les serveurs et les applications.
- Les paquets de Rocky Linux, d'Oracle Linux, d'Amazon Linux et de SUSE Linux Enterprise Server 16 ne sont pas examinés. La fiche du serveur l'indique.
- Dans un conteneur, les paquets de la distribution sont examinés, pas les bibliothèques npm, Maven ou Python.

## Par où commencer

1. **Importez votre inventaire**, depuis un fichier ou GLPI. L'écran d'import est présenté dans l'article [Kadratis 26.12.5](/fr/blog/kadratis-26-12-5).
2. **Ouvrez « À mettre à jour »** et commencez par la première ligne.
3. **Regardez les « Non vérifiés »** et complétez ce qui manque.
4. **Nommez les responsables IT** de vos technologies : ce sont eux qui peuvent recevoir les alertes.

Si vous hébergez Kadratis, activez d'abord les vulnérabilités dans **Administration > Installation > Flux externes**, comme l'explique le [guide de configuration](https://doc.kadratis.com/fr/on-premise/configuration/#optional-vulnerabilities). Le détail de chaque écran est dans la page [Vulnérabilités](https://doc.kadratis.com/fr/vulnerabilities/) du manuel.

Pour l'essayer, l'essai gratuit de 14 jours de notre version hébergée donne accès aux données d'exemple du groupe fictif Fromage & Co. Kadratis est entièrement open source : il s'installe aussi gratuitement sur vos propres serveurs.
