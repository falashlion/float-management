-- Float Management System — Postgres schema
--
-- The application creates this table automatically on first connect, so running this
-- file is optional. It is here so the schema is reviewable, and so a DBA can provision
-- the database ahead of deploy (e.g. where the app role has no DDL rights).
--
-- Apply with:  make db-schema        (uses $DATABASE_URL)
--        or:   psql "$DATABASE_URL" -f server/sql/schema.sql

CREATE TABLE IF NOT EXISTS fms_document (
  -- Single-row table: the whole Database document lives in `doc`.
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  doc        jsonb NOT NULL,
  -- Incremented on every write. Reserved for optimistic concurrency; correctness
  -- today comes from the SELECT ... FOR UPDATE row lock taken by withDb().
  version    bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Convenience views over the document, for ad-hoc reporting in psql.
-- The application does not read these.
CREATE OR REPLACE VIEW fms_services AS
SELECT s.*
FROM fms_document d,
     jsonb_to_recordset(d.doc -> 'services') AS s (
       id text, name text, category text, bank text,
       "currentBalance" numeric, status text, active boolean
     )
WHERE d.id = 1;

CREATE OR REPLACE VIEW fms_requests AS
SELECT r.*
FROM fms_document d,
     jsonb_to_recordset(d.doc -> 'requests') AS r (
       id text, "serviceId" text, amount numeric, status text,
       "initiatorName" text, "approverName" text, "createdAt" text, "decidedAt" text
     )
WHERE d.id = 1;
