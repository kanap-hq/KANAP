# Flux externes

La page Flux externes active ou désactive les sources publiques que Kadratis lit : les vulnérabilités publiées, la liste CVE.org, les correctifs annoncés par les éditeurs, les paquets des distributions Linux et le catalogue des technologies. Elle indique quand chacune a été lue pour la dernière fois et contient la clé NVD.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Installation → Flux externes**
- Route : `/admin/installation/feeds`
- Accès : sur une installation sur site, le rôle **Administrateur** avec accès à toutes les données ; sur le service hébergé, l'administrateur de la plateforme, sur l'hôte de la plateforme. Toute autre personne voit la page d'accès refusé.

Sur le service hébergé, les flux servent tous les espaces de travail de la plateforme.

## Sources

Chaque source a un interrupteur. Un interrupteur s'enregistre dès que vous le basculez et s'applique aussitôt, sans redémarrage : les pages, colonnes, tuile du tableau de bord, notifications et réponses de Kad qui en dépendent apparaissent ou disparaissent. Vos propres menus suivent immédiatement ; ceux des autres personnes suivent à leur prochaine ouverture de Kadratis ou au rechargement de la page.

| Interrupteur | Ce qu'il lit | Par défaut |
|--------------|--------------|------------|
| **Vulnérabilités (NVD, CISA, EPSS, ENISA)** | Les vulnérabilités publiées par la NVD, toutes les 6 heures, pour les produits CPE que nomment vos technologies, et pour le noyau Linux quand un serveur a un noyau examiné. Aussi les signaux d'exploitation : le catalogue de la CISA des vulnérabilités exploitées, la base européenne des vulnérabilités de l'ENISA et les scores EPSS du jour. Voir [Vulnérabilités](vulnerabilities.md). | Activé dans le cloud, désactivé sur site |
| **Liste publiée des CVE (CVE.org)** | Les fiches que les éditeurs écrivent sur leurs propres produits, lues avec les vulnérabilités. Disponible seulement quand les vulnérabilités sont activées. | Suit les vulnérabilités |
| **Correctifs annoncés par les éditeurs, par Kadratis (CC BY-SA 4.0)** | Les correctifs que les éditeurs annoncent et que les bases publiques ne donnent pas toujours, pour des produits comme Grafana, NGINX ou Keycloak. Disponible seulement quand les vulnérabilités sont activées. Voir [Correctifs annoncés par les éditeurs](#vendor-fixes). | Suit les vulnérabilités |
| **Paquets Linux** | Les correctifs des distributions Linux que vos serveurs et conteneurs utilisent, comparés à leurs paquets. Disponible seulement quand les vulnérabilités sont activées. Voir [Paquets Linux](#linux-packages). | Suit les vulnérabilités |
| **Catalogue des technologies (endoflife.date)** | Les nouvelles versions et dates de fin de support des produits du catalogue dont viennent vos technologies, chaque jour. Désactivé, chaque version de Kadratis apporte son propre catalogue au démarrage. Voir [Versions issues du catalogue](technologies.md#versions-issues-du-catalogue). | Activé dans le cloud, désactivé sur site |

Activer les vulnérabilités ou le catalogue des technologies lance aussitôt la première lecture. La page l'indique : la première lecture peut prendre plusieurs minutes, davantage pour les vulnérabilités avec la liste CVE.org. Les correctifs annoncés par les éditeurs sont lus en quelques secondes.

Sur le service hébergé, désactiver les vulnérabilités demande d'abord une confirmation, car leurs pages, colonnes et alertes disparaissent de tous les espaces de travail. **Annuler** ou **Échap** les laisse activées. Les données déjà lues sont conservées.

### Paquets Linux { #linux-packages }

**Paquets Linux** est lu avec les vulnérabilités, dans le cloud et sur site. Cette source a son interrupteur, activé par défaut avec les vulnérabilités. Sous l'interrupteur, une ligne par distribution apparaît dès qu'un serveur dont l'inventaire liste les paquets, ou un [conteneur](vulnerabilities.md#containers) d'une application, utilise une distribution que Kadratis lit.

- **Ce qu'il lit** : les avis de sécurité d'Ubuntu, Debian, Red Hat, AlmaLinux, SUSE et Alpine et, pour Ubuntu, Debian et Alpine, les listes de leurs paquets. Seules les distributions de vos serveurs et conteneurs sont lues, une fois par jour au plus, et seulement quand le fichier a changé. Le fichier d'Ubuntu est relu aussitôt quand un serveur fait tourner un type de noyau qu'aucun autre n'avait.
- **Quand un fichier est mauvais** : un fichier coupé, ou qui ne nomme plus une version d'une distribution que vos serveurs utilisent, ne remplace jamais la dernière lecture. La ligne de la distribution le dit sur cette page. Un échec sur une version laisse les autres à jour.
- **Ce qui est envoyé** : rien sur vos serveurs ni vos conteneurs. Kadratis télécharge les fichiers publics en entier, puis les compare à vos paquets sur son propre serveur.
- **Sans accès à internet** : sur site, `LINUX_PACKAGES_FEED_URL` désigne un miroir ou un dossier où vous copiez les fichiers (voir [Paquets Linux depuis un miroir](on-premise/configuration.md#linux-packages-mirror)). Sans lui, rien n'est lu, et la fiche de chaque serveur ou application dit que les paquets ne sont pas examinés. Avec un miroir ou un dossier, la date de la lecture est celle des fichiers copiés. Quand un miroir web ne donne pas cette date, la ligne indique **Date des fichiers inconnue** : vérifiez sur le miroir que la copie est récente.
- **Quand vous la désactivez** : Kadratis ne télécharge plus rien des distributions et n'examine plus aucun paquet. En quelques instants, les paquets à mettre à jour quittent les listes, et les serveurs et conteneurs concernés passent dans **Non vérifiés**, avec la raison sur leur fiche. Les autres sources comparent encore la version de leur système, ce qui montre peu de ses vulnérabilités. Quand vous la réactivez, les mises à jour reviennent aussitôt à partir des fichiers déjà lus, puis les fichiers sont relus. Vos états et vos notes sont conservés. Aucun e-mail ne part dans un sens ni dans l'autre. Un changement dans le fichier de configuration s'applique à la lecture suivante.
- **Licences** : chaque ligne nomme l'éditeur des données et leur licence.

Voir [Paquets Linux](vulnerabilities.md#linux-packages) pour l'effet sur vos vulnérabilités.

### Correctifs annoncés par les éditeurs { #vendor-fixes }

**Correctifs annoncés par les éditeurs, par Kadratis (CC BY-SA 4.0)** est lu toutes les 6 heures avec les vulnérabilités, dans le cloud et sur site. Cette source a son interrupteur, activé par défaut avec les vulnérabilités.

- **Ce qu'elle lit** : un seul fichier public, publié et signé par Kadratis. Pour un produit et une vulnérabilité, le fichier dit dans quelles versions l'éditeur l'a corrigée, avec la page et le passage des notes de version qui l'annoncent.
- **Ce qu'elle couvre** : certains produits seulement, dont les éditeurs annoncent leurs correctifs dans des notes de version ou des avis de sécurité publics, Cisco compris. Un produit ou une vulnérabilité absents ne disent rien : votre version peut être concernée ou non.
- **Ce qui est envoyé** : rien sur vos technologies. Kadratis télécharge le fichier entier, puis le compare à vos versions sur son propre serveur.
- **D'où elle vient** : `raw.githubusercontent.com`. Sur site, `KADRATIS_FEED_URL` désigne un miroir (voir [Configuration on-premise](on-premise/configuration.md#optional-vulnerabilities)).
- **Ce qui est refusé** : un fichier abîmé, mal signé, plus ancien que le dernier lu ou daté de plus d'un jour dans le futur. Les correctifs déjà lus sont conservés, et une ligne donne la raison.
- **Quand vous la désactivez** : Kadratis ne télécharge plus le fichier et retire les correctifs déjà lus. En quelques instants, les vulnérabilités que cette source est seule à trouver quittent les listes, et les autres suivent la NVD et CVE.org. Quand vous la réactivez, elles reviennent avec vos états et vos notes. Aucun e-mail ne part dans un sens ni dans l'autre, ni pour ce que les éditeurs ont annoncé entre-temps. Un changement dans le fichier de configuration s'applique à la lecture suivante.
- **Licence** : chacun peut réutiliser le fichier sous CC BY-SA 4.0, en citant Kadratis. Il est public, dans le dépôt GitHub [kadratis-advisories](https://github.com/kanap-hq/kadratis-advisories).

Voir [Comment Kadratis les trouve](vulnerabilities.md#comment-kanap-les-trouve) pour l'effet sur vos vulnérabilités.

### État des lectures

Sous chaque interrupteur, une ligne donne la date et l'heure de la dernière lecture réussie, ou **Pas encore lu**. Quand une source de vulnérabilités n'a pas été lue depuis plus de 3 jours (14 jours pour une distribution Linux), la ligne passe en orange et indique que ces données sont trop anciennes. Quand une lecture plus récente a échoué, une deuxième ligne donne sa date et sa cause. Pendant une lecture, la ligne indique **Lecture en cours…**. Les lignes se mettent à jour toutes les 30 secondes.

Les correctifs annoncés par les éditeurs ont une ligne de plus : la date et l'heure où leur fichier a été écrit. Au-delà de 24 heures, la ligne passe en orange et indique que les nouveaux correctifs n'arrivent plus : la publication du fichier, ou votre miroir, s'est arrêtée. Les correctifs déjà lus comptent toujours.

Quand des e-mails de vulnérabilités n'ont pas pu partir, une ligne sous l'interrupteur des vulnérabilités en donne le nombre, par exemple « 2 e-mails en attente d'envoi ». La ligne suivante donne la date et la cause du dernier échec, comme un serveur d'e-mail qui refuse la connexion. Sur le service hébergé, le nombre couvre tous les espaces de travail actifs. Kadratis réessaie aux lectures suivantes, pendant 7 jours. Ensuite, les e-mails sont abandonnés : la ligne indique « Des e-mails de vulnérabilités ne sont pas partis », et la cause reste affichée jusqu'au prochain envoi réussi. Voir [Notifications par e-mail](vulnerabilities.md#notifications-par-e-mail).

Quand la tâche planifiée d'une source est désactivée dans [Tâches planifiées](scheduled-tasks.md), une ligne le signale : seules les lectures lancées à la demande se font. La liste CVE.org, les paquets Linux et les correctifs annoncés par les éditeurs n'ont pas de tâche à eux ; ils sont lus par la tâche `vulnerability-feed`.

## Clé NVD

La clé NVD est facultative. Avec elle, la NVD accepte 50 requêtes par 30 secondes au lieu de 5, et la première lecture se termine plus tôt. Demandez-la gratuitement sur le [site de la NVD](https://nvd.nist.gov/developers/request-an-api-key) ; elle arrive par courriel.

- **Tester** envoie une requête à la NVD avec la clé saisie, ou avec la clé enregistrée quand le champ est vide, et dit en une phrase si la NVD accepte la clé, la refuse ou ne répond pas.
- **Enregistrer** conserve la clé, chiffrée. La page ne la montre plus jamais : elle indique seulement qu'une clé est définie. **Remplacer** puis **Enregistrer** avec un champ vide la supprime.

Conserver une clé demande le secret de chiffrement de l'installation (`SETTINGS_ENCRYPTION_SECRET`). Sans lui, la carte indique que la clé ne peut pas être enregistrée.

## Paramètres venant du fichier de configuration

Le fichier de configuration l'emporte. Quand il définit `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED`, `TECHNOLOGY_CATALOG_SYNC_ENABLED` ou `NVD_API_KEY`, l'interrupteur ou la carte correspondant montre la valeur du fichier, verrouillée, avec **Défini dans le fichier de configuration**. **Tester** reste disponible pour une clé venant du fichier. Pour définir la valeur sur cette page, retirez la ligne du fichier et redémarrez Kadratis. Les variables sont décrites dans [Configuration on-premise](on-premise/configuration.md#optional-vulnerabilities).

Les adresses des miroirs (`NVD_API_BASE_URL`, `CVE_LIST_EXPORT_URL`, `ENDOFLIFE_API_BASE_URL` et les autres) et la clé des taux de change restent dans le fichier de configuration.

## Adresses sortantes

Une source activée demande un accès HTTPS sortant, port 443, de l'API vers ces adresses, ou vers vos miroirs :

| Source | Adresses |
|--------|----------|
| Vulnérabilités | `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com`, `euvdservices.enisa.europa.eu` |
| Liste CVE.org | `api.github.com`, `github.com`, `release-assets.githubusercontent.com` |
| Paquets Linux | `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` |
| Correctifs annoncés par les éditeurs | `raw.githubusercontent.com` |
| Catalogue des technologies | `endoflife.date` |

Voir [Règles de pare-feu](on-premise/configuration.md#regles-de-pare-feu) pour la liste complète.

## Audit

Chaque modification est enregistrée dans le journal d'audit, avec les interrupteurs modifiés. Pour la clé NVD, l'entrée indique seulement qu'une clé est définie ou remplacée, jamais sa valeur.
