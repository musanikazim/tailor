$ErrorActionPreference='Stop'
$root="C:\Fintizan QA"
if($env:INSTALL_LOCATION -eq 'default'){$root="$env:ProgramFiles\Fintizan Tailor"}
if($env:INSTALL_LOCATION -in 'second-drive','drive-root','refs'){
 # Create a new disposable VHD on the hosted runner. Never select a physical disk.
 if(Test-Path 'R:\'){throw 'Test drive letter occupied'}
 $format=if($env:INSTALL_LOCATION -eq 'refs'){'refs'}else{'ntfs'}
 $file=Join-Path $env:RUNNER_TEMP ("shop-"+[guid]::NewGuid()+".vhdx")
 $script=Join-Path $env:RUNNER_TEMP 'new-test-volume.txt'
 @("create vdisk file=""$file"" maximum=6144 type=expandable","select vdisk file=""$file""",'attach vdisk','create partition primary',"format fs=$format quick label=ShopQA",'assign letter=R','exit')|Set-Content $script -Encoding ascii
 diskpart.exe /s $script
 if($LASTEXITCODE -ne 0 -or !(Test-Path 'R:\')){throw 'Second test volume unavailable'}
 if((Get-Volume -DriveLetter R).FileSystem -ne $format){throw 'Unexpected test volume format'}
 $root='R:\Fintizan\Products\Tailor Shop'
}
if($env:INSTALL_LOCATION -eq 'drive-root'){$root='R:\Fintizan Tailor'}
$env:FINTIZAN_TEST_ROOT=$root
function Test-Install {
 $arguments=if($env:INSTALL_LOCATION -eq "default" -or (Test-Path "$root\install.log")){"/S"}elseif($env:INSTALL_LOCATION -eq 'drive-root'){'/S /D=R:\'}else{"/S /D=$root"}
 $p=Start-Process (Resolve-Path .\dist\Fintizan-Tailor-Setup.exe) -ArgumentList $arguments -Wait -PassThru
 if($p.ExitCode -ne 0){throw "Setup exit $($p.ExitCode)"}
 if((Invoke-WebRequest -UseBasicParsing 'http://localhost:17480/').StatusCode -ne 200){throw 'Web unavailable'}
}
function Check-Order {
 & "$root\current\node.exe" tests/windows-smoke.cjs
 if($LASTEXITCODE -ne 0){throw 'Browser test failed'}
}
function Wait-Server {
 for($i=0;$i -lt 150;$i++){
   if(Test-Path "$root\Store\ready"){return}
   Start-Sleep 1
 }
 throw 'Restart timed out'
}
try{
 Test-Install
 $info=(Get-Item .\dist\Fintizan-Tailor-Setup.exe).VersionInfo
 if($info.CompanyName -ne 'Fintizan' -or $info.ProductName -ne 'Fintizan Tailor'){throw 'Incorrect setup company or product'}
 $registration=Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor'
 if($registration.Publisher -ne 'Fintizan' -or $registration.DisplayVersion -ne '1.0.0'){throw 'Incorrect installed publisher or version'}
 $shell=New-Object -ComObject WScript.Shell
 $loginLink=Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'Fintizan\Fintizan first sign-in.lnk'
 if(!(Test-Path $loginLink) -or $shell.CreateShortcut($loginLink).Arguments -notlike '*manage.ps1" -FirstSignIn'){throw 'Missing first sign-in shortcut'}
 $shortcut=$shell.CreateShortcut("$env:PUBLIC\Desktop\Fintizan Tailor.lnk")
 if(!(Test-Path "$root\current\suit.ico") -or !$shortcut.IconLocation.StartsWith("$root\current\suit.ico")){throw 'Missing suit shortcut icon'}
 if(!(Test-Path "$root\Store\first.txt")){throw 'Missing bootstrap'}
 if(!(Select-String -Quiet -SimpleMatch 'Username: platform' -LiteralPath "$root\Store\first.txt")){throw 'Missing initial username'}
 Check-Order
 Restart-Service FintizanTailor
 Wait-Server
 if(Test-Path "$root\Store\first.txt"){throw 'Initial credentials remain after password change and restart'}
 Check-Order
 Test-Install
 Check-Order
 $dump=Get-ChildItem "$root\Store\Backups\*.dump"|Sort-Object Name -Descending|Select-Object -First 1
 Stop-Service FintizanTailor
 [IO.File]::WriteAllText("$root\Store\restore.txt",$dump.Name)
 Start-Service FintizanTailor
 Wait-Server
 if(Test-Path "$root\Store\restore.txt"){throw 'Restore request pending'}
 Check-Order
 if(!(Get-ChildItem "$root\Store\Backups\*.dump")){throw 'Missing backups'}
}catch{
 $problem=$_.Exception.Message
 Write-Output "::error::Step $($_.InvocationInfo.ScriptLineNumber) $problem"
 if(Test-Path "$root\install.log"){
  $result=& powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\windows\location.ps1 -Path $root
  if($LASTEXITCODE -ne 0){Write-Output "::error::Folder validation $result"}
 }
 foreach($file in @("$root\install.log") + @(Get-ChildItem "$root\Store\*.log" -ErrorAction SilentlyContinue|ForEach-Object FullName)){
  if(Test-Path $file){
   $lines=Get-Content $file -Tail 16|Where-Object {$_ -notmatch 'password|secret|postgresql://|key=|token|redis://'}
   $text=($lines -join ' ') -replace '[^a-zA-Z0-9 .:()_/\\-]',''
   Write-Output "::error::$file $($text.Substring(0,[Math]::Min($text.Length,800)))"
  }
 }
 throw $problem
}
