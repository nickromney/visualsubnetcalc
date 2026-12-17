.DEFAULT_GOAL := help

PORT ?= 8080
IMAGE := visualsubnetcalc

##@ Everyday

.PHONY: help
help: ## Show this help
	@echo "Visual Subnet Calculator"
	@echo
	@echo "Usage: make <target> [PORT=8080]"
	@awk 'BEGIN {FS = ":.*## "} \
		/^##@ / {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} \
		/^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: dev
dev: node_modules/.package-lock.json ## Build, serve on http://localhost:8080 and rebuild when src/ changes
	@PORT=$(PORT) node scripts/dev.mjs

.PHONY: build
build: node_modules/.package-lock.json ## Build the site from src/ into dist/
	npm run build

.PHONY: install
install: node_modules/.package-lock.json ## Install npm packages (the other targets do this when needed)

node_modules/.package-lock.json: package.json package-lock.json
	npm ci
	@touch $@

.PHONY: clean
clean: ## Delete test reports and results
	rm -rf playwright-report test-results blob-report

##@ Docker

.PHONY: up
up: ## Build the image and run it in the background on http://localhost:8080
	docker build -t $(IMAGE) .
	@docker rm -f $(IMAGE) >/dev/null 2>&1 || true
	docker run -d --rm --name $(IMAGE) -p 127.0.0.1:$(PORT):8080 $(IMAGE)
	@echo "Running at http://localhost:$(PORT). Stop it with: make down"

.PHONY: down
down: ## Stop the container started by make up
	docker stop $(IMAGE)

##@ Tests

.PHONY: test
test: node_modules/.package-lock.json ## Run the Playwright tests in Chromium and Firefox (Firefox needs Docker on macOS)
	npm test

.PHONY: test-chromium
test-chromium: node_modules/.package-lock.json ## Run the Playwright tests in Chromium only, without Docker
	npx playwright test --project=chromium

.PHONY: proofs
proofs: ## Check the Dafny proofs of the subnet calculations (needs Dafny 4)
	npm run verify-proofs

.PHONY: ci
ci: node_modules/.package-lock.json ## Run the full check that runs before every push
	scripts/hooks/run-local-ci.sh --execute

# Verification skill (skills/verify-visualsubnetcalc): builds dist/, serves it on 127.0.0.1:8280, drives headless browsers. Targets come from verify-kit: verify, verify-dry-run, verify-test.
VERIFY_SKILL := skills/verify-visualsubnetcalc
include $(VERIFY_SKILL)/verify.mk
