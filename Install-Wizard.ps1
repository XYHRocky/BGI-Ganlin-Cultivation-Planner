[CmdletBinding()]
param([switch]$FunctionsOnly)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$here=$PSScriptRoot
$title='甘霖养成规划助手'
$pluginName='GenshinCultivationPlanner-Community'
function Test-BGIRoot([string]$p) {
 if(!$p){return $false}
 try{return (Test-Path -LiteralPath (Join-Path $p 'BetterGI.exe') -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path $p 'User\JsScript') -PathType Container)}catch{return $false}
}
function Get-BGIProcesses { @(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue) }
function Get-BGIRootCandidates {
 $options=@($here,(Split-Path $here -Parent),"$HOME\Desktop\BetterGI","$HOME\Desktop\原神\BetterGI","$HOME\Downloads\BetterGI","$env:ProgramFiles\BetterGI","$env:LOCALAPPDATA\Programs\BetterGI")
 foreach($proc in @(Get-BGIProcesses)){try{if($proc.Path){$options+=Split-Path -LiteralPath $proc.Path}}catch{}}
 foreach($disk in Get-PSDrive -PSProvider FileSystem){$options+=@((Join-Path $disk.Root 'BetterGI'),(Join-Path $disk.Root 'Games\BetterGI'),(Join-Path $disk.Root '原神\BetterGI'))}
 $desktop=[Environment]::GetFolderPath('DesktopDirectory')
 foreach($dir in @("$HOME\Desktop","$HOME\Downloads",$desktop)|Select-Object -Unique){
  if($dir -and (Test-Path -LiteralPath $dir)){$options+=@(Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue|ForEach-Object {$_.FullName;Join-Path $_.FullName 'BetterGI'})}
 }
 # Resolve a real BetterGI.exe shortcut, including custom folders and redirected Windows desktop.
 try{
  $shell=New-Object -ComObject WScript.Shell
  $links=@()
  if($desktop -and (Test-Path -LiteralPath $desktop)){$links+=@(Get-ChildItem -LiteralPath $desktop -File -Filter '*.lnk' -ErrorAction SilentlyContinue)}
  foreach($menu in @([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('CommonPrograms'))){
   if($menu -and (Test-Path -LiteralPath $menu)){$links+=@(Get-ChildItem -LiteralPath $menu -File -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue)}
  }
  foreach($link in $links|Where-Object {$_.BaseName -match 'BetterGI|BetterGenshin|BGI|更好的原神'}){
   $target=$shell.CreateShortcut($link.FullName).TargetPath
   if($target -and (Split-Path $target -Leaf) -eq 'BetterGI.exe'){$options+=Split-Path -LiteralPath $target}
  }
 }catch{}
 @($options|Where-Object {Test-BGIRoot $_}|ForEach-Object {(Resolve-Path -LiteralPath $_).Path}|Sort-Object -Unique)
}
function Test-MainGroup([string]$root) {
 try{
  $g=Get-Content -LiteralPath (Join-Path $root 'User\ScriptGroup\角色一键养成增强版.json') -Raw -Encoding UTF8 -ErrorAction Stop|ConvertFrom-Json
  return $g.name -eq '角色一键养成增强版' -and @($g.projects|Where-Object {$_.folderName -eq $pluginName}).Count -eq 1
 }catch{return $false}
}
function Test-Installed([string]$root) {
 try{
  $dir=Join-Path $root "User\JsScript\$pluginName"
  $m=Get-Content -LiteralPath (Join-Path $dir 'manifest.json') -Raw -Encoding UTF8 -ErrorAction Stop|ConvertFrom-Json
  return $m.name -eq $title -and $m.version -eq '1.0.0' -and (Test-Path -LiteralPath (Join-Path $dir 'main.js') -PathType Leaf)
 }catch{return $false}
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
function Msg([string]$body,[string]$buttons='OK',[string]$icon='Information'){
 [System.Windows.Forms.MessageBox]::Show($body,$title,[System.Windows.Forms.MessageBoxButtons]$buttons,[System.Windows.Forms.MessageBoxIcon]$icon)
}
function Choose-Root([string]$initial) {
 $dlg=New-Object System.Windows.Forms.FolderBrowserDialog
 $dlg.Description='选择 BetterGI.exe 所在文件夹（不要选 User 或 JsScript 子目录）'
 $dlg.ShowNewFolderButton=$false
 if($initial -and (Test-Path -LiteralPath $initial -PathType Container)){$dlg.SelectedPath=$initial}
 try{
  while($true){
   if($dlg.ShowDialog() -ne 'OK'){return $null}
   if(Test-BGIRoot $dlg.SelectedPath){return (Resolve-Path -LiteralPath $dlg.SelectedPath).Path}
   if(Test-Path -LiteralPath (Join-Path $dlg.SelectedPath 'BetterGI.exe') -PathType Leaf){[void](Msg '找到 BetterGI.exe，但还没有初始化脚本目录。请先打开 BetterGI 一次，再退出并重新选择。' 'OK' 'Warning')}
   else{[void](Msg '目录不正确，请选择 BetterGI.exe 所在的文件夹。' 'OK' 'Warning')}
  }
 }finally{$dlg.Dispose()}
}
function Show-Setup([string[]]$candidates) {
 $form=New-Object System.Windows.Forms.Form
 $form.Text="$title | 一键安装"
 $form.StartPosition='CenterScreen';$form.FormBorderStyle='FixedDialog';$form.MaximizeBox=$false;$form.MinimizeBox=$false
 $form.ClientSize=New-Object System.Drawing.Size(620,266)
 $form.AutoScaleMode='Dpi';$form.Font=New-Object System.Drawing.Font('Microsoft YaHei UI',10)
 $form.BackColor=[Drawing.Color]::FromArgb(248,250,253)
 $iconPath=Join-Path $here 'source\desktop\ganlin.ico'
 if(Test-Path -LiteralPath $iconPath){try{$form.Icon=New-Object Drawing.Icon($iconPath)}catch{}}
 $h=New-Object Windows.Forms.Label
 $h.Location=New-Object Drawing.Point(24,20);$h.Size=New-Object Drawing.Size(570,38);$h.Font=New-Object Drawing.Font('Microsoft YaHei UI',17,[Drawing.FontStyle]::Bold);$h.Text='请选择要安装到的 BetterGI'
 $hint=New-Object Windows.Forms.Label
 $hint.Location=New-Object Drawing.Point(25,65);$hint.Size=New-Object Drawing.Size(565,54)
 $hint.Text="检测到多个 BetterGI 安装位置。"+[Environment]::NewLine+"选好一个后即可自动安装并打开甘霖。 "
 $label=New-Object Windows.Forms.Label
 $label.Location=New-Object Drawing.Point(25,126);$label.Size=New-Object Drawing.Size(565,25);$label.Text='BetterGI 安装位置'
 $box=New-Object Windows.Forms.ComboBox
 $box.Location=New-Object Drawing.Point(25,153);$box.Size=New-Object Drawing.Size(465,30);$box.DropDownStyle='DropDownList'
 foreach($candidate in $candidates){[void]$box.Items.Add($candidate)}
 if($candidates.Count -eq 1){$box.SelectedIndex=0}
 $choose=New-Object Windows.Forms.Button
 $choose.Location=New-Object Drawing.Point(500,150);$choose.Size=New-Object Drawing.Size(94,32);$choose.Text='选择文件夹'
 $status=New-Object Windows.Forms.Label
 $status.Location=New-Object Drawing.Point(25,192);$status.Size=New-Object Drawing.Size(565,22)
 $status.ForeColor=[Drawing.Color]::FromArgb(75,105,135)
 $status.Text=if($box.Text){'已识别 BetterGI；请核对位置。'}elseif($candidates.Count -gt 1){'找到多个 BetterGI，请在下拉框中选一个。'}else{'没有自动找到，请点击选择文件夹。'}
 $install=New-Object Windows.Forms.Button
 $install.Location=New-Object Drawing.Point(373,224);$install.Size=New-Object Drawing.Size(106,32);$install.Text='开始安装';$install.Enabled=[bool]$box.Text
 $cancel=New-Object Windows.Forms.Button
 $cancel.Location=New-Object Drawing.Point(488,224);$cancel.Size=New-Object Drawing.Size(106,32);$cancel.Text='取消';$cancel.DialogResult='Cancel'
 $box.Add_SelectedIndexChanged({$install.Enabled=(Test-BGIRoot $box.Text);if($install.Enabled){$status.Text='已确认 BetterGI 安装位置。'}})
 $choose.Add_Click({$picked=Choose-Root $box.Text;if($picked){if(!$box.Items.Contains($picked)){[void]$box.Items.Add($picked)};$box.SelectedItem=$picked;$status.Text='已确认 BetterGI 安装位置。';$install.Enabled=$true}})
 $install.Add_Click({if(!(Test-BGIRoot $box.Text)){[void](Msg '请重新选择 BetterGI 安装位置。' 'OK' 'Warning');return};$form.DialogResult='OK';$form.Close()})
 $form.AcceptButton=$install;$form.CancelButton=$cancel
 $form.Controls.AddRange(@($h,$hint,$label,$box,$choose,$status,$install,$cancel))
 try{if($form.ShowDialog() -ne 'OK'){return $null};return $box.Text}finally{$form.Dispose()}
}
function Wait-BGIClosed {
 while(@(Get-BGIProcesses).Count){
  if((Msg 'BetterGI 仍在运行。请退出主窗口和系统托盘中的 BetterGI，再点击「重试」。不会自动关闭游戏。' 'RetryCancel' 'Warning') -ne 'Retry'){return $false}
 }
 return $true
}
function Open-Ganlin([string]$root) {
 if(!(Wait-BGIClosed)){return}
 $script=Join-Path $root "User\JsScript\$pluginName\desktop\Open.ps1"
 if(!(Test-Path -LiteralPath $script -PathType Leaf)){throw '配置入口不存在，请重新安装。'}
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 Start-Process -FilePath $exe -ArgumentList ('-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"') -WorkingDirectory (Split-Path -LiteralPath $script)
}
function Select-InstallRoot([string[]]$candidates) {
 $valid=@($candidates|Where-Object {Test-BGIRoot $_}|ForEach-Object {(Resolve-Path -LiteralPath $_).Path}|Sort-Object -Unique)
 if($valid.Count -eq 1){return $valid[0]}
 if($valid.Count -eq 0){return (Choose-Root '')}
 return (Show-Setup $valid)
}
function Invoke-InstallStep([ValidateSet('Install-Local.ps1','Desktop.ps1')][string]$name,[string]$root,[string]$label,[string]$logDir,[string]$FixtureDesktop) {
 # A separate STA runspace keeps the progress window responsive without spawning a hidden encoded shell.
 $scriptPath=Join-Path $here $name
 if($FixtureDesktop -and $name -ne 'Desktop.ps1'){throw '测试桌面仅适用于桌面入口'}
 $id=[guid]::NewGuid().ToString('N')
 $logFile=Join-Path $logDir ($name+'-'+$id+'.log')
 $rs=[System.Management.Automation.Runspaces.RunspaceFactory]::CreateRunspace()
 $rs.ApartmentState='STA';$rs.ThreadOptions='ReuseThread';$rs.Open()
 $ps=[PowerShell]::Create();$ps.Runspace=$rs
 [void]$ps.AddScript({
  param($scriptPath,$root,$fixture)
  $ErrorActionPreference='Stop'
  if($fixture){& $scriptPath -BGIRoot $root -FixtureDesktop $fixture}
  else{& $scriptPath -BGIRoot $root}
 }.ToString()).AddArgument($scriptPath).AddArgument($root).AddArgument($FixtureDesktop)
 $task=$ps.BeginInvoke()
 $form=New-Object Windows.Forms.Form
 $form.Text="$title | 正在安装";$form.StartPosition='CenterScreen';$form.FormBorderStyle='FixedDialog';$form.MaximizeBox=$false;$form.MinimizeBox=$true;$form.ControlBox=$false
 $form.ClientSize=New-Object Drawing.Size(550,166);$form.AutoScaleMode='Dpi';$form.Font=New-Object Drawing.Font('Microsoft YaHei UI',10)
 $form.BackColor=[Drawing.Color]::FromArgb(248,250,253)
 $iconPath=Join-Path $here 'source\desktop\ganlin.ico'
 if(Test-Path -LiteralPath $iconPath){try{$form.Icon=New-Object Drawing.Icon($iconPath)}catch{}}
 $heading=New-Object Windows.Forms.Label
 $heading.Location=New-Object Drawing.Point(24,19);$heading.Size=New-Object Drawing.Size(500,37);$heading.Font=New-Object Drawing.Font('Microsoft YaHei UI',17,[Drawing.FontStyle]::Bold);$heading.Text=$label
 $bar=New-Object Windows.Forms.ProgressBar
 $bar.Location=New-Object Drawing.Point(25,66);$bar.Size=New-Object Drawing.Size(500,18);$bar.Style='Marquee';$bar.MarqueeAnimationSpeed=35
 $body=New-Object Windows.Forms.Label
 $body.Location=New-Object Drawing.Point(25,99);$body.Size=New-Object Drawing.Size(500,49)
 $body.Text='请保持联网。网络较慢时下载可能需要较长时间，完成后自动打开甘霖。'
 $form.Controls.AddRange(@($heading,$bar,$body))
 $started=[DateTime]::UtcNow
 $timer=New-Object Windows.Forms.Timer;$timer.Interval=250
 $timer.Add_Tick({if($task.IsCompleted){$timer.Stop();$form.Close()}else{$secs=[int]([DateTime]::UtcNow-$started).TotalSeconds;$body.Text=('请保持联网。慢速下载可能需要较长时间。已等待 '+[Math]::Floor($secs/60)+' 分 '+($secs%60)+' 秒。')}})
 $form.Add_FormClosing({if(!$task.IsCompleted){$_.Cancel=$true}})
 $failure=$null;$output=@()
 try{
  if(!$task.IsCompleted){$timer.Start();[void]$form.ShowDialog()}
  try{$output=@($ps.EndInvoke($task))}catch{$failure=$_.Exception.GetBaseException().Message}
  # Terminating errors are caught above; handled dependency retries and optional warnings do not mean failure. The caller verifies installed files and main group.
  $lines=@($ps.Streams.Information|ForEach-Object {$_.MessageData.ToString()})+@($output|ForEach-Object {$_.ToString()})+@($ps.Streams.Warning|ForEach-Object {$_.Message})+@($ps.Streams.Error|ForEach-Object {$_.ToString()})
  try{[IO.File]::WriteAllLines($logFile,[string[]]$lines,[Text.UTF8Encoding]::new($false))}catch{}
  if($failure){throw $failure}
 }finally{$timer.Stop();$timer.Dispose();$form.Dispose();$ps.Dispose();$rs.Dispose()}

}
if($FunctionsOnly){return}
$log=$null;$mutex=$null;$locked=$false
$n=[Environment]::NewLine
try{
 $root=Select-InstallRoot @(Get-BGIRootCandidates)
 if(!$root){exit 2}
 if(!(Wait-BGIClosed)){exit 2}
 # A double-click is explicit install intent; only ambiguous targets and actual blockers prompt.
 $hash=[Security.Cryptography.SHA256]::Create()
 try{$key=[BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))).Replace('-','')}finally{$hash.Dispose()}
 $mutex=New-Object Threading.Mutex($false,('Local\GanlinInstall-'+$key))
 try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true}
 if(!$locked){[void](Msg '甘霖正在安装中，请等待现有安装完成。' 'OK' 'Information');exit 2}
 $log=Join-Path ([IO.Path]::GetTempPath()) ('GanlinInstall-'+[guid]::NewGuid().ToString('N'))
 New-Item -ItemType Directory -Path $log|Out-Null
 Invoke-InstallStep 'Install-Local.ps1' $root '正在自动安装甘霖' $log
 if(!(Test-Installed $root)){throw '安装结果未通过校验，请检查本地日志。'}
 if(!(Test-MainGroup $root)){
  [void](Msg ("插件已安装，但主配置组未能确认。未覆盖已有配置。请退出 BetterGI，运行「一键安装.cmd」重试；若仍失败，可在调度器手动添加甘霖脚本。"+$n+"安装日志：$log") 'OK' 'Warning')
  exit 1
 }
 while($true){
  try{
   Invoke-InstallStep 'Desktop.ps1' $root '正在创建桌面入口' $log
   break
  }catch{
   $why=$_.Exception.GetBaseException().Message
   if((Msg ("甘霖插件已安装成功，但桌面入口未完成。"+$n+"原因：$why"+$n+$n+'点击重试可重新准备桌面入口；点击取消保留已安装插件。可稍后运行可选桌面配置.cmd，或使用 BGI 调度器的角色一键养成增强版。'+$n+"安装日志：$log") 'RetryCancel' 'Warning') -ne 'Retry'){exit 0}
  }
 }
 # No completion confirmation: immediately launch the installed configuration, never the game.
 try{Open-Ganlin $root}catch{[void](Msg ('安装成功，但打开配置时发生错误：'+$_.Exception.GetBaseException().Message+$n+'请稍后双击桌面甘霖图标。') 'OK' 'Warning')}
 exit 0
}catch{
 $why=$_.Exception.GetBaseException().Message
 Write-Host "安装未完成：$why" -ForegroundColor Red
 [void](Msg ('安装未完成。'+$n+$n+$why+$n+$n+'请保留错误信息，检查网络及 BetterGI 版本后重新安装。'+$n+"安装日志：$log") 'OK' 'Error')
 exit 1
}finally{if($mutex){if($locked){try{$mutex.ReleaseMutex()}catch{}};$mutex.Dispose()}}
