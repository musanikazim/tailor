Unicode True
!include "x64.nsh"
!include "LogicLib.nsh"
Name "Fintizan Tailor"
OutFile "${OUTPUT}"
RequestExecutionLevel admin
InstallDir "$PROGRAMFILES64\Fintizan Tailor"
SetCompress off
ShowInstDetails show
Page instfiles
Section
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "64-bit Windows is required."
    Abort
  ${EndIf}
  ${DisableX64FSRedirection}
  SetShellVarContext all
  StrCpy $INSTDIR "$PROGRAMFILES64\Fintizan Tailor"
  SetOutPath "$INSTDIR"
  File /oname=package.zip "${PAYLOAD}"
  File "install.ps1"
  StrCpy $1 ""
  IfSilent 0 +2
  StrCpy $1 "-Silent"
  DetailPrint "Setting up Fintizan and checking the local services..."
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\install.ps1" $1'
  Pop $0
  StrCmp $0 "0" success
  MessageBox MB_ICONSTOP "Setup failed. See $INSTDIR\install.log" /SD IDOK
  SetErrorLevel 1
  Abort
success:
  Delete "$INSTDIR\package.zip"
  CreateDirectory "$SMPROGRAMS\Fintizan"
  CreateShortcut "$DESKTOP\Fintizan Tailor.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\current\launch.ps1"' "$INSTDIR\current\node.exe"
  CopyFiles /SILENT "$DESKTOP\Fintizan Tailor.lnk" "$SMPROGRAMS\Fintizan"
  CreateShortcut "$SMPROGRAMS\Fintizan\Manage shop server.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\current\manage.ps1"'
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  SetRegView 64
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "DisplayName" "Fintizan Tailor"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\FintizanTailor" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  IfSilent +2
  Exec '"$SYSDIR\explorer.exe" "$DESKTOP\Fintizan Tailor.lnk"'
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
