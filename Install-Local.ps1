[CmdletBinding()]
param([string]$BGIRoot,[string]$LocalDependency,[string]$LocalDanicaDependency,[switch]$DryRun,[switch]$UsePortableNode,[switch]$OfferDesktop)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$here=$PSScriptRoot
function Is-BGI([string]$p){return ($p -and (Test-Path -LiteralPath (Join-Path $p 'BetterGI.exe') -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path $p 'User\JsScript') -PathType Container))}
function Detect-BGI {
 $options=@($here,(Split-Path $here -Parent),"$HOME\Desktop\BetterGI","$HOME\Desktop\原神\BetterGI","$HOME\Downloads\BetterGI","$env:ProgramFiles\BetterGI","$env:LOCALAPPDATA\Programs\BetterGI")
 foreach($disk in Get-PSDrive -PSProvider FileSystem){$options+=@((Join-Path $disk.Root 'BetterGI'),(Join-Path $disk.Root 'Games\BetterGI'),(Join-Path $disk.Root '原神\BetterGI'))}
 foreach($p in @("$HOME\Desktop","$HOME\Downloads")){if(Test-Path -LiteralPath $p){$options+=@(Get-ChildItem -LiteralPath $p -Directory -ErrorAction SilentlyContinue|ForEach-Object {$_.FullName;Join-Path $_.FullName 'BetterGI'})}}
 $found=@($options|Where-Object {Is-BGI $_}|ForEach-Object {(Resolve-Path -LiteralPath $_).Path}|Sort-Object -Unique)
 if($found.Count -eq 1){return $found[0]}
 Add-Type -AssemblyName System.Windows.Forms
 $dialog=New-Object System.Windows.Forms.FolderBrowserDialog
 $dialog.Description='请选择 BetterGI.exe 所在文件夹（不会修改原版脚本）'
 if($found.Count -gt 0){$dialog.SelectedPath=$found[0]}
 if($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK){throw '未选择 BGI 文件夹，未安装。'}
 return $dialog.SelectedPath
}
function Find-Node([string]$scratch){
 $n=if(!$UsePortableNode){Get-Command node.exe -ErrorAction SilentlyContinue}
 if($n){$v=& $n.Source --version;if($LASTEXITCODE -eq 0 -and ($v -match '^v(\d+)\.') -and [int]$Matches[1] -ge 22){return $n.Source}}
 $n=Join-Path $HOME 'Tools\node\node.exe';if(!$UsePortableNode -and (Test-Path -LiteralPath $n)){$v=& $n --version;if($LASTEXITCODE -eq 0 -and ($v -match '^v(\d+)\.') -and [int]$Matches[1] -ge 22){return $n}}
 # Portable Node only; official distribution and release checksum. No system installation or elevation.
 Write-Host '缺少 Node 22+，将下载临时便携 Node，并按 nodejs.org 官方校验值验证，不更改系统环境。'
 $base='https://nodejs.org/dist/latest-v22.x/'
 $s=(Invoke-WebRequest -UseBasicParsing -TimeoutSec 90 -Uri ($base+'SHASUMS256.txt')).Content
 $arch=if($env:PROCESSOR_ARCHITECTURE -eq 'ARM64'){'win-arm64'}else{'win-x64'}
 $m=[regex]::Match($s,'(?m)^([0-9a-f]{64})\s+\*?'+[regex]::Escape($arch+'/node.exe')+'\r?$')
 if(!$m.Success){throw '无法核验官方 Node 便携程序；请先安装 nodejs.org 官方 Node 22+。'}
 $v=[regex]::Match($s,'node-(v22\.\d+\.\d+)-'+[regex]::Escape($arch)+'\.zip').Groups[1].Value
 if(!$v){throw 'Node 版本无法核验'}
 $zipName='node-'+$v+'-'+$arch+'.zip'
 $z=[regex]::Match($s,'(?m)^([0-9a-f]{64})\s+\*?'+[regex]::Escape($zipName)+'\r?$')
 if(!$z.Success){throw 'Node 压缩包校验信息缺失'}
 $zip=Join-Path $scratch $zipName
 $urls=@(('https://registry.npmmirror.com/-/binary/node/'+$v+'/'+$zipName),('https://nodejs.org/dist/'+$v+'/'+$zipName))
 $valid=$false
 foreach($url in $urls){
  try{
   Write-Host '下载 Node 便携压缩包，使用官方校验值验证：' $url
   $curl=Get-Command curl.exe -ErrorAction SilentlyContinue
   if($curl){& $curl.Source --fail --location --connect-timeout 15 --max-time 180 --output $zip $url;if($LASTEXITCODE -ne 0){throw '下载失败'}}
   else{Invoke-WebRequest -UseBasicParsing -TimeoutSec 180 -Uri $url -OutFile $zip}
   if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $z.Groups[1].Value){throw 'ZIP 校验失败'}
   $valid=$true;break
  }catch{Write-Host '此下载源失败，将尝试下一个。'}
 }
 if(!$valid){throw '未能取得官方校验通过的 Node，请从 nodejs.org 安装 Node 22+ 后重试。'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $archive=[IO.Compression.ZipFile]::OpenRead($zip)
 $dest=Join-Path $scratch 'node.exe'
 try{
  $entry=$archive.GetEntry('node-'+$v+'-'+$arch+'/node.exe')
  if(!$entry){throw 'Node 解压文件名不匹配'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$dest,$false)
 }finally{$archive.Dispose()}
 if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $m.Groups[1].Value){throw 'Node exe 校验失败；未执行下载文件。'}
 return $dest
}
if(!$BGIRoot){$BGIRoot=Detect-BGI}
if(!(Is-BGI $BGIRoot)){throw '无效 BGI 目录；未修改任何脚本。'}
$BGIRoot=(Resolve-Path -LiteralPath $BGIRoot).Path
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){throw '请正常退出 BGI，再双击安装；不会关闭游戏。'}
$root=Join-Path $BGIRoot 'User\JsScript'
$dest=Join-Path $root 'GenshinCultivationPlanner-Community'
$work=Join-Path ([IO.Path]::GetTempPath()) ('BGI-Community-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work|Out-Null
$src=Join-Path $work 'source';Copy-Item -LiteralPath (Join-Path $here 'source') -Destination $src -Recurse
Write-Host '步骤 1/4：检查运行组件和原版脚本（如缺失会自动下载）。' -ForegroundColor Cyan
$node=Find-Node $work
$sources=@();if($LocalDependency){$sources+=@($LocalDependency)}
$sources+=@(Join-Path $root '背包材料统计')
foreach($repo in @('bettergi-scripts-list','bettergi-scripts-list-git')){$sources+=@(Join-Path $BGIRoot ('Repos\'+$repo+'\repo\js\背包材料统计'))}
$built=$false
foreach($s in $sources|Select-Object -Unique){if(!(Test-Path -LiteralPath (Join-Path $s 'manifest.json'))){continue}
 Write-Host '检查已有原脚本（不会覆盖）：' $s
 & $node (Join-Path $src 'tools\sync-local.mjs') ((Resolve-Path -LiteralPath $s).Path)
 if($LASTEXITCODE -eq 0){$built=$true;break}
 Write-Host '该版本未通过核验，尝试其他来源。'
}
if(!$built){
 Write-Host '未找到兼容本地版本，从官方脚本仓库获取已验证 2.77 文件至临时目录。原插件不降级、不覆盖。'
 $dep=Join-Path $work 'official-dependency'
 & $node (Join-Path $src 'tools\download-legacy.mjs') $dep
 if($LASTEXITCODE -ne 0){throw '官方仓库下载失败；请检查网络或在 BGI 订阅背包材料统计 2.77 后重试。未安装增强版。'}
 & $node (Join-Path $src 'tools\sync-local.mjs') $dep
 if($LASTEXITCODE -ne 0){throw '官方依赖兼容检查失败；未安装增强版。'}
}
Write-Host '步骤 2/4：检查路线和兼容组件。' -ForegroundColor Cyan
& (Join-Path $here 'Get-DanicaDependency.ps1') -SourceRoot $src -BGIRoot $BGIRoot -LocalDependency $LocalDanicaDependency
& $node (Join-Path $src 'tools\route-index.mjs') $BGIRoot $src
if($LASTEXITCODE -ne 0){throw '无法生成本地路线索引，请更新官方仓库或检查索引格式'}
Write-Host '步骤 3/4：组装并校验甘霖插件。' -ForegroundColor Cyan
$runtime=Join-Path $work 'runtime'
& $node (Join-Path $src 'tools\build-production.mjs') $runtime | Out-Null
 if($LASTEXITCODE -ne 0){throw '构建失败'}
 # Reuse the installed BetterGI image templates only, never modify the host. Missing templates disable boss refill.
 $resinAssets=Join-Path $BGIRoot 'GameTask\AutoBoss\Assets\1920x1080'
 $destAssets=Join-Path $runtime 'resin-assets'
 foreach($asset in @('open_resin_supplement_pane_button.png','fragile_resin_in_supplement_pane.png')){
  $assetPath=Join-Path $resinAssets $asset
  if(Test-Path -LiteralPath $assetPath){New-Item -ItemType Directory -Path $destAssets -Force|Out-Null;Copy-Item -LiteralPath $assetPath -Destination $destAssets}
 }
$ley=Join-Path $BGIRoot 'GameTask\AutoLeyLineOutcrop\Assets'
$leyDest=Join-Path $runtime 'leyline-assets'
if((Test-Path (Join-Path $ley 'LeyLineOutcropData.json')) -and (Test-Path (Join-Path $ley 'pathing'))){
  New-Item -ItemType Directory -Path $leyDest -Force|Out-Null
  foreach($rel in @('LeyLineOutcropData.json','icon','1920x1080','pathing')){
    $from=Join-Path $ley $rel
    if(Test-Path -LiteralPath $from){Copy-Item -LiteralPath $from -Destination (Join-Path $leyDest $rel) -Recurse}
  }
}
if($LASTEXITCODE -ne 0){throw '组装失败'}
& $node --check (Join-Path $runtime 'main.js');if($LASTEXITCODE -ne 0){throw '入口语法检查失败'}
$manifest=Get-Content -LiteralPath (Join-Path $runtime 'manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($manifest.name -ne '甘霖养成规划助手' -or $manifest.version -ne '1.0.0'){throw '发行标识错误'}
& (Join-Path $here 'Update-BGIModels.ps1') -BGIRoot $BGIRoot -WorkRoot $work -DryRun:$DryRun
if($DryRun){Write-Host '预检成功。未安装，构建目录：' $runtime;return}
# Keep original scripts and any prior community version. Use a new folder, backup old version before replacement.
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){throw 'BGI 正在运行；请退出后重试。'}
$backup=$null
if(Test-Path -LiteralPath $dest){
 $current=Get-Content -LiteralPath (Join-Path $dest 'manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
 if($current.name -notin @($manifest.name,'角色一键养成增强版（社区测试）')){throw '同名目录不是本社区版；未覆盖。'}
 foreach($rel in @('record','data\route-overrides.json')){
  $from=Join-Path $dest $rel;$to=Join-Path $runtime $rel
  if(Test-Path -LiteralPath $from -PathType Container){foreach($f in Get-ChildItem -LiteralPath $from -File -Filter '*.json'){Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $to $f.Name)}}
  elseif(Test-Path -LiteralPath $from -PathType Leaf){Copy-Item -LiteralPath $from -Destination $to -Force}
 }
 & $node (Join-Path $src 'tools\restore-views.mjs') $runtime
 if($LASTEXITCODE -ne 0){throw '未能核验旧长期计划，保留原目录'}
 $backupRoot=Join-Path $BGIRoot 'User\BGICommunityBackups'
 New-Item -ItemType Directory -Path $backupRoot -Force|Out-Null
 $backup=Join-Path $backupRoot ('GenshinCultivationPlanner-Community-'+(Get-Date -Format yyyyMMdd-HHmmss)+'-'+[guid]::NewGuid().ToString('N').Substring(0,6))
 if((Resolve-Path -LiteralPath $dest).Path -ne $dest){throw '目标目录验证失败'}
 Move-Item -LiteralPath $dest -Destination $backup
}
try{Copy-Item -LiteralPath $runtime -Destination $dest -Recurse -ErrorAction Stop
 foreach($f in Get-ChildItem -LiteralPath $runtime -Recurse -File){
  $rel=$f.FullName.Substring($runtime.Length+1)
  if((Get-FileHash -LiteralPath $f.FullName).Hash -ne (Get-FileHash -LiteralPath (Join-Path $dest $rel)).Hash){throw ('复制校验失败：'+$rel)}
 }
}catch{
 if(Test-Path -LiteralPath $dest){
  $failed=Join-Path $root ('CommunityInstallFailed-'+[guid]::NewGuid().ToString('N'))
  if((Resolve-Path -LiteralPath $dest).Path -eq $dest){Move-Item -LiteralPath $dest -Destination $failed}
 }
 if($backup -and !(Test-Path -LiteralPath $dest)){Move-Item -LiteralPath $backup -Destination $dest}
 throw
}
Write-Host '步骤 4/4：创建配置组和可选依赖。' -ForegroundColor Cyan
Write-Host '甘霖养成规划助手安装成功！原版插件未被更改。请按提示完成安装选项，再进入调度器选择「角色一键养成增强版」。'
Write-Host '首次请选单次测试；先配置自己的队伍和已订阅路线。'
try { & (Join-Path $here 'Ensure-AutoCommission.ps1') -BGIRoot $BGIRoot -NodePath $node -WorkRoot $work }
catch { Write-Warning ('自动每日委托可选依赖未安装：'+$_.Exception.Message+'。不影响已安装的角色养成增强版；可重新运行安装器重试。') }
try { & (Join-Path $here 'Create-DailyGroups.ps1') -BGIRoot $BGIRoot -MainOnly }
catch { Write-Warning ('增强版已经安装成功；可在调度器手动添加完整入口。配置组创建未完成：'+$_.Exception.Message) }


# Delete only this installation's own explicitly named temporary build after success.
$resolvedWork=(Resolve-Path -LiteralPath $work).Path
$resolvedTemp=(Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
if((Split-Path $resolvedWork -Parent) -eq $resolvedTemp -and (Split-Path $resolvedWork -Leaf) -match '^BGI-Community-[0-9a-f]{32}$' -and -not ((Get-Item -LiteralPath $resolvedWork).Attributes -band [IO.FileAttributes]::ReparsePoint)){
 try {Remove-Item -LiteralPath $resolvedWork -Recurse -Force -ErrorAction Stop}catch{Write-Host '安装已完成；临时构建目录未能清理，可稍后由系统清理。'}
}
if($OfferDesktop -and (Read-Host '可选创建「甘霖养成规划助手」桌面快捷方式？需下载并验证微软 WebView2 组件 [y/N]') -match '^(y|yes|是)$'){
 try{& "$PSScriptRoot\Desktop.ps1" -BGIRoot $BGIRoot}
 catch{Write-Warning ('快捷方式未完成，主程序安装不受影响。可改用 BGI 原生右键设置。'+$_.Exception.Message)}
}
