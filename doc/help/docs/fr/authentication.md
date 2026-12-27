# Authentification

Choisissez comment les personnes se connectent à votre espace de travail avec leur compte d'entreprise. Cette page existe dans chaque espace de travail, dans le cloud comme on-premise. Elle n'est pas accessible depuis l'hôte platform-admin.

Deux types de fournisseur sont disponibles :

- **[Microsoft Entra ID](#microsoft-entra-id)** : la connexion avec les comptes Microsoft, et une synchronisation quotidienne de l'annuaire.
- **[OpenID Connect](#openid-connect)** : la connexion avec votre propre serveur, par exemple Keycloak.

Un espace de travail en utilise un seul à la fois. Pour changer, déconnectez le premier, puis activez l'autre. Les mots de passe restent valables avec l'un comme avec l'autre.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Authentification**
- Route : `/admin/auth`
- Autorisation : `organization:reader` pour consulter. Chaque action nécessite `organization:admin`, `users:admin` et l'accès à toutes les données

Le niveau Lecteur ou Administrateur d'Organisation montre la connexion, les résultats de synchronisation, les boutons et l'interrupteur, inactifs. **Déconnecter** et **Synchroniser maintenant** n'apparaissent qu'aux personnes qui ont `users:admin` et l'accès à toutes les données. Les actions modifient les comptes de tout l'espace de travail, ou mènent à une synchronisation qui le fait : une connexion à un autre annuaire, suivie de la synchronisation, désactive les comptes liés que cet annuaire ne connaît pas. **Connecter**, **Reconnecter**, **Tester la connexion**, **Autoriser dans Microsoft Entra**, **Synchroniser maintenant**, l'interrupteur sous **Synchronisation de l'annuaire**, **Déconnecter** et toutes les actions de la carte **OpenID Connect** nécessitent Organisation au niveau Administrateur, `users:admin` et l'accès à toutes les données.

Sur une installation on-premise, la carte **Application Microsoft Entra** apparaît en dessous pour l'Administrateur avec l'accès à toutes les données, qui exploite l'installation. Personne d'autre ne la voit. Tant que rien n'y est saisi, la carte affiche **Non configuré** et le bouton **Configurer**.

## Microsoft Entra ID

Connectez Kadratis à votre tenant Microsoft Entra ID pour le SSO :

1. Cliquez sur **Connecter**
2. Connectez-vous avec un compte administrateur Microsoft
3. Accordez les autorisations demandées
4. Les utilisateurs peuvent maintenant se connecter avec leurs comptes Microsoft

## Statut SSO

La carte **Microsoft Entra ID** indique son état à droite :

- **Connecté à Contoso (contoso.com) depuis le 12 nov. 26** : le nom du répertoire Microsoft, le domaine du compte qui a établi la connexion, et le jour où elle l'a été. Sans le nom (Microsoft ne l'a pas donné), la ligne donne le domaine ; **Reconnecter** le complète. Pour une connexion établie avant que Kadratis ne les conserve, la ligne ne donne que ce qui est connu, jusqu'à **Connecté** seul. La carte montre aussi l'**Identifiant du répertoire (tenant)**, en lecture seule.
- **Non connecté** : personne ne se connecte avec Microsoft.
- **Non connecté : cet espace de travail se connecte avec Keycloak** : OpenID Connect est activé, sous le nom que vous lui avez donné. **Connecter** reste inactif tant que vous ne le déconnectez pas.
- **L'application Microsoft de cette installation n'est pas configurée** : l'installation n'a pas d'application Microsoft, ou pas ses quatre valeurs (voir [L'application Microsoft de l'installation](#lapplication-microsoft-de-linstallation)). La connexion avec Microsoft et la synchronisation de l'annuaire s'arrêtent. Un espace de travail connecté garde **Déconnecter** comme seule action.

## L'application Microsoft de l'installation

Sur une installation on-premise, la carte **Application Microsoft Entra** contient l'application que votre organisation a enregistrée dans Microsoft Entra pour Kadratis. Tous les espaces de travail de l'installation se connectent par elle. Les étapes pour l'enregistrer sont dans [SSO Microsoft Entra](on-premise/sso-entra.md).

| Champ | Où trouver la valeur |
|-------|----------------------|
| **ID d'application (client)** | Centre d'administration Microsoft Entra, **Inscriptions d'applications**, votre application, page **Vue d'ensemble**. |
| **Secret client** | **Certificats et secrets** de l'application. Copiez la colonne **Valeur**, affichée une seule fois à la création du secret. |
| **Autorité** | `https://login.microsoftonline.com/` suivi de l'**ID de l'annuaire (tenant)** de la page **Vue d'ensemble** de l'application. |
| **URI de redirection** | L'adresse à enregistrer dans l'application, sous **Authentification**, plateforme **Web**. Laissée vide, Kadratis utilise l'adresse de l'installation suivie de `/api/auth/entra/callback`, affichée en gris dans le champ. |

**Enregistrer** écrit les quatre valeurs et les applique aussitôt : le bouton **Se connecter avec Microsoft**, le menu et la carte **Microsoft Entra ID** suivent sans redémarrage. La connexion avec Microsoft fonctionne une fois les quatre connues. Le secret client n'est plus jamais affiché : un secret enregistré s'affiche en points avec **Remplacer**. Il est conservé pour l'autorité pour laquelle il a été saisi, donc une nouvelle autorité le redemande. Pour retirer l'application, videz tous les champs, choisissez **Enregistrer**, puis confirmez.

**Tester** vérifie les valeurs de la carte, enregistrées ou non, et n'enregistre rien :

- Quand l'autorité nomme votre annuaire, Kadratis demande à Microsoft un jeton de l'application. Cela vérifie l'ID et le secret ensemble. Une ligne verte indique **Microsoft a délivré un jeton à l'application**.
- Avec `organizations` ou `common` à la place de l'annuaire, Kadratis lit seulement l'autorité. Le secret est vérifié à la première connexion.
- En cas d'échec, la carte dit pourquoi (par exemple **Le secret client a expiré**), suivi du message de Microsoft lui-même.

Kadratis stocke le secret chiffré avec `SETTINGS_ENCRYPTION_SECRET`. Sans cette variable dans le fichier de configuration, la carte ne peut pas enregistrer de secret et le signale sous le champ. Si la clé de chiffrement change, le secret enregistré devient illisible et la carte le redemande.

Le fichier de configuration l'emporte. Dès qu'il définit l'une des variables `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` ou `ENTRA_REDIRECT_URI`, la carte affiche les valeurs du fichier, verrouillées, et nomme les variables qui manquent au fichier. **Tester** y fonctionne toujours. Pour régler les valeurs sur cette page, retirez ces lignes du fichier et redémarrez Kadratis.

Chaque enregistrement apparaît dans l'historique de la page et dans le journal d'audit, sans le secret.

## Actions

Ces actions sont sur la carte **Microsoft Entra ID**. Celles de l'autre carte sont dans [OpenID Connect](#openid-connect).

| Action | Description |
|--------|-------------|
| **Connecter** | Lancer le flux de configuration Microsoft Entra |
| **Reconnecter** | Relancer le flux de configuration (affiché lorsque déjà connecté) |
| **Tester la connexion** | Se connecter avec votre compte Microsoft pour vérifier la connexion (affiché une fois connecté) |
| **Déconnecter** | Retire la connexion. Chaque compte relié devient un compte local. Voir [Déconnexion](#deconnexion) |

Tant que l'espace de travail n'est pas connecté, **Se connecter avec Microsoft** sur la page de connexion est grisé, avec **La connexion avec Microsoft n'est pas configurée pour cet espace de travail.** au survol. Une installation sans connexion Microsoft n'affiche pas ce bouton. Quand OpenID Connect est activé, son bouton prend cette place.

## Déconnexion

**Déconnecter** ouvre une confirmation avec deux nombres : les comptes qui gardent leur mot de passe, et les comptes qui n'en ont pas et en créeront un avec **Mot de passe oublié** sur la page de connexion. Aucun e-mail ne leur est envoyé. Sur une installation sans e-mail, la seconde ligne indique qu'un administrateur définit leur mot de passe, comme décrit dans [Réinitialisation du mot de passe](on-premise/operations.md#reinitialisation-du-mot-de-passe). Si votre propre compte n'a pas de mot de passe, la confirmation vous en demande un (au moins 8 caractères).

La confirmation est la même pour Microsoft Entra ID et pour OpenID Connect. Après la déconnexion, chaque compte relié est un compte local : il garde le mot de passe qu'il a, et son historique enregistre le changement. Les sessions déjà ouvertes restent ouvertes. Pour Microsoft Entra ID, la synchronisation quotidienne de l'annuaire s'arrête et ne touche plus ces comptes. Pour OpenID Connect, les paramètres et le secret client sont supprimés.

Si vous connectez de nouveau l'espace plus tard, les comptes existants sont reliés de nouveau comme décrit dans [Connexion à la volée avec Microsoft](users.md#connexion-a-la-volee-avec-microsoft) et [Connexion avec OpenID Connect](users.md#connexion-avec-openid-connect).

## Synchronisation quotidienne de l'annuaire

Cette partie de la carte **Microsoft Entra ID** apparaît une fois le single sign-on connecté. Chaque nuit à 03h00 (heure du serveur), Kadratis actualise les noms, postes, téléphones, départements et sociétés depuis Microsoft Entra, actualise le responsable des personnes qui sont contributeurs, et désactive les comptes supprimés ou désactivés dans l'annuaire. Le dernier administrateur actif de l'espace de travail reste actif, même quand l'annuaire l'a supprimé ou désactivé : son compte devient un compte local, et il retrouve l'accès avec **Mot de passe oublié** sur la page de connexion.

Les départements et les sociétés sont rapprochés par leur nom des enregistrements qui existent déjà dans Kadratis. Rien n'est créé automatiquement. Les valeurs vides de l'annuaire n'effacent jamais ce qui est déjà stocké dans Kadratis.

La synchronisation nécessite une approbation unique par un administrateur Microsoft Entra. Tant qu'elle n'est pas accordée, le bloc affiche **Pas encore autorisé. Un administrateur Microsoft Entra doit autoriser Kadratis à lire les utilisateurs de l'annuaire.**

| État ou action | Signification |
|----------------|---------------|
| **Pas encore autorisé...** | Aucun administrateur Microsoft Entra n'a approuvé la synchronisation, ou l'autorisation requise manque dans l'enregistrement d'application. |
| **Autoriser dans Microsoft Entra** | Vous envoie vers la page d'approbation de Microsoft. Affiché tant que la synchronisation n'est pas autorisée. Vous revenez avec **Accès accordé. La première synchronisation est en cours.** |
| **Dernière synchronisation {date} : N comptes actualisés, N désactivés.** | Résultat de la dernière exécution réussie. |
| **Compte gardé actif (dernier administrateur) : {nom}** | L'annuaire a supprimé ou désactivé cette personne. Son compte reste actif, car elle est le dernier administrateur actif de l'espace de travail, et devient un compte local : **Mot de passe oublié** sur la page de connexion lui envoie un lien pour définir un mot de passe. Les synchronisations suivantes ne touchent plus ce compte. |
| **La dernière synchronisation a échoué : {message}** | La dernière exécution ne s'est pas terminée. Le message provient de Microsoft. |
| **Synchroniser maintenant** | Lance la synchronisation immédiatement au lieu d'attendre la nuit. Affiche **Synchronisation terminée : N comptes actualisés, N désactivés.** |
| **Une synchronisation est déjà en cours.** | Une autre synchronisation de l'espace de travail est en cours (celle de la nuit, ou celle lancée par un autre administrateur). **Synchroniser maintenant** ne fait rien ; réessayez une fois qu'elle est terminée. |
| L'interrupteur sous **Synchronisation de l'annuaire** | Active ou désactive la synchronisation quotidienne. Activée par défaut ; il s'enregistre seul. Désactivée, aucune synchronisation ne tourne pour l'espace de travail : ni celle de la nuit, ni la première après l'autorisation, et **Synchroniser maintenant** est inactif. La connexion par Microsoft continue de fonctionner. La ligne d'état affiche alors **Synchronisation quotidienne désactivée. La connexion par Microsoft continue de fonctionner.** Chaque changement figure dans l'historique de la page. |

Les étapes de configuration de l'enregistrement d'application Entra sont décrites dans [SSO Microsoft Entra](on-premise/sso-entra.md).

## OpenID Connect

La carte **OpenID Connect** connecte votre propre serveur. Les étapes, de Keycloak à la première connexion, sont dans [SSO OpenID Connect](on-premise/sso-openid-connect.md). **Guide de configuration** sur la carte ouvre la même page.

1. Cliquez sur **Configurer**, copiez l'**Adresse de retour** et déclarez-la sur votre serveur.
2. Remplissez **Nom affiché sur le bouton**, **Adresse du serveur**, **ID client** et **Secret client**.
3. Cliquez sur **Enregistrer et tester**, et connectez-vous sur votre serveur avec votre propre compte. Le test ne crée aucun compte et laisse votre session telle quelle.
4. Cliquez sur **Activer**. Le bouton **Se connecter avec** suivi du nom apparaît sur la page de connexion.

La carte affiche son état à droite :

| État | Ce qu'il signifie |
|------|-------------------|
| **Non configuré** | Aucun paramètre n'est enregistré. |
| **Non configuré : cet espace de travail se connecte avec Microsoft** | L'espace de travail se connecte avec Microsoft. Vous pouvez préparer les paramètres et les tester : **Activer** attend que Microsoft Entra ID soit déconnecté. |
| **Enregistré, pas encore testé** | Les paramètres sont enregistrés et attendent un test. |
| **Testé, pas encore activé** | **Activer** est disponible. |
| **Testé. Déconnectez Microsoft Entra ID pour l'activer** | Les paramètres sont prêts, et l'espace de travail se connecte encore avec Microsoft. |
| **Activé : les personnes peuvent se connecter avec Keycloak** | Le bouton est sur la page de connexion, avec le nom que vous avez donné. |
| **Connexion fermée jusqu'à la réussite d'un test des paramètres modifiés** | Les paramètres ont changé après l'activation de la connexion. Elle se rouvre d'elle-même dès qu'un test réussit. |
| **Le dernier test a échoué** | La carte donne la cause et ce qu'il faut faire. |

**Retirer** supprime des paramètres qui ne sont pas activés. **Déconnecter** arrête la connexion et rend locaux les comptes reliés. Voir [Déconnexion](#deconnexion).

Il n'y a pas de synchronisation de l'annuaire avec OpenID Connect : les noms restent modifiables dans Kadratis, et une personne qui part se désactive dans **[Utilisateurs](users.md)**.

## Limites de connexion

Kadratis limite les demandes de connexion répétées :

- **Connexion par mot de passe** : 60 demandes par minute depuis la même adresse IP. Après 5 échecs sur un compte depuis la même adresse IP en 15 minutes, ce compte ne peut plus se connecter depuis cette adresse pendant 15 minutes. Le même compte peut toujours se connecter depuis une autre adresse, et les autres comptes depuis la même adresse. Une connexion réussie remet le compteur à zéro.
- **Connexion avec Microsoft ou OpenID Connect** : 60 demandes par minute depuis la même adresse IP.

Les limites par adresse sont hautes parce que les collaborateurs d'une même organisation accèdent souvent à Kadratis depuis la même adresse sortante. Une fois une limite par adresse atteinte, la personne patiente une minute et réessaie. Derrière un reverse proxy, Kadratis compte l'adresse IP de chaque personne, tant que le proxy la transmet.

Les connexions et les échecs de connexion apparaissent dans le [Journal d'audit](audit-log.md). Quand 5 échecs bloquent un compte depuis une adresse, un échec de connexion avec le motif **Trop de tentatives de connexion** est enregistré. Réinitialiser le mot de passe avec **Mot de passe oublié** lève le blocage aussitôt. Les tentatives refusées pendant les 15 minutes qui suivent ne sont pas enregistrées, pas plus que les demandes bloquées par une limite par adresse.
