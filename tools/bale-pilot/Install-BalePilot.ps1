# Run in Windows PowerShell as Administrator on the ProcessMaker server.
param(
    [string]$WebRoot = 'C:\pmlearning\bpms\workflow\public_html',
    [string]$ApacheAccount,
    [switch]$ResumeEmpty
)
$ErrorActionPreference = 'Stop'
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open Windows PowerShell with Run as administrator, then retry. No files changed.'
}
$root = (Resolve-Path -LiteralPath $WebRoot).Path
if ((Split-Path $root -Leaf) -ne 'public_html') { throw 'Expected workflow\public_html' }
$api = Join-Path $root 'emcore_api'
foreach ($name in '_bootstrap.php','_audit.php') {
    if (!(Test-Path -LiteralPath (Join-Path $api $name))) { throw "Missing $name. Check WebRoot." }
}
$private = Join-Path (Split-Path $root -Parent) 'emcore-bale-private'
$target = Join-Path $api 'emcore_bale.php'
$assets = Join-Path $root 'emcore_assets\notifications'
foreach ($file in 'emcore_bale.php','qrcode.js','LICENSE-qrcode.txt') {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $file))) { throw "Missing package file $file" }
}
foreach ($path in $target,(Join-Path $assets 'qrcode.js'),(Join-Path $assets 'LICENSE-qrcode.txt')) {
    if (Test-Path -LiteralPath $path) { throw "Already exists; refusing to overwrite $path" }
}
if (!$ApacheAccount) {
    $servers = @(Get-CimInstance Win32_Service | Where-Object { $_.State -eq 'Running' -and $_.PathName -match 'httpd\.exe' })
    if ($servers.Count -ne 1) { throw 'Identify the Apache service account and pass -ApacheAccount explicitly.' }
    $ApacheAccount = $servers[0].StartName
}
if ($ApacheAccount -eq 'LocalSystem') { $sid = 'S-1-5-18' }
else {
    if ($ApacheAccount.StartsWith('.\')) { $ApacheAccount = $env:COMPUTERNAME + $ApacheAccount.Substring(1) }
    $sid = ([System.Security.Principal.NTAccount]$ApacheAccount).Translate([System.Security.Principal.SecurityIdentifier]).Value
}
if (Test-Path -LiteralPath $private) {
    if (!$ResumeEmpty) { throw 'Private directory already exists. Use -ResumeEmpty only after an interrupted installation.' }
    $dir = Get-Item -LiteralPath $private -Force
    if (!$dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        @(Get-ChildItem -LiteralPath $private -Force).Count) {
        throw 'Expected an empty, non-linked settings directory. No files changed.'
    }
    $acl = Get-Acl -LiteralPath $private
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -notin @('S-1-5-32-544','S-1-5-18',$principal.Identity.User.Value)) {
        throw 'Unexpected owner of private directory. No files changed.'
    }
    foreach ($rule in $acl.GetAccessRules($true,$false,[Security.Principal.SecurityIdentifier])) {
        if ($rule.IdentityReference.Value -notin @('S-1-5-32-544','S-1-5-18',$sid)) {
            throw 'Unexpected explicit permissions on private directory. No files changed.'
        }
    }
} else {
    New-Item -ItemType Directory -Path $private | Out-Null
}
& icacls.exe $private /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Cannot restrict settings directory' }
if ($sid -ne 'S-1-5-18') {
    & icacls.exe $private /grant:r ('*' + $sid + ':(OI)(CI)RX') | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot grant Apache read access' }
}
Write-Host "Apache runs as $ApacheAccount. Installing only Bale files in $root"
$secret = Read-Host 'Paste 64-character EMCORE service key (not bot token)' -AsSecureString
$key = [System.Net.NetworkCredential]::new('', $secret).Password.Trim()
if ($key -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid key format. Retry with -ResumeEmpty.' }
$settings = @{ bot='emidco_bot'; host='172.16.2.37'; key=$key } | ConvertTo-Json -Compress
$stream = [IO.File]::Open((Join-Path $private 'settings.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try {
    $bytes = [Text.Encoding]::ASCII.GetBytes($settings)
    $stream.Write($bytes,0,$bytes.Length)
} finally {
    $stream.Dispose()
    Remove-Variable bytes -ErrorAction SilentlyContinue
}
Remove-Variable key,secret,settings
if (!(Test-Path -LiteralPath $assets)) { New-Item -Path $assets -ItemType Directory | Out-Null }
foreach ($name in 'LICENSE-qrcode.txt','qrcode.js') {
    [IO.File]::Copy((Join-Path $PSScriptRoot $name),(Join-Path $assets $name),$false)
}
[IO.File]::Copy((Join-Path $PSScriptRoot 'emcore_bale.php'),$target,$false)
Write-Host 'Bale pilot installed. Verify status and Linux worker before pairing.'
