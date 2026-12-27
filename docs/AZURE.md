# Azure for Students deployment

> **Live deployment verified (`af8ffc973d6b7d0f84222a261a8bd0f74953ef04`)**
> - Base URL: `https://tomato-live.indiasouthcentral.cloudapp.azure.com` (Swagger `/docs`, health `/actuator/health`)
> - VM: Ubuntu 24.04 (`2` vCPU, `4` GiB RAM), env file `/etc/tomato-live.env` (`600 root root`)
> - Verified: 300 orders / 100 riders / 1,700 pings (`74.756 s` submit, `76.344 s` complete, `3.93/s`, `0` errors/violations/lock waiters, `READY→offer` `599/1223/2041 ms`, `READY→assign` `1374/2634/3471 ms`, SSE p95 `398 ms`), PostgreSQL retained 300 released assignments after full container recreation, Redis AOF enabled, external `/docs` reachable, end-to-end smoke passed (SSE terminal EOF, ETA `293s→36s`, AI `RIDER_EN_ROUTE_TO_PICKUP`, live Groq `calls=1`), HTTPS health `UP` after restart.
> - Pending operational check: confirm effective `AI_LOG_LEVEL=INFO` on the running app container (`stack exec -T app printenv LOGGING_LEVEL_COM_TOMATOLIVE_AI`) and confirm `EVAL_ENABLED` state per competition instructions.
> - Caveats: production run did not kill a worker mid-run and recorded `max_active_per_rider=1`; do not claim every Redis record survived recreation.

Use a dedicated Ubuntu 24.04 x64 VM for evaluation. The VM, Standard public IPv4, managed OS disk and outbound traffic can consume the $100 student credit. Confirm the **Azure for Students** offer, remaining credit, expiry and **Spending limit On** in the Azure portal first. Review the [pricing calculator](https://azure.microsoft.com/pricing/calculator/) for the region and intended runtime. Stop if Azure asks for an upgrade, a payment method or removal of the limit. Use the standard Canonical Ubuntu image and avoid Marketplace add-ons. [Azure spending limits](https://learn.microsoft.com/azure/cost-management-billing/manage/spending-limit)

## 1. Create the VM from Windows PowerShell

Install [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli-windows) or use the Microsoft portable ZIP. Run from the repository root. Use a new SSH key with a passphrase. Enter your network's public IPv4 for the SSH rule. Choose a region permitted by your subscription with Standard_B2s quota. The script uses a 32 GiB Standard SSD, a new resource group and a public DNS label. It queries Azure Resource Manager for the selected subscription and fails closed if the name, state or spending limit differs. It cannot check the credit balance.

```powershell
$az = 'az'
if (Test-Path "$env:TEMP\tomato-tools\azure\bin\az.cmd") {
    $az = "$env:TEMP\tomato-tools\azure\bin\az.cmd"
}
& $az login --output none
& $az account list --query "[?name=='Azure for Students'].{Name:name,Id:id,State:state}" -o table
$sub = Read-Host 'Azure for Students subscription ID'
$ip = Read-Host 'Your public SSH IPv4 address'
$label = 'tomatolive-' + [guid]::NewGuid().ToString('N').Substring(0,10)
$key = "$env:USERPROFILE\.ssh\$label"
New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
ssh-keygen -t ed25519 -f $key
$fqdn = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\azure-vm.ps1 -Subscription $sub -DnsLabel $label -AdminIp $ip -PublicKey "$key.pub" -Region centralindia -Az $az
if ($LASTEXITCODE -or !$fqdn) { throw 'Check the deployment in Azure before continuing' }
$fqdn
ssh -i $key "tomato@$fqdn"
```

Keep the PowerShell session for the later commands. Verify the SSH host fingerprint against Azure Run Command (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) before accepting it. If creation fails, inspect `rg-$label` for allocated resources before retrying. Only TCP 80 and 443 are public. TCP 22 is restricted to the supplied address. [Azure CLI VM reference](https://learn.microsoft.com/cli/azure/vm)

## 2. Install Docker and check out the reviewed SHA

Run over SSH on the fresh VM. Enter the 40-character commit from the reviewed PR when prompted. [Docker Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/)

```bash
set -e
sudo cloud-init status --wait
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo 'deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable' | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
git clone https://github.com/prashantmishra45/tomato.git
cd tomato
read -rp 'Reviewed commit SHA: ' revision
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 1
git checkout --detach "$revision"
```

## 3. Configure and start

Supply the DNS name from step 1, a fresh [Groq Free key](https://console.groq.com/keys) and the exact evaluator signing secret. A separate rehearsal secret also works for private tests. The following one-time setup prompts privately and creates a root-only file outside the checkout. Retain its generated DB password across upgrades. A blank Groq key uses deterministic fallback. Docker administrators can inspect the containers' environment variables. Keep Docker access restricted.

```bash
read -rp 'Azure DNS hostname: ' fqdn
sudo python3 - "$fqdn" <<'PY'
import base64, getpass, os, re, secrets, sys
host = sys.argv[1]
if not re.fullmatch(r'[a-z0-9-]+\.[a-z0-9-]+\.cloudapp\.azure\.com', host):
    raise SystemExit('Expected an Azure VM DNS hostname')
payment = getpass.getpass('Payment webhook secret: ')
groq = getpass.getpass('Groq key: ')
if not payment.strip() or any(c in payment + groq for c in "'\\\r\n"):
    raise SystemExit('Use a nonempty payment secret and single-line values without quotes or backslashes')
os.umask(0o077)
with open('/etc/tomato-live.env', 'x') as f:
    print('PUBLIC_HOST=' + host, 'DB_PASSWORD=' + secrets.token_hex(32),
          'JWT_SECRET=' + base64.b64encode(os.urandom(32)).decode(),
          "PAYMENT_WEBHOOK_SECRET='" + payment + "'", "GROQ_API_KEY='" + groq + "'",
          'AI_LOG_LEVEL=DEBUG', 'EVAL_ENABLED=false', sep='\n', file=f)
PY
stack() { sudo docker compose --env-file /etc/tomato-live.env -f compose.production.yml "$@"; }
stack config --quiet
stack up --build -d --wait --wait-timeout 300
stack ps
curl --retry 12 --retry-delay 5 --retry-all-errors -fsS "https://$fqdn/actuator/health"
```

Caddy stores ACME state on a named volume. DNS must point to this machine and inbound 80/443 must reach Caddy. Caddy overwrites client forwarding headers and flushes SSE. Spring accepts forwarded metadata from its fixed edge address only. The Docker subnet `172.29.77.0/28` must be unused. PostgreSQL and Redis share an internal network. Redis uses AOF with one-second fsync and no eviction. All services restart unless explicitly stopped. Volumes survive container recreation on this VM. Back up PostgreSQL separately before deleting disks or changing database versions. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https) · [Reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

## 4. Verify the evaluation deployment

Keep the evaluator window short. Anyone can mint persistent actors while enabled. On the VM enable the hook and prepare Node 22 from the official image for the optional benchmark. Use a fresh, isolated evaluation database. The workload refuses a populated deployment and never kills the VM worker. It sends real HTTPS traffic via Caddy, including 100 moving riders and 300 paid deliveries. It never invokes Groq. The SQL audit runs via local Compose.

```bash
sudo sed -i 's/^EVAL_ENABLED=false$/EVAL_ENABLED=true/' /etc/tomato-live.env
stack up -d --wait --wait-timeout 180
sudo docker pull node:22-bookworm-slim
node_container=$(sudo docker create node:22-bookworm-slim)
sudo docker cp "$node_container:/usr/local/bin/node" /usr/local/bin/node
sudo docker rm "$node_container"
sudo env COMPOSE_FILE=compose.production.yml /usr/local/bin/node --env-file=/etc/tomato-live.env scripts/phase6.mjs 300 --https
stack down
stack up -d --wait --wait-timeout 180
stack exec -T postgres psql -U tomato -Atc "select count(*) from assignments where released_at is not null"
stack exec -T redis redis-cli info persistence | grep aof_enabled
sleep 65
```

Expect 300 released assignments, no violations and AOF enabled. The wait lets simulated heartbeats expire. Keep volumes attached, including on updates. Run the following in **PowerShell 7 on the workstation** with Node 22.10+ and the same payment secret. Inspect `/docs` and `/v3/api-docs` on the public origin too.

```powershell
$env:BASE_URL = "https://$fqdn"
$env:PAYMENT_WEBHOOK_SECRET = Read-Host 'Webhook secret' -MaskInput
try {
    node scripts/phase7-prod-smoke.mjs
    if ($LASTEXITCODE) { throw 'Public smoke failed' }
} finally {
    Remove-Item Env:PAYMENT_WEBHOOK_SECRET
}
```

Check for a new successful provider exchange on the VM immediately after the smoke. An HTTP 200 alone can indicate fallback. The diagnostic logs only a validated tool count.

```bash
stack logs --since 3m app | grep 'Groq tool exchange succeeded'
```

Record public status, SSE EOF, Groq success, SHA and benchmark results. After evaluation, disable provisioning and verbose diagnostics. Existing evaluator JWTs last two hours.

```bash
sudo sed -i -e 's/^EVAL_ENABLED=true$/EVAL_ENABLED=false/' -e 's/^AI_LOG_LEVEL=DEBUG$/AI_LOG_LEVEL=INFO/' /etc/tomato-live.env
stack up -d --wait --wait-timeout 180
```

## 5. Control credit usage

Track the remaining student balance in Azure Education. Deallocate from PowerShell when the service is no longer needed for evaluation. Disk and public IP charges can continue. Delete the dedicated group in the portal only after saving required data and confirming its contents. Keep the spending limit enabled throughout. [Azure VM billing states](https://learn.microsoft.com/azure/virtual-machines/states-billing)

```powershell
& $az vm deallocate --subscription $sub -g "rg-$label" -n tomato
# To resume later
& $az vm start --subscription $sub -g "rg-$label" -n tomato
```

## 6. Phase 8 frontend deploy & rollback (after PR #5 approval)

`compose.production.yml` builds `Dockerfile.edge`, which embeds the built React SPA into Caddy with zero extra runtime Node process and preserves `/api/*`, `/docs`, `/swagger-ui/*`, `/v3/api-docs*`, and `/actuator/health`.

```bash
# Deploy approved Phase 8 revision (preserves pgdata, redisdata, caddydata volumes)
git fetch origin
git checkout --detach <APPROVED_PHASE_8_SHA>
stack() { sudo docker compose --env-file /etc/tomato-live.env -f compose.production.yml "$@"; }
stack config --quiet
stack up --build -d --wait --wait-timeout 300 caddy app
curl -fsS "https://$fqdn/actuator/health"
curl -fsSI "https://$fqdn/" | head -n 5

# Rollback to backend-only Phase 7 revision af8ffc9 if needed
git checkout --detach af8ffc973d6b7d0f84222a261a8bd0f74953ef04
stack up --build -d --wait --wait-timeout 300 caddy
```
