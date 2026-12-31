[CmdletBinding()]
param([string]$BGIRoot,[string]$SkillRoot=(Join-Path $HOME '.codex\skills'))
$ErrorActionPreference='Stop'
if(!$BGIRoot){
 $choices=@("$HOME\Desktop\原神\BetterGI","$HOME\Desktop\BetterGI","$HOME\Downloads\BetterGI","$env:LOCALAPPDATA\Programs\BetterGI")|Where-Object {Test-Path -LiteralPath "$_\User\JsScript\GenshinCultivationPlanner-Community\ai\cli.mjs"}
 if(@($choices).Count -ne 1){throw '未唯一定位增强版，请通过 -BGIRoot 传入安装目录'}
 $BGIRoot=@($choices)[0]
}
$cli=(Resolve-Path -LiteralPath "$BGIRoot\User\JsScript\GenshinCultivationPlanner-Community\ai\cli.mjs").Path
$node=(Get-Command node.exe -ErrorAction SilentlyContinue).Source
if(!$node){$node="$HOME\Tools\node\node.exe"}
if(!(Test-Path -LiteralPath $node) -or (& $node --version) -notmatch '^v(2[2-9]|[3-9]\d)\.'){throw '可选 AI 工具需要 Node 22+'}
$to=Join-Path $SkillRoot 'bgi-cultivation'
if(Test-Path -LiteralPath $to){throw '同名 Skill 已存在，保留原文件，请先手动备份移开'}
New-Item -Path $SkillRoot -ItemType Directory -Force|Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'skill\bgi-cultivation') -Destination $to -Recurse
@{node=$node;cli=$cli;root=$BGIRoot}|ConvertTo-Json|Set-Content -LiteralPath "$to\scripts\local.json" -Encoding UTF8
@{mcpServers=@{cultivation=@{command=$node;args=@((Join-Path (Split-Path $cli) 'mcp.mjs'));env=@{BGI_ROOT=$BGIRoot}}}}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath "$to\scripts\mcp-example.json" -Encoding UTF8
Write-Host '已安装可选 Skill。重启 Codex 后使用 $bgi-cultivation。MCP 示例未自动启用。'