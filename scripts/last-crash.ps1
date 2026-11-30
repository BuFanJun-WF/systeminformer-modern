# Prints the most recent "Application Error" (WER) records for a process, with the faulting module.
# Usage: powershell -NoProfile -File scripts\last-crash.ps1 [-Process systeminformer-modern]
param([string]$Process = 'systeminformer-modern')

$events = Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = 1000 } -MaxEvents 40 -ErrorAction SilentlyContinue |
    Where-Object { $_.Message -like "*$Process*" } | Select-Object -First 3

if (-not $events) { Write-Host "no crash records for $Process"; exit 0 }

foreach ($event in $events) {
    Write-Host ("{0}  id {1}" -f $event.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss'), $event.Id)
    $event.Message -split "`r?`n" | Select-Object -First 12 | ForEach-Object { "    $_" }
    Write-Host '---'
}
