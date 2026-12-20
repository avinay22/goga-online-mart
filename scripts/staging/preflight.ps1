# Read-only local staging preflight. Never deploys, migrates or prints env values.
[CmdletBinding()]
param(
    [string]$RepoRoot = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent)
)
$ErrorActionPreference = 'Stop'
$failed = 0
$compose = @('compose','--env-file','.env.staging','-f','compose.staging.yml')
function Docker-Text([string[]]$DockerArgs) {
    try {
        $raw = & docker @DockerArgs 2>&1
        if ($LASTEXITCODE -ne 0) { throw 'Docker command failed' }
        return (($raw | ForEach-Object { $_.ToString() }) -join "`n").Trim()
    } catch {
        # Never emit raw Docker config, inspect payloads or errors.
        throw 'Docker command failed; inspect locally without copying env/secrets.'
    }
}
function Result([string]$Label,[bool]$Pass,[string]$Detail='') {
    if (!$Pass) { $script:failed++ }
    $status = if ($Pass) { 'PASS' } else { 'FAIL' }
    Write-Output ("${status}: ${Label}" + $(if ($Detail) { ' - ' + $Detail } else { '' }))
}
function Inspect-Field([string]$Id,[string]$Format) {
    return Docker-Text @('inspect','--format',$Format,$Id)
}
function Compose-Text([string[]]$Extra) {
    return Docker-Text ($compose + $Extra)
}
Push-Location $RepoRoot
try {
    if (!(Test-Path -LiteralPath '.env.staging') -or !(Test-Path -LiteralPath 'compose.staging.yml')) {
        Result 'Local staging configuration files exist' $false
        exit 1
    }
    try {
        $null = Compose-Text @('config','--quiet')
        Result 'Compose configuration validates' $true
        $backend = Compose-Text @('ps','-q','backend')
        $db = Compose-Text @('ps','-q','db')
        $migrate = Compose-Text @('ps','-a','-q','migrate')
        $ids = @($backend,$db,$migrate)
        if (@($ids | Where-Object { $_ -notmatch '^[0-9a-f]{12,64}$' }).Count -gt 0) {
            Result 'Exactly one backend, database and migration job' $false
            exit 1
        }
        Result 'Exactly one backend, database and migration job' $true

        $backHealth = Inspect-Field $backend '{{.State.Health.Status}}'
        $dbHealth = Inspect-Field $db '{{.State.Health.Status}}'
        Result 'Backend and database containers healthy' ($backHealth -eq 'healthy' -and $dbHealth -eq 'healthy')
        $migrationStatus = Inspect-Field $migrate '{{.State.Status}} {{.State.ExitCode}}'
        Result 'Migration container completed successfully' ($migrationStatus -eq 'exited 0')

        $backPorts = (Inspect-Field $backend '{{json .HostConfig.PortBindings}}') | ConvertFrom-Json
        $dbPorts = (Inspect-Field $db '{{json .HostConfig.PortBindings}}') | ConvertFrom-Json
        $backBinding = @($backPorts.'4000/tcp')
        $backProperties = @($backPorts.PSObject.Properties)
        $loopback = $backProperties.Count -eq 1 -and $backBinding.Count -eq 1 -and
            $backBinding[0].HostIp -eq '127.0.0.1' -and $backBinding[0].HostPort -eq '4400'
        $dbUnpublished = $null -eq $dbPorts -or @($dbPorts.PSObject.Properties).Count -eq 0
        Result 'Backend bound only to 127.0.0.1:4400' $loopback
        Result 'Database has no published host port' $dbUnpublished

        try {
            # Do not query the host port if the expected binding is absent.
            if (!$loopback) { throw 'Unexpected port mapping' }
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:4400/health' -TimeoutSec 5
            Result 'API and live database health' ($health.status -eq 'ok' -and $health.db -eq 'ok')
        } catch {
            Result 'API and live database health' $false
        }

        # Probe inside the running container without returning any secrets.
        $probe = @'
import { loadEnv } from './dist/config/env.js';
const e=loadEnv();
const keys=['MSG91_AUTH_KEY','MSG91_TEMPLATE_ID','BREVO_API_KEY','BREVO_SENDER_EMAIL','GOOGLE_ROUTES_API_KEY','CASHFREE_CLIENT_ID','CASHFREE_CLIENT_SECRET','PAYMENT_WEBHOOK_SECRET','EXPO_PUSH_ACCESS_TOKEN'];
let rejected=false;
try { loadEnv({...process.env,NODE_ENV:'production'}); } catch { rejected=true; }
const safe=e.NODE_ENV==='staging' && e.LOCAL_STAGING_AUTH && e.ALLOW_MOCK_MESSAGING
  && e.PAYMENT_PROVIDER==='off' && e.SMS_PROVIDER==='mock' && e.EMAIL_PROVIDER==='mock'
  && (e.PUSH_PROVIDER===undefined || e.PUSH_PROVIDER==='off')
  && !keys.some(k=>Boolean(process.env[k])) && process.getuid()!==0 && rejected;
if(!safe) process.exit(1);
console.log('safe');
'@
        try {
            $probeResult = Compose-Text @('exec','-T','backend','node','--input-type=module','-e',$probe)
            Result 'Synthetic runtime, no external provider keys, non-root, production mock refusal' ($probeResult -eq 'safe')
        } catch {
            Result 'Synthetic runtime, no external provider keys, non-root, production mock refusal' $false
        }

        # Compare the deployed ledger to exact local migration bytes (including
        # line endings, just as the project's migration runner hashes them).
        # This does NOT assert that the application image was built at HEAD.
        $rows = Compose-Text @('exec','-T','db','psql','-X','-qAt','-v','ON_ERROR_STOP=1',
            '-U','nijomart','-d','nijomart_staging','-F','|',
            '-c','SELECT filename, checksum FROM schema_migrations ORDER BY filename')
        $deployed = @{}
        foreach ($row in ($rows -split "`n")) {
            $pieces = $row.Trim() -split '\|',2
            if ($pieces.Count -ne 2 -or $pieces[1] -notmatch '^[0-9a-f]{64}$') {
                throw 'Unexpected migration ledger format'
            }
            $deployed[$pieces[0]] = $pieces[1]
        }
        $expected = @(Get-ChildItem -LiteralPath 'supabase/migrations' -File -Filter '*.sql' | Sort-Object Name)
        if (!$expected.Count) { throw 'No local migrations' }
        $missing = @()
        $mismatched = @()
        foreach ($file in $expected) {
            if (!$deployed.ContainsKey($file.Name)) { $missing += $file.Name; continue }
            $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($hash -ne $deployed[$file.Name]) { $mismatched += $file.Name }
        }
        $extraCount = @($deployed.Keys | Where-Object { $_ -notin $expected.Name }).Count
        $matches = $missing.Count -eq 0 -and $mismatched.Count -eq 0 -and $extraCount -eq 0
        Result 'Deployed migration ledger matches checkout' $matches "$($deployed.Count) deployed / $($expected.Count) expected"
        if ($missing.Count) { Write-Output ('Missing reviewed migration(s): ' + ($missing -join ', ')) }
        if ($mismatched.Count) { Write-Output ('Checksum mismatch (do not modify applied migrations): ' + ($mismatched -join ', ')) }
        if ($extraCount) { Write-Output "Unexpected migration count: $extraCount" }
    } catch {
        Result 'Preflight commands completed' $false 'A local command failed; no deployment attempted.'
    }
    Write-Output 'Read only: no changes to containers, schema, accounts or secrets.'
    Write-Output 'A matching ledger alone does not prove image revision, review approval, backups or remote readiness.'
    if ($failed) { exit 1 }
    exit 0
} finally {
    Pop-Location
}
