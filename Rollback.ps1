[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BGIRoot,[Parameter(Mandatory=$true)][string]$BackupName,[switch]$ConfirmRollback)
$ErrorActionPreference='Stop'
if($BackupName -notmatch '^GenshinCultivationPlanner-Community-\d{8}-\d{6}-[0-9a-f]{6}$'){throw '无效的备份名称'}
$root=(Resolve-Path -LiteralPath $BGIRoot).Path
$old="$root\User\BGICommunityBackups\$BackupName"
$live="$root\User\JsScript\GenshinCultivationPlanner-Community"
foreach($d in @($old,$live)){
 if(!(Test-Path -LiteralPath "$d\manifest.json") -or (Get-Content -LiteralPath "$d\manifest.json" -Raw -Encoding UTF8|ConvertFrom-Json).name -notin @('甘霖养成规划助手','角色一键养成增强版（社区测试）')){throw '备份或现有脚本不匹配'}
 if(((Get-Item -LiteralPath $d).Attributes -band [IO.FileAttributes]::ReparsePoint) -or (Get-ChildItem -LiteralPath $d -Recurse -Force -Attributes ReparsePoint)){throw '拒绝链接目录'}
}
if(!$ConfirmRollback){Write-Host "预览回滚 $old → $live，保留当前记录和路线覆盖。加 -ConfirmRollback 执行";return}
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){throw '请先退出 BGI'}
$id=[guid]::NewGuid().ToString('N')
$stage="$root\User\BGICommunityBackups\stage-$id"
$saved="$root\User\BGICommunityBackups\before-rollback-$id"
Copy-Item -LiteralPath $old -Destination $stage -Recurse
foreach($f in Get-ChildItem -LiteralPath "$live\record" -Filter '*.json' -File){Copy-Item -LiteralPath $f.FullName -Destination "$stage\record" -Force}
Copy-Item -LiteralPath "$live\data\route-overrides.json" -Destination "$stage\data" -Force
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){throw 'BGI 正在运行，取消切换'}
Move-Item -LiteralPath $live -Destination $saved
try{Move-Item -LiteralPath $stage -Destination $live}catch{if(!(Test-Path -LiteralPath $live)){Move-Item -LiteralPath $saved -Destination $live};throw}
Write-Host "回滚完成，原目录备份 $saved"
if(!(Test-Path -LiteralPath "$live\desktop\Open.ps1")){
 try{& "$PSScriptRoot\Desktop.ps1" -BGIRoot $root -Remove}
 catch{Write-Warning ('未清理快捷方式。'+$_.Exception.Message)}
}
