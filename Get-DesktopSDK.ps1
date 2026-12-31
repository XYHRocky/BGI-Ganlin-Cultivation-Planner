[CmdletBinding()]
param([Parameter(Mandatory)][string]$Parent,[string]$PackageFile)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$version='1.0.2903.40'
$hash='A432D2AE9CA66B7C723865E5C37028C32ED771E05D7896EE919CCA2D574F085BF27E79FC3EB08BCA5327E9CE39EA36B44DC38E6A5F0875009538D0D153638693'
$checks=@{
  'Microsoft.Web.WebView2.Core.dll'='88A3B62F45225A811CDB85DF6DFD95C2BFF9A0E43E3B04F813B125EACA56CC9F'
  'Microsoft.Web.WebView2.WinForms.dll'='29FC954C3FDE1749817D158F3DD5EBE9EFD3B3CE9708D86092FB1E9F023A1CB0'
  'WebView2Loader.dll'='462B36FD1BE6CA9F7563466A89E57C41EF4A4DEF3E0A84FA885D203AEA4A3AAF'
  'LICENSE.txt'='0AF8F1B807512AAE39C2AC1AA4D0CAE65CABECB6FD554B8439A5162A0D6ECA55'
}
function Confirm-Components($dir){
 foreach($file in $checks.Keys){
  if((Get-FileHash -LiteralPath (Join-Path $dir $file)).Hash -ne $checks[$file]){throw "组件校验失败 $file"}
 }
}
$Parent=(Resolve-Path -LiteralPath $Parent).Path
$dest=Join-Path $Parent "DesktopSDK-$version"
if((Get-Item -LiteralPath $Parent).Attributes -band [IO.FileAttributes]::ReparsePoint){throw '备份目录不能是链接'}
if(Test-Path -LiteralPath $dest){
 if((Get-Item -LiteralPath $dest).Attributes -band [IO.FileAttributes]::ReparsePoint){throw '组件目录不能是链接'}
 try{Confirm-Components $dest;return}catch{
  # This directory is exclusively the Ganlin SDK cache. Keep invalid content as evidence.
  $backup=Join-Path $Parent ('DesktopSDK-'+$version+'-invalid-'+[guid]::NewGuid().ToString('N'))
  if((Resolve-Path -LiteralPath $dest).Path -ne $dest){throw '组件目录位置异常'}
  [IO.Directory]::Move($dest,$backup);Write-Host '旧桌面组件缓存校验失败，已保留备份并重新获取。'
 }
}
$id=[guid]::NewGuid().ToString('N')
$cache=Join-Path $Parent "$id.nupkg"
$stage=Join-Path $Parent "DesktopSDK-$id"
try{
 if(!$PackageFile){
  [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
  $offline=Join-Path $PSScriptRoot "dependencies\offline\microsoft.web.webview2.$version.nupkg"
  if(Test-Path -LiteralPath $offline -PathType Leaf){
   try{if((Get-FileHash -LiteralPath $offline -Algorithm SHA512).Hash -eq $hash){$PackageFile=$offline;Write-Host '使用本地 WebView2 SDK 包，SHA512 已确认。'}else{Write-Host '本地 WebView2 SDK 包校验不符，尝试联网。'}}catch{Write-Host '本地 WebView2 SDK 包不可读，尝试联网。'}
  }
  if(!$PackageFile){. (Join-Path $PSScriptRoot 'Get-VerifiedNuGet.ps1');Get-VerifiedNuGetPackage 'Microsoft.Web.WebView2' $version $cache $hash;$PackageFile=$cache}
 }
 if((Get-FileHash -LiteralPath $PackageFile -Algorithm SHA512).Hash -ne $hash){throw 'Microsoft WebView2 SDK 校验失败'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [void][IO.Directory]::CreateDirectory($stage)
 $zip=[IO.Compression.ZipFile]::OpenRead($PackageFile)
 try{
  foreach($file in $checks.Keys){
   $rel=switch($file){'LICENSE.txt'{$file};'WebView2Loader.dll'{"runtimes/win-x64/native/$file"};default{"lib/net462/$file"}}
   [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($rel),(Join-Path $stage $file))
  }
 }finally{$zip.Dispose()}
 Confirm-Components $stage
 [IO.Directory]::Move($stage,$dest)
}finally{if(Test-Path -LiteralPath $cache){Remove-Item -LiteralPath $cache}}
