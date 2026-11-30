/*
 * Engine internals shared between the translation units.
 *
 * The public ABI lives in include/si_engine.h; everything here is private to
 * the DLL. All public functions take SieLock for their whole duration: phlib
 * is not synchronized, and the per-object delta state below assumes it.
 */

#ifndef SI_ENGINE_INTERNAL_H
#define SI_ENGINE_INTERNAL_H

#define SI_ENGINE_BUILD
// ph.h must come first: phnt's phnt_windows.h includes windows.h itself, with
// WIN32_NO_STATUS so that the SDK's ntstatus.h cannot clash with phnt.
#include <ph.h>
#include <phutil.h>
#include <svcsup.h>
#include <lsasup.h>
#include "si_engine.h"
#include "jsonw.h"

extern SRWLOCK SieLock;
extern BOOLEAN SieElevated;
extern LARGE_INTEGER SieQpcFrequency;

#define SIE_ENTER() AcquireSRWLockExclusive(&SieLock)
#define SIE_LEAVE() ReleaseSRWLockExclusive(&SieLock)

// Performs lazy initialization (phlib, privileges, OS facts). FALSE on failure.
BOOLEAN SieEnsureInitialized(VOID);
// Why SieEnsureInitialized failed, for the error document of the call that got there first.
NTSTATUS SieGetInitializationStatus(VOID);

// Totals from the most recent process snapshot, published for sie_system_summary().
extern ULONG SieProcessCount;
extern ULONG SieThreadCount;
extern ULONG64 SieHandleCount;

// NTSTATUS to the Win32 error code family used by the engine's action results.
ULONG SieNtToWin32(NTSTATUS Status);

LARGE_INTEGER SieQueryPerformanceCounter(VOID);
double SieQpcToSeconds(LARGE_INTEGER Difference);
ULONGLONG SieCurrentUnixMs(VOID);
// Converts a FILETIME-style 100ns value; 0 stays 0 ("unknown").
ULONGLONG SieFileTimeToUnixMs(LARGE_INTEGER FileTime);

// Process-heap strings, released with SieFreeString. Length may be (size_t)-1.
PWSTR SieDuplicateString(const wchar_t *Text, size_t Length);
PWSTR SieDuplicatePhString(PPH_STRING String);
VOID SieFreeString(PWSTR Text);

// HeapReAlloc for a block that may not exist yet: HeapAlloc when Memory is NULL.
// Returns the (possibly moved) block, or NULL leaving the original untouched.
PVOID SieResizeMemory(PVOID Memory, SIZE_T Size);

// Text of a Win32 error code in the user's UI language. Returns characters written.
ULONG SieSystemMessage(ULONG Code, PWSTR Buffer, ULONG BufferCch);

VOID SieJsonPhString(PSIE_JSON Json, const char *Key, PPH_STRING String);
// {"error":{"code":N,"message":"..."}}
char *SieErrorDocument(ULONG Code);

#endif
