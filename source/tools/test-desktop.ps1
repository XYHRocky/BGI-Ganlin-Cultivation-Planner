[CmdletBinding()]
param([Parameter(Mandatory)][string]$Fixture,[Parameter(Mandatory)][string]$PackageFile)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$pkg=(Resolve-Path -LiteralPath "$PSScriptRoot\..\..").Path
$plugin='GenshinCultivationPlanner-Community'
$name='角色一键养成增强版'
$Fixture=(Resolve-Path -LiteralPath $Fixture).Path
if((Split-Path $Fixture -Leaf) -ne 'fixture' -or !(Test-Path -LiteralPath "$Fixture\.isolated-qa")){throw 'require marked QA fixture'}
$root=Join-Path ([IO.Path]::GetTempPath()) ('desktop-qa-'+[guid]::NewGuid().ToString('N'))
$desk="$root\FixtureDesktop"
$sdkParent="$root\User\BGICommunityBackups"
$pluginDir="$root\User\JsScript\$plugin"
foreach($dir in $desk,$sdkParent,$pluginDir,"$pluginDir\record","$root\User\ScriptGroup"){[void][IO.Directory]::CreateDirectory($dir)}
[IO.File]::WriteAllText("$root\BetterGI.exe",'fixture')
foreach($p in 'settings','desktop','settings.json','manifest.json'){Copy-Item -LiteralPath "$Fixture\User\JsScript\$plugin\$p" -Destination $pluginDir -Recurse}
$file="$root\User\ScriptGroup\$name.json"
$group=Get-Content -LiteralPath "$Fixture\User\ScriptGroup\$name.json" -Raw -Encoding UTF8|ConvertFrom-Json
if($group.projects.Count -ne 1 -or $group.projects[0].jsScriptSettingsObject.executionConfirmed){throw 'require synthetic default group'}
$group.projects[0].jsScriptSettingsObject|Add-Member unknownProperty 'keep'
$group.projects[0].jsScriptSettingsObject|Add-Member -Force planKey '0123456789abcdef'
$group.projects[0].jsScriptSettingsObject|Add-Member -Force planRev '0'
$group.projects+=@([ordered]@{type='Other';name='unrelated';config=@{keep='intact'}})
[IO.File]::WriteAllText($file,($group|ConvertTo-Json -Depth 22))
function Check($value,$title){if(!$value){throw $title};Write-Host "PASS $title"}
function Reject([scriptblock]$Action,$pattern){
 try{& $Action}catch{if($_.Exception.GetBaseException().Message -match $pattern){Write-Host "PASS reject $pattern";return};throw}
 throw "expected rejection $pattern"
}
Reject {& "$pkg\Get-DesktopSDK.ps1" -Parent $sdkParent -PackageFile "$root\BetterGI.exe"} '校验失败'
& "$pkg\Get-DesktopSDK.ps1" -Parent $sdkParent -PackageFile $PackageFile
function Shortcut([switch]$Remove){& "$pkg\Desktop.ps1" -BGIRoot $root -FixtureDesktop $desk -Remove:$Remove}
$link="$desk\甘霖养成规划助手.lnk"
[IO.File]::WriteAllText($link,'foreign')
Reject {Shortcut} '同名入口'
Shortcut -Remove
Check ([IO.File]::ReadAllText($link) -eq 'foreign') 'foreign link retained'
[IO.File]::Delete($link)
Shortcut
$w=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
Check ($w.TargetPath.EndsWith('powershell.exe') -and $w.Arguments.EndsWith(('"'+"$pluginDir\desktop\Open.ps1"+'"')) -and $w.Arguments.Contains('-STA')) 'shortcut targets only bundled PowerShell settings host'
Shortcut
Shortcut -Remove
Check (!(Test-Path -LiteralPath $link)) 'only owned shortcut removed'
Shortcut
[IO.File]::AppendAllText($link,'foreign')
Shortcut -Remove
Check (Test-Path -LiteralPath $link) 'changed shortcut retained'
$src="$pluginDir\desktop"
$sdk="$sdkParent\DesktopSDK-1.0.2903.40"
$core="$sdk\Microsoft.Web.WebView2.Core.dll"
$forms="$sdk\Microsoft.Web.WebView2.WinForms.dll"
$refs=@('System.dll','System.Web.Extensions.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll',$core,$forms)
[void][Reflection.Assembly]::LoadFrom($core)
[void][Reflection.Assembly]::LoadFrom($forms)
Add-Type -Path @("$src\GroupSettings.cs","$src\CultivationForm.cs") -ReferencedAssemblies $refs
Check ([CultivationForm].Name -eq 'CultivationForm') 'WinForms WebView2 C# host compiles without window'
# Keep the product's production process check intact. Use a separate in-memory test type for process inventory.
$source=Get-Content "$src\GroupSettings.cs" -Raw -Encoding UTF8
function AddStoreFixture([string]$className,[string]$processName){
 $provider=New-Object Microsoft.CSharp.CSharpCodeProvider
 $parameters=New-Object System.CodeDom.Compiler.CompilerParameters
 $parameters.GenerateInMemory=$true
 $parameters.ReferencedAssemblies.AddRange([string[]]$refs)
 $code=$source.Replace('GroupSettings',$className).Replace('"BetterGI","BetterGenshinImpact"','"'+$processName+'"')
 $result=$provider.CompileAssemblyFromSource($parameters,[string[]]@($code))
 if($result.Errors.HasErrors){throw ($result.Errors|Out-String)}
 return $result.CompiledAssembly.GetType($className)
}
$busyType=AddStoreFixture 'TestBusyStore' 'powershell'
Reject {$busyType::new($root)} '退出 BGI'
if(Get-Process BetterGI,BetterGenshinImpact -ErrorAction SilentlyContinue){
 Reject {[GroupSettings]::new($root)} '退出 BGI'
 Write-Host 'Simulating idle process inventory only for synthetic temp group'
 $storeType=AddStoreFixture 'TestIdleStore' 'UnusedSyntheticProcess'
}else{$storeType=[GroupSettings]}
$a=$storeType::new($root)
$b=$storeType::new($root)
Check (($a.Read()|ConvertFrom-Json).unknownProperty -eq 'keep') 'read main group'
Check (!$a.Asset('../record/daily-plans.json') -and !$a.Asset('view-fedcba9876543210.json') -and $a.Asset('app.js').Length -gt 100) 'static asset allowlist'
$first=(Get-FileHash $file).Hash
$payload=@{planKey='0123456789abcdef';planRev='0';planJson='{"heroes":[{"name":"北斗","level":80,"talents":[6,9,9]}],"budget":0}';domainTeamName='模拟队';domainCombatStrategyName='模拟策略';unknownProperty='overwrite';dailyAction='常规运行'}
Reject {$a.Save('{}')} '配置格式'
[IO.File]::WriteAllText("$pluginDir\record\daily-plans.json.lock",'lock')
Reject {$a.Save(($payload|ConvertTo-Json))} 'AI 正在'
[IO.File]::Delete("$pluginDir\record\daily-plans.json.lock")
$a.Save(($payload|ConvertTo-Json))
Check ((Get-FileHash $a.LastBackup).Hash -eq $first) 'byte-exact backup'
Reject {$b.Save(($payload|ConvertTo-Json))} '已有变更'
$payload.domainTeamName='第二队'
$a.Save(($payload|ConvertTo-Json))
$data=Get-Content -LiteralPath $file -Encoding UTF8 -Raw|ConvertFrom-Json
$c=$data.projects[0].jsScriptSettingsObject
Check ($c.domainTeamName -eq '第二队' -and $c.planJson -eq $payload.planJson -and $c.domainCombatStrategyName -eq '模拟策略' -and $c.unknownProperty -eq 'keep' -and $data.projects[1].config.keep -eq 'intact' -and $c.executionConfirmed -eq $false) 'two saves, original settings and unrelated project preserved'
[IO.File]::WriteAllText("$pluginDir\settings\view-0123456789abcdef.json",'{"rev":1}')
Reject {$a.Save(($payload|ConvertTo-Json))} '共享计划已更新'
$payload.planKey='fedcba9876543210'
Reject {$a.Save(($payload|ConvertTo-Json))} '绑定码'
[IO.File]::AppendAllText($file,' ')
Reject {$a.Read()} '已有变更'
$web=Join-Path (Split-Path $Fixture -Parent) 'fixture-web-light.json'
if(Test-Path -LiteralPath $web){
 $t=$storeType::new($root)
 $payload=Get-Content $web -Raw -Encoding UTF8|ConvertFrom-Json
 $payload.planKey='0123456789abcdef'
 $payload.planRev='1'
 $t.Save(($payload|ConvertTo-Json -Depth 20))
 $after=$t.Read()|ConvertFrom-Json
 Check ($after.planJson -eq $payload.planJson -and $after.executionConfirmed -eq $false -and $after.unknownProperty -eq 'keep') 'browser payload roundtrip through C# store'
}
$od="$root\User\OneDragon"
[void][IO.Directory]::CreateDirectory($od)
$f="$od\A.json"
$res='角色养成增强版｜智能树脂与每日补委托'
[IO.File]::WriteAllText("$root\User\ScriptGroup\$res.json",(@{name=$res;projects=@(@{type='Javascript';name=$plugin;folderName=$plugin;status='Enabled';runNum=1;jsScriptSettingsObject=@{dailyAction=$res;executionConfirmed=$true}})}|ConvertTo-Json -Depth 8))
$obj=@{Name='方案甲';NextTaskId='';TaskOrder=@('a','b');TaskDefinitions=@{a='领取邮件';b='自动秘境'};TaskEnabledList=@{a=$true;b=$true};extra='keep'}
[IO.File]::WriteAllText($f,($obj|ConvertTo-Json))
$orig=(Get-FileHash $f).Hash
$flow=$storeType::new($root)
$list=$flow.Flows()|ConvertFrom-Json
Check ($list.resin -and $list.items[0].rows[1].enabled) 'exact flow read'
$req=@{token=$list.items[0].token;confirm=$true;name='错误';rows=@($list.items[0].rows[1],$list.items[0].rows[0],@{id='';name=$res;enabled=$true})}
function ApplyFlow{$flow.CommitFlow(($req|ConvertTo-Json -Depth 10))|ConvertFrom-Json}
Reject {ApplyFlow} '名称不符'
$req.name='方案甲'
Reject {ApplyFlow} '重复体力'
$req.rows[0].enabled=$false
$updated=ApplyFlow
$saved=Get-Content $f -Encoding UTF8 -Raw|ConvertFrom-Json
Check ($saved.extra -eq 'keep' -and $saved.TaskOrder[0] -eq 'b' -and !$saved.TaskEnabledList.b -and $updated.rows.Count -eq 3) 'preserve, reorder, toggle and add verified group'
$req.action='undo'
[void](ApplyFlow)
Check ((Get-FileHash $f).Hash -eq $orig) 'flow exact rollback'
$req.action='save'
$gfile="$root\User\ScriptGroup\$res.json"
$gb=[IO.File]::ReadAllBytes($gfile)
[IO.File]::AppendAllText($gfile,' ')
Reject {ApplyFlow} '已核验'
[IO.File]::WriteAllBytes($gfile,$gb)
Copy-Item $f "$od\dup.json"
Reject {ApplyFlow} '重复'
[IO.File]::Delete("$od\dup.json")
[IO.File]::AppendAllText($f,' ')
Reject {ApplyFlow} '内容变化'
$obj.Name='新名称'
[IO.File]::WriteAllText($f,($obj|ConvertTo-Json))
Reject {ApplyFlow} '改名'
$obj.NextTaskId='a'
[IO.File]::WriteAllText($f,($obj|ConvertTo-Json))
$req.name=$obj.Name
$req.token=($flow.Flows()|ConvertFrom-Json).items[0].token
Reject {ApplyFlow} '断点'
Reject {$flow.CommitFlow('{"token":"missing","confirm":true}')} '重新选择'

$autofight="$root\User\AutoFight"
[void][IO.Directory]::CreateDirectory($autofight)
$local="$root\演示.txt";[IO.File]::WriteAllText($local,'synthetic')
Reject {$flow.Strategy($local,$false)} '确认复制'
Check ($flow.Strategy($local,$true) -eq '演示.txt') 'explicit strategy copy'
Reject {$flow.Strategy($local,$true)} '不覆盖'
Reject {$flow.Strategy("$root\BetterGI.exe",$true)} '只支持'
Check ($flow.Strategy("$autofight\演示.txt",$false) -eq '演示.txt') 'select existing strategy'
$comm="$root\User\JsScript\AutoCommissionNova"
[void][IO.Directory]::CreateDirectory($comm)
[IO.File]::WriteAllText("$comm\manifest.json",'{"version":"1.0.5","name":"自动每日委托"}')
$smart=@('甘霖养成规划助手｜智能树脂与养成','甘霖养成规划助手｜智能补委托','甘霖养成规划助手｜智能材料采集')
for($idx=0;$idx -lt 3;$idx++){
 $p=@{type='Javascript';name=$plugin;folderName=$plugin;status='Enabled';runNum=1;jsScriptSettingsObject=@{dailyAction=$res;executionConfirmed=$true}}
 if($idx -eq 1){$p.folderName='AutoCommissionNova';$p.jsScriptSettingsObject=@{showConfigEditor=$false;checkEncounterPoints=$true;runMode='运行自动每日委托'}}
 if($idx -eq 2){$p.jsScriptSettingsObject.dailyAction='角色养成增强版｜智能材料采集'}
 [IO.File]::WriteAllText("$root\User\ScriptGroup\$($smart[$idx]).json",(@{name=$smart[$idx];projects=@($p)}|ConvertTo-Json -Depth 9))
}
$obj.NextTaskId='';$obj.Name='方案乙'
$other="$od\other.json"
[IO.File]::WriteAllText($other,($obj|ConvertTo-Json))
$hash=(Get-FileHash $other).Hash
$obj.Name='方案甲';$obj.TaskOrder+=@('c');$obj.TaskDefinitions.c='领取每日奖励';$obj.TaskEnabledList.c=$true
[IO.File]::WriteAllText($f,($obj|ConvertTo-Json))
$flows=$flow.Flows()|ConvertFrom-Json
Check ($flows.ready -and $flows.items.Count -eq 2) 'three verified groups and multi-flow browse'
$picked=$flows.items|Where-Object name -eq '方案甲'
$rows=$picked.rows;$rows[1].enabled=$false
$added=@($smart|ForEach-Object{@{id='';name=$_;enabled=$true}})
$req=@{name='方案甲';token=$picked.token;confirm=$true;action='connect';rows=@($rows[0],$rows[1],$added[0],$added[1],$rows[2],$added[2])}
$applied=ApplyFlow
Check ($applied.info.connected -and $applied.rows.Count -eq 6 -and !$applied.rows[1].enabled -and $applied.rows[3].name -eq $smart[1]) 'connect disables resin and inserts before reward'
Reject {ApplyFlow} '接入状态'
$req.action='save';$req.rows=$applied.rows;$req.rows[1].enabled=$true
Reject {ApplyFlow} '重复体力'
$req.rows[1].enabled=$false;$req.rows[0].enabled=$false
[void](ApplyFlow)
$flow=$storeType::new($root)
$item=($flow.Flows()|ConvertFrom-Json).items|Where-Object name -eq '方案甲'
Check $item.info.connected 'connection persists across reload'
$req.token=$item.token;$req.action='disconnect';$req.rows=@($item.rows[0],$item.rows[1],$item.rows[4]);$req.rows[1].enabled=$true
$result=ApplyFlow
Check (!$result.info.connected -and $result.rows.Count -eq 3 -and $result.rows[1].enabled -and !$result.rows[0].enabled) 'disconnect restores only resin while preserving later mail edit'
Check ((Get-FileHash $other).Hash -eq $hash) 'other flow byte exact'

$legacy='自定义旧补委托'
$lp=@{type='Javascript';name='自动每日委托';folderName='AutoCommissionNova';status='Enabled';runNum=1;jsScriptSettingsObject=@{showConfigEditor=$false;checkEncounterPoints=$true;runMode='运行自动每日委托'}}
[IO.File]::WriteAllText("$root\User\ScriptGroup\$legacy.json",(@{name=$legacy;projects=@($lp)}|ConvertTo-Json -Depth 9))
$loaded=Get-Content -LiteralPath $f -Raw -Encoding utf8|ConvertFrom-Json
$loaded.TaskOrder=@($loaded.TaskOrder[0],$loaded.TaskOrder[1],'legacy-commission',$loaded.TaskOrder[2])
$loaded.TaskDefinitions|Add-Member 'legacy-commission' $legacy
$loaded.TaskEnabledList|Add-Member 'legacy-commission' $true
[IO.File]::WriteAllText($f,($loaded|ConvertTo-Json -Depth 12))
$flow=$storeType::new($root)
$x=($flow.Flows()|ConvertFrom-Json).items|Where-Object name -eq '方案甲'
$old=$x.rows|Where-Object name -eq $legacy
Check ($old.conflict -and $old.enabled) 'custom commission conflict detected'
$does=$x.rows;$does[1].enabled=$false;$does[2].enabled=$false
$req=@{name='方案甲';token=$x.token;confirm=$true;action='connect';rows=@($does[0],$does[1],$does[2],$added[0],$added[1],$does[3],$added[2])}
$applied=ApplyFlow
Check (($applied.rows|Where-Object name -eq $legacy).enabled -eq $false) 'connect disables custom old commission'
$flow=$storeType::new($root)
$x=($flow.Flows()|ConvertFrom-Json).items|Where-Object name -eq '方案甲'
$original=@($x.rows|Where-Object name -notin $smart);$original[1].enabled=$true;$original[2].enabled=$true
$req=@{name='方案甲';token=$x.token;confirm=$true;action='disconnect';rows=$original}
$result=ApplyFlow
Check (($result.rows|Where-Object name -eq $legacy).enabled -eq $true) 'disconnect restores custom old commission'
Write-Host 'PASS desktop QA complete (no window opened)'
