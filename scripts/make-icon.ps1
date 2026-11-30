# Renders app-icon.png (1024x1024): a rounded gradient tile with a white pulse line.
# Usage: powershell -NoProfile -File scripts\make-icon.ps1 [-Out app-icon.png]
param(
    [string]$Out = (Join-Path (Split-Path $PSScriptRoot -Parent) 'app-icon.png')
)

Add-Type -AssemblyName System.Drawing

$size = 1024
$bitmap = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

# Rounded tile.
$margin = 32
$radius = 220
$diameter = $radius * 2
$tile = New-Object System.Drawing.Drawing2D.GraphicsPath
# One 90-degree arc per corner; the straight edges connect them.
$tile.AddArc($margin, $margin, $diameter, $diameter, 180, 90)
$tile.AddArc($size - $margin - $diameter, $margin, $diameter, $diameter, 270, 90)
$tile.AddArc($size - $margin - $diameter, $size - $margin - $diameter, $diameter, $diameter, 0, 90)
$tile.AddArc($margin, $size - $margin - $diameter, $diameter, $diameter, 90, 90)
$tile.CloseFigure()

$from = New-Object System.Drawing.Point(0, 0)
$to = New-Object System.Drawing.Point($size, $size)
$gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $from, $to,
    [System.Drawing.Color]::FromArgb(255, 37, 99, 235),
    [System.Drawing.Color]::FromArgb(255, 124, 58, 237))
$graphics.FillPath($gradient, $tile)

# Activity pulse.
$pulsePoints = @(
    @(190, 530), @(330, 530), @(410, 370), @(510, 670), @(600, 450), @(660, 530), @(834, 530)
) | ForEach-Object { New-Object System.Drawing.PointF([float]$_[0], [float]$_[1]) }
$pulsePoints = [System.Drawing.PointF[]]$pulsePoints

$glow = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(70, 255, 255, 255), 120)
$glow.StartCap = $glow.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$glow.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$graphics.DrawLines($glow, $pulsePoints)

$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 62)
$pen.StartCap = $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$graphics.DrawLines($pen, $pulsePoints)

$bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
Write-Host "wrote $Out"
