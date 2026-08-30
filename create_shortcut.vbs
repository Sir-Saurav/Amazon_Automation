Set WshShell = WScript.CreateObject("WScript.Shell")
strDesktop = WshShell.SpecialFolders("Desktop")

Dim objFSO
Set objFSO = CreateObject("Scripting.FileSystemObject")
strCurrentFolder = objFSO.GetParentFolderName(WScript.ScriptFullName)

' ── Desktop Shortcut: Amazon Machine ──
strLnk = strDesktop & "\Amazon Machine.lnk"
Set oShellLink = WshShell.CreateShortcut(strLnk)

oShellLink.TargetPath = "cmd.exe"
oShellLink.Arguments = "/c """ & strCurrentFolder & "\run.bat"""
oShellLink.WindowStyle = 1  ' 1 = Normal window

Dim strIcon
strIcon = strCurrentFolder & "\app.ico"
If objFSO.FileExists(strIcon) Then
  oShellLink.IconLocation = strIcon
Else
  oShellLink.IconLocation = WshShell.ExpandEnvironmentStrings("%SystemRoot%\System32\imageres.dll,187")
End If

oShellLink.Description = "Amazon Machine — Ultra-Fast Video Rendering & Mobile App Deep Link Engine"
oShellLink.WorkingDirectory = strCurrentFolder
oShellLink.Save

' Remove old legacy shortcut if present
Dim oldLnk
oldLnk = strDesktop & "\Amazon Video Creator.lnk"
If objFSO.FileExists(oldLnk) Then
  On Error Resume Next
  objFSO.DeleteFile oldLnk, True
  On Error GoTo 0
End If

