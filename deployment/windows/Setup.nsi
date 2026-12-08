Unicode true
RequestExecutionLevel admin

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "x64.nsh"

!define PRODUCT "工业化工程管理平台"
!define APPKEY "Software\IEMP\Platform"
!define UNINSTALLKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\IEMPPlatform"
Name "${PRODUCT}"
OutFile "${OUTPUT}"
InstallDir "$PROGRAMFILES64\IEMP"
SetCompressor zlib
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "1.0.2026.1208"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "FileDescription" "IEMP Windows Server x64 Setup"
VIAddVersionKey "FileVersion" "1.0.2026.1208"
VIAddVersionKey "ProductVersion" "1.0.2026.1208"

Var Port
Var Lan
Var PortBox
Var LanBox
Var Mutex

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_TEXT "服务已启动，服务器重启后也会自动启动。$\r$\n$\r$\n首次安装已自动载入原始业务数据，默认管理员账号为 admin，初始密码为 abc123123。登录后请通过右上角「账号管理」或「系统设置」修改密码并新增普通用户。开始菜单中的平台快捷方式可在服务器本机打开网页。"
!insertmacro MUI_PAGE_WELCOME
Page custom SettingsPage SaveSettings
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro AcquireMutex
    System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Global\IEMPPlatformSetup") p .r0 ?e'
    Pop $1
    StrCpy $Mutex $0
    ${If} $Mutex == 0
    ${OrIf} $1 == 183
        MessageBox MB_ICONSTOP|MB_OK "另一个平台安装或卸载进程正在运行。" /SD IDOK
        SetErrorLevel 9
        Quit
    ${EndIf}
!macroend

Function .onInit
    !insertmacro AcquireMutex
    ${IfNot} ${IsNativeAMD64}
        MessageBox MB_ICONSTOP|MB_OK "此安装包需要 Windows x64。" /SD IDOK
        SetErrorLevel 10
        Quit
    ${EndIf}
    SetRegView 64
    SetShellVarContext all
    StrCpy $INSTDIR "$PROGRAMFILES64\IEMP"
    ReadRegStr $Port HKLM "${APPKEY}" "Port"
    ${If} $Port == ""
        StrCpy $Port 8000
    ${EndIf}
    ReadRegStr $Lan HKLM "${APPKEY}" "Lan"
    ${If} $Lan == ""
        StrCpy $Lan 0
    ${EndIf}
FunctionEnd

Function SettingsPage
    !insertmacro MUI_HEADER_TEXT "服务器访问设置" "选择服务端口与访问范围。"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
        Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 12u "HTTP 端口（1–65535）"
    Pop $0
    ${NSD_CreateText} 0 15u 35% 14u "$Port"
    Pop $PortBox
    ${NSD_CreateCheckbox} 0 41u 100% 13u "允许同网段的同事通过公司内网访问"
    Pop $LanBox
    ${If} $Lan == 1
        ${NSD_Check} $LanBox
    ${EndIf}
    ${NSD_CreateLabel} 0 62u 100% 40u "勾选后，安装程序会在域和专用防火墙配置文件下为本地子网放行该端口。不勾选时，服务只接受服务器本机的连接。"
    Pop $0
    nsDialogs::Show
FunctionEnd

Function SaveSettings
    ${NSD_GetText} $PortBox $Port
    IntOp $0 $Port + 0
    StrCmp $Port $0 check_range invalid
check_range:
    ${If} $0 < 1
    ${OrIf} $0 > 65535
        Goto invalid
    ${EndIf}
    ${NSD_GetState} $LanBox $Lan
    Return
invalid:
    MessageBox MB_ICONEXCLAMATION|MB_OK "请输入 1 至 65535 之间的端口号。"
    Abort
FunctionEnd

Section "安装平台"
    InitPluginsDir
    ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
    ReadRegDWORD $1 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Minor"
    ReadRegDWORD $2 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Bld"
    IntOp $1 $1 * 100000
    IntOp $1 $1 + $2
    ${If} $0 != 1
    ${OrIf} $1 < ${REDIST_BUILD}
        SetOutPath "$PLUGINSDIR"
        File "${REDIST}"
        DetailPrint "正在安装 Microsoft Visual C++ x64 运行库…"
        ClearErrors
        ExecWait '"$PLUGINSDIR\vc_redist.x64.exe" /install /quiet /norestart' $0
        IfErrors redist_launch_failed
        ${If} $0 == 3010
            SetRebootFlag true
        ${ElseIf} $0 != 0
            MessageBox MB_ICONSTOP|MB_OK "Microsoft Visual C++ 运行库安装失败（$0）。" /SD IDOK
            SetErrorLevel 11
            Quit
        ${EndIf}
    ${EndIf}

    Goto stage_payload
redist_launch_failed:
    MessageBox MB_ICONSTOP|MB_OK "无法启动 Microsoft Visual C++ 运行库安装程序。" /SD IDOK
    SetErrorLevel 11
    Quit

stage_payload:
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i .r0'
    ${If} $0 != -1
        IntOp $0 $0 & 0x400
        ${If} $0 != 0
            MessageBox MB_ICONSTOP|MB_OK "安装目录不能是符号链接或目录联接。" /SD IDOK
            SetErrorLevel 12
            Quit
        ${EndIf}
    ${EndIf}
    SetOutPath "$INSTDIR"
    File "configure.ps1"
    File "Windows Server 部署说明.txt"
    File "IEMP-Windows-Server-部署与操作手册.md"
    ${DisableX64FSRedirection}
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\configure.ps1" -Action Stage'
    Pop $0
    ${EnableX64FSRedirection}
    ${If} $0 != 0
        MessageBox MB_ICONSTOP|MB_OK "无法准备安装目录。请查看本窗口详细信息。" /SD IDOK
        SetErrorLevel 12
        Quit
    ${EndIf}
    SetOutPath "$INSTDIR\staging"
    File /r "${PAYLOAD}\*"
    SetOutPath "$INSTDIR"
    ${DisableX64FSRedirection}
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\configure.ps1" -Action Install -Port $Port -Lan $Lan'
    Pop $0
    ${EnableX64FSRedirection}
    ${If} $0 != 0
        MessageBox MB_ICONSTOP|MB_OK "平台安装未完成。请查看本窗口详细信息和 %ProgramData%\IEMP\logs（如已创建）。" /SD IDOK
        SetErrorLevel 12
        Quit
    ${EndIf}

    WriteUninstaller "$INSTDIR\Uninstall.exe"
    WriteRegStr HKLM "${APPKEY}" "Port" "$Port"
    WriteRegStr HKLM "${APPKEY}" "Lan" "$Lan"
    WriteRegStr HKLM "${UNINSTALLKEY}" "DisplayName" "${PRODUCT}"
    WriteRegStr HKLM "${UNINSTALLKEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
    WriteRegStr HKLM "${UNINSTALLKEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKLM "${UNINSTALLKEY}" "DisplayVersion" "1.0.2026.1208"
    WriteRegDWORD HKLM "${UNINSTALLKEY}" "NoModify" 1
    WriteRegDWORD HKLM "${UNINSTALLKEY}" "NoRepair" 1
    CreateDirectory "$SMPROGRAMS\${PRODUCT}"
    WriteINIStr "$SMPROGRAMS\${PRODUCT}\打开平台.url" "InternetShortcut" "URL" "http://127.0.0.1:$Port/"
    CreateShortCut "$SMPROGRAMS\${PRODUCT}\部署说明.lnk" "$INSTDIR\Windows Server 部署说明.txt"
SectionEnd

Function un.onInit
    !insertmacro AcquireMutex
    SetRegView 64
    SetShellVarContext all
    StrCpy $INSTDIR "$PROGRAMFILES64\IEMP"
FunctionEnd

Section "Uninstall"
    ${DisableX64FSRedirection}
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\configure.ps1" -Action Uninstall'
    Pop $0
    ${EnableX64FSRedirection}
    ${If} $0 != 0
        MessageBox MB_ICONSTOP|MB_OK "卸载未完成。请查看详细信息。" /SD IDOK
        SetErrorLevel 13
        Quit
    ${EndIf}
    Delete "$SMPROGRAMS\${PRODUCT}\打开平台.url"
    Delete "$SMPROGRAMS\${PRODUCT}\部署说明.lnk"
    RMDir "$SMPROGRAMS\${PRODUCT}"
    Delete "$INSTDIR\configure.ps1"
    Delete "$INSTDIR\Windows Server 部署说明.txt"
    Delete "$INSTDIR\IEMP-Windows-Server-部署与操作手册.md"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir /r "$PROGRAMFILES64\IEMP\payload"
    RMDir /r "$PROGRAMFILES64\IEMP\staging"
    RMDir /r "$PROGRAMFILES64\IEMP\previous"
    RMDir "$INSTDIR"
    DeleteRegKey HKLM "${UNINSTALLKEY}"
SectionEnd
