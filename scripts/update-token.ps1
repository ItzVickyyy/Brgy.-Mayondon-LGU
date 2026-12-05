# The optional GitHub update token (patch 429, S3 of the Update speed plan; decision 166).
# Dot-source this file (". .\update-token.ps1"); it runs nothing by itself. Used by auto-update.ps1 and
# set-update-token.ps1.
#
# Why: while the repository is public the updater needs no token. If the repository is ever made
# private, the updater must sign in to GitHub; this is the (read-only) token it signs in with. Without a
# token file everything behaves exactly as before.
#
# Where the token is kept: ONE file per Windows user, encrypted with Windows' own per-user protection
# (DPAPI: only the same Windows user on the same computer can read it). It is never in git, never in .env
# and never in backups\. The task "Mayondon Auto Update" runs as one Windows user, so set-update-token.ps1
# must be run as THAT user. The expiry date (not secret) is in backups\update-token-info.json.
#
# Patch 431: there is a second, separate token for downloading the published program image (-Kind package,
# file package-token.dat, note backups\package-token-info.json): a classic token with only "read:packages".
#
# Tests only: MAYONDON_TOKEN_DIR moves the folder; MAYONDON_TOKEN_TEST_KEY (16, 24 or 32 characters)
# replaces DPAPI with a fixed key, because DPAPI does not exist outside Windows. Nothing else sets them.

function Get-UpdateTokenFile([string]$Kind = "source") {
    $dir = ""
    if ($env:MAYONDON_TOKEN_DIR) { $dir = $env:MAYONDON_TOKEN_DIR }
    elseif ($env:LOCALAPPDATA) { $dir = Join-Path $env:LOCALAPPDATA "Mayondon-LGU" }
    if (-not $dir) { return "" }
    $name = if ($Kind -eq "package") { "package-token.dat" } else { "update-token.dat" }
    return (Join-Path $dir $name)
}

function Get-UpdateTokenKey {
    if ($env:MAYONDON_TOKEN_TEST_KEY) { return [Text.Encoding]::ASCII.GetBytes($env:MAYONDON_TOKEN_TEST_KEY) }
    return $null
}

# The plain text of a SecureString, only to put it in a request header or to check its shape.
function ConvertTo-PlainToken([securestring]$secure) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# A GitHub token is letters, digits and underscores (github_pat_..., ghp_...). Anything else (a space, a
# line break, a quote) is refused, so a bad paste can never become part of a request header.
function Test-TokenShape([string]$plain) {
    return ($plain -match "^[A-Za-z0-9_]{20,255}$")
}

# Writes the encrypted token file. Returns $true when it was written.
function Save-UpdateToken([securestring]$secure, [string]$Kind = "source") {
    $file = Get-UpdateTokenFile $Kind
    if (-not $file) { return $false }
    New-Item -ItemType Directory -Path (Split-Path -Parent $file) -Force | Out-Null
    $key = Get-UpdateTokenKey
    $text = if ($key) { ConvertFrom-SecureString -SecureString $secure -Key $key } else { ConvertFrom-SecureString -SecureString $secure }
    Set-Content -LiteralPath $file -Value $text -Encoding ASCII
    return $true
}

# The token as plain text, or "" when there is none, when it cannot be read (another Windows user, another
# computer) or when it does not look like a token. Never throws, never prints.
function Get-UpdateToken([string]$Kind = "source") {
    try {
        $file = Get-UpdateTokenFile $Kind
        if (-not $file -or -not (Test-Path -LiteralPath $file)) { return "" }
        $text = (Get-Content -LiteralPath $file -Raw).Trim()
        if (-not $text) { return "" }
        $key = Get-UpdateTokenKey
        $secure = if ($key) { ConvertTo-SecureString -String $text -Key $key } else { ConvertTo-SecureString -String $text }
        $plain = ConvertTo-PlainToken $secure
        if (Test-TokenShape $plain) { return $plain }
    } catch { }
    return ""
}
