param([switch]$Lab)
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules;"+$env:PSModulePath
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
if ((node -p "process.arch + process.versions.node.split('.')[0]") -ne 'x6424') { throw '请使用 x64 Node.js 24 构建' }
$version=node -v
$root=(Get-Location).Path
$build=Join-Path $root '.build'
$dist=Join-Path $root 'dist'
if ($Lab) { $dist=Join-Path $dist 'lab' }
$stage=Join-Path $build ('stage-'+[guid]::NewGuid().ToString('N'))
$licenses=Join-Path $stage 'licenses'
foreach($dir in @($build,$dist,$stage,$licenses)){ [void][IO.Directory]::CreateDirectory($dir) }
$sdk=Join-Path $build 'sdk'
$archive=Join-Path $build 'webview2.zip'
if (!(Test-Path -LiteralPath $archive)){
  Invoke-WebRequest -UseBasicParsing 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' -OutFile $archive
}
if((Get-FileHash -LiteralPath $archive).Hash -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'){throw 'WebView2 SDK 校验失败'}
if(!(Test-Path "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll")){Expand-Archive -LiteralPath $archive -DestinationPath $sdk -Force}
foreach($name in @('Core','WinForms')){Copy-Item -LiteralPath "$sdk\lib\net462\Microsoft.Web.WebView2.$name.dll" -Destination $stage}
Copy-Item -LiteralPath "$sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $stage
Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination "$stage\node.exe"
foreach($file in @('NOTICE.txt','LICENSE.txt')){ Copy-Item -LiteralPath "$sdk\$file" -Destination "$licenses\WebView2-$file" }
foreach($lib in @('partial-json','openai')){ Copy-Item -LiteralPath "node_modules\$lib\LICENSE" -Destination "$licenses\$lib.txt" }
foreach($pair in @(@("node-$version-LICENSE.txt","nodejs/node/$version"),@('pi-LICENSE.txt','earendil-works/pi/v1.10.0'))){
  $license=Join-Path $build $pair[0]
  if(!(Test-Path -LiteralPath $license)){Invoke-WebRequest -UseBasicParsing ('https://raw.githubusercontent.com/'+$pair[1]+'/LICENSE') -OutFile $license}
  Copy-Item -LiteralPath $license -Destination $licenses
}
Copy-Item -LiteralPath "LICENSE" -Destination "$licenses\AfterInk.txt"
if ($Lab) { node desktop/bundle.mjs $stage } else { node desktop/bundle-writer.mjs $stage }
if($LASTEXITCODE){throw 'Bundling failed'}
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
$icon=Join-Path $build 'app.ico'
$bmp=New-Object Drawing.Bitmap 64,64
$g=[Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias'
$brush=New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(146,226,188))
$pen=New-Object Drawing.Pen ([Drawing.Color]::FromArgb(18,43,34)),7
$pen.StartCap='Round'
$pen.EndCap='Round'
$pen.LineJoin='Round'
foreach($x in @(1,35)){foreach($y in @(1,35)){$g.FillEllipse($brush,$x,$y,28,28)}}
$g.FillRectangle($brush,1,15,62,34)
$g.FillRectangle($brush,15,1,34,62)
$g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(15,33),[Drawing.Point]::new(27,45),[Drawing.Point]::new(49,19)))
$stream=[IO.File]::Create($icon)
[Drawing.Icon]::FromHandle($bmp.GetHicon()).Save($stream)
$stream.Dispose()
Copy-Item -LiteralPath $icon -Destination "$stage\web\favicon.ico"
$g.Dispose()
$bmp.Dispose()
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$common=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',"/win32icon:$icon",'/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
if (!$Lab) { $common+='/define:WRITER' }
& $csc @common "/out:$stage\Editor.exe" "/r:$stage\Microsoft.Web.WebView2.Core.dll" "/r:$stage\Microsoft.Web.WebView2.WinForms.dll" /r:System.Security.dll /r:System.Web.Extensions.dll /r:Microsoft.VisualBasic.dll desktop\Host.cs desktop\WriterKey.cs desktop\WriterFiles.cs desktop\TreeCommands.cs desktop\WordExport.cs
if($LASTEXITCODE){throw 'Editor build failed'}
$zip=Join-Path $build 'app.zip'
if ($Lab) { $zip=Join-Path $build 'lab.zip' }
if(Test-Path -LiteralPath $zip){ Remove-Item -LiteralPath $zip }
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip)
$hash=(Get-FileHash -LiteralPath $zip).Hash.Substring(0,16)
& $csc @common "/out:$dist\AfterInk.exe" '/r:System.IO.Compression.dll' '/r:System.IO.Compression.FileSystem.dll' "/resource:$zip,app-$hash" desktop\Boot.cs
if($LASTEXITCODE){throw 'EXE build failed'}
$digest=(Get-FileHash -LiteralPath "$dist\AfterInk.exe" -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$dist\SHA256SUMS.txt" -Value "$digest  AfterInk.exe" -Encoding Ascii
Get-Item -LiteralPath "$dist\AfterInk.exe" | Select-Object FullName,Length
