---
name: Coordonnées de référence des événements
description: Règle métier sur le lieu à utiliser dans les recherches d’événements par rayon.
---

Un événement est relié à un lieu ; ce sont les coordonnées de ce lieu qui doivent être prises en compte dans la recherche par rayon.

**Why:** l’utilisateur a explicitement précisé que le lieu associé est la référence pour calculer la distance avec l’utilisateur.

**How to apply:** utiliser la position du lieu associé, sans la remplacer par un point propre à l’événement. Si le lieu n’a pas de coordonnées utilisables, ne pas inventer de distance.
