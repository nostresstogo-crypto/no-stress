---
name: Diagnostic des transferts vidéo
description: Limites des preuves fournies par les tests non autorisés et les journaux de fin de requête.
---
Un transfert rejeté pour signature expirée ne valide pas l’écriture du fichier autorisé. L’absence d’une ligne de fin de requête ne prouve pas que la requête n’a jamais atteint l’API.

**Why:** un transfert navigateur restait en attente à 100 %, alors que des requêtes de même taille avec une autorisation expirée répondaient rapidement. Ces résultats ne suffisaient pas à identifier la cause.

**How to apply:** distinguer réception du corps, vérification de l’autorisation, écriture sur disque et réponse. Ne pas annoncer une résolution sur la seule base d’un test HTTP 410, d’un pourcentage à 100 % ou du rétablissement de la liste des publicités.

## Configuration effective du VPS

Préserver le bloc Nginx dédié aux uploads vidéo locaux du domaine admin, ajouté manuellement sur le VPS : transmission directe à l’API avec `proxy_request_buffering off`, HTTP/1.1 et en-tête `Connection` vide.

**Why:** après des expirations HTTP 408 avant toute trace API, cette configuration a permis un transfert autorisé complet, l’écriture sur disque et une réponse HTTP 200. Cela ne prouve pas qu’une seule de ces directives expliquait le problème.

**How to apply:** avant de régénérer le serveur virtuel admin depuis les scripts du dépôt, comparer sa configuration effective et préserver ce bloc. Ne pas confondre réussite de l’upload et création de la publicité en base.
