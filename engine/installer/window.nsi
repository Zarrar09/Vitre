; Vitre's installer as people see it (issues #348 and #375): one window, drawn by the page in page/. It asks
; where Vitre goes and shows how far it is. The work is done by Mozilla's installer, which it carries
; inside, runs without a window of its own, and hands what was chosen in a file.
;
; Vitre starts it itself for an update (issue #381), with /update= and the folder it is in. Then nothing
; is asked: it waits until Vitre has closed, puts the new one in its place, and opens it.
;
; Built by scripts/installer-window.mjs, which gives these: OUT, PAYLOAD, PAGE, PLUGINS, FRAME, ICON,
; VERSION, FILE_VERSION, BUILD, FILES, FILE_COUNT and UNPACKED_KB. BUILD is when this Vitre was built, and
; FILES a list of what has to be in the folder at the end, a line for each: its size|its path. The page calls the functions under "What the page calls".
Unicode true
!addplugindir "${PLUGINS}"

!include FileFunc.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!include TextFunc.nsh
!include WordFunc.nsh
!include x64.nsh

Name "Vitre"
Caption "Vitre"
OutFile "${OUT}"
Icon "${ICON}"
BrandingText " "
ChangeUI IDD_INST "${FRAME}"       ; a window without buttons
XPStyle on
SetCompress off                    ; what is inside is packed already
RequestExecutionLevel user         ; Windows is asked when the folder needs it, see startSetup
ManifestSupportedOS all
ManifestDPIAware true

VIProductVersion "${FILE_VERSION}"
VIAddVersionKey "ProductName" "Vitre"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Vitre Installer"
VIAddVersionKey "LegalCopyright" "Mozilla Public License 2.0"

!define WIDTH 760                  ; of the page, in its own pixels
!define HEIGHT 500
!define EDGE_COLOUR 0x624A46       ; the line around the window, as Windows writes a colour: blue first
!define MAIN_EXE "vitre.exe"
!define APP_PATHS "Software\Microsoft\Windows\CurrentVersion\App Paths\${MAIN_EXE}"
!define NEEDED_MB 400              ; for Vitre in its folder
!define UNPACKING_MB 450           ; for the time of the install, where Windows keeps such files

; How Windows is asked for the rights of an administrator, and what a no is. A test build of this
; window gives others, so that nobody is asked.
!define /ifndef ADMIN_VERB "runas"
!define /ifndef ERROR_REFUSED 1223
!define STILL_RUNNING 258
!define LOOKS 20                   ; at the files at the end, before one counts as missing
!define START_FLAGS 0x540          ; keep the process to wait for, start it now, and no box of Windows' own

Var Folder        ; where Vitre goes
Var Problem       ; why it cannot, or empty: path, room, unpacking
Var There         ; the Vitre that is there, against this one: none, older, same, broken, newer
Var Stage         ; choose, unpack, ask, copy, check, done, failed
Var Updating      ; 1 when Vitre started this for an update
Var Process       ; what runs for this window: the unpacking, then Mozilla's installer
Var DesktopIcon   ; true or false, as chosen
Var StartIcon
Var Unpacked      ; 1 once Mozilla's installer lies ready
Var Log           ; its log, read as it grows
Var Copied        ; files it has written so far
Var Looked        ; how often the files were looked at
Var Taskbar       ; Windows' own bar on the button in the taskbar

Page custom openWindow
!pragma warning disable 8000       ; no page of its own for the work: Mozilla's installer does that
Section
SectionEnd

################################################################################
# Starting

Function .onInit
  StrCpy $Stage "choose"
  ${GetParameters} $R0
  Call readUpdate
  ${If} $Updating == 1
    Return
  ${EndIf}

  ; With other options, for a silent install, this only passes them on.
  ${If} $R0 != ""
    SetSilent silent
    InitPluginsDir
    File "/oname=$PLUGINSDIR\vitre-installer.exe" "${PAYLOAD}"
    ExecWait '"$PLUGINSDIR\vitre-installer.exe" /extractdir=$PLUGINSDIR\files'
    ExecWait '"$PLUGINSDIR\files\setup.exe" $R0' $0    ; or it would always say that it worked
    ${If} ${Errors}
      StrCpy $0 2
    ${EndIf}
    SetErrorLevel $0
    Quit
  ${EndIf}

  Call findFolder
FunctionEnd

; Takes "/update=" and the folder out of the options in $R0. As that has spaces in it all of it comes in
; quotes, where GetOptions does not look. Without a Vitre in the folder this is an install like any other.
Function readUpdate
  StrCpy $0 $R0 1
  ${If} $0 == '"'
    StrCpy $0 $R0 -1 1
  ${Else}
    StrCpy $0 $R0
  ${EndIf}
  StrCpy $1 $0 8
  ${If} $1 == "/update="
    StrCpy $R0 ""
    StrCpy $Folder $0 "" 8
    ${If} ${FileExists} "$Folder\${MAIN_EXE}"
      StrCpy $Updating 1
    ${EndIf}
  ${EndIf}
FunctionEnd

; Where Vitre is already, or else where programs go.
Function findFolder
  SetRegView 64
  ReadRegStr $0 HKCU "${APP_PATHS}" ""
  ${IfNot} ${FileExists} "$0"
    ReadRegStr $0 HKLM "${APP_PATHS}" ""
  ${EndIf}
  ${If} ${FileExists} "$0"
    ${GetParent} "$0" $Folder
  ${Else}
    StrCpy $Folder "$PROGRAMFILES64\Vitre"
  ${EndIf}
FunctionEnd

Function .onGUIInit
  ; No title bar: the picture goes to every edge. Windows 11 rounds the corners when it is asked, and
  ; Windows 10 draws the shadow when a line of the frame is still there. The window stays out of sight
  ; until the page is drawn, or it would flash white.
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -16)i.r0'
  IntOp $0 $0 & 0xFF3FFFFF         ; not WS_CAPTION
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -20)i.r0'
  IntOp $0 $0 & 0xFFFFFCFE         ; no edge of an old dialog either
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -20, i r0)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 2, *i 2, i 4)'
  System::Call '*(i 0, i 0, i 0, i 1)p.r3'
  System::Call 'dwmapi::DwmExtendFrameIntoClientArea(p $HWNDPARENT, p r3)'
  System::Free $3
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i ${EDGE_COLOUR}, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 13, *i 1, i 4)'

  ; The size the page wants, in the middle of the screen.
  System::Call 'user32::GetDpiForSystem()i.r0'
  IntOp $1 ${WIDTH} * $0
  IntOp $1 $1 / 96
  IntOp $2 ${HEIGHT} * $0
  IntOp $2 $2 / 96
  System::Call '*(i, i, i, i)p.r3'
  System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r3, i 0)'
  System::Call '*$3(i.r4, i.r5, i.r8, i.r9)'
  System::Free $3
  IntOp $4 $4 + $8
  IntOp $4 $4 - $1
  IntOp $4 $4 / 2
  IntOp $5 $5 + $9
  IntOp $5 $5 - $2
  IntOp $5 $5 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r4, i r5, i r1, i r2, i 0x34)'
  GetDlgItem $3 $HWNDPARENT 1018
  System::Call 'user32::MoveWindow(p r3, i 0, i 0, i r1, i r2, i 0)'
FunctionEnd

!macro GivePage _NAME
  GetFunctionAddress $0 ${_NAME}
  WebBrowser::RegisterCustomFunction $0 "${_NAME}"
!macroend

Function openWindow
  ; The frame's own buttons. The page has better ones.
  ${For} $1 1 3
    GetDlgItem $0 $HWNDPARENT $1
    ShowWindow $0 ${SW_HIDE}
  ${Next}

  !insertmacro GivePage begin
  !insertmacro GivePage show
  !insertmacro GivePage look
  !insertmacro GivePage browse
  !insertmacro GivePage onlyForMe
  !insertmacro GivePage install
  !insertmacro GivePage progress
  !insertmacro GivePage bar
  !insertmacro GivePage drag
  !insertmacro GivePage minimize
  !insertmacro GivePage open
  !insertmacro GivePage close

  SetOutPath "$PLUGINSDIR\page"
  File "${PAGE}\*.*"
  File "/oname=$PLUGINSDIR\files.txt" "${FILES}"
  SetOutPath "$TEMP"               ; not in there, or it could not be cleared away at the end
  WebBrowser::ShowPage "$PLUGINSDIR\page\index.html"
FunctionEnd

Function .onUserAbort
  ${If} $Stage == "copy"
  ${OrIf} $Stage == "check"
    Abort                          ; half a browser is worse than a moment more
  ${EndIf}
  ${If} $Process != ""
    System::Call 'kernel32::TerminateProcess(p $Process, i 1)'
    System::Call 'kernel32::WaitForSingleObject(p $Process, i 3000)'
  ${EndIf}
  ${If} $Stage == "done"
    SetErrorLevel 0
  ${EndIf}
FunctionEnd

################################################################################
# What the page calls. Each takes one word from the stack and leaves one.

; Gives "version|moves|updating|files", where moves is 0 for people who turned movement off in Windows,
; updating is 1 when Vitre started this, and files is how many there are to install.
Function begin
  Pop $0
  StrCpy $1 1
  System::Call 'user32::SystemParametersInfoW(i 0x1042, i 0, *i .r1, i 0)'
  Push "${VERSION}|$1|$Updating|${FILE_COUNT}"
FunctionEnd

; The page is drawn. While somebody reads it, the unpacking gets ahead.
Function show
  Pop $0
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 13, *i 0, i 4)'
  Call startUnpacking
  Push ""
FunctionEnd

; Sets _YES to 1 when Vitre has a shortcut in a folder of Windows, for this user or for everybody.
!macro HasShortcut _YES _FOLDER
  StrCpy ${_YES} 0
  SetShellVarContext all
  ${If} ${FileExists} "${_FOLDER}\Vitre.lnk"
    StrCpy ${_YES} 1
  ${EndIf}
  SetShellVarContext current
  ${If} ${FileExists} "${_FOLDER}\Vitre.lnk"
    StrCpy ${_YES} 1
  ${EndIf}
!macroend

; Takes a folder, or nothing for the one there is. Gives what is to know about it:
; "folder|there|free MB|problem|desktop|start". there: as $There. desktop and start: Vitre has a shortcut there.
Function look
  Pop $0
  ${If} $0 != ""
    StrCpy $Folder $0
    Call settleFolder
  ${EndIf}
  Call weighFolder
  !insertmacro HasShortcut $1 "$DESKTOP"
  !insertmacro HasShortcut $2 "$SMPROGRAMS"
  Push "$R1|$1|$2"
FunctionEnd

; Windows' own window to pick a folder. Gives the folder, or nothing.
Function browse
  Pop $0
  StrCpy $R0 ""
  System::Call 'ole32::CoCreateInstance(g "{DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}", p 0, i 1, g "{D57C7288-D4AD-4768-BE02-9D969532D960}", *p .r1)i.r0'
  ${If} $0 = 0
    System::Call '$1->9(i 0x868)'                       ; SetOptions: folders, on a drive, that exist
    System::Call '$1->17(w "Where should Vitre go?")'   ; SetTitle
    Push $Folder
    Call existingPart
    Pop $2
    System::Call 'shell32::SHCreateItemFromParsingName(w r2, p 0, g "{43826D1E-E718-42EE-BC55-A1E261C37BFE}", *p .r3)i.r0'
    ${If} $0 = 0
      System::Call '$1->12(p r3)'                       ; SetFolder
      System::Call '$3->2()'
    ${EndIf}
    System::Call '$1->3(p $HWNDPARENT)i.r0'             ; Show
    ${If} $0 = 0
      System::Call '$1->20(*p .r3)i.r0'                 ; GetResult
      ${If} $0 = 0
        System::Call '$3->5(i 0x80058000, *w .R0)'      ; GetDisplayName, as a path
        System::Call '$3->2()'
      ${EndIf}
    ${EndIf}
    System::Call '$1->2()'
  ${EndIf}
  Push $R0
FunctionEnd

; The folder that Windows never has to be asked for.
Function onlyForMe
  Pop $0
  Push "$LOCALAPPDATA\Programs\Vitre"
FunctionEnd

; Takes "desktop,start", each true or false. Gives why it cannot begin, or nothing when it has: path, room,
; unpacking, running, restart.
Function install
  Pop $0
  ${WordFind} "$0" "," "+1" $DesktopIcon
  ${WordFind} "$0" "," "+2" $StartIcon
  Call weighFolder
  StrCpy $R0 $Problem
  ${If} $R0 == ""
    ${If} ${FileExists} "$Folder\${MAIN_EXE}.moz-upgrade"
    ${OrIf} ${FileExists} "$Folder\${MAIN_EXE}.moz-delete"
      StrCpy $R0 "restart"
    ${ElseIf} $Updating != 1       ; or it is closing right now, see progress
      Call isRunning
      Pop $0
      ${If} $0 == 1
        StrCpy $R0 "running"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} $R0 == ""
    StrCpy $Stage "unpack"
    ${If} $Unpacked != 1
    ${AndIf} $Process == ""
      Call startUnpacking          ; there was no room for it before
    ${EndIf}
  ${EndIf}
  Push $R0
FunctionEnd

; Called again and again. Takes it a step further when it can, and gives "stage|percent of the stage|files",
; where files is how many are copied.
; A no to Windows' question gives "refused" once and is back to choosing.
Function progress
  Pop $0
  StrCpy $R0 0
  StrCpy $R1 0
  ${If} $Stage == "unpack"
    Call isUnpacked
    ${If} $Unpacked == 1
      Call isRunning
      Pop $0
      ${If} $0 == 1
        Push "wait|0|0"
        Return
      ${EndIf}
      Push $Folder
      Call existingPart
      Call canWrite
      Pop $0
      ${If} $0 == 1
        Call startSetup
      ${Else}
        StrCpy $Stage "ask"        ; first the page says so: nothing here moves while Windows asks
      ${EndIf}
    ${Else}
      ${GetSize} "$PLUGINSDIR\files" "/S=0K" $1 $2 $3
      IntOp $R0 $1 * 100
      IntOp $R0 $R0 / ${UNPACKED_KB}
    ${EndIf}
  ${ElseIf} $Stage == "ask"
    Call startSetup
    ${If} $Stage == "refused"
      StrCpy $Stage "choose"
      Push "refused|0|0"
      Return
    ${EndIf}
  ${ElseIf} $Stage == "copy"
    Call countCopied
    StrCpy $R1 $Copied
    IntOp $R0 $Copied * 100
    IntOp $R0 $R0 / ${FILE_COUNT}
    Call endOfProcess
    Pop $0
    ${If} $0 == 0
      StrCpy $Stage "check"
      StrCpy $Looked 0
    ${ElseIf} $0 != ""
      StrCpy $Stage "failed"
    ${EndIf}
  ${ElseIf} $Stage == "check"
    StrCpy $R0 100
    Call countThere
    Pop $0
    IntOp $Looked $Looked + 1
    ${If} $0 = ${FILE_COUNT}
      StrCpy $Stage "done"
    ${ElseIf} $Looked >= ${LOOKS}
      StrCpy $Stage "failed"
    ${EndIf}
  ${EndIf}
  ${If} $R0 > 100
    StrCpy $R0 100
  ${EndIf}
  Push "$Stage|$R0|$R1"
FunctionEnd

; Shows how far it is on the button in the taskbar too. Takes a percent, 0 for no bar, done or failed.
Function bar
  Pop $1
  ${If} $Taskbar == ""
    System::Call 'ole32::CoCreateInstance(g "{56FDF344-FD6D-11d0-958A-006097C9A090}", p 0, i 1, g "{EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF}", *p .r2)i.r0'
    ${If} $0 = 0
      StrCpy $Taskbar $2
      System::Call '$Taskbar->3()'                      ; HrInit
    ${EndIf}
  ${EndIf}
  ${If} $Taskbar != ""
    ${If} $1 == "failed"
      System::Call '$Taskbar->10(p $HWNDPARENT, i 4)'   ; SetProgressState: red
    ${ElseIf} $1 == "done"
    ${OrIf} $1 == "0"
      System::Call '$Taskbar->10(p $HWNDPARENT, i 0)'
    ${Else}
      System::Call '$Taskbar->9(p $HWNDPARENT, l r1, l 100)' ; SetProgressValue
    ${EndIf}
  ${EndIf}
  ${If} $1 == "done"
    ; Who went on with something else is told by the button.
    System::Call 'user32::GetForegroundWindow()p.r0'
    ${If} $0 P<> $HWNDPARENT
      System::Call 'user32::FlashWindow(p $HWNDPARENT, i 1)'
    ${EndIf}
  ${EndIf}
  Push ""
FunctionEnd

; The mouse went down on the page where nothing else is, which is the title bar here. Windows moves
; the window from there on, after this has answered.
Function drag
  Pop $0
  System::Call 'user32::ReleaseCapture()'
  System::Call 'user32::PostMessageW(p $HWNDPARENT, i 0xA1, p 2, p 0)'
  Push ""
FunctionEnd

Function minimize
  Pop $0
  ShowWindow $HWNDPARENT ${SW_MINIMIZE}
  Push ""
FunctionEnd

Function open
  Pop $0
  SetOutPath "$Folder"             ; or this window's own files stay in use
  ${If} $Updating == 1
  ${OrIf} $Stage == "choose"       ; the one that was there
    Exec '"$Folder\${MAIN_EXE}"'
  ${Else}
    Exec '"$Folder\${MAIN_EXE}" -first-startup'
  ${EndIf}
  Push ""
  Call close
FunctionEnd

Function close
  Pop $0
  System::Call 'user32::PostMessageW(p $HWNDPARENT, i ${WM_CLOSE}, p 0, p 0)'
  Push ""
FunctionEnd

################################################################################
# The folder

; Puts $Folder in order. In a folder with other things in it, or at the top of a drive, Vitre gets
; one of its own.
Function settleFolder
  System::Call 'kernel32::GetFullPathNameW(w "$Folder", i ${NSIS_MAX_STRLEN}, w .r0, p 0)i.r1'
  ${If} $1 > 0
    StrCpy $Folder $0
  ${EndIf}
  StrCpy $0 $Folder 1 -1
  ${If} $0 == "\"
    StrCpy $Folder $Folder -1
  ${EndIf}
  ${GetFileName} "$Folder" $0
  StrLen $1 $Folder
  ${If} $1 = 2                     ; D:
    StrCpy $Folder "$Folder\Vitre"
  ${ElseIf} $0 != "Vitre"
  ${AndIfNot} ${FileExists} "$Folder\${MAIN_EXE}"
    ${DirState} "$Folder" $1
    ${If} $1 = 1                   ; there, and not empty
      StrCpy $Folder "$Folder\Vitre"
    ${EndIf}
  ${EndIf}
FunctionEnd

; Takes a path and gives as much of it as exists, or nothing.
Function existingPart
  Exch $0
  Push $1
  ${Do}
    ${If} $0 == ""
      ${ExitDo}
    ${EndIf}
    StrCpy $1 $0 1 -1
    ${If} $1 == ":"
      StrCpy $0 "$0\"
    ${EndIf}
    ${If} ${FileExists} "$0\*.*"
      ${ExitDo}
    ${EndIf}
    ${If} $1 == ":"
      StrCpy $0 ""
      ${ExitDo}
    ${EndIf}
    ${GetParent} "$0" $0
  ${Loop}
  Pop $1
  Exch $0
FunctionEnd

; Sets $There. Every Vitre says when it was built, as year, month, day and time in one number. That says
; nothing about its other files, so this one again is only the same when they are all there (issue #457).
Function weighThere
  StrCpy $There "none"
  ${If} ${FileExists} "$Folder\${MAIN_EXE}"
    StrCpy $There "older"
    ReadINIStr $0 "$Folder\application.ini" "App" "BuildID"
    ClearErrors
    System::Int64Op $0 > ${BUILD}
    Pop $1
    ${If} $0 == ${BUILD}
      StrCpy $There "same"
      Call countThere
      Pop $0
      ${If} $0 <> ${FILE_COUNT}
        StrCpy $There "broken"
      ${EndIf}
    ${ElseIf} $1 = 1
      StrCpy $There "newer"
    ${EndIf}
  ${EndIf}
FunctionEnd

; Sets $Problem and $There, and $R1 to what look() gives.
Function weighFolder
  StrCpy $Problem ""
  StrCpy $R3 0                     ; free
  Call weighThere
  Push $Folder
  Call existingPart
  Pop $1
  ${If} $1 == ""
    StrCpy $Problem "path"
  ${Else}
    Push $1
    Call freeRoom
    Pop $R3
    Push $TEMP
    Call freeRoom
    Pop $2
    ; On one drive it needs room for both.
    StrCpy $3 ${NEEDED_MB}
    ${GetRoot} "$1" $4
    ${GetRoot} "$TEMP" $5
    ${If} $4 == $5
    ${AndIf} $Unpacked != 1
      IntOp $3 $3 + ${UNPACKING_MB}
    ${EndIf}
    ${If} $R3 < $3
    ${AndIf} $There == "none"
      StrCpy $Problem "room"
    ${ElseIf} $2 < ${UNPACKING_MB}
    ${AndIf} $Unpacked != 1
      StrCpy $Problem "unpacking"
    ${EndIf}
  ${EndIf}
  StrCpy $R1 "$Folder|$There|$R3|$Problem"
FunctionEnd

; Takes a folder that exists. Gives 1 when files can be made in it without asking Windows.
Function canWrite
  Exch $0
  Push $1
  ClearErrors
  GetTempFileName $1 "$0"
  ${If} ${Errors}
  ${OrIfNot} ${FileExists} "$1"
    StrCpy $0 0
  ${Else}
    Delete "$1"
    StrCpy $0 1
  ${EndIf}
  ClearErrors
  Pop $1
  Exch $0
FunctionEnd

; Takes a folder. Gives the free room there in MB.
Function freeRoom
  Exch $0
  System::Call 'kernel32::GetDiskFreeSpaceExW(w r0, *l .r0, p 0, p 0)'
  System::Int64Op $0 / 1048576
  Pop $0
  Exch $0
FunctionEnd

; Gives 1 when the Vitre in the folder is open. Windows knows who uses a file.
Function isRunning
  StrCpy $4 0
  System::Call 'rstrtmgr::RmStartSession(*i .r1, i 0, w .r2)i.r0'
  ${If} $0 = 0
    System::Call '*(w "$Folder\${MAIN_EXE}")p.r3'
    System::Call 'rstrtmgr::RmRegisterResources(i r1, i 1, p r3, i 0, p 0, i 0, p 0)i.r0'
    System::Call 'rstrtmgr::RmGetList(i r1, *i .r4, *i 0, p 0, *i .r5)i.r0'
    System::Call 'rstrtmgr::RmEndSession(i r1)'
    System::Free $3
  ${EndIf}
  ${If} $4 > 0
    StrCpy $4 1
  ${EndIf}
  Push $4
FunctionEnd

################################################################################
# The work

; Runs a program without a window. VERB is "open", or "runas" to have Windows ask the user for the
; rights of an administrator. Sets $Process, and $0 to 0 or to why it did not start.
!macro Start _VERB _PROGRAM _PARAMETERS
  System::Call '*(i 60, i ${START_FLAGS}, p $HWNDPARENT, w "${_VERB}", w "${_PROGRAM}", w "${_PARAMETERS}", w "$PLUGINSDIR", i 0, p 0, p 0, p 0, p 0, i 0, p 0, p 0)p.r9'
  System::Call 'shell32::ShellExecuteExW(p r9)i.r0 ?e'
  Pop $1
  ${If} $0 = 0
    StrCpy $0 $1
    StrCpy $Process ""
  ${Else}
    StrCpy $0 0
    System::Call '*$9(i, i, p, w, w, w, w, i, p, p, p, p, i, p, p .r8)'
    StrCpy $Process $8
  ${EndIf}
  System::Free $9
!macroend

; Gives nothing while $Process runs, then the number it ended with.
Function endOfProcess
  System::Call 'kernel32::WaitForSingleObject(p $Process, i 0)i.r0'
  ${If} $0 = ${STILL_RUNNING}
    Push ""
  ${Else}
    System::Call 'kernel32::GetExitCodeProcess(p $Process, *i .r1)'
    System::Call 'kernel32::CloseHandle(p $Process)'
    StrCpy $Process ""
    Push $1
  ${EndIf}
FunctionEnd

Function startUnpacking
  Push $TEMP
  Call freeRoom
  Pop $0
  ${If} $0 < ${UNPACKING_MB}
    Return
  ${EndIf}
  File "/oname=$PLUGINSDIR\vitre-installer.exe" "${PAYLOAD}"
  CreateDirectory "$PLUGINSDIR\files"
  !insertmacro Start "open" "$PLUGINSDIR\vitre-installer.exe" "/extractdir=$PLUGINSDIR\files"
FunctionEnd

; Sets $Unpacked when it is, or $Stage to failed.
Function isUnpacked
  ${If} $Unpacked == 1
    Return
  ${EndIf}
  ${If} $Process == ""
    StrCpy $Stage "failed"
    Return
  ${EndIf}
  Call endOfProcess
  Pop $0
  ${If} $0 == ""
    Return
  ${EndIf}
  Delete "$PLUGINSDIR\vitre-installer.exe"
  ${If} $0 = 0
  ${AndIf} ${FileExists} "$PLUGINSDIR\files\setup.exe"
    StrCpy $Unpacked 1
  ${Else}
    StrCpy $Stage "failed"
  ${EndIf}
FunctionEnd

; Mozilla's installer, silent, for which Windows is asked when $Stage is ask. Sets it to copy, refused
; or failed.
Function startSetup
  StrCpy $R5 "$PLUGINSDIR\choices.ini"
  Delete $R5
  FileOpen $0 $R5 w
  FileWriteUTF16LE /BOM $0 "[Install]$\r$\n"   ; or a folder in another alphabet would be lost
  FileClose $0
  ; It knows only the words true and false. For anything else, or nothing, it takes its own choice,
  ; which is to pin itself to the taskbar and to ask for an administrator.
  WriteINIStr $R5 "Install" "InstallDirectoryPath" "$Folder"
  WriteINIStr $R5 "Install" "DesktopShortcut" "$DesktopIcon"
  WriteINIStr $R5 "Install" "StartMenuShortcut" "$StartIcon"
  WriteINIStr $R5 "Install" "PrivateBrowsingShortcut" "$StartIcon"
  WriteINIStr $R5 "Install" "TaskbarShortcut" "false"
  WriteINIStr $R5 "Install" "MaintenanceService" "false"

  StrCpy $Copied 0
  StrCpy $Log ""
  ${If} $Stage == "ask"
    !insertmacro Start "${ADMIN_VERB}" "$PLUGINSDIR\files\setup.exe" "/INI=$R5"
  ${Else}
    !insertmacro Start "open" "$PLUGINSDIR\files\setup.exe" "/INI=$R5"
  ${EndIf}
  ${If} $0 = 0
    StrCpy $Stage "copy"
  ${ElseIf} $0 = ${ERROR_REFUSED}
    StrCpy $Stage "refused"
  ${Else}
    StrCpy $Stage "failed"
  ${EndIf}
FunctionEnd

; Counts the files that the installer's log names. The log is still being written.
Function countCopied
  ${If} $Log == ""
    System::Call 'kernel32::CreateFileW(w "$Folder\install.log", i 0x80000000, i 7, p 0, i 3, i 0, p 0)p.r0'
    ${If} $0 P< 1
      Return
    ${EndIf}
    StrCpy $Log $0
  ${EndIf}
  ${Do}
    ClearErrors
    FileReadUTF16LE $Log $1
    ${If} ${Errors}
      ${ExitDo}
    ${EndIf}
    StrCpy $2 $1 17
    ${If} $2 == "  Installed File:"
      IntOp $Copied $Copied + 1
    ${EndIf}
  ${Loop}
  ClearErrors
FunctionEnd

; Gives how many files of the list are in the folder, each as large as it has to be.
Function countThere
  StrCpy $R2 0
  ClearErrors
  FileOpen $0 "$PLUGINSDIR\files.txt" r
  ${Do}
    FileReadUTF16LE $0 $1
    ${If} ${Errors}
      ${ExitDo}
    ${EndIf}
    ${WordFind} "$1" "|" "+1" $2
    ${WordFind} "$1" "|" "+2" $3
    ${TrimNewLines} "$3" $3
    FileOpen $4 "$Folder\$3" r
    ${IfNot} ${Errors}
      FileSeek $4 0 END $5
      FileClose $4
      ${If} $5 = $2
        IntOp $R2 $R2 + 1
      ${EndIf}
    ${EndIf}
    ClearErrors
  ${Loop}
  FileClose $0
  ClearErrors
  Push $R2
FunctionEnd
