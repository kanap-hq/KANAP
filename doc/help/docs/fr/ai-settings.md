# Paramètres Kad

Cette page pilote l'[assistant de chat Kad](ai-assistant.md) : le modèle IA auquel il s'adresse, l'activation du chat et de l'API MCP, la durée de conservation des conversations, et les clés et connexions qui permettent aux clients MCP externes d'accéder à vos données. Chaque champ s'enregistre dès que vous le modifiez (voir [Enregistrement](#saving)). C'est un écran centré sur le chat. Les modèles eux-mêmes (fournisseurs, clés, prix) se définissent une fois pour toutes sur la page [Modèles IA](ai-models.md), et chaque [agent IA](agents-workspace.md) choisit son propre modèle dans son onglet Paramètres : rien de ce que vous changez ici ne modifie donc le fonctionnement des agents.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Intelligence artificielle → Kad**
- Route : `/admin/ai`
- Autorisation : `ai_settings:admin`
- Indicateur de fonctionnalité : nécessite que la surface des paramètres d'IA soit activée. Lorsqu'elle est désactivée, la page affiche un avis (« Les paramètres d'IA sont désactivés pour cette instance ») et aucun contrôle n'est disponible.

---

## Modèle

### Modèle utilisé par Kad

Un unique sélecteur décide quel modèle répond aux questions du chat :

- **Modèle par défaut (*nom*)** : le modèle par défaut de l'organisation défini sur la page [Modèles IA](ai-models.md), nommé pour que vous voyiez ce que vous obtenez. C'est la première option et la réponse habituelle : laissez le sélecteur ici et Kad suivra le modèle par défaut où que vous le déplaciez.
- **Modèle inclus Kadratis** : affiché à la place de l'option précédente lorsqu'aucun modèle par défaut n'est défini, sur le service hébergé. Kad fonctionne alors sur le modèle inclus dans votre abonnement, dans la limite de son volume mensuel de messages. Un administrateur confirme d'abord le fournisseur et le lieu où il traite les données : voir [Confirmer le modèle inclus Kadratis](#confirmer-le-modele-inclus-kanap).
- **Aucun modèle configuré** : affiché lorsqu'il n'y a ni modèle par défaut *ni* modèle inclus, c'est-à-dire le cas d'une installation on-premise. Notez que cette option continue d'afficher *Aucun modèle configuré* tant qu'aucun modèle n'a été marqué d'une étoile comme modèle par défaut de l'organisation, même si vous en avez déjà enregistré plusieurs : elle décrit le repli, pas votre registre.
- **N'importe quel modèle actif, par son nom** : épinglez Kad à un modèle précis, indépendamment du modèle par défaut. Les modèles archivés ne sont pas proposés.

Sur le service hébergé, une ligne sous le sélecteur indique *Kad n'utilise pas le modèle inclus de Kadratis.* quand l'option affichée fait fonctionner Kad sur l'un de vos modèles : le modèle par défaut, ou un modèle choisi par son nom. Elle suit le sélecteur. Sur la page [Modèles IA](ai-models.md), le modèle inclus affiche alors **Non utilisé** si aucun agent ne fonctionne dessus non plus.

Il y a donc deux façons de faire fonctionner le chat : marquer un modèle par défaut d'une étoile sur la page [Modèles IA](ai-models.md) et laisser ce sélecteur sur la première option, ou choisir ici un modèle par son nom. Épingler un modèle ici fonctionne qu'un modèle par défaut existe ou non.

L'icône d'aide à côté du libellé indique la page **Modèles IA**, d'où proviennent toutes les options de la liste. Il n'y a plus ici ni fournisseur, ni point d'accès, ni clé API à renseigner, ni commutateur multimodal distinct : la capacité du modèle à lire les images est une propriété du modèle, définie une fois pour toutes dans son éditeur.

### Confirmer le modèle inclus Kadratis { #confirmer-le-modele-inclus-kanap }

Sur le service hébergé, un administrateur confirme quel fournisseur reçoit vos données avant que Kad ou un agent n'utilise le modèle inclus. D'ici là, ils attendent.

Lorsque Kad, ou un agent sans modèle propre, s'exécuterait sur le modèle inclus, une ligne d'état apparaît dans la section **Modèle**. Elle nomme le fournisseur et le lieu où il traite les données, par exemple *Modèle inclus Kadratis : Anthropic (lieu de traitement : États-Unis)*. **À confirmer** ou **Confirmé** s'affiche à côté. Sous la ligne, vous voyez qui a confirmé et quand. Si Kad et tous vos agents utilisent des modèles que vous avez ajoutés, la ligne n'apparaît pas et il n'y a rien à confirmer.

Une confirmation couvre ce que ces fonctions envoient au fournisseur : les questions posées à Kad, les questions sur lesquelles travaillent les agents et les données Kadratis qu'ils lisent pour y répondre.

- **Confirmer** enregistre votre confirmation. Cela n'active pas Kad.
- **Activer le chat** demande la confirmation lorsqu'elle manque encore. Activez-le : une fenêtre affiche le fournisseur et le lieu de traitement avant tout enregistrement. **Confirmer et activer** enregistre la confirmation et active le chat. Si vous fermez la fenêtre, rien n'est enregistré et le chat reste désactivé. La fenêtre renvoie aussi vers la page [Modèles IA](ai-models.md), si vous préférez utiliser votre propre modèle.
- Tant que la confirmation manque, la page de Kad affiche une case à la place du champ de message. La cocher, en tant qu'administrateur des paramètres de Kad, enregistre la confirmation et active Kad. Voir [Kad](ai-assistant.md#included-model-acceptance).
- **Retirer** supprime la confirmation, après une seconde confirmation. Les fonctions d'IA qui utilisent le modèle inclus s'arrêtent jusqu'à ce qu'un administrateur confirme à nouveau. Kad reste activé et affiche un avis à ses utilisateurs.
- Une nouvelle confirmation est demandée lorsque le fournisseur, son adresse de connexion, le nom affiché ou le lieu de traitement change. Un nouveau modèle du même fournisseur n'en demande pas. Si le fournisseur change pendant que votre fenêtre est ouverte, elle affiche le nouveau et vous demande de le vérifier.
- Kad et les agents qui s'exécutent sur un modèle que vous avez ajouté n'ont besoin d'aucune confirmation. Les assistants externes connectés via MCP n'en dépendent pas non plus, car MCP n'envoie rien au modèle inclus.

Sur une installation on-premise, il n'y a pas de modèle inclus : cette section ne s'applique pas.

### Utilisation intégrée

Lorsque Kad tourne sur le modèle inclus Kadratis (aucun choix explicite, aucun modèle par défaut d'organisation), un bloc **Utilisation intégrée** apparaît dans la section **Modèle**, avec :

- Le nombre de **messages utilisés ce mois-ci** par rapport à la limite, avec une barre de progression qui passe à l'ambre au-delà des trois quarts et au rouge à l'approche du plafond
- La date de **réinitialisation** du volume
- Dans l'icône d'aide à côté de **Utilisation intégrée**, un rappel indiquant que l'utilisation de vos propres clés API supprime le plafond

Le chat et les agents de cet espace de travail se partagent le volume. Un message correspond à une question de chat ou à un ticket examiné par un agent. Les requêtes des assistants externes via MCP ne comptent pas. Un parc d'agents actif le consomme plus vite : si vous surveillez cette barre, surveillez aussi la page [Utilisation & coûts](ai-usage.md).

### État du fournisseur

Sous le sélecteur, **Fournisseur prêt** ou **Fournisseur incomplet** indique si le modèle vers lequel Kad se résout est réellement utilisable. Tant que seule la confirmation du modèle inclus manque, cette ligne est masquée et la ligne d'état ci-dessus la remplace.

Lorsqu'il manque quelque chose, une liste en dessous en donne les causes : un modèle incomplet, ou aucun modèle du tout. La correction se fait normalement sur la page [Modèles IA](ai-models.md) plutôt qu'ici.

---

## Fonctionnalités

La section **Fonctionnalités** active ou désactive les surfaces d'IA facultatives :

- **Activer le chat** : active ou désactive l'espace de chat intégré pour les utilisateurs finaux. Il ne peut pas être activé tant que la section **Modèle** affiche **Fournisseur incomplet** : la modification est refusée, le refus s'affiche sous le commutateur, et vous en corrigez les causes d'abord sur la page [Modèles IA](ai-models.md). Une confirmation manquante du modèle inclus fait exception : activer le chat ouvre alors la fenêtre de confirmation. Tant que le fournisseur est incomplet, seules deux modifications sont refusées : activer le chat, et choisir un modèle inutilisable. Tous les autres champs s'enregistrent normalement.
- **Activer MCP** : active ou désactive l'API MCP pour les clients externes. Elle n'attend pas la confirmation du modèle inclus. Les requêtes MCP ne comptent pas dans le volume mensuel inclus.
- **Recherche web** : permet à l'assistant de chat Kad d'effectuer des recherches sur le web. Cela nécessite une clé de recherche web sur l'installation. Sans clé, le commutateur est grisé et son icône d'information indique que la recherche web n'est pas disponible sur cette installation. Son activation s'enregistre aussitôt, sans test de la clé. Ce commutateur s'applique à l'**assistant de chat** et à **Compléter avec Kad** sur une [technologie](technologies.md). Les agents IA disposent de leur propre réglage de recherche web indépendant, dans l'onglet [Paramètres](agents-workspace.md) de chaque agent, qui repose sur la même configuration au niveau de l'instance.

---

## Conservation des conversations

- **Durée (jours)** : les conversations de chat et leurs messages plus anciens que cette valeur deviennent éligibles à un nettoyage automatique. Laissez le champ vide pour les conserver indéfiniment.

## Enregistrement { #saving }

Cette page n'a pas de bouton d'enregistrement. Un commutateur ou un choix s'enregistre dès que vous le modifiez. Un nombre s'enregistre un instant après la fin de la saisie, ou quand vous quittez le champ. L'en-tête de la page indique quand une modification est en cours d'enregistrement et quand elle est enregistrée.

Lorsque Kadratis refuse une modification, le champ affiche de nouveau la valeur enregistrée, avec la raison en dessous. Corrigez la cause et modifiez de nouveau le champ.

---

## Clé de recherche web et limites { #web-search-key-and-limits }

Sur une installation on-premise, un Administrateur dont l'accès n'est pas limité à une partie des données voit aussi deux blocs marqués *installation*. Ils s'appliquent à toute l'installation, toutes organisations comprises. Sur le service hébergé, l'administrateur de la plateforme les règle pour toutes les organisations, sur la page IA de la plateforme.

### Clé de recherche web

La carte **Clé de recherche web**, dans la section **Fonctionnalités**, contient la clé d'API Brave Search qu'utilise la recherche web. Vous la trouvez dans le tableau de bord de l'API Brave Search, page **API Keys**.

- **Tester** lance une recherche avec la clé saisie, ou avec la clé enregistrée si le champ est vide, et affiche le résultat.
- **Enregistrer** stocke la clé. Une fois une clé enregistrée, le commutateur **Recherche web** peut être activé.
- Pour retirer une clé enregistrée, cliquez sur **Remplacer**, laissez le champ vide et cliquez sur **Enregistrer**.
- Quand la clé vient de `BRAVE_SEARCH_API_KEY` dans le fichier de configuration, le champ est verrouillé et seul **Tester** reste. Pour définir la clé ici, retirez cette ligne du fichier et redémarrez Kadratis.
- Sans `SETTINGS_ENCRYPTION_SECRET` (voir [Fonctions d'IA](on-premise/configuration.md#facultatif-fonctions-dia)), Kadratis ne peut pas stocker de clé et la carte l'indique.

### Réponses et images des tickets

La section **Réponses et images des tickets** règle trois valeurs :

| Champ | Plage | Par défaut |
|---|---|---|
| **Longueur maximale d'une réponse de Kad (jetons)** | 1 024 à 128 000 | 16 384 |
| **Images analysées par ticket** | 1 à 10 | 5 |
| **Taille maximale d'une image d'un ticket (Mo)** | 1 à 50 | 20 |

Une réponse qui atteint la longueur maximale s'arrête là, et Kad le signale après ce qu'il a écrit. Le raisonnement du modèle compte dans cette longueur : une valeur basse peut ne laisser aucune place à la réponse elle-même.

Un champ vide utilise la valeur par défaut, affichée en gris. Une valeur hors de sa plage n'est pas enregistrée : la plage s'affiche sous le champ. Une valeur définie dans le fichier de configuration (`AI_CHAT_MAX_TOKENS`, `AI_AGENT_VISION_MAX_IMAGES`, `AI_AGENT_VISION_MAX_IMAGE_BYTES`) s'affiche verrouillée, avec *Défini dans le fichier de configuration* en dessous.

### Ce que la recherche web envoie à Brave

Chaque recherche web appelle `https://api.search.brave.com/res/v1/web/search` avec la clé et les mots de la recherche, et rien d'autre venant de Kadratis. Avant leur envoi, les mots :

- sont coupés à 256 caractères ;
- sont débarrassés des identifiants internes : identifiants d'enregistrements, références métier comme `PRJ-3`, `REQ-1`, `DOC-12` ou `T-4`, adresses e-mail, et noms d'hôtes ou d'actifs comme `srv-paris-01` ;
- ne partent pas si la recherche ne contient plus aucun mot une fois ces éléments retirés.

Une recherche s'arrête après 5 secondes. La clé n'est jamais écrite dans un journal.

---

## Clés et connexions MCP

Les assistants externes et les IDE accèdent à Kadratis via le Model Context Protocol (MCP), avec les mêmes données que Kad. Ils se connectent de deux façons :

- **Connexion** (OAuth) : Claude, Claude Desktop, Claude Code, ChatGPT et Grok se connectent à Kadratis avec le compte de l'utilisateur. Personne ne crée ni ne copie de clé. Voir [Connecter un client MCP](#connecting-an-mcp-client).
- **Clé API** : une clé à longue durée de vie pour Cursor, les scripts et tout autre client MCP capable d'envoyer un en-tête.

### Connexion ou clé API { #connection-or-api-key }

| | Connexion (OAuth) | Clé API |
|---|---|---|
| Pour | Chaque personne qui utilise un assistant IA avec son propre compte Kadratis | Un script, un outil partagé ou un client qui ne peut pas se connecter |
| Clients | Claude (claude.ai), Claude Desktop, Claude Code, ChatGPT, Grok | Claude Code, Cursor, les scripts, tout client MCP capable d'envoyer un en-tête `Authorization` ou `X-API-Key` |
| Mise en place | Collez l'adresse du serveur dans le client, connectez-vous à Kadratis, cliquez sur **Autoriser** | Une personne qui peut ouvrir cette page crée une clé ; le secret est collé dans le client |
| Lit avec | Les accès de la personne qui s'est connectée | Les accès de la personne qui a créé la clé |
| Durée de vie | Renouvelée sans intervention pendant 90 jours, ou moins si la **Durée de vie maximale de la clé (jours)** est plus courte. Ensuite, l'utilisateur se connecte à nouveau | Jusqu'à sa révocation, ou jusqu'à la **Durée de vie maximale de la clé (jours)** |
| Réseau | HTTPS. Claude, Claude Desktop, ChatGPT et Grok : Kadratis joignable depuis Internet. Tous les clients : Kadratis atteint l'hôte du client en HTTPS (`claude.ai`, `chatgpt.com` ou `grok.com`) | Le client atteint Kadratis. Fonctionne dans un réseau privé, y compris en HTTP simple |
| Limites | Uniquement les clients qui publient un document de métadonnées client : Claude, ChatGPT et Grok | Refusée par les connecteurs personnalisés de Claude et Claude Desktop. Un secret à stocker en sécurité, à renouveler et à révoquer |

Sur le service hébergé, Kadratis est déjà joignable depuis Internet en HTTPS : les connexions fonctionnent sans rien à configurer. Sur une installation on-premise, voir [Connecter des assistants IA via MCP](on-premise/configuration.md#connecting-ai-assistants-over-mcp) pour savoir quoi ouvrir.

Les deux modes partagent le reste :

- **Activer MCP** doit être actif (voir **Fonctionnalités** plus haut).
- Les mêmes [outils](#outils-disponibles) en lecture seule, dans la limite des droits d'accès de la personne derrière la clé ou la connexion.
- Une limite de 60 requêtes MCP par minute pour chaque clé et chaque connexion. Au-delà, les requêtes sont refusées avec un en-tête `Retry-After` qui indique le nombre de secondes à attendre.
- Le même [journal MCP](#mcp-journal).

La section **Clés et connexions MCP** présente un bouton **Créer une clé** (tant que MCP est activé, pour les personnes qui ont l'accès MCP, voir plus bas), l'**Adresse du serveur** à laquelle les clients se connectent (avec un bouton de copie), le plafond **Durée de vie maximale de la clé (jours)** et un tableau avec **Libellé**, **Type**, **Personne**, **Créé**, **Expire**, **Dernière utilisation** et **Statut** (**Active** ou **Révoquée**).

La colonne **Type** indique **Clé API** ou **Connexion**. Une ligne de connexion affiche le nom de l'application et l'hôte vers lequel elle revient, par exemple *Claude · claude.ai*. Une clé API affiche son préfixe à côté de son libellé, par exemple *Portable · abcd1234*. **Personne** nomme qui a créé la clé ou approuvé la connexion.

### Créer une clé

Les clés se créent sur cette page, par les personnes qui peuvent l'ouvrir et ont aussi l'accès MCP (`ai_mcp:reader`, ou Administrateur) : **Créer une clé** n'apparaît que pour elles, et seulement tant que **Activer MCP** est actif. Quand MCP est désactivé, une ligne de la section indique qu'aucune clé ne peut être créée ; les clés existantes restent listées et peuvent toujours être révoquées. Une clé lit avec les accès de la personne qui l'a créée : une clé créée par un administrateur lit tout ce qu'un administrateur voit. Traitez-la comme le mot de passe de cette personne, et préférez une connexion quand chaque utilisateur peut se connecter. Une personne qui a l'accès MCP crée aussi ses propres clés dans **Mon compte** → [Applications connectées](connected-apps.md#cles-api).

1. Cliquez sur **Créer une clé**.
2. Saisissez un **Libellé** descriptif (par exemple « Cursor sur mon portable »). **Créer** reste désactivé tant qu'aucun libellé n'est saisi.
3. Cliquez sur **Créer**. Kadratis génère un secret à usage unique qui commence par `kanap_mcp_`. Un refus s'affiche dans le dialogue.
4. Copiez le secret immédiatement. Il n'est affiché qu'une seule fois et ne pourra pas être récupéré par la suite.
5. Si vous utilisez Claude Code avec une clé, copiez la **Commande Claude Code** affichée sous la clé. Elle contient déjà l'adresse du serveur et la clé.
6. Cliquez sur **Terminé**. Fermer le dialogue, avec **Terminé** ou Échap, retire le secret de l'écran : le prochain **Créer une clé** commence une nouvelle clé.

Le champ **Durée de vie maximale de la clé (jours)** limite la durée de vie de toute clé nouvellement émise, quelle que soit la valeur demandée. Il limite aussi la durée d'une connexion. Laissez-le vide pour aucune limite d'expiration. Il s'enregistre tout seul, comme les autres champs de la page.

### Révoquer une clé ou une connexion

Cliquez sur le bouton **Révoquer** (une clé barrée, ou un lien rompu pour une connexion) au bout d'une ligne active, puis confirmez. La boîte de dialogue nomme la clé ou l'application. Une clé révoquée cesse de fonctionner immédiatement. Une connexion révoquée coupe l'accès de l'application immédiatement, et l'utilisateur doit la connecter à nouveau. Les lignes révoquées restent dans le tableau à des fins d'audit. Révoquer une ligne déjà révoquée ne change rien : elle garde sa première date de révocation.

Les utilisateurs peuvent aussi révoquer leurs propres clés et déconnecter leurs propres applications dans leur onglet [Applications connectées](connected-apps.md).

### Qui peut se connecter

- **Activer MCP** doit être actif (voir **Fonctionnalités** plus haut).
- L'utilisateur a besoin du rôle **AI MCP User**, ou d'un rôle qui donne l'accès MCP en lecture.
- L'accès est en lecture seule. Un client voit exactement ce que l'utilisateur voit dans Kadratis, et rien de plus. Pour une clé, cet utilisateur est la personne qui l'a créée.

### Connecter un client MCP { #connecting-an-mcp-client }

Chaque client a besoin de l'**Adresse du serveur** : votre adresse Kadratis suivie de `/api/ai/mcp`, par exemple `https://acme.kadratis.com/api/ai/mcp`. La section **Clés et connexions MCP** de cette page l'affiche, avec un bouton de copie. Les utilisateurs qui ne peuvent pas ouvrir cette page reprennent l'adresse de Kadratis dans leur navigateur et y ajoutent `/api/ai/mcp`.

Chaque clé ou application connectée accepte jusqu'à 60 requêtes par minute. Au-delà, le serveur refuse la requête et le client peut réessayer une minute plus tard.

#### Claude et Claude Desktop { #connecting-claude }

1. Ajoutez Kadratis comme connecteur personnalisé : dans Claude, ouvrez **Settings > Connectors** et cliquez sur **Add custom connector**.
2. Collez l'adresse du serveur. Si Claude demande comment se connecter, choisissez **Sign in now** et **Use Claude's published identity**. **Register automatically** ne fonctionne pas avec Kadratis, et aucun identifiant client ni secret n'est nécessaire.
3. Validez. Claude ouvre la page de connexion Kadratis. Connectez-vous avec votre mot de passe ou par authentification unique.
4. Kadratis affiche *Claude demande à lire vos données Kadratis*. L'écran indique ce que Claude peut faire (lire ce que vous voyez, dans la limite de vos droits d'accès), l'hôte vers lequel il revient, ainsi que le compte et l'espace de travail avec lesquels vous êtes connecté. Si le compte n'est pas le vôtre, cliquez sur **Ce n'est pas vous ?** pour vous connecter avec un autre.
5. Cliquez sur **Autoriser**. Claude est connecté. **Refuser** ferme la demande et rien n'est connecté.

Claude Desktop utilise les mêmes connecteurs que claude.ai : ajoutez le connecteur dans l'un ou l'autre. Claude appelle Kadratis depuis les serveurs d'Anthropic : l'adresse du serveur doit donc être joignable depuis Internet en HTTPS.

Sur une installation auto-hébergée, un administrateur peut partager un lien qui ouvre la boîte de dialogue **Add custom connector** avec le nom et l'adresse déjà remplis. Remplacez la fin par l'adresse de votre serveur, encodée pour une URL (`:` devient `%3A`, `/` devient `%2F`) :

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.example.com%2Fapi%2Fai%2Fmcp
```

#### Claude Team et Enterprise

Un Owner de l'organisation ajoute le connecteur personnalisé une seule fois, avec l'adresse du serveur, pour toute l'organisation Claude. Chaque membre clique ensuite sur **Connect** sur le connecteur et se connecte avec son propre compte Kadratis. Chaque membre ne voit que ses propres données Kadratis.

#### Claude Code

Ajoutez le serveur sans clé :

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp
```

Lancez ensuite `claude mcp login kanap`, ou utilisez simplement le serveur : Claude Code ouvre votre navigateur sur la page de connexion Kadratis, puis sur le même écran que ci-dessus. Le navigateur revient vers votre propre ordinateur : Kadratis n'a donc pas besoin d'être joignable depuis Internet. Votre ordinateur atteint Kadratis en HTTPS, et Kadratis atteint `claude.ai` en HTTPS.

#### ChatGPT et Grok { #connecting-chatgpt-grok }

ChatGPT et Grok se connectent de la même façon que Claude.

1. Ajoutez Kadratis comme serveur MCP personnalisé, avec l'adresse du serveur :
    - **ChatGPT** : ajoutez un serveur MCP personnalisé ou une application personnalisée. Le menu dépend de votre offre et de votre espace de travail, et un administrateur de l'espace de travail doit parfois l'autoriser d'abord. Voir [Developer mode and MCP apps in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).
    - **Grok** : ouvrez `grok.com/connectors`, cliquez sur **New Connector**, puis sur **Custom**. Sur Grok Business et Enterprise, un administrateur de l'équipe ajoute d'abord le connecteur dans la console xAI. Voir [Grok connectors](https://docs.x.ai/grok/connectors).
2. Connectez-vous à Kadratis avec votre mot de passe ou par authentification unique.
3. Kadratis affiche le même écran que pour Claude, avec le nom de l'application et l'hôte vers lequel elle revient (`chatgpt.com`, `grok.com` ou `console.x.ai`).
4. Cliquez sur **Autoriser**.

ChatGPT et Grok appellent Kadratis depuis leurs propres serveurs : l'adresse du serveur doit donc être joignable depuis Internet en HTTPS. Kadratis lit aussi la description publique de chaque application sur `chatgpt.com` ou `grok.com` en HTTPS.

#### Se souvenir de cette application

La case **Se souvenir de cette application** est cochée par défaut. Si elle reste cochée, la connexion suivante de la même application par le même utilisateur est plus rapide :

- Claude Code, qui revient vers votre propre ordinateur, est autorisé sans aucun écran.
- Claude, Claude Desktop, ChatGPT et Grok affichent un écran court avec un seul bouton **Continuer**.

Décochez la case pour voir l'écran complet à chaque fois. Déconnecter l'application efface ce choix.

Une connexion reste active d'elle-même jusqu'à 90 jours, ou moins si la **Durée de vie maximale de la clé (jours)** est plus courte. Ensuite, l'utilisateur se connecte à nouveau.

#### Cursor, scripts et autres clients

Ces clients utilisent une clé API (voir [Créer une clé](#creer-une-cle)). La clé est envoyée dans l'en-tête `Authorization: Bearer kanap_mcp_...` de chaque requête. Les clients qui ne peuvent pas définir cet en-tête peuvent utiliser `X-API-Key: kanap_mcp_...` à la place. La clé doit être active et non expirée.

Dans Cursor, ajoutez un serveur distant (HTTP) dans `mcp.json` :

```json
{
  "mcpServers": {
    "kanap": {
      "url": "https://acme.kadratis.com/api/ai/mcp",
      "headers": { "Authorization": "Bearer kanap_mcp_..." }
    }
  }
}
```

Claude Code accepte aussi une clé, par exemple sur une machine sans navigateur, ou quand Kadratis ne peut pas atteindre `claude.ai` :

```bash
claude mcp add --transport http kadratis https://acme.kadratis.com/api/ai/mcp --header "Authorization: Bearer kanap_mcp_..."
```

### Outils disponibles

Le serveur MCP est en lecture seule. Un client peut rechercher et lire vos données, sans rien pouvoir modifier. Une clé ou une connexion dispose des dix-neuf outils ci-dessous, et de vingt lorsque la recherche web est activée pour votre organisation. Une personne ne voit que les outils des données que son rôle lui permet de lire.

| Outil | Ce qu'il fait |
|---|---|
| `search_all` | Recherche tous les types d'enregistrements par mot-clé |
| `describe_entity_filters` | Liste les filtres disponibles pour un type d'enregistrement |
| `query_entities` | Liste les enregistrements qui correspondent à des filtres |
| `aggregate_entities` | Compte ou totalise des enregistrements, regroupés par un champ |
| `get_filter_values` | Liste les valeurs possibles d'un filtre |
| `get_application_classification_catalog` | Lit les niveaux de classification des applications : criticité, durée maximale d'interruption admissible, vagues de reprise |
| `get_entity_detail` | Lit un enregistrement en entier |
| `get_entity_context` | Lit les enregistrements liés à un enregistrement |
| `get_entity_comments` | Lit les commentaires d'un projet ou d'une tâche |
| `get_record_history` | Lit l'historique d'une fiche, tel que le montre son onglet Historique |
| `get_roadmap` | Lit la feuille de route du portefeuille : fins calculées et charge planifiée |
| `search_knowledge` | Recherche dans la base de connaissances |
| `get_document` | Lit un document de la base de connaissances, avec ses modifications non publiées pour une personne qui peut le modifier |
| `list_help_topics` | Liste les pages et les sections du manuel utilisateur |
| `read_help_section` | Lit une page ou une section du manuel utilisateur, avec son lien |
| `find_setting` | Trouve les pages de paramètres les plus susceptibles de contenir un paramètre, avec leur chemin de menu, les mots de la question que chacune ne mentionne pas, si la personne peut l'ouvrir et la modifier, et le droit qu'il lui faut |
| `search_cve_names` | Trouve les produits publiés sur CVE.org par nom ou par éditeur, avec les entrées correspondantes du catalogue de technologies et les technologies qui les suivent déjà |
| `get_software_inventory` | Lit l'inventaire logiciel : ce qui a été trouvé sur les serveurs, ce qui attend une décision et ce que l'application écrirait. Pour les personnes qui administrent l'infrastructure |
| `get_vulnerability_updates` | Liste les mises à jour à faire face aux vulnérabilités, la première à faire en tête : la version vers laquelle aller, ce qu'elle corrige, ce qui reste à confirmer ou ouvert, les serveurs et les applications. Disponible quand les vulnérabilités sont suivies |
| `web_search` | Recherche sur le web, lorsque la recherche web est activée pour votre organisation |

Lorsqu'un client se connecte, le serveur lui indique quel espace de travail il lit, qu'il ne fait que lire, qu'il lit avec les droits de la personne derrière la clé ou la connexion, comment rechercher (centres de coûts, calendriers, dimensions et contributeurs compris), où lire les taux de change, et quelles données il ne lit pas (journal d'audit et agents IA). Il ne lit les rôles et les paramètres d'accès aux données que pour une personne qui administre les utilisateurs et accède à toutes les données. Il lui indique aussi de chercher où se règle un paramètre avec `find_setting`, et de répondre aux questions sur l'utilisation de Kadratis à partir du manuel utilisateur.

Un appel refusé par le serveur revient avec sa cause, pour que l'assistant puisse l'expliquer : un outil inconnu, un outil qui modifierait des données, un outil que la clé n'autorise pas, ou des données que la personne ne peut pas lire.

## Journal MCP { #mcp-journal }

Le **Journal MCP**, replié en bas de la page, liste chaque appel d'outil fait par les clients MCP de votre organisation, du plus récent au plus ancien :

- **Date**
- **Personne** : le propriétaire de la clé ou de la connexion
- **Clé ou connexion** : le nom de la clé, ou l'application et son domaine pour une connexion (*Claude · claude.ai*). *Clé supprimée* quand la clé n'existe plus
- **Outil**
- **Résultat** : **Réussi**, **Refusé** ou **Échoué**, avec la cause à côté d'un refus ou d'un échec (par exemple *Le serveur est en lecture seule*, *La clé n'autorise pas cet outil*, *Clé révoquée*)
- **Durée** : un tiret quand elle est inconnue

Filtrez la liste par **Personne**, **Clé ou connexion** et **Résultat**, chacun avec une ou plusieurs valeurs cochées, et par **Période** (dernières 24 heures, 7 derniers jours, 30 derniers jours ou toute la période). Elle affiche 25 appels par page. Utilisez **Précédent** et **Suivant** pour passer d'une page à l'autre.

Cliquez sur une ligne pour voir les arguments envoyés par l'appel, raccourcis. Pour un refus ou un échec, la ligne montre sa raison ; sa cause complète s'affiche pour l'auteur de l'appel et pour un Administrator. Les valeurs secrètes apparaissent comme *Masqué*.

Le journal enregistre aussi les appels faits avec une clé ou une connexion révoquée ou expirée, ou dont le propriétaire ne peut plus se connecter. Il ne conserve jamais de clé ni de jeton.

---

## Conseils

- **Laissez Kad sur le modèle par défaut, sauf raison contraire.** Épingler le chat à un modèle précis signifie qu'il cesse de suivre le modèle par défaut de l'organisation. C'est utile lorsque le chat et les agents ont réellement besoin de modèles différents, gênant sinon.
- **Le volume de chat est facile à sous-estimer.** La page [Utilisation & coûts](ai-usage.md) valorise chaque message de chat aux tarifs enregistrés avec lui ; un assistant très sollicité sur un modèle coûteux s'y voit bien avant d'apparaître sur une facture.
- **Un modèle vision est un besoin des agents, pas du chat.** Si vos agents de tri doivent lire les captures d'écran des tickets, cela relève de *leur* modèle : voir **Comprend les images** sur la page [Modèles IA](ai-models.md).
- **Préférez les connexions pour Claude.** Chaque personne se connecte avec son propre compte et lit avec ses propres accès, donc personne ne partage de clé. Gardez les clés pour les clients qui en ont besoin, renouvelez-les, et utilisez **Durée de vie maximale de la clé (jours)** pour imposer un plafond qu'aucune requête ne peut dépasser.
- **Définissez une fenêtre de conservation.** Conserver les conversations indéfiniment est pratique jusqu'à ce que la base de données devienne volumineuse ou qu'une revue de conformité demande combien de temps le contenu du chat est conservé : 90 ou 180 jours constituent un point de départ courant.
- **GLPI se configure ailleurs.** La connexion au système de ticketing sur laquelle travaillent vos agents se configure sous **Administration → Intégrations**, et non ici. Voir [Intégrations](integrations.md).
