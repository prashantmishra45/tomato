# Run from a local PowerShell session after checking the Azure for Students credit balance.
param(
    [Parameter(Mandatory)][guid]$Subscription,
    [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{3,50}[a-z0-9]$')][string]$DnsLabel,
    [Parameter(Mandatory)][ipaddress]$AdminIp,
    [Parameter(Mandatory)][string]$PublicKey,
    [ValidatePattern('^[a-z0-9]+$')][string]$Region = 'centralindia',
    [string]$Az = 'az'
)
$ErrorActionPreference = 'Stop'
function Invoke-StudentAzure {
    $result = & $Az @args --subscription $Subscription --only-show-errors
    if ($LASTEXITCODE) { throw 'Azure command failed. Check resource group state before retrying.' }
    return $result
}

if ($DnsLabel -cnotmatch '^[a-z][a-z0-9-]{3,50}[a-z0-9]$') { throw 'Use a lowercase DNS label' }
if ($AdminIp.AddressFamily -ne 'InterNetwork' -or $AdminIp.Equals([ipaddress]::Any)) {
    throw 'Supply a single SSH client public IPv4 address'
}
if (!(Test-Path -LiteralPath $PublicKey -PathType Leaf) -or $PublicKey -notlike '*.pub') {
    throw 'Supply an SSH public key file'
}
$uri = "https://management.azure.com/subscriptions/${Subscription}?api-version=2022-12-01"
$account = Invoke-StudentAzure rest --method get --url $uri -o json | ConvertFrom-Json
if ($account.subscriptionId -ne $Subscription -or $account.state -ne 'Enabled' -or
    $account.displayName -ne 'Azure for Students' -or
    $account.subscriptionPolicies.spendingLimit -ne 'On') {
    throw 'Requires an enabled Azure for Students subscription with spending limit On'
}
$group = "rg-$DnsLabel"
if ((Invoke-StudentAzure group exists -n $group -o tsv) -ne 'false') {
    throw "Use a new group. $group already exists."
}
Invoke-StudentAzure group create -n $group -l $Region -o none
Invoke-StudentAzure network nsg create -g $group -n tomato-nsg -o none
Invoke-StudentAzure network nsg rule create -g $group --nsg-name tomato-nsg -n ssh-admin `
    --priority 100 --direction Inbound --access Allow --protocol Tcp `
    --source-address-prefixes "$AdminIp/32" --destination-port-ranges 22 -o none
Invoke-StudentAzure network nsg rule create -g $group --nsg-name tomato-nsg -n web `
    --priority 110 --direction Inbound --access Allow --protocol Tcp `
    --source-address-prefixes Internet --destination-port-ranges 80 443 -o none
Invoke-StudentAzure vm create -g $group -n tomato --image Canonical:ubuntu-24_04-lts:server:latest --size Standard_B2s `
    --admin-username tomato --authentication-type ssh --ssh-key-values $PublicKey `
    --os-disk-size-gb 32 --storage-sku StandardSSD_LRS --nsg tomato-nsg --nsg-rule NONE `
    --public-ip-sku Standard --public-ip-address tomato-ip --public-ip-address-dns-name $DnsLabel -o none
Invoke-StudentAzure network public-ip show -g $group -n tomato-ip --query dnsSettings.fqdn -o tsv
