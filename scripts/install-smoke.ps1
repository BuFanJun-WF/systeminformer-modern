param(
    [Parameter(Mandatory = $true)][string]$Setup,
    [switch]$Uninstall
)

# Installs the NSIS package silently, reports what landed on disk, and (with
# -Uninstall) removes it again. Development helper for checking an installer.
# Usage: powershell -NoProfile -File scripts/install-smoke.ps1 -Setup "<setup.exe>" [-Uninstall]

$installDir = Join-Path $env:LOCALAPPDATA 'System Informer Modern'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\System Informer Modern.lnk'

if ($Uninstall) {
    if (-not (Test-Path $installDir)) { Write-Host 'not installed'; exit 0 }
    # The NSIS uninstaller relaunches itself from the temp folder, so wait for the folder to go.
    Start-Process -FilePath (Join-Path $installDir 'uninstall.exe') -ArgumentList '/S' -Wait
    for ($i = 0; $i -lt 60 -and (Test-Path $installDir); $i++) { Start-Sleep -Milliseconds 500 }

    $entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like 'System Informer Modern*' })
    Write-Host "install dir removed:  $(-not (Test-Path $installDir))"
    Write-Host "shortcut removed:     $(-not (Test-Path $shortcut))"
    Write-Host "uninstall entries left: $($entries.Count)"
    exit 0
}

if (Test-Path $installDir) { Write-Error "already installed at $installDir"; exit 1 }

$process = Start-Process -FilePath $Setup -ArgumentList '/S' -PassThru -Wait
Write-Host "installer exit code: $($process.ExitCode)"

if (-not (Test-Path $installDir)) { Write-Error "install dir not found: $installDir"; exit 1 }

Write-Host 'installed files:'
Get-ChildItem $installDir -Recurse -File |
    Sort-Object FullName |
    ForEach-Object { Write-Host ("  {0}  ({1} bytes)" -f $_.FullName.Substring($installDir.Length), $_.Length) }

$entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'System Informer Modern*' })
foreach ($entry in $entries) {
    Write-Host ("uninstall entry: {0} | publisher {1} | version {2}" -f $entry.DisplayName, $entry.Publisher, $entry.DisplayVersion)
}
Write-Host "start menu shortcut: $(Test-Path $shortcut)"
