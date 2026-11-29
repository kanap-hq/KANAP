# Personnalisation

Utilisez la page Personnalisation pour appliquer l'identité de votre entreprise dans Kadratis. Vous y définissez le nom de l'espace de travail, le logo et les couleurs principales, et le changement est visible pour chaque utilisateur de votre tenant lors du prochain rechargement de la page.

## Où la trouver

- Module : menu **Administration** → **Personnalisation**
- Route : `/admin/branding`
- Autorisation : `organization:reader` pour consulter, `organization:admin` pour modifier. Un lecteur voit les mêmes champs, grisés, sans bouton
- Disponible uniquement sur les hôtes tenant (pas sur l'hôte d'administration de la plateforme)

Les modifications s'appliquent uniquement à votre tenant courant.

## Ce que vous pouvez personnaliser

La page comporte le champ **Nom de l'espace de travail** et deux sections, **Logo** et **Couleurs primaires**. Le logo et les couleurs sont optionnels. Sans logo propre, l'en-tête affiche le logo Kadratis. Sans couleurs personnalisées, Kadratis utilise les couleurs de thème par défaut.

- **Nom de l'espace de travail**
  - Identifie votre espace de travail dans l'en-tête, l'onglet du navigateur, les e-mails et les outils d'IA (voir [Où le nom de l'espace de travail apparaît](#ou-le-nom-de-lespace-de-travail-apparait))
  - De 1 à 120 caractères
  - L'adresse de l'espace de travail reste la même
- **Logo**
  - Apparaît dans la barre supérieure de l'application (lorsque connecté)
  - Apparaît dans l'en-tête de la page de connexion
  - Un second logo facultatif pour le mode sombre
  - Sans logo propre, le logo Kadratis, dans sa version claire ou sombre
  - **Utiliser le nom de l'espace de travail** affiche le nom à la place de tout logo
- **Couleurs primaires**
  - Une couleur principale pour le **mode clair**
  - Une couleur principale pour le **mode sombre**
  - Utilisée par la barre d'application, les boutons principaux et les liens

## Nom de l'espace de travail

Saisissez le nom. Il est enregistré après une courte pause dans la saisie, ou quand vous quittez le champ. Un nom vide ou de plus de 120 caractères n'est pas enregistré : l'erreur reste sous le champ jusqu'à ce que vous la corrigiez.

**Rétablir l'identité visuelle par défaut** laisse le nom tel quel. Cette action retire les logos et les couleurs personnalisées, et décoche **Utiliser le nom de l'espace de travail**.

## Où le nom de l'espace de travail apparaît

- **En-tête de l'application et page de connexion** : quand **Utiliser le nom de l'espace de travail** est coché, l'en-tête affiche le nom à la place du logo, et la page de connexion affiche le symbole Kadratis et le nom.
- **Onglet du navigateur** : le titre de l'onglet est le nom. Une page de projet, de demande, de tâche ou de ligne budgétaire affiche d'abord l'enregistrement, par exemple `PRJ-3 Nouvel ERP | Acme`.
- **Application installée** : quand quelqu'un installe Kadratis sur un téléphone ou un ordinateur, l'application prend le nom.
- **E-mails** : l'en-tête affiche le nom quand **Utiliser le nom de l'espace de travail** est coché, sinon votre logo ou le logo Kadratis. Les objets des e-mails de réinitialisation du mot de passe, d'invitation, de revue hebdomadaire et de réinitialisation de l'espace de travail portent le nom, par exemple « Réinitialiser votre mot de passe sur Acme ». Le bouton de la revue hebdomadaire indique « Ouvrir Acme ». Dans le cloud, le nom de l'expéditeur est « Acme via Kadratis ». Sur site, l'expéditeur est celui défini dans l'installation (`SMTP_FROM`).
- **Outils d'IA** : quand un outil d'IA (Claude, ChatGPT ou d'autres) se connecte par le serveur MCP, la page d'autorisation affiche le nom, et l'outil l'affiche comme nom du serveur.

Sans nom défini, ou avec le nom par défaut sur site « My Organization », ces emplacements affichent « Kadratis ».

## Configuration du logo

### Fichiers pris en charge

- Formats : `PNG`, `JPG/JPEG`, `GIF`, `WEBP`
- Taille max : `20 Mo`
- Un fichier dont le contenu n'est pas une image dans l'un de ces formats est refusé, quel que soit son nom.

### Format de logo recommandé

- Utilisez un logo large et horizontal (fond transparent de préférence).
- Gardez le contenu important centré : la zone d'en-tête est compacte.
- Pour un rendu net, utilisez au moins environ 2× la taille affichée (par exemple `280x72` ou plus).

### Comment le définir

La section montre un aperçu d'en-tête clair et un aperçu d'en-tête sombre, chacun avec ses boutons **Téléverser le logo** et **Supprimer le logo**. Sans logo propre, les aperçus montrent le logo Kadratis.

1. Sous l'aperçu clair, cliquez sur **Téléverser le logo** et choisissez votre fichier. Le logo est publié dès que vous le choisissez.
2. Si votre logo se lit mal sur un fond sombre (texte foncé, par exemple), téléversez une seconde version sous l'aperçu sombre.
3. Avec un logo du mode clair et sans logo du mode sombre, **Utiliser le logo du mode clair** décide de ce qu'affiche le mode sombre : le logo du mode clair quand il est activé, le logo Kadratis sombre quand il est désactivé. L'interrupteur n'apparaît que dans ce cas.
4. Vérifiez les deux aperçus.

Pour afficher le nom de l'espace de travail à la place de tout logo, cochez **Utiliser le nom de l'espace de travail**. Le choix s'applique aussitôt à l'en-tête et aux e-mails ; la page de connexion affiche le symbole Kadratis et le nom. Tant qu'il est coché, les champs du logo et l'interrupteur du mode sombre sont grisés, l'infobulle à côté de la case dit pourquoi, et vos logos restent enregistrés pour le jour où vous le décochez.

Un fichier de plus de 20 Mo est refusé avant l'envoi. Un fichier refusé laisse le logo actuel en place, avec la raison sous son aperçu.

Pour supprimer un logo, cliquez sur **Supprimer le logo** sous son aperçu. Il est supprimé aussitôt, et l'autre logo reste.

Le mode sombre affiche le logo du mode sombre quand il existe. Le mode clair affiche le logo du mode clair. Chaque mode sans logo propre affiche le logo Kadratis de ce mode : avec un logo du mode sombre seulement, le mode clair affiche le logo Kadratis. Les e-mails utilisent toujours le logo du mode clair, ou le logo Kadratis, car leur fond est clair.

## Configuration des couleurs principales

Vous pouvez définir les couleurs pour **Couleur primaire mode clair** et **Couleur primaire mode sombre** indépendamment. Chaque couleur propose quatre façons de saisir une valeur :

- Saisie hexadécimale (`#RRGGBB`), enregistrée quand vous quittez le champ. Une valeur dans un autre format n'est pas enregistrée, et l'erreur reste sous le champ.
- Une boîte de dialogue de sélecteur de couleur (icône palette), enregistrée à la fermeture du sélecteur
- Pastilles de palette prédéfinies (une rangée organisée par mode), enregistrées au clic
- Une action **Effacer** pour supprimer la valeur personnalisée, enregistrée au clic

### Comportement clair/sombre

- **Couleur primaire mode clair** est utilisée en mode clair.
- **Couleur primaire mode sombre** est utilisée en mode sombre.
- Si un seul mode a une couleur, Kadratis réutilise cette couleur dans l'autre mode comme repli.
- Si les deux champs sont vides, Kadratis utilise ses couleurs de thème par défaut.

### Avertissement de contraste

Après avoir choisi les couleurs, la page évalue la lisibilité du texte sur le fond choisi. Si le contraste descend en dessous du seuil de lisibilité pour l'un des modes, un avertissement consultatif apparaît avec le ratio de contraste.

L'avertissement ne bloque rien : les couleurs sont enregistrées. Un faible contraste signifie généralement du texte blanc sur une couleur pâle ou du texte sombre sur une couleur saturée, ce qui devient fatigant à lire dans les interfaces réelles.

## Enregistrer et rétablir

Chaque champ s'enregistre seul, sans bouton Enregistrer : le nom après une pause dans la saisie ou quand vous quittez le champ, une couleur saisie quand vous quittez le champ, un logo dès que vous le choisissez, et une pastille, **Effacer**, le sélecteur de couleur, l'interrupteur du mode sombre et **Utiliser le nom de l'espace de travail** aussitôt. À côté du titre de la page, la page indique **Enregistrement…**, puis **Enregistré**. Une valeur refusée revient à la valeur enregistrée, avec la raison sous son champ.

**Rétablir l'identité visuelle par défaut**, en haut de la page, supprime les deux logos et efface les couleurs personnalisées, le mode sombre utilise de nouveau le logo du mode clair, et **Utiliser le nom de l'espace de travail** est décoché : l'en-tête affiche le logo Kadratis. Le nom de l'espace de travail reste. L'action demande d'abord confirmation, et n'apparaît que lorsque quelque chose diffère de la valeur par défaut.

Chaque modification est consignée dans le **Journal d'audit**, sur l'espace de travail : qui a modifié quoi, avec la valeur avant et après. Un logo remplacé par un autre fichier est consigné comme remplacé. Les noms de fichiers et les emplacements de stockage ne sont pas consignés.

## Conseils

- **Testez dans les deux thèmes** : basculez entre les thèmes clair et sombre après une modification : la même couleur de marque fonctionne rarement dans les deux modes.
- **Préférez un fond transparent** : les logos simples avec des fonds transparents donnent le rendu d'en-tête le plus propre, en particulier en mode sombre.
- **Utilisez Rétablir délibérément** : cela supprime à la fois les logos et toutes les couleurs personnalisées en une seule étape. Pour revenir sur un seul changement, saisissez de nouveau la valeur précédente.
- **Les couleurs de marque sont pour les accents** : Kadratis utilise la couleur principale sur les barres d'application, les boutons principaux et les liens. Choisissez quelque chose qui se lit clairement à la taille d'un bouton, pas seulement sur un site marketing.
