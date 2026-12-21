Unicode true
SetCompressor /SOLID lzma

!include "MUI2.nsh"

!define APP_NAME "墨稿"
!define APP_EXE "novel-forge.exe"
!define APP_ID "com.novelforge.app"
; 版本号由 scripts/build-installer.ps1 从 package.json 读出后用 /DAPP_VERSION= 传进来。
; 不写死：这里写死过一次 0.1.31，结果 0.1.32 的包还叫 0.1.31，装完版本显示对不上。
!ifndef APP_VERSION
!define APP_VERSION "0.0.0"
!endif
!ifndef APP_VERSION4
!define APP_VERSION4 "0.0.0.0"
!endif

Name "${APP_NAME}"
OutFile "..\dist-installer\${APP_NAME}_${APP_VERSION}_x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_NAME}" "InstallDir"
RequestExecutionLevel user

VIProductVersion "${APP_VERSION4}"
VIAddVersionKey /LANG=2052 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=2052 "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" ""

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "安装完成后运行 ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

; WebView2 缺失的话程序开了也是白窗口，装之前先拦住
Function CheckWebView2
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" 0 done
  ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" 0 done
  ReadRegStr $0 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" missing done
missing:
  MessageBox MB_ICONSTOP "缺少 Microsoft Edge WebView2 运行时，${APP_NAME} 无法启动。$\r$\n$\r$\n请先安装 WebView2（Windows 11 与新版 Windows 10 通常已自带），然后重新运行本安装程序。"
  Abort
done:
FunctionEnd

Function .onInit
  ; 应用内自更新：先关闭可能仍在运行的旧实例，释放 exe 文件占用与单实例端口锁
  nsExec::Exec 'taskkill /F /IM novel-forge.exe'
  Pop $0
  Sleep 2000
  Call CheckWebView2
FunctionEnd

Section "主程序" SecMain
  SetShellVarContext current

  SetOutPath "$INSTDIR"
  ; 旧实例偶发未退净，运行中的 exe 不能直接覆盖；Windows 允许重命名运行中的 exe，先改名再写新文件
  IfFileExists "$INSTDIR\${APP_EXE}" 0 skipRename
    Rename "$INSTDIR\${APP_EXE}" "$INSTDIR\${APP_EXE}.old"
  skipRename:
  File "..\src-tauri\target\release\novel-forge.exe"
  Delete "$INSTDIR\${APP_EXE}.old"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"

  WriteRegStr HKCU "Software\${APP_NAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\${APP_NAME}" "Version" "${APP_VERSION}"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "Publisher" "novel-forge"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoRepair" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "EstimatedSize" 9380

  ; 安装态：用户自己双击安装包 = fresh，下次启动落登录页；
  ; 应用内自更新走 /S = update，登录态和刚才那一页都留着。
  ; 程序启动时读一次就删（见 src-tauri/src/lib.rs 的 take_install_mode），不会重复生效。
  CreateDirectory "$LOCALAPPDATA\${APP_ID}"
  FileOpen $9 "$LOCALAPPDATA\${APP_ID}\install-mode.txt" w
  IfSilent nfModeUpdate
    FileWrite $9 "fresh"
    Goto nfModeDone
  nfModeUpdate:
    FileWrite $9 "update"
  nfModeDone:
  FileClose $9

  ; 静默安装（应用内自更新）完成后自动拉起新版；非静默走 finish page 的 MUI_FINISHPAGE_RUN
  IfSilent silentLaunch
    Goto endLaunch
  silentLaunch:
    Exec '"$INSTDIR\${APP_EXE}"'
  endLaunch:
SectionEnd

Section "Uninstall"
  SetShellVarContext current

  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
  DeleteRegKey HKCU "Software\${APP_NAME}"

  ; 稿件数据在 %LOCALAPPDATA%\com.novelforge.app，卸载默认保留；
  ; 静默卸载（/S）一律保留，避免脚本化卸载误删稿子
  IfSilent keepData
  MessageBox MB_YESNO|MB_ICONQUESTION "是否一并删除本机的稿件数据？$\r$\n$\r$\n选“否”会保留，重装后还能继续写。" IDNO keepData
  RMDir /r "$LOCALAPPDATA\${APP_ID}"
keepData:
SectionEnd
