#Requires -RunAsAdministrator
param([string]$WebRoot='C:\pmlearning\bpms\workflow\public_html',[switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $WebRoot).Path
if ((Split-Path $root -Leaf) -ne 'public_html') { throw 'Check WebRoot' }
$api=Join-Path $root 'emcore_api'
$private=Join-Path (Split-Path $root -Parent) 'emcore-bale-private'
if (!(Test-Path -LiteralPath (Join-Path $private 'settings.json'))) { throw 'Missing pilot settings' }
function Get-PilotDigest([string]$Path) {
    $text=[IO.File]::ReadAllText($Path).Replace([string][char]13,'').TrimEnd()
    $sha=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))).Replace('-','') }
    finally { $sha.Dispose() }
}
$previous=@{
    '_reminder_engine.php'='daf880aa139765829c931ff2f8c531d505cfee04319f6bd6eec335f4e94e4ee2'
    'emcore_reminders.php'='e7dde0d464eb8e86e3a66e52e60874cd6fa24d99dbf3d4d8dafa8a0bb80e72bb'
    'emcore_bale.php'='5007ecaa2e4e39d3f3bdc78efb4eae9df47b35f2035b989c9d4c5702016ae4ba'
}
$changes=@()
foreach ($name in '_followups.php','_followup_bale.php','_reminder_engine.php','emcore_bale.php','emcore_reminders.php') {
    $src=Join-Path $PSScriptRoot $name
    $dst=Join-Path $api $name
    $new=Get-PilotDigest $src
    if (Test-Path -LiteralPath $dst) {
        $old=Get-PilotDigest $dst
        if ($old -eq $new) { continue }
        if ($old -ne $previous[$name]) { throw "Different existing $name - check before installation" }
    } elseif ($previous.ContainsKey($name)) { throw "Missing $name" }
    $changes+=$name
}
if ($VerifyOnly) { Write-Host "Preflight OK. Files to install: $($changes.Count)";return }
$backup=Join-Path $private ('pre-phase4-'+[guid]::NewGuid().ToString('N'))
if ($changes.Count) {
    New-Item -ItemType Directory -Path $backup | Out-Null
    Write-Host "Backup: $backup"
}
foreach ($name in $changes) {
    $src=Join-Path $PSScriptRoot $name
    $dst=Join-Path $api $name
    if ($previous.ContainsKey($name)) {
        if ((Get-PilotDigest $dst) -ne $previous[$name]) { throw "File changed: $name" }
        $tmp=Join-Path $api ('phase4-'+[guid]::NewGuid().ToString('N')+'.php')
        [IO.File]::Copy($src,$tmp,$false)
        [IO.File]::Replace($tmp,$dst,(Join-Path $backup $name))
    } else { [IO.File]::Copy($src,$dst,$false) }
    if ((Get-FileHash $dst).Hash -ne (Get-FileHash $src).Hash) { throw "Verify $dst" }
}
Write-Host 'Phase 4 API installed and verified. Update the reminders Panel.'
