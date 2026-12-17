param([Parameter(Mandatory=$true)][string]$File,[switch]$Cancel)
$ErrorActionPreference='Stop'
$homePath=$env:JIAOZI_HOME
if (!$homePath -or !$homePath.StartsWith((Join-Path (Get-Location) '.build\')) -or
    ![IO.Path]::GetFullPath($File).StartsWith($homePath+'\') -or (Test-Path -LiteralPath $File)) {
    throw 'Expected a new file under an isolated test profile'
}
$editors=@(Get-Process -Name Editor | Where-Object { $_.Path -and $_.Path.StartsWith($homePath+'\') })
if ($editors.Count -ne 1) { throw 'Expected an isolated writer process' }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class ExportTestControl {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,string value);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,StringBuilder result);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hwnd,int msg,IntPtr w,IntPtr l);
}
'@
$ae=[System.Windows.Automation.AutomationElement]
$children=[System.Windows.Automation.TreeScope]::Children
$descendants=[System.Windows.Automation.TreeScope]::Descendants
$proc=[System.Windows.Automation.PropertyCondition]::new($ae::ProcessIdProperty,[int]$editors[0].Id)
$main=$ae::FromHandle($editors[0].MainWindowHandle)
$dialog=$null
for($i=0; $i -lt 45 -and !$dialog; $i++){
    $windows=@($main.FindAll($children,$proc))+@($ae::RootElement.FindAll($children,$proc))
    $dialog=$windows | Where-Object { $_.Current.ClassName -eq '#32770' -and $_.Current.Name -like '*Word' } | Select-Object -First 1
    if(!$dialog){ Start-Sleep -Milliseconds 100 }
}
if(!$dialog){ throw 'No Word save dialog in test process' }
function Find-DialogControl([string]$id) {
    $kind=if($id -eq '1001'){'Edit'}else{'Button'}
    $dialog.FindAll($descendants,[System.Windows.Automation.PropertyCondition]::new($ae::AutomationIdProperty,$id)) |
        Where-Object { $_.Current.ClassName -eq $kind } | Select-Object -First 1
}
function Invoke-DialogButton([string]$id) {
    $button=(Find-DialogControl $id).Current.NativeWindowHandle
    if(!$button -or ![ExportTestControl]::PostMessage($button,0xF5,0,0)){throw 'Test button unavailable'}
}
if($Cancel){ Invoke-DialogButton '2'; return }
try {
    $field=(Find-DialogControl '1001').Current.NativeWindowHandle
    if(!$field){throw 'No file name control'}
    $name=[Text.StringBuilder]::new(1024)
    [void][ExportTestControl]::SendMessage($field,13,1024,$name)
    if([IO.Path]::GetFileName($name.ToString()) -ne [IO.Path]::GetFileName($File)){
        throw ('Unexpected default file name '+$name)
    }
    [void][ExportTestControl]::SendMessage($field,12,0,$File)
    [void][ExportTestControl]::SendMessage($field,13,1024,$name)
    if($name.ToString() -ne $File){ throw 'Test destination not set' }
    Invoke-DialogButton '1'
} catch {
    Invoke-DialogButton '2'
    throw
}
for($i=0; $i -lt 70 -and !(Test-Path -LiteralPath $File); $i++){ Start-Sleep -Milliseconds 100 }
if(!(Test-Path -LiteralPath $File)){throw 'Word file not created'}
$archive=[IO.Compression.ZipFile]::OpenRead($File)
try {
    $reader=[IO.StreamReader]::new($archive.GetEntry('word/document.xml').Open())
    try { $xml=$reader.ReadToEnd() } finally { $reader.Dispose() }
    $media=@($archive.Entries | Where-Object { $_.FullName -like 'word/media/*' -and $_.Length -gt 0 })
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    [Console]::WriteLine((@{xml=$xml;images=$media.Count} | ConvertTo-Json -Compress))
} finally { $archive.Dispose() }
