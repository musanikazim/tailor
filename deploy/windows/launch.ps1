Add-Type -AssemblyName System.Windows.Forms
$url=(Get-Content "$PSScriptRoot\..\address.txt" -Raw).Trim()
if($url -eq 'http://localhost:17480' -or $url -match '^https://[a-z0-9.-]+(:[0-9]+)?$'){
 for($i=0;$i -lt 25;$i++){
   try{
     $response=Invoke-WebRequest -UseBasicParsing "$url/" -TimeoutSec 3
     if($response.StatusCode -eq 200){Start-Process $url; exit}
   }catch{}
   Start-Sleep 1
 }
}
[System.Windows.Forms.MessageBox]::Show('The shop is unavailable. Check the Fintizan Tailor service and server address.','Fintizan')
