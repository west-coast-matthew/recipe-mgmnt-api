status: completed

# 001 — implement recipe organizer api

## Summary

Backend for organizing recipes: cuisines, dishes with several recipe variants, web import, media
references, meal planning and shopping lists.

## Requirements

1. **Dish and recipe.** A dish is a general food dish. It holds one or more recipes; one is the main one.
2. **Cuisine.** Dishes are filed by ethnicity, with regions nested below.
3. **Rating.** 1–5 on the dish and, separately, on each recipe; 0 is unrated. The original request
   was cut off at "not only the …", so this is an interpretation.
4. **Search.** By words across a dish and its recipes, plus keywords on the dish.
5. **Import.** From a recipe page's structured data. Returns a draft for review and saves nothing.
   Takes pasted page source for sites that block requests. Never fetches private addresses.
6. **Notes.** Rich text on dishes and recipes, sanitized on save.
7. **Meal plan.** A recipe on a day and meal, with optional servings and note.
8. **Shopping list.** Made from several recipes, scaled by servings, with shared ingredients added up.
9. **Media.** Behind a `MediaStorage` interface. The API stores references, never bytes.

## Not included

- Digital asset server integration: a later spec. It becomes another provider in `src/services/media-storage/`.
- Accounts and login.
