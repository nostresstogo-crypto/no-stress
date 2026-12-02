---
name: Diagnostic des transferts vidéo
description: Limites des preuves fournies par les tests non autorisés et les journaux de fin de requête.
---
Un transfert rejeté pour signature expirée ne valide pas l’écriture du fichier autorisé. L’absence d’une ligne de fin de requête ne prouve pas que la requête n’a jamais atteint l’API.

**Why:** un transfert navigateur restait en attente à 100 %, alors que des requêtes de même taille avec une autorisation expirée répondaient rapidement. Ces résultats ne suffisaient pas à identifier la cause.

**How to apply:** distinguer réception du corps, vérification de l’autorisation, écriture sur disque et réponse. Ne pas annoncer une résolution sur la seule base d’un test HTTP 410, d’un pourcentage à 100 % ou du rétablissement de la liste des publicités.
