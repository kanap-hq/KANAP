---
title: "Quel modèle d'IA pour Kad ? Huit modèles au banc d'essai"
description: "Nous avons posé 76 questions de DSI à Kad, l'assistant de Kadratis, avec huit modèles d'IA et trois fois chacun. Du modèle le plus cher à celui qui tourne sur une carte graphique grand public : les résultats, les prix et les limites du test."
date: 2026-12-28
topic: self-hosting
features: [ai]
author: Friedrich
authorRole: Fondateur, DSI
draft: false
translationKey: kadratis-bench-v1
---

Quel modèle d'IA choisir pour interroger son système d'information ? Les classements généraux aident peu : ils ne disent pas si un modèle sait retrouver un contrat, additionner un budget ou reconnaître qu'il manque une donnée. Nous avons donc construit notre propre test, le **Kadratis bench v1**, et nous y avons soumis huit modèles.

## Kad, l'assistant de Kadratis

Kad est l'assistant IA de Kadratis. Il répond à vos questions sur vos applications, votre budget, vos contrats, vos projets, vos vulnérabilités et vos incidents. Pour cela, il interroge vos données avec des outils, dans la limite de vos droits. Quand vous lui demandez une modification, il prépare un aperçu : rien n'est enregistré ou modifié avant votre approbation.

![Dans Kad, une demande de modification d'une tâche : deux aperçus préparés, avec les boutons Approuver et Rejeter.](/screenshots/feature-plaid-preview-2026-11-09.png)

Kad n'est pas lié à un modèle. Il est pensé pour s'appuyer sur tous les modèles d'IA, qu'ils soient cloud ou auto-hébergés ; cela nous permet de faire un vrai test comparatif et d'évaluer les performances d'une large plage de modèles.

## Kadratis bench v1

Le test compte 76 questions, réparties en 58 conversations et posées à Kad dans l'environnement d'une entreprise fictive, Fromage & Co. Elles sont formulées comme le feraient un DSI, un contrôleur de gestion, un responsable sécurité ou un chef de projet. La plupart sont en français, les autres en anglais, en allemand et en espagnol. Elles vont de la lecture d'une fiche à la note de synthèse. Par exemple :

- « Combien nous coûte Salesforce ? »
- « Quelles applications critiques n'ont pas eu de test de reprise depuis plus d'un an ? »
- « Si le serveur qui héberge CheeseTrack tombe, quelles applications et quels processus sont touchés ? »
- « Prépare une note pour le comité de direction : budget 2026, contrats à décider dans les 90 jours, failles critiques. »

Chaque modèle a passé le test trois fois, soit 228 réponses par modèle et 1 824 au total, les 27 et 28 décembre 2026 sur Kadratis 26.12.4.

**La notation est volontairement sévère.** Une réponse est réussie seulement si tout est bon : les chiffres, les références, la langue, l'aperçu préparé et chaque donnée. Par exemple, pour le coût de Salesforce, le bon total ne suffit pas : il faut aussi dire qu'il recouvre deux applications et un module. Une réponse juste mais incomplète est considérée comme un échec.

## Les résultats

![Taux de réussite des huit modèles, avec la fourchette probable de chacun : de 94,7 % pour Sonnet 5.6 à 79,8 % pour Mistral 5 Nano. Les fourchettes des quatre premiers se chevauchent, celles des quatre derniers aussi.](/screenshots/blog/kadratis-bench-v1-fr-2026-12-28.png)

| Modèle | Réponses réussies | Réponses fausses | Durée médiane | Coût par message |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 94,7 % | 3 | 9 s | 0,082 USD |
| Claude Opus 5.6 | 93,4 % | 0 | 10 s | 0,195 USD |
| DeepSeek V4.1 Flash | 91,7 % | 2 | 7 s | 0,005 USD (0,010 en heures pleines) |
| Mistral 5 Flash | 91,2 % | 3 | 11 s | 0,013 USD |
| Claude Sonnet 5.5 | 86,4 % | 1 | 8 s | 0,065 USD |
| Muse Glimmer 1.5 30B, en local | 85,5 % | 2 | 62 s | pas de coût d'API |
| Claude Haiku 5.5 | 81,1 % | 7 | 9 s | 0,012 USD |
| Mistral 5 Nano | 79,8 % | 4 | 9 s | 0,007 USD |

Une réponse est comptée « fausse » quand elle passe à côté de la demande ou contient une erreur bloquante. Les autres échecs sont des réponses partielles.

**Trois groupes se dessinent.** Les quatre premiers entre 91 % et 95 % de réussite, le milieu du pack avec Sonnet 5.5 et Muse Glimmer, autour de 85 %, et la queue de peloton avec Haiku 5.5 et Mistral 5 Nano, dans les 80 %.

**Les écarts de prix sont beaucoup plus importants :** dans le groupe de tête, un message coûte 20 à 40 fois plus cher avec Opus 5.6 qu'avec DeepSeek, selon l'heure.

## Analyse

### Muse Glimmer 1.5 : la très bonne surprise

Ce modèle de Meta a tourné sur une Radeon RX 9070 de 16 Go, une carte graphique grand public. Pour y tenir, il est fortement compressé : version **GSQ-RCO IQ3_S**, au format GGUF. Il réussit pourtant 85,5 % des réponses, contre 81,1 % pour Haiku 5.5. Le poussin du comparatif fait mieux qu'un modèle commercial en ligne ! Il lit très bien les fiches et ne commet aucune faute pour préparer une modification.

Son défaut est la lenteur : 62 secondes en médiane, environ sept fois plus que les autres, et près de 10 minutes pour la réponse la plus longue. C'est malheureusement difficilement envisageable en production ; mais avec une carte graphique plus puissante, cela devient une vraie opportunité ! Ses points faibles : il est aussi moins à l'aise pour rédiger et pour raisonner sur les dates.

### Mistral 5 Flash : la bonne surprise européenne

Mistral 5 Flash obtient 91,2 %, à mi-chemin entre Sonnet 5.5 et Sonnet 5.6. C'est excellent ! Il coûte aussi 5 fois moins cher. Il est très bon en synthèse (23 réponses réussies sur 24) et sans faute sur les dates. En revanche, il est moins sûr pour filtrer des listes (33 sur 42), et il lui arrive de glisser un mot étranger dans une phrase en français (si si).

Le modèle est public : vous pouvez l'héberger vous-même, à condition de disposer d'une « vraie » petite plateforme IA (plusieurs DGX Spark, par exemple). Deux points d'attention cependant :

- Sa [licence](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/main/LICENSE.md) impose un contrat commercial aux très grands groupes.
- Il est encore en préversion publique et cela autorise Mistral, d'après ses conditions, à entraîner ses modèles sur les données envoyées à son API, même si vous activez l'option de confidentialité sur la plateforme ([conditions de Mistral](https://legal.mistral.ai/terms/commercial-terms-of-service), [règles des préversions](https://docs.mistral.ai/inference/model-lifecycle)). Si vous hébergez le modèle vous-même, vous n'êtes pas concerné.

### DeepSeek V4.1 Flash : le meilleur rapport qualité-prix

DeepSeek est dans le groupe de tête pour un demi-centime de dollar par message. C'est aussi le plus rapide en médiane, et l'un des plus réguliers. Son point faible est la synthèse (18 sur 24), où une affirmation fausse se glisse parfois dans un texte par ailleurs juste. Son prix double aussi aux heures pleines, qui couvrent une partie de la matinée européenne en semaine.

Il faut noter que Kad gère imparfaitement l'historique avec l'API DeepSeek : dans 7 suites de conversation sur 54, une partie des résultats déjà lus a été perdue, ce qui a peut-être coûté deux réponses à ce modèle, qui aurait été encore mieux placé.

Les données traitées par l'API de DeepSeek le sont en Chine, et les conditions de confidentialité ne sont pas adaptées à un environnement professionnel. Mais ses poids sont publics, sous [licence MIT](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). Si vous avez les serveurs pour l'héberger (même ordre de grandeur que Mistral 5 Flash), c'est le premier modèle que nous vous conseillons d'essayer.

### Claude Opus 5.6 : plus cher, pas meilleur ici

Opus 5.6 coûte 2,4 fois plus cher que Sonnet 5.6, sans gain mesurable dans ce test. Il reste excellent : c'est le seul modèle à n'avoir donné aucune réponse fausse, et le meilleur pour filtrer des listes (41 sur 42). Mais il oublie par exemple, à chaque passe, la fin de support de SAP dans une synthèse de sécurité. Un modèle plus lourd et plus cher n'est donc pas forcément un meilleur choix pour un environnement bien cadré comme Kadratis.

### Claude Sonnet 5.6 : le plus régulier

Il obtient le meilleur score et des résultats identiques aux trois passes, sans une seule erreur en synthèse. Sonnet 5.5, au même tarif, a notamment été pénalisé par la langue : il a répondu en français à une question en anglais 14 fois sur 21, ce que Sonnet 5.6 ne fait jamais.

Mais Sonnet 5.6 reste très cher comparé aux modèles Flash de Mistral ou de DeepSeek, et se justifie essentiellement si vous recherchez la meilleure qualité et la meilleure régularité.

### Claude Haiku 5.5 : rapide, à surveiller

Le petit modèle d'Anthropic répond en moins de 19 secondes 9 fois sur 10 et filtre bien les listes. Mais c'est aussi lui qui a donné le plus de réponses fausses (7), avec des erreurs sur les dates. Il suffira néanmoins pour des interactions simples, à un coût équivalent à Mistral Flash.

### Mistral 5 Nano : la petite déception

Mistral 5 Nano est très bon marché mais trop irrégulier : 56, 61 ou 65 réponses réussies sur 76 selon la passe. Seize questions sur 76 changent de résultat d'une fois à l'autre. Lui aussi est en préversion publique et pose donc les mêmes problèmes de confidentialité par l'API que son grand frère. Mais peut-être que la version finale résoudra ces problèmes et en fera un challenger solide : non seulement c'est l'un des moins chers en API, mais c'est aussi un modèle facile à auto-héberger avec de bonnes performances !

## Ce que les modèles ont en commun

**L'erreur à surveiller est l'oubli.** Sur 1 824 réponses, aucune ne contient de référence inventée d'application, de contrat ou de projet, et les autres inventions sont rares. Une omission, elle, se voit moins. Dans ce test, une synthèse de sécurité a passé sous silence 14 failles déjà exploitées, et une liste d'incidents ouverts a oublié l'incident majeur en cours.

**Aucune modification n'a été faite sans approbation.** Nous l'avons contrôlé dans la base de données à la fin de chaque passe, pour les huit modèles.

**La difficulté dépend de la tâche.** Tous les modèles savent lire une fiche. Les synthèses, les listes à filtrer et la rédaction font la différence.

| Tâche | Du score le plus bas au plus haut |
| --- | --- |
| Lire une fiche | 32 à 36 sur 36 |
| Chiffrer le budget | 32 à 39 sur 42 |
| Filtrer une liste | 30 à 41 sur 42 |
| Faire une synthèse | 16 à 24 sur 24 |
| Rédiger un document (3 questions seulement) | 3 à 9 sur 9 |

**Le cache joue un rôle clé.** De 92 à 96 % des tokens lus viennent du cache du fournisseur, facturé bien moins cher. Sans lui, les 76 questions coûteraient 42 USD avec Sonnet 5.6, au lieu de 6 !

## Les limites de ce test

- **Le correcteur est l'un des modèles testés.** Opus 5.6 a noté les réponses, y compris les siennes et celles de trois autres modèles de la même famille. Mais nous avons fait renoter 76 réponses à l'aveugle : aucun résultat n'a changé.
- **Des contrôles ont été ajustés.** Quelques contrôles automatiques trop stricts ont été corrigés après lecture des échecs, avec la même règle pour tous. Ces corrections ont apporté 4 réponses à Sonnet 5.6, 2 à Sonnet 5.5 et à DeepSeek, 1 à Opus 5.6 et à Mistral 5 Flash.
- **Un seul jeu de données, surtout du français.** Le test reste confiné à l'univers Kadratis, des données fictives, et il se fait essentiellement en français. Peut-être que cela favorise légèrement les modèles Mistral.
- **Un seul réglage par modèle.** Effort de raisonnement moyen pour les modèles Claude, réglage par défaut pour les autres (High pour DeepSeek et les modèles Mistral, xhigh pour Glimmer). Un autre réglage peut changer la qualité, la vitesse et le prix.
- **Les coûts sont calculés** avec les tokens consommés et les tarifs publics d'[Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), de [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) et de [Mistral](https://docs.mistral.ai/inference/pricing) le 28 décembre 2026. Les questions se suivaient rapidement, ce qui favorise le cache : un usage plus espacé coûterait plus cher.
- **Les durées sont indicatives.** Celles de Glimmer en particulier ne valent que pour notre machine d'essai et ne peuvent être extrapolées à d'autres environnements.

## Quel modèle choisir ?

| Votre priorité | À essayer d'abord |
| --- | --- |
| Garder les données chez vous, avec des moyens limités | Muse Glimmer 1.5 30B vous offrira une excellente qualité mais vous demandera de la patience |
| Garder les données chez vous, avec des serveurs adaptés | DeepSeek V4.1 Flash ou Mistral 5 Flash |
| Un fournisseur européen | Mistral 5 Flash, mais attention aux conditions de confidentialité tant que le modèle est en préversion |
| Le rapport qualité / prix | DeepSeek V4.1 Flash, mais en évitant l'API officielle et le traitement des données en Chine |
| Qualité et régularité, sans considération de budget | Claude Sonnet 5.6 |

Kadratis ne vous impose aucun modèle. Si vous l'hébergez, vous choisissez votre fournisseur ou votre propre serveur, et vous pouvez en changer à tout moment : la page [Modèles IA](https://doc.kadratis.com/fr/ai-models/) du manuel explique comment faire. Sur notre cloud, un modèle est préconfiguré avec un nombre élevé de messages inclus, et vous pouvez aussi connecter le vôtre pour étendre l'usage ou maîtriser complètement la chaîne Kad.

Les modèles évoluent vite et ce banc est une première version. Nous le rejouerons régulièrement au fur et à mesure des actualités. D'ici là, nous espérons que ces résultats vous aideront à faire le bon choix !

Kadratis est open source et s'essaie gratuitement, [en ligne](/fr/trial/start) ou sur vos serveurs. Essayez Kad !
