Write-Output '=== Composer no PATH ==='
Get-Command composer -All -ErrorAction SilentlyContinue | Select-Object -Property Source

Write-Output '=== Composer em perfis locais ==='
Get-ChildItem -Path 'C:\Users\maria' -Filter 'composer*' -Recurse -ErrorAction SilentlyContinue |
  Select-Object -First 20 -Property FullName

Write-Output '=== MariaDB/MySQL ==='
& 'C:\xampp\mysql\bin\mysql.exe' '-uroot' '-e' 'SELECT VERSION() AS versao, CURRENT_DATABASE() AS banco;'
