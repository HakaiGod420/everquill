' Starts the Everquill server hidden (no console window). Used by the Startup shortcut and for a quick detached launch.
Dim fso, sh, here, node, script
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
node = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(node) Then node = "node.exe"
script = fso.BuildPath(here, "server.mjs")
sh.CurrentDirectory = here
sh.Run """" & node & """ """ & script & """ 8080", 0, False
