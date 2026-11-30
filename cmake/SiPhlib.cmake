#
# Builds System Informer's phlib (and its dependencies) from the upstream tree
# without modifying it.
#
# Upstream's root CMakeLists.txt pulls in the whole application (the GUI exe,
# every tool, the plugin SDK) and refuses to configure until CustomBuildTool - a
# .NET program - has been built. The engine needs none of that, so this module
# adds only the four static libraries phlib is made of:
#
#   phnt        Native API headers (INTERFACE target)
#   kphlib_um   user-mode half of the kernel driver communication library
#   thirdparty  json-c, pcre2, zydis, symcrypt, detours, ...
#   phlib       the engine itself
#
# The targets call si_add_library(), defined below. It is a trimmed copy of the
# user-mode-library branch of upstream cmake/commands.cmake; keep the flags in
# step with that file.

include("${SI_SOURCE_DIR}/cmake/platform.cmake")

set(SI_ROOT "${SI_SOURCE_DIR}")

if(NOT SI_OUTPUT_DIR)
    set(SI_OUTPUT_DIR "${CMAKE_BINARY_DIR}/si")
endif()

function(si_add_library target)
    add_library(${target} ${ARGN})

    if(MSVC_NOT_CLANG)
        target_compile_options(${target} PRIVATE
            $<$<COMPILE_LANGUAGE:C>:/std:clatest>
            $<$<COMPILE_LANGUAGE:CXX>:/std:c++latest>
            $<$<COMPILE_LANGUAGE:C,CXX>:/Zc:preprocessor>
            $<$<COMPILE_LANGUAGE:C,CXX>:/permissive->
            $<$<COMPILE_LANGUAGE:C,CXX>:/utf-8>
        )
    endif()

    set_target_properties(${target} PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "${SI_OUTPUT_DIR}/$<CONFIG>${SI_PLATFORM_SHORT}"
        ARCHIVE_OUTPUT_DIRECTORY "${SI_OUTPUT_DIR}/$<CONFIG>${SI_PLATFORM_SHORT}"
        PDB_OUTPUT_DIRECTORY "${SI_OUTPUT_DIR}/$<CONFIG>${SI_PLATFORM_SHORT}"
    )

    if(SI_PLATFORM STREQUAL "Win32")
        set(_si_um_bitness WIN32)
    else()
        set(_si_um_bitness WIN64)
    endif()

    # CONST_VTABLE makes MIDL-generated C interfaces declare lpVtbl as a
    # pointer to const (see upstream commands.cmake).
    target_compile_definitions(${target} PRIVATE
        ${_si_um_bitness}
        _WINDOWS
        _USRDLL
        ENABLE_RESTRICTED
        CONST_VTABLE
        SI_NO_WPP
        $<$<CONFIG:Debug>:DEBUG>
        $<$<CONFIG:Debug>:_DEBUG>
        $<$<CONFIG:Release>:NDEBUG>
    )
    unset(_si_um_bitness)

    if(MSVC)
        target_compile_options(${target} PRIVATE $<$<COMPILE_LANGUAGE:C,CXX>:/Gz>) # __stdcall
    endif()
endfunction()

#
# si_add_systeminformer_libraries()
#
# Adds phlib and friends to the current project. Every target is
# EXCLUDE_FROM_ALL, so `cmake --build` only compiles what si_engine needs.
#
function(si_add_systeminformer_libraries)
    add_subdirectory("${SI_SOURCE_DIR}/phnt"              "si/phnt"              EXCLUDE_FROM_ALL)
    add_subdirectory("${SI_SOURCE_DIR}/kphlib"            "si/kphlib"            EXCLUDE_FROM_ALL)
    add_subdirectory("${SI_SOURCE_DIR}/tools/thirdparty"  "si/thirdparty"        EXCLUDE_FROM_ALL)
    add_subdirectory("${SI_SOURCE_DIR}/phlib"             "si/phlib"             EXCLUDE_FROM_ALL)
endfunction()
