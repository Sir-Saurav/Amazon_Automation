Set WshShell = WScript.CreateObject("WScript.Shell")
strDesktop = WshShell.SpecialFolders("Desktop")

Dim objFSO
Set objFSO = CreateObject("Scripting.FileSystemObject")
strCurrentFolder = objFSO.GetParentFolderName(WScript.ScriptFullName)

' ── Desktop Shortcut: Uses cmd.exe /k to keep window open on errors ──
' /k keeps the console visible so users can see errors instead of the
' window silently closing. The run.bat handles the actual launch logic.
'
' TTS Voice Priority: en-GB-RyanNeural (#1 ALWAYS) → Liam → AndrewMultilingual → Steffan → Andrew → BrianMultilingual
' TTS Timeouts    : 25s per voice attempt, 180s route timeout
' AI Timeouts     : 25s per provider axios, 90s route timeout, 60s client abort
' Hang Fixes      : 20s audio-duration guard, 20s stock-video guard, 10min item cap
' Image Quality   : Regex bugfix — [A-Z0-9_,] (no dot) stops at extension | SL1500 injected | extensionless URLs get ._SL1500_.jpg
' Image Sort      : HQ URL fetched BEFORE resolution detection (no thumbnail bias)
' Batch Auto-Start: Next video auto-starts when previous finishes — no manual click needed
' Script Names    : 1-2 word alias only (e.g. "Seagate Card", "LG Monitor")
' Script Tone     : Conversion-focused — warm, honest, drives the right buyer to act
strLnk = strDesktop & "\Amazon Video Creator.lnk"
Set oShellLink = WshShell.CreateShortcut(strLnk)

oShellLink.TargetPath = "cmd.exe"
oShellLink.Arguments = "/k """ & strCurrentFolder & "\run.bat"""
oShellLink.WindowStyle = 1  ' 1 = Normal window (visible, not minimized)

Dim strIcon
strIcon = strCurrentFolder & "\app.ico"
If objFSO.FileExists(strIcon) Then
  oShellLink.IconLocation = strIcon
Else
  oShellLink.IconLocation = WshShell.ExpandEnvironmentStrings("%SystemRoot%\System32\imageres.dll,187")
End If

oShellLink.Description = "Amazon Video Creator — HD images (regex fix: no ext-eating) | Auto-start batch | Ryan TTS (#1) | Conversion-focused scripts"
oShellLink.WorkingDirectory = strCurrentFolder
oShellLink.Save

MsgBox "Shortcut 'Amazon Video Creator' has been created on your Desktop." & vbCrLf & vbCrLf & _
       "Primary TTS Voice : en-GB-RyanNeural (#1 always)" & vbCrLf & _
       "Voice Fallback    : Liam → AndrewMultilingual → Steffan → Andrew → BrianMultilingual" & vbCrLf & _
       "TTS Timeout       : 25s per voice / 180s route" & vbCrLf & _
       "AI Timeout        : 25s per provider / 90s route / 60s client abort" & vbCrLf & _
       "Hang Fixes        : 20s audio-dur guard | 20s stock-video guard | 10min item cap" & vbCrLf & _
       "Image Quality     : Regex fix — [A-Z0-9_,] char class (no dot) stops at .ext | SL1500 injected | extensionless → ._SL1500_.jpg" & vbCrLf & _
       "Image Sort        : HQ URL fetched before resolution check (no thumbnail bias)" & vbCrLf & _
       "Batch Auto-Start  : Next video auto-starts when previous finishes — no manual click needed" & vbCrLf & _
       "Script Names      : 1-2 word alias only (e.g. 'Seagate Card', 'LG Monitor')" & vbCrLf & _
       "Script Tone       : Conversion-focused — warm, honest, drives the right buyer to act" & vbCrLf & vbCrLf & _
       "Click it to launch the app!", 64, "Shortcut Created"
