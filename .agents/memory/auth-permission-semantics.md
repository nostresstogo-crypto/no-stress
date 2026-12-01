---
name: Accès refusé et session
description: Pourquoi les refus de rôle ne doivent jamais être assimilés à une expiration de session.
---

Une authentification valide avec un rôle insuffisant doit répondre 403. Réserver 401 aux identifiants absents ou invalides.

**Why:** Après récupération du mot de passe, un compte utilisateur se connectait correctement puis était déconnecté. Le tableau de bord chargeait des statistiques partenaire pour tous les comptes connectés ; le refus 401 provoquait inutilement un renouvellement de jetons, puis la suppression d’une session pourtant valide. Les premières protections contre les réponses tardives ne couvraient pas ce refus d’autorisation mal classé.

**How to apply:** Vérifier les rôles avant tout chargement spécifique à un partenaire, même si le JSX partenaire n’est pas affiché : les effets React sont exécutés avant les retours conditionnels du rendu. Ne pas masquer une authentification réellement invalide ; tester séparément accès autorisé, refus de rôle et absence d’authentification.
