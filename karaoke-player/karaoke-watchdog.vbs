' HOMYAI PLAYER watchdog.
' Runs hidden from the logon scheduled task. If server.mjs dies, it relaunches it hidden.
Option Explicit
Dim shell, fso, folder, wmi, procs, launcher, logFile, log
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
launcher = folder & "\auto-start.vbs"
logFile = folder & "\runtime\watchdog.log"

On Error Resume Next
If Not fso.FolderExists(folder & "\runtime") Then fso.CreateFolder folder & "\runtime"
On Error GoTo 0

Set wmi = GetObject("winmgmts:{impersonationLevel=impersonate}!\\.\root\cimv2")

Do
  On Error Resume Next
  Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = 'node.exe' AND CommandLine LIKE '%server.mjs%'")
  If Err.Number = 0 Then
    If procs.Count = 0 Then
      Set log = fso.OpenTextFile(logFile, 8, True)
      log.WriteLine Now & " server.mjs not running - relaunching hidden"
      log.Close
      shell.Run Chr(34) & shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe" & Chr(34) & " " & Chr(34) & launcher & Chr(34), 0, False
    End If
  End If
  Err.Clear
  On Error GoTo 0
  WScript.Sleep 5000
Loop
