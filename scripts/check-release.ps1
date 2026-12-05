<#
  Developer check, run on the laptop before "git push origin master:Production".
  It only reads: it never pushes, commits or changes a file.
    powershell -ExecutionPolicy Bypass -File .\scripts\check-release.ps1
  It looks at what is COMMITTED in HEAD, compared with origin/Production.
  Exit code 0 = ready, 1 = not ready.
#>
param([string]$Base = "origin/Production")

# "Continue": under Windows PowerShell 5.1, text git writes to stderr must not stop the script.
$ErrorActionPreference = "Continue"
$script:problems = 0
function Ok($text) { Write-Host "  OK       $text" }
function Problem($text) { Write-Host "  PROBLEM  $text"; $script:problems++ }
function Warn($text) { Write-Host "  WARNING  $text" }
function Read-Committed($ref, $path) {
  $lines = git show "${ref}:$path"
  if ($LASTEXITCODE -ne 0) { return $null }
  return ($lines -join "`n")
}

$null = git rev-parse --verify --quiet "${Base}^{commit}"
if ($LASTEXITCODE -ne 0) {
  Write-Host "  PROBLEM  '$Base' was not found. Run from the clone, after: git fetch origin"
  exit 1
}
Write-Host "Release check: HEAD $(git rev-parse --short HEAD) against $Base $(git rev-parse --short $Base)"

if (git status --porcelain) { Warn "There are uncommitted changes. They are not checked and would not be released." }

$null = git merge-base --is-ancestor $Base HEAD
if ($LASTEXITCODE -eq 0) { Ok "$Base can move forward to HEAD." }
else { Problem "$Base is not part of HEAD. Do not force-push; find out why first." }

try {
  $notes = Read-Committed "HEAD" "frontend/src/config/releases.json" | ConvertFrom-Json
  $package = (Read-Committed "HEAD" "frontend/package.json" | ConvertFrom-Json).version
  $newest = @($notes.releases)[0].version
  $null = [version]$newest
} catch {
  Problem "releases.json or package.json could not be read."
  exit 1
}
$lock = ""
if ((Read-Committed "HEAD" "bun.lock") -match '"frontend": \{\s*"name": "frontend",\s*"version": "([^"]+)"') { $lock = $Matches[1] }

if ($package -eq $newest -and $lock -eq $newest) { Ok "Version $newest in releases.json, package.json and bun.lock." }
else { Problem "Versions differ: releases.json $newest, package.json $package, bun.lock $lock." }

$waiting = @($notes.unreleased | Where-Object { $_ }).Count
if ($waiting -eq 0) { Ok "No release notes are left in 'unreleased'." }
else { Problem "$waiting note(s) still in 'unreleased': staff would not see them. Move them into a new release entry." }

$changed = @(git diff --name-only $Base HEAD -- backend/app frontend/src frontend/public compose.yml deploy)
if ($changed.Count -eq 0) {
  Ok "The program itself has not changed since $Base."
} else {
  $before = $null
  $old = Read-Committed $Base "frontend/package.json"
  if ($old) { $before = ($old | ConvertFrom-Json).version }
  if ($before -and ([version]$newest -le [version]$before)) {
    Problem "The program changed but the version ($newest) is not higher than the released $before."
  } else {
    Ok "The version is higher than the released one ($before)."
  }
}

$migrations = @(git diff --name-only --diff-filter=A $Base HEAD -- backend/app/alembic/versions)
if ($migrations.Count -gt 0) {
  Warn "This release CHANGES THE DATABASE. Back up first and watch the install."
  foreach ($file in $migrations) {
    # Patch 434: say what the updater may do with each one if the new version does not start (patch 433).
    $mark = "NOT MARKED"
    if ((Read-Committed "HEAD" $file) -match "(?m)^rollback_safe\s*=\s*(True|False)\b") {
      $mark = if ($Matches[1] -ceq "True") { "can be undone" } else { "marked not safe to undo" }
    }
    Write-Host "             $file  [$mark]"
    if ($mark -eq "NOT MARKED") { Warn "Decide for $file and add rollback_safe = True or False (docs/05)." }
  }
}

if ($script:problems -eq 0) { Write-Host "RESULT: ready to release."; exit 0 }
Write-Host "RESULT: NOT ready, $($script:problems) problem(s). Do not push to Production."
exit 1
