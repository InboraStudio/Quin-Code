; QuinCode installer additions (included by electron-builder's NSIS script).
;
; Before installing, remove every older QuinCode found in Add/Remove Programs, whether it
; was installed for the current user or for all users, and whatever app id it used.
; electron-builder already replaces an install with the same app id in the same scope;
; this also covers the other scope and builds published as "Quin Code".
; Settings in %APPDATA%\QuinCode are kept: uninstallers never delete them.

!define QC_UNINSTALL_ROOT "Software\Microsoft\Windows\CurrentVersion\Uninstall"

!macro QC_RemoveOld ROOT
    StrCpy $R5 0                        ; enumeration index
    StrCpy $R4 0                        ; uninstallers started (safety cap)
    qc_loop_${ROOT}:
        EnumRegKey $R7 ${ROOT} "${QC_UNINSTALL_ROOT}" $R5
        StrCmp $R7 "" qc_done_${ROOT}
        IntOp $R5 $R5 + 1
        ReadRegStr $R8 ${ROOT} "${QC_UNINSTALL_ROOT}\$R7" "DisplayName"
        StrCpy $R9 $R8 8
        StrCmp $R9 "QuinCode" qc_found_${ROOT}
        StrCpy $R9 $R8 9
        StrCmp $R9 "Quin Code" qc_found_${ROOT} qc_loop_${ROOT}
    qc_found_${ROOT}:
        IntCmp $R4 8 qc_done_${ROOT} 0 qc_done_${ROOT}
        IntOp $R4 $R4 + 1
        ReadRegStr $R9 ${ROOT} "${QC_UNINSTALL_ROOT}\$R7" "QuietUninstallString"
        StrCmp $R9 "" 0 +3
            ReadRegStr $R9 ${ROOT} "${QC_UNINSTALL_ROOT}\$R7" "UninstallString"
            StrCmp $R9 "" qc_loop_${ROOT}
        ReadRegStr $R6 ${ROOT} "${QC_UNINSTALL_ROOT}\$R7" "InstallLocation"
        DetailPrint "Removing $R8"
        ; _?= makes the uninstaller run in place, so ExecWait really waits for it.
        StrCmp $R6 "" 0 +3
            ExecWait '$R9 /S'
            Goto +4
            ExecWait '$R9 /S _?=$R6'
            Delete "$R6\Uninstall *.exe"
            RMDir "$R6"
        ; The entry is gone if it worked: the next one moved up into this index.
        ReadRegStr $R8 ${ROOT} "${QC_UNINSTALL_ROOT}\$R7" "DisplayName"
        StrCmp $R8 "" 0 qc_loop_${ROOT}
            IntOp $R5 $R5 - 1
            Goto qc_loop_${ROOT}
    qc_done_${ROOT}:
!macroend

!macro customInit
    !insertmacro QC_RemoveOld HKCU
    !insertmacro QC_RemoveOld HKLM
!macroend
