function Find-AnyDesk {
    $places = @(${env:ProgramFiles(x86)}, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { Join-Path $_ "AnyDesk\AnyDesk.exe" }
    $places += @("Desktop", "Downloads") | ForEach-Object { Join-Path $env:USERPROFILE "$_\AnyDesk.exe" }
    $places += Join-Path $env:PUBLIC "Desktop\AnyDesk.exe"
    return $places | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
