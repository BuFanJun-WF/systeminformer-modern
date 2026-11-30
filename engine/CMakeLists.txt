#
# si_engine.dll: links System Informer's phlib and exposes it as a JSON-over-C-ABI.
#

set(SOURCES
    "src/engine.c"
    "src/jsonw.c"
    "src/system.c"
    "src/process_common.c"
    "src/process_snapshot.c"
    "src/process_query.c"
    "src/process_control.c"
    "src/service.c"
    "src/network.c"
)

si_add_systeminformer_libraries()

add_library(si_engine SHARED ${SOURCES})

set_target_properties(si_engine PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin"
    PDB_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin"
)

# si_engine compiles against phlib exactly like an in-tree consumer (SystemInformer.exe) does.
target_include_directories(si_engine PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${SI_SOURCE_DIR}/phnt/include"
)

target_compile_definitions(si_engine PRIVATE
    SI_ENGINE_VERSION="${SI_ENGINE_VERSION}"
)

# phlib is a single static library mixing the data layer with the GUI toolkit of
# the original application; any object that references the toolkit drags its
# import libraries in, so the engine links what those objects need.
target_link_libraries(si_engine PRIVATE
    phlib
    kphlib_um
    thirdparty
    ntdll
    advapi32
    iphlpapi
    ws2_32
    user32
    gdi32
    msimg32
    comdlg32
    winhttp
)

if(MSVC)
    install(TARGETS si_engine RUNTIME DESTINATION .)
endif()

# A link map (build/engine-<Config>/bin/si_engine.map) turns crash addresses into symbols.
target_link_options(si_engine PRIVATE /MAP)
