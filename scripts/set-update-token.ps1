# Stores the optional read-only GitHub token the updater signs in with (patch 429, decision 166).
# Only needed once the repository is private; while it is public nothing here is required.
#
#   .\scripts\set-update-token.ps1 -Expires 2027-03-01   asks for the token (nothing is shown while you
#                                                          paste it), checks it with GitHub, stores it
#   .\scripts\set-update-token.ps1 -Show                 says whether a token is set and when it expires
#   .\scripts\set-update-token.ps1 -Remove               deletes the token and its expiry note
#
# Make the token on GitHub (Settings, Developer settings, Fine-grained tokens): this repository only,
# permission "Contents: Read-only", and nothing else. Write its expiry date down here with -Expires.
# Run this as the SAME Windows user that runs the task "Mayondon Auto Update" (the user that signs in
# on the Barangay PC): the token is encrypted for that user and nobody else can read it.
# The token is never printed, never written to .env, backups\ or git.
#
# -NoCheck stores the token without asking GitHub first (for example without internet).

param(
    [string]$Repo = "ItzVickyyy/Brgy.-Mayondon-LGU",
    # The day the token stops working, as yyyy-MM-dd (the date GitHub shows when the token is made).
    [string]$Expires = "",
    [securestring]$Token,
    [switch]$Show,
    [switch]$Remove,
    [switch]$NoCheck,
    # Only for tests: where the GitHub API answers.
    [string]$ApiBase = "https://api.github.com"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$repoRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "update-token.ps1")
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$backups = Join-Path $repoRoot "backups"
$infoFile = Join-Path $backups "update-token-info.json"
$tokenFile = Get-UpdateTokenFile
$culture = [Globalization.CultureInfo]::InvariantCulture

function Read-Expiry {
    if (-not (Test-Path -LiteralPath $infoFile)) { return $null }
    try {
        $text = [string]((Get-Content -LiteralPath $infoFile -Raw | ConvertFrom-Json).expires)
        return [datetime]::ParseExact($text, "yyyy-MM-dd", $culture)
    } catch { return $null }
}

if ($Show) {
    $haveFile = $tokenFile -and (Test-Path -LiteralPath $tokenFile)
    if (-not $haveFile) {
        Write-Host "No update token is set for this Windows user ($env:USERNAME)."
        Write-Host "That is fine while the repository is public."
        exit 0
    }
    $readable = [bool](Get-UpdateToken)
    $day = Read-Expiry
    Write-Host ("An update token is stored for this Windows user ({0})." -f $env:USERNAME)
    if (-not $readable) { Write-Host "It cannot be read (made by another Windows user or on another computer): set it again." }
    if ($day) {
        $left = [math]::Floor(($day.AddDays(1) - (Get-Date)).TotalDays)
        if ($left -lt 0) { Write-Host ("It EXPIRED on {0}. Make a new token and run this script again." -f $day.ToString("yyyy-MM-dd")) }
        else { Write-Host ("It expires on {0} ({1} days left)." -f $day.ToString("yyyy-MM-dd"), $left) }
    } else {
        Write-Host "No expiry date is recorded: run this script again with -Expires yyyy-MM-dd."
    }
    exit 0
}

if ($Remove) {
    if ($tokenFile -and (Test-Path -LiteralPath $tokenFile)) { Remove-Item -LiteralPath $tokenFile -Force }
    if (Test-Path -LiteralPath $infoFile) { Remove-Item -LiteralPath $infoFile -Force }
    Write-Host "The update token and its expiry note were removed for this Windows user. Updates now go out without a token."
    exit 0
}

if (-not $tokenFile) {
    Write-Host "This Windows user has no local application folder, so the token cannot be stored. Nothing was changed."
    exit 1
}

# ---- the expiry day
if (-not $Expires) { $Expires = (Read-Host "Day the token expires (yyyy-MM-dd, as GitHub shows it)").Trim() }
$expiryDay = [datetime]::MinValue
if (-not [datetime]::TryParseExact($Expires, "yyyy-MM-dd", $culture, [Globalization.DateTimeStyles]::None, [ref]$expiryDay)) {
    Write-Host "The expiry day must be written yyyy-MM-dd, for example 2027-03-01. Nothing was changed."
    exit 1
}
if ($expiryDay.AddDays(1) -le (Get-Date)) {
    Write-Host "That day is already past. Make a new token on GitHub. Nothing was changed."
    exit 1
}

# ---- the token itself (nothing is shown while it is typed or pasted)
if (-not $Token) { $Token = Read-Host "Paste the GitHub token, then press Enter (nothing is shown)" -AsSecureString }
$plain = ConvertTo-PlainToken $Token
if (-not (Test-TokenShape $plain)) {
    Write-Host "That does not look like a GitHub token (letters, digits and _ only, at least 20 characters; no spaces). Nothing was changed."
    exit 1
}
if ($plain -like "ghp_*") {
    Write-Host "Note: this is a classic token. For the repository the plan uses a fine-grained token (starts with github_pat_) limited to this repository, Contents: Read-only."
}

# ---- does GitHub accept it?
if (-not $NoCheck) {
    try {
        $null = Invoke-RestMethod -Uri "$ApiBase/repos/$Repo" -TimeoutSec 30 -Headers @{
            "User-Agent" = "Mayondon-AutoUpdate"; "Accept" = "application/vnd.github+json"; "Authorization" = "Bearer $plain"
        }
    } catch {
        $http = 0
        try { if ($_.Exception.Response) { $http = [int]$_.Exception.Response.StatusCode } } catch { }
        if ($http -eq 401) { Write-Host "GitHub refused this token (expired, revoked or mistyped). Nothing was changed." }
        elseif ($http -eq 403 -or $http -eq 404) { Write-Host "GitHub does not let this token read $Repo (HTTP $http). Check that the token was made for this repository with Contents: Read-only. Nothing was changed." }
        else { Write-Host "GitHub could not be reached to check the token ($($_.Exception.Message)). Nothing was changed. Run again with -NoCheck to store it without checking." }
        exit 1
    }
}

if (-not (Save-UpdateToken $Token)) { Write-Host "The token could not be stored. Nothing was changed."; exit 1 }
New-Item -ItemType Directory -Path $backups -Force | Out-Null
([ordered]@{
    kind = "source"; set_at = (Get-Date).ToString("o"); expires = $expiryDay.ToString("yyyy-MM-dd")
} | ConvertTo-Json) | Set-Content -LiteralPath $infoFile -Encoding UTF8
$plain = $null

Write-Host ("Update token stored for the Windows user {0}; it expires on {1}." -f $env:USERNAME, $expiryDay.ToString("yyyy-MM-dd"))
Write-Host "The next look at GitHub uses it. Run Check-Mayondon.cmd to see the expiry line. Put a reminder in the calendar for 30 days before that day."
