# Journal d'audit

La page Journal d'audit conserve l'historique des modifications de données et des événements de sécurité de votre espace de travail. Elle vous permet de voir qui a changé quoi et quand, qui s'est connecté, qui a exporté des données et qui a envoyé le lien d'une fiche.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Journal d'audit**
- Route : `/admin/audit-logs`
- Autorisation : `organization:reader` et l'accès à toutes les données. Une personne dont l'accès aux données est limité ne voit pas le Journal d'audit, quels que soient ses rôles.
- Le journal est en lecture seule. Vous pouvez le parcourir, le filtrer et l'exporter, mais vous ne pouvez ni modifier ni supprimer des entrées.

## Ce qui est enregistré

**Modifications de données** : créations, mises à jour, suppressions et désactivations d'enregistrements, avec l'utilisateur, l'heure et les valeurs avant et après. Enregistrer une fiche sans rien changer n'écrit aucune ligne. Un document enregistré dans Connaissances prend une nouvelle révision à chaque fois, donc chaque enregistrement écrit sa ligne. Un mot de passe ou un secret remplacé écrit sa ligne, qui indique qu'il a été remplacé. Sa valeur n'est pas écrite au journal. Un enregistrement qui ne change qu'une liste tenue avec la fiche (les protocoles ou les serveurs d'une connexion, les applications middleware d'une interface, les contributeurs, classifications ou relations d'un document) écrit sa ligne, qui nomme la liste modifiée.

**Modifications de rôles** : création, renommage et suppression d'un rôle, et chaque changement de ses autorisations.

**Changements d'accès aux données** (table **Accès aux données**) : le mode et les nœuds d'une personne avant et après, avec la source **Écran** ou **Import**. Voir [Accès aux données](data-access.md#audit-log).

**Événements de connexion et de session** (table **Connexion et session**) :

| Événement | Enregistré quand |
|-----------|------------------|
| **Connexion** | Quelqu'un se connecte |
| **Échec de connexion** | Une connexion est refusée. Le **motif** en donne la raison, par exemple mot de passe incorrect, compte désactivé ou aucun compte avec cette adresse |
| **Déconnexion** | Quelqu'un se déconnecte |
| **Renouvellement de session refusé** | La session n'a pas pu être renouvelée, par exemple parce qu'elle a expiré |
| **Réinitialisation du mot de passe demandée** / **Réinitialisation du mot de passe terminée** | Quelqu'un demande un lien de réinitialisation, puis définit un nouveau mot de passe avec ce lien. Si l'e-mail contenant le lien n'a pas pu être envoyé, le **motif** le signale |
| **Mot de passe modifié** / **Changement de mot de passe refusé** | Quelqu'un change son propre mot de passe dans **Mon compte** → **Sécurité**, ou le changement est refusé sur son mot de passe actuel. Après cinq refus en 15 minutes, le **motif** indique **Trop de tentatives** et le changement est bloqué pendant 15 minutes |
| **Authentification unique** / **Échec de l'authentification unique** | Une connexion via Microsoft Entra ID ou OpenID Connect réussit ou échoue |
| **Confirmation de liaison de compte demandée** | Une authentification unique a trouvé un compte existant avec la même adresse e-mail, et un lien de confirmation lui a été envoyé. Quand l'e-mail n'a pas pu être envoyé, la **Raison** l'indique |

**Exports** (table **Export**) : chaque fichier que Kadratis produit à partir de vos données : exports de listes et de rapports en CSV ou Excel, documents et rapports PDF. La ligne indique ce qui a été exporté et par qui. Ses détails donnent le format, les paramètres de l'export (filtres, recherche, tri, année, etc.) et, pour un fichier de lignes, le nombre de lignes écrites. Un paramètre que Kadratis ne sait pas nommer figure sous **Autres paramètres**, tel qu'il a été envoyé. Un filtre de colonne que Kadratis ne sait pas lire en entier apparaît tel qu'il a été envoyé, après le nom de la colonne. L'export du journal d'audit est lui aussi enregistré.

**Imports** (table **Import**) : chaque fichier chargé par un import : les listes, le fichier budgétaire, les utilisateurs et l'accès aux données. La ligne indique quelle liste a été importée et par qui : la personne, ou Kad pour cette personne quand l'import a été approuvé dans le chat IA. Ses détails donnent le nom du fichier et le nombre de lignes créées, mises à jour et inchangées. Vérifier un fichier sans le charger n'écrit aucune ligne.

**Envois de lien** (table **Envoi de lien**) : chaque lien envoyé depuis une fiche avec **Envoyer le lien**. La ligne, avec l'action **Lien envoyé**, nomme la fiche et la personne qui a envoyé le lien. Ses détails donnent **Destinataires** : le nombre de personnes à qui l'e-mail est parti. Les adresses des destinataires et le message ne sont pas écrits dans le journal. Un envoi refusé n'écrit aucune ligne.

Les lignes de connexion, de session, d'export et d'envoi de lien conservent aussi l'**adresse IP** d'où venait la demande et le **navigateur** utilisé. Ouvrez la ligne pour les lire dans les lignes **Adresse IP** et **Navigateur** de son tableau. Derrière un reverse proxy, c'est l'adresse IP de la personne elle-même, tant que le proxy la transmet (on-premise : voir l'[exemple de reverse proxy](on-premise/installation.md#reverse-proxy-example-nginx)).

Les mots de passe, les liens de connexion et les jetons ne sont jamais écrits dans le journal. Quand quelqu'un tente de se connecter avec une adresse e-mail sans compte, la ligne affiche **Compte inconnu** et ne conserve pas l'adresse saisie.

## Durée de conservation

Les événements de connexion et de session sont supprimés après **365 jours** par défaut ; l'installation règle cette conservation sur sa page [Sécurité](security.md). Les modifications de données, les modifications de rôles, les exports, les imports et les envois de lien sont conservés sans limite de durée.

## Ce que vous pouvez faire

- Rechercher dans la table (son nom tel qu'affiché dans votre langue, par exemple **Fournisseurs**), l'action et l'acteur (e-mail/nom)
- Filtrer par :
  - Date
  - Table. **Paramètres** regroupe les modifications faites sur les pages de paramètres, que chaque page liste aussi sous son bouton **Historique** (voir [Historique des fiches](record-history.md#settings-pages)). Les utilisateurs, les rôles et l'accès aux données gardent leurs propres valeurs
  - Action
  - Source (`user`, `system`, `webhook`)
- Ouvrir n'importe quelle ligne pour voir les détails complets :
  - Pastilles de métadonnées (date, table, action, source, motif d'un événement de connexion, enregistrement, utilisateur). Pour un export ou un import, la liste remplace la table. La source nomme aussi un inventaire, le catalogue de technologies ou l'annuaire quand la modification en vient.
  - La fiche dans l'en-tête : sa référence métier et son nom (par exemple `SUP-25 Adobe` ou `APP-12 Atlas`), ou celui des deux qui est connu (pour une connexion d'intégration, le système qu'elle connecte). Une ligne qui appartient à une autre fiche, comme les rôles d'une personne ou la phase d'un projet, nomme cette fiche. Quand rien n'est connu, l'en-tête n'a pas de ligne de fiche
  - Un tableau des champs : **Champ**, **Avant** et **Après** pour une modification, **Champ** et **Valeur** pour toute autre entrée. Les noms des champs s'affichent dans votre langue quand ils sont connus. Les dates, les valeurs oui/non et les personnes s'affichent sous une forme lisible. Une fiche liée (un fournisseur, une source, une société) affiche sa référence et son nom quand vous pouvez lire son module, **Fiche supprimée** quand elle n'existe plus, et **Identifiant** sinon, avec la valeur dans une infobulle. Les champs techniques comme `id`, `tenant_id` et `updated_at` sont omis
  - Les paramètres se lisent sur une ligne par valeur, les parties du nom jointes par `›` (par exemple **Étiquettes › Budget** pour une colonne du budget). Une modification n'affiche que les valeurs qui ont changé. Dans une liste comme les paramètres de l'IT, une valeur ajoutée ou retirée affiche un tiret de l'autre côté. Un champ qui contient une liste d'entrées (les noms de CVE d'une technologie, les lignes chiffrées d'une colonne) affiche une entrée par ligne
  - Les montants mensuels, les répartitions, les responsables et les liens d'une fiche se lisent comme dans l'onglet **Historique** de la fiche : la fiche à laquelle ils appartiennent, puis une ligne par changement (par exemple **Budget**, 100,00 puis 250,00, pour un mois de 2026). Une fiche liée dont vous ne pouvez pas lire le module affiche son type sans son nom
  - **Voir les données brutes** affiche le JSON complet avant et après
  - **Fermer** ou `Escape` ferme les détails
- Exporter le journal en CSV zippé ou en Excel (voir ci-dessous)

## Colonnes

**Colonnes par défaut** :
- **Date** : Quand la modification ou l'événement a eu lieu
- **Table** : Le type d'enregistrement concerné, sous son nom dans l'application (par exemple **Fournisseurs** ou **Liens de contrat**). Le filtre et le détail affichent les mêmes noms. Les événements de connexion et de session affichent **Connexion et session**, et un export affiche ce qui a été exporté (par exemple **Fournisseurs**)
- **Action** : Le type de modification ou d'événement (créer, mettre à jour, supprimer, désactiver, restaurer, connexion, export, lien envoyé, etc.). **Restaurer** marque une colonne budgétaire ramenée à ses valeurs d'ouverture depuis l'onglet Budget d'une ligne
- **Source** : Qui ou quoi a déclenché la modification (utilisateur, système, webhook)
- **Utilisateur** : Nom de l'utilisateur qui a fait la modification, ou son adresse e-mail s'il n'a pas de nom. Affiche « Système » ou « Webhook » pour les sources non-utilisateur, et « Compte inconnu » pour une tentative de connexion sur une adresse inconnue.

**Colonnes supplémentaires** (via le sélecteur de colonnes) :
- **ID enregistrement** : Identifiant de l'enregistrement affecté
- **ID utilisateur** : UUID de l'utilisateur agissant
- **Nom d'utilisateur** : Nom d'affichage de l'utilisateur agissant
- **Réf. source** : D'où vient la modification, quand une synchronisation ou un inventaire l'a faite (par exemple l'annuaire Microsoft Entra), ou motif d'une connexion refusée. La référence technique figure dans l'export
- **ID tenant** : Le tenant auquel cette entrée appartient

## Pagination

- La grille utilise une pagination explicite avec **100 lignes par page**.
- Les filtres et la recherche s'appliquent à l'ensemble des données, pas seulement à la page actuelle.

## Export

Cliquez sur **Exporter** en haut de la page, puis choisissez **CSV (zippé)** ou **Excel (.xlsx)**, pour télécharger le journal sous forme de fichier. Votre navigateur mémorise ce choix pour l'export suivant.

- Le fichier contient les entrées qui correspondent aux filtres, à la recherche et au tri affichés à l'écran. Effacez les filtres pour exporter tout le journal.
- **CSV (zippé)** contient toutes les entrées correspondantes, quel que soit leur nombre, les plus récentes d'abord par défaut. Le téléchargement est une archive ZIP avec un seul fichier CSV. Un grand journal demande plus de temps : gardez la page ouverte jusqu'à l'arrivée du fichier.
- **Excel** contient au plus **100 000 entrées**. Quand il y en a davantage, Kadratis vous indique que le fichier s'arrête là. Exportez le CSV zippé pour les obtenir toutes.
- Vous ne pouvez lancer que quelques exports par minute. Si vous cliquez de nouveau trop tôt, Kadratis vous demande d'attendre une minute.
- L'export est enregistré dans le journal, comme tout autre export.

Le fichier CSV a toujours le même format, quelle que soit votre langue, pour qu'un outil de collecte de journaux puisse le lire sans réglage :

- séparé par des virgules, en UTF-8 sans marque d'ordre des octets ;
- noms de colonnes en anglais : `date`, `action`, `table`, `record_id`, `user`, `source`, `source_ref`, `ip`, `user_agent`, `before`, `after` ;
- codes d'actions et de tables en anglais (par exemple `login_failed`), tels qu'ils sont stockés ;
- dates au format ISO 8601, en UTC (par exemple `2026-10-09T14:32:05.000Z`) ;
- colonnes `before` et `after` en JSON compact.

Si Excel utilise le point-virgule comme séparateur de liste sur votre poste (fréquent avec les paramètres régionaux français ou allemands), ne double-cliquez pas sur le fichier CSV une fois extrait. Utilisez **Données > À partir d'un fichier texte/CSV**, choisissez UTF-8 comme origine du fichier et la virgule comme délimiteur, ou exportez plutôt en Excel.

Le fichier Excel contient les mêmes colonnes et les mêmes valeurs sur une feuille, toutes en texte : les dates gardent leur forme ISO 8601, avec l'heure.

## Qui peut voir quoi

Les valeurs **Avant** et **Après** contiennent l'enregistrement complet tel qu'il a été sauvegardé, y compris les données personnelles comme les noms, les adresses e-mail et les numéros de téléphone. L'écran de détail et le fichier exporté montrent les mêmes valeurs, et les deux exigent `organization:reader` : le niveau Lecteur d'Organisation montre tout le journal, données personnelles comprises. Les empreintes de mots de passe et les secrets d'authentification multifacteur ne sont jamais écrits dans le journal. Traitez un fichier exporté comme le journal lui-même : conservez-le avec le même soin.

## Comprendre la source et l'acteur

- **Source = user** : modification déclenchée par l'action d'un utilisateur authentifié. Les événements de connexion, de session et d'export utilisent aussi cette source.
- **Source = webhook** : modification déclenchée par un webhook externe (par exemple des événements de synchronisation de facturation). La colonne `source_ref` de l'export contient la référence de l'événement en amont.
- **Source = system** : processus interne de la plateforme, sans acteur utilisateur direct.

Si un compte utilisateur n'est plus identifiable dans le contexte actuel, la colonne Utilisateur peut afficher un UUID de repli (`Inconnu (xxxx...)`) au lieu d'un nom.
