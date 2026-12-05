$ErrorActionPreference = 'SilentlyContinue'

Write-Output '--- PATH entries containing git ---'
$machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
$user    = [Environment]::GetEnvironmentVariable('Path', 'User')
(($machine + ';' + $user) -split ';' | Where-Object { $_ -match 'git' }) | ForEach-Object { Write-Output $_ }

Write-Output '--- Get-Command git (fresh PATH) ---'
$fresh = $machine + ';' + $user
$env:Path = $fresh
(Get-Command git).Source

Write-Output '--- filesystem search ---'
$roots = @(
    'C:\Program Files',
    'C:\Program Files (x86)',
    $env:LOCALAPPDATA,
    'C:\ProgramData\chocolatey\bin',
    'C:\Users\p0nom\scoop'
)
foreach ($r in $roots) {
    if (Test-Path $r) {
        Get-ChildItem -Path $r -Filter 'git.exe' -Recurse -Depth 4 -Force -ErrorAction SilentlyContinue |
            Select-Object -First 5 |
            ForEach-Object { Write-Output $_.FullName }
    }
}

Write-Output '--- winget list ---'
winget list --id Git.Git --accept-source-agreements 2>&1 | Out-String | Write-Output
Write-Output '=== DONE ==='
