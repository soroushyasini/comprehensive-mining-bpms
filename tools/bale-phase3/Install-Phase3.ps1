#Requires -RunAsAdministrator
param([string]$WebRoot='C:\pmlearning\bpms\workflow\public_html')
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $WebRoot).Path
if ((Split-Path $root -Leaf) -ne 'public_html') { throw 'Check WebRoot' }
$api=Join-Path $root 'emcore_api'
$private=Join-Path (Split-Path $root -Parent) 'emcore-bale-private'
if (!(Test-Path -LiteralPath (Join-Path $private 'settings.json'))) { throw 'Missing phase 2 settings' }
foreach ($name in '_module_permissions.php','_bootstrap.php','_audit.php','_notification_policy.php','emcore_notification_admin.php','emcore_bale.php') {
    if (!(Test-Path -LiteralPath (Join-Path $api $name))) { throw "Missing $name" }
}
$files=@('_minutes_domain.php','_reminder_clock.php','_reminder_engine.php','emcore_reminders.php','emcore_bale.php')
foreach ($name in $files) {
    $source=Join-Path $PSScriptRoot $name
    $dest=Join-Path $api $name
    if (!(Test-Path -LiteralPath $source)) { throw "Missing source $name" }
    if ($name -eq '_minutes_domain.php' -and (Test-Path -LiteralPath $dest)) {
        $existing = [IO.File]::ReadAllText($dest).Replace("`r`n","`n").TrimEnd()
        if ($existing -ne [IO.File]::ReadAllText($source).Replace("`r`n","`n").TrimEnd()) {
            throw 'Different shared minutes helper. Verify version before installation.'
        }
        continue
    }
    if ($name -ne 'emcore_bale.php' -and (Test-Path -LiteralPath $dest) -and
        (Get-FileHash $dest).Hash -ne (Get-FileHash $source).Hash) { throw "Unexpected existing $dest" }
}
$target=Join-Path $api 'emcore_bale.php'
$backup=Join-Path $private 'emcore_bale.pre-phase3.php'
if ((Get-FileHash $target).Hash -ne (Get-FileHash (Join-Path $PSScriptRoot 'emcore_bale.php')).Hash) {
    if (!(Select-String -LiteralPath $target -SimpleMatch 'nt_claim_test' -Quiet)) { throw 'Expected pilot API' }
    if (!(Test-Path -LiteralPath $backup)) {
        [IO.File]::WriteAllBytes($backup,[IO.File]::ReadAllBytes($target))
    }
    if ((Get-FileHash $target).Hash -ne (Get-FileHash $backup).Hash) { throw 'Existing backup differs; inspect before continuing' }
}
foreach ($name in $files) {
    $source=Join-Path $PSScriptRoot $name
    $dest=Join-Path $api $name
    if (Test-Path -LiteralPath $dest) {
        if ($name -eq '_minutes_domain.php') { continue }
        if ((Get-FileHash $dest).Hash -eq (Get-FileHash $source).Hash) { continue }
        $temp=Join-Path $api ('phase3-'+[guid]::NewGuid().ToString('N')+'.php')
        [IO.File]::Copy($source,$temp,$false)
        $safety=Join-Path $private ('previous-'+[guid]::NewGuid().ToString('N')+'.php')
        [IO.File]::Replace($temp,$dest,$safety)
    } else { [IO.File]::Copy($source,$dest,$false) }
    if ((Get-FileHash $dest).Hash -ne (Get-FileHash $source).Hash) { throw "Verify $dest" }
}
Write-Host 'Phase 3 API installed and verified. Install the reminders Panel in ProcessMaker.'
