Get-CimInstance Win32_Process -Filter "Name='node.exe' or Name='mnote.exe' or Name='mdynote.exe'" |
  Where-Object { $_.CommandLine -like '*markdown_note_editor*' -or $_.Name -eq 'mnote.exe' -or $_.Name -eq 'mdynote.exe' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
Get-Process mnote,mdynote -ErrorAction SilentlyContinue | Select-Object Id
