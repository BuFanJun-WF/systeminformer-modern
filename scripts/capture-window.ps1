# Captures the main application window to a PNG (development helper).
# Uses PrintWindow so the window may be covered by others, and is DPI aware.
# Usage: powershell -NoProfile -File scripts\capture-window.ps1 [-Out shot.png] [-Title "System Informer"]
param(
    [string]$Out = (Join-Path (Split-Path $PSScriptRoot -Parent) 'window-shot.png'),
    [string]$Title = 'System Informer'
)

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WindowCapture {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@

[void][WindowCapture]::SetProcessDPIAware()
$process = Get-Process | Where-Object { $_.MainWindowTitle -eq $Title } | Select-Object -First 1
if (-not $process) {
    Write-Error "no window titled '$Title'"
    exit 1
}
$window = $process.MainWindowHandle
$rect = New-Object WindowCapture+RECT
[void][WindowCapture]::GetWindowRect($window, [ref]$rect)
$width = $rect.Right - $rect.Left
$height = $rect.Bottom - $rect.Top
$bitmap = New-Object System.Drawing.Bitmap($width, $height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$hdc = $graphics.GetHdc()
# PW_RENDERFULLCONTENT = 2: also captures DirectComposition content such as WebView2.
[void][WindowCapture]::PrintWindow($window, $hdc, 2)
$graphics.ReleaseHdc($hdc)
$bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
Write-Host "wrote $Out ($width x $height)"
