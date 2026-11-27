' Run the Karaoke server without a console window.
' Used by the "HomYai Karaoke Server" scheduled task and by the watchdog.
Option Explicit
Dim shell, fso, folder, libRoot, node, command, runtimeDir, logFile, log
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
node = shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"

libRoot = "G:\KaraokeData\Songs"
If fso.FolderExists(libRoot) Then shell.Environment("PROCESS").Item("KARAOKE_LIBRARY_ROOT") = libRoot

runtimeDir = folder & "\runtime"
If Not fso.FolderExists(runtimeDir) Then fso.CreateFolder runtimeDir
Set log = fso.OpenTextFile(runtimeDir & "\autostart.log", 8, True)
log.WriteLine Now & " launching " & node & " server.mjs"
log.Close

shell.CurrentDirectory = folder
command = Chr(34) & node & Chr(34) & " " & Chr(34) & folder & "\server.mjs" & Chr(34)
shell.Run command, 0, False
WScript.Quit 0
