# Local administrative console. Never serve maintenance operations over HTTP.
param([switch]$FirstSignIn)
$ErrorActionPreference='Stop'
$id=[Security.Principal.WindowsIdentity]::GetCurrent()
if(!([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){
  $option=if($FirstSignIn){' -FirstSignIn'}else{''}
  Start-Process powershell.exe -Verb RunAs -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "'+$PSCommandPath+'"'+$option)
  exit
}
$root=Split-Path $PSScriptRoot
$store="$root\Store"
if($FirstSignIn){
  $file=Join-Path $store 'first.txt'
  if(Test-Path -LiteralPath $file){
    Get-Content -LiteralPath $file
  }else{
    Write-Host 'No temporary password is available. Use your existing account.'
  }
  [void](Read-Host 'Press Enter to close')
  exit
}
$address="$root\address.txt"
$service='FintizanTailor'
function Start-Shop {
  Remove-Item "$store\ready" -Force -ErrorAction SilentlyContinue
  Start-Service $service
  for($i=0;$i -lt 150;$i++){
    Start-Sleep 1
    if(Test-Path "$store\ready"){return}
    if((Get-Service $service).Status -eq 'Stopped'){break}
  }
  throw 'Check the service logs before continuing.'
}
function Set-ShopAddress([string]$url){
  $old=[IO.File]::ReadAllText($address)
  Stop-Service $service
  [IO.File]::WriteAllText($address,$url)
  try {Start-Shop} catch {
    Stop-Service $service
    [IO.File]::WriteAllText($address,$old)
    Start-Shop
    throw 'Address unavailable. Previous setting restored.'
  }
  Remove-NetFirewallRule -Name FintizanLAN -ErrorAction SilentlyContinue
  if($url.EndsWith(':17443')){
    New-NetFirewallRule -Name FintizanLAN -DisplayName 'Fintizan private shop' -Direction Inbound -Action Allow -Program "$root\current\node.exe" -LocalPort 17443 -Protocol TCP -RemoteAddress LocalSubnet -Profile Private|Out-Null
  }
  Write-Host "Open $url on every device, including the host."
}
try {
  Write-Host 'Fintizan Tailor' (Get-Service $service).Status
  Write-Host 'Address' (Get-Content $address)
  if(Test-Path "$store\Backups\last-success"){Write-Host 'Last backup (UTC)' (Get-Content "$store\Backups\last-success")}
  Write-Host '1  Start or restart service'
  Write-Host '2  Back up now'
  Write-Host '3  Restore a local backup'
  Write-Host '4  Local computer only'
  Write-Host '5  Share on private LAN using a trusted certificate'
  Write-Host '6  Share through Tailscale Serve'
  Write-Host '7  Show initial platform password'
  Write-Host '8  Stop service'
  switch(Read-Host 'Choose an option'){
    '1' {Stop-Service $service; Start-Shop}
    '2' {
      if((Get-Service $service).Status -ne 'Running'){throw 'Start the server first'}
      [IO.File]::WriteAllText("$store\backup-now",'1')
      for($i=0;$i -lt 180 -and (Test-Path "$store\backup-now");$i++){Start-Sleep 1}
      if(Test-Path "$store\backup-now"){throw 'Backup pending or failed. Check service logs.'}
      Write-Host "Verified local backup in $store\Backups. Keep a separate encrypted copy."
    }
    '3' {
      $items=@(Get-ChildItem "$store\Backups\*.dump"|Sort-Object Name -Descending)
      for($i=0;$i -lt $items.Count;$i++){Write-Host ($i+1) $items[$i].Name}
      $choice=[int](Read-Host 'Backup number')
      if($choice -lt 1 -or $choice -gt $items.Count){throw 'Invalid number'}
      $name=$items[$choice-1].Name
      if((Read-Host "This replaces active orders and accounts with $name. Close all sessions and type RESTORE") -cne 'RESTORE'){exit}
      Stop-Service $service
      [IO.File]::WriteAllText("$store\restore.txt",$name)
      Start-Shop
      Write-Host 'Sign in again. Check the last receipt, payments and files.'
    }
    '4' {Set-ShopAddress 'http://localhost:17480'}
    '5' {
      $dns=(Read-Host 'DNS name of this PC on the shop network').Trim().ToLowerInvariant()
      if($dns -notmatch '^[a-z0-9][a-z0-9.-]+$' -or $dns.EndsWith('.ts.net')){throw 'Enter a local DNS name'}
      $cert=Get-ChildItem Cert:\LocalMachine\My|Where-Object {
        $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) -and $_.DnsNameList.Unicode -contains $dns
      }|Sort-Object NotAfter -Descending|Select-Object -First 1
      if(!$cert){throw 'Install an exportable HTTPS certificate in Local Computer / Personal. All client devices must trust its issuer.'}
      $pass=[guid]::NewGuid().ToString('N')
      Export-PfxCertificate -Cert $cert -FilePath "$store\lan.pfx" -Password (ConvertTo-SecureString $pass -AsPlainText -Force) -Force|Out-Null
      [IO.File]::WriteAllText("$store\lan.pass",$pass)
      Set-ShopAddress "https://${dns}:17443"
    }
    '6' {
      $ts="$env:ProgramFiles\Tailscale\tailscale.exe"
      $status=(& $ts status --json|ConvertFrom-Json)
      if($status.BackendState -ne 'Running'){throw 'Sign in to Tailscale on this computer first.'}
      $dns=$status.Self.DNSName.TrimEnd('.')
      if(!$dns.EndsWith('.ts.net')){throw 'Enable MagicDNS and HTTPS in Tailscale.'}
      if((Read-Host "Use the Tailscale HTTPS root on $dns for this shop? Type SHARE") -cne 'SHARE'){exit}
      & $ts serve --bg http://127.0.0.1:17480
      if($LASTEXITCODE -ne 0){throw 'Tailscale Serve failed'}
      Set-ShopAddress "https://$dns"
    }
    '7' {if(Test-Path "$store\first.txt"){Get-Content "$store\first.txt"}else{Write-Host 'No initial password available.'}}
    '8' {Stop-Service $service}
  }
}catch{Write-Warning $_.Exception.Message}
Read-Host 'Press Enter to close'
