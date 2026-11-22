param(
    [Parameter(Mandatory=$true)][string]$PhpRoot,
    [switch]$Initialize
)
$ErrorActionPreference='Stop'
# An already-running disposable MariaDB instance must listen on loopback 33379.
# The fixture uses no production data or credentials. Never deploy its router.
$env:EMCORE_DB_DSN='mysql:host=127.0.0.1;port=33379;dbname=emcore_procurement_fixture;charset=utf8mb4'
$env:EMCORE_DB_USER='root'
$env:EMCORE_DB_PASSWORD='emcore-isolated-fixture'
$env:EMCORE_PROCUREMENT_WORKFLOW_ENABLED='true'
$env:EMCORE_PROCUREMENT_BACKUP_ENABLED='true'
$env:EMCORE_PROCUREMENT_WORKFLOW_OPERATOR='1'*32
$env:EMCORE_PROCUREMENT_WORKFLOW_MANAGER='2'*32
$env:EMCORE_PROCUREMENT_STORAGE_ROOT=Join-Path $env:TEMP 'emcore-procurement-test-storage'
New-Item -ItemType Directory -Path $env:EMCORE_PROCUREMENT_STORAGE_ROOT -Force | Out-Null
$env:EMCORE_FIXTURE_JQUERY=Join-Path $env:TEMP 'emcore-fixture-jquery1113.js'
if(!(Test-Path $env:EMCORE_FIXTURE_JQUERY)) {
    Invoke-WebRequest 'https://code.jquery.com/jquery-1.11.3.min.js' -OutFile $env:EMCORE_FIXTURE_JQUERY
}
$php=Join-Path $PhpRoot 'php.exe'
$extensionPath=(Get-Item (Join-Path $PhpRoot 'ext')).FullName.Replace('\','/')
$phpFlags=@('-n','-d',('extension_dir="'+$extensionPath+'"'),'-d','extension=pdo_mysql','-d','extension=mbstring','-d','extension=fileinfo')
if($Initialize) {
    & $php @phpFlags tools/fixtures/procurement_setup.php
    if($LASTEXITCODE -ne 0) { throw 'Fixture schema initialization failed.' }
}
$listener=Start-Process -FilePath $php -ArgumentList ($phpFlags+@('-d','upload_max_filesize=50M','-d','post_max_size=220M','-d','max_file_uploads=20','-S','127.0.0.1:33380','-t','tools/fixtures','tools/fixtures/procurement_router.php')) -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $env:TEMP 'emcore-fixture-api-errors.log')
try {
    $ready=$false
    for($attempt=0;$attempt -lt 30;$attempt++) {
        try { Invoke-WebRequest 'http://127.0.0.1:33380/panel' -TimeoutSec 1 | Out-Null; $ready=$true; break }
        catch { Start-Sleep -Milliseconds 100 }
    }
    if(!$ready) { throw 'Fixture HTTP listener did not start.' }
    & $php @phpFlags tools/test_procurement_search.php
    if($LASTEXITCODE -ne 0) { throw 'Procurement ID search suite failed.' }
    & node tools/test_procurement_workflow_integration.js
    if($LASTEXITCODE -ne 0) { throw 'Workflow integration suite failed.' }
    & node tools/test_procurement_stages.js
    if($LASTEXITCODE -ne 0) { throw 'Independent stage suite failed.' }
    & node tools/test_procurement_attachment_limits.js
    if($LASTEXITCODE -ne 0) { throw 'Attachment boundary suite failed.' }
    & node tools/test_procurement_attachment_upload.js
    if($LASTEXITCODE -ne 0) { throw 'Large multi-attachment suite failed.' }
    & node tools/test_procurement_backup.js
    if($LASTEXITCODE -ne 0) { throw 'Local backup API suite failed.' }
    & $php @phpFlags tools/test_procurement_workflow_initialization.php
    if($LASTEXITCODE -ne 0) { throw 'Workflow initializer suite failed.' }
    if($env:EMCORE_TEST_NODE_MODULES) {
        & node tools/test_procurement_workflow_browser.js
        if($LASTEXITCODE -ne 0) { throw 'Workflow browser suite failed.' }
        & node tools/test_procurement_panel_workflow_browser.js
        if($LASTEXITCODE -ne 0) { throw 'Panel decision browser suite failed.' }
        & node tools/test_procurement_stages_browser.js
        if($LASTEXITCODE -ne 0) { throw 'Inline stage browser suite failed.' }
        if(Test-Path (Join-Path $env:EMCORE_TEST_NODE_MODULES 'xlsx/dist/xlsx.full.min.js')) {
            & node tools/test_procurement_backup_browser.js
            if($LASTEXITCODE -ne 0) { throw 'Local backup browser suite failed.' }
        }
    }
} finally {
    # Stop only the process created by this invocation, never other PHP servers.
    if(!$listener.HasExited) { Stop-Process -Id $listener.Id }
}
