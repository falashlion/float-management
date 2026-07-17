# Float Management System — common tasks
# Run `make` or `make help` for the list.

.DEFAULT_GOAL := help
.PHONY: help setup dev seed build start serve clean reset fresh check \
        pg-up pg-down pg-seed pg-serve db-schema db-shell \
        deploy preview vercel-dev

# Local Postgres used to exercise the production (serverless) storage driver.
PG_CONTAINER := fms-pg
PG_PORT      := 55432
PG_URL       := postgres://postgres:postgres@localhost:$(PG_PORT)/fms
# Runs psql inside the container, so no local postgres client is required.
PSQL         := docker exec -i $(PG_CONTAINER) psql -U postgres -d fms

## help: show available targets
help:
	@grep -E '^## ' $(MAKEFILE_LIST) | sed 's/## //' | awk -F': ' '{printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

## setup: install dependencies for server and client
setup: .env
	npm install
	npm install --prefix server
	npm install --prefix client

# Create .env from the example on first run so defaults are present.
.env:
	@test -f .env || (cp .env.example .env && echo "[make] created .env from .env.example")

## dev: run server + client with hot reload (http://localhost:5173)
dev: setup
	npm run dev

## seed: populate server/data/db.json with demo data
seed: setup
	npm run seed

## build: typecheck and build server and client for production
build: setup
	npm run build --prefix server
	npm run build --prefix client

## serve: build everything, then serve the app on http://localhost:4000
serve: build
	npm run start --prefix server

## check: typecheck both packages without emitting
check: setup
	./server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json
	./server/node_modules/.bin/tsc --noEmit -p tsconfig.json
	./client/node_modules/.bin/tsc --noEmit -p client/tsconfig.app.json

## fresh: install, seed, build and serve from a clean slate
fresh: clean setup seed serve

## reset: delete the JSON database (next run recreates it)
reset:
	rm -f server/data/db.json

## clean: remove build output and installed dependencies
clean:
	rm -rf server/dist client/dist
	rm -rf node_modules server/node_modules client/node_modules
	rm -f client/*.tsbuildinfo

# ---------------------------------------------------------------------------
# Postgres — the store used in production/serverless. Without DATABASE_URL the
# app falls back to the JSON file, so these targets let you run the real thing.
# ---------------------------------------------------------------------------

## pg-up: start a local Postgres in Docker (for testing the production driver)
pg-up:
	@docker start $(PG_CONTAINER) 2>/dev/null || \
	  docker run -d --name $(PG_CONTAINER) -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fms \
	    -p $(PG_PORT):5432 postgres:16-alpine
	@printf '[make] waiting for postgres'
	@until docker exec $(PG_CONTAINER) pg_isready -U postgres >/dev/null 2>&1; do printf '.'; sleep 1; done
	@echo " ready on $(PG_URL)"

## pg-down: stop and remove the local Postgres container
pg-down:
	-docker rm -f $(PG_CONTAINER)

## pg-seed: seed the local Postgres with demo data
pg-seed: pg-up setup
	DATABASE_URL=$(PG_URL) DATABASE_SSL=false npm run seed --prefix server

## pg-serve: build and serve against local Postgres (mirrors production storage)
pg-serve: pg-up build
	DATABASE_URL=$(PG_URL) DATABASE_SSL=false npm run start --prefix server

## db-schema: apply server/sql/schema.sql to $$DATABASE_URL (app also auto-creates it)
db-schema:
	@test -n "$(DATABASE_URL)" || (echo "DATABASE_URL is not set" && exit 1)
	psql "$(DATABASE_URL)" -f server/sql/schema.sql

## db-shell: open a psql shell on the local Postgres
db-shell: pg-up
	$(PSQL)

# ---------------------------------------------------------------------------
# Vercel
# ---------------------------------------------------------------------------

## vercel-dev: run the Vercel toolchain locally (serverless emulation)
vercel-dev:
	npx vercel dev

## preview: deploy a Vercel preview build
preview:
	npx vercel

## deploy: deploy to Vercel production (requires DATABASE_URL + CRON_SECRET set there)
deploy:
	npx vercel --prod
