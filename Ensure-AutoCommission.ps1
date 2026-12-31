[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BGIRoot,[Parameter(Mandatory=$true)][string]$NodePath,[Parameter(Mandatory=$true)][string]$WorkRoot,[switch]$DryRun)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Invoke-InstallerNode.ps1')
$dest=Join-Path $BGIRoot 'User\JsScript\AutoCommissionNova'
if(Test-Path -LiteralPath $dest){
 try{
  $m=Get-Content -LiteralPath (Join-Path $dest 'manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
  if($m.name -eq '自动每日委托'){Write-Host "已有自动每日委托 $($m.version)，保留原有配置及脚本。请检查是否支持历练点不足补足。";return}
 }catch{}
 Write-Warning '已有同名目录但无法识别，未覆盖或启用。';return
}
$download=Join-Path $WorkRoot 'official-commission'
$offline=Join-Path $PSScriptRoot 'dependencies\offline'
$local=@((Join-Path $offline 'AutoCommissionNova'))
foreach($repo in @('bettergi-scripts-list','bettergi-scripts-list-git')){$local+=@(Join-Path $BGIRoot ('Repos\'+$repo+'\repo\js\AutoCommissionNova'))}
$code=Invoke-InstallerNode $NodePath (@((Join-Path $PSScriptRoot 'source\tools\download-commission.mjs'),$download,$offline)+$local)
if($code -ne 0){throw '官方委托依赖下载或校验失败；普通养成仍可使用。'}
$m=Get-Content -LiteralPath (Join-Path $download 'manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($m.name -ne '自动每日委托' -or $m.version -ne '1.0.5'){throw '委托版本不符，不安装。'}
if($DryRun){Write-Host '委托脚本下载校验成功，预检未安装。';return}
if(Test-Path -LiteralPath $dest){Write-Host '委托目录已出现，不覆盖。';return}
# Atomic creation of absent install directory; no replacement of existing player scripts.
$destinationParent=(Resolve-Path -LiteralPath (Split-Path $dest -Parent)).Path
if($destinationParent -ne (Join-Path (Resolve-Path -LiteralPath $BGIRoot).Path 'User\JsScript')){throw '委托目标目录校验失败。'}
$temporary=Join-Path $destinationParent ('AutoCommissionNova-installing-'+[guid]::NewGuid().ToString('N'))
Copy-Item -LiteralPath $download -Destination $temporary -Recurse
$pins=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'source\tools\commission-pinned-files.json') -Raw -Encoding UTF8|ConvertFrom-Json
foreach($f in $pins.files){
 $relative=$f.path.Replace('/','\')
 $from=Join-Path $download $relative;$to=Join-Path $temporary $relative
 if((Get-FileHash -LiteralPath $from -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $to -Algorithm SHA256).Hash){throw "委托复制校验失败：$relative"}
}
if(Test-Path -LiteralPath $dest){Write-Warning '发现既有委托文件夹，保留不动。临时目录可稍后手工清理。';return}
[IO.Directory]::Move($temporary,$dest)
Write-Host '自动每日委托 1.0.5 已从官方源码安装（未启用、未写账号配置）。'