# Fichiers CSV et Excel

Chaque page du référentiel dispose de **Exporter** et **Importer** dans sa barre d'outils, et documente ses propres colonnes. Cette page décrit ce que ces fichiers ont en commun. Elle s'applique aussi à la liste des utilisateurs dans l'**Administration**.

## Export

**Format.** La fenêtre d'export propose **CSV** ou **Excel (.xlsx)**. Le choix est mémorisé par votre navigateur et vaut pour chaque fenêtre et chaque menu d'export. Le fichier contient les lignes que la liste affiche, avec ses filtres et sa recherche, sauf si vous demandez tout le référentiel dans la fenêtre. Le [journal d'audit](audit-log.md) propose son CSV dans une archive ZIP.

**Construit par Kadratis.** Kadratis écrit chaque fichier d'export, CSV ou Excel, et l'enregistre dans le [journal d'audit](audit-log.md) : qui a exporté quoi, avec quels filtres, dans quel format, et combien de lignes.

**Un fichier Excel** contient une feuille nommée d'après la liste, avec les mêmes colonnes que le CSV. La ligne d'en-tête est en gras et reste en place au défilement, avec un filtre sur chaque colonne. Les nombres sont des nombres, les montants sont exacts au centime, et les dates sont des dates qu'Excel et LibreOffice affichent dans l'ordre jour-mois de votre langue. Toute autre cellule est du texte. Un texte qui commence comme une formule reste du texte.

## Import

**Vérifier, puis charger.** Un import se fait en deux étapes. **Vérification préalable** lit le fichier et indique ce qu'un chargement changerait : les lignes à créer, les lignes à mettre à jour et les lignes qui ne changent rien. **Charger** l'écrit, puis la fenêtre compte les lignes créées, mises à jour et inchangées, par exemple « 2 créées, 5 mises à jour, 30 inchangées ». Un compte à zéro est omis. Rien n'est écrit avant le chargement, et un fichier avec une seule erreur ne charge rien. Les erreurs nomment la ligne du fichier telle qu'un éditeur de texte l'affiche, lignes vides et cellules sur plusieurs lignes comprises.

**Les colonnes sont rapprochées par leur nom**, dans n'importe quel ordre, quelles que soient la casse, les espaces et les tirets bas. Une colonne que Kadratis ne connaît pas refuse tout le fichier, et le message, sur une ligne **En-tête**, la nomme. Le fichier budgétaire est celui qui ignore les colonnes qu'il ne connaît pas. Voir [Charger un budget depuis un tableur](budget-file.md).

**Références.** Les fichiers des sociétés, des départements, des fournisseurs et des contacts commencent par une colonne `reference` facultative, que l'export remplit (`COMP-12`, `DEPT-4`, `SUP-12`, `CTCT-4`). Une référence remplie désigne la fiche que la ligne met à jour, même si son nom, ou l'e-mail d'un contact, a changé. La vérification préalable signale chaque fiche qui sera renommée ou changera de société, et chaque contact qui changera d'adresse e-mail. Vide, la ligne est rapprochée par son nom, ou un contact par son e-mail. Une référence que votre espace de travail ne connaît pas refuse la ligne, comme pour un fichier exporté d'un autre espace de travail : videz la cellule pour importer la ligne comme une nouvelle fiche ou par son nom. Voir [Sociétés](companies.md#importexport-csv), [Départements](departments.md#importexport-csv), [Fournisseurs](suppliers.md#importexport-csv) et [Contacts](contacts.md#importexport-csv).

Le fichier des contrats commence par la même colonne facultative `reference` (`CTR-12`). Une référence remplie désigne le contrat que la ligne met à jour, même si son nom ou son fournisseur a changé, et la vérification préalable signale chaque contrat qui sera renommé ou changera de fournisseur. Vide, la ligne est rapprochée par son nom et son fournisseur. Voir [Contrats](contracts.md#importexport-csv).

**Titres des colonnes.** Les fichiers des applications, des actifs, des projets, des incidents, des fournisseurs et des contrats titrent leurs colonnes dans la langue de votre écran, par exemple `Name` en anglais et `Nom` en français. L'import lit ces titres dans chacune des quatre langues, ainsi que les noms techniques que les pages listent (`name`). Les autres fichiers, fichier budgétaire compris, utilisent les noms techniques.

**Classeurs Excel.** Un import lit un fichier CSV ou un classeur Excel (`.xlsx`), avec les mêmes colonnes et les mêmes règles. Kadratis lit seulement la première feuille. Quand le classeur a d'autres feuilles, la vérification indique la feuille lue. Un nombre ou une date saisi dans une cellule est lu tel quel, sans question de séparateur ni d'ordre du jour et du mois, et une date avec une heure garde son heure. Une date ou un montant saisi en texte suit les règles d'un fichier CSV ci-dessous. Un ancien fichier Excel (`.xls`) est refusé avec un message : enregistrez-le en `.xlsx` ou en CSV. Les modèles d'import sont des fichiers CSV, qu'Excel ouvre.

**Encodage et séparateur d'un fichier CSV.** Enregistrez le fichier en UTF-8 (« CSV UTF-8 » dans Excel). Un fichier qu'Excel a enregistré en CSV simple, en Windows-1252, s'importe aussi, accents compris. Le séparateur est lu sur la ligne d'en-tête : `,`, `;` ou une tabulation. L'export écrit le séparateur de la langue d'affichage de l'écran.

**Autres fichiers.** Une feuille de calcul OpenDocument (`.ods`) est refusée avant la lecture de toute colonne, avec un message qui explique comment l'enregistrer en CSV. Dans LibreOffice Calc : **Fichier › Enregistrer sous › Texte CSV**, ou **Excel 2007-365 (.xlsx)**. Tout autre fichier qui n'est pas du texte est refusé de la même façon.

## Cellules vides et `-` { #empty-cells-and-clearing }

Chaque import lit ses cellules selon la même règle, depuis le bouton **Importer** de la liste ou par Kad. Le fichier budgétaire et la liste des utilisateurs dans **Administration** la suivent aussi :

- **Une cellule vide garde la valeur enregistrée.** Un `status` vide garde le statut enregistré : il ne réactive pas une fiche désactivée.
- **`-` efface la valeur enregistrée.** Une cellule qui ne contient que `-` est un effacement. Un texte comme `Jean-Pierre` ou un nombre comme `-5` est une valeur. L'export écrit un `-` enregistré sous la forme `'-`, que l'import lit comme le texte `-` : un fichier exporté puis importé tel quel ne change rien. Pour garder un tiret comme valeur, écrivez `'-`. Un tableur qui enregistre en CSV peut perdre l'apostrophe : la vérification compte alors ce tiret parmi les valeurs effacées.
- **Une cellule à plusieurs valeurs est la liste entière.** Elle remplace la liste enregistrée, par exemple les responsables d'une application ou les clusters d'un serveur. `-` seul vide la liste.
- **Une colonne que le fichier omet n'est jamais écrite.** Un fichier peut ne contenir que les colonnes qui retrouvent chaque fiche, comme sa référence, son nom ou son code, et les colonnes à changer.
- **Certaines valeurs ne peuvent pas être effacées** : une référence, un nom ou une autre colonne qui retrouve la fiche, une valeur obligatoire, un statut et un oui ou non. `-` dans une telle cellule refuse la ligne, et le message nomme la colonne. Sur un nombre qui ne peut pas être vide, comme l'effectif d'une société ou le montant annuel d'un contrat, le message indique d'écrire `0`.
- **Fin de validité.** `-` dans `disabled_at` efface la date, et la fiche redevient active. Une ligne avec `disabled` dans `status` et `-` dans `disabled_at` est refusée : gardez l'un ou l'autre.
- **Nouvelles fiches.** Une cellule obligatoire vide refuse la ligne. `-` sur une valeur facultative la laisse vide. Les valeurs par défaut d'une nouvelle fiche, comme la durée d'un contrat, ne s'appliquent qu'à la création.
- **La vérification préalable compte les effacements**, par exemple « 3 valeurs seront effacées ». Le compte comprend les valeurs que `-` efface et les entrées qu'une liste remplie retire. Un `-` sur une valeur déjà vide n'est pas compté. Une icône à côté du titre de la fenêtre d'import rappelle la règle.
- **Listes longues.** Une liste écrite en colonnes numérotées, comme `owner_email_1` à `owner_email_4`, prend autant de colonnes que la plus longue liste de l'export, quatre au moins. L'import les lit toutes.

Chaque page liste les colonnes de son fichier et ce que `-` y fait. Pour le fichier budgétaire, voir [Ce que signifie une cellule](budget-file.md#ce-que-signifie-une-cellule). Pour Kad, voir [Importer un tableur](ai-assistant.md#importer-un-tableur).

Dans la fenêtre d'import des applications, des actifs, des projets, des demandes, des tâches et des incidents, les trois préréglages choisissent si le fichier crée des fiches, les met à jour, ou les deux.

## Noms des fiches { #names-of-records }

Une cellule qui nomme une autre fiche, comme un fournisseur, une société ou un projet, la retrouve en trois étapes :

1. le même nom, écrit exactement de la même façon ;
2. le même nom avec d'autres majuscules ou des espaces en trop ;
3. le même nom avec d'autres accents, par exemple `Fromagerie Leger` pour `Fromagerie Léger`.

La troisième étape ne vaut que pour les fiches retrouvées par leur nom, dans une liste que vous pouvez lire. Un e-mail, une référence de site comme `LOC-4` ou un code suit les deux premières étapes. Quand plusieurs fiches répondent à une même étape, la ligne est refusée et le message les nomme si vous pouvez lire leur liste : écrivez le nom tel qu'il est enregistré.

**La fiche qu'une ligne met à jour.** Sans référence, une ligne retrouve sa propre fiche par son nom, sans tenir compte des majuscules ni des espaces en trop : `Dell  France` met à jour `Dell France`, le nom enregistré reste, et la vérification le dit. Quand plusieurs fiches portent ce nom, celle qui est écrite exactement comme dans le fichier est mise à jour. S'il n'y en a aucune, ou si plusieurs s'écrivent de la même façon, la ligne est refusée et rien n'est écrit : renseignez la colonne qui choisit la fiche, ou renommez les fiches en trop. Cette colonne est `reference` pour les sociétés, les départements, les fournisseurs et les contrats, et `id` pour les applications, les actifs, les tâches, les demandes et les projets du portefeuille, dont l'import ignore `reference`. Une tâche se retrouve par son titre et la fiche à laquelle elle est liée : voir [Tâches](tasks.md#correspondance-et-mises-a-jour). Un import qui crée seulement laisse cette ligne de côté. L'`id` d'un fichier sert seulement à retrouver une fiche de votre espace : une nouvelle fiche prend toujours un `id` à elle. Deux lignes de même nom, majuscules et espaces en trop mis à part, sont des doublons, sauf si chacune désigne sa propre fiche.

**Personnes.** Une cellule qui nomme une personne par son e-mail, comme un responsable, retrouve le compte quelles que soient les majuscules. Quand deux comptes ont des adresses qui ne diffèrent que par les majuscules, écrivez l'adresse exactement comme elle est enregistrée.

**Filières et départements.** Un nom de filière que plusieurs catégories partagent est lu dans la catégorie de la ligne, celle que la ligne indique ou à défaut celle de la fiche (une tâche de projet sans catégorie propre lit celle de son projet), et un nom de département dans la société de la ligne de la même façon ; quand cette catégorie ou cette société n'en a aucun de ce nom, ou que la ligne n'a ni l'une ni l'autre, la ligne est refusée et le message nomme les catégories ou les sociétés qui en ont un. Quand une même société a plusieurs départements de ce nom, la ligne est refusée et le message donne leurs références : écrivez l'une d'elles (`DEPT-2`) à la place du nom. Une filière donne à la ligne sa catégorie et un département sa société. Une ligne qui pose une filière d'une autre catégorie, ou un département d'une autre société, est refusée ; une ligne qui change seulement la catégorie ou la société vide une filière ou un département de l'ancienne.

**Rapprochements.** La vérification préalable liste les noms retrouvés à la troisième étape sous **N valeurs rapprochées**, repliés. Dépliez la ligne pour voir chaque rapprochement, par exemple `Fournisseur : Fromagerie Leger → Fromagerie Léger`. La liste contient aussi les versions retrouvées par leur libellé du catalogue (voir [Libellés de version](technologies.md#version-labels)). **Défaire** vérifie de nouveau le fichier sans ce rapprochement : le nom est alors lu comme un nom que Kadratis ne connaît pas, et le chargement garde ce choix. Le rapprochement défait reste listé avec **Rétablir**, qui vérifie de nouveau le fichier avec lui. Les imports des applications, des actifs, des projets, des demandes, des tâches, des incidents, des contrats, des contacts, des centres de coûts, des processus métier, des liens des technologies et le fichier budgétaire montrent cette liste.

**Un nom introuvable.** Dans les imports des applications, des actifs, des projets, des demandes, des tâches et des incidents, une ligne qui met à jour une fiche garde la valeur actuelle quand une cellule nomme une fiche que Kadratis ne retrouve pas. La vérification avertit : « « X » est introuvable : la valeur actuelle est gardée. » Une valeur qui dépend d'une autre colonne n'est gardée que si la ligne laisse cette colonne inchangée : la phase d'une tâche avec son projet, la filière avec sa catégorie, le département avec sa société. Sinon, le champ reste vide et la vérification avertit. Une tâche garde ses observateurs, ou ses responsables, quand une de leurs cellules nomme un e-mail inconnu. Sur une nouvelle fiche, le champ reste vide et la vérification avertit. Une colonne qui exige une fiche connue refuse la ligne, comme le dit sa page.

Les imports de Kad suivent les mêmes règles et montrent les rapprochements sur leur aperçu. Voir [Importer un tableur](ai-assistant.md#importer-un-tableur).

## Fichiers d'exemple { #example-files }

La fenêtre d'import des applications, des actifs, des projets, des fournisseurs, des contrats, des interfaces et du fichier budgétaire propose **Télécharger un exemple** : un classeur Excel dans la langue de votre écran.

- La première feuille contient quelques exemples Fromage & Co des colonnes les plus utilisées. C'est la feuille que l'import lit.
- **Avancé** montre les autres colonnes pour les mêmes lignes, quand l'import en accepte plus que la première feuille n'en contient. Pour en utiliser une, copiez-la dans la première feuille.
- **Notes** indique ce que chaque colonne accepte. Les listes donnent les valeurs que votre espace accepte, comme ses catégories d'applications ou ses dimensions analytiques.

Les noms, codes et e-mails doivent correspondre à des enregistrements de votre espace. Les exemples reprennent ceux des données d'exemple Fromage & Co : remplacez-les par les vôtres, par exemple le site d'un serveur ou la société d'un contrat.

## Montants, dates et oui ou non

**Dans un fichier CSV, les montants, les dates et les oui ou non suivent la langue de l'écran** à l'export, et un import lit toutes les formes :

| Langue | Séparateur | Montants | Dates | Oui, non |
|---|---|---|---|---|
| Anglais | `,` | `12280.50` | `2027-03-01` | `yes`, `no` |
| Français | `;` | `12280,50` | `01/03/2027` | `oui`, `non` |
| Espagnol | `;` | `12280,50` | `01/03/2027` | `sí`, `no` |
| Allemand | `;` | `12280,50` | `01.03.2027` | `ja`, `nein` |

**Les dates** s'écrivent année en premier (`2027-03-01`, `2027/03/01` ou `2027.03.01`), ou avec le jour et le mois avant l'année (`01/03/2027`, `01.03.2027`). Une date écrite en toutes lettres, comme `Mar 1 2027`, est refusée, de même qu'un jour qui n'existe pas au calendrier, comme `31/02/2027`.

Sur les pages du référentiel, une date que le fichier ne peut pas trancher seul, comme `01/03/2027`, est lue dans l'ordre de la langue d'affichage de l'écran : le jour en premier en français, en allemand et en espagnol, le mois en premier en anglais. La vérification indique comment elle a lu le fichier, avec un bouton pour changer la lecture. Une date dont le jour dépasse 12 tranche la question d'elle-même, et le fichier ne garde aucune trace de la langue dans laquelle il a été exporté. Les fichiers des applications, des actifs, des incidents, des projets, des demandes et des tâches lisent toujours une telle date jour en premier.

Un import lit oui ou non dans chacune de ces langues, ainsi que les `true`, `false`, `1` et `0` des fichiers plus anciens. Les fichiers des applications, des actifs, des incidents, des projets, des demandes et des tâches suivent le même tableau, de même que les fichiers de liens de la liste des technologies. Voir [Technologies](technologies.md#importer-et-exporter-les-liens).

**Statuts, priorités et gravités.** Les fichiers des projets, des demandes, des tâches et des incidents lisent un statut, une priorité ou une gravité par son nom dans chacune des quatre langues, comme `Suspendu` ou `On hold`, ou par son code (`on_hold`). Une valeur inconnue est refusée, et le message liste les noms acceptés dans la langue de votre écran.

**Taille.** Un fichier contient au plus 20 000 lignes.

Sur une installation sur site, l'administrateur peut désactiver les classeurs Excel dans les imports. Les boutons d'import affichent alors **Importer CSV** et n'acceptent que les fichiers CSV. Voir [Configuration](on-premise/configuration.md#optional-excel-imports).
