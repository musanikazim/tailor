param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference='Stop'
try {
  $folder=[IO.Path]::GetFullPath($Path)
  $parent=[IO.Path]::GetDirectoryName($folder)
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($folder))
  if($Path -ne $folder -or $drive.DriveType -ne 'Fixed' -or $drive.DriveFormat -ne 'NTFS' -or
     ($parent -ne $env:ProgramFiles -and $parent -ne $drive.Name) -or
     [IO.Path]::GetFileName($folder) -notmatch '^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,47}[a-zA-Z0-9]$'){
    throw 'Choose a simple folder name directly under Program Files or a local NTFS drive.'
  }
  $image=Get-ItemPropertyValue -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\FintizanTailor' -Name ImagePath -ErrorAction SilentlyContinue
  if($image -and $image.Trim('"') -ne "$folder\current\service.exe"){
    throw 'An existing installation uses another folder. Use its original location.'
  }
  if(Test-Path -LiteralPath $folder){
    $item=Get-Item -LiteralPath $folder -Force
    if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid installation folder.'}
    if($image){exit 0}
    $owner=[IO.Directory]::GetAccessControl($folder).GetOwner([Security.Principal.SecurityIdentifier]).Value
    if($owner -notin 'S-1-5-32-544','S-1-5-18'){throw 'Select a new folder for the installation.'}
    if(!(Test-Path "$folder\install.log") -and (Get-ChildItem -Force -LiteralPath $folder|Select-Object -First 1)){throw 'Choose a new folder.'}
  }else{
    $acl=New-Object Security.AccessControl.DirectorySecurity
    $acl.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)')
    [IO.Directory]::CreateDirectory($folder,$acl)|Out-Null
  }
}catch{Write-Output $_.Exception.Message;exit 1}
