; mdynote 安装器自定义页：可选地把 mdynote 注册为 Markdown 编辑器的“打开方式”入口。
; 只写 HKCU，不修改 .md/.markdown 的默认关联，也不写 .md 的默认 ProgID。

!include "LogicLib.nsh"
!include "nsDialogs.nsh"

LangString MDYNOTE_ASSOC_PAGE_TITLE 2052 "Markdown 编辑器"
LangString MDYNOTE_ASSOC_PAGE_TITLE 1033 "Markdown editor"
LangString MDYNOTE_ASSOC_PAGE_DESC 2052 "选择是否让 mdynote 出现在 Markdown 文件的“打开方式”中。"
LangString MDYNOTE_ASSOC_PAGE_DESC 1033 "Choose whether mdynote should appear in the Open with list for Markdown files."
LangString MDYNOTE_ASSOC_OPTION 2052 "将 mdynote 注册为受支持的 Markdown 编辑器（.md / .markdown）"
LangString MDYNOTE_ASSOC_OPTION 1033 "Register mdynote as a supported Markdown editor (.md / .markdown)"
LangString MDYNOTE_ASSOC_NOTE 2052 "只添加“打开方式”入口，不会自动修改当前默认程序。之后可以在 Windows 的“打开方式”或“默认应用”里选择 mdynote。"
LangString MDYNOTE_ASSOC_NOTE 1033 "This only adds mdynote to the Open with list. It does not change the current default. You can choose mdynote later in Open with or Default apps."

Var MdynoteFileAssocCheckbox
Var MdynoteFileAssocState
Var MdynoteFileAssocShown

Function MdynoteFileAssocPage
  ; 静默安装和被动安装不显示页面；交互安装才让用户选择。
  IfSilent mdynote_file_assoc_skip
  ${GetOptions} $CMDLINE "/P" $R0
  ${IfNot} ${Errors}
    Goto mdynote_file_assoc_skip
  ${EndIf}

  StrCpy $MdynoteFileAssocShown 1
  !insertmacro MUI_HEADER_TEXT "$(MDYNOTE_ASSOC_PAGE_TITLE)" "$(MDYNOTE_ASSOC_PAGE_DESC)"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateCheckbox} 0 0 100% 14u "$(MDYNOTE_ASSOC_OPTION)"
  Pop $MdynoteFileAssocCheckbox
  ReadRegStr $0 HKCU "Software\mdynote" "MarkdownEditor"
  ${If} $0 == "1"
    ${NSD_Check} $MdynoteFileAssocCheckbox
  ${Else}
    ${NSD_Uncheck} $MdynoteFileAssocCheckbox
  ${EndIf}
  ${NSD_CreateLabel} 0 24u 100% 50u "$(MDYNOTE_ASSOC_NOTE)"
  Pop $0
  nsDialogs::Show
  Goto mdynote_file_assoc_done

  mdynote_file_assoc_skip:
    Abort
  mdynote_file_assoc_done:
FunctionEnd

Function MdynoteFileAssocLeave
  ${NSD_GetState} $MdynoteFileAssocCheckbox $MdynoteFileAssocState
FunctionEnd

Function MdynoteRegisterMarkdownEditor
  WriteRegStr HKCU "Software\Classes\Applications\mdynote.exe" "FriendlyAppName" "mdynote"
  WriteRegStr HKCU "Software\Classes\Applications\mdynote.exe" "ApplicationCompany" "mdynote"
  WriteRegExpandStr HKCU "Software\Classes\Applications\mdynote.exe\DefaultIcon" "" "$INSTDIR\mdynote.exe,0"
  WriteRegStr HKCU "Software\Classes\Applications\mdynote.exe\shell\open\command" "" "$\"$INSTDIR\mdynote.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\Applications\mdynote.exe\SupportedTypes" ".md" ""
  WriteRegStr HKCU "Software\Classes\Applications\mdynote.exe\SupportedTypes" ".markdown" ""
  WriteRegStr HKCU "Software\mdynote" "MarkdownEditor" "1"
FunctionEnd

Function MdynoteUnregisterMarkdownEditor
  DeleteRegKey HKCU "Software\Classes\Applications\mdynote.exe"
  DeleteRegValue HKCU "Software\mdynote" "MarkdownEditor"
  DeleteRegKey /ifempty HKCU "Software\mdynote"
FunctionEnd

Function un.MdynoteUnregisterMarkdownEditor
  DeleteRegKey HKCU "Software\Classes\Applications\mdynote.exe"
  DeleteRegValue HKCU "Software\mdynote" "MarkdownEditor"
  DeleteRegKey /ifempty HKCU "Software\mdynote"
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  ; 命令行开关：/MDEDITOR 强制注册，/NOMDEDITOR 强制取消。
  ${GetOptions} $CMDLINE "/MDEDITOR" $R0
  ${IfNot} ${Errors}
    Call MdynoteRegisterMarkdownEditor
  ${Else}
    ${GetOptions} $CMDLINE "/NOMDEDITOR" $R0
    ${IfNot} ${Errors}
      Call MdynoteUnregisterMarkdownEditor
    ${Else}
      ${If} $MdynoteFileAssocShown == 1
        ${If} $MdynoteFileAssocState == 1
          Call MdynoteRegisterMarkdownEditor
        ${Else}
          Call MdynoteUnregisterMarkdownEditor
        ${EndIf}
      ${Else}
        ; 静默/被动安装且没有开关时，保留原有选择（升级不丢注册）。
        ReadRegStr $R0 HKCU "Software\mdynote" "MarkdownEditor"
        ${If} $R0 == "1"
          Call MdynoteRegisterMarkdownEditor
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; 升级/更新时卸载旧版本会带 /UPDATE，此时保留注册信息。
  ${If} $UpdateMode <> 1
    Call un.MdynoteUnregisterMarkdownEditor
  ${EndIf}
!macroend
