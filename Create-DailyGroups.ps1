[CmdletBinding()]
param([string]$BGIRoot,[switch]$Preview,[switch]$MainOnly)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$plugin='GenshinCultivationPlanner-Community'
function Test-Root([string]$p){
 if(!$p){return $false}
 return (Test-Path -LiteralPath (Join-Path $p 'BetterGI.exe') -PathType Leaf) -and
   (Test-Path -LiteralPath (Join-Path $p "User\JsScript\$plugin\manifest.json") -PathType Leaf)
}
if(!$BGIRoot){
 $roots=@($PSScriptRoot,(Split-Path $PSScriptRoot -Parent),"$HOME\Desktop\BetterGI","$HOME\Desktop\原神\BetterGI","$HOME\Downloads\BetterGI","$env:ProgramFiles\BetterGI")
 foreach($disk in Get-PSDrive -PSProvider FileSystem){$roots+=@((Join-Path $disk.Root 'BetterGI'),(Join-Path $disk.Root 'Games\BetterGI'))}
 $found=@($roots|Where-Object {Test-Root $_}|ForEach-Object {(Resolve-Path -LiteralPath $_).Path}|Sort-Object -Unique)
 if($found.Count -eq 1){$BGIRoot=$found[0]}else{
  Add-Type -AssemblyName System.Windows.Forms
  $dialog=New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description='选择已安装角色一键养成增强版的 BetterGI.exe 文件夹'
  if($found.Count){$dialog.SelectedPath=$found[0]}
  if($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK){return}
  $BGIRoot=$dialog.SelectedPath
 }
}
if(!(Test-Root $BGIRoot)){throw '未找到安装好的增强版。请先运行一键安装。'}
$BGIRoot=(Resolve-Path -LiteralPath $BGIRoot).Path
$source=Join-Path $BGIRoot "User\JsScript\$plugin"
$manifest=Get-Content -LiteralPath (Join-Path $source 'manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($manifest.name -ne '甘霖养成规划助手' -or $manifest.version -ne '1.0.0'){throw '插件版本不匹配；请安装 v1.0.0。'}
if(!$Preview -and (Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue)){throw '请正常退出 BGI，再创建配置组。'}
$schema=Get-Content -LiteralPath (Join-Path $source 'settings.json') -Raw -Encoding UTF8|ConvertFrom-Json
$actions=@('常规运行','角色养成增强版｜智能树脂与每日补委托','角色养成增强版｜智能材料采集')
$valid=@(($schema|Where-Object name -eq 'dailyAction').options)
if(@($actions|Where-Object {$_ -notin $valid}).Count){throw '长期入口与插件设置不匹配。'}
$groupDir=Join-Path $BGIRoot 'User\ScriptGroup'
if(Test-Path -LiteralPath $groupDir){
 $existing=@(Get-ChildItem -LiteralPath $groupDir -File -Filter '*.json'|ForEach-Object {Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8|ConvertFrom-Json})
}else{$existing=@()}
$last=0
foreach($g in $existing){if([int]$g.index -gt $last){$last=[int]$g.index}}
$names=@('角色一键养成增强版','甘霖养成规划助手｜智能树脂与养成','甘霖养成规划助手｜智能材料采集','甘霖养成规划助手｜智能补委托')
$commission=Join-Path $BGIRoot 'User\JsScript\AutoCommissionNova\manifest.json'
$hasCommission=$false
if(Test-Path -LiteralPath $commission -PathType Leaf){
 $cm=Get-Content -LiteralPath $commission -Raw -Encoding UTF8|ConvertFrom-Json
 $hasCommission=($cm.name -eq '自动每日委托')
}
function Project([string]$action,[bool]$confirm){
 return [ordered]@{name=$plugin;folderName=$plugin;index=0;type='Javascript';status='Enabled';schedule='Daily';runNum=1;allowJsNotification=$false;allowJsHTTPHash='DENY';jsScriptSettingsObject=[ordered]@{dailyAction=$action;executionConfirmed=$confirm}}
}
$plans=@()
for($i=0;$i -lt $(if($MainOnly){1}else{$names.Count});$i++){
 $name=$names[$i];$path=Join-Path $groupDir ($name+'.json')
 if((Test-Path -LiteralPath $path) -or @($existing|Where-Object name -eq $name).Count){Write-Host "保留既有配置组：$name";continue}
 $last++
 if($i -eq 3 -and !$hasCommission){continue}
 $pr=Project $actions[[Math]::Min($i,2)] ($i -ne 0)
 $items=@($pr)
 if($i -eq 3 -and $hasCommission){
  $items=@()
  $items+=([ordered]@{name='自动每日委托';folderName='AutoCommissionNova';index=1;type='Javascript';status='Disabled';schedule='Daily';runNum=1;allowJsNotification=$false;allowJsHTTPHash='DENY';jsScriptSettingsObject=[ordered]@{showConfigEditor=$true;runMode='运行自动每日委托'}})
 }
 # Group-specific pathing override disabled; do not impose another player's party or strategy.
 $obj=[ordered]@{index=$last;name=$name;config=[ordered]@{pathingConfig=[ordered]@{enabled=$false;jsScriptUseEnabled=$false;partyName='';autoFightEnabled=$false};shellConfig=[ordered]@{disable=$false;timeout=60;noWindow=$true;output=$true};enableShellConfig=$false};projects=$items}
 $plans+=@([pscustomobject]@{Path=$path;Json=($obj|ConvertTo-Json -Depth 12)})
}
if($Preview){$plans|ForEach-Object {Write-Host "预览：$($_.Path)"};return}
if(!(Test-Path -LiteralPath $groupDir)){New-Item -ItemType Directory -Path $groupDir|Out-Null}
foreach($plan in $plans){
 # CreateNew prevents overwriting existing user data even if another process created a group.
 $fs=[IO.File]::Open($plan.Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$bytes=[Text.UTF8Encoding]::new($false).GetBytes($plan.Json);$fs.Write($bytes,0,$bytes.Length)}finally{$fs.Dispose()}
 $null=Get-Content -LiteralPath $plan.Path -Raw -Encoding UTF8|ConvertFrom-Json
 Write-Host "已创建：$($plan.Path)"
}
if($MainOnly){Write-Host '打开 BGI 调度器，选择角色一键养成增强版进行完整培养；若想启用长期计划，可在同一个设置页保存目标。';return}
Write-Host '在完整角色一键养成增强版设置中选择开启或更新长期每日设置（仅保存），再在甘霖桌面配置中预览接入三个独立组。'
if($hasCommission){Write-Host '已创建独立补委托组，默认关闭。设置委托地区、队伍、历练点补足，关闭配置编辑后自行启用。'}
else{Write-Host '未安装自动每日委托；如需要补委托，请先订阅并按 README 设置，再运行本入口补建独立委托组。'}
Write-Host '未启动任务，未改已有配置组、一条龙或原生树脂计划。'