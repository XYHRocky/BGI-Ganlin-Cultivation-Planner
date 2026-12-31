param([Parameter(Mandatory=$true)][string]$Action,[string]$Json='{}')
$ErrorActionPreference='Stop'
$c=Get-Content -LiteralPath "$PSScriptRoot\local.json" -Raw -Encoding UTF8|ConvertFrom-Json
$old=$env:BGI_ROOT
$OutputEncoding=[Text.UTF8Encoding]::new($false)
try{$env:BGI_ROOT=$c.root;$Json | & $c.node $c.cli $Action '-';if($LASTEXITCODE){throw 'CLI 未完成'}}finally{$env:BGI_ROOT=$old}