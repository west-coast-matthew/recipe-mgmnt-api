# recipe-mgmnt-api

REST backend for [recipe-mgmnt-ui](../recipe-mgmnt-ui). TypeScript on Node, Express 5, TypeORM, MariaDB.

A **dish** ("Carbonara") belongs to a **cuisine** (Italian > Roman) and holds one or more **recipes**
to compare. One of them is the main recipe. A dish can build on **techniques** ("Bisque"), each with
steps of its own and filed under a **topic** (Soups > Cream soups).

## Setup

1. Create a database and user:

   ```sql
   CREATE DATABASE recipe_mgmnt CHARACTER SET utf8mb4;
   CREATE USER 'recipe_mgmnt'@'%' IDENTIFIED BY '…';
   GRANT ALL ON recipe_mgmnt.* TO 'recipe_mgmnt'@'%';
   ```

2. Copy `.env.example` to `/etc/app-configs/recipe-mgmnt/.env` and fill in the database settings.
   recipe-mgmnt-ui reads the same file.
3. `npm install && npm run dev`. It listens on http://127.0.0.1:3003 and creates its tables on first start.

Production: with the same settings file in place, run `bin/startup.sh --build`,
or use `ecosystem.config.js` with pm2.

Uploaded images and videos are kept by the asset server (dam-api) at `DAM_URL`. Uploads and deletes go
through this API; browsers load the files from the asset server directly, so they must be able to reach it.
They are in the catalog `DAM_CATALOG` (`recipe-media`), which the first upload creates if it's missing.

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
src/services/media-storage/  storage abstraction: asset server (dam.ts), web links
src/lib/                     ingredient parsing, importing, shopping list sums, sanitizing
src/entities/, migrations/   database
docs/API.md                  endpoint reference
spec/                        what was built and why
```
