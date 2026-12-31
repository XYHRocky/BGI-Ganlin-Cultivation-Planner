[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Fixture,[Parameter(Mandatory=$true)][string]$PackageFile,[string]$SdkDir)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$Fixture=(Resolve-Path $Fixture).Path
if((Split-Path $Fixture -Leaf) -ne 'fixture' -or !(Test-Path "$Fixture\.isolated-qa") -or ((Get-Item $Fixture).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'synthetic fixture only'}
$qa=Split-Path $Fixture
$pkg=(Resolve-Path "$PSScriptRoot\..\..").Path
$id='GenshinCultivationPlanner-Community'
$root=Join-Path $qa ('web-'+[guid]::NewGuid().ToString('N'))
$plugin="$root\User\JsScript\$id"
$parent="$root\User\BGICommunityBackups"
foreach($p in $parent,$plugin,"$plugin\record","$root\User\ScriptGroup"){[void][IO.Directory]::CreateDirectory($p)}
[IO.File]::WriteAllText("$root\BetterGI.exe",'fixture')
foreach($p in 'settings','desktop','settings.json','manifest.json'){Copy-Item -LiteralPath "$Fixture\User\JsScript\$id\$p" -Destination $plugin -Recurse}
$group="$root\User\ScriptGroup\角色一键养成增强版.json"
[IO.File]::WriteAllText($group,(@{name='角色一键养成增强版';projects=@(@{name=$id;folderName=$id;type='Javascript';status='Enabled';runNum=1;jsScriptSettingsObject=@{executionConfirmed=$false;keep='fixture'}})}|ConvertTo-Json -Depth 9))
if($SdkDir){Copy-Item -LiteralPath $SdkDir -Destination $parent -Recurse}
& "$pkg\Get-DesktopSDK.ps1" -Parent $parent -PackageFile $PackageFile
$env:WEBVIEW2_USER_DATA_FOLDER="$root\qa-profile"
$sdk="$parent\DesktopSDK-1.0.2903.40"
$env:PATH="$sdk;$env:PATH"
$core="$sdk\Microsoft.Web.WebView2.Core.dll"
$forms="$sdk\Microsoft.Web.WebView2.WinForms.dll"
[void][Reflection.Assembly]::LoadFrom($core)
[void][Reflection.Assembly]::LoadFrom($forms)
$ref=@('System.dll','System.Web.Extensions.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll',$core,$forms)
Add-Type -Path @("$plugin\desktop\GroupSettings.cs","$plugin\desktop\CultivationForm.cs") -ReferencedAssemblies $ref
[System.Windows.Forms.Application]::EnableVisualStyles()
function Pump([int]$ms){$s=[Diagnostics.Stopwatch]::StartNew();do{[System.Windows.Forms.Application]::DoEvents();[Threading.Thread]::Sleep(12)}while($s.ElapsedMilliseconds -lt $ms)}
function WaitResult($task){$s=[Diagnostics.Stopwatch]::StartNew();while(!$task.IsCompleted -and $s.ElapsedMilliseconds -lt 7000){Pump 15};if(!$task.IsCompleted){throw 'WebView2 timeout'};if($task.IsFaulted){throw $task.Exception};return $task.Result}
function ExecutePage($js){WaitResult ($wv.CoreWebView2.ExecuteScriptAsync($js))}
function Picture([string]$name){
 Pump 390
 $stream=[IO.File]::Open("$qa\host-$name.png",[IO.FileMode]::Create)
 try{[void](WaitResult ($wv.CoreWebView2.CapturePreviewAsync([Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat]::Png,$stream)))}finally{$stream.Dispose()}
}
function Need([string]$js,[string]$msg){$s=[Diagnostics.Stopwatch]::StartNew();do{Pump 100;if((ExecutePage $js) -eq 'true'){Write-Host "PASS $msg";return}}while($s.ElapsedMilliseconds -lt 8000);throw ($msg+':'+(ExecutePage "document.body.innerText.slice(-240)"))}
$win=[CultivationForm]::new($root)
try{
 $win.ShowInTaskbar=$false;$win.StartPosition='Manual';$win.Location=New-Object System.Drawing.Point(-6000,-6000)
 $win.Show();$wv=$win.Controls[0]
 $s=[Diagnostics.Stopwatch]::StartNew()
 while(!$wv.CoreWebView2 -and $s.ElapsedMilliseconds -lt 14500){Pump 60}
 if(!$wv.CoreWebView2){throw 'WebView2 unavailable'}
 Need "!!document.querySelector('#save:enabled')" 'production WebView2 ready'
 Need "document.querySelector('.brand img').naturalWidth>0" 'authorized icon loaded'
 Need "!document.querySelector('#ganlinCondensed').disabled&&!document.querySelector('#ganlinCondensed').checked" 'condensed default off and available'
 Need "!document.querySelector('#ganlinFragile').checked&&!document.querySelector('#ganlinFragileLimit')" 'fragile default off, limit hidden'
 [void](ExecutePage "document.querySelector('#ganlinFragile').scrollIntoView({block:'center'})")
 Pump 250
 [void](ExecutePage "document.querySelector('#ganlinFragile').click()")
 Need "document.querySelector('#ganlinFragile').checked&&!!document.querySelector('#ganlinFragileLimit')" 'fragile limit visible only if enabled'
 [void](ExecutePage "const f=document.querySelector('#ganlinFragileLimit');f.value='2';f.dispatchEvent(new Event('input'));scrollTo(0,document.body.scrollHeight)")
 Picture 'fragile'
 [void](ExecutePage "if(document.documentElement.dataset.theme!=='light')document.querySelector('#theme').click()")
 Picture 'light'
 [void](ExecutePage "document.querySelector('#add').click()")
 Need "!!document.querySelector('dialog[open]')" 'selector opens'
 Picture 'picker'
 [void](ExecutePage "for(const name of ['北斗','欧洛伦']) document.querySelector('.picklist [aria-label='+name+']').click();document.querySelector('#ok').click()")
 Need "document.querySelectorAll('.hero').length===2" 'two selected'
 [void](ExecutePage "document.querySelector('#theme').click();scrollTo(0,0)")
 Picture 'dark'
 [void](ExecutePage "document.querySelector('#ganlinCondensed').click();const node=document.querySelector('#budget');node.value=0;node.dispatchEvent(new Event('input'));document.querySelector('#save').click()")
 Need "document.querySelector('#msg').innerText.includes('已保存')" 'saved with real C# handler'
 $state=(Get-Content $group -Raw -Encoding utf8|ConvertFrom-Json).projects[0].jsScriptSettingsObject
 if(($state.ganlinDrafts|ConvertFrom-Json).resinModel -ne 'separate-v1' -or !$state.ganlinCondensed -or !$state.ganlinFragile -or $state.ganlinFragileLimit -ne '2' -or $state.executionConfirmed -or $state.keep -ne 'fixture' -or ($state.planJson|ConvertFrom-Json).budget -ne 0){throw 'store mismatch'}
 $wv.CoreWebView2.Reload();Pump 500
 Need "document.querySelectorAll('.hero').length===2&&document.querySelector('#budget').value==='0'&&document.querySelector('#ganlinCondensed').checked&&document.querySelector('#ganlinFragile').checked&&document.querySelector('#ganlinFragileLimit').value==='2'" 'reload preserved drafts and zero budget and fragile cap'
 $win.ClientSize=New-Object System.Drawing.Size(480,360)
 [void](ExecutePage "document.querySelector('[data-mode=material]').click();document.querySelector('#addMaterial').click()")
 Need "!document.querySelector('#ganlinFragile').checked" 'different mode not implicitly authorized'
 Picture 'compact'
 Need "document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#ok').getBoundingClientRect().bottom<=innerHeight" 'compact confirmation visible'
 [void](ExecutePage "for(const name of ['摩拉','大英雄的经验']) document.querySelector('.picklist [aria-label='+name+']').click();document.querySelector('#ok').click()")
 Need "document.querySelector('#materialInventoryTargets').value.includes('摩拉=1000000')&&document.querySelector('#materialInventoryTargets').value.includes('大英雄的经验=100')&&!!document.querySelector('#ganlinLeyLineCountry')" 'leyline inventory targets and region available'
 Need "document.querySelectorAll('#ganlinLeyLineCountry').length===1&&document.querySelector('#ganlinLeyLineCountry').closest('section')===document.querySelector('#addMaterial').closest('section')" 'region directly on material target card'
 [void](ExecutePage "const c=document.querySelector('#ganlinLeyLineCountry');c.value='纳塔';c.dispatchEvent(new Event('change'))")
 Need "document.querySelector('#ganlinLeyLineCountry').value==='纳塔'" 'selection updates immediately'
 [void](ExecutePage "document.querySelector('#addMaterial').click()")
 [void](ExecutePage "document.querySelector('#back').click();document.querySelector('#close').click();document.querySelector('#ok').click()")
 Pump 900
 if(!$win.IsDisposed){throw 'window close not confirmed'}
 Write-Host 'PASS production close, no launch or external task'
}finally{$win.Dispose()}
