# recipe-mgmnt-api

REST backend for [recipe-mgmnt-ui](../recipe-mgmnt-ui). TypeScript on Node, Express 5, TypeORM, MariaDB.

A **dish** ("Carbonara") belongs to a **cuisine** (Italian > Roman) and holds one or more **recipes**
to compare. One of them is the main recipe.

## Setup

1. Create a database and user:

   ```sql
   CREATE DATABASE recipe_mgmnt CHARACTER SET utf8mb4;
   CREATE USER 'recipe_mgmnt'@'%' IDENTIFIED BY '…';
   GRANT ALL ON recipe_mgmnt.* TO 'recipe_mgmnt'@'%';
   ```

2. `cp .env.example .env` and fill in the database settings.
3. `npm install && npm run dev`. It listens on http://127.0.0.1:3003 and creates its tables on first start.

Production: put the settings in `/etc/app-configs/recipe-mgmnt/.env` and run `bin/startup.sh --build`,
or use `ecosystem.config.js` with pm2.

There is no login. Keep it on a trusted network.

## Commands

| | |
| --- | --- |
| `npm run dev` | Run with reload |
| `npm run build`, `npm start` | Compile and run |
| `npm run typecheck` | |
| `npm test` | Unit and API tests. The API tests need MariaDB: see the top of `src/api.test.ts`. |
| `npm run migration:run` / `:revert` / `:show` | |

## Layout

```
src/routes/                  HTTP to service calls
src/services/                rules, one service per resource
src/services/media-storage/  storage abstraction: add the digital asset server here
src/lib/                     ingredient parsing, importing, shopping list sums, sanitizing
src/entities/, migrations/   database
docs/API.md                  endpoint reference
spec/                        what was built and why
```
