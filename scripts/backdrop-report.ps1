# Reports the DWM backdrop of the app window and captures it from the screen
# with the window brought to the front (so the backdrop is visible).
# Usage: powershell -NoProfile -File scripts/backdrop-report.ps1 [-Out shot.png]
param([string]$Out = '')

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Dwm {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int cmd);
}
"@

[void][Dwm]::SetProcessDPIAware()
$process = Get-Process | Where-Object { $_.MainWindowTitle -eq 'System Informer' } | Select-Object -First 1
if (-not $process) { Write-Error 'app window not found'; exit 1 }
$window = $process.MainWindowHandle

# DWMWA_SYSTEMBACKDROP_TYPE (38): 0 none, 1 transient (acrylic), 2 mica, 3 mica alt, 4 tabbed.
$backdrop = -1
[void][Dwm]::DwmGetWindowAttribute($window, 38, [ref]$backdrop, 4)
$names = @{ 0 = 'none'; 1 = 'acrylic (transient)'; 2 = 'mica'; 3 = 'mica alt'; 4 = 'tabbed' }
Write-Host ("system backdrop: {0} ({1})" -f $backdrop, $names[$backdrop])

if ($Out) {
    [void][Dwm]::ShowWindow($window, 9)
    [void][Dwm]::SetForegroundWindow($window)
    Start-Sleep -Milliseconds 1200
    $rect = New-Object Dwm+RECT
    [void][Dwm]::GetWindowRect($window, [ref]$rect)
    $bitmap = New-Object System.Drawing.Bitmap(($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top))
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size)
    $bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
    Write-Host "wrote $Out"
}
