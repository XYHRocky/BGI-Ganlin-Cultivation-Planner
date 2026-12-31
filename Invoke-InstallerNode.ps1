# Native process output must not become PowerShell terminating errors.
# Explicitly check the exit status; keep stderr text in the installation log.
function Invoke-InstallerNode([string]$Exe,[string[]]$Arguments) {
 $psi=New-Object Diagnostics.ProcessStartInfo
 $psi.FileName=$Exe
 $psi.Arguments=($Arguments|ForEach-Object {if($_ -match '"'){throw 'Invalid native argument'};'"'+$_+'"'}) -join ' '
 $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true
 $psi.RedirectStandardOutput=$true; $psi.RedirectStandardError=$true
 $psi.StandardOutputEncoding=[Text.Encoding]::UTF8; $psi.StandardErrorEncoding=[Text.Encoding]::UTF8
 $proc=New-Object Diagnostics.Process;$proc.StartInfo=$psi
 try{
  if(!$proc.Start()){throw 'Node process could not start'}
  $stdout=$proc.StandardOutput.ReadToEndAsync();$stderr=$proc.StandardError.ReadToEndAsync()
  $proc.WaitForExit()
  $outText=$stdout.GetAwaiter().GetResult();$errText=$stderr.GetAwaiter().GetResult()
  if($outText){Write-Host $outText.TrimEnd()}
  if($errText){Write-Host ('Node diagnostics: '+$errText.TrimEnd())}
  return $proc.ExitCode
 }finally{$proc.Dispose()}
}