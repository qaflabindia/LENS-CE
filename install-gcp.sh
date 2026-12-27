#!/usr/bin/env bash
# =============================================================================
#  LENS — GCP Compute Engine Launcher
#  Provisions a VM, opens firewall rules, installs Docker, deploys the stack.
#  Runs from your LOCAL machine (requires gcloud CLI + docker CLI).
#
#  Usage:
#    bash install-gcp.sh                      # interactive prompts
#    bash install-gcp.sh --project my-proj    # skip project prompt
#    bash install-gcp.sh --teardown           # delete VM + firewall rules
# =============================================================================
set -euo pipefail

# ── Colour helpers ────────────────────────────────────────────────────────────
RED='\033[0;31m'; YELLOW='\033[1;33m'; GREEN='\033[0;32m'
CYAN='\033[0;36m'; BOLD='\033[1m'; DIM='\033[2m'; NC='\033[0m'

info()    { echo -e "${CYAN}${BOLD}[LENS]${NC}  $*"; }
success() { echo -e "${GREEN}${BOLD}[  OK]${NC}  $*"; }
warn()    { echo -e "${YELLOW}${BOLD}[WARN]${NC}  $*"; }
error()   { echo -e "${RED}${BOLD}[ ERR]${NC}  $*" >&2; }
step()    { echo -e "\n${BOLD}━━━  $*  ━━━${NC}"; }
hr()      { echo -e "${DIM}$(printf '─%.0s' {1..70})${NC}"; }

# ── Defaults (override via flags or prompts) ──────────────────────────────────
GCP_PROJECT=""
GCP_ZONE="asia-south1-a"
GCP_REGION="asia-south1"
VM_NAME="lens-vm"
MACHINE_TYPE="e2-standard-4"
DISK_SIZE_GB=80
DISK_TYPE="pd-balanced"
OS_IMAGE="ubuntu-2204-jammy-v20240501"
OS_PROJECT="ubuntu-os-cloud"
REPO_URL="https://github.com/qaflabindia/LENS-CE.git"
LENS_PORT_API=3000
LENS_PORT_CLIENT=5173
LENS_FW_TAG="lens-server"
LENS_DOMAIN=""          # e.g. example.com → lens.example.com / api.lens.example.com
LIXEDIN_DOMAIN=""       # e.g. lixedin.com (defaults to lixedin.$LENS_DOMAIN)

# ── Parse flags ───────────────────────────────────────────────────────────────
TEARDOWN=false
for arg in "$@"; do
    case "$arg" in
        --project=*) GCP_PROJECT="${arg#*=}" ;;
        --project)   shift; GCP_PROJECT="${1:-}" ;;
        --zone=*)    GCP_ZONE="${arg#*=}" ;;
        --vm=*)      VM_NAME="${arg#*=}" ;;
        --type=*)    MACHINE_TYPE="${arg#*=}" ;;
        --domain=*)  LENS_DOMAIN="${arg#*=}" ;;
        --lixedin=*) LIXEDIN_DOMAIN="${arg#*=}" ;;
        --teardown)  TEARDOWN=true ;;
    esac
done

# ── Banner ────────────────────────────────────────────────────────────────────
clear
echo -e "${CYAN}${BOLD}"
cat << 'BANNER'
  ██╗     ███████╗███╗   ██╗███████╗  ·  GCP Launcher
  ██║     ██╔════╝████╗  ██║██╔════╝
  ██║     █████╗  ██╔██╗ ██║███████╗
  ██║     ██╔══╝  ██║╚██╗██║╚════██║
  ███████╗███████╗██║ ╚████║███████║
  ╚══════╝╚══════╝╚═╝  ╚═══╝╚══════╝
BANNER
echo -e "${NC}"
hr

# =============================================================================
#  TEARDOWN MODE
# =============================================================================
if [[ "$TEARDOWN" == true ]]; then
    step "Teardown — delete VM and firewall rules"
    [[ -z "$GCP_PROJECT" ]] && read -rp "GCP project ID: " GCP_PROJECT
    warn "This will permanently delete '${VM_NAME}' in project '${GCP_PROJECT}'."
    read -rp "  Type 'yes' to confirm: " CONFIRM
    [[ "$CONFIRM" != "yes" ]] && { info "Aborted."; exit 0; }

    gcloud compute instances delete "$VM_NAME" \
        --project="$GCP_PROJECT" --zone="$GCP_ZONE" --quiet || true
    gcloud compute firewall-rules delete "allow-lens-web" \
        --project="$GCP_PROJECT" --quiet 2>/dev/null || true
    gcloud compute firewall-rules delete "allow-lens-api" \
        --project="$GCP_PROJECT" --quiet 2>/dev/null || true
    gcloud compute firewall-rules delete "allow-lens-client" \
        --project="$GCP_PROJECT" --quiet 2>/dev/null || true
    gcloud compute firewall-rules delete "allow-lens-https" \
        --project="$GCP_PROJECT" --quiet 2>/dev/null || true
    success "Teardown complete."
    exit 0
fi

# =============================================================================
#  SECTION 1 — GCP INSTANCE SIZING GUIDE
# =============================================================================
step "GCP Instance Sizing Guide"
echo ""
echo -e "  ${BOLD}Recommended machine types for LENS on GCP:${NC}"
echo ""
echo -e "  ${DIM}┌────────────────────┬──────────┬─────────┬──────────┬──────────────────────┐${NC}"
echo -e "  ${DIM}│ Machine type       │ vCPU     │ RAM     │ $/month* │ Use case             │${NC}"
echo -e "  ${DIM}├────────────────────┼──────────┼─────────┼──────────┼──────────────────────┤${NC}"
echo -e "  ${DIM}│ e2-standard-2      │ 2        │  8 GB   │  ~\$49   │ Dev / demo only      │${NC}"
echo -e "  ${DIM}│ e2-standard-4  ✓  │ 4        │ 16 GB   │  ~\$97   │ Default — small team │${NC}"
echo -e "  ${DIM}│ e2-standard-8      │ 8        │ 32 GB   │  ~\$194  │ Prod — multi-tenant  │${NC}"
echo -e "  ${DIM}│ e2-standard-16     │ 16       │ 64 GB   │  ~\$388  │ Prod + Ollama models │${NC}"
echo -e "  ${DIM}│ n2-standard-8      │ 8        │ 32 GB   │  ~\$275  │ Sustained prod load  │${NC}"
echo -e "  ${DIM}└────────────────────┴──────────┴─────────┴──────────┴──────────────────────┘${NC}"
echo -e "  ${DIM}  * asia-south1 on-demand pricing, approximate, excl. disk and egress.${NC}"
echo ""
echo -e "  ${BOLD}Disk recommendation:${NC}"
echo -e "  ${DIM}  80 GB pd-balanced  — default (OS 15 GB + images 30 GB + Ollama 5 GB + data)${NC}"
echo -e "  ${DIM}  100 GB pd-balanced — recommended when running multiple Ollama models${NC}"
echo ""
echo -e "  ${BOLD}Note on Ollama:${NC}"
echo -e "  ${YELLOW}  Ollama with qwen3:4b/phi4-mini requires 16+ GB RAM and 10+ GB free disk.${NC}"
echo -e "  ${YELLOW}  For cloud-only AI (Anthropic/OpenAI), any e2-standard-4 is sufficient.${NC}"
echo ""

# =============================================================================
#  SECTION 2 — PREREQUISITES CHECK (local machine)
# =============================================================================
step "Local Prerequisites Check"

check_cmd() {
    if command -v "$1" &>/dev/null; then
        success "$1 found  ($(command -v "$1"))"
    else
        error "$1 not found. Install it and re-run."
        echo -e "    ${DIM}$2${NC}"
        exit 1
    fi
}

check_cmd "gcloud"  "https://cloud.google.com/sdk/docs/install"
check_cmd "ssh"     "Install OpenSSH"

# gcloud auth check
if ! gcloud auth list --filter=status:ACTIVE --format="value(account)" 2>/dev/null | grep -q "@"; then
    error "No active gcloud account. Run:  gcloud auth login"
    exit 1
fi
GCLOUD_ACCOUNT=$(gcloud auth list --filter=status:ACTIVE --format="value(account)" | head -1)
success "gcloud authenticated as: ${GCLOUD_ACCOUNT}"

# =============================================================================
#  SECTION 3 — CONFIGURATION PROMPTS
# =============================================================================
step "Deployment Configuration"

if [[ -z "$GCP_PROJECT" ]]; then
    CURRENT_PROJECT=$(gcloud config get-value project 2>/dev/null || echo "")
    if [[ -n "$CURRENT_PROJECT" ]]; then
        info "Current gcloud project: ${BOLD}${CURRENT_PROJECT}${NC}"
        read -rp "  Use this project? [Y/n] " USE_CURRENT
        if [[ "$(echo "$USE_CURRENT" | tr '[:upper:]' '[:lower:]')" != "n" ]]; then
            GCP_PROJECT="$CURRENT_PROJECT"
        fi
    fi
    if [[ -z "$GCP_PROJECT" ]]; then
        read -rp "  GCP Project ID: " GCP_PROJECT
    fi
fi

echo ""
echo -e "  ${BOLD}Edit defaults (press Enter to keep):${NC}"
read -rp "  VM name         [${VM_NAME}]: "       _IN;  [[ -n "$_IN" ]] && VM_NAME="$_IN"
read -rp "  Zone            [${GCP_ZONE}]: "      _IN;  [[ -n "$_IN" ]] && GCP_ZONE="$_IN"
read -rp "  Machine type    [${MACHINE_TYPE}]: "  _IN;  [[ -n "$_IN" ]] && MACHINE_TYPE="$_IN"
read -rp "  Disk size (GB)  [${DISK_SIZE_GB}]: "  _IN;  [[ -n "$_IN" ]] && DISK_SIZE_GB="$_IN"

echo ""
echo -e "  ${BOLD}Domain & services (press Enter to skip domain for IP-only deploy):${NC}"
read -rp "  Base domain (e.g. example.com): "  _IN;  [[ -n "$_IN" ]] && LENS_DOMAIN="$_IN"
if [[ -n "$LENS_DOMAIN" ]]; then
    echo -e "  ${DIM}  App URL:  https://lens.${LENS_DOMAIN}${NC}"
    echo -e "  ${DIM}  API URL:  https://api.lens.${LENS_DOMAIN}${NC}"
    _LIXEDIN_DEFAULT="lixedin.${LENS_DOMAIN}"
    [[ -n "$LIXEDIN_DOMAIN" ]] && _LIXEDIN_DEFAULT="$LIXEDIN_DOMAIN"
    read -rp "  Lixedin domain [${_LIXEDIN_DEFAULT}]: " _IN
    LIXEDIN_DOMAIN="${_IN:-$_LIXEDIN_DEFAULT}"
    echo -e "  ${DIM}  Lixedin: https://${LIXEDIN_DOMAIN}${NC}"
fi
info "Hyperledger Fabric DLT is mandatory for this deployment and will be started with --profile dlt."

GCP_REGION="${GCP_ZONE%-*}"

DOMAIN_DISPLAY="${LENS_DOMAIN:-<none — IP-only>}"
DLT_DISPLAY="mandatory (--profile dlt)"

# Compose profiles activated on the VM. DLT is mandatory. This single var feeds the
# build, the `up -d`, and the systemd auto-start unit, so a reboot keeps the same
# service set.
PROFILE_FLAGS_LOCAL="--profile dlt"

echo ""
echo -e "  ${BOLD}Deployment summary:${NC}"
printf  "  %-20s %s\n" "Project:"       "$GCP_PROJECT"
printf  "  %-20s %s\n" "Zone:"          "$GCP_ZONE"
printf  "  %-20s %s\n" "VM name:"       "$VM_NAME"
printf  "  %-20s %s\n" "Machine type:"  "$MACHINE_TYPE"
printf  "  %-20s %s\n" "Disk:"          "${DISK_SIZE_GB} GB pd-balanced"
printf  "  %-20s %s\n" "OS:"            "Ubuntu 22.04 LTS"
printf  "  %-20s %s\n" "Domain:"        "$DOMAIN_DISPLAY"
if [[ -n "$LENS_DOMAIN" ]]; then
printf  "  %-20s %s\n" "Lixedin:"       "${LIXEDIN_DOMAIN}"
fi
printf  "  %-20s %s\n" "DLT:"           "$DLT_DISPLAY"
echo ""
read -rp "  Proceed? [Y/n] " PROCEED
[[ "$(echo "$PROCEED" | tr '[:upper:]' '[:lower:]')" == "n" ]] && { info "Aborted."; exit 0; }

# =============================================================================
#  SECTION 4 — ENV SECRETS COLLECTION
# =============================================================================
step "Secrets Configuration"

echo ""
info "Collecting secrets for the GCP deployment (stored only in VM ~/.env)."
echo -e "  ${DIM}Press Enter to read from local server/.env if the value is already set.${NC}"
echo ""

read_secret() {
    local KEY="$1" HINT="$2" DEFAULT=""
    if [[ -f "server/.env" ]]; then
        DEFAULT=$(grep "^${KEY}=" server/.env 2>/dev/null | cut -d'=' -f2 | tr -d '"' || true)
    fi
    if [[ -n "$DEFAULT" ]]; then
        read -rsp "  ${KEY} [from local .env — press Enter to use]: " VAL
        echo "" >&2
        [[ -z "$VAL" ]] && VAL="$DEFAULT"
    else
        read -rsp "  ${KEY} (${HINT}): " VAL
        echo "" >&2
    fi
    echo "$VAL"
}

ANTHROPIC_KEY=$(read_secret "ANTHROPIC_API_KEY"        "sk-ant-...")
JWT_SECRET=$(read_secret    "JWT_SECRET"               "openssl rand -hex 32")
JWT_REFRESH=$(read_secret   "JWT_REFRESH_SECRET"       "openssl rand -hex 32")
VAULT_KEY=$(read_secret     "LENS_SECRET_VAULT_KEY"    "openssl rand -hex 32")
SOV_PASS=$(read_secret      "SOVEREIGN_ADMIN_PASSWORD" "sovereign admin password")
RAZORPAY_KEY_ID=$(read_secret     "RAZORPAY_KEY_ID"     "rzp_live_...")
RAZORPAY_KEY_SECRET=$(read_secret "RAZORPAY_KEY_SECRET" "Razorpay key secret")
MSG91_API_KEY=$(read_secret       "MSG91_API_KEY"       "MSG91 auth key for OTP delivery")
MSG91_EMAIL_FROM=$(read_secret    "MSG91_EMAIL_FROM"    "verified sender, e.g. noreply@lens.example.com")
MSG91_EMAIL_TEMPLATE_ID=$(read_secret "MSG91_EMAIL_TEMPLATE_ID" "optional email OTP template ID; press Enter to use global_otp")

# Validate nothing critical is blank
for PAIR in "ANTHROPIC_API_KEY:${ANTHROPIC_KEY}" "JWT_SECRET:${JWT_SECRET}" "SOVEREIGN_ADMIN_PASSWORD:${SOV_PASS}" "RAZORPAY_KEY_ID:${RAZORPAY_KEY_ID}" "RAZORPAY_KEY_SECRET:${RAZORPAY_KEY_SECRET}" "MSG91_API_KEY:${MSG91_API_KEY}" "MSG91_EMAIL_FROM:${MSG91_EMAIL_FROM}"; do
    K="${PAIR%%:*}"; V="${PAIR#*:}"
    if [[ -z "$V" ]]; then
        error "${K} cannot be empty."
        exit 1
    fi
done
success "All secrets collected."

# =============================================================================
#  SECTION 5 — CREATE VM
# =============================================================================
step "Provisioning GCP VM"

# Check if VM already exists
if gcloud compute instances describe "$VM_NAME" \
        --project="$GCP_PROJECT" --zone="$GCP_ZONE" &>/dev/null; then
    warn "VM '${VM_NAME}' already exists in zone '${GCP_ZONE}'."
    read -rp "  Reuse existing VM and continue with deployment? [Y/n] " REUSE
    [[ "$(echo "$REUSE" | tr '[:upper:]' '[:lower:]')" == "n" ]] && { info "Aborted. Use --teardown to delete first."; exit 1; }
else
    info "Creating VM '${VM_NAME}' (${MACHINE_TYPE}, ${DISK_SIZE_GB} GB SSD, Ubuntu 22.04)..."
    gcloud compute instances create "$VM_NAME" \
        --project="$GCP_PROJECT" \
        --zone="$GCP_ZONE" \
        --machine-type="$MACHINE_TYPE" \
        --boot-disk-size="${DISK_SIZE_GB}GB" \
        --boot-disk-type="$DISK_TYPE" \
        --image="$OS_IMAGE" \
        --image-project="$OS_PROJECT" \
        --tags="$LENS_FW_TAG" \
        --metadata="enable-oslogin=TRUE" \
        --scopes="cloud-platform"

    success "VM '${VM_NAME}' created."
fi

# Get external IP
EXTERNAL_IP=$(gcloud compute instances describe "$VM_NAME" \
    --project="$GCP_PROJECT" --zone="$GCP_ZONE" \
    --format="value(networkInterfaces[0].accessConfigs[0].natIP)")
info "External IP: ${BOLD}${EXTERNAL_IP}${NC}"

# =============================================================================
#  SECTION 6 — FIREWALL RULES
# =============================================================================
step "Firewall Rules"

open_fw() {
    local NAME="$1" ALLOW="$2" DESC="$3"
    if gcloud compute firewall-rules describe "$NAME" --project="$GCP_PROJECT" &>/dev/null; then
        info "Firewall rule '${NAME}' already exists — skipping."
    else
        gcloud compute firewall-rules create "$NAME" \
            --project="$GCP_PROJECT" \
            --allow="${ALLOW}" \
            --target-tags="$LENS_FW_TAG" \
            --source-ranges="0.0.0.0/0" \
            --description="$DESC" \
            --quiet
        success "Opened ${ALLOW}  (${NAME})"
    fi
}

open_fw "allow-lens-web"  "tcp:80,tcp:443"  "LENS HTTP/HTTPS (Nginx)"
if [[ -z "$LENS_DOMAIN" ]]; then
    # No domain: expose raw ports so the app is reachable via IP
    open_fw "allow-lens-api"     "tcp:${LENS_PORT_API}"     "LENS API (direct)"
    open_fw "allow-lens-client"  "tcp:${LENS_PORT_CLIENT}"  "LENS Client (direct)"
else
    info "Domain set — Nginx will handle all ingress on 80/443; raw service ports not exposed."
fi

# =============================================================================
#  SECTION 7 — BOOTSTRAP SCRIPT (piped to VM via SSH)
# =============================================================================
step "Installing Docker & deploying LENS on VM"

info "SSHing into ${VM_NAME}... (this may take 30s on first boot)"
sleep 10   # give the VM time to finish SSH daemon startup

# Write the remote bootstrap inline — executed on the VM by a here-document
gcloud compute ssh "$VM_NAME" \
    --project="$GCP_PROJECT" \
    --zone="$GCP_ZONE" \
    --command="bash -s" -- << REMOTE
#!/usr/bin/env bash
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'
info()    { echo -e "\${CYAN}\${BOLD}[LENS]\${NC}  \$*"; }
success() { echo -e "\${GREEN}\${BOLD}[  OK]\${NC}  \$*"; }
warn()    { echo -e "\${YELLOW}\${BOLD}[WARN]\${NC}  \$*"; }
error()   { echo -e "\${RED}\${BOLD}[ ERR]\${NC}  \$*"; }

# ── 1. System update ──────────────────────────────────────────────────────────
info "Updating system packages..."
sudo apt-get update -qq
sudo apt-get install -y -qq git curl ca-certificates gnupg lsb-release \
    openssl python3-cryptography

# ── 2. Install Docker ─────────────────────────────────────────────────────────
if command -v docker &>/dev/null; then
    success "Docker already installed: \$(docker --version)"
else
    info "Installing Docker Engine..."
    sudo install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
        | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    sudo chmod a+r /etc/apt/keyrings/docker.gpg
    echo "deb [arch=\$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu \$(. /etc/os-release && echo \"\$VERSION_CODENAME\") stable" \
        | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
    sudo apt-get update -qq
    sudo apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
    sudo usermod -aG docker "\$USER"
    sudo systemctl enable --now docker
    success "Docker installed."
fi

# ── 3. Clone or update repo ───────────────────────────────────────────────────
LENS_DIR="\$HOME/lens"
if [[ -d "\$LENS_DIR/.git" ]]; then
    info "Repo already cloned — pulling latest..."
    git -C "\$LENS_DIR" pull --ff-only
else
    info "Cloning LENS repo..."
    git clone "${REPO_URL}" "\$LENS_DIR"
fi
cd "\$LENS_DIR"

# ── 3a. Hyperledger Fabric preparation (crypto + chaincode) ──────────────────
    AGENTIC_DIR="\$HOME/agentic-ledger"
    TEST_NETWORK="\${AGENTIC_DIR}/fabric-samples/test-network"

    # Install Fabric CLI binaries (configtxgen, cryptogen, peer, osnadmin)
    if ! command -v configtxgen &>/dev/null; then
        info "Installing Hyperledger Fabric CLI binaries (v2.5.12)..."
        FABRIC_VER="2.5.12"
        FABRIC_ARCH="\$(uname -m | sed 's/x86_64/amd64/g' | sed 's/aarch64/arm64/g')"
        FABRIC_URL="https://github.com/hyperledger/fabric/releases/download/v\${FABRIC_VER}/hyperledger-fabric-linux-\${FABRIC_ARCH}-\${FABRIC_VER}.tar.gz"
        mkdir -p /tmp/fabric-bins
        curl -sSL --retry 5 "\${FABRIC_URL}" | tar xz -C /tmp/fabric-bins
        sudo mv /tmp/fabric-bins/bin/configtxgen /usr/local/bin/
        sudo mv /tmp/fabric-bins/bin/cryptogen   /usr/local/bin/
        sudo mv /tmp/fabric-bins/bin/peer        /usr/local/bin/
        sudo mv /tmp/fabric-bins/bin/osnadmin    /usr/local/bin/
        rm -rf /tmp/fabric-bins
        success "Fabric CLI binaries installed."
    else
        info "Fabric CLI binaries already present."
    fi

    # Clone fabric-samples (provides test-network config + scripts)
    # Check for configtx.yaml specifically — the directory may exist without .git
    # (e.g. created partially by Docker bind-mounts on a previous run).
    if [[ ! -f "\${AGENTIC_DIR}/fabric-samples/test-network/configtx/configtx.yaml" ]]; then
        info "Fetching fabric-samples configtx via sparse checkout..."
        mkdir -p "\${AGENTIC_DIR}"
        if [[ ! -d "\${AGENTIC_DIR}/fabric-samples/.git" ]]; then
            git clone --depth 1 https://github.com/hyperledger/fabric-samples.git "\${AGENTIC_DIR}/fabric-samples"
        else
            # Directory exists with git — just ensure configtx is present
            git -C "\${AGENTIC_DIR}/fabric-samples" sparse-checkout set test-network/configtx 2>/dev/null || true
            git -C "\${AGENTIC_DIR}/fabric-samples" checkout 2>/dev/null || true
        fi
        success "fabric-samples configtx ready."
    else
        info "fabric-samples already present."
    fi

    # Write chaincode-js (agentic-ledger Node.js chaincode)
    if [[ ! -f "\${AGENTIC_DIR}/chaincode-js/index.js" ]]; then
        info "Writing agentic-ledger chaincode source..."
        mkdir -p "\${AGENTIC_DIR}/chaincode-js/lib"

        cat > "\${AGENTIC_DIR}/chaincode-js/package.json" << 'CCPKGJSON'
{
    "name": "agentic-ledger",
    "version": "1.0.0",
    "description": "Agentic Ledger Chaincode in JavaScript",
    "main": "index.js",
    "engines": { "node": ">=18", "npm": ">=8" },
    "scripts": { "start": "fabric-chaincode-node start" },
    "dependencies": {
        "fabric-contract-api": "^2.5.4",
        "fabric-shim": "^2.5.4"
    }
}
CCPKGJSON

        cat > "\${AGENTIC_DIR}/chaincode-js/index.js" << 'CCIDXJS'
'use strict';
const AgenticLedgerContract = require('./lib/agentic-ledger');
module.exports.AgenticLedgerContract = AgenticLedgerContract;
module.exports.contracts = [AgenticLedgerContract];
CCIDXJS

        cat > "\${AGENTIC_DIR}/chaincode-js/lib/agentic-ledger.js" << 'CCLIBJS'
'use strict';
const { Contract } = require('fabric-contract-api');

class AgenticLedgerContract extends Contract {
    constructor() { super('AgenticLedger'); }

    async ReceiptExists(ctx, id) {
        const buffer = await ctx.stub.getState(id);
        return (!!buffer && buffer.length > 0);
    }

    async RecordStateTransition(ctx, id, orgId, taskId, sessionHex, delegationId,
        previousState, newState, eventType, parentHash,
        makerAgent, checkerAgent, authorityScopeStr,
        riskLevel, policyVersion, policyHash, datasetHash,
        modelVersion, confidenceScore, actor, signaturesStr,
        parentAgentDid, childAgentDid, spawnDepth) {
        const txTimestamp = new Date(ctx.stub.getTxTimestamp().seconds.low * 1000).toISOString();
        const exists = await this.ReceiptExists(ctx, id);
        if (exists) {
            const buffer = await ctx.stub.getState(id);
            const receipt = JSON.parse(buffer.toString());
            const newSignatures = JSON.parse(signaturesStr);
            receipt.signatures = [...new Set([...receipt.signatures, ...newSignatures])];
            receipt.lastUpdated = txTimestamp;
            await ctx.stub.putState(id, Buffer.from(JSON.stringify(receipt)));
            ctx.stub.setEvent('StateTransitionRecorded', Buffer.from(JSON.stringify({ id, taskId, newState, riskLevel })));
            return;
        }
        const receipt = {
            id, orgId, taskId, sessionHex, delegationId,
            previousState, newState, eventType, parentHash,
            makerAgent, checkerAgent, authorityScope: JSON.parse(authorityScopeStr),
            riskLevel, policyVersion, policyHash, datasetHash,
            modelVersion, confidenceScore: parseFloat(confidenceScore),
            timestamp: txTimestamp, lastUpdated: txTimestamp, actor,
            signatures: JSON.parse(signaturesStr),
            parentAgentDid: parentAgentDid || '',
            childAgentDid: childAgentDid || '',
            spawnDepth: parseInt(spawnDepth || '0', 10),
            docType: 'state_transition'
        };
        await ctx.stub.putState(id, Buffer.from(JSON.stringify(receipt)));
        ctx.stub.setEvent('StateTransitionRecorded', Buffer.from(JSON.stringify({ id, taskId, newState, riskLevel })));
    }

    async QueryStateTransition(ctx, id) {
        const buffer = await ctx.stub.getState(id);
        if (!buffer || buffer.length === 0) throw new Error(\`The state transition \${id} does not exist\`);
        return buffer.toString();
    }

    async GetTaskHistory(ctx, taskId) {
        const queryString = JSON.stringify({ selector: { docType: 'state_transition', taskId }, sort: [{ timestamp: 'asc' }] });
        const iterator = await ctx.stub.getQueryResult(queryString);
        const results = [];
        let result = await iterator.next();
        while (!result.done) {
            try { results.push(JSON.parse(Buffer.from(result.value.value.toString()).toString('utf8'))); }
            catch (err) { results.push(result.value.value.toString()); }
            result = await iterator.next();
        }
        return JSON.stringify(results);
    }

    async RecordSettlement(ctx, id, taskId, artifactHash, artifactType, merkleRoot, signaturesStr) {
        const txTimestamp = new Date(ctx.stub.getTxTimestamp().seconds.low * 1000).toISOString();
        if (await this.ReceiptExists(ctx, id)) throw new Error(\`The settlement \${id} already exists\`);
        const settlement = { id, taskId, artifactHash, artifactType, merkleRoot,
            signatures: JSON.parse(signaturesStr), timestamp: txTimestamp, docType: 'institutional_settlement' };
        await ctx.stub.putState(id, Buffer.from(JSON.stringify(settlement)));
    }
}
module.exports = AgenticLedgerContract;
CCLIBJS
        success "Chaincode source written."
    else
        info "Chaincode source already present."
    fi

    # Generate crypto materials with cryptogen (idempotent)
    if [[ ! -d "\${TEST_NETWORK}/organizations/peerOrganizations/org1.example.com" ]]; then
        info "Generating Fabric crypto materials..."
        cryptogen generate \
            --config="\${TEST_NETWORK}/organizations/cryptogen/crypto-config-orderer.yaml" \
            --output="\${TEST_NETWORK}/organizations"
        cryptogen generate \
            --config="\${TEST_NETWORK}/organizations/cryptogen/crypto-config-org1.yaml" \
            --output="\${TEST_NETWORK}/organizations"
        cryptogen generate \
            --config="\${TEST_NETWORK}/organizations/cryptogen/crypto-config-org2.yaml" \
            --output="\${TEST_NETWORK}/organizations"

        # Regenerate connection profiles with the freshly generated TLS certs
        cd "\${TEST_NETWORK}" && bash organizations/ccp-generate.sh && cd "\${LENS_DIR}"
        success "Crypto materials generated."
    else
        info "Crypto materials already present."
    fi

# ── 4. Resolve URLs ───────────────────────────────────────────────────────────
# BUG FIX: use lens.DOMAIN / api.lens.DOMAIN naming, not app.DOMAIN / api.DOMAIN
LENS_DOMAIN_REMOTE="${LENS_DOMAIN}"
LIXEDIN_DOMAIN_REMOTE="${LIXEDIN_DOMAIN}"

if [[ -n "\${LENS_DOMAIN_REMOTE}" ]]; then
    APP_DOMAIN="lens.\${LENS_DOMAIN_REMOTE}"
    API_DOMAIN="api.lens.\${LENS_DOMAIN_REMOTE}"
    APP_URL="https://\${APP_DOMAIN}"
    API_URL="https://\${API_DOMAIN}"
    LEDGER_MOCK=false
else
    APP_DOMAIN="${EXTERNAL_IP}"
    API_DOMAIN="${EXTERNAL_IP}"
    APP_URL="http://${EXTERNAL_IP}:${LENS_PORT_CLIENT}"
    API_URL="http://${EXTERNAL_IP}:${LENS_PORT_API}"
    LEDGER_MOCK=false
fi

# ── 4a. Generate RSA key pair for Lixedin publisher ──────────────────────────
info "Generating RSA-2048 key pair for Lixedin publisher..."
openssl genrsa -out /tmp/lens-publisher.pem 2048 2>/dev/null
openssl rsa -in /tmp/lens-publisher.pem -pubout -out /tmp/lens-publisher.pub 2>/dev/null
# Single-line PEM for .env (TypeScript reads and replaces \\n → newlines)
LIXEDIN_PRIVATE_KEY_ONELINE="\$(cat /tmp/lens-publisher.pem | tr '\n' '|' | sed 's/|/\\\\n/g')"
LIXEDIN_TENANT_DID="did:lens:sovereign:\$(echo "\${LENS_DOMAIN_REMOTE:-localhost}" | tr '.' '-')"
success "Publisher key pair generated. DID: \${LIXEDIN_TENANT_DID}"

# ── 4b. Encrypt sovereign admin password (AES-256-GCM) ───────────────────────
# BUG FIX: seed.ts reads SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED, not plaintext.
# Format: LENS-SOV-PWD-v1.<base64url(JSON({iv,tag,ciphertext}))>
# Key:    SOVEREIGN_ADMIN_PASSWORD_KEY = base64url(32 random bytes)
info "Encrypting sovereign admin password..."
echo -n "${SOV_PASS}" > /tmp/.sov_pass
cat > /tmp/gen_sov.py << 'PYEOF'
import os, base64, json
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

password = open('/tmp/.sov_pass').read()
key_bytes = os.urandom(32)
key_b64url = base64.urlsafe_b64encode(key_bytes).rstrip(b'=').decode()

iv = os.urandom(12)
ct_and_tag = AESGCM(key_bytes).encrypt(iv, password.encode(), None)
ct, tag = ct_and_tag[:-16], ct_and_tag[-16:]

envelope = {
    'iv':         base64.urlsafe_b64encode(iv).rstrip(b'=').decode(),
    'tag':        base64.urlsafe_b64encode(tag).rstrip(b'=').decode(),
    'ciphertext': base64.urlsafe_b64encode(ct).rstrip(b'=').decode(),
}
env_b64 = base64.urlsafe_b64encode(
    json.dumps(envelope, separators=(',', ':')).encode()
).rstrip(b'=').decode()

print(key_b64url)
print(f'LENS-SOV-PWD-v1.{env_b64}')
PYEOF

SOV_CREDS="\$(python3 /tmp/gen_sov.py)"
SOV_KEY="\$(echo "\${SOV_CREDS}" | head -1)"
SOV_ENCRYPTED="\$(echo "\${SOV_CREDS}" | tail -1)"
rm -f /tmp/.sov_pass /tmp/gen_sov.py
success "Sovereign password encrypted."

# ── 5. Write .env ─────────────────────────────────────────────────────────────
info "Writing .env..."
VERAMO_SECRET_KEY="\$(openssl rand -hex 32)"
LIXEDIN_SSO_SECRET="\$(openssl rand -hex 32)"
LIXEDIN_SYNC_SECRET="\$(openssl rand -hex 32)"
cat > .env << ENVEOF
DATABASE_URL=postgresql://lens_user:lens_password@postgres:5432/lens_db
REDIS_URL=redis://redis:6379
KAFKA_BROKERS=kafka:9092
SUPERVISION_EVENTS_TOPIC=lens.supervision.events
SUPERVISION_EVENTS_GROUP_ID=lens-supervision-metrics
SUPERVISION_EVENTS_PARTITIONS=12
SUPERVISION_EVENTS_REPLICATION_FACTOR=1
NODE_ENV=production
PORT=3000
ANTHROPIC_API_KEY=${ANTHROPIC_KEY}
JWT_SECRET=${JWT_SECRET}
JWT_REFRESH_SECRET=${JWT_REFRESH}
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
LENS_SECRET_VAULT_KEY=${VAULT_KEY}
RAZORPAY_KEY_ID=${RAZORPAY_KEY_ID}
RAZORPAY_KEY_SECRET=${RAZORPAY_KEY_SECRET}
MSG91_API_KEY=${MSG91_API_KEY}
MSG91_EMAIL_FROM=${MSG91_EMAIL_FROM}
MSG91_EMAIL_TEMPLATE_ID=${MSG91_EMAIL_TEMPLATE_ID}
SOVEREIGN_ADMIN_PASSWORD_KEY=\${SOV_KEY}
SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED=\${SOV_ENCRYPTED}
VERAMO_SECRET_KEY=\${VERAMO_SECRET_KEY}
ENABLE_LEDGER_MOCK=\${LEDGER_MOCK}
LENS_ENABLED_TOOLSETS=code_executor,internet_access,pdf_renderer
LENS_DEPLOYMENT_MODE=cloud
LENS_PUBLIC_API_URL=\${API_URL}
CLIENT_URL=\${APP_URL}
EXTRA_CORS_ORIGINS=\${APP_URL},https://\${LIXEDIN_DOMAIN_REMOTE},https://www.\${LIXEDIN_DOMAIN_REMOTE}
LIXEDIN_SSO_SECRET=\${LIXEDIN_SSO_SECRET}
LIXEDIN_SYNC_SECRET=\${LIXEDIN_SYNC_SECRET}
LIXEDIN_API_URL=http://lixedin_api:4001
LIXEDIN_UI_URL=https://\${LIXEDIN_DOMAIN_REMOTE}
LIXEDIN_BASE_URL=https://\${LIXEDIN_DOMAIN_REMOTE}
LIXEDIN_TENANT_DID=\${LIXEDIN_TENANT_DID}
LIXEDIN_PRIVATE_KEY_PEM=\${LIXEDIN_PRIVATE_KEY_ONELINE}
ENVEOF
chmod 600 .env
success ".env written."

# ── 5a1. Lixedin server env (gitignored — never shipped via git clone) ───────
# BUG FIX: lixedin/server/.env is proprietary/gitignored, so a fresh clone has
# no env_file for the lixedin_api service and docker compose refuses to start.
# JWT_SECRET / ADMIN_JWT_SECRET / ADMIN_SEED_KEY are not overridden by the
# compose environment: block, so real secrets must be generated here rather
# than reusing the local dev placeholders from lixedin/server/.env.example.
info "Writing lixedin/server/.env..."
mkdir -p lixedin/server
cat > lixedin/server/.env << LIXSERVEOF
NODE_ENV=production
PORT=4001
DATABASE_URL=postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db
JWT_SECRET=\$(openssl rand -hex 32)
ADMIN_JWT_SECRET=\$(openssl rand -hex 32)
ADMIN_SEED_KEY=\$(openssl rand -hex 32)
BASE_URL=https://\${LIXEDIN_DOMAIN_REMOTE}
LIXSERVEOF
chmod 600 lixedin/server/.env
success "lixedin/server/.env written."

# ── 5a. Lixedin UI build-time env (Vite bakes VITE_* at build time) ──────────
# BUG FIX: without this, VITE_LENS_UI_URL defaults to localhost:5173 in the
# built image and SSO redirects go to localhost instead of the real app domain.
info "Writing lixedin/ui/.env.production..."
cat > lixedin/ui/.env.production << LIUIEOF
VITE_LENS_UI_URL=\${APP_URL}
VITE_LIXEDIN_API_URL=
LIUIEOF
success "lixedin/ui/.env.production written."

# ── 5b. Create shared directory required by docker volume bind-mount ──────────
# BUG FIX: docker compose fails if the host bind-mount path does not exist.
mkdir -p "\${LENS_DIR}/shared"

# ── 6. Write docker-compose override ─────────────────────────────────────────
info "Writing docker-compose.gcp.yml..."
cat > docker-compose.gcp.yml << GCPEOF
services:
  api:
    environment:
      NODE_ENV: production
      LENS_DEPLOYMENT_MODE: cloud
      RATE_LIMIT_ENABLED: "true"
      RATE_LIMIT_MAX: "1000"
      RATE_LIMIT_WINDOW_MS: "900000"
      LENS_PUBLIC_API_URL: \${API_URL}
      KAFKA_BROKERS: kafka:9092
      SUPERVISION_EVENTS_TOPIC: lens.supervision.events
      SUPERVISION_EVENTS_GROUP_ID: lens-supervision-metrics
      LIXEDIN_UI_URL: https://\${LIXEDIN_DOMAIN_REMOTE}
  client:
    build:
      args:
        VITE_API_URL: \${API_URL}
        VITE_LIXEDIN_UI_URL: https://\${LIXEDIN_DOMAIN_REMOTE}
        VITE_RAZORPAY_KEY_ID: \${RAZORPAY_KEY_ID:-}
    environment:
      VITE_API_URL: \${API_URL}
      VITE_LIXEDIN_UI_URL: https://\${LIXEDIN_DOMAIN_REMOTE}
  lixedin_api:
    environment:
      NODE_ENV: production
GCPEOF
success "docker-compose.gcp.yml written."

# ── 7. Nginx reverse proxy ────────────────────────────────────────────────────
if [[ -n "\${LENS_DOMAIN_REMOTE}" ]]; then
    info "Installing Nginx + Certbot..."
    sudo apt-get install -y -qq nginx certbot python3-certbot-nginx

    info "Writing Nginx config for \${APP_DOMAIN} / \${API_DOMAIN} / \${LIXEDIN_DOMAIN_REMOTE}..."
    sudo tee /etc/nginx/sites-available/lens > /dev/null << NGINXEOF
# LENS App (React + Vite dev server on :5173)
server {
    listen 80;
    server_name \${APP_DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location /socket.io/ {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host localhost;
    }
    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection "upgrade";
        # BUG FIX: Vite dev server rejects requests where Host != localhost.
        # Using \\\$host here causes a 403. Force localhost.
        proxy_set_header Host localhost;
    }
}
# LENS API (Express on :3000)
server {
    listen 80;
    server_name \${API_DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location /socket.io/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \\\$host;
    }
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        client_max_body_size 50m;
    }
}
# Lixedin Exchange (UI :4002 + API :4001)
server {
    listen 80;
    server_name \${LIXEDIN_DOMAIN_REMOTE} www.\${LIXEDIN_DOMAIN_REMOTE};
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location /api/ {
        # BUG FIX: trailing slash after the upstream URL causes nginx to strip
        # the /api/ prefix before forwarding → routes not found in lixedin_api.
        # No trailing slash: nginx forwards /api/... unchanged.
        proxy_pass http://127.0.0.1:4001;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_read_timeout 300s;
        client_max_body_size 50m;
    }
    location / {
        proxy_pass http://127.0.0.1:4002;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
NGINXEOF

    sudo ln -sf /etc/nginx/sites-available/lens /etc/nginx/sites-enabled/lens
    sudo rm -f /etc/nginx/sites-enabled/default
    sudo nginx -t && sudo systemctl reload nginx
    success "Nginx configured."
fi

# ── 7a. DLT external volumes (required once — see docs/GETTING_STARTED.md) ───
# BUG FIX: docker-compose.yml declares these as external:true, expecting them
# to already exist. A fresh host has none, so compose refuses to start.
info "Creating external DLT volumes (idempotent)..."
for VOL in compose_orderer.example.com compose_peer0.org1.example.com compose_peer0.org2.example.com; do
    sudo docker volume inspect "\${VOL}" &>/dev/null || sudo docker volume create "\${VOL}" >/dev/null
done
success "DLT volumes ready."

# ── 8. Build and start ────────────────────────────────────────────────────────
COMPOSE_CMD="sudo docker compose -f docker-compose.yml -f docker-compose.gcp.yml"

info "Building Docker images (first run ~10 min)..."
\${COMPOSE_CMD} ${PROFILE_FLAGS_LOCAL} build

info "Starting services..."
\${COMPOSE_CMD} ${PROFILE_FLAGS_LOCAL} up -d

# ── 9. Wait for databases ─────────────────────────────────────────────────────
info "Waiting for lens_postgres..."
RETRIES=40
until sudo docker exec lens_postgres pg_isready -U lens_user -d lens_db -q 2>/dev/null; do
    (( RETRIES-- ))
    [[ \$RETRIES -le 0 ]] && { error "lens_postgres did not start in time."; exit 1; }
    sleep 3
done
success "lens_postgres ready."

info "Waiting for lixedin_postgres..."
RETRIES=40
until sudo docker exec lixedin_postgres pg_isready -U lixedin -d lixedin_db -q 2>/dev/null; do
    (( RETRIES-- ))
    [[ \$RETRIES -le 0 ]] && { error "lixedin_postgres did not start in time."; exit 1; }
    sleep 3
done
success "lixedin_postgres ready."

info "Waiting for lens_kafka..."
RETRIES=40
until sudo docker exec lens_kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server 127.0.0.1:9092 --list >/dev/null 2>&1; do
    (( RETRIES-- ))
    [[ \$RETRIES -le 0 ]] && { error "lens_kafka did not start in time."; exit 1; }
    sleep 3
done
success "lens_kafka ready."

# ── 10. Register Lixedin publisher BEFORE seed ────────────────────────────────
# BUG FIX: the seed drains the Lixedin outbox immediately after creating profiles.
# The drain calls LENS's publisher service, which signs payloads with the RSA key
# and POSTs to lixedin_api. If the trusted_publishers row doesn't exist, lixedin
# returns 403 and all outbox entries stay FAILED. Register first so the drain succeeds.
info "Waiting for lixedin_api to be ready..."
RETRIES=30
until sudo docker exec lixedin_api wget -qO- http://localhost:4001/health 2>/dev/null | grep -q '"status"'; do
    (( RETRIES-- ))
    [[ \$RETRIES -le 0 ]] && { warn "lixedin_api health-check timed out — continuing."; break; }
    sleep 5
done

# ── 10. Factory reset application data before seeding ────────────────────────
factory_reset_postgres() {
    local CONTAINER="\$1" DB_USER="\$2" DB_NAME="\$3" LABEL="\$4"
    info "Factory resetting \${LABEL} database..."

    local TABLES
    TABLES="\$(sudo docker exec "\${CONTAINER}" psql -U "\${DB_USER}" -d "\${DB_NAME}" -Atc "SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';")"

    if [[ -z "\${TABLES}" ]]; then
        info "No application tables found in \${LABEL}; skipping truncate."
        return
    fi

    sudo docker exec "\${CONTAINER}" psql -U "\${DB_USER}" -d "\${DB_NAME}" -v ON_ERROR_STOP=1 \
        -c "TRUNCATE TABLE \${TABLES} RESTART IDENTITY CASCADE;"
    success "\${LABEL} application data wiped."
}

info "Running LENS migrations before factory reset..."
sudo docker exec \
    -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
    lens_api npx prisma migrate deploy --schema /app/prisma/schema.prisma

info "Running Lixedin migrations before factory reset..."
sudo docker exec \
    -e DATABASE_URL="postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db" \
    lixedin_api npx prisma migrate deploy --schema /app/prisma/schema.prisma

factory_reset_postgres lens_postgres lens_user lens_db "LENS"
factory_reset_postgres lixedin_postgres lixedin lixedin_db "Lixedin"

info "Registering Lixedin publisher (trusted_publishers table)..."
# Write the registration Python script using a quoted heredoc so that none of its
# syntax is processed by either the local or the remote shell before Python runs.
echo -n "\${LIXEDIN_TENANT_DID}" > /tmp/lens-tenant-did
cat > /tmp/register_pub.py << 'PYPUBEOF'
import subprocess, sys

tenant_did = open('/tmp/lens-tenant-did').read().strip()
pub_key    = open('/tmp/lens-publisher.pub').read().strip()

# Use dollar-quoting so the PEM (which contains +/ but no \$pk\$) is safe in SQL.
sql = (
    'INSERT INTO trusted_publishers ("tenantDid",name,"publicKeyPem",status,"registeredAt") '
    "VALUES ('" + tenant_did + "','LENS Production Publisher',\$pk\$" + pub_key + "\$pk\$,'ACTIVE',NOW()) "
    'ON CONFLICT ("tenantDid") DO UPDATE SET '
    'name=EXCLUDED.name,"publicKeyPem"=EXCLUDED."publicKeyPem",status=\'ACTIVE\';'
)

r = subprocess.run(
    ['sudo','docker','exec','-i','lixedin_postgres',
     'psql','-U','lixedin','-d','lixedin_db'],
    input=sql.encode(), capture_output=True
)
sys.stdout.buffer.write(r.stdout)
if r.returncode != 0:
    sys.stderr.buffer.write(r.stderr)
    sys.exit(1)
PYPUBEOF

python3 /tmp/register_pub.py && success "Lixedin publisher registered."

# ── 11. Migrations + seed ─────────────────────────────────────────────────────
# BUG FIX: seed.ts reads SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED from the container's
# env (loaded via env_file: .env). Do NOT override with plaintext SOVEREIGN_ADMIN_PASSWORD —
# that env var is not read by seed.ts and causes the sovereign upsert to be skipped.
info "Seeding database..."
sudo docker exec \
    -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
    lens_api npx tsx prisma/seed.ts

success "Database seeded."

# Reset any outbox entries that still failed (e.g. lixedin_api was still starting)
sudo docker exec lixedin_postgres psql -U lixedin -d lixedin_db -c \
    "UPDATE lixedin_publication_outbox SET status='PENDING',\"retryCount\"=0,\"lastError\"=NULL,\"scheduledAt\"=NOW() WHERE status='FAILED';" \
    2>/dev/null || true

success "Database ready."

# ── 11a. Hyperledger Fabric — channel + chaincode bootstrap ──────────────────
    AGENTIC_DIR="\$HOME/agentic-ledger"
    TEST_NETWORK="\${AGENTIC_DIR}/fabric-samples/test-network"
    ORDERER_CA="\${TEST_NETWORK}/organizations/ordererOrganizations/example.com/tlsca/tlsca.example.com-cert.pem"
    ORDERER_ADMIN_CERT="\${TEST_NETWORK}/organizations/ordererOrganizations/example.com/orderers/orderer.example.com/tls/server.crt"
    ORDERER_ADMIN_KEY="\${TEST_NETWORK}/organizations/ordererOrganizations/example.com/orderers/orderer.example.com/tls/server.key"
    ORG1_CA="\${TEST_NETWORK}/organizations/peerOrganizations/org1.example.com/tlsca/tlsca.org1.example.com-cert.pem"
    ORG2_CA="\${TEST_NETWORK}/organizations/peerOrganizations/org2.example.com/tlsca/tlsca.org2.example.com-cert.pem"
    ORG1_ADMIN_MSP="\${TEST_NETWORK}/organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp"
    ORG2_ADMIN_MSP="\${TEST_NETWORK}/organizations/peerOrganizations/org2.example.com/users/Admin@org2.example.com/msp"
    PEERCFG="\${TEST_NETWORK}/compose/docker/peercfg"
    CHANNEL_BLOCK="\${TEST_NETWORK}/channel-artifacts/mychannel.block"

    # Common env for Fabric CLI
    export CORE_PEER_TLS_ENABLED=true
    export FABRIC_CFG_PATH="\${PEERCFG}"

    # ── Wait for orderer to accept connections ────────────────────────────────
    info "Waiting for Fabric orderer to be ready..."
    RETRIES=36
    until osnadmin channel list -o localhost:7053 \
            --ca-file "\${ORDERER_CA}" \
            --client-cert "\${ORDERER_ADMIN_CERT}" \
            --client-key "\${ORDERER_ADMIN_KEY}" &>/dev/null; do
        (( RETRIES-- ))
        [[ \$RETRIES -le 0 ]] && { error "Orderer not ready after 3 min — aborting Fabric bootstrap."; exit 1; }
        sleep 5
    done
    success "Orderer ready."

    # ── Wait for peers ────────────────────────────────────────────────────────
    info "Waiting for peer0.org1 to be ready..."
    RETRIES=24
    until sudo docker exec peer0.org1.example.com peer version &>/dev/null; do
        (( RETRIES-- ))
        [[ \$RETRIES -le 0 ]] && { error "peer0.org1 not ready — aborting Fabric bootstrap."; exit 1; }
        sleep 5
    done
    success "Peers ready."

    # ── Channel bootstrap (idempotent) ────────────────────────────────────────
    if osnadmin channel list -o localhost:7053 \
            --ca-file "\${ORDERER_CA}" \
            --client-cert "\${ORDERER_ADMIN_CERT}" \
            --client-key "\${ORDERER_ADMIN_KEY}" 2>/dev/null | grep -q '"mychannel"'; then
        info "Channel 'mychannel' already exists — skipping creation."
    else
        info "Creating channel 'mychannel'..."
        mkdir -p "\${TEST_NETWORK}/channel-artifacts"

        # Genesis block
        FABRIC_CFG_PATH="\${TEST_NETWORK}/configtx" configtxgen \
            -profile ChannelUsingRaft \
            -outputBlock "\${CHANNEL_BLOCK}" \
            -channelID mychannel

        # Orderer joins
        osnadmin channel join --channelID mychannel \
            --config-block "\${CHANNEL_BLOCK}" \
            -o localhost:7053 \
            --ca-file "\${ORDERER_CA}" \
            --client-cert "\${ORDERER_ADMIN_CERT}" \
            --client-key "\${ORDERER_ADMIN_KEY}"

        # Give orderer a moment to activate the channel
        sleep 5

        # peer0.org1 joins
        export FABRIC_CFG_PATH="\${PEERCFG}"
        export CORE_PEER_LOCALMSPID=Org1MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG1_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:7051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG1_CA}"
        peer channel join -b "\${CHANNEL_BLOCK}"

        # peer0.org2 joins
        export CORE_PEER_LOCALMSPID=Org2MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG2_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:9051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG2_CA}"
        peer channel join -b "\${CHANNEL_BLOCK}"

        success "Channel 'mychannel' created and peers joined."
    fi

    # ── Chaincode lifecycle (idempotent) ──────────────────────────────────────
    export CORE_PEER_LOCALMSPID=Org1MSP
    export CORE_PEER_MSPCONFIGPATH="\${ORG1_ADMIN_MSP}"
    export CORE_PEER_ADDRESS=localhost:7051
    export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG1_CA}"
    export FABRIC_CFG_PATH="\${PEERCFG}"

    if peer lifecycle chaincode querycommitted \
            --channelID mychannel --name agentic-ledger \
            --tls --cafile "\${ORDERER_CA}" \
            -o localhost:7050 2>/dev/null | grep -q 'agentic-ledger'; then
        info "Chaincode 'agentic-ledger' already committed — skipping."
    else
        info "Deploying chaincode 'agentic-ledger'..."
        CC_PKG="/tmp/agentic-ledger.tar.gz"

        # Pull the Node.js chaincode builder image before packaging —
        # the peer spawns it on first invoke via the host Docker socket.
        info "Pulling fabric-nodeenv:2.5 (required by peer to build Node chaincode)..."
        sudo docker pull hyperledger/fabric-nodeenv:2.5

        peer lifecycle chaincode package "\${CC_PKG}" \
            --path "\${AGENTIC_DIR}/chaincode-js" \
            --lang node \
            --label agentic-ledger_1.0

        PACKAGE_ID=\$(peer lifecycle chaincode calculatepackageid "\${CC_PKG}")
        info "Package ID: \${PACKAGE_ID}"

        # Install + approve for org1
        peer lifecycle chaincode install "\${CC_PKG}"
        peer lifecycle chaincode approveformyorg \
            --channelID mychannel --name agentic-ledger \
            --version 1.0 --package-id "\${PACKAGE_ID}" --sequence 1 \
            --tls --cafile "\${ORDERER_CA}" -o localhost:7050

        # Install + approve for org2
        export CORE_PEER_LOCALMSPID=Org2MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG2_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:9051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG2_CA}"

        peer lifecycle chaincode install "\${CC_PKG}"
        peer lifecycle chaincode approveformyorg \
            --channelID mychannel --name agentic-ledger \
            --version 1.0 --package-id "\${PACKAGE_ID}" --sequence 1 \
            --tls --cafile "\${ORDERER_CA}" -o localhost:7050

        # Commit (both orgs must have approved)
        export CORE_PEER_LOCALMSPID=Org1MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG1_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:7051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG1_CA}"

        peer lifecycle chaincode commit \
            --channelID mychannel --name agentic-ledger \
            --version 1.0 --sequence 1 \
            --tls --cafile "\${ORDERER_CA}" -o localhost:7050 \
            --peerAddresses localhost:7051 --tlsRootCertFiles "\${ORG1_CA}" \
            --peerAddresses localhost:9051 --tlsRootCertFiles "\${ORG2_CA}"

        success "Chaincode 'agentic-ledger' committed."

        # Warm up both chaincode containers immediately so that discovery
        # finds active endorsers when the API first connects.
        info "Warming up chaincode containers on both peers..."
        export CORE_PEER_LOCALMSPID=Org1MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG1_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:7051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG1_CA}"
        peer chaincode query -C mychannel -n agentic-ledger \
            -c '{"function":"QueryStateTransition","Args":["warmup"]}' \
            --tls --cafile "\${ORDERER_CA}" 2>/dev/null || true

        export CORE_PEER_LOCALMSPID=Org2MSP
        export CORE_PEER_MSPCONFIGPATH="\${ORG2_ADMIN_MSP}"
        export CORE_PEER_ADDRESS=localhost:9051
        export CORE_PEER_TLS_ROOTCERT_FILE="\${ORG2_CA}"
        peer chaincode query -C mychannel -n agentic-ledger \
            -c '{"function":"QueryStateTransition","Args":["warmup"]}' \
            --tls --cafile "\${ORDERER_CA}" 2>/dev/null || true

        success "Chaincode containers warmed up."
    fi

    # ── Wallet identity import (idempotent) ───────────────────────────────────
    WALLET_FILE="\${LENS_DIR}/server/wallet/appUser.id"
    if [[ -f "\${WALLET_FILE}" ]]; then
        info "Wallet already has appUser — skipping identity import."
    else
        info "Importing appUser wallet identity..."
        MSP_PATH="\${ORG1_ADMIN_MSP}"
        CERT_FILE="\$(ls "\${MSP_PATH}/signcerts/"*-cert.pem 2>/dev/null | head -1)"
        KEY_FILE="\$(ls "\${MSP_PATH}/keystore/"* 2>/dev/null | head -1)"
        if [[ -n "\${CERT_FILE}" ]] && [[ -f "\${CERT_FILE}" ]] && [[ -n "\${KEY_FILE}" ]]; then
            sudo mkdir -p "\${LENS_DIR}/server/wallet"
            sudo chown "\$(id -u):\$(id -g)" "\${LENS_DIR}/server/wallet"
            export WALLET_PY_CERT="\${CERT_FILE}"
            export WALLET_PY_KEY="\${KEY_FILE}"
            export WALLET_PY_OUT="\${WALLET_FILE}"
            python3 - << 'WALLETPY'
import json, os
cert = open(os.environ['WALLET_PY_CERT']).read()
key  = open(os.environ['WALLET_PY_KEY']).read()
wallet = {"credentials": {"certificate": cert, "privateKey": key}, "mspId": "Org1MSP", "type": "X.509", "version": 1}
with open(os.environ['WALLET_PY_OUT'], 'w') as f:
    json.dump(wallet, f, indent=2)
print("appUser.id written to " + os.environ['WALLET_PY_OUT'])
WALLETPY
            success "Wallet identity imported."
        else
            warn "Crypto materials not found — wallet import skipped. Run import-fabric-identity.cjs manually."
        fi
    fi

    success "Fabric network fully bootstrapped."

    # Restart the API so it establishes a fresh gateway connection to the now-live
    # channel. Without this, ledger writes attempted during seeding (before bootstrap
    # completed) may have left the gateway in an error state.
    info "Restarting lens_api to reconnect to Fabric..."
    sudo docker restart lens_api
    RETRIES=20
    until sudo docker inspect lens_api --format '{{.State.Health.Status}}' 2>/dev/null | grep -q healthy; do
        (( RETRIES-- ))
        [[ \$RETRIES -le 0 ]] && { warn "lens_api health-check timed out after Fabric restart."; break; }
        sleep 5
    done
    success "lens_api reconnected to Fabric."

# ── 12. SSL certificate ───────────────────────────────────────────────────────
if [[ -n "\${LENS_DOMAIN_REMOTE}" ]]; then
    info "Requesting SSL certificates (DNS must already point to this IP)..."
    ADMIN_EMAIL="admin@\${LENS_DOMAIN_REMOTE}"

    # LENS app + API
    sudo certbot --nginx \
        -d "\${APP_DOMAIN}" \
        -d "\${API_DOMAIN}" \
        --non-interactive --agree-tos -m "\${ADMIN_EMAIL}" --redirect \
        && success "SSL certificate for \${APP_DOMAIN} + \${API_DOMAIN} installed." \
        || warn "Certbot failed for LENS domains — run manually after DNS propagates."

    # Lixedin (try with www; fall back to bare domain if www has no DNS record)
    sudo certbot --nginx \
        -d "\${LIXEDIN_DOMAIN_REMOTE}" \
        -d "www.\${LIXEDIN_DOMAIN_REMOTE}" \
        --non-interactive --agree-tos -m "\${ADMIN_EMAIL}" --redirect \
        && success "SSL certificate for \${LIXEDIN_DOMAIN_REMOTE} installed." \
        || sudo certbot --nginx \
               -d "\${LIXEDIN_DOMAIN_REMOTE}" \
               --non-interactive --agree-tos -m "\${ADMIN_EMAIL}" --redirect \
               && success "SSL certificate for \${LIXEDIN_DOMAIN_REMOTE} (no www) installed." \
               || warn "Certbot failed for Lixedin domain — run manually after DNS propagates:
  sudo certbot --nginx -d \${LIXEDIN_DOMAIN_REMOTE} --agree-tos -m \${ADMIN_EMAIL} --redirect"
fi

# ── 13. systemd auto-start on reboot ─────────────────────────────────────────
info "Setting up auto-start on reboot..."
LENS_HOME="\$HOME/lens"
sudo tee /etc/systemd/system/lens.service > /dev/null << SVCEOF
[Unit]
Description=LENS Docker Stack
Requires=docker.service
After=docker.service network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=\${LENS_HOME}
ExecStart=/usr/bin/docker compose -f docker-compose.yml -f docker-compose.gcp.yml ${PROFILE_FLAGS_LOCAL} up -d
ExecStop=/usr/bin/docker compose -f docker-compose.yml -f docker-compose.gcp.yml ${PROFILE_FLAGS_LOCAL} down
TimeoutStartSec=300

[Install]
WantedBy=multi-user.target
SVCEOF

sudo systemctl daemon-reload
sudo systemctl enable lens.service
success "Auto-start enabled (lens.service)."

echo ""
echo "════════════════════════════════════════"
echo " LENS is running on this VM"
echo "════════════════════════════════════════"
REMOTE

# =============================================================================
#  SECTION 8 — SUMMARY
# =============================================================================
step "GCP Deployment Complete"
hr
echo ""
echo -e "  ${GREEN}${BOLD}✓  LENS is deployed on GCP${NC}"
echo ""
echo -e "  ${BOLD}VM${NC}"
printf  "  %-20s %s\n" "Name:"         "${VM_NAME}"
printf  "  %-20s %s\n" "Zone:"         "${GCP_ZONE}"
printf  "  %-20s %s\n" "Type:"         "${MACHINE_TYPE}"
printf  "  %-20s %s\n" "Disk:"         "${DISK_SIZE_GB} GB pd-balanced"
printf  "  %-20s %s\n" "External IP:"  "${EXTERNAL_IP}"
echo ""
echo -e "  ${BOLD}Application${NC}"
if [[ -n "${LENS_DOMAIN}" ]]; then
    echo -e "    App      →  ${CYAN}https://lens.${LENS_DOMAIN}${NC}"
    echo -e "    API      →  ${CYAN}https://api.lens.${LENS_DOMAIN}${NC}"
    echo -e "    Lixedin  →  ${CYAN}https://${LIXEDIN_DOMAIN}${NC}"
else
    echo -e "    Client  →  ${CYAN}http://${EXTERNAL_IP}:${LENS_PORT_CLIENT}${NC}"
    echo -e "    API     →  ${CYAN}http://${EXTERNAL_IP}:${LENS_PORT_API}${NC}"
fi
echo ""
echo -e "  ${BOLD}Services${NC}"
printf  "  %-20s %s\n" "Core + Lixedin:" "running"
printf  "  %-20s %s\n" "Event bus:"      "Kafka running"
printf  "  %-20s %s\n" "Ollama AI:"      "running (qwen3:4b pull on first boot)"
printf  "  %-20s %s\n" "DLT:"            "Hyperledger Fabric (--profile dlt, mandatory)"
echo ""
echo -e "  ${BOLD}Seed credentials${NC}"
printf  "  %-16s %-24s %s\n" "Sovereign Admin" "sovereign@lens.com"  "${SOV_PASS}"
printf  "  %-16s %-24s %s\n" "Tenant Admin"    "admin@lens.com"      "printed by the seed step above"
printf  "  %-16s %-24s %s\n" "Doer"            "doer@lens.com"       "printed by the seed step above"
printf  "  %-16s %-24s %s\n" "Reviewer"        "reviewer@lens.com"   "printed by the seed step above"
printf  "  %-16s %-24s %s\n" "Client"          "client@lens.com"     "printed by the seed step above"
echo ""
echo -e "  ${BOLD}Management commands${NC}"
echo -e "    ${DIM}SSH into VM${NC}"
echo -e "    gcloud compute ssh ${VM_NAME} --project=${GCP_PROJECT} --zone=${GCP_ZONE}"
echo ""
echo -e "    ${DIM}View API logs${NC}"
echo -e "    gcloud compute ssh ${VM_NAME} --project=${GCP_PROJECT} --zone=${GCP_ZONE} \\"
echo -e "      --command='sudo docker logs lens_api -f'"
echo ""
echo -e "    ${DIM}View all logs${NC}"
echo -e "    gcloud compute ssh ${VM_NAME} --project=${GCP_PROJECT} --zone=${GCP_ZONE} \\"
echo -e "      --command='cd ~/lens && sudo docker compose -f docker-compose.yml -f docker-compose.gcp.yml logs -f'"
echo ""
echo -e "    ${DIM}Re-seed only${NC}"
echo -e "    gcloud compute ssh ${VM_NAME} --project=${GCP_PROJECT} --zone=${GCP_ZONE} \\"
echo -e "      --command='cd ~/lens && sudo docker exec -e DATABASE_URL=postgresql://lens_user:lens_password@postgres:5432/lens_db lens_api npx tsx prisma/seed.ts'"
echo ""
echo -e "    ${DIM}Teardown (delete VM + firewall)${NC}"
echo -e "    bash install-gcp.sh --teardown --project=${GCP_PROJECT}"
echo ""
if [[ -n "${LENS_DOMAIN}" ]]; then
    echo -e "  ${YELLOW}${BOLD}DNS setup required (if not done):${NC}"
    echo -e "  ${YELLOW}  Point these A records to ${EXTERNAL_IP}:${NC}"
    echo -e "  ${YELLOW}    lens.${LENS_DOMAIN}         →  ${EXTERNAL_IP}${NC}"
    echo -e "  ${YELLOW}    api.lens.${LENS_DOMAIN}     →  ${EXTERNAL_IP}${NC}"
    echo -e "  ${YELLOW}    ${LIXEDIN_DOMAIN}  →  ${EXTERNAL_IP}${NC}"
    echo -e "  ${YELLOW}    www.${LIXEDIN_DOMAIN}  →  ${EXTERNAL_IP}  (optional)${NC}"
    echo -e "  ${YELLOW}  Then if SSL failed, re-run certbot on the VM:${NC}"
    echo -e "  ${YELLOW}    sudo certbot --nginx -d lens.${LENS_DOMAIN} -d api.lens.${LENS_DOMAIN} --agree-tos -m admin@${LENS_DOMAIN} --redirect${NC}"
    echo -e "  ${YELLOW}    sudo certbot --nginx -d ${LIXEDIN_DOMAIN} --agree-tos -m admin@${LENS_DOMAIN} --redirect${NC}"
else
    echo -e "  ${YELLOW}${BOLD}Optional next steps:${NC}"
    echo -e "  ${YELLOW}  • Point a domain at ${EXTERNAL_IP} and re-run with --domain=yourdomain.com${NC}"
fi
echo -e "  ${YELLOW}  • Set LENS_ENABLED_TOOLSETS per your security policy.${NC}"
hr
echo ""
