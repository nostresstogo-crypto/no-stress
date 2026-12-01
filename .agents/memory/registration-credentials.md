---
name: Reprise d’inscription et mot de passe
description: Choix de sécurité pour une inscription utilisateur répétée avant validation email.
---

Une inscription reprise avec un email non vérifié doit exiger le mot de passe initial. Si celui-ci diffère, refuser clairement et orienter vers la connexion ou la récupération par email ; ne pas accepter silencieusement un mot de passe qui ne sera pas enregistré.

**Why:** Un utilisateur a pu valider son OTP et voir son profil, puis ne plus se reconnecter. La reprise de l’inscription acceptait un autre mot de passe en conservant l’ancien. Remplacer directement le mot de passe d’un compte en attente serait une mauvaise correction : un tiers pourrait ainsi choisir les identifiants d’un compte dont il ne possède pas l’email.

**How to apply:** Toute évolution permettant de choisir un nouveau mot de passe pendant une reprise doit prouver la possession de l’email avant de modifier les identifiants. Les comptes déjà concernés passent par la récupération existante, sans suppression du compte ni réécriture administrative de leur mot de passe.
