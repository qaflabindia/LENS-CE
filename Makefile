.PHONY: help install install-gcp seed reset flush risk-demo prune-chaincode-images fabric-clean fabric-up fabric-down dev-up dev-down

FABRIC_TEST_NETWORK := ../agentic-ledger/fabric-samples/test-network

help:
	@echo ""
	@echo "LENS — available targets:"
	@echo ""
	@echo "  Launchers:"
	@echo "    make install           Build images + start + migrate + seed (local Docker)"
	@echo "    make install-gcp       Provision GCP VM and deploy (requires gcloud CLI)"
	@echo "    make seed              Re-seed running local containers"
	@echo "    make risk-demo         Base seed + GRC/risk module demo fill (SOC 2 + ISO 27001)"
	@echo "    make reset             Wipe DB and reseed (destructive — 5s abort window)"
	@echo "    make flush             Truncate LENS + Lixedin DB data without seeding"
	@echo ""
	@echo "  Development:"
	@echo "    make dev-up            Start core services via docker compose"
	@echo "    make dev-down          Stop all services"
	@echo ""
	@echo "  Fabric DLT:"
	@echo "    make fabric-up         Start with Fabric DLT profile"
	@echo "    make fabric-down       Tear down Fabric test-network"
	@echo "    make prune-chaincode-images  Remove stale Fabric chaincode images"
	@echo ""

install:
	bash install.sh

install-gcp:
	bash install-gcp.sh

seed:
	bash install.sh --seed-only

risk-demo:
	bash install.sh --risk-demo

reset:
	bash install.sh --reset

flush:
	bash install.sh --flush

prune-chaincode-images:
	scripts/fabric-hygiene.sh

fabric-clean: prune-chaincode-images

fabric-up:
	bash scripts/ensure-lixedin-secrets.sh
	ENABLE_LEDGER_MOCK=false docker compose --profile dlt up -d

fabric-down:
	cd $(FABRIC_TEST_NETWORK) && ./network.sh down
	scripts/fabric-hygiene.sh

dev-up:
	bash scripts/ensure-lixedin-secrets.sh
	docker compose up -d

dev-down:
	docker compose down
