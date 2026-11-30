#
# si_engine - the data-collection half of System Informer behind a small C ABI,
# consumed by the Tauri shell in src-tauri/.
#
#   cmake -G Ninja -S . -B build/engine --toolchain cmake/toolchain/msvc-amd64.cmake -DCMAKE_BUILD_TYPE=Release
#   cmake --build build/engine
#
# scripts/build-engine.cmd does this for you (including the vcvarsall dance).
#

cmake_minimum_required(VERSION 3.30.0 FATAL_ERROR)

project(si_engine C CXX)

if(NOT MSVC)
    message(FATAL_ERROR "si_engine is built with MSVC; use cmake/toolchain/msvc-amd64.cmake")
endif()

list(APPEND CMAKE_MODULE_PATH "${CMAKE_CURRENT_SOURCE_DIR}/cmake")
include(SiPhlib)

set(SI_ENGINE_VERSION "0.1.0" CACHE STRING "si_engine version")

# Same as upstream: keep paths embedded in debug info short.
if(MSVC_NOT_CLANG AND CMAKE_BUILD_TYPE STREQUAL "Release")
    add_compile_options($<$<COMPILE_LANGUAGE:C,CXX>:/d1trimfile:${SI_ROOT}>)
endif()

add_subdirectory(engine)
