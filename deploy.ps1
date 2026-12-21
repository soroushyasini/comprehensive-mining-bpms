$repo = "C:\comprehensive-mining-bpms"
$dest = "C:\pmlearning\bpms\workflow\public_html"

Set-Location $repo

git pull --ff-only

if ($LASTEXITCODE -ne 0) {
    throw "Git pull failed"
}

foreach ($folder in @("emcore_assets", "emcore_api")) {
    robocopy "$repo\$folder" "$dest\$folder" /E /R:2 /W:2 /XF emcore_config.php

    if ($LASTEXITCODE -ge 8) {
        throw "Copy failed: $folder"
    }
}

Write-Host "Deployment completed successfully!" -ForegroundColor Green
