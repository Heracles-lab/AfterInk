param([Parameter(Mandatory=$true)][ValidateSet('light','dark')][string]$Theme)
$ErrorActionPreference='Stop'
if (!$env:JIAOZI_HOME) { throw 'Missing isolated test profile' }
$windows=@(Get-Process -Name Editor | Where-Object {
    $_.Path -and $_.Path.StartsWith($env:JIAOZI_HOME+'\') -and $_.MainWindowHandle -ne 0
})
if ($windows.Count -ne 1) { throw 'Expected one test window' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WriterFrame {
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window,IntPtr dc,int flags);
}
'@
$handle=$windows[0].MainWindowHandle
if (![WriterFrame]::IsZoomed($handle)) { throw 'Writer must start maximized' }
if ([IO.File]::ReadAllText((Join-Path $env:JIAOZI_HOME 'theme.txt')) -ne $Theme) { throw 'Incorrect startup theme' }
Write-Output "PASS maximized window and persisted $Theme preference"
if ([System.Windows.Forms.SystemInformation]::HighContrast -or [Environment]::OSVersion.Version.Build -lt 22000) { return }
$expected=if($Theme -eq 'dark') { 0x1a1a1a } else { 0xffffff }
# The title now contains a variable-length filename. Sample the most
# common color in a band to avoid reading a glyph or the resize border.
$bitmap=New-Object System.Drawing.Bitmap 420,60
try {
    $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
    $dc=$graphics.GetHdc()
    try {
        if (![WriterFrame]::PrintWindow($handle,$dc,2)) { throw 'Cannot capture test title bar' }
    } finally { $graphics.ReleaseHdc($dc); $graphics.Dispose() }
    $pixels=foreach($x in 120..400) { $bitmap.GetPixel($x,23).ToArgb() -band 0xffffff }
    $caption=($pixels | Group-Object | Sort-Object Count -Descending | Select-Object -First 1).Group[0]
    if ($caption -ne $expected) { throw "Incorrect $Theme title bar color $caption" }
    Write-Output ('PASS native title bar #{0:X6}' -f $caption)
} finally { $bitmap.Dispose() }
