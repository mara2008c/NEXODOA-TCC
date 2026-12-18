Set-Location -LiteralPath 'C:\Users\maria\Documents\NexoDoa-Mari'

Write-Output '=== PHP ==='
& 'C:\xampp\php\php.exe' -v
& 'C:\xampp\php\php.exe' -m | Select-String -Pattern 'pdo_mysql|pdo_sqlite'

Write-Output '=== Composer ==='
Get-ChildItem -Path 'C:\xampp','C:\ProgramData',$env:APPDATA -Filter 'composer*' -Recurse -ErrorAction SilentlyContinue |
  Select-Object -First 20 -Property FullName

Write-Output '=== MySQL ==='
& 'C:\xampp\mysql\bin\mysql.exe' --version

Write-Output '=== Backup SQLite ==='
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = "nexodoa-backup-$stamp.db"
Copy-Item -LiteralPath 'nexodoa.db' -Destination $backup
Get-FileHash -LiteralPath $backup -Algorithm SHA256 |
  Format-Table -AutoSize Algorithm,Hash,Path

Write-Output '=== Inventario SQLite ==='
node .\diagnostico-sqlite.js
