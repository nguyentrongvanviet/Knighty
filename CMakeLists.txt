cmake_minimum_required(VERSION 3.16)
project(Game LANGUAGES CXX)

file(GLOB_RECURSE GAME_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/SourceCode/*.cpp")
add_executable(Game ${GAME_SOURCES})
set_target_properties(Game PROPERTIES CXX_STANDARD 20 CXX_STANDARD_REQUIRED YES)
target_include_directories(Game PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/include")

find_package(SFML 2.6 CONFIG REQUIRED COMPONENTS audio graphics network system window
    HINTS /opt/homebrew/opt/sfml@2 /usr/local/opt/sfml@2
)
target_link_libraries(Game PRIVATE sfml-audio sfml-graphics sfml-network sfml-system sfml-window)

add_custom_command(TARGET Game POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_directory
        "${CMAKE_CURRENT_SOURCE_DIR}/Media"
        "$<TARGET_FILE_DIR:Game>/Media"
    VERBATIM
)
