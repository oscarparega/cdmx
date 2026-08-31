# PuntoCasa CDMX

Database-backed explorer for original cadastral and zoning records in Benito Juárez, Mexico City.

## Stack

- Next.js App Router
- PostgreSQL 16 + PostGIS
- Prisma ORM
- MapLibre GL JS

## Local setup

```bash
cp .env.example .env
npm install
npm run db:setup
npm run dev
```

The default import command reads the supplied `catastro2021_BENITO_JUAREZ.*` and `benito_juarez.*` files from `docs/`. Explicit paths can be supplied with the flags documented by `npm run data:import -- ...` in the project plan.

Useful commands:

```bash
npm run data:inspect
npm run data:validate
npm run data:reconcile
npm test
npm run build
```

The importer creates one parent `ZoneRecord` per covered polygon, relates its original cadastral records, and preserves any other zoning rows in that polygon as `AdditionalZoningRecord` rows. Cadastral address matching is used only to choose the parent and is not stored. The importer validates the candidate dataset before replacing the active import.

## Coolify deployment

Create a Git-based Docker Compose application in Coolify with:

- Base directory: `/`
- Compose file: `/docker-compose.coolify.yml`
- Auto Deploy: enabled for the branch you want to publish

Add `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` from `.env.coolify.example` to the Coolify environment. Assign the public domain to the `app` service on container port `3000` (for example, `https://example.com:3000`). Do not expose the `database` or `bootstrap` services.

The source files in `docs/` are intentionally ignored by Git. Decide how those files will be delivered securely to Coolify before enabling the production import. The `postgres-data` volume preserves the database across deployments; configure and test database backups before treating the instance as production.
