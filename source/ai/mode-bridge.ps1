[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
try {
  $raw=[Console]::In.ReadToEnd()
  if($raw.Length -gt 1048576){throw 'Request too large'}
  $q=ConvertFrom-Json -InputObject $raw
  $root=$env:GANLIN_AI_ROOT
  if([String]::IsNullOrWhiteSpace($root)){throw 'Missing verified BGI root'}
  Add-Type -Path (Join-Path $PSScriptRoot '..\desktop\GroupSettings.cs') -ReferencedAssemblies @('System.dll','System.Web.Extensions.dll','System.Core.dll','System.Windows.Forms.dll','System.Drawing.dll')
  $store=[GroupSettings]::new($root)
  if($q.op -eq 'read'){
    $group=$store.Read()
    $flow=$store.Flows()|ConvertFrom-Json
    $items=@($flow.items|ForEach-Object { [ordered]@{name=$_.name;rows=$_.rows;info=$_.info;resume=$_.resume;stamp=([ordered]@{name=$_.name;rows=$_.rows;info=$_.info;resume=$_.resume}|ConvertTo-Json -Depth 50 -Compress)} })
    $result=[ordered]@{group=$group;flows=$items;ready=$flow.ready}
  } elseif($q.op -eq 'group'){
    if($store.Read() -cne [string]$q.expected){throw 'Group changed: refresh preview'}
    $store.Save(($q.payload | ConvertTo-Json -Depth 50 -Compress))
    $result=[ordered]@{stored=$true;backup=[IO.Path]::GetFileName($store.LastBackup);canLaunch=$false}
  } elseif($q.op -eq 'flow'){
    $flow=$store.Flows()|ConvertFrom-Json
    $match=@($flow.items | Where-Object {$_.name -ceq [string]$q.name})
    if($match.Count -ne 1){throw 'Exact unique daily plan required'}
    $item=$match[0]
    $snapshot=[ordered]@{name=$item.name;rows=$item.rows;info=$item.info;resume=$item.resume}
    if(($snapshot|ConvertTo-Json -Depth 50 -Compress) -cne [string]$q.expected){throw 'Daily plan changed: refresh preview'}
    if($item.resume -or $item.info.problem){throw 'Daily plan needs native verification'}
    $req=[ordered]@{token=$item.token;name=$item.name;confirm=$true;action=$q.action;rows=@($q.rows)}
    $result=$store.CommitFlow(($req|ConvertTo-Json -Depth 50 -Compress))|ConvertFrom-Json
  } else {throw 'Unknown operation'}
  [Console]::WriteLine(($result|ConvertTo-Json -Depth 60 -Compress))
}catch{
  [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
  exit 1
}
