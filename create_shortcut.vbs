Set WshShell = WScript.CreateObject("WScript.Shell")
Dim objFSO
Set objFSO = CreateObject("Scripting.FileSystemObject")
strCurrentFolder = objFSO.GetParentFolderName(WScript.ScriptFullName)

' Collect unique Desktop folders (SpecialFolders, Profile Desktop, OneDrive Desktop)
Dim dictDesktops
Set dictDesktops = CreateObject("Scripting.Dictionary")

Dim strSpecialDesktop, strUserProfile, strDirectDesktop, strOneDriveDesktop
strSpecialDesktop = WshShell.SpecialFolders("Desktop")
If strSpecialDesktop <> "" And objFSO.FolderExists(strSpecialDesktop) Then
  dictDesktops(strSpecialDesktop) = True
End If

strUserProfile = WshShell.ExpandEnvironmentStrings("%USERPROFILE%")
If strUserProfile <> "" Then
  strDirectDesktop = strUserProfile & "\Desktop"
  If objFSO.FolderExists(strDirectDesktop) Then
    dictDesktops(strDirectDesktop) = True
  End If

  strOneDriveDesktop = strUserProfile & "\OneDrive\Desktop"
  If objFSO.FolderExists(strOneDriveDesktop) Then
    dictDesktops(strOneDriveDesktop) = True
  End If
End If

' Define legacy shortcut names to remove
Dim arrOldNames
arrOldNames = Array( _
  "Amazon Video Creator.lnk", _
  "Amazon Video Creator EXP.lnk", _
  "Amazon Video Creator - Fast.lnk", _
  "Amazon Video Creator (Laptop Edition).lnk", _
  "Amazon Scraper.lnk" _
)

Dim strDesktopPath, strOldName, strOldPath
For Each strDesktopPath In dictDesktops.Keys
  ' Clean legacy shortcuts
  For Each strOldName In arrOldNames
    strOldPath = strDesktopPath & "\" & strOldName
    If objFSO.FileExists(strOldPath) Then
      On Error Resume Next
      objFSO.DeleteFile strOldPath, True
      On Error GoTo 0
    End If
  Next

  ' Create / update Amazon Machine shortcut
  Dim strLnk, oShellLink
  strLnk = strDesktopPath & "\Amazon Machine.lnk"
  Set oShellLink = WshShell.CreateShortcut(strLnk)

  oShellLink.TargetPath = "cmd.exe"
  oShellLink.Arguments = "/c """ & strCurrentFolder & "\run.bat"""
  oShellLink.WindowStyle = 1  ' 1 = Normal window

  Dim strIcon
  strIcon = strCurrentFolder & "\app.ico"
  If objFSO.FileExists(strIcon) Then
    oShellLink.IconLocation = strIcon & ",0"
  Else
    oShellLink.IconLocation = WshShell.ExpandEnvironmentStrings("%SystemRoot%\System32\imageres.dll,187")
  End If

  oShellLink.Description = "Amazon Machine - Ultra-Fast Video Rendering & Mobile App Deep Link Engine"
  oShellLink.WorkingDirectory = strCurrentFolder
  oShellLink.Save
Next

WScript.Echo "Desktop shortcut updated successfully for Amazon Machine."


