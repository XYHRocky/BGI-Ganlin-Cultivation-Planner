function Get-VerifiedNuGetPackage([string]$Id,[string]$Version,[string]$Target,[string]$ExpectedHash,[long]$ExpectedSize=0){
 $name=$Id.ToLowerInvariant()
 $urls=@("https://mirrors.huaweicloud.com/artifactory/api/nuget/v3/nuget-remote/$name/$Version/$name.$Version.nupkg","https://api.nuget.org/v3-flatcontainer/$name/$Version/$name.$Version.nupkg","https://www.nuget.org/api/v2/package/$Id/$Version","https://globalcdn.nuget.org/packages/$name.$Version.nupkg")
 $errors=@()
 foreach($url in $urls){
  try{
   Write-Host "组件下载：$url"
   $timeout=if($ExpectedSize -gt 100MB){1800}else{900}
   Invoke-WebRequest -UseBasicParsing -TimeoutSec $timeout -Uri $url -OutFile $Target
   if($ExpectedSize -gt 0 -and (Get-Item -LiteralPath $Target).Length -ne $ExpectedSize){throw '文件长度不匹配'}
   if((Get-FileHash -LiteralPath $Target -Algorithm SHA512).Hash -ne $ExpectedHash){throw 'SHA512 不匹配'}
   return
  }catch{$errors+=@("$url : $($_.Exception.Message)");Write-Host "本源失败，切换备用源：$($_.Exception.Message)"}
 }
 throw ("组件 $Id $Version 的所有下载源失败。可从 NuGet 官方页面手动下载对应 nupkg 并放入 dependencies\offline，再重试。具体网址与错误请查看安装日志。")
}