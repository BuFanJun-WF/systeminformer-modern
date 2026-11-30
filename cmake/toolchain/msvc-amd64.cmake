#
# Toolchain: si_engine + System Informer phlib, MSVC, x64.
#
# The engine links against phlib, a static library that is part of the System
# Informer tree. To guarantee phlib is compiled exactly the way System Informer
# itself compiles it, this toolchain reuses the upstream flag sets instead of
# inventing its own (third_party/systeminformer/cmake/toolchain/msvc.cmake).
#
# Run from a "x64 Native Tools" prompt or after calling vcvarsall.bat amd64.
#

set(CMAKE_SYSTEM_NAME      Windows)
set(CMAKE_SYSTEM_PROCESSOR AMD64)

set(CMAKE_C_COMPILER   cl)
set(CMAKE_CXX_COMPILER cl)
set(CMAKE_LINKER       link)
set(CMAKE_MC_COMPILER  mc)
set(CMAKE_RC_COMPILER  rc)

set(_si_engine_TOOLCHAIN_DIR "${CMAKE_CURRENT_LIST_DIR}")
get_filename_component(_si_engine_REPO_ROOT "${_si_engine_TOOLCHAIN_DIR}/../.." ABSOLUTE)
set(_si_engine_SI_DEFAULT "${_si_engine_REPO_ROOT}/third_party/systeminformer")

#
# The System Informer source tree. SI_SOURCE_DIR may be passed on the command
# line to point at a checkout elsewhere (e.g. a second worktree).
#
if(NOT DEFINED SI_SOURCE_DIR)
    set(SI_SOURCE_DIR "${_si_engine_SI_DEFAULT}" CACHE PATH "System Informer source tree")
elseif("${SI_SOURCE_DIR}" STREQUAL "auto")
    unset(SI_SOURCE_DIR CACHE)
    set(SI_SOURCE_DIR "${_si_engine_SI_DEFAULT}" CACHE PATH "System Informer source tree")
endif()
set(SI_SOURCE_DIR "${SI_SOURCE_DIR}" CACHE PATH "System Informer source tree")

set(_si_engine_SI_TOOLCHAIN "${SI_SOURCE_DIR}/cmake/toolchain")

if(NOT EXISTS "${_si_engine_SI_TOOLCHAIN}/msvc.cmake")
    message(FATAL_ERROR
        "System Informer sources not found at \"${SI_SOURCE_DIR}\". "
        "Run: git submodule update --init --recursive")
endif()

set(CMAKE_USER_MAKE_RULES_OVERRIDE "${_si_engine_SI_TOOLCHAIN}/override-msvc.cmake")

#
# /Qspectre requires the optional "MSVC Spectre-mitigated libs" VS component.
# Upstream fails the configure when it is missing; here the flag is dropped
# instead so the engine also builds on a stock VS installation.
#
file(TO_CMAKE_PATH "$ENV{VCToolsInstallDir}" _si_engine_vctools_dir)
if(EXISTS "${_si_engine_vctools_dir}/lib/spectre/x64/libcmt.lib")
    set(SI_USE_MSVC_SPECTRE_LIBS ON)
else()
    message(STATUS "si_engine: MSVC Spectre-mitigated libs not installed, building without /Qspectre")
    set(SI_USE_MSVC_SPECTRE_LIBS OFF)
endif()

include("${_si_engine_SI_TOOLCHAIN}/msvc.cmake")

if(NOT SI_USE_MSVC_SPECTRE_LIBS)
    list(REMOVE_ITEM SI_COMPILE_FLAGS_RELEASE_INIT /Qspectre)
endif()

include("${_si_engine_SI_TOOLCHAIN}/finalize-msvc.cmake")

unset(_si_engine_TOOLCHAIN_DIR)
unset(_si_engine_REPO_ROOT)
unset(_si_engine_SI_DEFAULT)
unset(_si_engine_SI_TOOLCHAIN)
unset(_si_engine_vctools_dir)
