@echo off
chcp 65001 >nul
echo Instalando Decupagem Rapida no Premiere...
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.andre.decupagemrapida"
if not exist "%APPDATA%\Adobe\CEP\extensions" mkdir "%APPDATA%\Adobe\CEP\extensions"
xcopy /E /I /Y "%~dp0com.andre.decupagemrapida" "%DEST%" >nul
for %%v in (9 10 11 12) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
echo.
echo PRONTO. Fecha e abre o Premiere de novo.
echo No Premiere: Janela ^> Extensoes ^> Decupagem Rapida
echo Abre a copia de teste, clica 1-LER, 2 ou EXEMPLO, 3-DECUPAR.
pause
