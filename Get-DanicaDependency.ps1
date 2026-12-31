param([Parameter(Mandatory=$true)][string]$SourceRoot,[string]$BGIRoot,[string]$LocalDependency)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
function Get-BlobHash([byte[]]$bytes) {
 $prefix=[Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)`0")
 $m=[IO.MemoryStream]::new();$m.Write($prefix,0,$prefix.Length);$m.Write($bytes,0,$bytes.Length)
 $sha=[Security.Cryptography.SHA1]::Create()
 try{return ([BitConverter]::ToString($sha.ComputeHash($m.ToArray())).Replace('-','').ToLowerInvariant())}finally{$sha.Dispose();$m.Dispose()}
}
$map=[ordered]@{'src/auto-fight.js'='0c8f6494e4ac70cac2b58e54ad2f110db83f967c';'src/boss-pathing.js'='72841d17136367d05edcd40549764f827d3faa0d';'src/reward.js'='df0b51ad7afe9cc4dcb7510a78ec08080ce1b5ea';'src/utils.js'='5734220a7abd8f47a20bdc894f6d4ca36fdc1b06';'assets/Pathing/嵌合海盘兽前往.json'='870de4a6b396e4740589a5f2d44763a574370311';'assets/RecognitionObject/box.png'='521895c43c191135dbfba35c3e03ec5709755e40';'assets/RecognitionObject/mainUi.png'='ac549cdd2d16e6ac31ab7de3b02561a36908d8ae'}
$roots=@();if($LocalDependency){$roots+=@(Resolve-Path -LiteralPath $LocalDependency | Select-Object -ExpandProperty Path)}
if($BGIRoot){$roots+=@(Join-Path $BGIRoot 'User\JsScript\批量讨伐角色养成材料BOSS');foreach($repo in @('bettergi-scripts-list','bettergi-scripts-list-git')){$roots+=@(Join-Path $BGIRoot ('Repos\'+$repo+'\repo\js\批量讨伐角色养成材料BOSS'))}}
$cache=$null
 if($env:LOCALAPPDATA){$cache=Join-Path $env:LOCALAPPDATA 'GanlinCultivationPlanner\dependency-cache\danica'}
 $target=Join-Path $SourceRoot 'community-danica'
foreach($key in $map.Keys){
 $bytes=$null
 foreach($r in $roots){$local=Join-Path $r $key;if(Test-Path -LiteralPath $local -PathType Leaf){$candidate=[IO.File]::ReadAllBytes($local);if((Get-BlobHash $candidate) -eq $map[$key]){$bytes=$candidate;break}}}
 if($null -eq $bytes){
  if($cache){try{$cp=Join-Path $cache $map[$key];if(Test-Path -LiteralPath $cp -PathType Leaf){$candidate=[IO.File]::ReadAllBytes($cp);if((Get-BlobHash $candidate) -eq $map[$key]){$bytes=$candidate}}}catch{}}
  if($null -eq $bytes){
   $uri='https://api.github.com/repos/babalae/bettergi-scripts-list/git/blobs/'+$map[$key]
   $last=$null
   for($attempt=1;$attempt -le 3;$attempt++){
    try{$resp=Invoke-RestMethod -Uri $uri -Headers @{'User-Agent'='BGI-Community-Danica-Dependency'} -TimeoutSec 120;$candidate=[Convert]::FromBase64String($resp.content);if((Get-BlobHash $candidate) -ne $map[$key]){throw '固定文件哈希不符'};$bytes=$candidate;break}
    catch{$last=$_.Exception.Message;Write-Host "首领依赖 $key 下载或验证失败 $attempt/3：$last";if($attempt -lt 3){Start-Sleep -Seconds 2}}
   }
   if($null -eq $bytes){throw "社区首领依赖无法获取：$key。请在 BGI 仓库订阅相应脚本后重试。$last"}
   if($cache){try{New-Item -ItemType Directory -Path $cache -Force|Out-Null;$tmp=(Join-Path $cache ($map[$key]+'.partial-'+[guid]::NewGuid().ToString('N')));[IO.File]::WriteAllBytes($tmp,$bytes);Move-Item -LiteralPath $tmp -Destination (Join-Path $cache $map[$key]) -Force}catch{Write-Host '首领缓存写入失败，本次不受影响。'}}
  }
 }
 if((Get-BlobHash $bytes) -ne $map[$key]){throw "社区首领依赖校验失败：$key。未安装。"}
 $file=Join-Path $target $key;New-Item -ItemType Directory -Path (Split-Path $file) -Force|Out-Null
 if($key.EndsWith('.js')){$text=[Text.Encoding]::UTF8.GetString($bytes).Replace('assets/Pathing/','community-danica/assets/Pathing/').Replace('assets/RecognitionObject/','community-danica/assets/RecognitionObject/');[IO.File]::WriteAllText($file,$text,[Text.UTF8Encoding]::new($false))}
 else{[IO.File]::WriteAllBytes($file,$bytes)}
 Write-Host "达妮卡首领依赖已校验：$key"
}
