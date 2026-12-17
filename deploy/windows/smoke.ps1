$ErrorActionPreference='Stop'
$root="$env:ProgramFiles\Fintizan Tailor"
function Test-Install {
 $p=Start-Process (Resolve-Path .\dist\Fintizan-Tailor-Setup.exe) -ArgumentList '/S' -Wait -PassThru
 if($p.ExitCode -ne 0){throw "Setup exit $($p.ExitCode)"}
 if((Invoke-WebRequest -UseBasicParsing 'http://localhost:17480/').StatusCode -ne 200){throw 'Web unavailable'}
}
try{
 Test-Install
 if(!(Test-Path "$root\Store\first.txt")){throw 'Missing bootstrap'}
 Restart-Service FintizanTailor
 Start-Sleep 15
 Test-Install
 if(!(Get-ChildItem "$root\Store\Backups\*.dump")){throw 'Missing backups'}
}catch{
 $problem=$_.Exception.Message
 foreach($file in @("$root\install.log") + @(Get-ChildItem "$root\Store\*.log" -ErrorAction SilentlyContinue|ForEach-Object FullName)){
  if(Test-Path $file){
   $lines=Get-Content $file -Tail 16|Where-Object {$_ -notmatch 'password|secret|postgresql://|key=|token|redis://'}
   $text=($lines -join ' ') -replace '[^a-zA-Z0-9 .:()_/\\-]',''
   Write-Output "::error::$file $($text.Substring(0,[Math]::Min($text.Length,800)))"
  }
 }
 throw $problem
}
