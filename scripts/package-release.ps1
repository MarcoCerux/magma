<#
.SYNOPSIS
    Magma (magma.crypto) Local Release Packager, Checksum & Manifest Generator (KZ-011).
.DESCRIPTION
    Packages Magma binaries and onboarding scripts into a versioned release archive,
    computes SHA256SUMS and release-manifest.json, and optionally invokes Windows
    Authenticode EV/OV signing via environment variables (zero secrets in repo).
    Supports -DryRun and -ManifestOnly so local QA can validate checksum/manifest
    generation without producing unsigned Windows .exe binaries.
.PARAMETER Version
    Release version tag (default: v0.4.0-pilot).
.PARAMETER Channel
    Release channel: pilot, beta, stable, or canary (default: pilot).
.PARAMETER Platform
    Target platform identifier (default: windows-x64).
.PARAMETER OutputDir
    Output directory for packaged artifacts, SHA256SUMS, and release-manifest.json (default: dist).
.PARAMETER BaseDownloadUrl
    Base download URL used to compose the manifest `url` field
    (default: https://github.com/magma-crypto/magma/releases/download).
.PARAMETER DryRun
    Prints planned packaging actions without compiling or writing files.
.PARAMETER ManifestOnly
    Generates SHA256SUMS and release-manifest.json over non-binary release assets
    without running `cargo build --release` (avoids creating unsigned .exe locally).
#>
[CmdletBinding()]
param(
    [string]$Version = "v0.4.0-pilot",
    [ValidateSet("pilot", "beta", "stable", "canary")]
    [string]$Channel = "pilot",
    [ValidateSet("windows-x64", "linux-x64")]
    [string]$Platform = "windows-x64",
    [string]$OutputDir = "dist",
    [string]$BaseDownloadUrl = "https://github.com/magma-crypto/magma/releases/download",
    [switch]$DryRun,
    [switch]$ManifestOnly
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$OutAbs = if ([System.IO.Path]::IsPathRooted($OutputDir)) { $OutputDir } else { Join-Path $Root $OutputDir }
$Ext = if ($Platform -eq "windows-x64") { "zip" } else { "tar.gz" }
$ArtifactName = "magma-$Version-$Platform.$Ext"
$ArtifactPath = Join-Path $OutAbs $ArtifactName
$DownloadUrl = "$($BaseDownloadUrl.TrimEnd('/'))/$Version/$ArtifactName"
$ShaSumsPath = Join-Path $OutAbs "SHA256SUMS"
$ManifestPath = Join-Path $OutAbs "release-manifest.json"
$NodeExe = Join-Path $Root ".tools\node\node-v22.23.5-win-x64\node.exe"
if (-not (Test-Path $NodeExe)) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) { $NodeExe = $nodeCmd.Source }
}

function Invoke-OptionalAuthenticodeSign {
    param([string[]]$BinaryPaths)

    if ([string]::IsNullOrWhiteSpace($env:MAGMA_CODESIGN_PFX)) {
        Write-Host "  [SIGN] MAGMA_CODESIGN_PFX not set -> skipping Authenticode signing (unsigned dev build)." -ForegroundColor DarkYellow
        return $false
    }
    if (-not (Test-Path $env:MAGMA_CODESIGN_PFX)) {
        throw "Authenticode PFX file not found at MAGMA_CODESIGN_PFX: $($env:MAGMA_CODESIGN_PFX)"
    }
    if ([string]::IsNullOrWhiteSpace($env:MAGMA_CODESIGN_PASS)) {
        throw "MAGMA_CODESIGN_PASS environment variable is required when MAGMA_CODESIGN_PFX is set."
    }

    $tsUrl = if ([string]::IsNullOrWhiteSpace($env:MAGMA_TIMESTAMP_URL)) {
        "http://timestamp.digicert.com"
    } else {
        $env:MAGMA_TIMESTAMP_URL
    }

    $signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue
    $signtoolPath = if ($signtool) {
        $signtool.Source
    } else {
        (Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | Select-Object -First 1).FullName
    }
    if ([string]::IsNullOrWhiteSpace($signtoolPath)) {
        throw "signtool.exe not found. Install Windows 10/11 SDK Signing Tools."
    }

    foreach ($bin in $BinaryPaths) {
        Write-Host "  [SIGN] Signing $bin (SHA-256 + RFC3161 timestamp $tsUrl) ..." -ForegroundColor Cyan
        & $signtoolPath sign /f $env:MAGMA_CODESIGN_PFX /p $env:MAGMA_CODESIGN_PASS /fd SHA256 /tr $tsUrl /td SHA256 $bin
        if ($LASTEXITCODE -ne 0) {
            throw "signtool.exe failed on $bin with exit code $LASTEXITCODE"
        }
    }
    return $true
}

Push-Location $Root
try {
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host " Magma Local Release Packager ($Version / $Channel / $Platform)" -ForegroundColor Cyan
    Write-Host " Output: $OutAbs" -ForegroundColor DarkGray
    Write-Host " Mode  : $(if ($DryRun) { 'DRY-RUN' } elseif ($ManifestOnly) { 'MANIFEST-ONLY (no .exe build)' } else { 'FULL RELEASE BUILD' })" -ForegroundColor DarkGray
    Write-Host "============================================================" -ForegroundColor Cyan

    $BundleStaticAssets = @(
        ".env.example",
        "README.md",
        "scripts\onboard-worker.ps1",
        "scripts\onboard-worker.sh",
        "docs\WORKER-PILOT-ONBOARDING.md"
    )

    if ($DryRun) {
        Write-Host "[DRY-RUN] Would validate assets:" -ForegroundColor Yellow
        foreach ($rel in $BundleStaticAssets) {
            $exists = Test-Path (Join-Path $Root $rel)
            Write-Host "  - $rel (exists=$exists)"
            if (-not $exists) { throw "Required release asset missing: $rel" }
        }
        Write-Host "[DRY-RUN] Planned artifact : $ArtifactPath"
        Write-Host "[DRY-RUN] Planned checksums: $ShaSumsPath"
        Write-Host "[DRY-RUN] Planned manifest : $ManifestPath"
        Write-Host "[DRY-RUN] Authenticode hook: $(if ([string]::IsNullOrWhiteSpace($env:MAGMA_CODESIGN_PFX)) { 'INACTIVE (set MAGMA_CODESIGN_PFX + MAGMA_CODESIGN_PASS)' } else { 'ACTIVE' })"
        Write-Host "[DRY-RUN] OK (zero files written)" -ForegroundColor Green
        exit 0
    }

    New-Item -ItemType Directory -Force -Path $OutAbs | Out-Null
    $StageDir = Join-Path $OutAbs "stage-$Platform"
    if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
    New-Item -ItemType Directory -Force -Path $StageDir, (Join-Path $StageDir "scripts"), (Join-Path $StageDir "docs") | Out-Null

    $AuthenticodeSigned = $false

    try {
        if (-not $ManifestOnly) {
            Write-Host "`n[1/4] Building Rust release binaries (magma-worker, magma-trust-node) ..." -ForegroundColor Yellow
            & cargo build --release --locked --bin magma-worker --bin magma-trust-node
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

            if ($Platform -eq "windows-x64") {
                $bins = @(
                    (Join-Path $Root "target\release\magma-worker.exe"),
                    (Join-Path $Root "target\release\magma-trust-node.exe")
                )
                $AuthenticodeSigned = Invoke-OptionalAuthenticodeSign -BinaryPaths $bins
                foreach ($b in $bins) { Copy-Item $b $StageDir }
            } else {
                Copy-Item (Join-Path $Root "target\release\magma-worker") $StageDir
                Copy-Item (Join-Path $Root "target\release\magma-trust-node") $StageDir
            }
        } else {
            Write-Host "`n[1/4] Skipping Rust binary build (-ManifestOnly: no unsigned .exe created)" -ForegroundColor DarkYellow
        }

        Write-Host "`n[2/4] Staging onboarding scripts & documentation ..." -ForegroundColor Yellow
        foreach ($rel in $BundleStaticAssets) {
            $src = Join-Path $Root $rel
            if (-not (Test-Path $src)) {
                throw "Required release asset missing: $rel"
            }
            $dest = Join-Path $StageDir $rel
            $destParent = Split-Path -Parent $dest
            if (-not (Test-Path $destParent)) {
                New-Item -ItemType Directory -Force -Path $destParent | Out-Null
            }
            Copy-Item $src $dest
        }

        Write-Host "`n[3/4] Creating archive $ArtifactName ..." -ForegroundColor Yellow
        if (Test-Path $ArtifactPath) { Remove-Item -Force $ArtifactPath }
        if ($Platform -eq "windows-x64") {
            Compress-Archive -Path (Join-Path $StageDir "*") -DestinationPath $ArtifactPath -Force
        } else {
            & tar -C $StageDir -czf $ArtifactPath .
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }

        Write-Host "`n[4/4] Computing SHA256SUMS and release-manifest.json ..." -ForegroundColor Yellow
        $ArtifactHash = (Get-FileHash -Path $ArtifactPath -Algorithm SHA256).Hash.ToLowerInvariant()

        $SumLines = @("$ArtifactHash  $ArtifactName")
        $AssetHashes = [ordered]@{}
        foreach ($rel in $BundleStaticAssets) {
            $normRel = $rel.Replace("\", "/")
            $h = (Get-FileHash -Path (Join-Path $Root $rel) -Algorithm SHA256).Hash.ToLowerInvariant()
            $AssetHashes[$normRel] = $h
            if ($ManifestOnly) {
                $SumLines += "$h  $normRel"
            }
        }
        [IO.File]::WriteAllText($ShaSumsPath, ($SumLines -join "`n") + "`n", [Text.UTF8Encoding]::new($false))

        $Signature = $null
        $Signer = $null
        $SignerSeed = if (-not [string]::IsNullOrWhiteSpace($env:MAGMA_RELEASE_SIGNER_SEED)) {
            $env:MAGMA_RELEASE_SIGNER_SEED
        } elseif (-not [string]::IsNullOrWhiteSpace($env:RELEASE_SIGNER_SEED)) {
            $env:RELEASE_SIGNER_SEED
        } else {
            ""
        }

        if (-not [string]::IsNullOrWhiteSpace($SignerSeed) -and (Test-Path $NodeExe)) {
            $SignJs = @'
import { signReleaseManifest } from "./qvac-runtime/release-updater.mjs";
const seedPhrase = process.env.MAGMA_ACTIVE_SIGNER_SEED.trim();
const manifest = JSON.parse(process.env.MAGMA_SIGN_MANIFEST_JSON);
const signed = await signReleaseManifest({ seedPhrase, index: 0, manifest });
console.log(JSON.stringify({ signer: signed.signer, signature: signed.signature }));
'@
            $baseManifestJson = ([ordered]@{
                version       = $Version
                channel       = $Channel
                platform      = $Platform
                artifact_name = $ArtifactName
                sha256        = $ArtifactHash
                url           = $DownloadUrl
            } | ConvertTo-Json -Compress)

            $env:MAGMA_ACTIVE_SIGNER_SEED = $SignerSeed
            $env:MAGMA_SIGN_MANIFEST_JSON = $baseManifestJson
            try {
                $signOut = $SignJs | & $NodeExe --input-type=module -
                if ($LASTEXITCODE -ne 0) {
                    throw "signReleaseManifest failed with exit code $LASTEXITCODE"
                }
                if (-not [string]::IsNullOrWhiteSpace($signOut)) {
                    $parsedSig = $signOut | ConvertFrom-Json
                    $Signer = $parsedSig.signer
                    $Signature = $parsedSig.signature
                }
            } finally {
                Remove-Item Env:MAGMA_ACTIVE_SIGNER_SEED -ErrorAction SilentlyContinue
                Remove-Item Env:MAGMA_SIGN_MANIFEST_JSON -ErrorAction SilentlyContinue
            }
        }

        $ManifestObj = [ordered]@{
            version             = $Version
            channel             = $Channel
            platform            = $Platform
            mode                = if ($ManifestOnly) { "manifest-only" } else { "full-release" }
            artifact_name       = $ArtifactName
            sha256              = $ArtifactHash
            url                 = $DownloadUrl
            authenticode_signed = $AuthenticodeSigned
            signer              = $Signer
            signature           = $Signature
            built_at            = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
            included_assets     = $AssetHashes
        }
        $ManifestJson = ($ManifestObj | ConvertTo-Json -Depth 6) + "`n"
        [IO.File]::WriteAllText($ManifestPath, $ManifestJson, [Text.UTF8Encoding]::new($false))

        Write-Host "  Artifact : $ArtifactPath" -ForegroundColor Green
        Write-Host "  SHA-256  : $ArtifactHash" -ForegroundColor Green
        Write-Host "  Checksums: $ShaSumsPath" -ForegroundColor Green
        Write-Host "  Manifest : $ManifestPath" -ForegroundColor Green
        Write-Host "`nPACKAGE COMPLETE." -ForegroundColor Green
        exit 0
    }
    finally {
        if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
    }
}
finally {
    Pop-Location
}
