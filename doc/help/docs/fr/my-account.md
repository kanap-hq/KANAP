# Mon compte

Mon compte regroupe vos propres paramètres : votre profil, votre mot de passe, les notifications par e-mail que vous recevez, l'apparence de l'application et les applications connectées à votre compte. Ce que vous modifiez ici ne s'applique qu'à vous.

## Où la trouver

- Chemin : cliquez sur votre avatar (en haut à droite), puis sur **Mon compte**
- Route : `/settings`, avec une adresse par onglet :
    - `/settings/profile` (par défaut) : **Profil**
    - `/settings/security` : **Sécurité**, affiché quand votre compte a son propre mot de passe
    - `/settings/notifications` : **Notifications**
    - `/settings/appearance` : **Apparence**
    - `/settings/connected-apps` : **Applications connectées**, affiché quand MCP est proposé et que vous avez l'accès MCP (voir [Applications connectées](connected-apps.md))

L'adresse d'un onglet auquel vous n'avez pas accès ouvre **Profil**.

## Profil

Vos informations personnelles :

- **E-mail**, en lecture seule
- **Prénom** / **Nom**
- **Poste**
- **Téléphone professionnel** / **Téléphone mobile**
- **Langue** : la langue de l'interface, ou **Détection automatique (navigateur)**

Chaque champ s'enregistre de lui-même : un texte après une courte pause ou quand vous quittez le champ, la langue dès que vous la choisissez. L'état en haut à droite de la section indique **Enregistrement…**, puis **Enregistré**. Une valeur que le serveur refuse affiche son motif sous le champ, et le champ affiche de nouveau la valeur enregistrée.

Quand votre organisation se connecte avec Microsoft Entra ID et que votre compte vient de son annuaire, l'annuaire écrit vos nom et prénom, votre poste et vos téléphones. Ces champs sont en lecture seule, avec une icône qui indique **Géré par votre annuaire Microsoft**, même quand l'annuaire en laisse un vide. Modifiez-les dans votre annuaire Microsoft : Kadratis reprend les nouvelles valeurs à votre prochaine connexion. Vous gardez le choix de la langue.

Si votre compte n'a ni prénom ni nom, une petite fenêtre vous les demande après la connexion. **Plus tard** la masque dans ce navigateur. Vous pouvez modifier les deux ici à tout moment.

## Sécurité

Changez le mot de passe avec lequel vous vous connectez. L'onglet s'affiche quand votre compte a son propre mot de passe, y compris un compte lié à Microsoft ou à OpenID Connect. Il fonctionne que l'envoi d'e-mails soit configuré ou non sur votre installation.

1. Saisissez votre **Mot de passe actuel**
2. Saisissez le **Nouveau mot de passe**, de 8 caractères au moins, puis saisissez-le à nouveau dans **Confirmer le nouveau mot de passe**
3. Cliquez sur **Changer le mot de passe**

Quand le changement réussit, les champs se vident et **Mot de passe modifié.** s'affiche à côté du bouton. Vos autres appareils sont déconnectés dans les 15 minutes ; cet appareil reste connecté. Un lien de réinitialisation du mot de passe ou d'invitation qui vous a été envoyé avant le changement ne fonctionne plus. Les applications connectées et les clés API restent actives : pour les couper, utilisez [Applications connectées](connected-apps.md).

Un refus s'affiche sous son champ et conserve ce que vous avez saisi :

- le mot de passe actuel n'est pas correct
- le nouveau mot de passe fait moins de 8 caractères
- le nouveau mot de passe est le mot de passe actuel
- les deux nouveaux mots de passe ne sont pas identiques

Après cinq mots de passe actuels erronés en 15 minutes, le changement est refusé pendant 15 minutes. La connexion n'est pas concernée.

Chaque changement et chaque mot de passe actuel refusé est inscrit au [Journal d'audit](audit-log.md), sans le mot de passe.

## Notifications

Contrôlez quelles notifications par e-mail vous recevez.

**Bascule principale** : Activez ou désactivez toutes les notifications par e-mail avec le commutateur **Notifications par e-mail** en haut. Il est désactivé tant que vous ne l'activez pas : personne ne reçoit d'e-mail sans l'avoir demandé.

**Catégories par module** (chacune avec sa propre bascule activer/désactiver) :

| Module | Catégories de notifications |
|--------|-----------------------------|
| **Portefeuille** | Changements de statut, ajout à une équipe, changements d'équipe sur les éléments que vous pilotez, commentaires |
| **Tâches** | Assignation (comme responsable, demandeur ou observateur), changements de statut, commentaires |
| **Budget** | Alertes d'expiration, changements de statut, commentaires |
| **Technologies** | Vulnérabilités trouvées sur les technologies, et sur le logiciel suivi des applications, dont vous êtes responsable IT : à partir de la sévérité choisie pour l'espace de travail, ou connues comme exploitées. Affiché quand les vulnérabilités sont suivies |

Les **Alertes d'expiration** envoient un e-mail aux responsables d'un contrat, d'une ligne OPEX ou d'une ligne CAPEX 30, 14, 7 et 1 jour(s) avant ses dates : la prochaine date limite de résiliation d'un contrat, la fin d'un contrat qui ne sera pas reconduit (la fin de son terme, ou sa fin de validité si elle vient avant), la fin de validité d'une ligne OPEX ou CAPEX. Un contrat à reconduction tacite n'est pas averti de la fin de chaque terme. Seuls les responsables qui ont activé les notifications Budget et les **Alertes d'expiration** les reçoivent. La vérification a lieu chaque jour à 08h00 UTC. Chaque rappel est envoyé une seule fois par jour à chaque destinataire, même si la vérification s'exécute à nouveau ce jour-là, par exemple après un redémarrage.

Les **Notifications des technologies** envoient un e-mail aux responsables IT d'une technologie sur ses nouvelles vulnérabilités, et à ceux d'une application sur celles de son [logiciel suivi](applications.md#tracked-software), après la vérification qui les trouve. Un administrateur choisit la sévérité la plus basse envoyée dans les [Paramètres de la cartographie](it-ops-settings.md#vulnerabilities) : **Élevée** par défaut. Les mêmes paramètres désignent les personnes prévenues quand personne n'est responsable. Voir [Vulnérabilités](vulnerabilities.md#notifications-par-e-mail) pour ce qui est annoncé.

**E-mail de revue hebdomadaire** : Recevez un résumé périodique de votre activité et des éléments à venir. Configurez :
- **Jour de la semaine** (ex. : lundi)
- **Heure** (dans votre fuseau horaire)
- **Fuseau horaire**

Utilisez le bouton **Aperçu de l'e-mail** pour vous envoyer un e-mail de test et vérifier le format. Une semaine sans rien à signaler n'envoie pas d'e-mail, et l'aperçu le signale.

Chaque modification est enregistrée dès que vous basculez un commutateur ou changez une sélection. L'état en haut à droite de la page indique **Enregistrement…**, puis **Enregistré**. Une modification refusée par le serveur affiche sa raison en haut de l'onglet, et le commutateur ou la liste reprend la valeur enregistrée.

## Apparence

Choisissez **Clair**, **Sombre** ou **Système** (suit votre appareil). Le choix s'applique aussitôt, dans ce navigateur.

## Applications connectées

Les applications connectées à votre compte et vos clés API, chacune avec le bouton qui la coupe. **Créer une clé** crée une clé API pour un client MCP. Voir [Applications connectées](connected-apps.md).

## À propos de Kadratis

Ouvrez **À propos de Kadratis** depuis le menu utilisateur, sous **Déconnexion**. L'entrée du menu indique aussi la version. La fenêtre affiche :

- La version et le déploiement (cloud ou sur site)
- Sur le cloud, pendant un essai, les jours restants, avec un lien **Choisir un plan** pour les administrateurs de la facturation
- Pendant un essai, le parcours choisi à la première ouverture, avec **Changer**, et **Afficher les premiers pas** quand la tuile des premiers pas est masquée. Voir [Mon tableau de bord](my-dashboard.md#trial-first-steps)
- Des liens vers les notes de version de cette version, la documentation, kadratis.com et le code source (licence AGPL-3.0)
- Sur site, un lien vers le guide de mise à jour

**Support** indique où obtenir de l'aide :

- Sur le cloud, le support par e-mail est inclus. L'adresse du support ouvre un e-mail qui contient déjà la version, l'espace de travail, le déploiement et votre navigateur. **Copier les informations pour le support** copie les mêmes informations, à coller dans un message.
- Sur site, si vous avez un contrat de support, écrivez à la même adresse, avec le même e-mail prérempli et le même bouton de copie. Sinon, posez votre question dans GitHub Discussions ou signalez un problème dans GitHub Issues. Un dernier lien mène à l'offre de support.
