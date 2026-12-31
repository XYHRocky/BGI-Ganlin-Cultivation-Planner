[CmdletBinding()]
param([string]$BGIRoot,[switch]$Remove,[string]$FixtureDesktop)
$ErrorActionPreference='Stop'
if(!$BGIRoot){
 $roots=@("$HOME\Desktop\原神\BetterGI","$HOME\Desktop\BetterGI","$HOME\Downloads\BetterGI","$env:LOCALAPPDATA\Programs\BetterGI")
 $options=@($roots|Where-Object{Test-Path -LiteralPath "$_\User\JsScript\GenshinCultivationPlanner-Community\desktop\Open.ps1"})
 if($options.Count -eq 1){$BGIRoot=$options[0]}else{
  Add-Type -AssemblyName System.Windows.Forms
  $dialog=New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description='选择已安装增强版的 BetterGI 根目录'
  if($dialog.ShowDialog() -ne 'OK'){throw '已取消，无更改'}
  $BGIRoot=$dialog.SelectedPath
 }
}
$root=(Resolve-Path -LiteralPath $BGIRoot).Path
if(!(Test-Path -LiteralPath "$root\BetterGI.exe" -PathType Leaf)){throw '未找到 BGI 主程序'}
if($FixtureDesktop){
 $desk=(Resolve-Path -LiteralPath $FixtureDesktop).Path
 if($desk -ne (Join-Path $root 'FixtureDesktop')){throw '测试桌面只能在隔离目录'}
}else{$desk=[Environment]::GetFolderPath('DesktopDirectory')}
$link=Join-Path $desk '甘霖养成规划助手.lnk'
$open=Join-Path $root 'User\JsScript\GenshinCultivationPlanner-Community\desktop\Open.ps1'
$dir=Join-Path $root 'User\BGICommunityBackups'
$receipt=Join-Path $dir 'GanlinLink-v4.json'
$exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$argsText='-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$open+'"'
$desc='BGI GenshinCultivationPlanner Community v1 Settings'
function Test-OwnedShortcut {
 if(!(Test-Path -LiteralPath $receipt -PathType Leaf) -or !(Test-Path -LiteralPath $link -PathType Leaf)){return $false}
 if((Get-Item -LiteralPath $link -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){return $false}
 $r=Get-Content -LiteralPath $receipt -Raw -Encoding UTF8|ConvertFrom-Json
 if($r.Link -ne $link -or $r.Hash -ne (Get-FileHash -LiteralPath $link).Hash){return $false}
 $existing=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
 return $existing.TargetPath -eq $exe -and $existing.Arguments -eq $argsText -and $existing.Description -eq $desc
}
if($Remove){
 if(Test-OwnedShortcut){
   Remove-Item -LiteralPath $link
   Remove-Item -LiteralPath $receipt
   Write-Host '已移除本项目的配置快捷方式。保留配置和备份。'
 }else{Write-Host '未发现归属一致的快捷方式。未删除任何已有入口。'}
 return
}
if(!(Test-Path -LiteralPath $open -PathType Leaf)){throw '请先安装 R4 完整包。'}
if(!(Test-Path -LiteralPath "$root\User\ScriptGroup\角色一键养成增强版.json" -PathType Leaf)){throw '缺少默认主组。请先用 BGI 右键编辑对应组。'}
if(Test-Path -LiteralPath $link){
 if(Test-OwnedShortcut){& "$PSScriptRoot\Get-DesktopSDK.ps1" -Parent $dir;Write-Host '本项目的配置入口已存在，组件已校验。';return}
 throw '桌面已有同名入口，保留原文件，未覆盖。'
}
if(Test-Path -LiteralPath $receipt){throw '已有入口记录，请先确认旧入口归属。'}
if(![Environment]::Is64BitProcess){throw '请使用 64 位 PowerShell'}
New-Item -ItemType Directory -Path $dir -Force|Out-Null
& "$PSScriptRoot\Get-DesktopSDK.ps1" -Parent $dir
$tmp=Join-Path $desk ('BGI-Settings-'+[guid]::NewGuid().ToString('N')+'.lnk')
$s=(New-Object -ComObject WScript.Shell).CreateShortcut($tmp)
$s.TargetPath=$exe
$s.Arguments=$argsText
$s.Description=$desc
$s.WorkingDirectory=Split-Path $open -Parent
$s.IconLocation=(Join-Path (Split-Path $open) "ganlin.ico")+",0"
$s.Save()
$bytes=[Text.UTF8Encoding]::new($false).GetBytes((@{Link=$link;Hash=(Get-FileHash -LiteralPath $tmp).Hash}|ConvertTo-Json))
try{
 $stream=[IO.File]::Open($receipt,[IO.FileMode]::CreateNew)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 try{[IO.File]::Move($tmp,$link)}catch{Remove-Item -LiteralPath $receipt;throw}
}finally{if(Test-Path -LiteralPath $tmp){Remove-Item -LiteralPath $tmp}}
Write-Host '已建立「甘霖养成规划助手」。退出 BGI 后双击使用。'
