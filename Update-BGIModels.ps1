[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BGIRoot,[Parameter(Mandatory=$true)][string]$WorkRoot,[switch]$DryRun,[string]$PackagePath)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$BGIRoot=(Resolve-Path -LiteralPath $BGIRoot).Path
$version=(Get-Item -LiteralPath (Join-Path $BGIRoot 'BetterGI.exe')).VersionInfo.ProductVersion
$base=Join-Path $BGIRoot 'Assets\Model'
$manifest=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'BGI-Model-1.0.42-manifest.json') -Encoding UTF8 -Raw|ConvertFrom-Json
if($manifest.version -ne '1.0.42' -or $manifest.files.Count -ne 45){throw '完整官方模型清单无效'}
function Is-Complete([string]$root){
 foreach($f in $manifest.files){
  $p=Join-Path $root $f.path
  if(!(Test-Path -LiteralPath $p -PathType Leaf) -or (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $f.sha256){return $false}
 }
 return $true
}
if(Is-Complete $base){Write-Host 'BGI 官方 1.0.42 完整45个模型资源均已匹配，跳过下载及更新。';return}
if($version -notmatch '^0\.68\.0(?:\.0)?$'){
 # This installer is tested on 0.68.0; never overwrite models of a newer BGI release.
 if($version -match '^0\.(\d+)\.' -and [int]$Matches[1] -gt 68){Write-Host "BGI $version 比已验证的0.68.0更新，保留本体已有模型；后续版本兼容性需复核。";return}
 throw "BGI $version 不属于验证过的0.68.0，且现有模型与完整1.0.42不匹配。未覆盖；请先更新BGI官方本体。"
}
if(Test-Path -LiteralPath $base){
 $bi=Get-Item -LiteralPath $base
 if($bi.Attributes -band [IO.FileAttributes]::ReparsePoint){throw '模型目录是重解析点，未覆盖'}
 if((Resolve-Path -LiteralPath $base).Path -ne $base){throw '模型目录定位不一致'}
 if(Get-ChildItem -LiteralPath $base -Recurse -Force | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw '模型目录含重解析点，未覆盖'}
}
Write-Host '当前模型与完整1.0.42不一致；将下载官方完整资源包（约166 MB），整包校验后备份更新。'
if(!$PackagePath){
 $offline=Join-Path $PSScriptRoot 'dependencies\offline\bettergi.assets.model.1.0.42.nupkg'
 if(Test-Path -LiteralPath $offline -PathType Leaf){
  try{$expected=([BitConverter]::ToString([Convert]::FromBase64String('bIkWA3L9D5Ek9EduPzhj0e6tC+PuJqY44O/KBehT3C6WSpzTwTbEgCWevslphxnnYVnkwJI1mlOXThy+St7dSQ=='))).Replace('-','')
   if((Get-Item -LiteralPath $offline).Length -eq 173951771 -and (Get-FileHash -LiteralPath $offline -Algorithm SHA512).Hash -eq $expected){$PackagePath=$offline;Write-Host '使用本地官方模型包，已核验。'}else{Write-Host '本地模型包校验不符，尝试联网。'}
  }catch{Write-Host '本地模型包不可读，尝试联网。'}
 }
 if(!$PackagePath){
  $PackagePath=Join-Path $WorkRoot 'bettergi.assets.model.1.0.42.nupkg'
  $bytes=[Convert]::FromBase64String('bIkWA3L9D5Ek9EduPzhj0e6tC+PuJqY44O/KBehT3C6WSpzTwTbEgCWevslphxnnYVnkwJI1mlOXThy+St7dSQ==')
  $hex=([BitConverter]::ToString($bytes)).Replace('-','')
  . (Join-Path $PSScriptRoot 'Get-VerifiedNuGet.ps1')
  Get-VerifiedNuGetPackage 'BetterGI.Assets.Model' '1.0.42' $PackagePath $hex 173951771
 }
}
if((Get-Item -LiteralPath $PackagePath).Length -ne 173951771){throw '官方模型包长度不匹配，未安装'}
$sha=[Security.Cryptography.SHA512]::Create();$fs=[IO.File]::OpenRead($PackagePath)
try{$hash=[Convert]::ToBase64String($sha.ComputeHash($fs))}finally{$fs.Dispose();$sha.Dispose()}
if($hash -ne 'bIkWA3L9D5Ek9EduPzhj0e6tC+PuJqY44O/KBehT3C6WSpzTwTbEgCWevslphxnnYVnkwJI1mlOXThy+St7dSQ=='){throw 'NuGet 官方整包 SHA512 不匹配，未安装'}
Write-Host '官方完整包 SHA512 校验通过。'
$stage=Join-Path $WorkRoot ('full-model-stage-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage|Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$prefix='contentFiles/any/any/Assets/Model/'
$z=[IO.Compression.ZipFile]::OpenRead($PackagePath)
try{
 $entries=@($z.Entries|Where-Object {$_.FullName.StartsWith($prefix,[StringComparison]::Ordinal) -and $_.Name})
 if($entries.Count -ne $manifest.files.Count){throw '官方模型文件数不一致'}
 foreach($f in $manifest.files){
  $rel=[string]$f.path
  if($rel -match '(^[/\\]|(^|[/\\])\.\.([/\\]|$)|:)'){throw '非法模型路径'}
  $entry=$z.GetEntry($prefix+$rel)
  if(!$entry){throw "整包缺少 $rel"}
  $target=Join-Path $stage $rel;New-Item -ItemType Directory -Path (Split-Path $target) -Force|Out-Null
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$false)
 }
}finally{$z.Dispose()}
if(!(Is-Complete $stage)){throw '解压后完整模型文件哈希不一致，未更新'}
Write-Host '完整45个模型资源逐项 SHA256 校验通过。'
if($DryRun){Write-Host '完整模型预检通过；未修改 BGI。';return}
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){throw '请正常退出 BGI 后重试。'}
# Copy any local extra files into staged full model, without touching the 45 official files.
if(Test-Path -LiteralPath $base){
 foreach($f in Get-ChildItem -LiteralPath $base -Recurse -File -Force){
  $rel=$f.FullName.Substring($base.Length+1).Replace('\','/')
  $target=Join-Path $stage $rel
  if(!(Test-Path -LiteralPath $target)){New-Item -ItemType Directory -Path (Split-Path $target) -Force|Out-Null;Copy-Item -LiteralPath $f.FullName -Destination $target}
 }
}
$backupRoot=Join-Path $BGIRoot 'User\BGICommunityBackups'
New-Item -ItemType Directory -Path $backupRoot -Force|Out-Null
$backup=Join-Path $backupRoot ('Model-complete-1.0.42-'+(Get-Date -Format yyyyMMdd-HHmmss)+'-'+[guid]::NewGuid().ToString('N').Substring(0,6))
$oldMoved=$false
try{
 if(Test-Path -LiteralPath $base){if((Resolve-Path -LiteralPath $base).Path -ne $base){throw '模型目录变化，停止'};Move-Item -LiteralPath $base -Destination $backup;$oldMoved=$true}
 New-Item -ItemType Directory -Path (Split-Path $base) -Force|Out-Null
 Copy-Item -LiteralPath $stage -Destination $base -Recurse
 if(!(Is-Complete $base)){throw '安装后完整模型核验失败'}
}catch{
 if(Test-Path -LiteralPath $base){
  if((Resolve-Path -LiteralPath $base).Path -eq $base){Move-Item -LiteralPath $base -Destination (Join-Path $backupRoot ('Model-install-failed-'+[guid]::NewGuid().ToString('N')))}
 }
 if($oldMoved -and !(Test-Path -LiteralPath $base)){Move-Item -LiteralPath $backup -Destination $base}
 throw
}
Write-Host '完整官方1.0.42模型包安装成功，原完整模型目录已备份。'
