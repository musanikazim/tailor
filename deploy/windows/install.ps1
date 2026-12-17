param([switch]$Silent,[switch]$Remove)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$log=Join-Path $PSScriptRoot 'install.log'
$service='FintizanTailor'
$store=Join-Path $PSScriptRoot 'Store'
function Record-Step($text){ Write-Host $text; Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) $text" }
function Check-Exit($step){ if($LASTEXITCODE -ne 0){throw "$step failed ($LASTEXITCODE)"} }
try {
  Record-Step 'Checking Windows and required components'
  $existing=Get-Service $service -ErrorAction SilentlyContinue
  if($Remove){
    if($existing){
      Stop-Service $service
      & sc.exe delete $service
      Check-Exit 'Service removal'
    }
    Remove-NetFirewallRule -Name FintizanLAN -ErrorAction SilentlyContinue
    foreach($dir in 'current','previous'){
      if(Test-Path $dir){Remove-Item -LiteralPath $dir -Recurse -Force}
    }
    Record-Step 'Program removed. Store retained.'
    exit 0
  }
  if(!([Environment]::Is64BitOperatingSystem)){throw '64-bit Windows required'}
  if(!(Test-Path "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") -and !(Test-Path "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")){throw 'Install Microsoft Edge before setup'}
  if(!(Test-Path "$env:windir\System32\vcruntime140_1.dll") -or !(Test-Path "$env:windir\System32\msvcp140.dll")){
    Record-Step 'Downloading Microsoft Visual C++ runtime'
    $hash='9C02C9ED120F671B900E6B9471D890E3B2414117A7E53F4AE2E855466FA2B7C9'
    Invoke-WebRequest -UseBasicParsing "https://download.visualstudio.microsoft.com/download/pr/78d061c5-9ef3-42ab-98ed-3309d1095dc4/$hash/VC_redist.x64.exe" -OutFile vc.exe
    if((Get-FileHash vc.exe).Hash -ne $hash){throw 'Runtime checksum mismatch'}
    $vc=Start-Process .\vc.exe -ArgumentList '/install /quiet /norestart' -Wait -PassThru
    if($vc.ExitCode -notin 0,1638,3010){throw 'Runtime installation failed'}
    Remove-Item vc.exe
  }
  if(!(Test-Path $store)){New-Item -ItemType Directory -Path $store|Out-Null}
  & icacls.exe $store /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)M'
  Check-Exit 'Private directory'
  if(!(Test-Path address.txt)){[IO.File]::WriteAllText("$PSScriptRoot\address.txt",'http://localhost:17480')}
  Record-Step 'Unpacking the application. This may take several minutes.'
  $stage=New-Item -ItemType Directory -Path (Join-Path $PSScriptRoot ([Guid]::NewGuid().ToString()))
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName="$env:windir\System32\tar.exe"
  $info.WorkingDirectory=$PSScriptRoot
  $info.Arguments='-xf package.zip -C "'+$stage.FullName+'"'
  $info.UseShellExecute=$false
  $info.CreateNoWindow=$true
  $tar=[Diagnostics.Process]::Start($info)
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while(!$tar.WaitForExit(5000)){Write-Host "Unpacking shop files ... $([int]$clock.Elapsed.TotalSeconds) seconds elapsed"}
  if($tar.ExitCode -ne 0){throw "Extraction failed ($($tar.ExitCode))"}
  Record-Step 'Preparing the shop service'
  if($existing){Stop-Service $service}
  if(Test-Path previous){Remove-Item -LiteralPath previous -Recurse -Force}
  if(Test-Path current){Rename-Item current previous}
  Move-Item (Join-Path $stage.FullName current) .\current
  Remove-Item $stage.FullName
  if(!$existing){
    $scm=[wmiclass]'Win32_Service'
    $result=$scm.Create($service,'Fintizan Tailor',('"'+$PSScriptRoot+'\current\service.exe"'),16,1,'Automatic',$false,'NT AUTHORITY\LocalService',$null,$null,$null,$null)
    if($result.ReturnValue -ne 0){throw "Service registration failed ($($result.ReturnValue))"}
    & sc.exe failure $service reset= 86400 actions= restart/15000/restart/60000
    Check-Exit 'Service recovery'
  }
  Record-Step 'Starting service'
  Remove-Item "$store\ready" -Force -ErrorAction SilentlyContinue
  (Get-Service $service).Start()
  for($i=0;$i -lt 150 -and !(Test-Path "$store\ready");$i++){
    Start-Sleep 1
    if($i%5 -eq 0){Write-Host "Starting database and checking shop availability ... $($i+1) seconds elapsed"}
    if((Get-Service $service).Status -eq 'Stopped'){throw 'Service stopped. Check Store logs'}
  }
  if(!(Test-Path "$store\ready")){throw 'Startup timed out'}
  Record-Step 'Ready'
  exit 0
} catch {
  Record-Step $_.Exception.Message
  Write-Output $_.Exception.Message
  exit 1
}
