# Facturation

Gérez votre abonnement, vos informations de facturation et vos factures.

## Où la trouver

- Module : **Administration**
- Chemin : **Administration → Facturation**
- Route : `/admin/billing`
- Autorisation : `billing:reader` pour ouvrir la page. Un lecteur voit les mêmes champs et les mêmes boutons, grisés. Toute modification et toute action nécessitent un administrateur de la facturation : `billing:admin`, ou le rôle Administrateur
- Disponible uniquement sur le service cloud

## Vue d'ensemble de l'abonnement

Le haut de la page résume votre abonnement en deux lignes :
- Le plan, la fréquence de facturation et le montant, par exemple « Kadratis Cloud · Annuel · 2 490,00 € / an ». L'abonnement inclut un nombre illimité d'utilisateurs, avec une facturation mensuelle ou annuelle.
- Le statut (Actif, En période d'essai, En retard, Annulé, etc.), la date de renouvellement et le moyen de paiement, par exemple « Actif · renouvellement le 7 oct. 2027 · Visa •••• 4242 ».

Sans abonnement en cours (un essai, un essai expiré ou un abonnement terminé), seul le statut est affiché. Pendant un essai, il est accompagné de la date de fin d'essai et du nombre de jours restants.

Pendant un essai, une pastille dans la barre du haut indique aussi les jours restants, par exemple « Essai : 9 j ». Pour les administrateurs de la facturation, elle ouvre cette page. Survolez-la pour voir la date de fin d'essai. Une fois l'essai expiré, un bandeau prend sa place.

Lorsqu'un essai se termine sans abonnement, l'espace de travail reste consultable pendant 30 jours. Il est ensuite supprimé avec toutes ses données. Un abonnement souscrit avant cette date conserve l'espace de travail tel quel. Une fois l'essai expiré, le bandeau en haut de chaque page indique cette date à tous les utilisateurs.

Sur le service cloud, la personne qui a démarré l'essai reçoit quelques e-mails de Kadratis pendant l'essai, puis un remerciement quand l'espace de travail souscrit un abonnement. Chaque e-mail d'essai se termine par un lien qui arrête les suivants en un clic. Le remerciement est envoyé dans tous les cas.

Lorsqu'un passage à la facturation mensuelle est prévu, une troisième ligne l'indique, par exemple « Passe en mensuel le 7 oct. 2027. » Cliquez sur **Rester en annuel** sur cette ligne pour annuler ce passage.

Une fois l'abonnement résilié dans le portail client Stripe, la deuxième ligne affiche sa date de fin à la place de la date de renouvellement, par exemple « Actif · se termine le 7 oct. 2027 ». Cliquez sur **Ne pas résilier** sur cette ligne pour ouvrir le portail et revenir sur la résiliation. Nécessite l'admin facturation. Tant que la résiliation est en place, **Changer de plan** est grisé : revenez d'abord sur la résiliation.

## Actions

- **Choisir un plan** / **Changer de plan** : Ouvrir la boîte de dialogue du plan pour souscrire ou basculer entre facturation mensuelle et annuelle. Nécessite l'admin facturation.
- **Gérer le paiement** : Ouvrir le portail client Stripe pour mettre à jour le moyen de paiement, annuler ou effectuer d'autres modifications. Disponible uniquement une fois l'abonnement souscrit.

Sans abonnement en cours (essai expiré, abonnement terminé), la boîte de dialogue de sélection du plan s'ouvre automatiquement lorsque vous visitez la page Facturation.

## Facture impayée

Quand la dernière facture n'est pas payée, une ligne sous le statut l'indique :
- Carte : « Paiement refusé le 10 nov. 2026 : provision insuffisante. »
- Virement : « Facture KAN-0041 de 2 490,00 € échue le 3 nov. 2026. »

Une deuxième ligne donne la date à laquelle l'accès sera limité, au plus tard 14 jours après la facture (14 jours après son échéance pour un virement), ou depuis quand il l'est. Jusqu'à cette date, l'espace de travail reste utilisable, et un bandeau en haut de chaque page indique la date ; les administrateurs de la facturation y voient aussi la somme due. Une fois l'accès limité, les administrateurs de facturation sont conduits sur cette page.

Pour payer, cliquez sur **Mettre à jour la carte et payer** : le portail client Stripe s'ouvre pour mettre à jour la carte et, à votre retour, la facture est prélevée aussitôt sur la nouvelle carte. Si la carte n'a pas changé, **Ouvrir la facture** permet de la payer avec la même carte sur la page de la facture. Pour un virement, **Payer la facture** ouvre la facture avec les coordonnées bancaires ; pour une facture que Stripe ne présente plus au paiement, ce bouton ouvre la page de la facture pour payer par carte. Nécessite l'admin facturation.

**Changer de plan** reste grisé jusqu'au paiement de la facture.

## Souscrire

Pour souscrire, les informations de facturation doivent être complètes : société, e-mail, adresse, pays et, dans l'Union européenne, numéro de TVA (voir [Informations de facturation](#informations-de-facturation)). S'il manque quelque chose, la boîte de dialogue **Choisir un plan** liste les champs manquants et les boutons de paiement restent désactivés. Cliquez sur **Compléter les informations de facturation** pour fermer la boîte de dialogue et accéder au premier champ manquant. Une fois les informations enregistrées, les boutons de paiement deviennent disponibles.

Cochez **J'accepte les conditions générales de vente** avant de payer. Cette case est aussi demandée à chaque changement de plan.

Vous pouvez payer de deux façons :
- **Payer par carte** : pour une facturation mensuelle ou annuelle. La page de paiement Stripe s'ouvre. La carte est débitée à chaque émission de facture.
- **Payer par virement** : pour une facturation annuelle uniquement. Kadratis émet la facture et l'ouvre. La facture est payable sous 30 jours.

Aucune TVA n'est facturée. Chaque facture porte la mention « TVA non applicable, art. 293 B du CGI ».

## Changer de plan

Ouvrez **Changer de plan**, choisissez la périodicité de facturation et confirmez avec **Changer de plan (carte)** ou **Changer de plan (virement)**.

- **De mensuel à annuel** : le changement s'applique immédiatement. Une nouvelle période annuelle commence aujourd'hui, la partie non utilisée du mois en cours est créditée et la différence est facturée. Avec une carte, elle est débitée tout de suite. Si votre banque vous demande de confirmer le paiement, la page de paiement s'ouvre et le plan change une fois la facture payée. Avec un virement, la facture est payable sous 30 jours.
- **D'annuel à mensuel** : le changement s'applique à la fin de la période annuelle. D'ici là, la page affiche « Passe en mensuel le » suivi de la date. Cliquez sur **Rester en annuel** pour conserver la facturation annuelle.

Passer du virement à la carte nécessite une carte enregistrée. Si vous n'en avez pas, une page Stripe vous demande d'en ajouter une, puis la boîte de dialogue du plan se rouvre pour que vous confirmiez le changement.

Le changement de plan d'un abonnement par carte en cours ne demande pas des informations de facturation complètes. Un changement payé par virement les demande.

## Informations de facturation

Ces informations figurent sur vos factures. Kadratis les copie dans votre fiche client Stripe lorsque vous souscrivez et à chaque enregistrement d'un champ.

La section contient la société, l'e-mail, le nom du destinataire, le téléphone, l'adresse (ligne 1, ligne 2, code postal, ville, état/province), le pays et le numéro de TVA.

Chaque champ est enregistré séparément, sans bouton d'enregistrement. Un champ texte est enregistré lorsque vous le quittez ou appuyez sur Entrée, et le pays dès que vous le choisissez. « Enregistrement... » puis « Enregistré » s'affichent en haut à droite de la page. Une valeur refusée par le serveur affiche sa raison sous le champ, et le champ reprend la valeur enregistrée. Un texte encore en cours de saisie quand vous quittez la page est d'abord enregistré. Pour supprimer une valeur, videz le champ et quittez-le.

Le champ **Pays** est une liste avec recherche. Un pays saisi en texte libre dans une version précédente apparaît vide tant que vous n'en choisissez pas un dans la liste.

Les champs obligatoires sont marqués d'un astérisque :
- **Société**
- **E-mail**
- **Adresse ligne 1**, **Code postal** et **Ville**
- **Pays**
- **Numéro de TVA**, lorsque le pays fait partie de l'Union européenne

Vous pouvez laisser des informations incomplètes et les terminer plus tard. Tant que quelque chose manque, une ligne sous les champs le liste, par exemple « Requis avant de vous abonner : e-mail, ville. » Les informations doivent être complètes avant de souscrire.

Les versions précédentes de Kadratis avaient une carte distincte d'informations client. Si vous l'avez remplie, ses valeurs apparaissent dans les champs de facturation correspondants restés vides, et elles sont enregistrées comme informations de facturation la prochaine fois que vous modifiez un champ.

Pour un pays de l'Union européenne, le numéro de TVA est transmis à Stripe et imprimé sur vos factures. Si Stripe ne l'accepte pas, Kadratis affiche « Le numéro de TVA n'a pas été accepté. Vérifiez-le dans les informations de facturation. » Corrigez le numéro et réessayez.

## Historique des factures

Vos factures sont listées dans un tableau sous les informations de facturation :
- Numéro de facture et date
- Montant
- Statut (Brouillon, Ouverte, Payée, Annulée, Irrécouvrable)
- **Voir** : Ouvrir la facture dans le lecteur hébergé de Stripe
- **Télécharger** : Télécharger le PDF de la facture

Les cinq factures les plus récentes sont affichées en premier. Cliquez sur **Tout afficher** pour voir les autres.

Chaque facture est aussi envoyée par e-mail à l'adresse e-mail de facturation. Le PDF est au format A4. Sa langue suit le pays de l'adresse de facturation : français pour la France et Monaco, allemand pour l'Allemagne et l'Autriche, espagnol pour l'Espagne, anglais pour les autres pays. Pour une société française, la facture indique aussi son SIREN, tiré du numéro de TVA.
