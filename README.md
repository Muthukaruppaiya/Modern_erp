# Modern_erp

Indian Market ERP (Phase 1)

Modular ERP for Indian SMBs: multi-company, GST-ready documents (CGST/SGST/IGST), inventory, purchase and sales.

GST filing, e-invoice and government portal integration are **not** implemented.

## Stack

- Web: React + Vite + Tailwind
- API: Node.js + Express + Prisma
- DB: PostgreSQL

## Local setup

This machine already has PostgreSQL 17 on port **5432**. The app uses:

- database: `indian_erp` (see `.env` locally; do not commit secrets)

1. `npm install`
2. Create DB + role (once): `npm run db:setup`
3. Apply schema: `cd apps/api` then `npx prisma migrate dev`
4. `npm run dev:api` (from repo root)
5. `npm run dev:web`

API: http://localhost:4000/health  
Web: http://localhost:5173

Register the first company at `/register`. Financial year is April–March.

Amounts are INR. Dates in the UI are DD-MM-YYYY.
