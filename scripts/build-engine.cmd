@echo off
setlocal enabledelayedexpansion
rem ---------------------------------------------------------------------------
rem Script: build-engine.cmd
rem Purpose: Builds engine\si_engine.dll and, along the way, System Informer's
rem          phlib from the submodule. Needs Visual Studio with the "Desktop
rem          development with C++" workload (CMake and Ninja bundled with VS).
rem Usage:   scripts\build-engine.cmd [Release^|Debug] [--no-copy]
rem          --no-copy skips updating src-tauri\resources\si_engine.dll.
rem ---------------------------------------------------------------------------
set "ROOT=%~dp0.."
set "CONFIG=%~1"
if "%CONFIG%"=="" set "CONFIG=Release"
if /i "%CONFIG%"=="--no-copy" (set "CONFIG=Release" & set "NOCOPY=1")
if /i "%~2"=="--no-copy" set "NOCOPY=1"
pushd "%ROOT%" || exit /b 1

if not exist "third_party\systeminformer\phlib\CMakeLists.txt" (
    echo [engine] System Informer sources are missing. Run: git submodule update --init --recursive
    popd & exit /b 1
)

rem ---- Locate Visual Studio ------------------------------------------------
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" set "VSWHERE=%ProgramFiles%\Microsoft Visual Studio\Installer\vswhere.exe"
set "VSINSTALL="
if exist "%VSWHERE%" (
    for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
)
if defined VSINSTALLDIR if not defined VSINSTALL set "VSINSTALL=%VSINSTALLDIR%"
if not defined VSINSTALL (
    echo [engine] Visual Studio with the C++ toolset was not found.
    popd & exit /b 1
)
if not exist "%VSINSTALL%\VC\Auxiliary\Build\vcvarsall.bat" (
    echo [engine] vcvarsall.bat is missing under "%VSINSTALL%".
    popd & exit /b 1
)

rem ---- Environment: compiler, SDK, plus the CMake and Ninja that ship with VS ----
call "%VSINSTALL%\VC\Auxiliary\Build\vcvarsall.bat" amd64 >nul
if errorlevel 1 ( popd & exit /b 1 )
set "PATH=%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VSINSTALL%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
where cmake >nul 2>nul || (echo [engine] cmake not found. & popd & exit /b 1)
where ninja >nul 2>nul || (echo [engine] ninja not found. & popd & exit /b 1)

rem ---- Configure and build -------------------------------------------------
set "BUILDDIR=build\engine-%CONFIG%"
echo [engine] configuring %CONFIG% in %BUILDDIR% ...
cmake -G Ninja -S . -B "%BUILDDIR%" --toolchain "cmake\toolchain\msvc-amd64.cmake" -DCMAKE_BUILD_TYPE=%CONFIG%
if errorlevel 1 ( popd & exit /b 1 )

echo [engine] building ...
cmake --build "%BUILDDIR%" --parallel
if errorlevel 1 ( popd & exit /b 1 )

if not exist "%BUILDDIR%\bin\si_engine.dll" (
    echo [engine] build finished but si_engine.dll is missing.
    popd & exit /b 1
)

if defined NOCOPY (
    echo [engine] done: %BUILDDIR%\bin\si_engine.dll
) else (
    if not exist "src-tauri\resources" mkdir "src-tauri\resources"
    copy /y "%BUILDDIR%\bin\si_engine.dll" "src-tauri\resources\si_engine.dll" >nul
    echo [engine] done: %BUILDDIR%\bin\si_engine.dll -^> src-tauri\resources\si_engine.dll
)

popd & exit /b 0
