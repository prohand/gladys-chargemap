# Chargemap

Ramène l'historique de vos recharges Chargemap dans Gladys : la dernière session de recharge et les dépenses de votre badge Chargemap sur le mois et l'année en cours.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Chargemap** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **E-mail** et **Mot de passe** : ceux de votre compte Chargemap, celui que vous utilisez sur chargemap.com ou dans l'application Chargemap. Le mot de passe est enregistré comme secret dans Gladys et n'est envoyé qu'à la page de connexion de Chargemap.
- **Intervalle de rafraîchissement** : fréquence de lecture de l'historique, en secondes (une heure par défaut, 15 minutes minimum).

Enregistrez : l'intégration se connecte et affiche son état. Le bouton **Tester la connexion et rafraîchir** se connecte, lit l'historique tout de suite et résume ce qu'il a trouvé.

Si l'état indique que la connexion est refusée, vérifiez l'e-mail et le mot de passe, puis connectez-vous une fois sur chargemap.com : Chargemap attend peut-être que vous acceptiez de nouvelles conditions. L'intégration cesse ses essais jusqu'à ce que vous changiez les identifiants ou appuyiez sur le bouton de test : un mauvais mot de passe ne bloque jamais votre compte.

## Utilisation

Dans **Découverte**, ajoutez l'appareil **Chargemap badge**. Il fournit :

| Fonctionnalité                 | Unité   |
| ------------------------------ | ------- |
| Énergie de la dernière session | kWh     |
| Coût de la dernière session    | €       |
| Durée de la dernière session   | minutes |
| Borne de la dernière session   | texte   |
| Énergie du mois                | kWh     |
| Dépenses du mois               | €       |
| Sessions du mois               | nombre  |
| Énergie de l'année             | kWh     |
| Dépenses de l'année            | €       |
| Sessions de l'année            | nombre  |

Une session compte dans le mois et l'année où elle a commencé. Affichez ces valeurs sur un tableau de bord, ou utilisez-les dans une scène, par exemple pour recevoir un message quand les dépenses du mois dépassent un budget.

## Scènes et tableaux de bord

### Déclencheurs de scène

| Déclencheur                                | Quand                                                                                  | Filtre                                           | Variables                                                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **Nouvelle session de recharge Chargemap** | une session apparaît dans l'historique                                                 | borne (nom exact, vide pour toutes)              | borne, énergie (kWh), coût (€), durée (minutes), début, dépenses et sessions du mois |
| **Dépenses Chargemap du mois atteintes**   | les dépenses du mois atteignent un seuil (10, 25, 50, 75, 100, 150, 200, 300 ou 500 €) | seuil                                            | seuil atteint, dépenses, énergie et sessions du mois                                 |
| **Connexion à Chargemap perdue**           | la connexion échoue alors qu'elle marchait (ou au démarrage)                           | cause : connexion refusée, Chargemap injoignable | cause (`auth_refused` ou `unreachable`)                                              |
| **Connexion à Chargemap rétablie**         | la connexion remarche après une perte                                                  | aucun                                            | minutes sans connexion                                                               |

Chaque seuil de dépenses se déclenche une fois par mois. Les sessions sont détectées en comparant deux lectures de l'historique : la première lecture après le démarrage sert de référence, et une session faite pendant que Gladys était arrêtée n'est pas annoncée.

Exemple : « quand les dépenses du mois atteignent 50 €, m'envoyer un message avec `{{triggerEvent.data.month_cost}}` ».

### Action de scène

**Rafraîchir l'historique Chargemap** lit l'historique tout de suite et publie les valeurs de l'appareil. Champ **Totaux de** : mois en cours (par défaut) ou année en cours. Sorties pour les actions suivantes : sessions, énergie (kWh) et dépenses (€) de la période, puis début, borne, énergie et coût de la dernière session. Cette action ne déclenche jamais de scène elle-même : la nouvelle session éventuelle, comme une perte ou un retour de la connexion, est annoncée par la lecture automatique suivante, dans la minute. Il en va de même pour le bouton **Rafraîchir** du widget et le bouton de test.

### Widget de tableau de bord

Le widget **Badge Chargemap** affiche les dépenses, l'énergie et le nombre de sessions du mois (ou de l'année, selon le réglage **Totaux de**), l'état de la connexion, la dernière session (date, borne, énergie, coût, durée), un bouton **Rafraîchir** et un lien vers vos recharges sur chargemap.com.

## Limites

- Chargemap ne propose pas d'API publique pour les conducteurs : l'intégration lit l'historique de votre espace utilisateur comme le fait le site. Un changement côté Chargemap peut la casser jusqu'à une mise à jour.
- Les montants sont affichés en euros.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-chargemap/issues).
