$installer = Join-Path $env:TEMP 'composer-setup.php'
Invoke-WebRequest -Uri 'https://getcomposer.org/installer' -OutFile $installer
& 'C:\xampp\php\php.exe' $installer '--install-dir=C:\xampp\php' '--filename=composer.bat'
Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
& 'C:\xampp\php\composer.bat' '--version'
