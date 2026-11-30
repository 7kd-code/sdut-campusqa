Unicode true
RequestExecutionLevel user
Name "校务通"
OutFile "..\发布版\CampusQA-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\CampusQA"
SetCompressor /SOLID lzma
ShowInstDetails nevershow
!include "MUI2.nsh"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchApp
!define MUI_FINISHPAGE_RUN_TEXT "打开校务通"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /oname=CampusQA.html "..\发布版\index.html"
  CreateShortcut "$SMPROGRAMS\校务通.lnk" "$INSTDIR\CampusQA.html"
  CreateShortcut "$DESKTOP\校务通.lnk" "$INSTDIR\CampusQA.html"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusQA" "DisplayName" "校务通"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusQA" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusQA" "DisplayVersion" "1.0.0"
SectionEnd
Function LaunchApp
  ExecShell "open" "$INSTDIR\CampusQA.html"
FunctionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\校务通.lnk"
  Delete "$SMPROGRAMS\校务通.lnk"
  Delete "$INSTDIR\CampusQA.html"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusQA"
SectionEnd
