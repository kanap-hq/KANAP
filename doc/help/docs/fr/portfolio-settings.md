# Paramètres du portefeuille

Les paramètres du portefeuille vous permettent de configurer le système d'évaluation, les compétences d'équipe, les modèles de phases de projet, la structure de classification, les équipes et les types de contrat utilisés dans toutes les demandes et projets du portefeuille. Ces paramètres déterminent comment les demandes sont évaluées, comment les projets sont structurés et comment les éléments sont catégorisés.

## Où les trouver

- Module : **Portefeuille**
- Chemin : **Portefeuille > Paramètres**
- Autorisations :
  - Vous avez besoin de `portfolio_settings:admin` pour modifier les paramètres
  - Les niveaux d'autorisation inférieurs peuvent voir mais pas modifier

Si vous ne voyez pas Paramètres dans le menu, demandez à votre administrateur de vous accorder les autorisations appropriées.

## Critères d'évaluation

Définissez les critères d'évaluation utilisés pour calculer les scores de priorité des demandes et projets.

### Paramètre de contournement obligatoire

En haut de l'onglet Critères d'évaluation :
- **Les demandes obligatoires obtiennent automatiquement 100 points** : Lorsque activé, toute demande ou tout projet avec une valeur de critère marquée « obligatoire » reçoit un score de priorité de 100 indépendamment des autres critères. L'activer ou le désactiver met à jour les scores des demandes et projets ouverts.

### Gérer les critères

Chaque critère possède :
  - **Nom** : Ce que vous évaluez (par ex., « Alignement stratégique », « Niveau de risque »)
  - **Poids** : Importance relative (poids plus élevé = plus d'impact sur le score)
  - **Inversé** : Si coché, la première valeur = score le plus élevé au lieu du plus bas
  - **Activé/Désactivé** : Basculer pour inclure dans l'évaluation ou non
  - **Valeurs** : Les options de l'échelle dans l'ordre

**Pour ajouter un critère** :
1. Cliquez sur **Ajouter un critère**
2. Saisissez le nom
3. Définissez le poids (1 par défaut)
4. Cochez « Inversé » si une position plus haute devrait signifier un score plus bas
5. Définissez les valeurs dans l'ordre (minimum 2)
6. Marquez éventuellement une valeur comme « Obligatoire » (déclenche le contournement). Une seule valeur du portefeuille peut être obligatoire : en cocher une décoche l'autre.
7. Cliquez sur **Enregistrer**

Chaque nom de critère est unique : un nom que porte déjà un autre critère est refusé, et le dialogue le signale sous le nom.

**Pour modifier un critère** :
- Cliquez sur l'icône de modification
- Modifiez le nom, le poids, l'inversion ou les valeurs
- Cliquez sur **Enregistrer**
- Supprimer une valeur place les demandes et projets qui l'avaient sur la valeur restante la plus proche du côté du score le plus bas, ou sur la plus proche de l'autre côté s'il n'y en a aucune. S'il ne reste aucune des anciennes valeurs, le critère est vidé sur ces demandes et projets

Un nouveau critère activé, ainsi qu'un changement de poids, d'inversion, d'activation ou de valeurs, met à jour les scores des demandes et des projets ouverts. Une demande ou un projet sans aucune valeur choisie sur un critère activé n'a pas de score. Sur ceux qui en ont une, un critère laissé vide compte comme sa première valeur (le score le plus bas, ou le plus haut sur un critère inversé).

**Pour supprimer un critère** :
- Cliquez sur l'icône de suppression
- Confirmez la suppression
- Remarque : Le critère quitte les évaluations de toutes les demandes et de tous les projets. Les demandes et projets ouverts reçoivent un nouveau score ; les demandes converties et les projets terminés ou annulés conservent le leur

**Exemples de critères** :
- Alignement stratégique : Faible, Moyen, Élevé (poids 2)
- Valeur métier : Faible, Moyen, Élevé, Très élevé (poids 1,5)
- Niveau de risque : Faible, Moyen, Élevé, Critique (poids 1, inversé)
- Conformité : Optionnel, Recommandé, Obligatoire (poids 1, « Obligatoire » déclenche le contournement)

---

## Compétences

Définissez les domaines d'expertise des membres d'équipe pour la composition de projets.

### Gérer les compétences

Les compétences sont groupées par catégorie :
- Activez/désactivez les compétences pour les rendre disponibles aux affectations d'équipe
- Ajoutez, modifiez ou supprimez des compétences selon les besoins

**Pour ajouter les valeurs par défaut** :
- Si aucune compétence n'existe, cliquez sur **Ajouter les valeurs par défaut** pour remplir avec les compétences IT et métier standard
- Les catégories incluent : Développement, Infrastructure, Analyse métier, Gestion de projet, etc.

**Pour ajouter une compétence** :
1. Cliquez sur **Ajouter une compétence**
2. Sélectionnez ou saisissez un nom de catégorie
3. Saisissez le nom de la compétence
4. Cliquez sur **Enregistrer**

Une catégorie contient chaque nom de compétence une seule fois : un nom déjà pris dans la catégorie est refusé, avec un message sous le nom.

**Pour désactiver une compétence** :
- Basculez l'interrupteur à côté du nom de la compétence
- Les compétences désactivées n'apparaîtront pas dans les sélecteurs de compétences d'équipe

---

## Modèles de phases

Définissez des structures de phases standard à appliquer aux projets.

### Comprendre les modèles

Les modèles de phases fournissent :
- Des structures de projet cohérentes dans l'organisation
- Une mise en place rapide lors de la création ou planification de projets
- Des jalons optionnels liés à chaque phase

**Modèles par défaut** :
- Modèles fournis par Kadratis au démarrage du portefeuille
- Modifiés et supprimés comme tout autre modèle

**Modèles personnalisés** :
- Modèles que vous créez pour la méthodologie de votre organisation
- Utiles pour différents types de projets (par ex., Agile, Cascade, Quick Win)

### Gérer les modèles

**Pour créer un modèle** :
1. Cliquez sur **Ajouter un modèle**
2. Saisissez le nom du modèle
3. Ajoutez les phases dans l'ordre :
   - Saisissez le nom de la phase
   - Cochez « Jalon » si un jalon d'achèvement doit être créé
   - Personnalisez éventuellement le nom du jalon
4. Ajoutez d'autres phases selon les besoins
5. Cliquez sur **Enregistrer**

Chaque nom de modèle est unique : un nom que porte déjà un autre modèle est refusé, avec un message sous le nom.

**Pour modifier un modèle** :
- Cliquez sur l'icône de modification
- Modifiez le nom, les phases ou les paramètres de jalons
- Cliquez sur **Enregistrer**

**Pour supprimer un modèle** :
- Cliquez sur l'icône de suppression
- Confirmez la suppression
- Remarque : Les projets existants utilisant ce modèle ne sont pas affectés

**Exemples de modèles** :
- Cascade : Analyse, Conception, Développement, Test, Déploiement (tous avec jalons)
- Agile : Découverte, MVP, Itération 1, Itération 2, Livraison
- Quick Win : Planification, Exécution, Clôture

---

## Classification

Configurez les sources, catégories et filières pour classifier les demandes et les projets.

Un nouvel espace de travail commence avec trois sources (Informatique, Métier, Conformité) et cinq catégories, chacune avec une courte description (Applications métier, Poste de travail et services aux utilisateurs, Infrastructure et exploitation, Innovation et transformation numérique, Cybersécurité), sans filière. Leurs noms suivent la langue de l'espace de travail. Vous pouvez les renommer, les désactiver ou les supprimer comme toute autre valeur.

### Sources

Une source indique d'où vient la demande. L'espace de travail commence avec Informatique, Métier et Conformité.

**Pour ajouter une source** :
1. Cliquez sur **Ajouter une source**
2. Saisissez un nom et une description facultative
3. Cliquez sur **Enregistrer**

**Pour activer ou désactiver une source** :
- Utilisez l'interrupteur
- Une source désactivée n'apparaît pas dans les listes déroulantes de sélection

### Catégories et filières

Une catégorie regroupe le travail à un niveau large. Une filière est un regroupement plus fin à l'intérieur d'une catégorie.

**Structure** :
```
Catégorie (par exemple, « Transformation numérique »)
  ├── Filière (par exemple, « Expérience client »)
  ├── Filière (par exemple, « Efficacité opérationnelle »)
  └── Filière (par exemple, « Analyse de données »)
```

**Pour ajouter une catégorie** :
1. Cliquez sur **Ajouter une catégorie**
2. Saisissez un nom et une description facultative
3. Cliquez sur **Enregistrer**

**Pour ajouter une filière** :
1. Développez la catégorie
2. Cliquez sur **Ajouter une filière**
3. Saisissez un nom et une description facultative
4. Cliquez sur **Enregistrer**

**Pour activer ou désactiver les éléments** :
- Utilisez l'interrupteur d'une catégorie ou d'une filière
- Un élément désactivé n'apparaît pas dans les listes déroulantes de sélection

Supprimer une catégorie supprime ses filières. Kadratis l'indique avant la confirmation.

### Types de tâche

Les types de tâche sont la liste utilisée pour les tâches du portefeuille. Voir [Tâches](tasks.md). Un nouvel espace de travail commence avec Tâche, Bug, Problème et Incident. Chaque personne voit ces noms dans sa langue tant que le nom est conservé.

**Pour ajouter un type de tâche** :
1. Cliquez sur **Ajouter un type de tâche**
2. Saisissez un nom et une description facultative
3. Cliquez sur **Enregistrer**

**Pour activer ou désactiver un type de tâche** :
- Utilisez l'interrupteur
- Un type de tâche désactivé n'apparaît pas dans les listes déroulantes de sélection

Un type de tâche encore utilisé par des tâches ne peut pas être supprimé. Kadratis l'indique avant la confirmation et compte les tâches qui l'utilisent. Désactivez-le.

**Valeurs en usage** :
- Une source, une catégorie ou une filière encore utilisée par des demandes, des projets, des tâches, les valeurs par défaut des contributeurs ou des documents classés ne peut pas être supprimée. Pour une catégorie, Kadratis compte aussi ce qui utilise ses filières. Un type de tâche encore utilisé par des tâches ne peut pas être supprimé. Kadratis l'indique avant la confirmation et compte ce qui l'utilise. Désactivez-le.
- Une fois que plus rien ne l'utilise, une valeur se supprime comme les autres, y compris les valeurs créées avec l'espace de travail.

### Bonnes pratiques

- Gardez des listes courtes de sources, de catégories, de filières et de types de tâche
- Utilisez les catégories pour les grands domaines métier ou les thèmes stratégiques
- Utilisez les filières pour des regroupements plus précis à l'intérieur d'une catégorie
- Passez en revue de temps en temps les sources, catégories, filières et types de tâche inutilisés, et désactivez ceux que vous ne proposez plus

---

## Équipes

Les équipes regroupent les contributeurs. L'équipe de chaque contributeur se choisit dans son panneau Propriétés, et le compteur à côté de chaque équipe donne ses membres.

**Pour ajouter une équipe** :
1. Ouvrez l'onglet **Équipes**
2. Cliquez sur **Ajouter une équipe**
3. Saisissez un nom et, si vous le souhaitez, une description, puis cliquez sur **Enregistrer**

**Pour désactiver une équipe** : utilisez l'interrupteur. Une équipe désactivée n'est plus proposée pour les nouvelles affectations.

**Pour supprimer une équipe** : cliquez sur l'icône de suppression. Une équipe qui a encore des membres ou des sous-équipes ne peut pas être supprimée : Kadratis l'indique avant la confirmation, avec les comptes. Déplacez-les d'abord vers une autre équipe.

**Ajouter les valeurs par défaut** : si la liste est vide, **Ajouter les valeurs par défaut** crée six équipes : Infrastructure, Business Applications, Engineering Applications, Service Desk, Master Data et Cybersecurity. Vous pouvez les renommer ou les supprimer comme toute autre équipe.

---

## Types de contrat

Les types de contrat indiquent comment chaque contributeur travaille avec vous. Ils apparaissent sous forme de liste déroulante dans le panneau Propriétés de chaque contributeur, et comme filtre sur la page Contributeurs. Chaque contributeur démarre en Interne.

Quatre types sont créés avec chaque espace de travail :

- **Interne** : la valeur par défaut de tout nouveau contributeur
- **Externe**
- **Apprenti**
- **Autre**

Chaque personne voit ces quatre noms dans sa langue tant qu'un type garde son nom.

### Gérer les types de contrat

**Pour ajouter un type** :
1. Ouvrez l'onglet **Types de contrat**
2. Cliquez sur **Ajouter un type de contrat**
3. Saisissez un nom et cliquez sur **Enregistrer**

**Pour renommer un type** : cliquez sur l'icône de modification, changez le nom et enregistrez. Les contributeurs déjà sur ce type le conservent.

**Pour désactiver un type** : utilisez l'interrupteur. Un type inactif disparaît de la liste déroulante pour les nouvelles affectations, mais les contributeurs qui le portent déjà le conservent et continuent de l'afficher.

**Pour supprimer un type** : cliquez sur l'icône de suppression. Un type que des contributeurs portent est refusé avant la confirmation, avec le compte. Le compteur à côté de chaque type indique combien de contributeurs le portent. Pour retirer un type que des contributeurs portent, désactivez-le avec l'interrupteur.

**Types intégrés** : les quatre types créés avec l'espace de travail sont marqués **Intégré** et n'ont pas d'icône de suppression. Vous pouvez les renommer ou les désactiver.

**Ajouter les valeurs par défaut** : si la liste est vide, **Ajouter les valeurs par défaut** recrée Interne, Externe, Apprenti et Autre.

Les types de contrat ne sont jamais importés depuis Microsoft Entra : ils vous appartiennent.

### Coût journalier { #daily-cost }

Avec le niveau **Lecteur détaillé** ou plus sur **Coûts du portefeuille** (voir [Rôles](roles.md)), l'onglet affiche une colonne **Coût journalier**, dans la devise de reporting. Le niveau **Administrateur** de ce droit la renseigne ; les autres niveaux la lisent.

Le coût journalier d'un type valorise le temps de chaque contributeur de ce type, sauf si un contributeur a son propre coût journalier sur son profil (voir [Contributeurs](portfolio-team-members.md#panneau-proprietes)). Un type sans coût journalier laisse les jours de ses contributeurs non valorisés. Les montants s'affichent dans l'onglet **Coûts** des [projets](portfolio-projects.md#costs) et des [demandes](portfolio-requests.md#costs). Ils sont calculés à chaque lecture : un nouveau coût journalier les change aussitôt, années passées comprises.

---

## Conseils

  - **Commencez par l'évaluation** : Définissez vos critères d'évaluation en premier pour que les demandes puissent être correctement priorisées
  - **Utilisez les modèles** : Créez des modèles qui correspondent à la méthodologie de livraison de votre organisation
  - **Gardez la classification simple** : Trop d'options créent de la confusion ; commencez petit et élargissez au besoin
  - **Révisez régulièrement** : Au fur et à mesure que votre organisation évolue, revisitez ces paramètres pour vous assurer qu'ils restent pertinents
  - **Gardez peu de types de contrat** : quatre ou cinq types suffisent généralement à répondre à la question « qui est interne et qui ne l'est pas »

