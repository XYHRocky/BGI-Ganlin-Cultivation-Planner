[CmdletBinding()]
param([string]$BGIRoot,[string]$LocalDependency,[string]$LocalDanicaDependency,[switch]$DryRun,[switch]$UsePortableNode,[switch]$OfferDesktop)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$here=$PSScriptRoot
. (Join-Path $here 'Invoke-InstallerNode.ps1')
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
 # Released packages use a shipped, pinned executable and verify its hash before execution.
 $hostArch=if($env:PROCESSOR_ARCHITEW6432){$env:PROCESSOR_ARCHITEW6432}else{$env:PROCESSOR_ARCHITECTURE}
 $arch=switch($hostArch){'ARM64'{'win-arm64'} 'AMD64'{'win-x64'} default{throw '甘霖当前需要 64 位 Windows（x64 或 ARM64）。'}}
 $version='v22.24.0'
 $exeHash=@{'win-x64'='F691BE7921D1E32D13307F3ED4EF16958D2EA36B69586C5A51043CBD220CA825';'win-arm64'='9F698FB1CE34F5441DDA74F36BC1CC3A8CCC0B602117DB17FC6C96544D6ED0AC'}[$arch]
 $zipHash=@{'win-x64'='4263B6F719B291CEEC663D4416100E745429F3981E76EB97D362409E635E3366';'win-arm64'='05F458A6F16A9F035B1EE8E007416892B081FC3E3CE89F8F60FEBA99A8EFAE61'}[$arch]
 $runtimeRoot=Join-Path $here ('dependencies\node-'+$version)
 $bundled=Join-Path $runtimeRoot ($arch+'\node.exe')
 if(Test-Path -LiteralPath $runtimeRoot){
   if(!(Test-Path -LiteralPath $bundled -PathType Leaf)){throw '安装包中的便携 Node 文件不完整，请重新完整解压新版安装包。'}
   if((Get-FileHash -LiteralPath $bundled -Algorithm SHA256).Hash -ne $exeHash){throw '安装包内置 Node 的 SHA256 校验失败，未运行该文件。请重新下载并完整解压新版安装包。'}
   $v=& $bundled --version
   if($LASTEXITCODE -ne 0 -or $v -ne $version){throw '内置 Node 无法正常运行，请检查 Windows 架构及安全软件是否阻拦。'}
   Write-Host "使用安装包内置的官方 Node $version ($arch)，SHA256 校验通过，无需联网下载 Node。"
   return $bundled
 }
 $nodeCache=$null
 if($env:LOCALAPPDATA){$nodeCache=Join-Path $env:LOCALAPPDATA ('GanlinCultivationPlanner\dependency-cache\node-'+$version+'\'+$arch+'\node.exe')}
 if($nodeCache -and (Test-Path -LiteralPath $nodeCache -PathType Leaf)){try{if((Get-FileHash -LiteralPath $nodeCache -Algorithm SHA256).Hash -eq $exeHash -and (& $nodeCache --version) -eq $version){Write-Host '使用已校验 Node 本地缓存。';return $nodeCache}}catch{Write-Host 'Node 缓存不可用，继续查找。'}}
 if(!$UsePortableNode){
   $paths=@()
   $n=Get-Command node.exe -ErrorAction SilentlyContinue
   if($n){$paths+=@($n.Source)}
   $paths+=@(Join-Path $HOME 'Tools\node\node.exe')
   foreach($base in @($env:ProgramFiles,[Environment]::GetEnvironmentVariable('ProgramFiles(x86)'),$env:LOCALAPPDATA)){
    if($base){$paths+=@(Join-Path $base 'nodejs\node.exe');$paths+=@(Join-Path $base 'Programs\nodejs\node.exe')}
   }
   foreach($n in $paths|Select-Object -Unique){
    if(!(Test-Path -LiteralPath $n -PathType Leaf)){continue}
    try{$v=& $n --version;if($LASTEXITCODE -eq 0 -and ($v -match '^v(\d+)\.') -and [int]$Matches[1] -ge 22){Write-Host "使用已安装 Node $v";return $n}}catch{Write-Host "已有 Node 不可用：$($_.Exception.Message)"}
   }
 }
 # Source-only checkout fallback; pinned release checksums from the official Node release page.
 Write-Host '源码目录未包含便携 Node，尝试下载固定官方版本，若失败请使用完整发行安装包。'
 $zipName='node-'+$version+'-'+$arch+'.zip';$zip=Join-Path $scratch $zipName
 $urls=@(('https://registry.npmmirror.com/-/binary/node/'+$version+'/'+$zipName),('https://nodejs.org/dist/'+$version+'/'+$zipName),('https://r2.nodejs.org/dist/'+$version+'/'+$zipName))
 $valid=$false
 foreach($url in $urls){
  try{
   Write-Host "从 $url 尝试获取 Node，按固定官方 SHA256 进行校验。"
   $curl=Get-Command curl.exe -ErrorAction SilentlyContinue
   if($curl){
    $proc=Start-Process -FilePath $curl.Source -ArgumentList @('--fail','--location','--silent','--show-error','--connect-timeout','30','--max-time','900','--speed-time','120','--speed-limit','1','--output',('"' + $zip + '"'),('"' + $url + '"')) -WindowStyle Hidden -Wait -PassThru -RedirectStandardError (Join-Path $scratch 'node-download-error.txt')
    if($proc.ExitCode -ne 0){$detail=Get-Content -LiteralPath (Join-Path $scratch 'node-download-error.txt') -Raw -ErrorAction SilentlyContinue;throw "curl exit $($proc.ExitCode): $detail"}
   }else{Invoke-WebRequest -UseBasicParsing -TimeoutSec 900 -Uri $url -OutFile $zip}
   if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $zipHash){throw 'ZIP SHA256 校验不匹配'}
   $valid=$true;break
  }catch{Write-Host "此下载源失败：$($_.Exception.Message)"}
 }
 if(!$valid){throw '源码目录无法获取校验通过的 Node。请下载完整的甘霖发行安装包（内置 Node），或安装 nodejs.org 官方 Node 22+ 后重试。'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $archive=[IO.Compression.ZipFile]::OpenRead($zip)
 $dest=Join-Path $scratch 'node.exe'
 try{
  $entry=$archive.GetEntry('node-'+$version+'-'+$arch+'/node.exe')
  if(!$entry){throw 'Node 解压文件名不匹配'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$dest,$false)
  $licenseEntry=$archive.GetEntry('node-'+$version+'-'+$arch+'/LICENSE')
  if(!$licenseEntry){throw '官方 Node ZIP 缺少许可证'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($licenseEntry,(Join-Path $scratch 'LICENSE'),$false)
 }finally{$archive.Dispose()}
 if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $exeHash){throw 'Node exe 校验失败；未执行下载文件。'}
 if($nodeCache){try{New-Item -ItemType Directory -Path (Split-Path $nodeCache -Parent) -Force|Out-Null;$tmp=$nodeCache+'.partial-'+[guid]::NewGuid().ToString('N');Copy-Item -LiteralPath $dest -Destination $tmp;if((Get-FileHash -LiteralPath $tmp).Hash -eq $exeHash){Move-Item -LiteralPath $tmp -Destination $nodeCache -Force;Copy-Item -LiteralPath (Join-Path $scratch 'LICENSE') -Destination (Join-Path (Split-Path $nodeCache -Parent) 'LICENSE') -Force;return $nodeCache}}catch{Write-Host 'Node 缓存写入失败，本次不受影响。'}}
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
$sources+=@(Join-Path $here 'dependencies\offline\背包材料统计')
foreach($repo in @('bettergi-scripts-list','bettergi-scripts-list-git')){$sources+=@(Join-Path $BGIRoot ('Repos\'+$repo+'\repo\js\背包材料统计'))}
$built=$false
foreach($s in $sources|Select-Object -Unique){if(!(Test-Path -LiteralPath (Join-Path $s 'manifest.json'))){continue}
 Write-Host '检查已有原脚本（不会覆盖）：' $s
 $code=Invoke-InstallerNode $node @((Join-Path $src 'tools\sync-local.mjs'),((Resolve-Path -LiteralPath $s).Path))
 if($code -eq 0){$built=$true;break}
 Write-Host '该版本未通过核验，尝试其他来源。'
}
if(!$built){
 Write-Host '未找到兼容本地版本，从官方脚本仓库获取已验证 2.77 文件至临时目录。原插件不降级、不覆盖。'
 $dep=Join-Path $work 'official-dependency'
 $code=Invoke-InstallerNode $node (@((Join-Path $src 'tools\download-legacy.mjs'),$dep,(Join-Path $here 'dependencies\offline')) + @($sources|Where-Object {$_}))
 if($code -ne 0){throw '官方仓库下载失败；请检查网络或在 BGI 订阅背包材料统计 2.77 后重试。未安装增强版。'}
 $code=Invoke-InstallerNode $node @((Join-Path $src 'tools\sync-local.mjs'),$dep)
 if($code -ne 0){throw '官方依赖兼容检查失败；未安装增强版。'}
}
Write-Host '步骤 2/4：检查路线和兼容组件。' -ForegroundColor Cyan
if(!$LocalDanicaDependency){$offlineBoss=Join-Path $here 'dependencies\offline\批量讨伐角色养成材料BOSS';if(Test-Path -LiteralPath $offlineBoss -PathType Container){$LocalDanicaDependency=$offlineBoss}}
& (Join-Path $here 'Get-DanicaDependency.ps1') -SourceRoot $src -BGIRoot $BGIRoot -LocalDependency $LocalDanicaDependency
$code=Invoke-InstallerNode $node @((Join-Path $src 'tools\route-index.mjs'),$BGIRoot,$src)
if($code -ne 0){throw '无法生成本地路线索引，请更新官方仓库或检查索引格式'}
Write-Host '步骤 3/4：组装并校验甘霖插件。' -ForegroundColor Cyan
$runtime=Join-Path $work 'runtime'
$code=Invoke-InstallerNode $node @((Join-Path $src 'tools\build-production.mjs'),$runtime)
 if($code -ne 0){throw '构建失败'}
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
if($code -ne 0){throw '组装失败'}
$code=Invoke-InstallerNode $node @('--check',(Join-Path $runtime 'main.js'));if($code -ne 0){throw '入口语法检查失败'}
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
 $code=Invoke-InstallerNode $node @((Join-Path $src 'tools\restore-views.mjs'),$runtime)
 if($code -ne 0){throw '未能核验旧长期计划，保留原目录'}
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
