---
title: "Documenter ses interfaces, du flux métier au mappage des champs"
description: "Qui envoie quoi, à qui, par quel job et sur quels serveurs : comment décrire une interface dans Kadratis, choisir entre une fiche et plusieurs, et facilement déterminer les impacts d'une panne ou d'un changement."
date: 2026-12-24
topic: mapping
features: [it-landscape]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: documenting-interfaces
---

Le job qui diffuse les tarifs a échoué cette nuit. Quelles applications sont impactées ? L'ordonnanceur affiche le job en erreur, mais sans nous donner d'impact non plus. Le schéma d'architecture montre les applications, mais pas les jobs. Reste le tableau des flux, mais est-il à jour ?

La même recherche recommence quand le format d'un export change, quand un middleware est remplacé ou quand une filiale quitte le groupe.

Kadratis réunit ces informations dans la fiche de l'interface. Suivons un exemple : les tarifs partent de SAP vers la boutique en ligne et le CRM par un middleware, et vers l'entrepôt de données en direct.

## Un niveau ou deux, selon votre organisation

Une interface se décrit à deux niveaux, et le second est facultatif.

**Les flux seuls** suffisent à une structure simple : qui envoie quoi, à qui, par quel middleware. À ce niveau, la carte dessine déjà tous vos échanges, et vous pouvez documenter le mappage des champs.

**Les flux et les instances** conviennent à un groupe où chaque société ou chaque site a ses propres déploiements. Le flux reste commun, et chaque instance colle au terrain : ses déploiements, ses jobs, les serveurs qui les exécutent et les connexions réseau.

Vous choisissez interface par interface. Une interface décrite par ses seuls flux peut recevoir des instances plus tard, sans rien refaire.

## Le flux : qui envoie quoi, à qui

![L'onglet Flux de l'interface « Tarifs » (Prices) : SAP en entrée, trois sorties, deux via le middleware et une en direct.](/screenshots/blog/interface-flow-2026-12-24.png)

**Un seul dessin pour tout l'échange.** L'onglet **Flux** montre SAP en entrée et trois sorties. Cliquez sur **+** à côté d'**Entrées** ou de **Sorties** pour en ajouter une. Survolez une sortie pour repérer les entrées qui l'alimentent, utile quand plusieurs sources se croisent dans le middleware.

**Direct et middleware dans la même interface.** L'entrepôt de données peut passer un jour par le middleware : ouvrez cette destination, changez son trajet, et les deux autres restent en place.

**Les conséquences s'affichent avant la confirmation.** Quand un changement de trajet supprime des configurations et leurs jobs, ou touche des règles de mappage, un aperçu les liste, avec les connexions réseau qui n'auront plus d'interface.

## Les instances : où l'interface fonctionne

![L'onglet Instances : deux instances de production, une par boutique, avec leurs déploiements.](/screenshots/blog/interface-instances-2026-12-24.png)

Le flux dit ce qui est échangé, au niveau fonctionnel. Une instance dit comment cela fonctionne, techniquement parlant : dans quel environnement, quel déploiement, quels jobs, quelles adresses. Chaque instance a son propre dessin.

**Un environnement peut avoir plusieurs instances.** Ce sera typiquement le cas quand une même interface est techniquement déployée sur plusieurs sociétés du groupe. Par exemple, lorsqu'une entreprise a deux boutiques en ligne indépendantes. Si un même job les alimente ensemble, une instance avec deux destinations suffit. Si chaque boutique a ses propres jobs, lancés séparément, créez une instance d'interface par boutique.

**Ce qui manque se voit.** **À compléter** signale une partie de l'échange qui n'est pas encore décrite dans l'instance. Si la QA n'alimente pas l'entrepôt de données, **Exclure de cette instance** le dit clairement. Un avertissement orange signale un déploiement hors de l'environnement attendu, par exemple une QA qui lit la production.

## Les jobs et le réseau

![La fenêtre du job SAP_PRICES : les deux interfaces qui l'utilisent, son lieu d'exécution et ses réglages.](/screenshots/blog/interface-job-2026-12-24.png)

**Les jobs ont leur place.** Saisissez le **Nom du job** et, dans **Exécuté sur**, l'application ou le serveur qui l'exécute : le middleware, votre ordonnanceur, un serveur avec une tâche planifiée. Plusieurs jobs peuvent s'enchaîner, dans l'ordre affiché.

**Chaque job a sa fenêtre**, qui s'ouvre par la flèche au bout de son nom. Elle réunit ses réglages techniques : rôle, déclenchement, format, authentification, adresses, URL de supervision. Vous y liez aussi les messages qu'il traite.

Revenons au job en erreur : tapez son nom dans la recherche de la liste des interfaces. L'interface « Tarifs » s'affiche. Dans **Instances**, le dessin montre où ce job intervient et quelles applications il alimente.

**Du flux au réseau.** Rattachez chaque échange à sa connexion réseau : Kadratis propose d'abord celles des serveurs concernés. Un lien brisé orange signale un échange actif sans connexion. Dans l'autre sens, la fiche d'une connexion liste les interfaces qui l'utilisent : consultez-la avant de fermer un port. Cela permet de rapprocher les flux fonctionnels des flux techniques et fait le lien dans les analyses d'impact.

## Le mappage des champs, message par message

![L'onglet Mappage des données : le message « Price list », ses groupes En-tête et Ligne, et leurs règles.](/screenshots/blog/interface-mapping-2026-12-24.png)

Un message représente un type d'échange : une commande, un prix, un ordre de fabrication... Il a ses propres règles, et il peut servir plusieurs destinations.

**Une règle se lit de gauche à droite**, du champ source au champ cible en passant par l'opération. Elle peut lire plusieurs champs, porter une condition, se limiter à certains environnements et garder des exemples de valeurs. La recherche retrouve un champ dans tous les groupes : `devise` montre celle de l'en-tête et celle de chaque ligne.

L'ensemble des règles permettent de documenter précisément les structures de données qui passent par vos interfaces et les règles de mapping qui s'y appliquent.

**Du flux au mappage en un clic.** Dans **Flux**, une icône signale les échanges qui portent des messages. Cliquez dessus pour ouvrir leur mappage.

## Une interface ou plusieurs ?

La question se pose dès le deuxième destinataire. Les responsables, la criticité et le cycle de vie se règlent pour l'interface entière : c'est le premier critère.

| Votre situation | Dans Kadratis |
| --- | --- |
| Les mêmes données, sur plusieurs sites ou pour plusieurs sociétés | Une interface, une instance par site |
| Les deux mêmes applications, avec des données différentes selon la société | Une interface par société, restreinte à cette société |
| Plusieurs destinataires, avec les mêmes responsables et la même criticité | Une interface, plusieurs destinations |
| Plusieurs destinataires, chacun avec ses responsables, sa criticité ou son calendrier | Une interface par destinataire |

**Un même job peut servir plusieurs interfaces.** Si une seule extraction de SAP alimente dix interfaces, décrivez son job une fois. Dans les autres interfaces, tapez son nom dans **Nom du job** et choisissez-le dans la liste : il arrive avec ses réglages. Une modification faite dans la fenêtre du job vaut pour toutes les interfaces nommées sous son titre. Si vous changez son nom depuis un flux, seule l'interface ouverte reçoit son propre job.

## Avant un changement : quels sont les impacts ?

![La carte des interfaces en vue Flux : le trajet complet de l'interface « Tarifs » ressort, avec ses messages et ses jobs dans le panneau.](/screenshots/blog/interface-map-flows-2026-12-24.png)

**La carte suit les deux niveaux.** La vue **Flux** montre tous les échanges décrits, même sans instance. La vue **Instances** montre les déploiements réellement utilisés. Cliquez sur un lien : tout le trajet de l'interface ressort, avec ses messages et ses jobs.

- **Le format d'une extraction change.** Cherchez le nom de son job dans la liste des interfaces : toutes celles qui l'utilisent s'affichent.
- **Un middleware doit être remplacé.** Dans la liste des interfaces, filtrez la colonne **Middleware** sur cette application : il reste tout ce qui passe par elle. **Exporter** en fait un fichier de travail.
- **Des tests utilisent-ils la production ?** Choisissez **QA** dans **Environnement** et **Au moins un en Prod** dans **Déploiements**, sur la liste ou dans la vue **Instances** de la carte.
- **Une filiale quitte le groupe.** Filtrez la carte des interfaces sur cette société : il reste les échanges qui la servent, et les applications qu'ils relient.

**Ou posez la question à Kad.** « Quelle interface lance le job Commandes de nuit ? », « Quelles règles d'INT-12 ont une condition ? » Kad, l'agent IA, lit les instances, les jobs et les règles de mappage avec vos droits. Il peut aussi préparer une instance, un changement de trajet ou la modification d'un job, que vous approuvez avant l'enregistrement. Les adresses techniques et l'URL de supervision ne lui sont pas transmises.

## Par où commencer

1. Exportez deux ou trois interfaces depuis la liste : le fichier obtenu, en CSV ou en Excel, sert de modèle. Complétez-le avec votre tableau des flux, puis importez-le. Kadratis présente un rapport avant le chargement. Un fichier peut contenir jusqu'à 100 interfaces.
2. Commencez par les flux : la carte les montre aussitôt. Si vous avez besoin du second niveau, décrivez ensuite les instances de production de vos interfaces les plus critiques : déploiements, jobs, connexions réseau. La QA et le mappage peuvent suivre.
3. Cherchez le nom d'un job que vous connaissez, et vérifiez que la réponse est correcte.

Le détail de chaque écran est dans les pages [Interfaces](https://doc.kadratis.com/fr/interfaces/) et [Carte des interfaces](https://doc.kadratis.com/fr/interface-map/) du manuel. Les autres nouveautés de la version sont dans l'[article de la 26.12.4](/fr/blog/kadratis-26-12-4). Kadratis est open source et s'essaie gratuitement, [en ligne](/fr/trial/start) ou sur vos serveurs.
