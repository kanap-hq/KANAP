# Sécurité

La page Sécurité règle la durée pendant laquelle une session reste ouverte sans activité, la durée de validité des liens que Kadratis envoie par e-mail et la durée de conservation des événements de connexion dans le journal d'audit.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Installation → Sécurité**
- Route : `/admin/installation/security`
- Accès : sur une installation sur site, le rôle **Administrateur** avec accès à toutes les données ; sur le service hébergé, l'administrateur de la plateforme, sur l'hôte de la plateforme. Toute autre personne voit la page d'accès refusé.

Sur le service hébergé, les durées valent pour tous les espaces de travail de la plateforme.

## Sessions et liens

Chaque durée est un nombre entier et une unité : minutes, heures ou jours. Un champ vide utilise la valeur par défaut, affichée en gris. Une durée est enregistrée quand vous quittez le champ (le nombre et son unité ensemble) ou appuyez sur **Entrée**, sans redémarrage. **Échap** abandonne une modification pas encore enregistrée.

| Paramètre | Ce qu'il règle | Par défaut | Valeurs admises |
|-----------|----------------|------------|-----------------|
| **Inactivité avant déconnexion** | La durée pendant laquelle une session reste ouverte sans activité. Au-delà, la personne se reconnecte. | 4 heures | 15 minutes à 30 jours |
| **Lien de réinitialisation du mot de passe** | La durée de validité d'un lien pour choisir un nouveau mot de passe. La même durée s'applique au lien qui confirme la liaison d'un compte d'authentification unique à un compte existant. | 1 heure | 5 minutes à 7 jours |
| **Lien d'invitation** | La durée de validité du lien pour définir un mot de passe dans une invitation. | 7 jours | 1 heure à 30 jours |

Une valeur hors de ces bornes est refusée sous le champ et n'est pas enregistrée.

Réglez l'inactivité sur une durée plus longue que la durée de vie du jeton d'accès (`JWT_ACCESS_TOKEN_TTL`, 15 minutes par défaut). Avec une inactivité plus courte, une session peut se terminer avant que le navigateur ne la renouvelle, même pendant que la personne travaille.

### Ce que change une modification

Une nouvelle durée s'applique aux liens envoyés ensuite et à chaque session à son prochain renouvellement. Rien de ce qui est déjà ouvert ou envoyé ne change :

- Un lien déjà envoyé garde la durée avec laquelle il a été envoyé. L'e-mail qui le contient indique cette durée.
- Une session en cours prend la nouvelle inactivité à son prochain renouvellement, dans la durée de vie du jeton d'accès. Une session déjà inactive garde son échéance.
- La modification ne ferme aucune session.

## Conservation

**Événements de connexion** règle la durée pendant laquelle les événements de connexion et de session (connexion, échec de connexion, déconnexion, réinitialisation du mot de passe) restent dans le [journal d'audit](audit-log.md). La valeur par défaut est de 365 jours ; les valeurs admises vont de 30 à 3 650 jours. Les autres entrées du journal d'audit, y compris la modification de ce paramètre, ne sont pas concernées.

Le champ est enregistré quand vous le quittez. Une conservation plus courte que celle qui s'applique demande d'abord une confirmation : les événements plus anciens que la nouvelle conservation sont supprimés la nuit suivante, par la tâche `auth-event-retention` (voir [Tâches planifiées](scheduled-tasks.md)), et ne peuvent pas être récupérés. **Annuler** ou **Échap** garde la valeur enregistrée. Une conservation plus longue est enregistrée sans confirmation et ne fait rien revenir de ce qui a déjà été supprimé.

## Paramètres venant du fichier de configuration

Le fichier de configuration l'emporte. Quand il définit `JWT_REFRESH_TOKEN_TTL`, `PASSWORD_RESET_TTL` ou `INVITE_LINK_TTL`, le champ correspondant affiche la valeur du fichier, verrouillée, avec **Défini dans le fichier de configuration**. Une valeur qu'aucune unité ne contient en entier s'affiche en secondes. Pour la régler sur cette page, retirez la ligne du fichier et redémarrez Kadratis. Une valeur que le fichier définit mais que Kadratis ne peut pas lire (`0`, une durée négative, un format inconnu) est ignorée : le champ le signale, la valeur réglée sur cette page ou la valeur par défaut s'applique, et l'API écrit un avertissement `[CONFIG]` au démarrage. Les variables sont décrites dans [Configuration on-premise](on-premise/configuration.md#facultatif-avance).

La conservation des événements de connexion n'a pas de variable dans le fichier.

## Ce qui reste dans le fichier de configuration

- La durée de vie du jeton d'accès (`JWT_ACCESS_TOKEN_TTL`).
- Sur le service hébergé, le CAPTCHA des formulaires publics (`CAPTCHA_MODE` et les clés Turnstile).
- Les jours pendant lesquels une conversation Kad arrivée au terme de sa conservation est gardée avant sa suppression (`AI_RETENTION_PURGE_GRACE_DAYS`).

## Audit

Chaque modification est enregistrée dans le journal d'audit, avec les paramètres modifiés : les durées en secondes, la conservation en jours. Une confirmation annulée n'enregistre rien.
