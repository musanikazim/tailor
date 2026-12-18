Unicode True
!include "x64.nsh"
!include "LogicLib.nsh"
Name "Fintizan Tailor"
OutFile "${OUTPUT}"
VIProductVersion "1.0.0.0"
VIAddVersionKey /LANG=1033 "CompanyName" "Fintizan"
VIAddVersionKey /LANG=1033 "ProductName" "Fintizan Tailor"
VIAddVersionKey /LANG=1033 "FileDescription" "Fintizan Tailor Setup"
VIAddVersionKey /LANG=1033 "OriginalFilename" "Fintizan-Tailor-Setup.exe"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright Fintizan"
VIAddVersionKey /LANG=1033 "ProductVersion" "1.0.0"
VIAddVersionKey /LANG=1033 "FileVersion" "1.0.0.0"
RequestExecutionLevel admin
InstallDir "$PROGRAMFILES64\Fintizan Tailor"
; The folder picker may select a volume. ExpandDrive always adds a private
; subdirectory before validation. location.ps1 independently rejects roots.
AllowRootDirInstall true
SetCompress off
ShowInstDetails show
!include "MUI2.nsh"
!define MUI_ICON "suit.ico"
!define MUI_UNICON "suit.ico"
Var Existing
Var FinishText
BrandingText "Fintizan   /   Tailor Shop"
InstallColors 7A1F3D FBF6EE
!define MUI_WELCOMEFINISHPAGE_BITMAP "tailoring.bmp"
!define MUI_WELCOMEPAGE_TITLE "Welcome to Fintizan Tailor"
!define MUI_WELCOMEPAGE_TEXT "Set up your shop on this PC.$\r$\n$\r$\nSetup installs the application, local database and backup service. Allow a few minutes for the first startup.$\r$\n$\r$\nIf you are updating, close active counter sessions first. Your shop records stay in place."
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_PRE CheckUpgrade
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE ValidateLocation
!define MUI_DIRECTORYPAGE_TEXT_TOP "Select a fixed drive with Windows file permissions for a Fintizan Tailor folder or choose a folder up to 50 characters long. Choose your previous folder to reopen existing records. A different folder starts a separate database."
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_INSTFILESPAGE_TITLE "Preparing your shop"
!define MUI_INSTFILESPAGE_SUBTITLE "Keep this window open while setup unpacks files and checks the local service."
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_TITLE "Your shop server is ready"
!define MUI_FINISHPAGE_TEXT "$FinishText"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!define MUI_FINISHPAGE_RUN_TEXT "Open Fintizan Tailor in my browser"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetRegView 64
  ReadRegStr $Existing HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "InstallLocation"
  StrCmp $Existing "" 0 useExisting
  ReadRegStr $0 HKLM "SYSTEM\CurrentControlSet\Services\FintizanTailor" "ImagePath"
  StrCmp $0 "" done
  StrCpy $Existing "$PROGRAMFILES64\Fintizan Tailor"
useExisting:
  StrCpy $INSTDIR $Existing
done:
FunctionEnd
Function ExpandDrive
  StrCpy $0 $INSTDIR 2
  StrCpy $1 $0 1 1
  StrCmp $1 ":" 0 done
  StrCmp $INSTDIR "$0" expand
  StrCmp $INSTDIR "$0\" expand done
expand:
  StrCpy $INSTDIR "$0\Fintizan Tailor"
done:
FunctionEnd
Function ValidateLocation
  StrCpy $2 $INSTDIR
  Call ExpandDrive
  StrCmp $2 $INSTDIR checkPath
  SendMessage $mui.DirectoryPage.Directory 0x000C 0 "STR:$INSTDIR"
  MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Setup will use this folder:$\r$\n$INSTDIR$\r$\n$\r$\nClick OK to continue or Cancel to choose another folder." IDOK checkPath
  Abort
checkPath:
  ${DisableX64FSRedirection}
  InitPluginsDir
  File "/oname=$PLUGINSDIR\location.ps1" "location.ps1"
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\location.ps1" -Path "$INSTDIR" -CheckOnly'
  Pop $0
  Pop $1
  ${EnableX64FSRedirection}
  StrCmp $0 0 done
  MessageBox MB_ICONEXCLAMATION "Please choose another installation folder.$\r$\n$\r$\n$1"
  Abort
done:
FunctionEnd
Function CheckUpgrade
  StrCmp $Existing "" +2
  Abort
FunctionEnd
Function Launch
  Exec '"$SYSDIR\explorer.exe" "$DESKTOP\Fintizan Tailor.lnk"'
FunctionEnd
Section
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "64-bit Windows is required."
    Abort
  ${EndIf}
  ${DisableX64FSRedirection}
  SetShellVarContext all
  Call ExpandDrive
  InitPluginsDir
  File "/oname=$PLUGINSDIR\location.ps1" "location.ps1"
  DetailPrint "Checking the installation folder..."
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\location.ps1" -Path "$INSTDIR"'
  Pop $0
  Pop $1
  StrCmp $0 0 valid
  DetailPrint "$1"
  MessageBox MB_ICONSTOP "Cannot use this folder.$\r$\n$1" /SD IDOK
  SetErrorLevel 1
  Abort
valid:

  DetailPrint "Copying the application package..."
  SetOutPath "$INSTDIR"
  File /oname=package.zip "${PAYLOAD}"
  File "install.ps1"
  StrCpy $1 ""
  IfSilent 0 +2
  StrCpy $1 "-Silent"
  DetailPrint "Preparing the database and shop service..."
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\install.ps1" $1'
  Pop $0
  StrCmp $0 "0" success
  MessageBox MB_ICONSTOP "Setup failed. See $INSTDIR\install.log" /SD IDOK
  SetErrorLevel 1
  Abort
success:
  Delete "$INSTDIR\package.zip"
  CreateDirectory "$SMPROGRAMS\Fintizan"
  CreateShortcut "$DESKTOP\Fintizan Tailor.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\current\launch.ps1"' "$INSTDIR\current\suit.ico"
  CreateShortcut "$SMPROGRAMS\Fintizan\Fintizan Tailor.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\current\launch.ps1"' "$INSTDIR\current\suit.ico"
  CreateShortcut "$SMPROGRAMS\Fintizan\Manage shop server.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\current\manage.ps1"' "$INSTDIR\current\suit.ico"
  CreateShortcut "$SMPROGRAMS\Fintizan\Fintizan first sign-in.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\current\manage.ps1" -FirstSignIn' "$INSTDIR\current\suit.ico"
  SetRegView 64
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "DisplayName" "Fintizan Tailor"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "Publisher" "Fintizan"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "DisplayVersion" "1.0.0"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "DisplayIcon" "$INSTDIR\current\suit.ico"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  StrCpy $FinishText "Use your existing account to sign in. Your shop files are in $INSTDIR\Store."
  IfSilent complete
  IfFileExists "$INSTDIR\Store\first.txt" 0 complete
  StrCpy $FinishText "Your private sign-in file is in $INSTDIR\Store\first.txt.$\r$\n$\r$\nOpen Start > Fintizan first sign-in to see your username and password. Change the password at first sign-in."
complete:
SectionEnd
Section "Uninstall"
  ${DisableX64FSRedirection}
  SetShellVarContext all
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\install.ps1" -Remove'
  Pop $0
  StrCmp $0 0 +2
  Abort
  Delete "$DESKTOP\Fintizan Tailor.lnk"
  RMDir /r "$SMPROGRAMS\Fintizan"
  SetRegView 64
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor"
  Delete "$INSTDIR\Uninstall.exe"
SectionEnd
