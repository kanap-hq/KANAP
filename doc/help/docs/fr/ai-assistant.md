# Kad

Kad est l'assistant conversationnel intégré de Kadratis. Il est connecté aux mêmes données que celles que vous manipulez déjà (applications, actifs, technologies, incidents, projets, demandes, tâches, contrats, documents de la base de connaissances et référentiel), afin que vous puissiez poser des questions en langage naturel au lieu de naviguer entre plusieurs écrans pour trouver une réponse.

Kad ne remplace pas le reste de l'application. C'est un moyen plus rapide de synthétiser le contexte, de localiser des enregistrements, de rédiger du texte ou de préparer des modifications. Les opérations sensibles sont toujours présentées sous forme d'aperçus que vous devez approuver avant que quoi que ce soit ne soit écrit dans Kadratis.

!!! note "Kad ou les Agents IA"
    Kad est l'assistant interactif que **vous** pilotez : vous demandez, il répond et vous approuvez une modification à la fois. Les **Agents IA** sont différents : ce sont des assistants autonomes qui surveillent votre centre de services et proposent ou traitent eux-mêmes le travail sur les tickets, dans les limites d'approbation que vous définissez. Voir [Agents IA : vue d'ensemble](agents-overview.md).

## Où le trouver

- Module : **Kad** (barre de navigation supérieure)
- Route : `/ai`
- Autorisation : `ai_chat:reader` permet d'ouvrir l'espace de chat et de démarrer des conversations
- Indicateur de fonctionnalité : nécessite que l'interface de chat soit activée sur votre instance. Si elle est désactivée, l'espace de travail affiche un avis à la place de l'interface de chat.

L'espace de travail est également accessible aux administrateurs disposant de `ai_chat:admin`, qui peuvent voir et modérer tout ce que font les utilisateurs standard.

### Avant l'acceptation du modèle inclus { #included-model-acceptance }

Sur le service hébergé, Kad peut fonctionner avec le modèle inclus de Kadratis. Avant cela, un administrateur accepte le fournisseur et le lieu où il traite les données. Les nouveaux espaces de travail en essai commencent dans cet état, avec Kad désactivé.

D'ici là, la page de Kad s'ouvre normalement avec ses suggestions. Une case prend la place du champ de message : *J'accepte que mes questions et les données qu'elles concernent soient traitées par {fournisseur} ({lieu}) pour les réponses de Kad. Elles ne servent pas à entraîner ses modèles.*, suivie de *Autre modèle ou désactivation : Administration › Kad*.

- Un administrateur des paramètres de Kad coche la case. Cela active Kad et enregistre l'acceptation, avec son auteur et sa date. Le champ de message apparaît alors.
- Les autres personnes lisent *Kad attend qu'un administrateur l'active.*

Les administrateurs peuvent aussi accepter depuis la page [Paramètres Kad](ai-settings.md#confirmer-le-modele-inclus-kanap). Les organisations qui utilisent leur propre modèle ne voient jamais cette case.

!!! note "Chat désactivé"
    Lorsqu'un administrateur désactive le chat dans **Administration › Kad**, une personne autorisée à utiliser le chat ouvre toujours cette page, et l'entrée Kad reste dans la navigation supérieure. La page indique *Kad est désactivé pour cet espace de travail.* Un administrateur de l'assistant voit aussi *Activez-le dans Administration › Kad*, qui ouvre les paramètres de Kad. Les autres personnes voient *Demandez à un administrateur de l'activer.* Une personne sans le droit de chat voit la page d'accès refusé. Tant que le modèle inclus attend son acceptation, la page affiche à la place la case d'acceptation, même avec le chat désactivé : voir [Avant l'acceptation du modèle inclus](#included-model-acceptance).

## Démarrer une conversation

Lorsque vous ouvrez Kad pour la première fois, vous arrivez sur un écran d'accueil comportant :

- Une courte accroche (« Kad est prêt ») et une description de ce que vous pouvez demander
- Une section **Pour démarrer** avec des exemples de requêtes sur lesquels cliquer pour les envoyer
- Le composeur en bas, prêt à recevoir votre premier message

Cliquez sur une suggestion pour l'envoyer directement ou, pour les requêtes contenant un espace réservé `@`, l'insérer dans le composeur afin de la compléter.

Quand un parcours a été choisi pour l'espace de travail à sa première ouverture, pendant l'essai, les suggestions commencent par ses deux questions, parmi celles que vous pouvez lire, puis viennent les suggestions habituelles, cinq au plus :

| Parcours | Questions |
|---|---|
| Budget IT | *Quelles sont les principales opportunités d'économies dans les OPEX IT ?*, *Quelles lignes n'ont pas de responsable ?* |
| Cartographie du SI | *Quelles technologies arrivent en fin de support dans les six mois ?*, *Quelles applications critiques n'ont pas de plan de reprise ?* |
| Portefeuille | *Quels projets dépassent leur budget ?*, *Quelles demandes attendent un arbitrage ?* |

Saisissez un message et appuyez sur **Entrée** pour l'envoyer. **Maj+Entrée** insère un retour à la ligne. Le bouton d'envoi est désactivé lorsqu'il n'y a rien à envoyer et se transforme en bouton rouge **Arrêter** pendant que Kad répond.

## La liste des conversations

La barre latérale de gauche répertorie vos conversations passées. Utilisez l'icône de menu en haut à gauche de la zone de chat pour la réduire ou la développer.

La liste contient :

- Un bouton **Nouvelle conversation** en haut
- Un champ de recherche qui apparaît dès que vous avez au moins une conversation
- Les conversations regroupées par date : **Aujourd'hui**, **Hier**, **7 derniers jours**, **Plus ancien**

Chaque ligne affiche le titre de la conversation (ou **Sans titre** si aucun n'a encore été défini). Survolez une ligne ou placez-y le focus pour faire apparaître :

- Une icône crayon : **Renommer** la conversation. Double-cliquez sur le titre pour faire de même.
- Une icône corbeille : **Supprimer** la conversation. La conversation et ses messages sont supprimés. Cette action est irréversible. Si vous supprimez la conversation actuellement ouverte, Kad bascule vers un nouveau chat vide.

La recherche filtre la liste par titre au fur et à mesure de votre saisie. Le renommage et la suppression sont enregistrés immédiatement.

## Rédiger un message

Le composeur est le point de contrôle principal de l'espace de travail. Il prend en charge :

- Le texte multiligne jusqu'à 10 lignes visibles avant défilement
- Les pièces jointes : images (PNG, JPG, GIF, WEBP) et tableurs (.xlsx, CSV)
- Les mentions `@` d'enregistrements Kadratis
- Un rappel de raccourci clavier (« Entrée pour envoyer · Maj+Entrée retour à la ligne »)

### Joindre des images et des tableurs

Vous pouvez joindre des images (PNG, JPG, GIF, WEBP) et des tableurs : classeurs Excel (.xlsx) et fichiers CSV. Il y a trois manières de les ajouter :

- Cliquez sur l'icône trombone (**Joindre un fichier**) et sélectionnez des fichiers sur votre ordinateur
- Glissez-déposez des fichiers sur le composeur (une superposition indicative confirme la zone de dépôt)
- Collez un fichier directement depuis le presse-papiers

Chaque image en attente apparaît sous forme de miniature au-dessus du texte. Chaque tableur en attente apparaît sous forme de petite vignette avec son nom et sa taille. Cliquez sur le petit **X** pour en retirer un. Un message contient au plus 8 pièces jointes, images et tableurs confondus. Une fois cette limite atteinte, le trombone est désactivé jusqu'à ce que vous retiriez ou envoyiez les pièces jointes en cours.

Les images sont importées avec votre message afin que Kad puisse les décrire, les comparer ou en extraire des détails.

Kadratis lit un tableur au moment où vous envoyez le message :

- Un fichier peut contenir jusqu'à 5 Mo et 20 000 lignes. Seule la première feuille d'un classeur est lue.
- Un fichier illisible (endommagé, vide, ancien format .xls, trop volumineux) est refusé immédiatement, avec la raison. Le message n'est pas envoyé.
- Kad reçoit un résumé du fichier : les en-têtes de colonnes, le type de chaque colonne (texte, nombre ou date), les dix premières lignes avec leur numéro de ligne dans votre fichier, et le nombre de lignes. Pour un fichier plus long, il reçoit aussi les valeurs qui se répètent dans les colonnes de texte, comme des fournisseurs ou des catégories, dans une certaine limite. Il peut décrire le fichier, dire ce que contient chaque colonne et repérer des problèmes dans les premières lignes. Il ne voit pas les autres cellules des lignes au-delà des dix premières.
- Le résumé reste attaché au message pendant toute la suite de la conversation.

### Importer un tableur

Joignez un tableur et demandez à Kad de l'importer dans une liste Kadratis : applications, actifs, projets, demandes, tâches, incidents, lignes budgétaires, contrats, fournisseurs, contacts, sociétés, départements, centres de coûts, comptes, valeurs des dimensions analytiques, processus métier, calendriers de jours ouvrés, ou liens des technologies avec les serveurs et les applications. Il vous faut le droit d'importer dans cette liste. Sans ce droit, Kad nomme le droit qui vous manque, avec les mots de **Administration › Rôles**, et ne prépare aucun aperçu. Il ne crée pas non plus les lignes de votre fichier une par une. Une fiche que vous décrivez par écrit se crée comme d'habitude. Avec ce droit, Kad fait correspondre les colonnes de votre fichier aux colonnes de l'import de la liste et affiche un aperçu :

- Chaque colonne de l'import, avec la colonne du fichier qu'elle lit (ou une même valeur pour toutes les lignes), le degré de confiance de Kad et le nombre de valeurs lues. Puis les valeurs qu'il n'a pas pu lire, les colonnes du fichier qu'il laisse de côté, ce qu'il a supposé et les premières lignes telles qu'elles seront importées. Dans un fichier de tâches, la colonne **Responsable** donne l'assigné, sauf si le fichier a aussi une colonne **Assigné à**.
- La **Vérification de l'import** : la même vérification que l'import de la liste. Elle compte les lignes à créer et à mettre à jour, nomme chaque fiche qu'une ligne met à jour par la ligne de votre fichier et sa référence, avec chaque valeur changée, avant et après, et liste les erreurs et les avertissements avec les numéros de ligne de votre fichier.
- Pour les lignes budgétaires et les applications, une nouvelle ligne du fichier qui ressemble à une ligne ou à une application que vous pouvez lire est écartée par défaut. L'aperçu liste ces lignes sous **Ressemble à une ligne existante** ou **Ressemble à une application existante**, comme l'import de la liste : choisissez **Créer quand même**, ou **Mettre à jour BL-12** ou **Mettre à jour APP-12**, pour une ligne ou pour toutes. Chaque référence ouvre sa fiche, et Kad cite ces lignes avant que vous approuviez. Voir [Lignes qui ressemblent à une ligne existante](budget-file.md#lookalike-lines) et [Lignes qui ressemblent à une application existante](applications.md#lookalike-applications).
- Quand le fichier ne crée et ne modifie rien, par exemple un fichier déjà importé ou un fichier dont toutes les lignes sont écartées, l'aperçu indique « Rien à importer. » et **Approuver** est inactif. L'aperçu reste ouvert : vous pouvez encore choisir **Créer quand même** sur une ligne écartée.
- Quand la vérification trouve des erreurs, **Approuver** n'est pas disponible et **Tout approuver** laisse l'aperçu de côté. Dites à Kad ce que désigne une valeur, ou corrigez votre fichier et joignez-le de nouveau. Kad prépare un nouvel aperçu, qui remplace le précédent.
- **Approuver** lance l'import avec vos propres droits, comme le ferait l'import de la liste. Le droit est celui que demande cet import, tel que **Administration › Rôles** le nomme : par exemple **Administrateur** sur **Applications** pour importer des applications, **Contributeur** sur **Incidents** pour importer des incidents. L'aperçu montre ensuite ce qui a été créé et mis à jour. L'onglet **Historique** de chaque fiche créée ou mise à jour indique la modification comme faite par Kad pour vous.
- Chaque import retrouve les fiches que votre fichier nomme comme l'import de la liste, par exemple un fournisseur écrit avec d'autres accents. Voir [Noms des fiches](csv-files.md#names-of-records). Un fichier budgétaire rapproche aussi une valeur d'une dimension recommandée écrite dans une autre langue. Kad peut proposer une fiche existante pour un nom que votre fichier écrit autrement. La vérification ne retient la proposition que si la fiche existe et que vous pouvez la lire. La vérification montre les rapprochements sous **N valeurs rapprochées**, avec **Défaire** sur chacun, et signale par **Proposé par Kad** une fiche que la vérification n'aurait pas trouvée seule. Une valeur que la vérification rapproche d'elle-même, par exemple `Logiciel` pour `Software`, figure comme un rapprochement de la vérification, même quand Kad a proposé la même fiche. Une proposition que la vérification ne retient pas est listée comme refusée. Voir aussi [Vérifier, puis charger](budget-file.md#verifier-puis-charger).
- Quand vous avez le droit de créer des fournisseurs (**Membre** sur **Fournisseurs**), l'aperçu montre la case **Créer les fournisseurs manquants**, cochée à l'ouverture. La vérification liste les fournisseurs que l'approbation crée. Case décochée, ou sans ce droit, un fournisseur manquant est une erreur. Une nouvelle ligne sans société est payée par la société de son centre de coûts, ou par la seule société de l'espace de travail.
- Chaque choix fait sur un aperçu vérifie de nouveau le fichier et donne un nouvel aperçu, au même endroit : un rapprochement que vous défaites, ou **Créer quand même** ou **Mettre à jour** sur une ligne écartée. Le nouvel aperçu n'a plus de **Suppositions** : Kad les avait écrites avant votre choix. Sur un fichier budgétaire, une colonne dont vous défaites le rapprochement perd la note de Kad, qui revient avec **Rétablir**.
- Dans chaque import, une cellule vide ou une colonne absente de votre fichier garde la valeur enregistrée sur une fiche que le fichier met à jour, et `-` l'efface, comme dans l'import de la liste. Pour les applications, les actifs, les projets, les demandes, les tâches et les incidents, un nom que Kadratis ne retrouve pas garde aussi la valeur enregistrée, avec un avertissement. Sauf pour les lignes budgétaires, Kad lit chaque colonne de votre fichier que l'import de la liste lirait, sauf si vous lui demandez de l'écarter. Demandez à Kad d'effacer une valeur : il écrit `-` pour vous. La vérification compte les valeurs que l'approbation efface, par exemple « 3 valeurs seront effacées ». Voir [Cellules vides et `-`](csv-files.md#empty-cells-and-clearing).
- Pour les sociétés, les départements, les fournisseurs et les contacts, une colonne de références telle que leur export l'écrit (`COMP-12`, `DEPT-4`, `SUP-12`, `CTCT-4`) désigne la fiche que chaque ligne met à jour, comme dans l'import de la liste. La vérification liste chaque fiche qui sera renommée ou changera de société, et chaque contact qui changera d'adresse e-mail. Quand une valeur de cette colonne n'a pas le préfixe, comme dans une colonne de numéros de ligne, Kad ne lit aucune de ses valeurs et rapproche les lignes par leur nom, ou les contacts par leur e-mail.
- Pour les contrats, une colonne de références (`CTR-12`) désigne de la même façon le contrat que chaque ligne met à jour. La vérification signale chaque contrat qui sera renommé ou changera de fournisseur. Sans le préfixe, Kad rapproche les lignes par leur nom et leur fournisseur.
- Pour les incidents, la colonne **Réf.** d'un export (`INC-12`) désigne l'incident que chaque ligne met à jour : un registre exporté puis importé de nouveau ne crée aucun incident. Sans le préfixe, Kad ne lit aucune de ses valeurs et chaque ligne crée un incident. Une référence qui ne désigne aucun incident que vous pouvez voir refuse la ligne, comme dans l'import de la liste.
- Les heures d'un fichier d'incidents se lisent dans le fuseau horaire que nomme l'en-tête de leur colonne, tel que l'export l'écrit (`Détecté (Europe/Paris)`). Un en-tête qui n'en nomme aucun se lit dans votre propre fuseau horaire, et l'aperçu le dit sous **Suppositions**.
- Pour les technologies des serveurs et des applications, un serveur, une application ou une technologie n'est désigné par sa référence qu'avec son préfixe (`AST-12`, `APP-3`, `TEC-5`). Dans une colonne de numéros de ligne, Kad ne lit aucune des valeurs et trouve chaque fiche par son nom.
- Quand une colonne d'adresses e-mail reçoit une colonne de noms de personnes, l'aperçu le dit une seule fois : « Cette colonne contient des noms : l'import attend des adresses ». Donnez à Kad les adresses de ces personnes, ou demandez-lui de laisser la colonne vide. L'import retrouve les personnes par leur adresse uniquement.
- Une liste que votre fichier répartit sur plusieurs colonnes, par exemple trois colonnes **Étiquettes**, remplit une seule colonne de l'import. Kad réunit les valeurs de chaque ligne dans l'ordre du fichier, chacune une seule fois. Cela vaut pour les colonnes qui acceptent plusieurs valeurs : les étiquettes d'une tâche, les alias et les clusters d'un actif, les méthodes d'accès, la résidence des données, les sociétés, les départements et les déploiements d'une application, et les unités attendues d'un compte.
- Le bouton **Télécharger le fichier (.xlsx)**, à côté de **Rejeter**, donne le fichier préparé par Kad, en .xlsx au format de l'import de la liste : les colonnes de l'import, vos valeurs telles que l'import les lit (codes de liste, dates), une ligne par ligne de votre fichier. Vous pouvez le compléter et l'importer avec le bouton **Importer** de la liste. Le [Journal d'audit](audit-log.md) enregistre chaque téléchargement, comme pour tout export.
- Pour les lignes budgétaires, chaque ligne du fichier crée une nouvelle ligne budgétaire, sauf les lignes écartées ou choisies pour mettre à jour la ligne à laquelle elles ressemblent. Pour les applications, une ligne qui créerait une application suit les mêmes choix.
- Le [Journal d'audit](audit-log.md) enregistre chaque import fait par Kad, avec le nom du fichier et les nombres de lignes, sous la source **Assistant IA**.
- Le modèle d'IA ne reçoit que le résumé du fichier (en-têtes, types de colonnes, dix premières lignes, valeurs qui se répètent dans les colonnes de texte) et les nombres de la vérification, avec le code et la colonne de chaque erreur. Pour les lignes budgétaires, il reçoit aussi les valeurs des dimensions de l'espace de travail, les numéros de ligne et les références des lignes qui ressemblent à des lignes existantes, et les valeurs que la vérification a rapprochées ou n'a pas pu rapprocher, avec les noms les plus proches dans l'espace de travail. Pour les applications, il reçoit les numéros de ligne et les références des lignes qui ressemblent à des applications existantes. Pour toutes les listes sauf les lignes budgétaires, il reçoit le numéro de ligne, la référence et le nom de chaque fiche qu'une ligne met à jour, ainsi que le nom des colonnes changées. Les autres cellules et les messages de l'import restent sur l'aperçu.

### Mentionner des enregistrements avec `@`

La saisie de `@` ouvre le **sélecteur de mentions** au-dessus du composeur. Il vous permet de référencer n'importe quel enregistrement Kadratis auquel vous avez accès, selon deux modes complémentaires :

- **Préfixe de type** : des codes courts qui correspondent à une seule famille d'entités. Exemples :
  - `@T-5` : la tâche portant la référence T-5
  - `@DOC` : les documents récents de la base de connaissances
  - `@APP backup` : les applications correspondant à « backup »
  - `@BL-12` : la ligne budgétaire portant la référence BL-12. `@BL` seul liste les lignes budgétaires des deux types. Les anciens numéros fonctionnent toujours : `@OPX-12` ou `@CPX-3` trouve sa ligne
  - `@SUP-3`, `@COMP-1`, `@CTCT-2`, `@DEPT-4`, `@CTR-2` : le fournisseur, la société, le contact, le département ou le contrat qui porte cette référence
  - `@MEM-4` : le contributeur qui porte cette référence. `@MEM` seul liste les contributeurs
  - `@PRJ`, `@REQ`, `@INC`, `@TEC`, `@AST`, `@CONN`, `@INT`, `@LOC`, `@CTR`, `@COMP`, `@CTCT`, `@DEPT`, `@SUP`, `@BP`
- **Texte libre** : tout le reste (`@payroll`, `@server-2`) lance une recherche multi-types classée par pertinence. Elle trouve aussi les lignes budgétaires par le nom de leurs valeurs analytiques.

Utilisez les touches fléchées pour parcourir les suggestions, **Entrée** ou **Tab** pour confirmer, **Échap** pour fermer le sélecteur. Les résultats sont regroupés par type d'entité (Connaissances, Tâches, Projets, Applications, Actifs, Contrats, etc.) afin que vous sachiez d'un coup d'œil quel type d'enregistrement vous vous apprêtez à insérer.

Lorsque vous confirmez une suggestion, le composeur continue d'afficher un libellé lisible (`@DOC-152`, `@SAP S/4HANA`). À l'envoi du message, chaque mention est transformée en un véritable lien que Kad peut suivre jusqu'à l'enregistrement source.

### Modifier ou régénérer un message

Survolez n'importe lequel de vos messages précédents pour accéder aux actions au niveau du message :

- **Copier** : copie le texte du message dans le presse-papiers
- **Modifier** : rouvre le message dans un éditeur inline ; l'enregistrement envoie la nouvelle version et supprime tout ce qui suivait (la conversation est relancée à partir de ce point)
- **Régénérer** (sur les réponses de l'assistant) : demande à Kad de produire une autre réponse à la même requête

La modification est l'outil adapté lorsque vous constatez que votre question précédente manquait de clarté. La régénération est l'outil adapté lorsque la question était bonne mais pas la réponse.

## Comment Kad répond

Kad diffuse sa réponse caractère par caractère. Pendant la diffusion :

- Le composeur reste utilisable afin que vous puissiez préparer une relance
- Le bouton d'envoi affiche une icône rouge **Arrêter** : cliquer dessus annule la réponse en cours
- Un petit indicateur « Utilisation des outils… » apparaît lorsque Kad effectue une recherche dans Kadratis, récupère un document ou exécute un autre appel d'outil
- Le nombre et le type d'outils utilisés sont récapitulés sous la réponse une fois celle-ci terminée

Lorsque la diffusion se termine, le focus revient automatiquement sur le composeur afin que vous puissiez poursuivre la conversation sans avoir à utiliser la souris.

Les images stockées dans Kadratis, comme les pièces jointes, s'affichent normalement. Une image hébergée sur un autre site web ne se charge pas d'elle-même, dans une réponse, dans vos propres messages ou dans l'aperçu d'une modification proposée. Elle apparaît comme un lien avec une icône d'image : cliquez dessus pour ouvrir l'image dans un nouvel onglet. Aucune demande ne part vers ce site avant votre clic.

### Appels d'outils { #tool-calls }

Kad utilise un petit ensemble d'outils internes pour répondre aux questions : `Search all`, `Search knowledge`, `Get document`, `Get entity context` et quelques autres. Chaque appel d'outil apparaît sous forme de ligne compacte sous le message (« a utilisé Search all · 8 résultats »). Vous n'avez généralement pas besoin de lire les détails de l'outil, mais ils sont là si vous voulez voir exactement sur quels enregistrements la réponse s'est appuyée.

Lorsque vous demandez où se règle un paramètre, Kad le cherche d'abord parmi les pages de paramètres (`Trouver un paramètre`). Il donne la page avec son chemin de menu dans votre langue, et dit si vous pouvez l'ouvrir et en modifier les paramètres. Si vous pouvez l'ouvrir, il donne le lien de la page. Sinon, il nomme la page, le droit qu'il vous faut et précise qu'un administrateur de votre espace de travail le donne, sans lien vers la page. Un paramètre de l'installation que l'opérateur de la plateforme gère hors de votre organisation est désigné comme tel, sans écran. Lorsqu'aucune page de paramètres ne nomme le paramètre demandé, Kad dit qu'il ne l'a pas trouvé, et peut citer une page sur le même sujet comme piste. Chercher un paramètre ne modifie rien. Si vous lui demandez de modifier un paramètre pour lequel il n'a pas d'action, Kad vous donne la page où vous pouvez le faire.

Lorsque vous demandez comment faire quelque chose dans Kadratis, par exemple les étapes d'une page de paramètres ou d'une tâche, Kad lit le manuel utilisateur de votre version de Kadratis, dans votre langue (`Parcourir le manuel utilisateur`, `Lire le manuel utilisateur`). Il décrit les écrans comme le fait le manuel et donne le lien de la section lue sur doc.kadratis.com. Quand la question ne vise pas clairement un écran de Kadratis, par exemple comment vider une file d'impression, Kad cherche aussi dans les documents de votre espace que vous pouvez lire, et cite celui qui répond.

`Search all` trouve les lignes budgétaires par le nom de leurs valeurs analytiques, et indique à Kad les valeurs de chaque ligne. Kad désigne une ligne budgétaire par sa référence `BL-12`, et ses liens ouvrent la ligne. Un nombre seul, comme 21, désigne `BL-21`. Les anciens numéros fonctionnent toujours : `OPX-12` ou `CPX-3` trouve sa ligne.

Kad lit les lignes OPEX et CAPEX ensemble. Une question qui ne nomme aucun des deux types porte sur les deux, et Kad peut filtrer ou regrouper les lignes par type.

Kad liste et lit les technologies pour les utilisateurs qui peuvent lire l'infrastructure. Il peut les filtrer par famille, éditeur, version, responsable, fin de support, nombre de serveurs ou absence d'identifiant de vulnérabilité, et lire les versions, les serveurs, les applications, les responsables, les contacts de support, les liens web et le réglage des alertes de vulnérabilité d'une technologie. Il nomme l'entrée du catalogue à laquelle ressemble une technologie saisie à la main, et les liens qui peuvent passer à une version du catalogue. Il lit aussi les deux vues du rapport [Fins de support](end-of-support.md#demander-a-lassistant), ainsi que la version et les dates de chaque application. Interrogé sur un serveur, une application ou une technologie par son nom, sans sa référence, il lit aussi les enregistrements liés. Demandez par exemple : « Quelles technologies n'ont pas de responsable IT ? » Les assistants connectés via MCP obtiennent les mêmes réponses.

Quand les vulnérabilités sont suivies, Kad liste, compte et lit aussi les vulnérabilités, pour les utilisateurs qui lisent l'infrastructure. Un élément est une CVE sur une version d'une technologie, comme sur la page [Vulnérabilités](vulnerabilities.md). Kad peut les filtrer par sévérité, exploitation, état, alertes, technologie, date de publication, actif ou application. Il peut aussi garder les technologies en usage dans le parc, ou les lignes qui ne correspondent plus. Il les compte par sévérité, par technologie ou par version, en lignes et en CVE distinctes, comme la page : « 117 lignes (112 CVE) ». Sauf demande contraire, Kad garde les vulnérabilités à traiter qui sont dans les alertes, comme la page. Il dit aussi quand Kadratis a lu la NVD, CVE.org et les correctifs annoncés par les éditeurs pour la dernière fois, et si la dernière lecture a échoué. Pour une technologie, il ne dit qu'il n'y a aucune vulnérabilité connue qu'après une recherche réussie. Sinon, il donne la raison, par exemple que la technologie n'a pas d'identifiant. Il lit aussi les vulnérabilités publiées des versions non utilisées. Les serveurs et les applications qu'une vulnérabilité atteint suivent les liens directs, comme la page les compte (voir [Ce que Kadratis compte](vulnerabilities.md#what-kanap-counts)). Sur les actifs et les applications, Kad lit combien de vulnérabilités restent à traiter et combien sont critiques ou élevées. Il dit aussi que mettre à jour en premier, comme l'onglet [À mettre à jour](vulnerabilities.md#to-update) : la version vers laquelle aller, et combien de vulnérabilités elle corrige. Il dit où un numéro exact manque et quelles vulnérabilités il pourrait trancher, et compare deux fiches de la même version, CVE par CVE. Demandez par exemple : « Quelles applications critiques sont touchées par une CVE exploitée ? » ou « Que faut-il mettre à jour en premier ? » Les assistants connectés via MCP obtiennent les mêmes réponses.

Kad liste, compte et lit les incidents. Il les filtre par actif, application ou technologie, les regroupe par fiche liée ou par mois, et lit le délai de résolution. Un incident restreint que vous ne pouvez pas voir n'apparaît nulle part. Voir [Demander à l'assistant](incidents.md#demander-a-lassistant).

Kad lit les contrats comme les montre la liste des [Contrats](contracts.md) : l'état du terme en cours (à décider, en cours, reconduit, fin sans reconduction, échu), la prochaine échéance et la date limite de résiliation, avec le délai de décision de votre espace de travail et les décisions de renouvellement déjà enregistrées. Il lit aussi ce que couvre un contrat : ses applications, actifs, technologies et lignes budgétaires. Demandez par exemple : « Quels contrats sont à décider, et quelles applications couvrent-ils ? » ou « Quels contrats couvrent APP-8 ? » Les assistants connectés par MCP obtiennent les mêmes réponses.

Kad lit les interfaces par instance, comme dans l'onglet **Instances** d'une interface. Dans la liste, il filtre et compte les interfaces selon l'environnement de leurs instances ou les environnements qu'elles utilisent réellement. Vous pouvez ainsi repérer les instances de QA qui utilisent des déploiements de production. Dans le détail d'une interface, il lit chaque instance, flux par flux. Il indique les deux déploiements, les éventuels écarts entre environnements, les jobs avec leur lieu d'exécution, leurs paramètres et les messages liés, ainsi que les liens réseau si vous avez accès à l'infrastructure en lecture. Il lit aussi le contenu des règles de mappage et retrouve une interface par le nom d'un de ses jobs. Les adresses source et cible et l'URL de supervision d'un job ne lui sont pas transmises : consultez-les dans la fenêtre du job, dans l'onglet **Instances**. Les assistants connectés par MCP obtiennent les mêmes réponses.

Kad désigne une fiche par sa référence, comme `APP-8`, `BL-14` ou `COMP-3`, ou par son nom quand elle n'en a pas, comme un processus métier. La référence ou le nom mène à la page de la fiche quand vous pouvez l'ouvrir. Vous pouvez aussi demander une fiche par sa référence, par exemple « Montre-moi COMP-3. »

Kad désigne un contrat par sa référence, comme `CTR-5`, avec un lien vers sa page quand vous pouvez lire les contrats.

Pour une tâche de renouvellement, indiquez à Kad la référence du contrat et la date de rappel souhaitée. Vérifiez ces deux éléments sur la carte d’approbation. Après votre accord, la tâche apparaît sur le contrat avec cette échéance.

Kad ne nomme une fiche liée à celle que vous interrogez que si vous pouvez lire son module, comme la page de la fiche : les applications d'un projet demandent les applications, ses actifs l'infrastructure, ses processus métier les processus métier, ses demandes d'origine les demandes. Un Business Contributor n'obtient que les projets, demandes et applications auxquels il participe. Les serveurs sur lesquels tourne une application font exception : ils viennent avec l'application, comme dans son onglet **Déploiements**. Interrogé sur une personne, Kad donne ce que la liste des utilisateurs vous montre : un administrateur des utilisateurs obtient le profil complet, les autres le nom, l'e-mail et le statut. Les assistants connectés via MCP obtiennent les mêmes réponses.

Un administrateur des utilisateurs qui a accès à toutes les données lit avec Kad ce que montrent **Administration › Rôles** et **Administration › Accès aux données**. Un lecteur de l'organisation qui a accès à toutes les données lit aussi les rôles. Kad liste les rôles, le nombre de personnes de chacun et les droits que donne chaque rôle, avec les mots de l'écran Rôles. Il dit qui est limité à quelles sociétés, quels centres de coûts ou quels groupes, en Lecture ou en Saisie, qui est limité sans aucun nœud, et qui voit une société. La liste des utilisateurs porte aussi tous les rôles d'une personne et son accès. Demandez par exemple : « Qui est limité à Alpha Spain, et avec quel accès ? » ou « Quels rôles donnent le niveau Administrateur sur le budget ? » Une personne dont l'accès est limité ne les lit pas, même administratrice des utilisateurs, et Kad le dit. Kad ne modifie rien de tout cela : l'accès aux données d'une personne, ses rôles, les droits d'un rôle, la création ou la désactivation d'une personne restent sur les écrans **Administration**. Les assistants connectés via MCP obtiennent les mêmes réponses.

Kad lit l'[historique](record-history.md) d'une fiche, tel que le montre son onglet **Historique**, pour toute personne qui peut ouvrir la fiche. Demandez par exemple : « Qui a modifié les montants de BL-12 ? » Une fiche sans onglet Historique n'a pas d'historique dans Kadratis : Kad le dit et n'en reconstitue aucun à partir d'autres données. L'historique d'une personne ou d'un rôle est lu par un administrateur des utilisateurs qui a accès à toutes les données, tel que le montrent l'onglet **Historique** de la fenêtre de l'utilisateur et le bouton **Historique** de la page Rôles. Les assistants connectés via MCP obtiennent les mêmes réponses.

Quand Kad additionne des montants budgétaires, une ligne dont la devise n'a pas de taux de change pour l'année est exclue de la somme. Kad indique alors quelles devises et quelles années il a exclues. Les assistants connectés par MCP reçoivent la même réponse.

Kad lit les chiffres de personnel du rapport [Coût par ETP](reports.md#cout-par-etp) pour chaque année et chaque colonne budgétaire : le coût et les ETP des lignes en personnes ou en jours, le coût des lignes au prix journalier et les jours qu'elles achètent. Kadratis calcule le coût par ETP et le TJM par fournisseur, société, centre de coûts ou tout autre regroupement, comme le fait le rapport, et Kad les cite. Demandez par exemple : « Quels sont les ETP externes et le TJM par fournisseur en 2026 ? » Quand vous ne nommez ni OPEX ni CAPEX, Kad répond pour les deux types. Les assistants connectés par MCP reçoivent les mêmes réponses.

Kad donne aussi les chiffres d'autres rapports budgétaires. Avec le droit de lecture sur les comptes, il totalise le budget par compte de consolidation, comme le rapport [Comptes de consolidation](reports.md#comptes-de-consolidation). Sans ce droit, Kad dit qu'il faut le droit sur les comptes. Il mesure plusieurs colonnes ou années dans une même réponse et ajoute un second regroupement, par exemple le budget, la révision et l'atterrissage prévu de chaque société, ou chaque fournisseur sur trois ans. Il trouve les plus fortes hausses ou baisses entre deux colonnes, 10 par défaut, comme le rapport [Top hausse / baisse](reports.md#top-hausse-baisse). Il donne les ETP mois par mois avec la moyenne et le mois le plus haut, comme [Effectifs par mois](reports.md#effectifs-par-mois). Demandez par exemple : « Quelles lignes augmentent le plus du budget 2026 à la révision ? » ou « Quel est le budget de chaque fournisseur en 2025, 2026 et 2027 ? » Kad lit toutes les lignes budgétaires, alors que les rapports lisent les lignes encore actives au 1er janvier de l'année qui précède la première année affichée : une ligne terminée plus tôt peut donc faire différer un chiffre du rapport. Les assistants connectés par MCP reçoivent les mêmes réponses.

Kad lit les paramètres **Saisie en quantité et prix** et **Unités attendues** d'un compte, et nomme les unités comme l'onglet **Budget**. Avec le droit de modifier les comptes, il les change après votre approbation. Il retrouve les lignes budgétaires dont la colonne **À vérifier** contient **Quantité et prix**, **Compte hors du plan de la société**, **Run ou build** ou **Valeurs liées**, et dit pour une ligne quel compte attend une saisie en quantité et prix et quelles colonnes sont à vérifier, à quel plan comptable appartient son compte et quel plan utilise sa société payeuse, ou quelle valeur propose ce que la ligne ne contient pas. Les assistants connectés par MCP reçoivent les mêmes réponses.

Avec le droit de lecture sur Reporting, Kad lit la refacturation comme la montrent les rapports [Refacturation globale](reports.md#refacturation-globale) et [Refacturation par société](reports.md#refacturation-par-societe) : le montant refacturé à chaque société et département bénéficiaires, ce que paie chaque société, le net, les ratios par utilisateur et au chiffre d'affaires, et les lignes refacturées à une société. Quand vous ne nommez ni OPEX ni CAPEX, il couvre les deux types. Kad reprend les avertissements du rapport, comme une ligne qu'il n'a pas pu répartir, une ligne sans société payeuse ou un montant sans taux de change. Quand votre accès aux données est limité, les chiffres portent sur les lignes que vous pouvez lire, sans le total du groupe, et Kad ne liste les lignes refacturées à une société que pour les sociétés de votre accès. Les assistants connectés par MCP reçoivent les mêmes réponses.

Kad lit quatre référentiels, tels que leurs écrans les montrent. Il n'en modifie aucun.

- **Centres de coûts**, avec le droit de lecture sur les centres de coûts : l'arbre des groupes de centres et des centres de coûts, la société et le responsable budgétaire de chaque nœud, et le nombre de lignes OPEX et CAPEX qui l'utilisent. Kad liste tous les nœuds sous un groupe, à tous les niveaux, ou seulement les nœuds placés juste en dessous.
- **Calendriers de jours ouvrés**, avec le droit de lecture sur les calendriers de jours ouvrés : les jours ouvrés d'une année, mois par mois, et les jours fériés d'un calendrier standard. Kadratis calcule le total de l'année, et Kad le cite. Un pays sans calendrier dans votre espace de travail n'en a aucun, et Kad ne calcule pas ses jours.
- **Dimensions analytiques**, avec le droit de lecture sur l'analytique : les paramètres de chaque dimension (les types de ligne concernés, si une valeur est obligatoire, si chacun peut ajouter une valeur), son nombre de valeurs et les lignes qui l'utilisent. Une dimension obligatoire ne compte comme obligatoire que tant qu'elle est activée.
- **Taux de change et devise de reporting**, avec le droit de lecture sur le budget : la devise de reporting, la devise par défaut, les devises autorisées, le taux de chaque devise pour chaque année avec sa source, les taux saisis à la main et les taux manquants.

Un taux est le montant en devise de reporting pour 1 unité de la devise. Dans un espace de travail qui présente ses rapports en euros, un taux de 0,89 pour USD signifie 1 USD = 0,89 EUR. Kadratis calcule le taux inverse et le taux entre deux autres devises, par exemple de USD vers CHF, et Kad les cite.

Sans le droit qu'un référentiel demande, Kad nomme le droit manquant. Quand votre accès aux données est limité, vous lisez tous les référentiels, comme à l'écran. Seuls les nombres de lignes budgétaires couvrent votre accès, et les devises listées avec leurs taux sont celles des lignes et des contrats que vous pouvez lire.

Kad lit l'historique d'un centre de coûts, d'un calendrier ou d'une dimension, tel que le montre son onglet **Historique**. `Search all` trouve un centre de coûts, un calendrier ou une dimension par son code ou son nom. Il ne cherche pas les taux de change : Kad les liste à la place.

Demandez par exemple : « Quels centres de coûts dépendent de Group IT ? », « Qui est le responsable budgétaire de FR-TRV-600 ? », « Combien de jours ouvrés en France en 2026 ? », « Quelles dimensions sont obligatoires ? » ou « Quel est le taux USD pour 2026 ? » Les assistants connectés par MCP reçoivent les mêmes réponses.

Avec le droit de lecture sur les paramètres du portefeuille, Kad lit les contributeurs tels que les montre **Portefeuille › Contributeurs** : la personne, son intitulé de poste, son équipe, son responsable et son type de contrat, sa disponibilité en jours par mois et par semaine, ses compétences avec leur niveau, sa classification par défaut, ses notes et les jours de projet qu'il a saisis. Kad trouve un contributeur par sa référence, comme `MEM-4`, ou par son nom. Kad ne nomme la société par défaut d'un contributeur que si vous pouvez lire les sociétés. Si vous pouvez consulter le portefeuille sans avoir accès à ses paramètres, vous pouvez tout de même demander à Kad l’historique de votre propre fiche de contributeur. Demandez par exemple : « Qui est MEM-4 ? » ou « Quels contributeurs sont experts en SAP ? » Les assistants connectés par MCP reçoivent les mêmes réponses.

Demandez à Kad ou à un assistant connecté par MCP « Quels projets risquent de finir en retard ? » ou « Quand l’équipe Infrastructure aura-t-elle la moitié de sa capacité disponible ? ». Ils consultent la [feuille de route du portefeuille](portfolio-planning.md) telle qu’elle s’affiche à l’ouverture. Ils indiquent les fins calculées, les échéances manquées et les projets qui occupent une équipe sur une semaine donnée. La date de disponibilité correspond à la première semaine à partir de laquelle la charge reste inférieure ou égale à la moitié de la capacité réservée aux projets. Vous devez pouvoir lire la planification et les projets. Pour voir les noms des personnes ou connaître la charge de l’une d’elles, vous devez aussi pouvoir lire les rapports du portefeuille.

Demandez « Pourquoi PRJ-5 finit-il à cette date ? » pour connaître les dépendances, les projets prioritaires ou les limites de capacité hebdomadaire qui expliquent la prévision. « Que reste-t-il à compléter dans la feuille de route ? » permet de repérer les estimations manquantes, le travail sans responsable et les fiches de contributeurs à vérifier. Vous pouvez aussi demander quelle version est en vigueur, quand elle a été validée et avec quels paramètres. Si aucune version n’a été validée, Kad indique les paramètres utilisés.

Kad lit le coût d'un projet ou d'une demande tel que l'onglet **Coûts** vous le montre (voir [Coûts](portfolio-projects.md#costs)) : l'estimation, le réalisé et l'atterrissage prévu par exercice, les lignes budgétaires liées avec leur part, et les coûts saisis. Pour un projet, il lit aussi le budget, l'écart et ses causes. Un budget pas encore figé est dit non figé, sans écart. Sans le droit **Coûts du portefeuille**, Kad dit que le coût n'est pas lisible avec vos droits, et donne la charge en jours. Avec le niveau **Lecteur**, il donne les totaux et le temps par type de contrat, et dit que le coût de chaque personne demande le niveau **Lecteur détaillé**. À partir de **Lecteur détaillé**, il donne aussi chaque personne avec son coût journalier. Quand votre accès aux données est limité, les lignes hors de votre accès comptent dans un seul montant, sans leur nom ni leur référence. Kad ne lit ni ne modifie le coût journalier d'un type de contrat ou celui d'un profil de contributeur (voir [Paramètres du portefeuille](portfolio-settings.md#daily-cost)). Demandez par exemple : « Quel est l'atterrissage prévu de PRJ-5 ? » ou « Pourquoi PRJ-5 dépasse-t-il son budget ? » Les assistants connectés par MCP reçoivent les mêmes réponses.


Avec le niveau **Membre** sur les coûts du portefeuille, Kad fixe la part d'une ligne budgétaire liée pour un exercice, en pourcentage, en montant, ou en ligne entière. Il peut aussi vider l'année, qui reprend alors le dernier pourcentage d'une année antérieure : l'aperçu dit laquelle (voir [Lignes budgétaires](portfolio-projects.md#lignes-budgetaires)). Il ajoute aussi un coût saisi, avec son libellé, sa valeur de la dimension **Nature de coût** et un montant par exercice. Chaque modification arrive sous forme d'aperçu que vous approuvez. Demandez par exemple : « Fixe la part de BL-12 sur PRJ-5 à 30 % en 2026. » Kad lie une ligne budgétaire à un projet ou à une demande avec les autres liens de la fiche (voir plus bas). Figer le budget ou le figer de nouveau, modifier ou supprimer un coût saisi, cocher les membres que couvre une ligne et les coûts journaliers restent dans l'onglet **Coûts**. Les assistants connectés par MCP ne font que lire.

Les totaux viennent de Kadratis. Une liste de lignes budgétaires ou de contrats est accompagnée du total de toutes les fiches qui correspondent, toutes pages comprises, et du total des fiches listées : Kad cite l'un des deux ou demande une somme à Kadratis. Si vous demandez les dix plus grosses lignes et leur total, Kad donne le total de ces dix lignes. Quand votre accès aux données est limité à certaines sociétés ou à certains centres de coûts, Kad précise que ses décomptes et ses totaux couvrent votre accès, et ne les présente pas comme le total de l'espace de travail.

Quand Kad essaie une valeur de filtre qu'un champ n'accepte pas, par exemple « actif » pour le statut d'une application (qui est « activé » ou « désactivé »), Kadratis la refuse et liste les valeurs acceptées. Kad relance alors la recherche avec la bonne valeur.

Quand vous demandez une modification que votre rôle ne permet pas, Kad nomme le droit qui vous manque, par exemple « vous avez besoin du droit de modifier les projets ». Un administrateur l'ajoute à votre rôle.

Pour les valeurs des listes des [Paramètres de la cartographie](it-ops-settings.md), comme la catégorie ou les méthodes d'accès d'une application, le type d'un serveur, le protocole d'une connexion ou le rôle d'un serveur dans un déploiement, Kad accepte le nom affiché à l'écran, en anglais, français, allemand ou espagnol, ou le code. Il refuse une valeur dont la case **Ne plus proposer** est cochée, sauf si la fiche l'a déjà, comme le fait sa page. Il refuse aussi une valeur inconnue et liste les valeurs autorisées.

Kad ne fait que les modifications que vos écrans vous permettent, sur les fiches que vous pouvez y atteindre. Avec le droit de contribuer aux projets, vous pouvez faire changer par Kad l'objectif d'un projet et ses liens vers des applications, des actifs, des lignes budgétaires et des processus métier. Le droit de contribuer aux demandes couvre les mêmes liens sur les demandes. Un Business Contributor ne fait ces modifications que sur les projets et les demandes auxquels il participe. Lier une fiche demande le droit de lire son module, et lier un processus métier le niveau Membre sur les processus métier. Renommer un projet ou changer ses autres champs demande le droit de modifier les projets, comme sur la page du projet. Quand Kad ajoute ou retire un lien, comme un contact, une application ou un lien web, l'onglet **Historique** de chaque fiche concernée montre la modification comme quand vous la faites à l'écran, avec Kad pour vous comme auteur.

Avec le niveau Contributeur sur les incidents, Kad enregistre un incident, modifie ses champs, fait avancer son statut jusqu'à Clôturé, ajoute des notes au journal et lie des actifs, des applications et des technologies. Avec le niveau Membre sur les tâches, il crée une tâche de suivi sur un incident. Avec le niveau Administrateur sur les incidents, il rouvre ou annule un incident, avec une raison, et active ou désactive sa restriction. La clôture fige l'incident. Sa suppression reste sur son écran. Voir [Demander à l'assistant](incidents.md#demander-a-lassistant).

Avec le niveau Membre sur les connaissances, Kad crée un document, modifie son texte et ses propriétés, le lie à des fiches et le publie. Sur un document publié, un changement du titre, du résumé ou du texte attend dans les modifications non publiées : le texte publié reste le même jusqu'à la publication du document, par vous ou par Kad avec votre accord. Voir [Connaissances](knowledge.md).

Avec le niveau Membre sur l'infrastructure, Kad crée une technologie, l'adopte depuis le catalogue Kadratis, la crée à partir d'un nom publié sur CVE.org ou complète une technologie saisie à la main en la reliant à son produit, depuis le catalogue ou CVE.org. Pour une entrée du catalogue déjà présente dans vos technologies, même renommée, Kad ne prépare pas de seconde technologie : il nomme la vôtre avec sa référence et son nom actuel, et propose de l'ouvrir ou de la modifier. Il modifie ses champs, ajoute des versions et change leurs dates, la lie à des applications et à des serveurs, fait passer les liens d'une version saisie à la version du catalogue, ajoute ou retire ses responsables, ses contacts de support et ses liens web, et active ou désactive ses alertes de vulnérabilité, pour toute la technologie ou pour une version. Lier une application demande aussi le droit de lire les applications. Ajouter un contact de support demande le droit de lire les contacts. Demandez à Kad d'annuler une modification qu'il a faite dans la conversation : il prépare un aperçu qui remet les choses en place. La création ou l'adoption d'une technologie et le déplacement de liens vers une version du catalogue ne s'annulent pas, et une version ajoutée au passage reste. La suppression d'une technologie ou d'une version, les pièces jointes, les identifiants de vulnérabilité et le nouveau rapprochement des vulnérabilités (**Actualiser**) restent sur les écrans. Voir [Demander à l'assistant](technologies.md#demander-a-lassistant).

Kad lit aussi les [utilitaires](utilities.md) et le [logiciel suivi](applications.md#tracked-software) des applications et, avec votre approbation, crée, modifie et supprime un utilitaire, relie un utilitaire à son produit, change le type d'une fiche, choisit le logiciel suivi d'une application et y réunit une technologie ou un utilitaire qui est le même produit. Quand une application et une technologie portent le même nom, il demande laquelle. Trois de ces changements ne s'annulent pas : une application qui quitte son logiciel suivi, une réunion, et une application changée en technologie ou en utilitaire.

Avec le même niveau, quand les vulnérabilités sont suivies, Kad change l'état des vulnérabilités en **À traiter**, **Traitée** ou **Non concernée**, avec une note si vous en donnez une. Nommez une CVE pour changer toutes ses lignes, ajoutez une technologie, ou une technologie et une version, pour restreindre, ou décrivez les lignes avec les filtres de la page. Un changement porte sur 5 000 lignes au plus, comme sur la page. L'aperçu dit combien de lignes et de CVE changent. **Acceptée** n'est pas un état : Kad propose **Traitée** avec une note, ou **Non concernée**. Demandez à Kad d'annuler le changement dans la conversation. Demandez par exemple : « Passe CVE-2024-3094 en non concernée sur TEC-3, le paquet n'est pas installé ». Voir [Demander à l'assistant](vulnerabilities.md#demander-a-lassistant).

Avec le niveau **Membre** sur les applications, demandez à Kad d'ajouter, de modifier ou de supprimer des [instances](interfaces.md#instances) et leurs flux. Vous pouvez rattacher une instance à un autre environnement en conservant ses déploiements. L'aperçu indique les changements de règles de mappage applicables et les éventuels écarts entre environnements.

Avec le même niveau, Kad ajoute un [job](interfaces.md#jobs) à une interface, le modifie ou le retire, et lie ou délie un message. La modification d'un job vaut pour toutes les interfaces qui l'utilisent, et l'aperçu les nomme. Kad ne peut pas annuler ces modifications : demandez-en une nouvelle.

Pour changer de route, indiquez à Kad quelles règles de mappage des anciens flux déplacer ou supprimer. Vérifiez les suppressions éventuelles sur la carte d'approbation. Les assistants connectés par MCP ont uniquement accès aux données en lecture.

Quand Kad crée une ligne budgétaire, il demande si la ligne est OPEX ou CAPEX si vous ne l'avez pas dit. Il ne change pas le type d'une ligne existante : utilisez **Changer le type...** dans l'espace de travail de la ligne (voir [Changer le type](budget-lines.md#changer-le-type)). Kad ne définit le contrat que des lignes OPEX. Une ligne CAPEX rejoint ses contrats par les liens de son onglet **Relations**.

Kad n'écrit que des totaux. Quand le compte d'une ligne attend une saisie en quantité et prix, ses aperçus sur le budget préviennent avant l'approbation que la ligne sera à vérifier, sous **À vérifier** : les montants d'une ligne, une nouvelle ligne avec des montants, un changement de compte ou de fin de validité, et une modification en masse. Quand le compte attend aussi des unités, l'avertissement les nomme. Un changement de compte avertit aussi pour une colonne construite à partir de lignes de calcul dont aucune n'est dans ces unités. Complétez les lignes de quantité et prix dans l'onglet **Budget** de la ligne. Voir [Quand le compte attend une saisie en quantité et prix](budget-lines.md#quantity-and-price-expected).

### Modifier des fiches en masse { #changing-records-in-bulk }

Kad modifie un champ sur de nombreuses lignes budgétaires ou applications à la fois, comme **Modifier la sélection** dans la liste. Il lui faut le même droit : le niveau Membre sur le budget, ou sur les applications. Désignez les fiches par un filtre de la liste, comme un fournisseur ou un centre de coûts, ou par leurs références (`BL-3`, `APP-7`). Utilisez l'un ou l'autre dans une demande. Deux fiches qui prennent la même valeur suffisent : Kad prépare un seul aperçu pour toute la modification. Un filtre prend les fiches activées, sauf s'il nomme un statut. Les applications retirées restent à l'écart, sauf s'il nomme un cycle de vie.

- Sur les lignes budgétaires : le centre de coûts, le compte, la société payeuse, le fournisseur, le responsable IT, le responsable métier, run ou build, ou la valeur d'une dimension.
- Sur les applications : les responsables métier ou les responsables IT (les personnes nommées remplacent celles du rôle), la catégorie, le cycle de vie, la criticité business ou la criticité cyber.

Demandez par exemple : « Passe les lignes du fournisseur Acme sur le centre de coûts IT-01 » ou « Mets Claire Martin responsable IT de APP-3 et APP-7 ».

L'aperçu montre les fiches visées, le champ et sa nouvelle valeur, combien de fiches changent, combien ont déjà cette valeur et combien sont refusées, avec la raison. Sur les lignes budgétaires, il dit aussi combien de lignes figureront dans la colonne **À vérifier**, par exemple « À vérifier : 3 », et le redit après l'approbation. Il liste chaque fiche qu'il modifie, jusqu'à 200 : sa référence, qui ouvre la fiche, son nom, sa valeur avant et sa valeur après. Au-delà de dix fiches, le lien sous la liste affiche les autres. Les fiches que vous ne pouvez pas modifier ne sont pas dans la liste : l'aperçu les compte, avec la raison.

Chaque fiche de la liste a une case. Décochez-la pour écarter la fiche. La fiche reste dans la liste, et vous pouvez la cocher de nouveau. Le décompte au-dessus de la liste suit chaque changement, par exemple « 2 gardées sur 3 ». Si d'autres fiches sont entrées dans la sélection depuis l'aperçu et qu'il en listerait plus de 200, les cases ne fonctionnent plus : demandez un nouvel aperçu à Kad. **Approuver** applique la modification aux fiches gardées. Quand toutes les fiches sont écartées, il n'y a rien à approuver et l'aperçu le dit.

Au-delà de 200 fiches, l'aperçu donne le décompte et les premières fiches par leur référence, sans cases. Kad propose de resserrer la sélection.

Après l'approbation, la liste reste dans l'aperçu et marque chaque fiche **Modifiée**, **Non modifiée** ou **Écartée**. Une modification ne s'annule pas. L'onglet **Historique** de chaque fiche l'indique comme faite par Kad pour vous.

Kad refuse une modification :

- Quand la demande ne désigne aucune fiche, ou nomme un filtre et des références ensemble
- Quand il ne trouve pas la valeur ou la personne nommée
- Au-delà de 5 000 fiches. Resserrez le filtre
- Qui viderait le compte, la société payeuse, une dimension obligatoire, la catégorie ou le cycle de vie

Si la liste change entre l'aperçu et votre approbation, l'aperçu échoue et rien n'est modifié. Cela vaut aussi pour une fiche absente de la liste que la modification changerait désormais. Demandez-en un nouveau à Kad. Pendant qu'une autre opération sur le budget est en cours, l'aperçu reste ouvert : approuvez-le de nouveau une fois cette opération terminée. Les assistants connectés par MCP ne font que lire.

### Supprimer une fiche { #deleting-a-record }

Kad supprime une fiche à la fois : une tâche, un contact, un site, un document, une ligne budgétaire (OPEX ou CAPEX), une connexion ou une interface. Chaque suppression arrive en aperçu, que vous approuvez. Une suppression ne s'annule pas.

L'aperçu liste ce qui part avec la fiche, comme les commentaires, les temps saisis, les pièces jointes, les versions et les liens. Il ne nomme que ce que vous pouvez lire et compte le reste parmi les autres liens. Si la fiche change entre l'aperçu et votre approbation, Kadratis refuse la suppression. Redemandez-la à Kad pour obtenir un nouvel aperçu.

Une seule suppression attend votre approbation à la fois dans une conversation. Quand vous demandez de supprimer plusieurs fiches, Kad les prépare l'une après l'autre.

Kad demande le niveau que demande l'écran :

| Fiche | Niveau |
|---|---|
| Tâche | Administrateur des tâches |
| Contact | Administrateur des contacts |
| Site | Membre des sites |
| Document | Administrateur connaissances, avec le droit d'écrire dans sa bibliothèque |
| Ligne budgétaire | Administrateur du budget |
| Connexion | Membre de l'infrastructure |
| [Utilitaire](utilities.md) | Administrateur de l'infrastructure |
| Interface | Administrateur des applications |

Quand votre accès aux données est limité à certaines sociétés ou à certains centres de coûts, Kad ne supprime ni contacts ni lignes budgétaires, comme les écrans.

Kad refuse ce que les écrans refusent :

- Une tâche qu'une demande désigne comme son origine
- Une ligne budgétaire avec des montants dans une colonne gelée
- Une interface avec des instances, sauf si vous demandez de les supprimer avec elle
- Un document intégré à une fiche. Il part quand sa fiche est supprimée.

Les autres fiches, comme les applications, les actifs, les contrats, les projets, les demandes, les incidents et les technologies, se suppriment sur leurs écrans. Kad le dit et nomme l'écran. Les assistants connectés par MCP ne font que lire.

### Ce que Kad ne lit pas { #what-plaid-does-not-read }

Kad ne lit pas :

- Le journal d'audit (**Administration › Journal d'audit**)
- Les agents IA

Quand une question touche l'un de ces éléments, Kad dit qu'il ne peut pas le lire et nomme l'écran qui le montre, avec les mots de vos menus dans la langue de votre profil. Une recherche sans résultat indique à Kad ce qu'il n'a pas cherché, pour que la réponse n'affirme pas que la fiche n'existe pas. Il en va de même pour un champ : le contexte d'une fiche porte ses champs principaux, et Kad lit la fiche complète avant de dire qu'un champ est vide. Les assistants connectés par MCP obtiennent les mêmes réponses.

## Artefacts et aperçus

Certaines réponses s'accompagnent de contenu supplémentaire qui ne trouve pas naturellement sa place dans le fil de discussion. Kadratis les appelle des **artefacts**.

Cas courants :

- Un long bloc de texte ou de markdown que Kad a préparé pour vous
- Une comparaison côte à côte **Avant / Après** d'un enregistrement que Kad souhaite mettre à jour
- Un brouillon d'import ou un ensemble de modifications nécessitant votre validation

Les artefacts s'ouvrent dans un panneau latéral à droite de l'espace de travail. Le panneau peut être ouvert ou fermé en cliquant sur le bouton d'onglet **Artefacts** sur le bord droit de l'écran.

Le panneau s'ouvre automatiquement lorsque :

- Un long aperçu arrive pendant une réponse en cours de diffusion
- Un aperçu en attente nécessite votre décision (ceux-ci ouvrent toujours le panneau, car vous devez agir dessus)

Pour les aperçus de modification en attente, le panneau propose deux boutons :

- **Approuver** : confirme la modification et permet à Kad de l'appliquer
- **Rejeter** : annule la modification. Kad indique que la modification a été rejetée et ne prépare rien à sa place. Si votre demande portait sur plusieurs modifications, il poursuit avec les autres.

Quand plusieurs aperçus sont en attente, **Tout approuver** et **Tout rejeter** agissent sur tous à la fois.

Un aperçu, et le message que Kad écrit après votre approbation ou votre rejet, sont dans la langue de votre profil (celle de votre navigateur si votre profil n'en fixe pas), avec les noms de champs et les valeurs des écrans. Une ligne budgétaire demandée avec un montant arrive en un seul aperçu : une seule approbation crée la ligne, sa version budgétaire de l'année et le montant.

Quand vous demandez une modification que Kad ne peut pas faire, comme supprimer un projet ou relancer le rapprochement des vulnérabilités, il le dit et nomme l'écran où vous pouvez la faire. Il ne prépare aucune autre modification à sa place.

Rien de ce qui modifie les données de Kadratis n'est appliqué en silence. L'aperçu est le point de contrôle.

## Indicateurs d'utilisation

Au-dessus du composeur, un petit indicateur montre ce qu'il reste du volume mensuel inclus :

- **Utilisation intégrée** : lorsque Kad s'exécute sur le modèle inclus Kadratis plutôt que sur l'un des modèles propres à votre organisation, cet indicateur montre combien de messages restent pour le mois en cours ainsi que la date de réinitialisation du quota. Un administrateur a confirmé ce modèle au préalable (voir [Paramètres Kad](ai-settings.md#confirmer-le-modele-inclus-kanap)). Lorsque la limite est atteinte, le composeur est désactivé et un texte d'aide invite les administrateurs à basculer vers un modèle qui leur est propre ; voir [Modèles IA](ai-models.md).

Les personnes qui peuvent ouvrir **Administration > Kad** voient aussi une fine barre sous le composeur, dès que la conversation compte au moins un échange. **Volume traité** additionne les tokens en entrée et en sortie de chaque message de cette conversation. Chaque question renvoie les messages précédents, si bien que le volume croît plus vite que le nombre de tours. **Contexte de la dernière requête** est l'entrée de la dernière question. La barre montre aussi les tokens en entrée et les tokens en sortie de la conversation.

## Conseils

- **Utilisez les préfixes pour plus de précision** : `@T-`, `@DOC-`, `@PRJ-`, `@REQ-`, `@INC-`, `@TEC-`, `@COMP-`, `@DEPT-`, `@SUP-`, `@CTCT-` correspondent directement aux références natives de Kadratis. C'est le moyen le plus rapide de diriger Kad vers un enregistrement précis et ils résistent au copier-coller car ils sont identiques à ce que vous voyez ailleurs dans l'application.
- **Les contrats aussi** : `@CTR-` désigne un contrat à Kad de la même façon, par exemple `@CTR-5`.
- **Démarrez une nouvelle conversation par sujet** : garder des questions sans rapport dans des conversations distinctes réduit la fenêtre de contexte, accélère les réponses et allège la facture de tokens. La liste des conversations est regroupée par date, ce qui vous permet de les retrouver facilement.
- **Approuvez et rejetez en connaissance de cause** : les aperçus sont la seule barrière entre Kad et vos données en production. Prenez la seconde nécessaire pour lire la comparaison avant de cliquer sur **Approuver**.
- **Arrêtez plutôt que d'attendre** : si Kad s'engage sur une mauvaise voie en cours de diffusion, cliquez sur le bouton **Arrêter** plutôt que d'attendre la fin. Vous économiserez des tokens et votre message suivant pourra corriger le tir.
- **Déposez les images directement** : glisser une capture d'écran sur le composeur est plus rapide que le sélecteur de fichiers, et le collage depuis le presse-papiers fonctionne également. Utilisez cette méthode pour décrire un problème d'interface ou demander à Kad de lire un graphique.
