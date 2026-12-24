# Run only against the disposable local Docker staging project.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Push-Location $root

function Invoke-StagingCompose {
    & docker compose -p nijomart-staging --env-file .env.staging -f compose.staging.yml @args
    if ($LASTEXITCODE -ne 0) { throw 'Staging Docker command failed' }
}

$restoreDb = 'nijomart_restore_' + [Guid]::NewGuid().ToString('N')
$dumpPath = "/tmp/$restoreDb.dump"
$created = $false
$dumpStarted = $false
$stopped = $false

try {
    if (!(Test-Path .env.staging)) { throw 'Missing ignored .env.staging' }
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:4400/health' -TimeoutSec 10
    if ($health.status -ne 'ok' -or $health.db -ne 'ok') { throw 'Staging must be healthy before rehearsal' }
    Invoke-StagingCompose stop backend
    $stopped = $true
    $dumpStarted = $true

    Invoke-StagingCompose exec -T db sh -c "umask 077; pg_dump -U nijomart -Fc -f '$dumpPath' nijomart_staging"
    Invoke-StagingCompose exec -T db createdb -U nijomart $restoreDb
    $created = $true
    Invoke-StagingCompose exec -T db pg_restore -U nijomart --exit-on-error -d $restoreDb $dumpPath

    # Count every public table on both sides. Compare migration filenames and checksums too.
    $query = "SELECT format('SELECT %L || '':'' || count(*) FROM %I.%I;', tablename, schemaname, tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename;"
    $statements = @(Invoke-StagingCompose exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U nijomart -d nijomart_staging -c $query)
    if ($statements.Count -eq 0) { throw 'No public tables found' }
    $countSql = $statements -join ' '
    $source = @(Invoke-StagingCompose exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U nijomart -d nijomart_staging -c $countSql)
    $restored = @(Invoke-StagingCompose exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U nijomart -d $restoreDb -c $countSql)
    if ($source.Count -ne $statements.Count -or $restored.Count -ne $statements.Count -or (Compare-Object $source $restored)) { throw 'Table row counts differ' }
    $migrations = 'SELECT filename, checksum FROM schema_migrations ORDER BY filename;'
    $before = @(Invoke-StagingCompose exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U nijomart -d nijomart_staging -c $migrations)
    $after = @(Invoke-StagingCompose exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U nijomart -d $restoreDb -c $migrations)
    if ($before.Count -eq 0 -or $before.Count -ne $after.Count -or (Compare-Object $before $after)) { throw 'Migration records differ' }
    Write-Output "Backup restoration passed: $($source.Count) tables and $($before.Count) migration records match."
} finally {
    try {
        if ($created) { Invoke-StagingCompose exec -T db dropdb -U nijomart $restoreDb }
        if ($dumpStarted) { Invoke-StagingCompose exec -T db rm -f $dumpPath }
    } finally {
        if ($stopped) { Invoke-StagingCompose start backend }
        Pop-Location
    }
}
