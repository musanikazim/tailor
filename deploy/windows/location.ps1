param([Parameter(Mandatory)][string]$Path,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
try {
  if($Path -notmatch '^[A-Za-z]:\\[^\\]'){throw 'Choose a folder on a local drive, for example E:\Fintizan\Tailor.'}
  $folder=[IO.Path]::GetFullPath($Path)
  if($Path -ne $folder -or $folder.Length -gt 50){throw 'Choose a full folder path up to 50 characters long.'}
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($folder))
  if(!$drive.IsReady -or $drive.DriveType -ne 'Fixed'){throw 'Use an available fixed local drive.'}
  # FILE_PERSISTENT_ACLS is required for the service, the database and first login.
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ShopVolume {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool GetVolumeInformation(string root, IntPtr label, uint labelSize,
    IntPtr serial, IntPtr componentLength, out uint flags, IntPtr filesystem, uint filesystemSize);
}
'@
  [uint32]$flags=0
  $none=[IntPtr]::Zero
  if(![ShopVolume]::GetVolumeInformation($drive.Name,$none,0,$none,$none,[ref]$flags,$none,0)){
    throw 'Windows could not verify storage permissions on this drive.'
  }
  if(!($flags -band 8)){throw 'This drive cannot protect private shop files. Choose a volume supporting Windows file permissions, such as NTFS or ReFS.'}
  $image=Get-ItemPropertyValue -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\FintizanTailor' -Name ImagePath -ErrorAction SilentlyContinue
  if($image -and $image.Trim('"') -ne "$folder\current\service.exe"){
    throw 'An existing installation uses another folder. Use its original location.'
  }

  $acl=New-Object Security.AccessControl.DirectorySecurity
  $acl.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)')
  $parts=$folder.Substring(3).Split('\')
  foreach($part in $parts){
    if($part -notmatch '^[\p{L}\p{N}_-](?:[\p{L}\p{N} _.-]*[\p{L}\p{N}_-])?$' -or
       $part -match '^(CON|AUX|NUL|PRN|COM[1-9]|LPT[1-9])(\.|$)'){
      throw 'Use letters, numbers, spaces, dots, underscores or hyphens in folder names.'
    }
  }
  $current=$drive.Name
  $trusted=@('S-1-5-32-544','S-1-5-18','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464',[Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
  foreach($part in $parts){
    $current=Join-Path $current $part
    if(!(Test-Path -LiteralPath $current)){
      if($CheckOnly){break}
      [IO.Directory]::CreateDirectory($current,$acl)|Out-Null
    }
    $item=Get-Item -LiteralPath $current -Force
    if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Choose a regular folder without junctions or symbolic links.'}
    $security=[IO.Directory]::GetAccessControl($current)
    $sid=[Security.Principal.SecurityIdentifier]
    if($security.GetOwner($sid).Value -notin $trusted){throw "Choose an administrator-owned path. Check $current."}
    # Prevent other users replacing a service directory or changing its permissions.
    $mask=0xD0040
    if($current -eq $folder){$mask=$mask -bor 0x116}
    foreach($rule in $security.GetAccessRules($true,$true,$sid)){
      if($rule.AccessControlType -eq 'Allow' -and !($rule.PropagationFlags -band 2) -and
         $rule.IdentityReference.Value -notin $trusted -and ($rule.FileSystemRights.value__ -band $mask)){
        throw "Other users can modify $current. Choose a new folder such as E:\Fintizan Tailor."
      }
    }
    if($current -eq $folder -and !$image -and !(Test-Path "$folder\install.log") -and (Get-ChildItem -Force -LiteralPath $folder|Select-Object -First 1)){
      throw 'Folder already contains files. Choose a new subfolder, separate from your project.'
    }
  }
}catch{Write-Output $_.Exception.Message;exit 1}
