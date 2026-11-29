# Courriel

La page Courriel règle la façon dont Kadratis envoie ses messages : invitations, réinitialisations de mot de passe, notifications et synthèses. Sur une installation sur site, vous choisissez entre votre propre serveur SMTP et Resend. Sur le service hébergé, la page contient le compte Resend de la plateforme.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Installation → Courriel**
- Route : `/admin/installation/email`
- Accès : sur une installation sur site, le rôle **Administrateur** avec accès à toutes les données ; sur le service hébergé, l'administrateur de la plateforme, sur l'hôte de la plateforme. Toute autre personne voit la page d'accès refusé.

## Choisir le mode d'envoi

Sur une installation sur site, **Envoi par** propose **Serveur SMTP** et **Resend**. La carte du fournisseur choisi s'affiche en dessous. Rien ne change tant que vous n'avez pas enregistré cette carte : l'enregistrer en fait aussi le fournisseur qui envoie.

Quand rien n'est choisi et que le fichier de configuration ne définit aucun des deux fournisseurs, Kadratis n'envoie aucun courriel. Les invitations et les réinitialisations de mot de passe n'envoient alors rien : voir [Réinitialisation du mot de passe](on-premise/operations.md#reinitialisation-du-mot-de-passe) pour la solution de secours.

Le choix est masqué quand le fichier de configuration définit les variables d'e-mail : c'est alors le fichier qui choisit (voir [Paramètres venant du fichier de configuration](#parametres-venant-du-fichier-de-configuration)).

## La carte Serveur SMTP

Sur site uniquement. Les champs :

- **Adresse du serveur** : le nom d'hôte de votre serveur de messagerie ou de votre relais.
- **Port** : en général `587`, ou `465` avec TLS implicite. Vide signifie `587`.
- **TLS implicite** : activé pour le port `465`. Désactivé pour `587` et `25` : la connexion passe alors en TLS quand le serveur le propose. Il suit le port ; seul un mode contraire au port est conservé.
- **Nom d'utilisateur** et **Mot de passe** : le compte que le serveur accepte pour l'envoi. Laissez les deux vides pour un relais qui fait confiance au serveur Kadratis sans identification. Un mot de passe a besoin d'un nom d'utilisateur ; vider le nom d'utilisateur supprime le mot de passe enregistré.
- **Expéditeur** : l'adresse d'où partent les messages, sous la forme `Nom <adresse>`. Votre serveur de messagerie doit l'autoriser.

Chaque champ a une infobulle qui indique où trouver sa valeur.

Le mot de passe enregistré n'est jamais affiché. **Remplacer** ouvre le champ pour en saisir un nouveau ; **Échap** ou **Annuler** garde le mot de passe enregistré. Un mot de passe enregistré ne part que vers le serveur pour lequel il a été saisi : quand vous changez l'adresse du serveur, le port ou le mode TLS, la page vide le champ du mot de passe et vous demande de le saisir de nouveau avant d'enregistrer.

Pour retirer le serveur SMTP, videz **Adresse du serveur** et choisissez **Enregistrer**, puis **Retirer** dans la confirmation. L'adresse, le nom d'utilisateur, le mot de passe et l'expéditeur sont supprimés, la carte repart à **Jamais testé**, et aucun courriel ne part tant qu'aucun autre envoi n'est réglé.

## La carte Resend

- **Clé d'API** : dans votre compte Resend, page API Keys. Une clé avec l'accès à l'envoi suffit.
- **Expéditeur** : une adresse d'un domaine vérifié dans votre compte Resend (page Domains). Sans elle, le courriel part d'une adresse Kadratis.

La clé enregistrée n'est jamais affichée. **Remplacer** ouvre le champ pour en saisir une nouvelle, et **Échap** ou **Annuler** garde la clé enregistrée. Pour retirer la clé, choisissez **Remplacer**, laissez le champ vide, choisissez **Enregistrer**, puis **Retirer** dans la confirmation : aucun courriel ne part par Resend tant qu'aucune clé n'est réglée. L'expéditeur reste.

## Tester

**Tester** envoie un message à votre propre adresse de connexion, avec les valeurs de la carte, saisies ou enregistrées. Un essai n'enregistre rien : vous pouvez donc tester un nouveau mot de passe avant de l'enregistrer. Chaque personne a droit à cinq essais en dix minutes.

Une ligne verte indique que le message est parti : vérifiez votre boîte de réception. Quand le fichier de configuration définit `EMAIL_OVERRIDE`, le message part plutôt vers cette adresse de remplacement, et la ligne verte le signale. Quand l'essai échoue, la carte en donne la raison, par exemple :

- L'adresse du serveur est introuvable.
- Le serveur a refusé la connexion ou ne répond pas sur ce port.
- Le certificat du serveur n'est pas reconnu (voir [Certificats d'une autorité interne](on-premise/configuration.md#facultatif-certificats-dune-autorite-interne)).
- Le serveur a refusé le nom d'utilisateur ou le mot de passe.
- Le serveur a refusé l'adresse de l'expéditeur.
- Resend a refusé la clé d'API, ou le domaine de l'expéditeur n'est pas vérifié dans Resend.

Quand votre adresse de connexion est sur un domaine d'exemple (qui se termine par `.example`), l'essai n'envoie rien et le signale.

## Enregistrer

**Enregistrer** écrit la carte et l'applique aussitôt : le message suivant passe par les nouveaux paramètres, sans redémarrage. Chaque enregistrement est inscrit au journal d'audit, sans le mot de passe ni la clé.

## Paramètres venant du fichier de configuration

Le fichier de configuration l'emporte. Dès qu'il définit l'une des variables SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`), toute la carte Serveur SMTP est lue dans le fichier et affichée verrouillée. Il en va de même pour la carte Resend avec `RESEND_API_KEY` et `RESEND_FROM_EMAIL`. Une carte verrouillée indique ce qui manque au fichier, par exemple un expéditeur, et **Tester** y fonctionne toujours. Pour régler les valeurs sur cette page, retirez ces lignes du fichier et redémarrez Kadratis. Les variables sont décrites dans [Configuration sur site](on-premise/configuration.md#facultatif-e-mail-via-smtp-single-tenant-on-premise-uniquement).

## La clé de chiffrement

Kadratis stocke le mot de passe SMTP et la clé Resend chiffrés avec `SETTINGS_ENCRYPTION_SECRET`. Sans cette variable dans le fichier de configuration, la page ne peut enregistrer ni mot de passe ni clé, et le signale sous le champ ; les autres champs s'enregistrent quand même et **Tester** fonctionne toujours. Un mot de passe ou une clé enregistrés deviennent illisibles si la clé de chiffrement change : la carte demande alors de les saisir de nouveau. Une clé Resend illisible peut aussi être retirée : laissez son champ vide, choisissez **Enregistrer**, puis **Retirer**. Voir [Facultatif : fonctions d'IA](on-premise/configuration.md#facultatif-fonctions-dia) pour la variable.
