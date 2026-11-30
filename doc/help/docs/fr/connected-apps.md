# Applications connectées

L'onglet **Applications connectées** liste les applications qui peuvent lire vos données Kadratis en votre nom, comme Claude, Claude Desktop, Claude Code, ChatGPT ou Grok. C'est là que vous voyez ces accès et que vous les coupez.

## Où la trouver

- Chemin : cliquez sur votre avatar (en haut à droite), puis sur **Mon compte**, puis sur l'onglet **Applications connectées**
- Route : `/settings/connected-apps`
- Affiché quand MCP est activé pour votre espace de travail et que vous avez l'accès MCP (le rôle **AI MCP User**, ou un rôle qui l'inclut)

## Applications connectées

Chaque ligne affiche :

- Le nom de l'application et l'hôte vers lequel elle revient, par exemple *Claude · claude.ai*
- La date à laquelle vous l'avez connectée
- La date et l'heure auxquelles elle a lu vos données pour la dernière fois

Une application ne lit que ce que vous voyez dans Kadratis, dans la limite de vos droits d'accès. Elle ne peut rien modifier.

Pour couper un accès, cliquez sur **Déconnecter** et confirmez. L'application perd l'accès immédiatement. Pour l'utiliser à nouveau, reconnectez-la depuis l'application. La déconnexion efface aussi le choix **Se souvenir de cette application** fait lors de la connexion.

Quand vous n'avez aucune application connectée et aucune clé API, l'onglet affiche une ligne et un lien vers les instructions. Pour connecter une application, voir [Connecter un client MCP](ai-settings.md#connecting-an-mcp-client).

## Clés API

Sous les connexions, l'onglet liste vos propres clés API MCP actives, avec leur libellé, leur préfixe, leur date de création, et la date et l'heure de leur dernière utilisation.

Pour créer une clé, cliquez sur **Créer une clé** en haut de l'onglet, donnez-lui un libellé, puis copiez la clé et la commande Claude Code : la clé n'est affichée qu'une fois. Le bouton s'affiche tant que MCP est activé pour votre espace de travail. La liste n'affiche ensuite que le préfixe de la clé.

Pour arrêter une clé, cliquez sur **Révoquer** et confirmez. Tous les clients qui utilisent la clé perdent l'accès immédiatement, et cette action est irréversible. Les administrateurs voient et révoquent aussi les clés sur la page [Paramètres Kad](ai-settings.md#cles-et-connexions-mcp).
