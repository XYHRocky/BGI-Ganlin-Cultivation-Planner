[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
try{
  $plugin=Split-Path $PSScriptRoot -Parent
  $root=(Resolve-Path -LiteralPath "$plugin\..\..\..").Path
  if((Split-Path $plugin -Leaf) -ne 'GenshinCultivationPlanner-Community'){throw '请使用增强版的主配置入口'}
  $sdk=Join-Path $root 'User\BGICommunityBackups\DesktopSDK-1.0.2903.40'
  $checks=@{
  'Microsoft.Web.WebView2.Core.dll'='88A3B62F45225A811CDB85DF6DFD95C2BFF9A0E43E3B04F813B125EACA56CC9F'
  'Microsoft.Web.WebView2.WinForms.dll'='29FC954C3FDE1749817D158F3DD5EBE9EFD3B3CE9708D86092FB1E9F023A1CB0'
  'WebView2Loader.dll'='462B36FD1BE6CA9F7563466A89E57C41EF4A4DEF3E0A84FA885D203AEA4A3AAF'
  'LICENSE.txt'='0AF8F1B807512AAE39C2AC1AA4D0CAE65CABECB6FD554B8439A5162A0D6ECA55'
}
  foreach($file in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll'){
    $p=Join-Path $sdk $file
    if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $checks[$file]){throw '桌面组件校验异常，请重新安装可选入口'}
  }
  $env:PATH="$sdk;$env:PATH"
  $core="$sdk\Microsoft.Web.WebView2.Core.dll"
  $forms="$sdk\Microsoft.Web.WebView2.WinForms.dll"
  [void][Reflection.Assembly]::LoadFrom($core)
  [void][Reflection.Assembly]::LoadFrom($forms)
  Add-Type -Path @("$PSScriptRoot\GroupSettings.cs","$PSScriptRoot\CultivationForm.cs") -ReferencedAssemblies @('System.dll','System.Web.Extensions.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll',$core,$forms)
  [CultivationForm]::ShowConfig($root)
}catch{
  $reason=$_.Exception.GetBaseException().Message
  [void][System.Windows.Forms.MessageBox]::Show("无法打开配置。请退出 BGI，确认主配置组完整，或改用原生右键设置。此入口不会启动游戏。"+[Environment]::NewLine+$reason,'甘霖养成规划助手')
  exit 1
}