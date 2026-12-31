function Get-VerifiedNuGetPackage([string]$Id,[string]$Version,[string]$Target,[string]$ExpectedHash,[long]$ExpectedSize=0){
 $name=$Id.ToLowerInvariant()
 function Check-Package([string]$file){
  if(!(Test-Path -LiteralPath $file -PathType Leaf)){return $false}
  if($ExpectedSize -gt 0 -and (Get-Item -LiteralPath $file).Length -ne $ExpectedSize){return $false}
  return ((Get-FileHash -LiteralPath $file -Algorithm SHA512).Hash -eq $ExpectedHash)
 }
 $cache=$null
 if($env:LOCALAPPDATA){$cache=Join-Path $env:LOCALAPPDATA ('GanlinCultivationPlanner\dependency-cache\nuget\'+$name+'.'+$Version+'.nupkg')}
 if($cache){try{if(Check-Package $cache){Copy-Item -LiteralPath $cache -Destination $Target -Force;if(Check-Package $Target){Write-Host '使用已校验组件缓存：' $name;return}}}catch{Write-Host '缓存不可用，尝试联网。'}}
 $urls=@("https://mirrors.huaweicloud.com/artifactory/api/nuget/v3/nuget-remote/$name/$Version/$name.$Version.nupkg","https://api.nuget.org/v3-flatcontainer/$name/$Version/$name.$Version.nupkg","https://www.nuget.org/api/v2/package/$Id/$Version","https://globalcdn.nuget.org/packages/$name.$Version.nupkg")
 $errors=@()
 foreach($url in $urls){
  try{
   Write-Host "组件下载：$url"
   $timeout=if($ExpectedSize -gt 100MB){1800}else{900}
   Invoke-WebRequest -UseBasicParsing -TimeoutSec $timeout -Uri $url -OutFile $Target
   if(!(Check-Package $Target)){throw '长度或 SHA512 不匹配'}
   if($cache){try{New-Item -ItemType Directory -Path (Split-Path $cache -Parent) -Force|Out-Null;$tmp=$cache+'.partial-'+[guid]::NewGuid().ToString('N');Copy-Item -LiteralPath $Target -Destination $tmp;if(Check-Package $tmp){Move-Item -LiteralPath $tmp -Destination $cache -Force}}catch{Write-Host '缓存写入失败，本次不受影响。'}}
   return
  }catch{$errors+=@("$url : $($_.Exception.Message)");Write-Host "本源失败，切换备用源：$($_.Exception.Message)"}
 }
 throw ("组件 $Id $Version 的所有下载源失败。可从 NuGet 官方页面手动下载对应 nupkg 并放入 dependencies\offline，再重试。具体网址与错误请查看安装日志。")
}
