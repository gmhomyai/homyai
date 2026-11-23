' Run the Karaoke server without a console window for the logon scheduled task.
Option Explicit
Dim shell, fso, folder, node, command, result
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
node = shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
shell.CurrentDirectory = folder
command = Chr(34) & node & Chr(34) & " " & Chr(34) & folder & "\server.mjs" & Chr(34)
result = shell.Run(command, 0, True)
WScript.Quit result
