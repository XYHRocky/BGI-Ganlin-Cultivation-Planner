[CmdletBinding()]
param([string]$BGIRoot,[string]$SkillRoot=(Join-Path $HOME '.codex\skills'))
$ErrorActionPreference='Stop'
if(!$BGIRoot){
 $choices=@("$HOME\Desktop\原神\BetterGI","$HOME\Desktop\BetterGI","$HOME\Downloads\BetterGI","$env:LOCALAPPDATA\Programs\BetterGI")|Where-Object {Test-Path -LiteralPath "$_\User\JsScript\GenshinCultivationPlanner-Community\ai\cli.mjs"}
 if(@($choices).Count -ne 1){throw '未唯一定位增强版，请通过 -BGIRoot 传入安装目录'}
 $BGIRoot=@($choices)[0]
}
$cli=(Resolve-Path -LiteralPath "$BGIRoot\User\JsScript\GenshinCultivationPlanner-Community\ai\cli.mjs").Path
$to=Join-Path $SkillRoot 'bgi-cultivation'
if(Test-Path -LiteralPath $to){throw '同名 Skill 已存在，保留原文件，请先手动备份移开'}
$hostArch=if($env:PROCESSOR_ARCHITEW6432){$env:PROCESSOR_ARCHITEW6432}else{$env:PROCESSOR_ARCHITECTURE}
$arch=switch($hostArch){'ARM64'{'win-arm64'} 'AMD64'{'win-x64'} default{throw '可选 AI 工具需要 64 位 Windows'}}
$bundled=Join-Path $PSScriptRoot ('dependencies\node-v22.24.0\'+$arch+'\node.exe')
$expected=@{'win-x64'='F691BE7921D1E32D13307F3ED4EF16958D2EA36B69586C5A51043CBD220CA825';'win-arm64'='9F698FB1CE34F5441DDA74F36BC1CC3A8CCC0B602117DB17FC6C96544D6ED0AC'}[$arch]
$portable=Test-Path -LiteralPath (Join-Path $PSScriptRoot 'dependencies\node-v22.24.0')
if(!$portable -and $env:LOCALAPPDATA){
 $candidate=Join-Path $env:LOCALAPPDATA ('GanlinCultivationPlanner\dependency-cache\node-v22.24.0\'+$arch+'\node.exe')
 if((Test-Path -LiteralPath $candidate -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path (Split-Path $candidate -Parent) 'LICENSE') -PathType Leaf)){if((Get-FileHash -LiteralPath $candidate).Hash -eq $expected){$bundled=$candidate;$portable=$true}}
}
if($portable){
 if(!(Test-Path -LiteralPath $bundled -PathType Leaf) -or (Get-FileHash -LiteralPath $bundled).Hash -ne $expected){throw '完整包内 Node 文件缺失或校验失败，请重新完整解压。'}
 if((& $bundled --version) -ne 'v22.24.0' -or $LASTEXITCODE -ne 0){throw '内置 Node 不能运行'}
}else{
 $node=(Get-Command node.exe -ErrorAction SilentlyContinue).Source
 if(!$node){$node=@("$HOME\Tools\node\node.exe",(Join-Path $env:ProgramFiles 'nodejs\node.exe'),(Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'))|Where-Object {Test-Path -LiteralPath $_ -PathType Leaf}|Select-Object -First 1}
 if(!$node -or !(Test-Path -LiteralPath $node) -or (& $node --version) -notmatch '^v(2[2-9]|[3-9]\d)\.'){throw '源码包可选 AI 需要 Node 22+，推荐使用完整发行安装包。'}
}
New-Item -Path $SkillRoot -ItemType Directory -Force|Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'skill\bgi-cultivation') -Destination $to -Recurse
if($portable){
 $rt=Join-Path $to 'scripts\node-runtime';[void][IO.Directory]::CreateDirectory($rt)
 Copy-Item -LiteralPath $bundled -Destination (Join-Path $rt 'node.exe')
 Copy-Item -LiteralPath (Join-Path (Split-Path $bundled -Parent) 'LICENSE') -Destination $rt
 $node=Join-Path $rt 'node.exe'
 if((Get-FileHash -LiteralPath $node).Hash -ne $expected){throw 'AI 运行时复制校验失败；请保留原项目，检查本地 Skill 安装目录。'}
}
@{node=$node;cli=$cli;root=$BGIRoot}|ConvertTo-Json|Set-Content -LiteralPath "$to\scripts\local.json" -Encoding UTF8
@{mcpServers=@{cultivation=@{command=$node;args=@((Join-Path (Split-Path $cli) 'mcp.mjs'));env=@{BGI_ROOT=$BGIRoot}}}}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath "$to\scripts\mcp-example.json" -Encoding UTF8
Write-Host '已安装可选 Skill。重启 Codex 后使用 $bgi-cultivation。MCP 示例未自动启用。'