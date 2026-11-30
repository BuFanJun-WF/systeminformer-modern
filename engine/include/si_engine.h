/*
 * si_engine - the data-collection half of System Informer behind a small C ABI.
 *
 * The engine is a plain C DLL that links System Informer's phlib (the same
 * library the original GUI uses) and turns its results into JSON documents for
 * the Tauri shell (src-tauri/). Nothing here draws pixels; the shell owns the UI.
 *
 * Conventions
 *   - Every function returning char * returns a NUL-terminated UTF-8 JSON
 *     document allocated by the engine. Release it with sie_free().
 *   - On failure a function still returns a JSON document shaped as
 *     {"error":{"code":N,"message":"..."}}; it returns NULL only when the
 *     engine is out of memory.
 *   - int32_t results are Win32 error codes (ERROR_SUCCESS == 0). Messages
 *     for them come from sie_status_message().
 *   - All wchar_t * parameters are NUL-terminated UTF-16 strings.
 *   - Functions are thread-safe; calls are serialized internally.
 */

#ifndef SI_ENGINE_H
#define SI_ENGINE_H

#include <stdint.h>

#ifdef _WIN32
#ifdef SI_ENGINE_BUILD
#define SIE_API __declspec(dllexport)
#else
#define SIE_API __declspec(dllimport)
#endif
#else
#define SIE_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Bump when the JSON shapes or the function list change incompatibly. */
#define SIE_ABI_VERSION 1u

typedef uint32_t sie_pid_t;

/* Process priority classes, in ascending order. */
typedef enum _SIE_PRIORITY
{
    SIE_PRIORITY_IDLE = 0,
    SIE_PRIORITY_BELOW_NORMAL = 1,
    SIE_PRIORITY_NORMAL = 2,
    SIE_PRIORITY_ABOVE_NORMAL = 3,
    SIE_PRIORITY_HIGH = 4,
    SIE_PRIORITY_REALTIME = 5,
} SIE_PRIORITY;

/* Actions accepted by sie_service_control(). */
typedef enum _SIE_SERVICE_ACTION
{
    SIE_SERVICE_START = 0,
    SIE_SERVICE_STOP = 1,
    SIE_SERVICE_RESTART = 2,
    SIE_SERVICE_PAUSE = 3,
    SIE_SERVICE_CONTINUE = 4,
    SIE_SERVICE_DELETE = 5,
} SIE_SERVICE_ACTION;

/* Releases memory returned by any other si_engine function. Safe with NULL. */
SIE_API void sie_free(void *Memory);

/* Returns SIE_ABI_VERSION of the loaded engine. */
SIE_API uint32_t sie_abi_version(void);

/*
 * Engine and host description: version, elevation, OS version, CPU name and
 * counts, page size. Call this first; it reports initialization failures.
 */
SIE_API char *sie_library_info(void);

/*
 * System-wide counters sampled at call time:
 *   cpu     total and per-logical-processor usage since the previous call
 *   memory  physical, commit, cache and pool figures in bytes
 *   io      bytes per second read/written system-wide since the previous call
 *   uptime  seconds since boot, plus process and thread counts
 */
SIE_API char *sie_system_summary(void);

/*
 * Every process on the system in one document. CPU and I/O rates are deltas
 * against the previous call (null for processes first seen this call).
 * Processes needing elevated access (e.g. csrss, Registry) are still listed
 * but their path, user and similar fields are null.
 */
SIE_API char *sie_process_snapshot(void);

/* Command line, image file version, package and token details of one process. */
SIE_API char *sie_process_details(sie_pid_t ProcessId);

/* Threads of one process. */
SIE_API char *sie_process_threads(sie_pid_t ProcessId);

/* Loaded modules (mapped images) of one process, sorted by base address. */
SIE_API char *sie_process_modules(sie_pid_t ProcessId);

/*
 * Process operations. Tree!=0 also terminates every descendant, children first.
 * SetPriority takes an SIE_PRIORITY value.
 */
SIE_API int32_t sie_process_terminate(sie_pid_t ProcessId, int32_t Tree);
SIE_API int32_t sie_process_suspend(sie_pid_t ProcessId);
SIE_API int32_t sie_process_resume(sie_pid_t ProcessId);
SIE_API int32_t sie_process_set_priority(sie_pid_t ProcessId, int32_t Priority);

/*
 * Services. The snapshot includes each service's start type and binary path,
 * which the engine caches and refreshes periodically. Details are pulled on
 * demand: description, delayed start and dependencies.
 */
SIE_API char *sie_service_snapshot(void);
SIE_API char *sie_service_details(const wchar_t *ServiceName);
SIE_API int32_t sie_service_control(const wchar_t *ServiceName, int32_t Action);

/*
 * TCP and UDP endpoints, IPv4 and IPv6, with owning process. Only TCP
 * connections can be closed; sie_network_close() needs the tuple exactly as
 * reported by the snapshot.
 */
SIE_API char *sie_network_snapshot(void);
SIE_API int32_t sie_network_close(
    const wchar_t *Protocol,
    const wchar_t *LocalAddress,
    uint16_t LocalPort,
    const wchar_t *RemoteAddress,
    uint16_t RemotePort);

/* {"code":N,"message":"..."} for a Win32 error code, in the user's language. */
SIE_API char *sie_status_message(int32_t Code);

#ifdef __cplusplus
}
#endif

#endif
