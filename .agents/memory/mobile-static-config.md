---
name: Configuration mobile statique
description: Pourquoi ne pas réintroduire une configuration Expo TypeScript pour injecter les adresses publiques.
---
Conserver la configuration native dans `app.json` et injecter les adresses publiques via les accès littéraux `process.env.EXPO_PUBLIC_*` reconnus par Metro.

**Why:** le chargement de la configuration TypeScript a échoué sur Windows avec une erreur concernant `CommonJS`, sans être reproductible sous Linux. Le fichier dynamique ne servait qu’à transmettre des adresses. La configuration statique évite ce chargeur sans modifier les identifiants, permissions ou variantes d’environnement.

**How to apply:** ne pas réintroduire un fichier dynamique uniquement pour les adresses API/web. Préserver les environnements test, production et aperçu, ainsi que la lecture des anciennes adresses dans les manifestes. Un export JavaScript réussi ne prouve pas la compilation native ni la résolution du problème sur Windows.
