# PuntoCasa CDMX

Database-backed explorer for cadastral and zoning information in Benito Juárez, Mexico City.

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

The importer loads a candidate dataset, validates its counts and geometry, and only then replaces the active import. Cadastral values are not market prices, and the planning-potential indicator does not establish development rights.
