---
title: "Quitter Excel sans tout ressaisir : vos fichiers dans Kadratis en 15 minutes"
description: "L'inventaire applicatif, le budget et les contrats de la DSI vivent dans des classeurs Excel. Kad, l'agent IA de Kadratis, lit ces fichiers sans modification, rapproche les éventuels doublons et vous montre tout avant d'écrire. Le guide pas à pas."
date: 2026-12-07
topic: guides
features: [ai, it-landscape, budget]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: moving-off-excel-without-retyping
---

L'inventaire applicatif, le budget, les contrats : dans la plupart des DSI, ces données vivent dans des classeurs Excel, souvent depuis des années. C'est la première objection à l'essai d'un outil de gouvernance IT : « tout est dans Excel, on ne va pas tout ressaisir ».

Avec Kadratis, il n'y a rien à ressaisir ni à remettre en forme :

- Kad, l'agent IA de Kadratis, lit votre fichier tel qu'il est, avec vos noms de colonnes.
- Il l'importe, ou vous rend un classeur propre au format de Kadratis.
- Les doublons et les noms mal orthographiés sont rapprochés des fiches existantes, si vous avez déjà commencé à saisir des données.
- Tout le fichier est vérifié avant la moindre écriture.
- Excel peut rester un outil de travail : on exporte, on retouche, on réimporte.

Ce guide suit ces étapes dans l'ordre, avec un ordre de chargement recommandé pour démarrer.

## Kad lit votre fichier

![Dans Kad, un inventaire applicatif à en-têtes maison joint à la question « Import these applications. », la réponse de Kad et son aperçu : chaque colonne de l'import avec la colonne du fichier qu'elle lit, sa confiance et le nombre de valeurs lues.](/screenshots/blog/kad-import-inventory-2026-12-06.png)

Un import commence d'habitude par un travail ingrat : télécharger le modèle de l'outil, renommer ses colonnes, changer le format des dates, traduire les valeurs des listes. Kad fait ce travail à votre place.

**Joignez le classeur à la conversation.** Par le trombone, par glisser-déposer ou par collage, puis demandez : « Importe ces applications ». Kad lit les classeurs Excel (.xlsx) et les fichiers CSV.

**Interprétation des colonnes.** Kad fait correspondre « Nom appli », « Éditeur », « Resp. métier » ou « Mise en prod » aux colonnes de l'import, quels que soient leur nom, leur ordre et leur langue. Son aperçu montre, pour chaque colonne de l'import, la colonne du fichier qu'elle lit, la **Confiance** de Kad et le nombre de valeurs lues. Il liste aussi les colonnes laissées de côté, les valeurs qu'il n'a pas pu lire et ses **Suppositions**.

**Les valeurs sont converties.** Une date écrite 01/03/2027, un montant écrit 12 280,50, un oui ou un non, un statut écrit en français ou en anglais, un pays écrit par son nom : chaque cellule est lue comme l'import l'attend.

**Le modèle d'IA ne reçoit pas tout le fichier.** Il voit les en-têtes, le type de chaque colonne, les dix premières lignes et les valeurs qui se répètent. La lecture de toutes les lignes et leur vérification sont ensuite faites par l'application, pas par le modèle.

Voir [Importer un tableur](https://doc.kadratis.com/fr/ai-assistant/#importer-un-tableur) dans la page de Kad du manuel.

## Importer tout de suite ou récupérer le fichier converti

L'aperçu de Kad a deux sorties.

**Approuver** lance l'import avec vos propres droits : Kad n'écrit rien que vous ne pourriez écrire vous-même. L'aperçu montre ensuite ce qui a été créé et mis à jour, et l'onglet **Historique** de chaque fiche indique une modification faite par Kad pour vous.

**Télécharger le fichier (.xlsx)** rend votre fichier converti au format de Kadratis : les colonnes de l'import, vos valeurs telles que l'import les lit, une ligne par ligne de votre fichier. C'est utile quand le fichier doit encore être complété ou relu par quelqu'un d'autre : on le termine dans Excel, puis on l'importe par le bouton **Importer** de la liste.

**Dix-huit listes s'importent ainsi** : applications, actifs, projets, demandes, tâches, incidents, lignes budgétaires, contrats, fournisseurs, contacts, sociétés, départements, centres de coûts, comptes, valeurs des dimensions analytiques, processus métier, calendriers de jours ouvrés et liens des technologies.

**Le chemin d'import manuel est toujours là.** Chaque liste a son bouton **Importer**, avec **Télécharger le modèle**. Les principales proposent aussi **Télécharger un exemple** : un classeur rempli d'exemples, avec une feuille de notes qui dit ce que chaque colonne accepte.

## La détection des doublons

![La suite de la conversation, « Dell is Dell Technologies and Generix is Generix Group. Link them. », et le nouvel aperçu : les deux fournisseurs rapprochés avec Défaire, deux applications qui ressemblent à des applications existantes avec leurs trois choix, et les boutons Approuver, Rejeter et Télécharger le fichier (.xlsx).](/screenshots/blog/kad-import-lookalikes-2026-12-06.png)

Un fichier tenu à la main écrit « Dell » ici et « Dell Technologies » là, oublie un accent, nomme une nature de coût en anglais. Importé tel quel, il crée des fournisseurs et des applications en double.

**Les noms sont rapprochés des fiches existantes.** Un nom écrit avec d'autres majuscules ou d'autres accents retrouve sa fiche : « Fromagerie Leger » pour « Fromagerie Léger ». Pour un nom écrit autrement, comme « Dell » pour « Dell Technologies », Kad propose la fiche existante, de lui-même ou quand vous le lui dites, et l'aperçu signale ce rapprochement par **Proposé par Kad**.

**Chaque rapprochement se défait.** La vérification les liste sous **N valeurs rapprochées**, avec **Défaire** sur chacun. Défait, le nom est lu comme une valeur nouvelle.

**Une fiche déjà présente n'est pas créée deux fois.** Une application ou une ligne budgétaire du fichier qui ressemble à une fiche existante est écartée par défaut. L'aperçu la liste sous **Ressemble à une application existante**, et vous choisissez pour chacune, ou pour toutes : la laisser écartée, **Créer quand même** ou **Mettre à jour APP-12**. Un fichier importé deux fois ne crée rien : l'aperçu indique « Rien à importer. »

Voir [Noms des fiches](https://doc.kadratis.com/fr/csv-files/#names-of-records) dans le manuel.

## Tout est vérifié avant d'écrire

La crainte, avec un import, c'est le chargement à moitié fait : deux cents lignes créées, une erreur à la ligne 201, et un référentiel à nettoyer.

**La vérification lit tout le fichier.** C'est la même avec Kad (**Vérification de l'import**) et avec le bouton **Importer** de la liste (**Vérification préalable**). Elle compte les lignes à créer, à mettre à jour et inchangées, et les valeurs qui seront effacées.

**Chaque erreur donne sa ligne et sa colonne.** Le numéro est celui de la ligne dans votre fichier. Avec Kad, dites-lui ce que désigne une valeur, ou corrigez le fichier et joignez-le de nouveau : il prépare un nouvel aperçu.

**Tout ou rien.** Un fichier avec une seule erreur ne charge rien, et rien n'est écrit avant votre approbation.

**Une lecture ambiguë est signalée.** `01/03/2027` est le 1er mars en français et le 3 janvier en anglais. Quand une date ou un montant peut se lire de deux façons, la vérification indique comment elle a lu le fichier, avec un bouton pour changer la lecture.

Voir [Fichiers CSV et Excel](https://doc.kadratis.com/fr/csv-files/) dans le manuel.

## Le budget en un seul classeur

![La vérification d'un classeur budgétaire par le bouton Importer de la liste, Créer les fournisseurs manquants cochée : six lignes à créer, un avertissement sur un compte qui attend une saisie en quantité et prix, et deux valeurs rapprochées, « Logiciel » pour Software et « Matériel » pour Hardware.](/screenshots/blog/budget-file-check-2026-12-06.png)

Le budget est le fichier le plus travaillé de la DSI : une ligne par dépense, une colonne par année ou par mois.

**Un fichier unique pour OPEX et CAPEX.** La colonne `nature` dit le type de chaque ligne. Les montants se donnent en totaux annuels ou mois par mois, pour les cinq colonnes budgétaires : budget, révision, prévision, réalisé et atterrissage prévu (par défaut ; les colonnes sont paramétrables).

**Les fournisseurs manquants sont créés au chargement** si vous cochez **Créer les fournisseurs manquants**, une seule fois pour deux graphies du même nom. Les nouvelles valeurs des dimensions analytiques sont créées aussi, et une valeur écrite dans une autre langue est rapprochée : `Hardware` pour `Matériel`.

**Les valeurs qui sortent de l'ordinaire sont signalées.** Un montant dix fois supérieur ou inférieur à celui des lignes comparables, une date de début postérieure aux années des montants, une devise qui n'est pas celle de la société payeuse, un montant sur un compte qui attend une saisie en quantité et prix. Ce sont des avertissements : le chargement reste permis.

**Ce que le fichier ne crée pas.** Les sociétés, les comptes, les centres de coûts et les utilisateurs doivent exister avant le chargement. Une valeur inconnue est une erreur de ligne, qui dit où l'ajouter.

Voir [Charger un budget depuis un tableur](https://doc.kadratis.com/fr/budget-file/) dans le manuel. Une fois les lignes chargées, la série [Construire le budget de la DSI](/fr/blog/opex-expected-landing) prend le relais.

## Excel reste un outil de travail

Importer n'est pas un aller simple. Beaucoup de revues budgétaires se font dans un tableur, et il n'y a pas de raison que cela change.

**Exporter, retoucher, réimporter.** Chaque liste s'exporte en CSV ou en Excel. Au retour, Kadratis compare chaque cellule du fichier avec ce qu'il contient et n'écrit que ce qui a changé. Un fichier exporté puis réimporté tel quel ne change rien.

**Une règle pour toutes les cellules.** Une cellule vide garde la valeur enregistrée. Un `-` seul l'efface. Une colonne absente du fichier n'est jamais écrite : un fichier peut ne contenir que la référence des fiches et les colonnes à changer.

**Les changements faits entre-temps sont signalés.** Si quelqu'un a modifié une ligne budgétaire après votre export, la vérification la liste sous **Modifiés depuis l'export**, avec son auteur et sa date.

**Chacun dans son périmètre.** Une personne dont l'accès est limité à une société ou à un centre de coûts exporte les lignes qu'elle voit et ne modifie que celles de son périmètre. Une filiale travaille son fichier sans voir le budget du groupe.

Voir [Cellules vides et `-`](https://doc.kadratis.com/fr/csv-files/#empty-cells-and-clearing) dans le manuel.

## Quinze minutes, dans quel ordre

Une ligne budgétaire appelle généralement une société, un compte et un fournisseur. Il est donc plus efficace de charger dans un certain ordre.

**Pour une petite équipe, quatre étapes :**

1. **Le plan comptable.** Activez un modèle de plan standard (ils sont préchargés à la création de votre espace de travail), ou importez votre propre plan comptable.
2. **Les sociétés.** Une première société est créée automatiquement avec votre espace de travail.
3. **Le fichier budgétaire**, avec **Créer les fournisseurs manquants** cochée.
4. **L'inventaire applicatif**.

**Une organisation plus grande** ajoute, avant le budget, les utilisateurs, les centres de coûts, les fournisseurs et les valeurs des dimensions analytiques.

**Quinze minutes, pour quoi ?** Pour un fichier : le joindre, relire l'aperçu, approuver. Sur notre inventaire de démonstration de douze applications, Kad rend son aperçu en moins de vingt secondes ; le reste du quart d'heure est votre relecture. Reprendre tout le référentiel d'un groupe demande plus de temps, mais ce temps se passe à décider (quel doublon garder, quel compte retenir), pas à ressaisir.

**Chaque import laisse une trace.** Le journal d'audit enregistre le nom du fichier et le nombre de lignes, et l'**Historique** de chaque fiche dit par qui et quand elle a été créée ou modifiée.

Voir [Charger un budget complet](https://doc.kadratis.com/fr/budget-file/#charger-un-budget-complet) dans le manuel.

## Les limites

- **Formats supportés.** Les classeurs `.xlsx` et les fichiers CSV. Un ancien fichier `.xls` ou une feuille OpenDocument `.ods` est refusé, avec un message qui dit comment le réenregistrer.
- **Une seule feuille.** Kadratis lit uniquement la première feuille du classeur, et la vérification dit laquelle.
- **Taille.** 20 000 lignes par fichier, et 5 Mo pour un fichier joint à Kad.
- **Droits.** Il faut le droit d'importer dans la liste, en général le niveau Administrateur du module. Sans lui, Kad nomme le droit qui manque et ne prépare aucun aperçu.
- **Sans Kad.** Les utilisateurs importent depuis l'interface habituelle, bouton Importer.
- **Sans import.** Les sites, les interfaces et les connexions se saisissent à l'écran. Cela reste la solution la plus rapide pour quelques dizaines d'entrées et vous familiarisera avec l'interface de Kadratis.
- **Quantité et prix.** Le fichier budgétaire porte les totaux et les mois. Les lignes de calcul en quantité et prix se saisissent dans l'onglet **Budget** de la ligne.

## Pour essayer

Prenez un de vos classeurs, joignez-le à Kad et lisez l'aperçu : rien n'est écrit avant votre approbation. Un essai gratuit de 14 jours de notre version hébergée suffit, avec les données d'exemple du groupe fictif Fromage & Co pour voir les rapprochements à l'œuvre. Kadratis est entièrement open source : il s'installe aussi gratuitement sur vos propres serveurs.
