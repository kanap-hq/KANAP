# Tâches planifiées

La page Tâches planifiées liste tous les jobs récurrents en arrière-plan que Kadratis exécute selon une planification cron : nettoyages, synchronisations périodiques, e-mails de synthèse, application de la rétention, etc. Depuis cette page, vous pouvez mettre en pause un job, modifier sa planification, le déclencher à la demande et inspecter l'historique de chaque exécution récente.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Installation → Tâches planifiées**
- Route : `/admin/installation/scheduled-tasks` (l'ancienne adresse `/admin/scheduled-tasks` y mène)
- Accès : sur une installation sur site, le rôle **Administrateur** avec accès à toutes les données ; sur le service hébergé, l'administrateur de la plateforme, sur l'hôte de la plateforme. Toute autre personne voit la page d'accès refusé.

## La liste des tâches

La page est un tableau unique qui se rafraîchit automatiquement toutes les 15 secondes, vous pouvez donc le laisser ouvert pendant que vous regardez un job se terminer.

**Colonnes** :

- **Nom** : l'identifiant interne de la tâche (par exemple `purge-stale-conversations`), avec en dessous un court résumé de ce que fait la tâche
- **Planification** : l'expression cron, dans un champ modifiable. Les motifs courants sont écrits en clair sous le champ (« Tous les jours à 3h », « Toutes les 15 minutes », « Dimanches à 4h »).
- **Activé** : active ou désactive la tâche sans modifier la planification
- **Dernière exécution** : quand la tâche a démarré pour la dernière fois, avec en dessous la durée de cette exécution (`ms`, `s` ou `m` selon la longueur)
- **Statut** : indicateur coloré pour la dernière exécution : **Réussie**, **Échouée**, **En cours** ou **Jamais exécutée**
- **Actions** : contrôles par ligne (voir ci-dessous)

Les modifications s'enregistrent d'elles-mêmes. Le haut de la page indique **Enregistrement…** puis **Enregistré**, ou **Non enregistré** quand une modification a été refusée.

### Modifier une planification

Tapez une expression cron standard à 5 champs (`minute heure jour-du-mois mois jour-de-la-semaine`) dans le champ **Planification**.

- La planification est enregistrée un instant après la fin de la saisie, quand vous quittez le champ ou quand vous appuyez sur **Entrée**.
- Une expression refusée par le serveur n'est pas enregistrée : le motif s'affiche sous le champ, qui montre de nouveau la planification précédente. La tâche continue de s'exécuter selon celle-ci.
- Un champ vide n'est pas enregistré.

Lorsque l'expression correspond à un motif connu, le libellé en langage naturel s'affiche sous le champ.

### Activer et désactiver une tâche

Basculez le commutateur **Activé** pour mettre en pause ou reprendre une tâche. Les tâches désactivées cessent de s'exécuter selon la planification cron mais peuvent toujours être déclenchées manuellement depuis la colonne Actions. Si la modification ne peut pas être enregistrée, le commutateur revient à sa position précédente et le motif s'affiche sous le nom de la tâche.

### Exécuter une tâche à la demande

L'action **Exécuter maintenant** (icône lecture) déclenche la tâche immédiatement, indépendamment de la planification. Une confirmation apparaît en bas de l'écran et la ligne se met à jour dès que l'exécution démarre et se termine. Si la tâche ne peut pas être lancée, le motif s'affiche au-dessus du tableau.

C'est le bon contrôle pour :

- Valider un correctif que vous venez de déployer
- Forcer une synchronisation après un import de données
- Tester rapidement un job avant de le réactiver

### Consulter l'historique des exécutions

L'action **Voir l'historique** (icône horloge) ouvre une boîte de dialogue avec les exécutions récentes de cette tâche.

Chaque ligne d'exécution affiche :

- **Démarrée** : quand l'exécution a commencé
- **Statut** : Réussie, Échouée ou En cours
- **Durée** : combien de temps a duré l'exécution
- **Détails** : un court résumé structuré en cas de succès, ou le message d'erreur en cas d'échec. Les longs messages d'erreur sont tronqués dans le tableau ; le texte complet est conservé dans l'enregistrement sous-jacent.

La pagination apparaît sous la liste lorsqu'il y a plus de 20 exécutions. **Fermer**, l'icône X de son en-tête ou **Échap** ferme la boîte de dialogue.

## Tâches des flux externes

La tâche `vulnerability-feed` (la NVD, la liste CVE.org et les correctifs annoncés par les éditeurs) et la tâche `vulnerability-signals` (CISA, ENISA et EPSS) figurent toujours dans la liste, sur une installation sur site aussi. Tant que les vulnérabilités sont désactivées dans [Flux externes](external-feeds.md), une exécution de l'une ou l'autre, planifiée ou par **Exécuter maintenant**, se termine aussitôt en succès, avec un détail qui indique que le flux des vulnérabilités est désactivé, et ne lit rien.

## Conseils

- **Mettez en pause avant de déboguer** : lorsqu'une tâche se comporte mal, désactivez-la d'abord pour qu'elle cesse de se ré-exécuter pendant que vous enquêtez. Utilisez **Exécuter maintenant** pour tester les correctifs sans attendre le prochain top planifié.
- **Lisez les détails de l'exécution** : les échecs incluent souvent suffisamment de contexte (nombres d'enregistrements, messages d'erreur) pour pointer la cause racine sans plonger dans les logs serveur. Ouvrez l'historique des exécutions avant de vous connecter en SSH à un serveur.
- **Utilisez les vérifications en langage naturel** : si un libellé de planification ne correspond pas à ce que vous attendez, l'expression cron est probablement incorrecte. La traduction en langage naturel ne se déclenche que pour les motifs connus, donc un libellé inhabituel est un bon contrôle de cohérence sur votre propre saisie.
