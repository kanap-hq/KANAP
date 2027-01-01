# Manuel utilisateur Kadratis™

Bienvenue dans le manuel utilisateur Kadratis. Cette documentation couvre toutes les fonctionnalités disponibles pour les utilisateurs de la plateforme Kadratis.

## Prise en main

Kadratis aide les équipes IT et finance à gérer leur cartographie technologique, leurs budgets et leurs opérations. Utilisez le menu de navigation pour explorer les différents modules.

Votre navigateur retient le dernier onglet sur lequel vous avez cliqué, pour chaque type de fiche : après **Relations** sur une application, la prochaine application que vous ouvrez depuis une liste ou un lien dans Kadratis s'ouvre sur **Relations**, et les projets gardent leur propre onglet. Un lien partagé, ou un lien dans un e-mail ou une réponse de Kad, s'ouvre sur l'onglet qu'il indique, ou sur l'onglet principal (**Vue d'ensemble** sur la plupart des fiches), pour que tout le monde voie la même page.

Si vous souhaitez le chemin le plus court vers la productivité, commencez par les guides de prise en main rapide avant de vous plonger dans les pages de référence complètes.

## Premiers pas

Dix minutes par parcours, avec l'exemple Fromage & Co ou avec vos données :

- Budget IT : [découvrir avec l'exemple](first-steps/budget-example.md), [commencer avec mes données](first-steps/budget-own-data.md)
- Cartographie du SI : [découvrir avec l'exemple](first-steps/landscape-example.md), [commencer avec mes données](first-steps/landscape-own-data.md)
- Portefeuille : [découvrir avec l'exemple](first-steps/portfolio-example.md), [commencer avec mes données](first-steps/portfolio-own-data.md)

## Guides de prise en main rapide

- [Prise en main : vos 10 premières minutes dans Kadratis](fast-track/getting-started.md): Intégration du premier jour, configuration du profil, tableau de bord et concepts clés
- [Prise en main rapide du portefeuille : de la demande à la livraison](fast-track/index.md): Soumettez, analysez, évaluez, convertissez et livrez des initiatives
- [Prise en main rapide IT Ops : de l'application au serveur](fast-track/apps-and-assets.md): Documentez une application, ses environnements et ses actifs d'hébergement
- [Prise en main rapide des types de tâches : Run, Build et tâches](fast-track/task-types.md): Comprenez la différence entre les incidents, les problèmes, les demandes, les projets, les bugs et les tâches

## Modules

### Tableau de bord

- [Tableau de bord](my-dashboard.md): Vue d'ensemble personnelle avec des tuiles configurables et la section Budget (cliquez sur le logo Kadratis)

### Cartographie

**Applications**

- [Applications](applications.md): Documentez votre cartographie applicative
- [Utilitaires](utilities.md): Recensez les outils courants installés sur vos serveurs et surveillez leurs vulnérabilités
- [Interfaces](interfaces.md): Cartographiez les flux de données entre les applications
- [Carte des interfaces](interface-map.md): Visualisez les relations entre interfaces

**Infrastructure**

- [Sites](locations.md): Suivez les datacenters et les régions cloud
- [Actifs](assets.md): Gérez l'inventaire de l'infrastructure (serveurs, VM, conteneurs, instances cloud)
- [Technologies](technologies.md): Suivez les produits sur lesquels tournent vos applications, leurs versions et leur fin de support
- [Connexions](connections.md): Suivez les connexions réseau et système
- [Carte des connexions](connection-map.md): Visualisez la topologie des connexions

**Sécurité et risques**

- [Vulnérabilités](vulnerabilities.md): Traitez les vulnérabilités publiées des logiciels en service
- [Fins de support](end-of-support.md): Voyez ce qui atteint sa fin de support et ce que cela touche
- [Zones d'administration](administration-view.md): Voyez qui administre quoi : zones, points de contrôle, domaines et contrôleurs de domaine
- [Incidents](incidents.md): Enregistrez les incidents et ce qu'ils touchent

**Import de l'inventaire et paramètres**

- [Import de l'inventaire](inventory-import.md): Apportez les logiciels de vos serveurs avec leur version exacte, répondez à quelques questions, puis mettez à jour Kadratis
- [Paramètres de la cartographie](it-ops-settings.md): Configurez les valeurs des listes déroulantes et les catalogues
- [Synchronisation Netbox](netbox.md): Maintenez vos actifs alignés sur votre inventaire Netbox, à vérifier dans **Import de l'inventaire**

### Gestion du portefeuille

- [Tâches](tasks.md): Suivez les actions et les relances
- [Demandes](portfolio-requests.md): Capturez et évaluez les initiatives entrantes
- [Projets](portfolio-projects.md): Gérez les projets approuvés de bout en bout
- [Planification](portfolio-planning.md): Comparer les dates et la charge des projets
- [Contributeurs](portfolio-team-members.md): Suivez les compétences, les équipes et la capacité
- [Rapports](portfolio-reporting.md): Rapports de capacité et de charge de travail
- [Paramètres](portfolio-settings.md): Configurez les critères, les équipes et l'évaluation

### Connaissances

- [Connaissances](knowledge.md): Créez, gouvernez, reliez, relisez et exportez la documentation de travail

### Budget

- [Lignes budgétaires](budget-lines.md): Planifiez et suivez les lignes OPEX et CAPEX, leurs budgets et leurs ventilations
- [Contrats](contracts.md): Gérez les contrats fournisseurs et les renouvellements
- [Paramètres du budget](budget-operations.md): Paramètres budgétaires, opérations de gel, de copie et de réinitialisation
- [Devises](currencies.md): Devises de reporting et par défaut, taux de change
- [Geler le référentiel et copier les indicateurs annuels](master-data-operations.md): Verrouillez et reportez les indicateurs des sociétés et des départements
- [Rapports](reports.md): Générez des rapports budgétaires et de refacturation
- [Modèle de données du budget](budget-data-model.md): Objets, identifiants et fichiers du budget, pour une migration ou un outil de BI

### Référentiel

**Organisation**

- [Sociétés](companies.md): Gérez les entités société
- [Départements](departments.md): Organisez par structure de départements
- [Centres de coûts](cost-centers.md): Indiquez qui porte chaque ligne budgétaire

**Parties externes**

- [Fournisseurs](suppliers.md): Gérez les relations fournisseurs
- [Contacts](contacts.md): Suivez les personnes et les parties prenantes

**Finance**

- [Plan comptable](chart-of-accounts.md): Configurez les comptes financiers
- [Calendriers de jours ouvrés](working-day-calendars.md): Jours ouvrés de chaque mois, à partir des jours fériés d'un pays ou saisis à la main, pour les lignes au prix par jour
- [Dimensions analytiques](analytics.md): Configurez les dimensions de reporting

**Classification**

- [Processus métier](business-processes.md): Documentez la hiérarchie des processus métier

### Kad

- [Kad](ai-assistant.md): Posez des questions en langage naturel sur l'ensemble de vos données Kadratis

### Agents IA

- [Vue d'ensemble](agents-overview.md): Supervisez les agents qui surveillent votre centre de services
- [Espace de l'agent](agents-workspace.md): Surveillez, ajustez et configurez un agent
- [Approbations](agents-approvals.md): Examinez et approuvez les réponses et les mises à jour de tickets proposées
- [Activité](agents-activity.md): La chronologie d'audit de tout ce que les agents ont fait
- [Contexte partagé](agents-shared-context.md): Consignes de fond réutilisables pour vos agents

### Mon compte

- [Mon compte](my-account.md): Votre profil, votre mot de passe, vos notifications, l'apparence de l'application et vos applications connectées

### Administration

- [Administration](admin.md): Vue d'ensemble du menu Administration, de ses pages et de qui les ouvre
- [Utilisateurs](users.md): Créez, invitez, désactivez et importez les personnes qui utilisent Kadratis, et donnez-leur des rôles
- [Rôles](roles.md): Définissez ce que chaque rôle peut faire, et dupliquez les rôles intégrés
- [Accès aux données](data-access.md): Limiter une personne au budget et aux contrats de certaines sociétés ou de certains centres de coûts
- [Journal d'audit](audit-log.md): Consultez les modifications de données, les connexions et les exports avec des filtres, une vue détaillée et un export CSV ou Excel
- [Facturation](billing.md): Abonnement, offre, informations de facturation et factures
- [Authentification](authentication.md): Authentification unique avec Microsoft Entra ID ou votre propre serveur OpenID Connect, et synchronisation quotidienne de l'annuaire
- [Personnalisation](branding.md): Personnalisez le logo de votre tenant et les couleurs primaires en mode clair et sombre
- [Données d'exemple](sample-data.md): Découvrez Kadratis avec une entreprise fictive, puis effacez-la et repartez de zéro
- [Historique des fiches](record-history.md): Qui a modifié une fiche, quoi et quand, depuis son onglet Historique
- [Modèles IA](ai-models.md): Enregistrez les modèles IA utilisés par votre organisation, avec leurs tarifs, et désignez celui par défaut
- [Paramètres Kad](ai-settings.md): Choisissez le modèle utilisé par Kad, ainsi que les fonctionnalités de chat, la rétention et les clés MCP
- [Utilisation & coûts](ai-usage.md): L'utilisation de l'IA et les coûts réels du chat et des agents, par agent et par modèle
- [Intégrations](integrations.md): Connectez GLPI pour l'import de tickets, pour les agents et pour l'inventaire des logiciels
- [Tâches planifiées](scheduled-tasks.md): Consultez et gérez les tâches d'arrière-plan récurrentes
- [Tous les paramètres](all-settings.md): Toutes les pages de paramètres que vous pouvez ouvrir, sur un seul écran
- [Où se règle quoi](settings-map.md): Chaque page de paramètres par niveau, avec ses paramètres et le droit qu'il faut pour les modifier

### Déploiement et opérations

- [Déploiement on-premise](on-premise/index.md): Installation avec Docker Compose ou Kubernetes, configuration, exploitation, configuration des e-mails SMTP/Resend et authentification unique avec Microsoft Entra ID ou OpenID Connect

---

**Besoin d'aide ?** Contactez votre administrateur système ou visitez [kadratis.com](https://kadratis.com) pour plus d'informations.
